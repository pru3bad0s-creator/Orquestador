'use strict';

const MAX_NODES = 100;
const MAX_STEPS = 500;
const MAX_DELAY_MS = 30000;

function resolveValue(value, context) {
  if (typeof value === 'string') {
    return value.replace(/\{\{\s*\$json\.([\w.-]+)\s*\}\}/g, (_, key) =>
      key.split('.').reduce((v, part) => v == null ? undefined : v[part], context.data) ?? '');
  }
  if (Array.isArray(value)) return value.map(v => resolveValue(v, context));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveValue(v, context)]));
  }
  return value;
}

function compare(actual, expected, operator) {
  switch (operator) {
    case 'not_equals': return String(actual) !== String(expected);
    case 'greater_than': return Number(actual) > Number(expected);
    case 'less_than': return Number(actual) < Number(expected);
    case 'contains': return Array.isArray(actual) ? actual.includes(expected) : String(actual ?? '').includes(String(expected));
    case 'exists': return actual !== undefined && actual !== null;
    default: return String(actual) === String(expected);
  }
}

async function runWorkflow(workflow, options = {}) {
  const startedAt = new Date().toISOString();
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  if (!nodes.length || nodes.length > MAX_NODES) throw new Error('El flujo debe tener entre 1 y 100 nodos.');
  const byId = new Map(nodes.map((node, index) => [String(node.id || index), node]));
  const connections = workflow.connections && typeof workflow.connections === 'object' ? workflow.connections : null;
  const context = { data: options.initialData && typeof options.initialData === 'object' ? { ...options.initialData } : {}, steps: [], outputs: {} };
  const executeNode = options.executeNode || (async () => { throw new Error('HTTP node handler no configurado.'); });
  const maxSteps = Math.min(MAX_STEPS, Number(options.maxSteps || MAX_STEPS));
  const timeoutMs = Math.max(1000, Math.min(300000, Number(options.timeoutMs || 60000)));

  if (!connections) {
    // Compatibility with workflows created by the original sequential MVP.
    for (const [index, node] of nodes.entries()) {
      const id = String(node.id || index);
      const result = await executeOne(node, id, context, executeNode);
      context.steps.push(result);
    }
  } else {
    const incoming = new Set();
    for (const [from, edges] of Object.entries(connections)) {
      if (!byId.has(from) || !Array.isArray(edges)) throw new Error('Conexión inválida desde nodo: ' + from);
      for (const edge of edges) {
        if (!edge || !byId.has(String(edge.to))) throw new Error('Conexión hacia nodo inexistente desde: ' + from);
        incoming.add(String(edge.to));
      }
    }
    const starts = nodes.filter(n => !incoming.has(String(n.id)));
    if (!starts.length) throw new Error('El flujo no tiene un nodo inicial; revisa las conexiones.');
    const queue = starts.map(n => ({ id: String(n.id), via: 'main' }));
    const scheduled = new Set();
    let steps = 0;
    const deadline = Date.now() + timeoutMs;
    while (queue.length) {
      if (++steps > maxSteps) throw new Error('Se alcanzó el límite de pasos del flujo.');
      if (Date.now() > deadline) throw new Error('Tiempo máximo del flujo excedido.');
      const item = queue.shift();
      if (scheduled.has(item.id)) continue;
      scheduled.add(item.id);
      const node = byId.get(item.id);
      const result = await executeOne(node, item.id, context, executeNode);
      context.steps.push(result);
      context.outputs[item.id] = result.output;
      const edges = connections[item.id] || [];
      const route = result.route || 'main';
      for (const edge of edges) {
        if (!edge.output || edge.output === 'main' || edge.output === route || edge.output === '*') {
          queue.push({ id: String(edge.to), via: route });
        }
      }
    }
    const unreachable = nodes.filter(n => !scheduled.has(String(n.id)));
    if (unreachable.length) context.warnings = unreachable.map(n => 'Nodo sin ejecutar: ' + n.id);
  }
  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    status: 'success',
    data: context.data,
    steps: context.steps,
    outputs: context.outputs,
    warnings: context.warnings || []
  };
}

async function executeOne(node, id, context, executeNode) {
  const type = String(node.type || '');
  const input = resolveValue(node.input || {}, context);
  let output = {};
  let route = 'main';
  let attempts = 1;
  if (type === 'trigger') output = { triggered: true, at: new Date().toISOString() };
  else if (type === 'set') {
    if (!input.key || String(input.key).length > 100) throw new Error('Nodo Set: indica una clave válida.');
    context.data[String(input.key)] = input.value ?? '';
    output = { [String(input.key)]: input.value ?? '' };
  } else if (type === 'condition' || type === 'if') {
    const actual = input.key ? String(input.key).split('.').reduce((v, p) => v == null ? undefined : v[p], context.data) : input.actual;
    const passed = compare(actual, input.value, input.operator);
    output = { passed, actual: actual ?? null };
    route = passed ? 'true' : 'false';
  } else if (type === 'switch') {
    const actual = String(input.key || '').split('.').reduce((v, p) => v == null ? undefined : v[p], context.data);
    const match = (input.cases || []).find(c => compare(actual, c.value, c.operator || 'equals'));
    route = match ? String(match.output || match.value) : 'default';
    output = { value: actual, route };
  } else if (type === 'merge') {
    output = { ...context.data, ...(input.values || {}) };
    Object.assign(context.data, output);
  } else if (type === 'loop') {
    const items = Array.isArray(input.items) ? input.items : [];
    const limit = Math.min(100, Math.max(0, Number(input.limit || 100)));
    output = { items: items.slice(0, limit), count: Math.min(items.length, limit), truncated: items.length > limit };
  } else if (type === 'delay' || type === 'wait') {
    const ms = Math.max(0, Math.min(MAX_DELAY_MS, Number(input.ms || 0)));
    await new Promise(resolve => setTimeout(resolve, ms));
    output = { waitedMs: ms };
  } else if (type === 'transform') {
    const values = resolveValue(input.values || {}, context);
    Object.assign(context.data, values);
    output = values;
  } else if (type === 'http') {
    const retryCount = Math.max(0, Math.min(5, Number.isInteger(Number(input.retryCount)) ? Number(input.retryCount) : 0));
    const retryDelayMs = Math.max(0, Math.min(5000, Number.isFinite(Number(input.retryDelayMs)) ? Number(input.retryDelayMs) : 500));
    let lastError;
    for (attempts = 1; attempts <= retryCount + 1; attempts++) {
      try {
        output = await executeNode(node, input, context);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (attempts > retryCount) break;
        await new Promise(resolve => setTimeout(resolve, retryDelayMs * attempts));
      }
    }
    if (lastError) throw new Error('HTTP node falló después de ' + attempts + ' intento(s): ' + lastError.message);
  } else {
    throw new Error('Tipo de nodo no soportado: ' + type);
  }
  return { nodeId: id, type, status: 'success', route, input, output, attempts, finishedAt: new Date().toISOString() };
}

module.exports = { runWorkflow, resolveValue, compare };
