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

export function pathQuestions(bank, units, random = Math.random,
    reviews = {}, seen = {}, retryIds = []) {
  const limit = units.length === 1 ? 5 : 10;
  const eligible = units.flatMap(unit => unitQuestions(bank, unit));
  const priority = new Set(retryIds);
  const lastSeen = q => Math.max(seen[q.id] ?? 0, reviews[q.id]?.lastAt ?? 0);
  const wrong = shuffle(eligible.filter(q => priority.has(q.id) ||
      reviews[q.id]?.lastCorrect === false), random);
  wrong.sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)) ||
      lastSeen(a) - lastSeen(b));
  const result = wrong.slice(0, Math.floor(limit * 0.4));
  const selected = new Set(result.map(q => q.id));
  const unitFor = q => units.findIndex(unit => unitQuestions([q], unit).length);
  const counts = units.map((_, i) => result.filter(q => unitFor(q) === i).length);
  const fresh = shuffle(eligible.filter(q => !selected.has(q.id) &&
      !seen[q.id] && !reviews[q.id] && !priority.has(q.id)), random);
  const remaining = shuffle(eligible.filter(q => !selected.has(q.id)), random)
      .sort((a,b) => lastSeen(a) - lastSeen(b));
  function fill(pool) {
    while (result.length < limit && pool.length) {
      pool.sort((a,b) => counts[unitFor(a)] - counts[unitFor(b)]);
      const q = pool.shift();
      if (selected.has(q.id)) continue;
      selected.add(q.id);
      result.push(q);
      ++counts[unitFor(q)];
    }
  }
  fill(fresh);
  fill(remaining);
  return shuffle(result, random);
}

export function alternative(bank, question, used, unit, random = Math.random,
    reviews = {}, seen = {}) {
  const pool = unitQuestions(bank, unit).filter(q =>
      q.id !== question.id && !used.has(q.id));
  const ranked = shuffle(pool, random).sort((a, b) =>
      Number(b.topic === question.topic) - Number(a.topic === question.topic) ||
      Number(Boolean(seen[a.id] || reviews[a.id])) - Number(Boolean(seen[b.id] || reviews[b.id])) ||
      Math.max(seen[a.id] ?? 0, reviews[a.id]?.lastAt ?? 0) -
      Math.max(seen[b.id] ?? 0, reviews[b.id]?.lastAt ?? 0));
  return ranked[0] ?? null;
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
