export const BATCH_SIZE = 25;
export const SYNC_SCHEMA = 1;

export function validEndpoint(value) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(value);
}

export function validToken(value) {
  return /^[a-f0-9]{64}$/.test(value);
}

export function makeEvent(kind, fields, id = crypto.randomUUID(), now = Date.now()) {
  return {id, kind, at: now, ...fields};
}

export function initializeSync(state, makeId = () => crypto.randomUUID(),
    now = Date.now()) {
  if (state.analyticsVersion === 1) return state;
  const outbox = [...(state.outbox ?? [])];
  // One legacy snapshot per record: historical details were never recorded.
  for (const [questionId, record] of Object.entries(state.reviews ?? {})) {
    outbox.push(makeEvent('legacy_review', {questionId, snapshot: record},
        makeId(), now));
  }
  for (const [pathKey, record] of Object.entries(state.path ?? {})) {
    outbox.push(makeEvent('legacy_path', {pathKey, snapshot: record},
        makeId(), now));
  }
  for (const record of state.history ?? []) {
    outbox.push(makeEvent('legacy_session', {snapshot: record}, makeId(), now));
  }
  return {...state, analyticsVersion: 1, outbox};
}

export function enqueue(state, event) {
  return {...state, outbox: [...(state.outbox ?? []), event]};
}

export function acknowledge(state, ids) {
  const accepted = new Set(ids);
  return {...state, outbox: (state.outbox ?? []).filter(e => !accepted.has(e.id))};
}

export async function sendBatch(endpoint, token, events, fetcher = fetch) {
  if (!validEndpoint(endpoint) || !validToken(token)) throw new Error('同步設定無效');
  if (events.length > BATCH_SIZE) throw new Error('批次過大');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=UTF-8'},
      body: JSON.stringify({schema: SYNC_SCHEMA, token, events}),
      credentials: 'omit',
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('同步服務未確認');
    const result = await response.json();
    const sent = new Set(events.map(event => event.id));
    if (result.ok !== true || !Array.isArray(result.acked) ||
        result.acked.some(id => !sent.has(id))) throw new Error('同步服務拒絕或回覆無效');
    if (events.length && !result.acked.length) throw new Error('尚未確認任何事件');
    return result.acked;
  } finally {
    clearTimeout(timer);
  }
}

// Drain all acknowledged batches; stop on disconnect, UI activity or error.
export async function drainOutbox({getEvents, canContinue, send, commit}) {
  while (canContinue()) {
    const batch = getEvents().slice(0, BATCH_SIZE);
    if (!batch.length) return;
    const ids = await send(batch);
    const sent = new Set(batch.map(event => event.id));
    if (!Array.isArray(ids) || !ids.length || ids.some(id => !sent.has(id))) {
      throw new Error('Invalid acknowledgement');
    }
    if (!canContinue() || !await commit(ids)) return;
    const pending = new Set(getEvents().map(event => event.id));
    if (ids.every(id => pending.has(id))) throw new Error('No sync progress');
  }
}
