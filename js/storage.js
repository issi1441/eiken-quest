'use strict';

const Records = (() => {
  const KEY = 'eiken-quest:release:progress';
  const PREVIOUS_KEY = KEY + ':previous';
  const VERSION = 8;
  const BACKUP_FORMAT = 'eiken-quest-release';
  let generation = 0;
  let snapshot;
  let conflict = false;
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
      version: VERSION, newEquipment: [], updatedAt: 0, examHistory: [], checkpoint: null, xp: 0, stages: 0, bestCombo: 0,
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
    if (!data || ![1, 2, 3, 4, 5, 6, 7, VERSION].includes(data.version) ||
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
    if (data.version >= 8) {
      const pending = data.newEquipment;
      if (!Array.isArray(pending) || pending.length > 101 || new Set(pending).size !== pending.length ||
          !pending.every(id => typeof id === 'string' && Object.hasOwn(result.collection.earned, id))) {
        throw new Error('新着装備の記録が不正です。');
      }
      result.newEquipment = pending.slice();
    }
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
    return serialize({ ...data, format: BACKUP_FORMAT, backedUpAt: now });
  }

  function readBackup(text, ...ids) {
    if (typeof text !== 'string' || text.length > FILE_LIMIT) throw new Error('ファイル形式が不正です。');
    const payload = JSON.parse(text);
    if (payload?.format !== BACKUP_FORMAT || !(payload.version >= 7)) {
      throw Object.assign(new Error('正式版のバックアップが必要です。'), { code: 'backup-edition' });
    }
    const data = parse(text, ...ids);
    const { backedUpAt } = payload;
    if (backedUpAt !== undefined && !counter(backedUpAt, 8_640_000_000_000_000)) throw new Error('保存日時が不正です。');
    return { data, backedUpAt };
  }

  function serialize(data) {
    return JSON.stringify(data, null, 2);
  }

  function storedGeneration(text) {
    try {
      const value = JSON.parse(text)?.resetGeneration;
      return counter(value, Number.MAX_SAFE_INTEGER) ? value : 0;
    } catch { return 0; }
  }

  function load(validIds, writingIds, passageIds) {
    let text;
    try {
      text = localStorage.getItem(KEY);
    } catch {
      return { data: fresh(), issue: 'unavailable' };
    }
    snapshot = text;
    conflict = false;
    generation = storedGeneration(text);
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

  // Compare the exact persisted record, not timestamps (which may coincide).
  // A stale tab must never replace a newer snapshot during ordinary use.
  function hasConflict() {
    if (conflict) return true;
    try {
      if (snapshot !== undefined && localStorage.getItem(KEY) !== snapshot) conflict = true;
    } catch { /* Storage errors are handled separately by save/reset. */ }
    return conflict;
  }

  function save(data, ids) {
    try {
      let old = localStorage.getItem(KEY);
      if (conflict || (snapshot !== undefined && old !== snapshot) || storedGeneration(old) !== generation) {
        conflict = true;
        return false;
      }
      if (ids && old !== null) try { parse(old, ...ids); }
      catch { old = undefined; }
      const serialized = serialize(generation ? { ...data, resetGeneration: generation } : data);
      if (old === serialized) { snapshot = serialized; return true; }
      localStorage.setItem(KEY, serialized);
      snapshot = serialized;
      if (old) try { localStorage.setItem(PREVIOUS_KEY, old); }
      catch { /* The current record has already been saved. */ }
      return true;
    } catch {
      return false;
    }
  }

  function reset() {
    try {
      const current = localStorage.getItem(KEY);
      if (conflict || (snapshot !== undefined && current !== snapshot) || storedGeneration(current) !== generation) {
        conflict = true;
        return null;
      }
      const next = storedGeneration(current) + 1;
      const recovery = localStorage.getItem(PREVIOUS_KEY);
      const data = fresh();
      localStorage.removeItem(PREVIOUS_KEY);
      try {
        localStorage.setItem(KEY, serialize({ ...data, resetGeneration: next }));
      } catch (error) {
        if (recovery !== null) localStorage.setItem(PREVIOUS_KEY, recovery);
        throw error;
      }
      generation = next;
      snapshot = localStorage.getItem(KEY);
      return data;
    } catch { return null; }
  }

  function resetInAnotherTab(event) {
    return event.key === KEY && storedGeneration(event.newValue) > generation;
  }

  return Object.freeze({ FILE_LIMIT, DRAFT_LIMIT, fieldStats, parse, serialize, exportText, readBackup,
    recordExam, load, previous, save, reset, resetInAnotherTab, hasConflict });
})();
