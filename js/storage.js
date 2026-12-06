'use strict';

const Records = (() => {
  const KEY = 'eiken-quest:progress';
  const VERSION = 4;
  const LIMIT = 1_000_000_000;
  const FILE_LIMIT = 2_000_000;
  const DRAFT_LIMIT = 3000;
  const BREAKDOWN = ['grammar', 'listening', 'reading', 'contextual', 'conversation'];

  function emptyField() {
    return { stages: 0, answered: 0, correct: 0 };
  }

  function fresh() {
    return {
      version: VERSION, xp: 0, stages: 0, bestCombo: 0,
      answered: 0, correct: 0, review: [], audio: true,
      grammar: emptyField(), listening: emptyField(), reading: emptyField(),
      bossStages: 0, drafts: {}, contextual: emptyField(), conversation: emptyField(), collection: Collection.fresh(),
    };
  }

  function counter(value, max = LIMIT) {
    return Number.isSafeInteger(value) && value >= 0 && value <= max;
  }

  function fieldStats(data, mode) {
    if (mode !== 'vocabulary') return data[mode];
    const totals = { stages: data.stages - data.bossStages, answered: data.answered, correct: data.correct };
    for (const field of BREAKDOWN) {
      for (const key of Object.keys(totals)) totals[key] -= data[field][key];
    }
    return totals;
  }

  function parse(text, validIds, writingIds = new Set(), passageIds = new Set()) {
    if (typeof text !== 'string' || text.length > FILE_LIMIT) {
      throw new Error('学習記録のファイルが大きすぎます。');
    }
    const data = JSON.parse(text);
    if (!data || ![1, 2, 3, VERSION].includes(data.version) ||
      !counter(data.xp) || !counter(data.stages) || !counter(data.bestCombo, Game.STAGE_SIZE) ||
      !counter(data.answered) || !counter(data.correct, data.answered) ||
      data.bestCombo > data.correct ||
      typeof data.audio !== 'boolean' || !Array.isArray(data.review) ||
      data.review.length > 5000 || new Set(data.review).size !== data.review.length ||
      !data.review.every(id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))) {
      throw new Error('学習記録の形式またはバージョンが対応していません。');
    }
    const result = {
      ...fresh(), xp: data.xp, stages: data.stages, bestCombo: data.bestCombo,
      answered: data.answered, correct: data.correct,
      review: data.review.filter(id => validIds.has(id)), audio: data.audio,
    };
    for (const mode of BREAKDOWN) {
      if (data.version < (mode === 'grammar' ? 2 : ['contextual', 'conversation'].includes(mode) ? 4 : 3)) continue;
      const field = data[mode];
      if (!field || !counter(field.stages, data.stages) || !counter(field.answered, data.answered) ||
        !counter(field.correct, field.answered)) {
        throw new Error('学習記録の種別ごとの集計が一致しません。');
      }
      result[mode] = { stages: field.stages, answered: field.answered, correct: field.correct };
    }
    if (data.version >= 3) {
      if (!counter(data.bossStages, data.stages)) throw new Error('総合クエストの集計が不正です。');
      result.bossStages = data.bossStages;
      result.drafts = parseDrafts(data.drafts, writingIds);
    }
    if (data.version === VERSION) result.collection = Collection.validate(data.collection, validIds, writingIds, passageIds);
    const vocabulary = fieldStats(result, 'vocabulary');
    if (!counter(vocabulary.stages) || !counter(vocabulary.answered) ||
      !counter(vocabulary.correct, vocabulary.answered)) {
      throw new Error('学習記録の種別ごとの集計が一致しません。');
    }
    const bossQuota = { vocabulary: 3, grammar: 3, listening: 2, reading: 2, contextual: 0, conversation: 0 };
    for (const [mode, quota] of Object.entries(bossQuota)) {
      const field = fieldStats(result, mode);
      const minimum = field.stages * (mode === 'reading' ? 2 : Game.STAGE_SIZE) + result.bossStages * quota;
      if (minimum > field.answered) throw new Error('学習記録の完走回数と回答数が一致しません。');
    }
    return result;
  }

  function parseDrafts(drafts, writingIds) {
    if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) {
      throw new Error('作文の下書きの形式が不正です。');
    }
    const entries = Object.entries(drafts);
    if (entries.length > 100 || entries.some(([id, draft]) =>
      !/^[a-z0-9-]{1,64}$/.test(id) || !draft || typeof draft.text !== 'string' ||
      draft.text.length > DRAFT_LIMIT || typeof draft.completed !== 'boolean' ||
      (draft.completed && Game.countWords(draft.text) === 0))) {
      throw new Error('作文の下書きの形式が不正です。');
    }
    return Object.fromEntries(entries.filter(([id]) => writingIds.has(id)).map(([id, draft]) =>
      [id, { text: draft.text, completed: draft.completed }]));
  }

  function serialize(data) {
    return JSON.stringify(data, null, 2);
  }

  function load(validIds, writingIds, passageIds) {
    let text;
    try {
      text = localStorage.getItem(KEY);
    } catch {
      return { data: fresh(), issue: 'unavailable' };
    }
    if (text === null) return { data: fresh(), issue: null };
    try {
      return { data: parse(text, validIds, writingIds, passageIds), issue: null };
    } catch {
      return { data: fresh(), issue: 'invalid' };
    }
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, serialize(data));
      return true;
    } catch {
      return false;
    }
  }

  return Object.freeze({ FILE_LIMIT, DRAFT_LIMIT, fieldStats, parse, serialize, load, save });
})();
