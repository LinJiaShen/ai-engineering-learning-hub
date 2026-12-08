import {chooseQuestions, isCorrect, nextReview, validateBank} from './quiz-engine.mjs';
import {loadState, openDatabase, saveState, validateBackup} from './storage.mjs';

import {unitQuestions, pathQuestions, alternative, passed, unlocked, mastery, recordPass} from './path-engine.mjs';

let curriculum;
const subjects = {cpp: {label: 'C++', bank: 'w01d01p1.json'}, python: {label: 'Python', bank: 'bank.json'}, ai: {label: 'AI', bank: 'bank.json'}, english: {label: 'Technical English', bank: 'bank.json'}};
const catalogs = {};
let subject = 'cpp';
let allQuestions = [];
let activeUnit = null;
let activeChapter = null;
let pathPreview = false;
let baseLength = 0;
let baseCorrect = 0;
let usedIds = new Set();
let repairIds = new Set();

import {BATCH_SIZE, validEndpoint, validToken, makeEvent, initializeSync,
  enqueue, acknowledge, sendBatch, drainOutbox} from './sync.mjs';

let sessionId;
let questionStarted = 0;
let sessionMode = 'practice';
let syncBusy = false;
let syncConfig = null;
const SYNC_CONFIG_KEY = 'learning-hub-sync-config-v1';

function readSyncConfig() {
  try {
    const config = JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || 'null');
    return config && validEndpoint(config.endpoint) && validToken(config.token) ? config : null;
  } catch (_) {
    return null;
  }
}

function updateSyncStatus(message = '') {
  const text = (syncConfig ? '已設定同步' : '尚未啟用雲端同步') +
      ' · 待傳 ' + (state?.outbox?.length ?? 0) + ' 筆' +
      (message ? ' · ' + message : '');
  $('syncStatus').textContent = text;
  $('resultSyncStatus').textContent = text;
}

function canSync(config = syncConfig) {
  return Boolean(config && config === syncConfig && state &&
      navigator.onLine && !saving && $('quiz').hidden && $('learn').hidden);
}

async function flushSync() {
  if (syncBusy || !canSync()) return;
  syncBusy = true;
  const config = syncConfig;
  updateSyncStatus('自動同步中');
  try {
    await drainOutbox({
      getEvents: () => state.outbox ?? [],
      canContinue: () => canSync(config),
      send: batch => sendBatch(config.endpoint, config.token, batch),
      commit: async ids => {
        if (!canSync(config)) return false;
        saving = true;
        try {
          const updated = acknowledge(state, ids);
          await saveState(db, updated);
          state = updated;
          updateSyncStatus(state.outbox.length ? '自動同步中' : '伺服器已確認');
          return true;
        } finally {
          saving = false;
        }
      },
    });
    if (config === syncConfig) {
      updateSyncStatus(state.outbox.length ? '待傳資料將自動重試' : '伺服器已確認');
    }
  } catch (_) {
    if (config === syncConfig) updateSyncStatus('同步未確認，資料已保留，將自動重試');
  } finally {
    syncBusy = false;
  }
}

const $ = id => document.getElementById(id);
let bank = [];
let previewBank = [];
let mobileBank = [];
let desktopBank = [];
let previewSession = false;
let db;
let state;
let queue = [];
let index = 0;
let correctCount = 0;
let missed = [];
let locked = false;
let saving = false;

function show(view) {
  for (const name of ['home', 'learn', 'quiz', 'result']) $(name).hidden = name !== view;
  window.scrollTo(0, 0);
}

function reviewPool() {
  return mobileBank.filter(q => q.stage !== 'preview' || state.reviews[q.id]);
}

function renderPath() {
  $('path').replaceChildren();
  for (const chapter of curriculum.chapters) {
    const units = curriculum.lessons.filter(unit => String(unit.chapter) === chapter.id);
    const panel = document.createElement('div');
    panel.className = 'path-chapter';
    const title = document.createElement('h3');
    title.textContent = 'Chapter ' + chapter.id + ' · ' + chapter.title;
    panel.append(title);
    for (const unit of units) {
      const open = unlocked(unit, curriculum, state.path);
      const level = mastery(state.path[unit.id], state.reviews, unitQuestions(mobileBank, unit));
      const button = document.createElement('button');
      button.className = 'path-step ' + (level >= 2 ? 'done' : open ? '' : 'locked');
      const node = document.createElement('span');
      node.className = 'node';
      node.textContent = unit.id;
      const text = document.createElement('span');
      text.textContent = unit.title;
      const detail = document.createElement('small');
      detail.textContent = (open ? 'Lv.' + level + ' · ' +
          ['尚未學習', '已閱讀', '通關', '重複通關', '跨日精熟'][level] : '未解鎖 · 可自由預習');
      text.append(detail);
      button.append(node, text);
      button.onclick = () => openLesson(unit, !open);
      panel.append(button);
    }
    const exam = document.createElement('button');
    exam.className = 'primary';
    exam.textContent = (state.path['chapter-' + chapter.id]?.passed ? '✓ ' : '') +
        'Chapter ' + chapter.id + ' 總練習';
    exam.disabled = !units.every(unit => state.path[unit.id]?.passed);
    exam.onclick = () => startChapter(chapter.id);
    panel.append(exam);
    $('path').append(panel);
  }
}

