const DATABASE = 'ai-engineering-learning-hub';
const STORE = 'state';

export function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('資料庫被其他分頁占用'));
  });
}

export function loadState(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly')
        .objectStore(STORE).get('progress');
    request.onsuccess = () => resolve(request.result ??
        {version: 1, reviews: {}, history: []});
    request.onerror = () => reject(request.error);
  });
}

export function saveState(db, state) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put(state, 'progress');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ??
        new Error('儲存交易中止'));
  });
}

export function validateBackup(value, questionIds, pathIds = new Set()) {
  if (!value || value.version !== 1 || !value.reviews ||
      typeof value.reviews !== 'object' || Array.isArray(value.reviews) ||
      !Array.isArray(value.history)) throw new Error('不支援的備份格式');
  const reviews = {};
  for (const [id, record] of Object.entries(value.reviews)) {
    if (!questionIds.has(id) || !record ||
        !Number.isInteger(record.stage) || record.stage < -1 ||
        record.stage > 4 || !Number.isFinite(record.due) ||
        !Number.isFinite(record.lastAt) ||
        !Number.isInteger(record.attempts) || record.attempts < 1 ||
        !Number.isInteger(record.correct) || record.correct < 0 ||
        record.correct > record.attempts ||
        typeof record.lastCorrect !== 'boolean') {
      throw new Error('備份包含無效或未知題目紀錄');
    }
    reviews[id] = record;
  }
  for (const item of value.history) {
    if (!item || !Number.isFinite(item.at) ||
        !Number.isInteger(item.total) || item.total < 1 ||
        !Number.isInteger(item.correct) || item.correct < 0 ||
        item.correct > item.total) throw new Error('備份包含無效測驗紀錄');
  }
  const result = {version: 1, reviews, history: value.history};
  if (value.path !== undefined) {
    if (!value.path || typeof value.path !== 'object' || Array.isArray(value.path)) {
      throw new Error('無效闖關紀錄');
    }
    result.path = {};
    for (const [id, record] of Object.entries(value.path)) {
      if (!pathIds.has(id) || !record || typeof record.read !== 'boolean' ||
          (record.passed !== undefined && typeof record.passed !== 'boolean') ||
          (record.attempts !== undefined && (!Number.isInteger(record.attempts) || record.attempts < 0)) ||
          (record.passes !== undefined && (!Number.isInteger(record.passes) || record.passes < 0 || record.passes > record.attempts)) ||
          (record.firstPassedAt != null && !Number.isFinite(record.firstPassedAt)) ||
          (record.lastScore !== undefined && (!Number.isFinite(record.lastScore) || record.lastScore < 0 || record.lastScore > 100))) {
        throw new Error('無效闖關紀錄');
      }
      result.path[id] = record;
    }
  }
  if (value.seen !== undefined) {
    if (!value.seen || typeof value.seen !== 'object' || Array.isArray(value.seen)) {
      throw new Error('無效題目曝光紀錄');
    }
    result.seen = {};
    for (const [id, at] of Object.entries(value.seen)) {
      if (!questionIds.has(id) || !Number.isFinite(at) || at < 0) {
        throw new Error('無效題目曝光紀錄');
      }
      result.seen[id] = at;
    }
  }
  if (value.analyticsVersion === 1) {
    if (!Array.isArray(value.outbox) || value.outbox.some(event => !event ||
        typeof event.id !== 'string' || !Number.isFinite(event.at) ||
        !['answer','session','legacy_review','legacy_path','legacy_session'].includes(event.kind))) {
      throw new Error('無效同步佇列');
    }
    result.analyticsVersion = 1;
    result.outbox = value.outbox;
  }
  return result;
}
