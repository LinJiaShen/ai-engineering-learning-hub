import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {chooseQuestions, isCorrect, nextReview, validateBank, DAY_MS}
  from '../js/quiz-engine.mjs';
import {validateBackup} from '../js/storage.mjs';

const bank = JSON.parse(readFileSync(new URL('../data/cpp/w01d01p1.json',
    import.meta.url), 'utf8'));
const questions = validateBank(bank);

test('bank schema, unique IDs and all four sections', () => {
  assert.ok(questions.length >= 40);
  assert.deepEqual([...new Set(questions.filter(q => q.stage !== 'preview').map(q => q.section))],
      ['1.1', '1.2', '1.3', '1.4']);
  for (const q of questions) assert.ok(isCorrect(q, q.answer), q.id);
});
test('fill blank normalization', () => {
  assert.ok(isCorrect({type: 'fill_blank', answer: '-32'}, ' −３２ '));
  assert.ok(!isCorrect({type: 'fill_blank', answer: '206'}, '0'));
});
test('multiple choice order independent and no extra answers', () => {
  const q = {type: 'multiple_choice', answer: ['a', 'b']};
  assert.ok(isCorrect(q, ['b', 'a']));
  assert.ok(!isCorrect(q, ['a']));
  assert.ok(!isCorrect(q, ['a', 'b', 'c']));
});
test('review schedule and reset', () => {
  let record = nextReview(null, true, 0);
  assert.equal(record.due, DAY_MS);
  for (const days of [3, 7, 14, 30, 30]) {
    record = nextReview(record, true, 0);
    assert.equal(record.due, days * DAY_MS);
  }
  record = nextReview(record, false, 0);
  assert.equal(record.stage, -1);
  assert.equal(record.due, DAY_MS);
  assert.equal(record.attempts, 7);
  assert.equal(record.correct, 6);
});
test('daily session prioritizes due mistakes and limits size', () => {
  const id = questions[4].id;
  const reviews = {[id]: nextReview(null, false, 0)};
  const chosen = chooseQuestions(questions, reviews, 'daily', 10, DAY_MS, () => .5);
  assert.equal(chosen.length, 10);
  assert.equal(chosen[0].id, id);
  assert.equal(new Set(chosen.map(q => q.id)).size, 10);
  assert.deepEqual(chooseQuestions(questions, reviews, 'wrong').map(q => q.id), [id]);
});
test('backup rejects malformed records', () => {
  const ids = new Set(questions.map(q => q.id));
  assert.deepEqual(validateBackup({version: 1, reviews: {}, history: []}, ids),
      {version: 1, reviews: {}, history: []});
  assert.throws(() => validateBackup({version: 1, reviews: {bad: {}}, history: []}, ids));
});
test('reject duplicate question IDs and invalid answer', () => {
  assert.throws(() => validateBank({...bank, questions: [questions[0], questions[0]]}));
  assert.throws(() => validateBank({...bank, questions: [{...questions[0], answer: 'bad'}]}));
});

test('mobile bank uses selection questions and separates preview', () => {
  const review = questions.filter(q => q.stage !== 'preview');
  const preview = questions.filter(q => q.stage === 'preview');
  assert.ok(review.length > 46);
  assert.ok(preview.length > 0);
  assert.ok(questions.every(q => ['single_choice', 'multiple_choice', 'true_false'].includes(q.type)));
  assert.ok(chooseQuestions(review, {}).every(q => q.stage !== 'preview'));
});