function openLesson(unit, freePreview, retryIds = []) {
  if (saving) return;
  $('learnTitle').textContent = 'LEVEL ' + unit.id;
  $('learnName').textContent = unit.title;
  $('learnText').textContent = unit.lesson;
  $('learnCode').textContent = unit.code;
  $('learnMode').textContent = freePreview ? '自由預習：不記錄通關。' : '讀完後開始抽考。';
  $('learnStart').textContent = '開始 5 題';
  $('learnStart').disabled = false;
  $('learnStart').onclick = async () => {
    $('learnStart').disabled = true;
    try {
      if (!freePreview) {
        const updated = {...state, path: {...state.path,
          [unit.id]: {...state.path[unit.id], read: true}}};
        await saveState(db, updated);
        state = updated;
      }
      start(pathQuestions(subject === 'ai' && !freePreview ? bank : mobileBank, [unit], Math.random, state.reviews,
          state.seen, retryIds), unit, null, freePreview);
    } catch (error) {
      $('status').textContent = '儲存失敗：' + error.message;
      $('learnStart').disabled = false;
    }
  };
  show('learn');
}

function startChapter(chapter, retryIds = []) {
  const units = curriculum.lessons.filter(unit => String(unit.chapter) === String(chapter));
  if (!units.every(unit => state.path[unit.id]?.passed)) return;
  start(pathQuestions(subject === 'ai' ? bank : mobileBank, units, Math.random, state.reviews,
      state.seen, retryIds), null, chapter);
}

$('learnBack').onclick = renderHome;

function selectSubject(id) {
  if (!catalogs[id] || saving || !$('quiz').hidden || !$('learn').hidden) return;
  subject = id;
  const catalog = catalogs[id];
  curriculum = catalog.curriculum;
  allQuestions = catalog.questions;
  mobileBank = allQuestions.filter(q => q.practice_mode !== 'desktop');
  desktopBank = allQuestions.filter(q => q.practice_mode === 'desktop');
  bank = mobileBank.filter(q => q.stage !== 'preview');
  previewBank = mobileBank.filter(q => q.stage === 'preview');
  $('subject').value = id;
  $('pathTitle').textContent = subjects[id].label + ' 學習闖關';
  $('lesson').replaceChildren(new Option('全部已授課內容', 'all'));
  for (const section of new Set(bank.map(q => q.section))) {
    $('lesson').append(new Option('Section ' + section, section));
  }
  $('daily').disabled = !bank.length;
  $('practice').disabled = !bank.length;
  $('all').disabled = !bank.length;
  $('preview').disabled = !previewBank.length;
  renderHome();
}

function renderHome() {
  updateSyncStatus();
  renderPath();
  const records = allQuestions.map(q => state.reviews[q.id]).filter(Boolean);
  const attempts = records.reduce((sum, r) => sum + r.attempts, 0);
  const correct = records.reduce((sum, r) => sum + r.correct, 0);
  const wrong = records.filter(r => !r.lastCorrect).length;
  $('total').textContent = mobileBank.length;
  $('desktopCount').textContent = desktopBank.length;
  $('desktopList').replaceChildren();
  for (const q of desktopBank) {
    const detail = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = q.topic + ' · ' + q.id;
    const prompt = document.createElement('p');
    prompt.textContent = q.question;
    detail.append(summary, prompt);
    if (q.code) {
      const code = document.createElement('pre');
      code.textContent = q.code;
      detail.append(code);
    }
    const solution = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = '完成紙筆推導或程式實驗後查看解析';
    const answer = document.createElement('p');
    answer.textContent = '答案：' + (Array.isArray(q.answer) ? q.answer.join('、') : q.answer) + '\n' + q.explanation;
    solution.append(label, answer);
    detail.append(solution);
    $('desktopList').append(detail);
  }
  $('previewCount').textContent = previewBank.length;
  $('accuracy').textContent = attempts ? Math.round(correct / attempts * 100) + '%' : '—';
  $('wrong').textContent = wrong;
  $('mistakes').disabled = !reviewPool().some(q => state.reviews[q.id]?.lastCorrect === false);
  $('history').textContent = '累計作答 ' + attempts + ' 題次，完成 ' +
      state.history.filter(item => (item.subject ?? 'cpp') === subject).length + ' 次測驗。';
  $('topics').replaceChildren();
  for (const topic of new Set(bank.map(q => q.topic))) {
    const items = bank.filter(q => q.topic === topic);
    const known = items.filter(q => state.reviews[q.id]?.lastCorrect).length;
    const line = document.createElement('p');
    line.textContent = topic + '：最近答對 ' + known + ' / ' + items.length;
    $('topics').append(line);
  }
  show('home');
  void flushSync();
}

