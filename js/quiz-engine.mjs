export const DAY_MS = 86400000;
const intervals = [1, 3, 7, 14, 30];

export function normalize(value) {
  return String(value).trim().normalize('NFKC').replace(/−/g, '-');
}

export function isCorrect(question, response) {
  if (question.type === 'multiple_choice') {
    if (!Array.isArray(response)) return false;
    const expected = [...question.answer].sort();
    const actual = [...new Set(response)].sort();
    return expected.length === actual.length &&
        expected.every((value, index) => value === actual[index]);
  }
  return normalize(response) === normalize(question.answer);
}

export function nextReview(previous, correct, now = Date.now()) {
  const stage = correct ? Math.min((previous?.stage ?? -1) + 1,
      intervals.length - 1) : -1;
  return {
    stage,
    due: now + (correct ? intervals[stage] : 1) * DAY_MS,
    attempts: (previous?.attempts ?? 0) + 1,
    correct: (previous?.correct ?? 0) + Number(correct),
    lastCorrect: correct,
    lastAt: now,
  };
}

export function chooseQuestions(questions, reviews, mode = 'daily',
    limit = 10, now = Date.now(), random = Math.random) {
  const shuffled = questions.map(question => ({question, order: random()}))
      .sort((a, b) => a.order - b.order).map(item => item.question);
  if (mode === 'all') return shuffled;
  if (mode === 'wrong') {
    return shuffled.filter(q => reviews[q.id]?.lastCorrect === false)
        .slice(0, limit);
  }
  const due = shuffled.filter(q => reviews[q.id] && reviews[q.id].due <= now);
  const unseen = shuffled.filter(q => !reviews[q.id]);
  const early = shuffled.filter(q => reviews[q.id] &&
      reviews[q.id].due > now);
  due.sort((a, b) => Number(reviews[a.id].lastCorrect) -
      Number(reviews[b.id].lastCorrect) || reviews[a.id].due - reviews[b.id].due);
  return [...due, ...unseen, ...early].slice(0, limit);
}

export function validateBank(bank) {
  const types = ['single_choice', 'multiple_choice', 'true_false',
    'fill_blank', 'code_output', 'code_completion'];
  if (bank.schema_version !== 1 || !Array.isArray(bank.questions) ||
      !bank.questions.length) throw new Error('Invalid bank');
  const ids = new Set();
  for (const q of bank.questions) {
    if (!q.id || ids.has(q.id) || !types.includes(q.type) ||
        !q.question || !q.explanation || !q.lesson_id || !q.section ||
        !q.topic || (q.stage !== undefined &&
        !['review', 'preview'].includes(q.stage)) ||
        (q.practice_mode !== undefined && !['mobile', 'desktop'].includes(q.practice_mode)) ||
        (q.estimated_seconds !== undefined && (!Number.isInteger(q.estimated_seconds) || q.estimated_seconds < 1))) throw new Error('Invalid question: ' + q.id);
    ids.add(q.id);
    if (q.type === 'multiple_choice' || q.type === 'single_choice') {
      const answers = Array.isArray(q.answer) ? q.answer : [q.answer];
      if (!Array.isArray(q.options) || q.options.length < 2 ||
          new Set(q.options).size !== q.options.length ||
          !answers.length || !answers.every(a => q.options.includes(a)) ||
          (q.type === 'single_choice' && typeof q.answer !== 'string') ||
          (q.type === 'multiple_choice' && !Array.isArray(q.answer))) {
        throw new Error('Invalid options: ' + q.id);
      }
    } else if (typeof q.answer !== 'string' || !q.answer.trim() ||
        (q.type === 'true_false' && !['true', 'false'].includes(q.answer))) {
      throw new Error('Invalid answer: ' + q.id);
    }
  }
  return bank.questions;
}
