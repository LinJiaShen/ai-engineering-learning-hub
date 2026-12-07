export function unitQuestions(bank, unit) {
  return bank.filter(q => q.lesson_id === unit.lesson_id &&
      (q.unit_id ? q.unit_id === unit.id : q.section === unit.section));
}

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function pathQuestions(bank, units, random = Math.random) {
  const pools = units.map(unit => shuffle(unitQuestions(bank, unit), random));
  const limit = units.length === 1 ? 5 : 10;
  const result = [];
  while (result.length < limit && pools.some(pool => pool.length)) {
    for (const pool of pools) {
      if (pool.length && result.length < limit) result.push(pool.shift());
    }
  }
  return shuffle(result, random);
}

export function alternative(bank, question, used, unit, random = Math.random) {
  const pool = unitQuestions(bank, unit).filter(q =>
      q.id !== question.id && !used.has(q.id));
  return shuffle(pool.filter(q => q.topic === question.topic), random)[0] ??
      shuffle(pool, random)[0] ?? null;
}

export function passed(correct, total) {
  return total > 0 && correct / total >= 0.8;
}

export function unlocked(unit, curriculum, progress) {
  const index = curriculum.lessons.findIndex(item => item.id === unit.id);
  if (index === 0) return true;
  if (index < 0) return false;
  const previous = curriculum.lessons[index - 1];
  if (previous.chapter !== unit.chapter) {
    return Boolean(progress['chapter-' + previous.chapter]?.passed);
  }
  return Boolean(progress[previous.id]?.passed);
}

export function mastery(record, reviews, questions, now = Date.now()) {
  if (!record?.read && !record?.passed) return 0;
  if (!record.passed) return 1;
  if ((record.passes ?? 0) < 2) return 2;
  const retained = questions.filter(q => {
    const r = reviews[q.id];
    return r?.lastCorrect && r.stage >= 2;
  }).length;
  return retained >= Math.min(3, questions.length) && questions.length &&
      now - record.firstPassedAt >= 7 * 86400000 ? 4 : 3;
}

export function recordPass(previous, correct, total, now = Date.now()) {
  const success = passed(correct, total);
  return {...previous, read: true, passed: Boolean(previous?.passed || success),
    attempts: (previous?.attempts ?? 0) + 1,
    passes: (previous?.passes ?? 0) + Number(success),
    firstPassedAt: previous?.firstPassedAt ?? (success ? now : null),
    lastScore: Math.round(correct / total * 100)};
}
