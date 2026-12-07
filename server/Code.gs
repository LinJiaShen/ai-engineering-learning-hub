// Bound to the PRIVATE analytics spreadsheet. Never put credentials in Git.
const HEADERS = ['event_id','kind','occurred_at','session_id','question_id',
  'lesson_id','section','topic','mode','selected_json','correct_answer_json',
  'correct','response_ms','attempt','review_stage','due_at','path_key','score',
  'total','snapshot_json'];
const SUMMARY = ['topic','attempts','correct','accuracy','last_seen','avg_response_ms'];

function setupLearningHub() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open the bound spreadsheet script.');
  const properties = PropertiesService.getScriptProperties();
  const token = properties.getProperty('SYNC_TOKEN');
  if (!/^[a-f0-9]{64}$/.test(token || '')) {
    throw new Error('Set SYNC_TOKEN in Project Settings first.');
  }
  properties.setProperty('SHEET_ID', ss.getId());
  ensureSheet_(ss, 'Events', HEADERS);
  ensureSheet_(ss, 'Teacher Summary', SUMMARY);
}

function ensureSheet_(ss, name, headers) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    if (JSON.stringify(actual) !== JSON.stringify(headers)) {
      throw new Error('Unexpected sheet header: ' + name);
    }
  }
  sheet.setFrozenRows(1);
  return sheet;
}

function constantEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' ||
      a.length !== 64 || b.length !== 64) return false;
  let diff = 0;
  for (let i = 0; i < 64; ++i) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function validEvent_(event) {
  if (!event || typeof event.id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(event.id) ||
      !Number.isFinite(event.at) || event.at < 0 ||
      event.at > 8640000000000000 ||
      !['answer','session','legacy_review','legacy_path','legacy_session'].includes(event.kind) ||
      JSON.stringify(event).length > 12000) return false;
  if (event.kind === 'answer') {
    return typeof event.questionId === 'string' &&
        typeof event.topic === 'string' && typeof event.correct === 'boolean' &&
        Number.isFinite(event.responseMs) && event.responseMs >= 0 &&
        ['preview','unit','chapter','remediation','preview_remediation',
          'daily','wrong','practice','all'].includes(event.mode);
  }
  if (event.kind === 'session') {
    return Number.isInteger(event.score) && Number.isInteger(event.total) &&
        event.score >= 0 && event.total > 0 && event.score <= event.total;
  }
  return event.snapshot && typeof event.snapshot === 'object';
}

function safeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(value)) return "'" + value;
  return value;
}

function row_(event) {
  const json = value => value === undefined ? '' : JSON.stringify(value);
  return [event.id,event.kind,new Date(event.at).toISOString(),event.sessionId,
    event.questionId,event.lessonId,event.section,event.topic,event.mode,
    json(event.selected),json(event.correctAnswer),event.correct,event.responseMs,
    event.attempt,event.reviewStage,event.dueAt,event.pathKey,event.score,event.total,
    json(event.snapshot)].map(safeCell_);
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
      .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let lock;
  let acquired = false;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 350000) return json_({ok:false,error:'invalid_request'});
    const request = JSON.parse(raw);
    const properties = PropertiesService.getScriptProperties();
    if (!constantEqual_(request.token, properties.getProperty('SYNC_TOKEN'))) {
      return json_({ok:false,error:'unauthorized'});
    }
    if (request.schema !== 1 || !Array.isArray(request.events) ||
        request.events.length > 25 || !request.events.every(validEvent_)) {
      return json_({ok:false,error:'invalid_events'});
    }
    const sheetId = properties.getProperty('SHEET_ID');
    if (!sheetId) return json_({ok:false,error:'not_configured'});
    if (!request.events.length) return json_({ok:true,acked:[]});
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
    acquired = true;
    const ss = SpreadsheetApp.openById(sheetId);
    const sheet = ensureSheet_(ss, 'Events', HEADERS);
    const count = sheet.getLastRow() - 1;
    const known = new Set(count ? sheet.getRange(2,1,count,1).getValues().flat() : []);
    const rows = [];
    const acked = [];
    for (const event of request.events) {
      if (!known.has(event.id)) {
        rows.push(row_(event));
        known.add(event.id);
      }
      acked.push(event.id);
    }
    if (rows.length) {
      const start = sheet.getLastRow() + 1;
      if (start + rows.length - 1 > sheet.getMaxRows()) {
        sheet.insertRowsAfter(sheet.getMaxRows(), start + rows.length - 1 - sheet.getMaxRows());
      }
      sheet.getRange(start,1,rows.length,HEADERS.length).setValues(rows);
    }
    SpreadsheetApp.flush();
    updateTeacherSummary_(ss, sheet);
    SpreadsheetApp.flush();
    return json_({ok:true,acked:[...new Set(acked)]});
  } catch (_) {
    return json_({ok:false,error:'server_error'});
  } finally {
    if (acquired) lock.releaseLock();
  }
}

function updateTeacherSummary_(ss, events) {
  const summary = ensureSheet_(ss, 'Teacher Summary', SUMMARY);
  const count = events.getLastRow() - 1;
  const rows = count ? events.getRange(2,1,count,HEADERS.length).getValues() : [];
  const topics = new Map();
  for (const row of rows) {
    // Preview and remediation are separate evidence, not first-pass recall.
    if (row[1] !== 'answer' || ['preview','remediation','preview_remediation'].includes(row[8])) continue;
    const key = row[5] + ' / ' + row[7];
    const stat = topics.get(key) || {n:0,correct:0,ms:0,last:''};
    ++stat.n;
    stat.correct += Number(row[11] === true);
    stat.ms += Number(row[12]) || 0;
    stat.last = String(row[2]) > stat.last ? String(row[2]) : stat.last;
    topics.set(key, stat);
  }
  const result = [...topics.entries()].map(([topic, s]) =>
    [safeCell_(topic),s.n,s.correct,s.correct/s.n,s.last,Math.round(s.ms/s.n)]);
  result.sort((a,b) => a[3]-b[3] || b[1]-a[1]);
  if (summary.getLastRow() > 1) summary.getRange(2,1,summary.getLastRow()-1,6).clearContent();
  if (result.length) {
    if (result.length + 1 > summary.getMaxRows()) {
      summary.insertRowsAfter(summary.getMaxRows(), result.length + 1 - summary.getMaxRows());
    }
    summary.getRange(2,1,result.length,6).setValues(result);
    summary.getRange(2,4,result.length,1).setNumberFormat('0.0%');
  }
}

function refreshTeacherSummary() {
  const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  updateTeacherSummary_(ss, ensureSheet_(ss,'Events',HEADERS));
}