function start(questions, unit = null, chapter = null, freePreview = false, mode = 'practice') {
  if (saving) return;
  if (!questions.length) {
    $('status').textContent = '目前沒有符合條件的題目。';
    return;
  }
  sessionId = crypto.randomUUID();
  sessionMode = mode;
  queue = [...questions];
  activeUnit = unit;
  activeChapter = chapter;
  pathPreview = freePreview;
  baseLength = queue.length;
  baseCorrect = 0;
  usedIds = new Set(queue.map(q => q.id));
  repairIds = new Set();
  previewSession = freePreview || (!unit && !chapter && questions.every(q => q.stage === 'preview'));
  index = 0;
  correctCount = 0;
  missed = [];
  $('status').textContent = '';
  show('quiz');
  renderQuestion();
}

function renderQuestion() {
  questionStarted = performance.now();
  locked = false;
  saving = false;
  const q = queue[index];
  $('progress').textContent = (index + 1) + ' / ' + queue.length;
  $('progressbar').max = queue.length;
  $('progressbar').value = index;
  $('topic').textContent = (repairIds.has(q.id) ? '補救變化題 · ' : previewSession ? '預習 · ' : activeUnit || activeChapter ? '闖關 · ' : '複習 · ') + q.lesson_id + ' · ' + q.section + ' · ' + q.topic;
  $('question').textContent = q.question;
  $('code').hidden = !q.code;
  $('code').firstElementChild.textContent = q.code ?? '';
  $('choices').replaceChildren();
  $('feedback').hidden = true;
  $('next').hidden = true;
  $('submit').hidden = false;
  $('submit').disabled = false;
  $('exit').disabled = false;
  const options = q.type === 'true_false' ? ['true', 'false'] : q.options;
  if (options) {
    const shuffled = [...options];
    for (let i = shuffled.length - 1; i > 0; --i) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    for (const option of shuffled) {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = q.type === 'multiple_choice' ? 'checkbox' : 'radio';
      input.name = 'answer';
      input.value = option;
      label.append(input, document.createTextNode(q.type === 'true_false' ?
          (option === 'true' ? '正確' : '錯誤') : option));
      $('choices').append(label);
    }
  } else {
    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'answer';
    input.placeholder = '輸入答案';
    input.setAttribute('aria-label', '答案');
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    $('choices').append(input);
  }
}

