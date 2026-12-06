'use strict';

const Records = (() => {
  const KEY = 'eiken-quest:progress';
  const VERSION = 1;
  const LIMIT = 1_000_000_000;
  const FILE_LIMIT = 1_000_000;

  function fresh() {
    return {
      version: VERSION, xp: 0, stages: 0, bestCombo: 0,
      answered: 0, correct: 0, review: [], audio: true,
    };
  }

  function counter(value, max = LIMIT) {
    return Number.isSafeInteger(value) && value >= 0 && value <= max;
  }

  function parse(text, validIds) {
    if (typeof text !== 'string' || text.length > FILE_LIMIT) {
      throw new Error('学習記録のファイルが大きすぎます。');
    }
    const data = JSON.parse(text);
    if (!data || data.version !== VERSION ||
      !counter(data.xp) || !counter(data.stages) || !counter(data.bestCombo, Game.STAGE_SIZE) ||
      !counter(data.answered) || !counter(data.correct, data.answered) ||
      data.bestCombo > data.correct || data.stages * Game.STAGE_SIZE > data.answered ||
      typeof data.audio !== 'boolean' || !Array.isArray(data.review) ||
      data.review.length > 5000 || new Set(data.review).size !== data.review.length ||
      !data.review.every(id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))) {
      throw new Error('学習記録の形式またはバージョンが対応していません。');
    }
    return {
      version: VERSION, xp: data.xp, stages: data.stages, bestCombo: data.bestCombo,
      answered: data.answered, correct: data.correct,
      review: data.review.filter(id => validIds.has(id)), audio: data.audio,
    };
  }

  function serialize(data) {
    return JSON.stringify(data, null, 2);
  }

  function load(validIds) {
    let text;
    try {
      text = localStorage.getItem(KEY);
    } catch {
      return { data: fresh(), issue: 'unavailable' };
    }
    if (text === null) return { data: fresh(), issue: null };
    try {
      return { data: parse(text, validIds), issue: null };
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

  return Object.freeze({ FILE_LIMIT, parse, serialize, load, save });
})();
