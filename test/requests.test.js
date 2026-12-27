import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import { setImmediate as flush } from 'node:timers/promises';
import { test } from 'node:test';
import axios, { AxiosError, CanceledError } from 'axios';
import { ensemblAdapter, runEnsemblCall } from '../build/requests.js';

function httpError(status, headers = {}) {
  return new AxiosError('HTTP ' + status, undefined, undefined, undefined, { status, headers });
}

function mockDelays(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Update the named timers/promises import used by the adapter.
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.timers.reset();
    syncBuiltinESMExports();
  });
}

function simulate(t, ...failures) {
  mockDelays(t);
  const send = t.mock.fn(async config => {
    if (failures.length) throw failures.shift();
    return { config, data: { ok: true } };
  });
  const client = axios.create({ adapter: ensemblAdapter(send) });
  return { client, send };
}

test('retries temporary errors with increasing delays and preserves the batch query', async t => {
  const { client, send } = simulate(t, httpError(503), httpError(500));
  const result = client.post('/lookup/id', { ids: ['one', 'two'] }, {
    params: { species: 'example' }, headers: { Accept: 'text/xml' },
  });
  await flush();
  for (const [previous, wait] of [[1, 500], [2, 1000]]) {
    t.mock.timers.tick(wait - 1);
    await flush();
    assert.equal(send.mock.callCount(), previous);
    t.mock.timers.tick(1);
    await flush();
  }
  assert.equal((await result).data.ok, true);
  assert.equal(send.mock.callCount(), 3);
  for (const { arguments: [config] } of send.mock.calls) {
    assert.equal(config.url, '/lookup/id');
    assert.equal(config.data, '{"ids":["one","two"]}');
    assert.equal(config.params.species, 'example');
    assert.equal(config.headers.Accept, 'text/xml');
  }
});

test('stops after three transport failures and returns the last error', async t => {
  const last = new AxiosError('reset', 'ECONNRESET');
  const { client, send } = simulate(t, new AxiosError('DNS', 'EAI_AGAIN'),
    new AxiosError('timeout', 'ETIMEDOUT'), last);
  const result = assert.rejects(client.get('/xrefs/id/example'), error => error === last);
  await flush();
  t.mock.timers.tick(500);
  await flush();
  t.mock.timers.tick(1000);
  await result;
  assert.equal(send.mock.callCount(), 3);
});

for (const [label, failure, method = 'get'] of [
  ['invalid query', httpError(400)],
  ['missing record', httpError(404)],
  ['rate limit', httpError(429)],
  ['explicit retry delay', httpError(503, { 'retry-after': '10' })],
  ['certificate error', new AxiosError('certificate error', 'CERT_HAS_EXPIRED')],
  ['unrecognised POST', httpError(503), 'post'],
  ['unrelated cancellation', new CanceledError()],
]) {
  test('no retry for ' + label, async t => {
    const { client, send } = simulate(t, failure);
    await assert.rejects(client[method]('/example'), error => error === failure);
    assert.equal(send.mock.callCount(), 1);
  });
}

test('a stalled request gets a fresh deadline on retry within the same call', async t => {
  mockDelays(t);
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController();
    deadlines.push({ ms, controller });
    return controller.signal;
  });
  const send = t.mock.fn(async config => {
    if (deadlines.length === 2) {
      deadlines[1].controller.abort();
      assert.ok(config.signal.aborted);
      throw new CanceledError();
    }
    assert.equal(config.signal.aborted, false);
    return { config, data: 'ok' };
  });
  const client = axios.create({ adapter: ensemblAdapter(send) });
  const result = runEnsemblCall(new AbortController().signal, () => client.get('/example'));
  await flush();
  t.mock.timers.tick(500);
  assert.equal((await result).data, 'ok');
  assert.deepEqual(deadlines.map(d => d.ms), [110000, 35000, 35000]);
});

test('cancelling during backoff prevents the next attempt', async t => {
  const { client, send } = simulate(t, httpError(502));
  const caller = new AbortController();
  const result = runEnsemblCall(caller.signal, () => client.get('/example'));
  await flush();
  caller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  t.mock.timers.tick(1000);
  assert.equal(send.mock.callCount(), 1);
});

test('cancellation interrupts only the matching active call', async () => {
  const first = new AbortController();
  const second = new AbortController();
  const client = axios.create({ adapter: ensemblAdapter(async config => {
    await flush();
    if (config.signal.aborted) throw new CanceledError();
    return { config, data: 'ok' };
  }) });
  const one = runEnsemblCall(first.signal, () => client.get('/one'));
  const two = runEnsemblCall(second.signal, () => client.get('/two'));
  first.abort(new Error('Stop call'));
  await assert.rejects(one, /Stop call/);
  assert.equal((await two).data, 'ok');
});

test('the call deadline also stops subsequent pages in the same call', async t => {
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', ms => ms === 110000 ? deadline.signal : timeout(ms));
  const { client, send } = simulate(t);
  await runEnsemblCall(new AbortController().signal, async () => {
    await client.get('/first');
    deadline.abort(new Error('Call deadline'));
    await assert.rejects(client.get('/second'), /Call deadline/);
  });
  assert.equal(send.mock.callCount(), 1);
});
