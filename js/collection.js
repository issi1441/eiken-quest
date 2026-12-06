'use strict';

const Collection = (() => {
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const MODES = ['vocabulary', 'grammar', 'listening', 'reading', 'contextual', 'conversation', 'boss'];
  const plain = value => value && typeof value === 'object' && !Array.isArray(value);
  const count = (n, max = 1_000_000_000) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const validDay = value => typeof value === 'string' && DAY.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

  function today(now = Date.now()) {
    return new Date(Number(now) + 9 * 3600000).toISOString().slice(0, 10);
  }

  function fresh() {
    return { questions: {}, days: {}, passages: {}, writing: {}, best: {},
      practice: { completed: 0, reading: 0, listening: 0, both: false }, earned: {}, final: null };
  }

  function check(condition) {
    if (!condition) throw new Error('図鑑・実績の保存データに誤りがあります。');
  }

  function validate(value, ids, writingIds, passageIds = new Set()) {
    check(plain(value));
    for (const key of ['questions', 'days', 'passages', 'writing', 'best', 'practice', 'earned']) check(plain(value[key]));
    for (const [id, entry] of Object.entries(value.questions)) {
      check(ids.has(id) && plain(entry) && count(entry.a) && entry.a > 0 && count(entry.c, entry.a) &&
        count(entry.r, entry.a) && Array.isArray(entry.d) && entry.d.length <= Math.min(2, entry.c) &&
        new Set(entry.d).size === entry.d.length && entry.d.every(validDay));
    }
    for (const [day, entry] of Object.entries(value.days)) {
      check(validDay(day) && plain(entry) && count(entry.a, 10) && typeof entry.w === 'boolean');
    }
    for (const [id, perfect] of Object.entries(value.passages)) check(passageIds.has(id) && typeof perfect === 'boolean');
    for (const [id, day] of Object.entries(value.writing)) check(writingIds.has(id) && validDay(day));
    for (const [mode, score] of Object.entries(value.best)) check(MODES.includes(mode) && count(score, 10));
    const practice = value.practice;
    check(count(practice.completed) && count(practice.reading, 30) && count(practice.listening, 30) &&
      typeof practice.both === 'boolean' && (practice.completed || (!practice.reading && !practice.listening)) &&
      (!practice.both || (practice.completed > 0 && practice.reading >= 24 && practice.listening >= 24)));
    for (const [id, day] of Object.entries(value.earned)) {
      check(/^ach(?:0[0-9]{2}|10[01])$/.test(id) && id !== 'ach000' && (day === null || validDay(day)));
    }
    if (value.final !== null) {
      check(plain(value.final) && validDay(value.final.date) && qualifies(value.final) &&
        Object.keys(value.earned).filter(id => id !== 'ach101').length === 100 &&
        value.earned.ach101 === value.final.date);
    } else check(!Object.hasOwn(value.earned, 'ach101'));
    return value;
  }

  function answer(state, id, correct, reviewing, day) {
    const item = state.questions[id] ||= { a: 0, c: 0, r: 0, d: [] };
    item.a++;
    if (reviewing) item.r++;
    if (correct) {
      item.c++;
      if (item.d.length < 2 && !item.d.includes(day)) item.d.push(day);
    }
    const date = state.days[day] ||= { a: 0, w: false };
    date.a = Math.min(10, date.a + 1);
  }

  function complete(state, mode, score, passage, length) {
    state.best[mode] = Math.max(state.best[mode] || 0, score);
    if (passage) state.passages[passage.id] = Boolean(state.passages[passage.id] || score === length);
  }

  function submitWriting(state, item, text, day) {
    const words = Game.countWords(text);
    if (words < item.minWords || words > item.maxWords) return false;
    state.writing[item.id] ||= day;
    (state.days[day] ||= { a: 0, w: false }).w = true;
    return true;
  }

  function metrics(progress, catalog) {
    const s = progress.collection;
    const ids = Object.entries(s.questions).filter(([, item]) => item.c > 0);
    const correct = test => ids.filter(([id]) => test(catalog.questions.get(id) || {}));
    const distinct = mode => correct(q => q.mode === mode).length;
    const mastery = mode => ids.filter(([id, item]) => item.d.length === 2 &&
      (!mode || catalog.questions.get(id)?.mode === mode)).length;
    const perfect = type => Object.entries(s.passages).filter(([id, done]) =>
      done && catalog.passages.get(id)?.type === type).length;
    const writing = type => Object.keys(s.writing).filter(id => catalog.writing.get(id)?.type === type).length;
    return {
      answersTotal: progress.answered, correctTotal: progress.correct, clearedQuests: progress.stages,
      clearedVocabulary: Records.fieldStats(progress, 'vocabulary').stages,
      clearedGrammar: progress.grammar.stages, clearedListening: progress.listening.stages, clearedMixed: progress.bossStages,
      distinctCorrectVocabulary: distinct('vocabulary'), distinctCorrectIdioms: correct(q => q.mode === 'vocabulary' && q.category === '熟語').length,
      distinctCorrectGrammar: distinct('grammar'), distinctCorrectContextual: distinct('contextual'),
      distinctCorrectConversation: distinct('conversation'), distinctCorrectListening: distinct('listening'),
      distinctCorrectListeningPart1: correct(q => q.mode === 'listening' && q.part === 1).length,
      distinctCorrectListeningPart2: correct(q => q.mode === 'listening' && q.part === 2).length,
      distinctCorrectListeningPart3: correct(q => q.mode === 'listening' && q.part === 3).length,
      distinctCorrectReading: distinct('reading'), distinctCompletedPassages: Object.keys(s.passages).length,
      perfectNoticePassages: perfect('notice'), perfectEmailPassages: perfect('email'), perfectStoryPassages: perfect('story'),
      validEmailSubmissions: writing('email'), validOpinionSubmissions: writing('opinion'),
      spacedMasteredIds: mastery(), spacedMasteredVocabulary: mastery('vocabulary'),
      spacedMasteredGrammar: mastery('grammar'), spacedMasteredListening: mastery('listening'),
      studyDays: Object.values(s.days).filter(day => day.a === 10 || day.w).length,
      fieldsPracticed: ['vocabulary', 'grammar', 'listening', 'reading'].filter(mode => distinct(mode) > 0).length,
      bestVocabularyQuestCorrect: s.best.vocabulary || 0, bestGrammarQuestCorrect: s.best.grammar || 0,
      bestListeningQuestCorrect: s.best.listening || 0, bestMixedQuestCorrect: s.best.boss || 0,
      practiceExamsCompleted: s.practice.completed, bestPracticeReadingCorrect: s.practice.reading,
      bestPracticeListeningCorrect: s.practice.listening, practiceExamBoth80: Number(s.practice.both),
      finalTrialPassed: Number(Boolean(s.final)),
    };
  }

  function unlocks(items, values, earned) {
    return items.filter(item => !Object.hasOwn(earned, item.achievementId) &&
      values[item.condition.metric] >= item.condition.target);
  }

  function ordinaryCount(state, equipment) {
    return equipment.items.filter(item => item.id !== equipment.finalId && Object.hasOwn(state.earned, item.achievementId)).length;
  }

  function qualifies(result) {
    return result.inTime === true && count(result.reading, 30) && result.reading >= 27 &&
      count(result.listening, 30) && result.listening >= 27 && result.writing === true;
  }

  function completeExam(state, equipment, result, final, day) {
    if (final) {
      if (!state.final && ordinaryCount(state, equipment) === equipment.ordinaryCount && qualifies(result)) {
        state.final = { reading: result.reading, listening: result.listening, writing: true, inTime: true, date: day };
      }
    } else {
      const p = state.practice;
      p.completed++;
      p.reading = Math.max(p.reading, result.reading);
      p.listening = Math.max(p.listening, result.listening);
      p.both ||= result.reading >= 24 && result.listening >= 24;
    }
  }

  function priority(state, bank, review, order, day) {
    if (order === 'review') return review;
    return bank.filter(q => {
      const item = state.questions[q.id];
      if (order === 'new') return !item?.a;
      if (order === 'correct') return item?.c;
      return item?.d.length === 1 && !item.d.includes(day);
    }).map(q => q.id);
  }

  return Object.freeze({ today, fresh, validate, answer, complete, submitWriting, metrics, unlocks,
    ordinaryCount, completeExam, qualifies, priority });
})();
