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
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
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

for (const url of ['/info/assembly/example', '/overlap/region/example/1:1-2']) {
  test('recovers from repeated gateway errors on ' + url, async t => {
    const { client, send } = simulate(t, httpError(500), httpError(503), httpError(500));
    const result = runEnsemblCall(new AbortController().signal, () =>
      client.get(url, { params: { feature: 'example' } }));
    for (const [index, delay] of [5000, 20000, 40000].entries()) {
      await flush();
      t.mock.timers.tick(delay - 1);
      await flush();
      assert.equal(send.mock.callCount(), index + 1);
      t.mock.timers.tick(1);
    }
    assert.ok((await result).data.ok);
    assert.equal(send.mock.callCount(), 4);
    for (const { arguments: [config] } of send.mock.calls.slice(1)) {
      assert.equal(config.httpsAgent, false);
      assert.equal(config.url, url);
      assert.equal(config.params.feature, 'example');
    }
  });
}

test('a slow gene tree can finish within the remaining call budget', async t => {
  mockDelays(t);
  const timers = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController();
    timers.push({ ms, controller });
    return controller.signal;
  });
  let attempts = 0;
  const client = axios.create({ adapter: ensemblAdapter(async config => {
    if (++attempts <= 2) {
      timers.at(-1).controller.abort();
      throw new CanceledError();
    }
    assert.equal(config.signal.aborted, false);
    return { config, data: 'ok' };
  }) });
  const result = runEnsemblCall(new AbortController().signal, () =>
    client.get('/genetree/member/id/example/one'));
  for (const delay of [500, 1000]) {
    await flush();
    t.mock.timers.tick(delay);
  }
  assert.equal((await result).data, 'ok');
  assert.deepEqual(timers.map(t => t.ms), [110000, 35000, 35000]);
});

test('persistent server failures stop after the last GET', async t => {
  const { client, send } = simulate(t, ...Array.from({ length: 5 }, () => httpError(500)));
  const call = runEnsemblCall(new AbortController().signal, () => client.get('/example'));
  const result = assert.rejects(call, /HTTP 500/);
  for (const delay of [5000, 20000, 40000]) {
    await flush();
    t.mock.timers.tick(delay);
  }
  await result;
  assert.equal(send.mock.callCount(), 4);
});

test('a slow 503 counts towards the retry delay', async t => {
  mockDelays(t);
  let calls = 0;
  const client = axios.create({ adapter: ensemblAdapter(async config => {
    if (++calls === 1) {
      t.mock.timers.tick(21000);
      throw httpError(503);
    }
    return { config, data: 'ok' };
  }) });
  const result = runEnsemblCall(new AbortController().signal, () => client.get('/example'));
  await flush();
  t.mock.timers.tick(500);
  assert.equal((await result).data, 'ok');
  assert.equal(calls, 2);
});

test('the shared deadline interrupts the longer gateway backoff', async t => {
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', ms => ms === 110000 ? deadline.signal : timeout(ms));
  const { client, send } = simulate(t, httpError(500), httpError(500));
  const call = runEnsemblCall(new AbortController().signal, () => client.get('/example'));
  await flush();
  t.mock.timers.tick(5000);
  await flush();
  deadline.abort();
  await assert.rejects(call, { name: 'AbortError' });
  t.mock.timers.tick(110000);
  assert.equal(send.mock.callCount(), 2);
});

test('a timed out gene lookup gets a longer second attempt within the call deadline', async t => {
  mockDelays(t);
  const timers = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController();
    timers.push({ ms, controller });
    return controller.signal;
  });
  const send = t.mock.fn(async config => {
    if (timers.length === 2) {
      timers[1].controller.abort();
      throw new CanceledError();
    }
    assert.equal(config.signal.aborted, false);
    return { config, data: { id: 'example' } };
  });
  const client = axios.create({ adapter: ensemblAdapter(send) });
  const result = runEnsemblCall(new AbortController().signal, () =>
    client.get('/lookup/id/example', { params: { species: 'example' } }));
  await flush();
  t.mock.timers.tick(500);
  assert.equal((await result).data.id, 'example');
  assert.deepEqual(timers.map(t => t.ms), [110000, 35000, 60000]);
  assert.equal(send.mock.calls[1].arguments[0].params.species, 'example');
});

test('batch lookup retries 500s on fresh connections with the original body and format', async t => {
  const { client, send } = simulate(t, httpError(500), httpError(500), httpError(500));
  const result = runEnsemblCall(new AbortController().signal, () =>
    client.post('/lookup/id', { ids: ['one', 'two'] }, {
      params: { species: 'example' }, headers: { Accept: 'text/xml' },
    }));
  for (const [index, delay] of [5000, 20000, 40000].entries()) {
    await flush();
    t.mock.timers.tick(delay - 1);
    await flush();
    assert.equal(send.mock.callCount(), index + 1);
    t.mock.timers.tick(1);
  }
  assert.ok((await result).data.ok);
  assert.equal(send.mock.callCount(), 4);
  for (const { arguments: [config] } of send.mock.calls.slice(1)) {
    assert.equal(config.url, '/lookup/id');
    assert.equal(config.data, '{"ids":["one","two"]}');
    assert.equal(config.params.species, 'example');
    assert.equal(config.headers.Accept, 'text/xml');
    assert.equal(config.httpsAgent, false);
  }
});

test('expanded transcript retries alternate endpoints under one retry limit', async t => {
  mockDelays(t);
  const send = t.mock.fn(async () => { throw httpError(500); });
  const client = axios.create({ adapter: ensemblAdapter(send, 'one') });
  const result = assert.rejects(runEnsemblCall(new AbortController().signal, () =>
    client.get('/lookup/id/one', { params: { species: 'example', expand: 1 } })), /HTTP 500/);
  for (const delay of [5000, 20000, 40000]) {
    await flush();
    t.mock.timers.tick(delay);
  }
  await result;
  const attempts = send.mock.calls.map(c => c.arguments[0]);
  assert.deepEqual(attempts.map(c => [c.method, c.url, c.data]), [
    ['get', '/lookup/id/one', undefined],
    ['post', '/lookup/id', '{"ids":["one"]}'],
    ['get', '/lookup/id/one', undefined],
    ['post', '/lookup/id', '{"ids":["one"]}'],
  ]);
  for (const config of attempts) {
    assert.deepEqual(config.params, { species: 'example', expand: 1 });
  }
});

test('a rate limit stops transcript lookup before switching routes', async t => {
  const send = t.mock.fn(async () => { throw httpError(429); });
  const client = axios.create({ adapter: ensemblAdapter(send, 'one') });
  await assert.rejects(runEnsemblCall(new AbortController().signal, () =>
    client.get('/lookup/id/one', { params: { expand: 1 } })), /HTTP 429/);
  assert.equal(send.mock.callCount(), 1);
});
