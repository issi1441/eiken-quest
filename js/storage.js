'use strict';

const Records = (() => {
  const KEY = 'eiken-quest:progress';
  const PREVIOUS_KEY = KEY + ':previous';
  const VERSION = 6;
  const HISTORY_LIMIT = 100;
  const LIMIT = 1_000_000_000;
  const FILE_LIMIT = 2_000_000;
  const DRAFT_LIMIT = 3000;
  const BREAKDOWN = ['grammar', 'listening', 'reading', 'contextual', 'conversation'];

  function emptyField() {
    return { stages: 0, answered: 0, correct: 0 };
  }

  function fresh() {
    return {
      version: VERSION, updatedAt: 0, examHistory: [], checkpoint: null, xp: 0, stages: 0, bestCombo: 0,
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
    if (!data || ![1, 2, 3, 4, 5, VERSION].includes(data.version) ||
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
    if (data.version >= 4) result.collection = Collection.validate(data.collection, validIds, writingIds, passageIds);
    if (data.version >= 5) {
      if (!counter(data.updatedAt, 8_640_000_000_000_000) || !Array.isArray(data.examHistory) ||
          data.examHistory.length > HISTORY_LIMIT || !data.examHistory.every(entry => entry &&
            ['practice', 'mock', 'final'].includes(entry.kind) && counter(entry.at, 8_640_000_000_000_000) &&
            counter(entry.reading, 30) && counter(entry.listening, 30) &&
            typeof entry.writing === 'boolean' && typeof entry.inTime === 'boolean' &&
            (data.version === 5 || (entry.kind === 'mock' ? counter(entry.mockNumber, 5) && entry.mockNumber > 0 : !Object.hasOwn(entry, 'mockNumber'))))) {
        throw new Error('試験記録の形式が不正です。');
      }
      result.updatedAt = data.updatedAt;
      result.examHistory = data.examHistory.map(entry => data.version === 5 && entry.kind === 'mock'
        ? { ...entry, mockNumber: 1 } : entry);
      result.checkpoint = parseCheckpoint(data.checkpoint, result.collection);
    }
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
    if (entries.length > 500 || entries.some(([id, draft]) =>
      !/^[a-z0-9-]{1,64}$/.test(id) || !draft || typeof draft.text !== 'string' ||
      draft.text.length > DRAFT_LIMIT || typeof draft.completed !== 'boolean' ||
      (draft.completed && Game.countWords(draft.text) === 0))) {
      throw new Error('作文の下書きの形式が不正です。');
    }
    return Object.fromEntries(entries.filter(([id]) => writingIds.has(id)).map(([id, draft]) =>
      [id, { text: draft.text, completed: draft.completed }]));
  }

  function parseCheckpoint(value, collection) {
    if (value === null) return null;
    const max = { written: 31, ready: 0, listening: 29 };
    if (!value || !Object.hasOwn(max, value.phase) || !counter(value.index, max[value.phase]) ||
        !counter(value.deadline, 8_640_000_000_000_000) || typeof value.inTime !== 'boolean' ||
        !counter(value.heard, 2) || Object.keys(collection.earned).filter(id => id !== 'ach101').length !== 100 ||
        !value.answers || typeof value.answers !== 'object' || Array.isArray(value.answers) ||
        Object.entries(value.answers).length > 62 || !Object.entries(value.answers).every(([id, answer]) =>
          /^final-[a-z0-9-]{1,56}$/.test(id) && typeof answer === 'string' && answer.length <= DRAFT_LIMIT) ||
        !value.checks || typeof value.checks !== 'object' || Array.isArray(value.checks) ||
        Object.entries(value.checks).length > 2 || !Object.entries(value.checks).every(([id, checks]) =>
          /^final-[a-z0-9-]{1,56}$/.test(id) && checks && typeof checks === 'object' &&
          Object.entries(checks).every(([index, checked]) => /^[0-2]$/.test(index) && typeof checked === 'boolean'))) {
      throw new Error('中断された試験の記録が不正です。');
    }
    return value;
  }

  function recordExam(data, result, kind, now = Date.now(), mockNumber = 1) {
    data.examHistory.unshift({ kind, at: now, reading: result.reading,
      listening: result.listening, writing: result.writing, inTime: result.inTime,
      ...(kind === 'mock' ? { mockNumber } : {}) });
    data.examHistory.length = Math.min(data.examHistory.length, HISTORY_LIMIT);
  }

  function exportText(data, now) {
    return serialize({ ...data, backedUpAt: now });
  }

  function readBackup(text, ...ids) {
    const data = parse(text, ...ids);
    const { backedUpAt } = JSON.parse(text);
    if (backedUpAt !== undefined && !counter(backedUpAt, 8_640_000_000_000_000)) throw new Error('保存日時が不正です。');
    return { data, backedUpAt };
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
      const recovered = previous(validIds, writingIds, passageIds);
      return { data: recovered || fresh(), issue: recovered ? 'recoverable' : 'invalid' };
    }
  }

  function previous(...ids) {
    try { return parse(localStorage.getItem(PREVIOUS_KEY), ...ids); }
    catch { return null; }
  }

  function save(data, ids) {
    try {
      let old;
      if (ids) try {
        old = localStorage.getItem(KEY);
        if (old !== null) parse(old, ...ids);
      } catch { old = undefined; }
      const serialized = serialize(data);
      if (old === serialized) return true;
      localStorage.setItem(KEY, serialized);
      if (old) try { localStorage.setItem(PREVIOUS_KEY, old); }
      catch { /* The current record has already been saved. */ }
      return true;
    } catch {
      return false;
    }
  }

  return Object.freeze({ FILE_LIMIT, DRAFT_LIMIT, fieldStats, parse, serialize, exportText, readBackup, recordExam, load, previous, save });
})();
