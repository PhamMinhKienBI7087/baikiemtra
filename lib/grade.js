const r4 = (x) => Math.round(x * 10000) / 10000;

// Làm sạch bài làm của học sinh (không tin dữ liệu từ trình duyệt).
export function cleanAnswers(exam, raw) {
  const out = [];
  exam.questions.forEach((q, i) => {
    const a = Array.isArray(raw) ? raw[i] : null;
    if (q.type === 'mcq') out.push(['A', 'B', 'C', 'D'].includes(a) ? a : null);
    else if (q.type === 'tf') out.push(Array.isArray(a) && a.length === 4 ? a.map((v) => (v === true ? true : v === false ? false : null)) : [null, null, null, null]);
    else out.push(typeof a === 'string' ? a.trim().slice(0, 10) : '');
  });
  return out;
}

export function grade(exam, answers) {
  let score = 0;
  const items = exam.questions.map((q, i) => {
    const given = answers[i];
    let earned = 0, full = false, parts = null;
    if (q.type === 'mcq') {
      full = given === q.answer; earned = full ? q.points : 0;
    } else if (q.type === 'tf') {
      parts = q.answer.map((c, k) => given[k] === c);
      const n = parts.filter(Boolean).length;
      earned = q.points * exam.tfScale[n]; full = n === 4;
    } else {
      full = given !== '' && given === q.answer; earned = full ? q.points : 0;
    }
    score += earned; earned = r4(earned);
    return { given, isCorrect: full, earned, max: q.points, parts };
  });
  return { score: r4(score), maxScore: exam.maxScore, items };
}

// Kết quả gửi lại học sinh: kèm đáp án đúng và lời giải.
export function reveal(exam, g) {
  return {
    score: g.score, maxScore: g.maxScore,
    items: g.items.map((it, i) => ({ ...it, correct: exam.questions[i].answer, explanation: exam.questions[i].explanation ?? '' })),
  };
}
