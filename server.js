'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const dns = require('node:dns').promises;
const { URL } = require('node:url');
const crypto = require('node:crypto');
const { runWorkflow: executeWorkflow } = require('./engine');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'workflows.json');
const TOKEN_FILE = path.join(DATA_DIR, 'api-token');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 1024 * 1024;
const executions = (() => {
  try {
    const saved = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return Array.isArray(saved.executions) ? saved.executions.slice(0, 50) : [];
  } catch { return []; }
})();
const scheduledAt = new Map();
const scheduledRunning = new Set();

fs.mkdirSync(DATA_DIR, { recursive: true });
let API_TOKEN = process.env.ORQUESTADOR_API_TOKEN;
if (!API_TOKEN) {
  if (fs.existsSync(TOKEN_FILE)) API_TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  else {
    API_TOKEN = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(TOKEN_FILE, API_TOKEN, { mode: 0o600 });
    console.warn('Orquestador API token (guárdalo en un lugar seguro): ' + API_TOKEN);
  }
}
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ workflows: [] }, null, 2));

function readDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { workflows: [] }; }
}
function storeExecution(record) {
  executions.unshift(record);
  if (executions.length > 50) executions.pop();
  const db = readDb();
  db.executions = executions;
  writeDb(db);
}
function writeDb(db) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}
function body(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > MAX_BODY) { reject(new Error('Request body too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
function isPrivateAddress(ip) {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80:') || v === '::';
  }
  const p = ip.split('.').map(Number);
  return p.length !== 4 || p[0] === 10 || p[0] === 127 || p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    p[0] >= 224;
}
async function safeHttpsUrl(value) {
  const u = new URL(value);
  if (u.username || u.password) throw new Error('No se permiten credenciales embebidas en URLs.');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const allowlist = new Set((process.env.HTTP_ALLOWED_HOSTS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
  const explicitlyAllowed = allowlist.has(host);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && explicitlyAllowed)) {
    throw new Error('Solo se permiten URLs HTTPS; HTTP requiere incluir el host exacto en HTTP_ALLOWED_HOSTS.');
  }
  if (explicitlyAllowed) return u;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('Destino no permitido.');
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some(r => isPrivateAddress(r.address))) throw new Error('El destino resuelve a una dirección privada o reservada.');
  return u;
}
async function runWorkflow(workflow, initialData = {}) {
  return executeWorkflow(workflow, {
    maxSteps: 500,
    timeoutMs: 60000,
    initialData,
    executeNode: async (node, input) => {
      const url = await safeHttpsUrl(String(input.url || ''));
      const method = String(input.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Método HTTP no permitido.');
      const hasBody = !['GET', 'HEAD'].includes(method);
      const response = await fetch(url, {
        method,
        headers: hasBody ? { 'content-type': 'application/json' } : {},
        body: hasBody ? JSON.stringify(input.body || {}) : undefined,
        signal: AbortSignal.timeout(10000),
        redirect: 'error'
      });
      const text = await response.text();
      return { status: response.status, ok: response.ok, body: text.slice(0, 12000) };
    }
  });
}

async function runScheduledWorkflows() {
  const db = readDb();
  for (const workflow of db.workflows) {
    const intervalMs = Number(workflow.schedule && workflow.schedule.intervalMs);
    if (!workflow.active || !Number.isFinite(intervalMs) || intervalMs < 60000 || intervalMs > 86400000) continue;
    const last = scheduledAt.get(workflow.id) || 0;
    if (Date.now() - last < intervalMs || scheduledRunning.has(workflow.id)) continue;
    scheduledAt.set(workflow.id, Date.now());
    scheduledRunning.add(workflow.id);
    const record = { id: crypto.randomUUID(), workflowId: workflow.id, workflowName: workflow.name, source: 'schedule' };
    try { record.result = await runWorkflow(workflow); }
    catch (e) { record.result = { status: 'error', error: e.message, finishedAt: new Date().toISOString() }; }
    storeExecution(record);
    scheduledRunning.delete(workflow.id);
  }
}
const schedulerTimer = setInterval(() => runScheduledWorkflows().catch(error => console.error('Scheduler error:', error.message)), Math.max(100, Number(process.env.SCHEDULER_TICK_MS || 15000)));
schedulerTimer.unref();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const a = Buffer.from(supplied);
      const b = Buffer.from(API_TOKEN);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 401, { error: 'No autorizado. Configura el token de API.' });
    }
    if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, { ok: true, service: 'orquestador-homedroid', version: '1.0.0' });
    const webhookMatch = url.pathname.match(/^\/webhook\/([\w-]+)\/([a-f0-9]{48})$/);
    if (webhookMatch && req.method === 'POST') {
      const workflow = readDb().workflows.find(w => w.id === webhookMatch[1]);
      if (!workflow || !workflow.webhookToken) return send(res, 404, { error: 'Webhook no encontrado' });
      const supplied = Buffer.from(webhookMatch[2]);
      const expected = Buffer.from(workflow.webhookToken);
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return send(res, 401, { error: 'Webhook token inválido' });
      const payload = await body(req);
      const record = { id: crypto.randomUUID(), workflowId: workflow.id, workflowName: workflow.name, source: 'webhook' };
      try { record.result = await runWorkflow(workflow, payload); }
      catch (e) { record.result = { status: 'error', error: e.message, finishedAt: new Date().toISOString() }; }
      storeExecution(record);
      return send(res, record.result.status === 'success' ? 200 : 422, record);
    }
    if (req.method === 'GET' && url.pathname === '/api/workflows') return send(res, 200, readDb().workflows);
    if (req.method === 'POST' && url.pathname === '/api/workflows') {
      const input = await body(req);
      const workflow = { id: crypto.randomUUID(), name: String(input.name || 'Nuevo flujo').slice(0, 100), active: Boolean(input.active), nodes: Array.isArray(input.nodes) ? input.nodes : [], connections: input.connections && typeof input.connections === 'object' ? input.connections : null, webhookToken: crypto.randomBytes(24).toString('hex'), schedule: input.schedule && typeof input.schedule === 'object' ? input.schedule : null, updatedAt: new Date().toISOString() };
      const db = readDb(); db.workflows.push(workflow); writeDb(db);
      return send(res, 201, workflow);
    }
    const match = url.pathname.match(/^\/api\/workflows\/([\w-]+)$/);
    if (match && req.method === 'PUT') {
      const input = await body(req); const db = readDb();
      const index = db.workflows.findIndex(w => w.id === match[1]);
      if (index < 0) return send(res, 404, { error: 'Flujo no encontrado' });
      db.workflows[index] = { ...db.workflows[index], name: String(input.name || db.workflows[index].name).slice(0, 100), active: Boolean(input.active), nodes: Array.isArray(input.nodes) ? input.nodes : [], connections: input.connections && typeof input.connections === 'object' ? input.connections : null, schedule: input.schedule && typeof input.schedule === 'object' ? input.schedule : null, updatedAt: new Date().toISOString() };
      writeDb(db); return send(res, 200, db.workflows[index]);
    }
    if (match && req.method === 'DELETE') {
      const db = readDb(); const before = db.workflows.length;
      db.workflows = db.workflows.filter(w => w.id !== match[1]); writeDb(db);
      return send(res, before === db.workflows.length ? 404 : 200, { deleted: before !== db.workflows.length });
    }
    const runMatch = url.pathname.match(/^\/api\/workflows\/([\w-]+)\/run$/);
    if (runMatch && req.method === 'POST') {
      const workflow = readDb().workflows.find(w => w.id === runMatch[1]);
      if (!workflow) return send(res, 404, { error: 'Flujo no encontrado' });
      const record = { id: crypto.randomUUID(), workflowId: workflow.id, workflowName: workflow.name };
      try { record.result = await runWorkflow(workflow); }
      catch (e) { record.result = { status: 'error', error: e.message, finishedAt: new Date().toISOString() }; }
      executions.unshift(record); if (executions.length > 50) executions.pop();
      return send(res, record.result.status === 'success' ? 200 : 422, record);
    }
    if (req.method === 'GET' && url.pathname === '/api/executions') return send(res, 200, executions);
    if (req.method === 'GET') {
      const requested = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(PUBLIC_DIR, requested);
      if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      const ext = path.extname(file);
      const type = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript; charset=utf-8' : ext === '.css' ? 'text/css; charset=utf-8' : 'application/octet-stream';
      return send(res, 200, fs.readFileSync(file), type);
    }
    return send(res, 404, { error: 'Not found' });
  } catch (e) { return send(res, 400, { error: e.message || 'Bad request' }); }
});
server.listen(PORT, HOST, () => console.log('Orquestador listening on ' + HOST + ':' + PORT));