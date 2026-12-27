import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import axios, { type AxiosAdapter } from 'axios';

const calls = new AsyncLocalStorage<AbortSignal>();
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

export function ensemblAdapter(send: AxiosAdapter): AxiosAdapter {
  return async config => {
    // Only replay reads. These two POST routes take JSON queries.
    const read = config.method === 'get' || (config.method === 'post' &&
      (config.url === '/lookup/id' || config.url?.startsWith('/vep/')));
    const call = calls.getStore();
    for (let attempt = 1; ; attempt++) {
      call?.throwIfAborted();
      const deadline = AbortSignal.timeout(35_000);
      const signal = call ? AbortSignal.any([call, deadline]) : deadline;
      try {
        return await send({ ...config, signal });
      } catch (error) {
        call?.throwIfAborted();
        const timedOut = deadline.aborted && axios.isCancel(error);
        if (!read || attempt >= 3 || (!timedOut && !isTransient(error))) {
          if (timedOut) throw new Error('Ensembl request timed out');
          throw error;
        }
        await pause(500 * attempt, undefined, { signal: call });
      }
    }
  };
}
