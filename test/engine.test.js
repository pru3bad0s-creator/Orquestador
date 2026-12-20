'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runWorkflow, resolveValue, compare } = require('../engine');

test('runs legacy sequential workflows', async () => {
  const result = await runWorkflow({ nodes: [
    { id: 'a', type: 'trigger' },
    { id: 'b', type: 'set', input: { key: 'status', value: 'ok' } }
  ] });
  assert.equal(result.status, 'success');
  assert.equal(result.data.status, 'ok');
  assert.equal(result.steps.length, 2);
});

test('branches IF nodes using true and false outputs', async () => {
  const result = await runWorkflow({
    nodes: [
      { id: 'start', type: 'trigger' },
      { id: 'set', type: 'set', input: { key: 'healthy', value: true } },
      { id: 'if', type: 'if', input: { key: 'healthy', value: true, operator: 'equals' } },
      { id: 'yes', type: 'set', input: { key: 'result', value: 'online' } },
      { id: 'no', type: 'set', input: { key: 'result', value: 'offline' } }
    ],
    connections: {
      start: [{ to: 'set' }],
      set: [{ to: 'if' }],
      if: [{ to: 'yes', output: 'true' }, { to: 'no', output: 'false' }]
    }
  });
  assert.equal(result.data.result, 'online');
  assert.equal(result.steps.some(s => s.nodeId === 'no'), false);
});

test('resolves expressions and comparisons', () => {
  assert.equal(resolveValue('status={{$json.status}}', { data: { status: 'ready' } }), 'status=ready');
  assert.equal(compare(5, 3, 'greater_than'), true);
});

test('rejects invalid connections', async () => {
  await assert.rejects(() => runWorkflow({
    nodes: [{ id: 'a', type: 'trigger' }],
    connections: { a: [{ to: 'missing' }] }
  }), /nodo inexistente/);
});

test('enforces maximum node count', async () => {
  await assert.rejects(() => runWorkflow({ nodes: Array.from({ length: 101 }, (_, i) => ({ id: String(i), type: 'trigger' })) }), /1 y 100/);
});


test('retries transient HTTP node failures and records successful attempt count', async () => {
  let calls = 0;
  const result = await runWorkflow({
    nodes: [{ id: 'request', type: 'http', input: { retryCount: 2, retryDelayMs: 1 } }]
  }, {
    executeNode: async () => {
      calls++;
      if (calls < 3) throw new Error('temporary network failure');
      return { status: 200, ok: true };
    }
  });
  assert.equal(calls, 3);
  assert.equal(result.steps[0].attempts, 3);
  assert.equal(result.steps[0].output.status, 200);
});

test('caps HTTP retries at five and reports exhausted attempts', async () => {
  let calls = 0;
  await assert.rejects(() => runWorkflow({
    nodes: [{ id: 'request', type: 'http', input: { retryCount: 99, retryDelayMs: 0 } }]
  }, {
    executeNode: async () => {
      calls++;
      throw new Error('permanent failure');
    }
  }), /6 intento/);
  assert.equal(calls, 6);
});
