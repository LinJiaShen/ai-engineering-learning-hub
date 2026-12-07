import {chooseQuestions, isCorrect, nextReview, validateBank} from './quiz-engine.mjs';
import {loadState, openDatabase, saveState, validateBackup} from './storage.mjs';

const $ = id => document.getElementById(id);
let bank = [];
let previewBank = [];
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
  for (const name of ['home', 'quiz', 'result']) $(name).hidden = name !== view;
  window.scrollTo(0, 0);
}

function renderHome() {
  const records = bank.map(q => state.reviews[q.id]).filter(Boolean);
  const attempts = records.reduce((sum, r) => sum + r.attempts, 0);
  const correct = records.reduce((sum, r) => sum + r.correct, 0);
  const wrong = records.filter(r => !r.lastCorrect).length;
  $('total').textContent = bank.length;
  $('previewCount').textContent = previewBank.length;
  $('accuracy').textContent = attempts ? Math.round(correct / attempts * 100) + '%' : '—';
  $('wrong').textContent = wrong;
  $('mistakes').disabled = !wrong;
  $('history').textContent = '累計作答 ' + attempts + ' 題次，完成 ' +
      state.history.length + ' 次測驗。';
  $('topics').replaceChildren();
  for (const topic of new Set(bank.map(q => q.topic))) {
    const items = bank.filter(q => q.topic === topic);
    const known = items.filter(q => state.reviews[q.id]?.lastCorrect).length;
    const line = document.createElement('p');
    line.textContent = topic + '：最近答對 ' + known + ' / ' + items.length;
    $('topics').append(line);
  }
  show('home');
}

function start(questions) {
  if (!questions.length) {
    $('status').textContent = '目前沒有符合條件的題目。';
    return;
  }
  queue = questions;
  previewSession = questions.every(q => q.stage === 'preview');
  index = 0;
  correctCount = 0;
  missed = [];
  $('status').textContent = '';
  show('quiz');
  renderQuestion();
}

function renderQuestion() {
  locked = false;
  saving = false;
  const q = queue[index];
  $('progress').textContent = (index + 1) + ' / ' + queue.length;
  $('progressbar').max = queue.length;
  $('progressbar').value = index;
  $('topic').textContent = (previewSession ? '預習 · ' : '複習 · ') + q.lesson_id + ' · ' + q.section + ' · ' + q.topic;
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
  const updated = {...state, reviews: {...state.reviews,
    [q.id]: nextReview(state.reviews[q.id], correct)}};
  try {
    if (!previewSession) {
      await saveState(db, updated);
      state = updated;
    }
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
  if (correct) ++correctCount;
  else missed.push(q);
  for (const input of $('choices').querySelectorAll('input')) input.disabled = true;
  const answer = Array.isArray(q.answer) ? q.answer.join('、') :
      q.type === 'true_false' ? (q.answer === 'true' ? '正確' : '錯誤') : q.answer;
  $('feedback').className = correct ? 'correct' : 'incorrect';
  $('feedback').textContent = (correct ? '答對了。' : '答錯了。正確答案：' + answer + '。') +
      ' ' + q.explanation;
  $('feedback').hidden = false;
  $('submit').hidden = true;
  $('next').hidden = false;
  $('next').disabled = false;
  $('next').textContent = index + 1 === queue.length ? '完成練習' : '下一題';
  $('progressbar').value = index + 1;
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
    {at: Date.now(), total: queue.length, correct: correctCount}]};
  try {
    if (!previewSession) {
      await saveState(db, updated);
      state = updated;
    }
    $('score').textContent = correctCount + ' / ' + queue.length;
    $('resultNote').textContent = '正確率 ' +
        Math.round(correctCount / queue.length * 100) + (previewSession ? '%。預習不列入正式複習統計。' : '%。作答紀錄已儲存。');
    $('retry').disabled = !missed.length;
    show('result');
  } catch (error) {
    $('status').textContent = '測驗紀錄儲存失敗：' + error.message;
    $('next').disabled = false;
    $('exit').disabled = false;
  } finally {
    saving = false;
  }
});

$('daily').onclick = () => start(chooseQuestions(bank, state.reviews));
$('preview').onclick = () => start(chooseQuestions(previewBank, {}, 'daily', 10));
$('mistakes').onclick = () => start(chooseQuestions(bank, state.reviews, 'wrong'));
$('all').onclick = () => start(chooseQuestions(bank, state.reviews, 'all'));
$('practice').onclick = () => {
  const selected = $('lesson').value;
  const items = selected === 'all' ? bank : bank.filter(q => q.section === selected);
  start(chooseQuestions(items, state.reviews));
};
$('exit').onclick = () => {
  if (!saving && confirm('結束本次練習？正式複習已回答的題目仍會保留，預習不計入正式紀錄。')) renderHome();
};
$('back').onclick = renderHome;
$('retry').onclick = () => start([...missed]);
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
        new Set(bank.map(q => q.id)));
    if (!confirm('此操作將取代本機學習紀錄，確定匯入？')) return;
    await saveState(db, backup);
    state = backup;
    renderHome();
    $('status').textContent = '備份已還原。';
  } catch (error) {
    $('status').textContent = '匯入失敗：' + error.message;
  } finally {
    event.target.value = '';
  }
};

async function init() {
  try {
    const response = await fetch('./data/cpp/w01d01p1.json');
    if (!response.ok) throw new Error('題庫讀取失敗');
    const questions = validateBank(await response.json());
    bank = questions.filter(q => q.stage !== 'preview');
    previewBank = questions.filter(q => q.stage === 'preview');
    db = await openDatabase();
    state = await loadState(db);
    for (const section of new Set(bank.map(q => q.section))) {
      const option = document.createElement('option');
      option.value = section;
      option.textContent = 'W01D01P1 · Section ' + section;
      $('lesson').append(option);
    }
    $('status').textContent = '';
    renderHome();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        $('status').textContent = '可正常練習，但離線快取尚未啟用。';
      });
    }
  } catch (error) {
    $('status').textContent = '初始化失敗：' + error.message + '。請重新整理。';
  }
}

init();