$('answerForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (locked || saving) return;
  const q = queue[index];
  const answers = new FormData(event.currentTarget).getAll('answer');
  if (!answers.length || !String(answers[0]).trim()) {
    $('status').textContent = '請先填寫或選擇答案。';
    return;
  }
  $('status').textContent = '';
  const response = q.type === 'multiple_choice' ? answers : answers[0];
  const correct = isCorrect(q, response);
  saving = true;
  $('submit').disabled = true;
  $('exit').disabled = true;
  const updated = {...state, seen: {...state.seen, [q.id]: Date.now()}};
  if (!previewSession) updated.reviews = {...state.reviews,
    [q.id]: nextReview(state.reviews[q.id], correct)};
  const mode = repairIds.has(q.id) ? (previewSession ? 'preview_remediation' : 'remediation') :
      previewSession ? 'preview' : activeUnit ? 'unit' : activeChapter ? 'chapter' : sessionMode;
  const review = updated.reviews[q.id];
  updated.outbox = enqueue(updated, makeEvent('answer', {
    sessionId, questionId: q.id, lessonId: q.lesson_id, section: q.section,
    topic: q.topic, mode, selected: response, correctAnswer: q.answer, correct,
    responseMs: Math.max(0, Math.round(performance.now() - questionStarted)),
    attempt: previewSession ? null : review?.attempts,
    reviewStage: previewSession ? null : review?.stage,
    dueAt: previewSession ? null : review?.due,
    pathKey: activeUnit?.id ?? (activeChapter ? 'chapter-' + activeChapter : null),
  })).outbox;
  try {
    await saveState(db, updated);
    state = updated;
  } catch (error) {
    $('status').textContent = '儲存失敗，請再試一次：' + error.message;
    $('submit').disabled = false;
    $('exit').disabled = false;
    saving = false;
    return;
  }
  locked = true;
  saving = false;
  $('exit').disabled = false;
  if (correct) {
    ++correctCount;
    if (!repairIds.has(q.id)) ++baseCorrect;
  } else {
    missed.push(q);
    if ((activeUnit || activeChapter) && !repairIds.has(q.id) && repairIds.size < 2) {
      const unit = activeUnit ?? curriculum.lessons.find(item =>
          unitQuestions(allQuestions, item).some(candidate => candidate.id === q.id));
      const variation = unit && alternative(subject === 'ai' && !pathPreview ? bank : mobileBank, q, usedIds, unit, Math.random,
          state.reviews, state.seen);
      if (variation) {
        queue.push(variation);
        usedIds.add(variation.id);
        repairIds.add(variation.id);
      }
    }
  }
  for (const input of $('choices').querySelectorAll('input')) input.disabled = true;
  const answer = Array.isArray(q.answer) ? q.answer.join('、') :
      q.type === 'true_false' ? (q.answer === 'true' ? '正確' : '錯誤') : q.answer;
  $('feedback').className = correct ? 'correct' : 'incorrect';
  $('feedback').textContent = (correct ? '答對了。' : '答錯了。正確答案：' + answer + '。') +
      '\n\n' + q.explanation;
  if (!correct && (activeUnit || activeChapter)) {
    $('feedback').textContent += '\n\n需要更多說明？回首頁開啟對應單元教材。';
  }
  $('feedback').hidden = false;
  $('submit').hidden = true;
  $('next').hidden = false;
  $('next').disabled = false;
  $('next').textContent = index + 1 === queue.length ? '完成練習' : '下一題';
  $('progressbar').value = index + 1;
  void flushSync();
});

$('next').addEventListener('click', async () => {
  if (!locked || saving) return;
  if (index + 1 < queue.length) {
    ++index;
    renderQuestion();
    return;
  }
  saving = true;
  $('next').disabled = true;
  $('exit').disabled = true;
  const updated = {...state, history: [...state.history,
    {at: Date.now(), total: queue.length, correct: correctCount, subject}]};
  const key = activeUnit?.id ?? (activeChapter ? 'chapter-' + activeChapter : null);
  if (key && !pathPreview) {
    updated.path = {...state.path, [key]: recordPass(state.path?.[key],
        baseCorrect, baseLength)};
  }
  const finalState = previewSession ? state : updated;
  const sessionEvent = makeEvent('session', {
    sessionId, mode: previewSession ? 'preview' : activeUnit ? 'unit' :
        activeChapter ? 'chapter' : sessionMode,
    pathKey: key, score: key ? baseCorrect : correctCount,
    total: key ? baseLength : queue.length,
    snapshot: key && !previewSession ? updated.path[key] : null,
  });
  try {
    const saved = enqueue(finalState, sessionEvent);
    await saveState(db, saved);
    state = saved;
    $('score').textContent = key ? baseCorrect + ' / ' + baseLength : correctCount + ' / ' + queue.length;
    $('resultNote').textContent = '正確率 ' +
        Math.round(correctCount / queue.length * 100) + (previewSession ? '%。預習不列入正式複習統計。' : '%。作答紀錄已儲存。');
    if (key) {
      $('resultNote').textContent = pathPreview ? '自由預習完成，不影響通關或正式統計。' :
          (passed(baseCorrect, baseLength) ? '通關成功！' : '尚未達 80%，可閱讀教材再挑戰。') +
          ' 原始抽考 ' + baseCorrect + '/' + baseLength +
          '，補救題 ' + repairIds.size + ' 題（不計入通關分數）。';
    }
    $('retry').disabled = !missed.length;
    $('retry').textContent = key ? '錯題＋新題重新挑戰' : '練習本次錯題';
    updateSyncStatus(syncConfig ? '即將自動同步' : '已保存於本機');
    show('result');
  } catch (error) {
    $('status').textContent = '測驗紀錄儲存失敗：' + error.message;
    $('next').disabled = false;
    $('exit').disabled = false;
  } finally {
    saving = false;
    void flushSync();
  }
});

