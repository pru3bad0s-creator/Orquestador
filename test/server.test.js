'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let child, baseUrl, dataDir;

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('HTTP API stores and executes a connected workflow', async t => {
  const port = await freePort();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orquestador-test-'));
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ORQUESTADOR_API_TOKEN: 'test-secret', HTTP_ALLOWED_HOSTS: '127.0.0.1', SCHEDULER_TICK_MS: '100' },
    stdio: 'ignore'
  });
  baseUrl = 'http://127.0.0.1:' + port;
  t.after(async () => {
    if (child && child.exitCode === null) child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let healthy = false;
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(baseUrl + '/healthz');
      if (response.ok) { healthy = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(healthy, true, 'server should start and expose health endpoint');

  const denied = await fetch(baseUrl + '/api/workflows');
  assert.equal(denied.status, 401, 'API should reject requests without a token');
  const authHeaders = { authorization: 'Bearer test-secret' };
  const workflow = {
    name: 'API graph test',
    nodes: [
      { id: 'start', type: 'trigger', input: {} },
      { id: 'capture', type: 'set', input: { key: 'event', value: '{{$json.event}}' } },
      { id: 'set', type: 'set', input: { key: 'healthy', value: true } },
      { id: 'if', type: 'if', input: { key: 'healthy', value: true, operator: 'equals' } },
      { id: 'yes', type: 'set', input: { key: 'result', value: 'online' } },
      { id: 'no', type: 'set', input: { key: 'result', value: 'offline' } }
    ],
    connections: {
      start: [{ to: 'capture', output: 'main' }],
      capture: [{ to: 'set', output: 'main' }],
      set: [{ to: 'if', output: 'main' }],
      if: [{ to: 'yes', output: 'true' }, { to: 'no', output: 'false' }]
    }
  };
  const createdResponse = await fetch(baseUrl + '/api/workflows', {
    method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders }, body: JSON.stringify(workflow)
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.deepEqual(created.connections, workflow.connections);

  const runResponse = await fetch(baseUrl + '/api/workflows/' + created.id + '/run', { method: 'POST', headers: authHeaders });
  assert.equal(runResponse.status, 200);
  const run = await runResponse.json();
  assert.equal(run.result.data.result, 'online');
  assert.equal(run.result.steps.some(step => step.nodeId === 'no'), false);

  const localFlowResponse = await fetch(baseUrl + '/api/workflows', {
    method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders },
    body: JSON.stringify({ name: 'Local health check', nodes: [
      { id: 'start', type: 'trigger', input: {} },
      { id: 'health', type: 'http', input: { method: 'GET', url: baseUrl + '/healthz' } }
    ] })
  });
  const localFlow = await localFlowResponse.json();
  const localRunResponse = await fetch(baseUrl + '/api/workflows/' + localFlow.id + '/run', { method: 'POST', headers: authHeaders });
  assert.equal(localRunResponse.status, 200, 'explicit allowlist should permit local HTTP health checks');
  const scheduledResponse = await fetch(baseUrl + '/api/workflows', {
    method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders },
    body: JSON.stringify({ name: 'Scheduled test', active: true, schedule: { intervalMs: 60000 }, nodes: [
      { id: 'trigger', type: 'trigger', input: {} },
      { id: 'mark', type: 'set', input: { key: 'scheduled', value: true } }
    ] })
  });
  const scheduledFlow = await scheduledResponse.json();
  let scheduledExecution = null;
  for (let i = 0; i < 30 && !scheduledExecution; i++) {
    const historyResponse = await fetch(baseUrl + '/api/executions', { headers: authHeaders });
    const history = await historyResponse.json();
    scheduledExecution = history.find(item => item.workflowId === scheduledFlow.id && item.source === 'schedule');
    if (!scheduledExecution) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(scheduledExecution, 'active interval workflow should run automatically');
  assert.equal(scheduledExecution.result.data.scheduled, true);
  const savedResponse = await fetch(baseUrl + '/api/workflows', { headers: authHeaders });
  const saved = await savedResponse.json();
  assert.deepEqual(saved[0].connections, workflow.connections);
  const diskDb = JSON.parse(fs.readFileSync(path.join(dataDir, 'workflows.json'), 'utf8'));
  assert.ok(Array.isArray(diskDb.executions), 'execution history should be persisted to disk');
  assert.ok(diskDb.executions.some(item => item.source === 'webhook'));
  assert.ok(diskDb.executions.some(item => item.source === 'schedule'));
  assert.equal(typeof created.webhookToken, 'string');
  const webhookResponse = await fetch(baseUrl + '/webhook/' + created.id + '/' + created.webhookToken, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'nas-down' })
  });
  assert.equal(webhookResponse.status, 200);
  const webhookRun = await webhookResponse.json();
  assert.equal(webhookRun.source, 'webhook');
  assert.equal(webhookRun.result.data.event, 'nas-down');
});
