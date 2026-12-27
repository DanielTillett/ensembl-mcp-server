import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import axios, { type AxiosAdapter } from 'axios';

const calls = new AsyncLocalStorage<AbortSignal>();
// A fast error page should not exhaust every attempt before the service recovers.
// These offsets leave 45 seconds for the last read within a fresh call.
const retryAtMs = [5_000, 25_000, 65_000];
const transientStatuses = new Set([408, 500, 502, 503, 504]);
const transientCodes = new Set(['EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE']);

export function runEnsemblCall<T>(caller: AbortSignal, work: () => T): T {
  // All pages and batch items share a deadline below the client's 120 seconds.
  return calls.run(AbortSignal.any([caller, AbortSignal.timeout(110_000)]), work);
}

function isTransient(error: unknown) {
  if (!axios.isAxiosError(error)) return false;
  if (error.response) {
    return !error.response.headers['retry-after'] && transientStatuses.has(error.response.status);
  }
  return transientCodes.has(error.code ?? '');
}

export function ensemblAdapter(send: AxiosAdapter, transcriptId?: string): AxiosAdapter {
  return async config => {
    // Only replay reads. These two POST routes take JSON queries.
    const call = calls.getStore();
    const batch = config.method === 'post' && config.url === '/lookup/id';
    const lookup = batch || (config.method === 'get' && config.url?.startsWith('/lookup/'));
    const replayable = config.method === 'get' || batch;
    const read = replayable || (config.method === 'post' && config.url?.startsWith('/vep/'));
    let attemptMs = 35_000;
    const started = performance.now();
    for (let attempt = 1; ; attempt++) {
      call?.throwIfAborted();
      // Early gateway failures can leave most of the budget for a slow read.
      const deadline = replayable && call && attempt >= 3 ? call : AbortSignal.timeout(attemptMs);
      const signal = call && call !== deadline ? AbortSignal.any([call, deadline]) : deadline;
      const request = { ...config, signal };
      // Both lookup routes support expand=1. Alternate within this retry loop
      // so a failed endpoint does not start another set of attempts.
      if (transcriptId && attempt % 2 === 0) {
        request.method = 'post';
        request.url = '/lookup/id';
        request.data = JSON.stringify({ ids: [transcriptId] });
      }
      // A gateway can keep routing a reused socket to the same failing worker.
      if (replayable && attempt > 1) request.httpsAgent ??= false;
      try {
        return await send(request);
      } catch (error) {
        call?.throwIfAborted();
        const timedOut = deadline.aborted && axios.isCancel(error);
        const serverFailure = replayable && call && axios.isAxiosError(error) &&
          (error.response?.status ?? 0) >= 500;
        const limit = serverFailure ? retryAtMs.length + 1 : 3;
        if (!read || attempt >= limit || (!timedOut && !isTransient(error))) {
          if (timedOut) throw new Error('Ensembl request timed out');
          throw error;
        }
        // Three identical short timeouts can discard a slow but valid lookup.
        const socketTimeout = axios.isAxiosError(error) &&
          (error.code === 'ETIMEDOUT' || error.code === 'ECONNABORTED');
        if (lookup && call && (timedOut || socketTimeout)) attemptMs = 60_000;
        const wait = serverFailure ? started + retryAtMs[attempt - 1] - performance.now() : 0;
        await pause(Math.max(500 * attempt, wait), undefined, { signal: call });
      }
    }
  };
}