$('daily').onclick = () => start(chooseQuestions(reviewPool(), state.reviews, 'daily', 5), null, null, false, 'daily');
$('preview').onclick = () => start(chooseQuestions(previewBank, {}, 'daily', 5));
$('mistakes').onclick = () => start(chooseQuestions(reviewPool(), state.reviews, 'wrong', 5), null, null, false, 'wrong');
$('all').onclick = () => start(chooseQuestions(bank, state.reviews, 'daily', 10), null, null, false, 'all');
$('practice').onclick = () => {
  const selected = $('lesson').value;
  const items = selected === 'all' ? bank : bank.filter(q => q.section === selected);
  start(chooseQuestions(items, state.reviews, 'daily', 5));
};
$('exit').onclick = () => {
  if (!saving && confirm('結束本次練習？正式複習已回答的題目仍會保留，預習不計入正式紀錄。')) renderHome();
};
$('back').onclick = renderHome;
$('retry').onclick = () => {
  const retryIds = missed.map(q => q.id);
  if (activeUnit) return openLesson(activeUnit, pathPreview, retryIds);
  if (activeChapter) return startChapter(activeChapter, retryIds);
  start([...missed], null, null, previewSession, 'wrong');
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)],
      {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'learning-hub-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('import').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const backup = validateBackup(JSON.parse(await file.text()),
        new Set(Object.values(catalogs).flatMap(c => c.questions.map(q => q.id))), new Set(Object.values(catalogs).flatMap(c => [...c.curriculum.lessons.map(unit => unit.id), ...c.curriculum.chapters.map(ch => 'chapter-' + ch.id)])));
    if (saving || syncBusy) throw new Error('請待同步或儲存結束再匯入');
    if (!confirm('此操作將取代本機學習紀錄及待傳事件，確定匯入？')) return;
    saving = true;
    state = initializeSync(backup);
    await saveState(db, state);
    state.path ??= {};
    state.seen ??= {};
    renderHome();
    $('status').textContent = '備份已還原。';
  } catch (error) {
    $('status').textContent = '匯入失敗：' + error.message;
  } finally {
    saving = false;
    event.target.value = '';
    void flushSync();
  }
};

async function init() {
  try {
    await Promise.all(Object.entries(subjects).map(async ([id, spec]) => {
      const [response, pathResponse] = await Promise.all([
        fetch('./data/' + id + '/' + spec.bank),
        fetch('./data/' + id + '/path.json'),
      ]);
      if (!response.ok || !pathResponse.ok) throw new Error('題庫讀取失敗：' + id);
      catalogs[id] = {questions: validateBank(await response.json()),
        curriculum: await pathResponse.json()};
    }));
    db = await openDatabase();
    state = initializeSync(await loadState(db));
    await saveState(db, state);
    syncConfig = readSyncConfig();
    $('syncEndpoint').value = syncConfig?.endpoint ?? '';
    $('syncToken').value = syncConfig?.token ?? '';
    state.path ??= {};
    state.seen ??= {};
    $('subject').onchange = () => selectSubject($('subject').value);
    $('status').textContent = '';
    selectSubject('cpp');
    void flushSync();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        $('status').textContent = '可正常練習，但離線快取尚未啟用。';
      });
    }
  } catch (error) {
    $('status').textContent = '初始化失敗：' + error.message + '。請重新整理。';
  }
}

$('syncGenerate').onclick = () => {
  $('syncToken').value = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      value => value.toString(16).padStart(2, '0')).join('');
  $('syncToken').type = 'text';
};
$('syncSave').onclick = async () => {
  const endpoint = $('syncEndpoint').value.trim();
  const token = $('syncToken').value.trim();
  if (!validEndpoint(endpoint) || !validToken(token)) {
    updateSyncStatus('請輸入 Apps Script /exec 網址及 64 位十六進位金鑰');
    return;
  }
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify({endpoint, token}));
    syncConfig = {endpoint, token};
    $('syncToken').type = 'password';
    updateSyncStatus();
    await flushSync();
  } catch (_) {
    updateSyncStatus('無法儲存同步設定');
  }
};
$('syncNow').onclick = flushSync;
$('syncDisable').onclick = () => {
  localStorage.removeItem(SYNC_CONFIG_KEY);
  syncConfig = null;
  $('syncToken').value = '';
  $('syncEndpoint').value = '';
  updateSyncStatus('已停止後續傳送，待傳資料保留');
};
window.addEventListener('online', flushSync);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void flushSync();
});
setInterval(() => { if (document.visibilityState === 'visible' &&
    state?.outbox?.length) void flushSync(); }, 30000);

init();
