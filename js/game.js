'use strict';

const Game = (() => {
  const STAGE_SIZE = 10;
  const POINTS_PER_LEVEL = 100;
  const ENEMY_HP = 100;
  const QUESTION_FIELDS = [
    'id', 'grade', 'category', 'difficulty', 'question', 'correctAnswer',
    'translation', 'explanation',
  ];

  const MODE_FIELDS = {
    vocabulary: ['example', 'exampleTranslation', 'audioText'],
    grammar: ['grammar'],
    listening: [],
  };
  const BLANK = '(　)';

  function completeSentence(question) {
    return question.question.replace(BLANK, () => question.correctAnswer);
  }

  function validateQuestions(questions, mode = 'vocabulary') {
    if (!Array.isArray(questions) || questions.length < STAGE_SIZE) {
      throw new Error('教材の問題数が不足しています。');
    }
    const fields = [...QUESTION_FIELDS, ...MODE_FIELDS[mode]];
    const ids = new Set();
    for (const question of questions) {
      if (!question || !fields.every(key =>
        typeof question[key] === 'string' && question[key].trim()) ||
        !/^[a-z0-9-]+$/.test(question.id) || ids.has(question.id) ||
        question.grade !== '3' || !Array.isArray(question.choices) ||
        question.choices.length !== (mode === 'listening' && question.part === 1 ? 3 : 4) ||
        new Set(question.choices).size !== question.choices.length ||
        !question.choices.every(choice => typeof choice === 'string' && choice.trim()) ||
        !question.choices.includes(question.correctAnswer) ||
        (mode === 'grammar' && question.question.split(BLANK).length !== 2) ||
        (mode === 'listening' && (!([1, 2, 3].includes(question.part)) ||
          !Array.isArray(question.script) || !question.script.length ||
          !question.script.every(line => line && nonempty(line.text) && nonempty(line.speaker))))) {
        throw new Error('教材の形式にエラーがあります。');
      }
      ids.add(question.id);
    }
    return questions;
  }

  function nonempty(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function validateReading(passages) {
    if (!Array.isArray(passages) || !passages.length) throw new Error('読解教材がありません。');
    for (const passage of passages) {
      if (!passage || !['id', 'title', 'passage', 'translation', 'type'].every(key => nonempty(passage[key])) ||
        passage.grade !== '3' || !Array.isArray(passage.questions) || passage.questions.length < 2 ||
        !passage.questions.every(item => item && ['id', 'question', 'correctAnswer', 'explanation'].every(key =>
          nonempty(item[key])) && Array.isArray(item.choices) && item.choices.length === 4 &&
          item.choices.every(nonempty) && new Set(item.choices).size === 4 && item.choices.includes(item.correctAnswer))) {
        throw new Error('読解教材の形式にエラーがあります。');
      }
    }
    return passages;
  }

  function countWords(text) {
    return (text.match(/[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*/g) || []).length;
  }

  function validateWriting(items) {
    if (!Array.isArray(items) || !items.length) throw new Error('英作文教材がありません。');
    for (const item of items) {
      const email = item?.type === 'email';
      if (!item || !(email || item.type === 'opinion') || item.grade !== '3' ||
        !['id', 'prompt', 'sample'].every(key => nonempty(item[key])) ||
        !Array.isArray(item.checkpoints) || !item.checkpoints.every(nonempty) ||
        item.checkpoints.length !== (email ? 2 : 3) ||
        item.minWords !== (email ? 15 : 25) || item.maxWords !== (email ? 25 : 35) ||
        countWords(item.sample) < item.minWords || countWords(item.sample) > item.maxWords ||
        (email && (!Array.isArray(item.questions) || item.questions.length !== 2 ||
          !item.questions.every(question => nonempty(question) && item.prompt.includes(question))))) {
        throw new Error('英作文教材の形式にエラーがあります。');
      }
    }
    return items;
  }

  function shuffle(items, random) {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function select(questions, reviewIds, limit, random) {
    const priority = new Set(reviewIds);
    const review = questions.filter(question => priority.has(question.id));
    const other = questions.filter(question => !priority.has(question.id));
    return [...shuffle(review, random), ...shuffle(other, random)].slice(0, limit);
  }

  function createStage(questions, reviewIds, random = Math.random) {
    return prepareStage(select(questions, reviewIds, STAGE_SIZE, random), random);
  }

  function createListeningStage(questions, reviewIds, random = Math.random) {
    return prepareStage([4, 3, 3].flatMap((count, index) =>
      select(questions.filter(question => question.part === index + 1), reviewIds, count, random)), random);
  }

  function createBossStage(banks, reviewIds, random = Math.random) {
    const quotas = { vocabulary: 3, grammar: 3, reading: 2, listening: 2 };
    const selected = Object.entries(quotas).flatMap(([mode, count]) =>
      select(banks[mode], reviewIds, count, random));
    return prepareStage(shuffle(selected, random), random);
  }

  function prepareStage(questions, random = Math.random) {
    return {
      questions: questions.map(question => ({
        ...question,
        choices: shuffle(question.choices, random),
      })),
      index: 0,
      hp: ENEMY_HP,
      combo: 0,
      answers: [],
      bestCombo: 0,
      correct: 0,
      xp: 0,
      answered: false,
      finished: false,
    };
  }

  function answer(stage, choice) {
    if (stage.finished || stage.answered) return null;
    const question = stage.questions[stage.index];
    if (!question.choices.includes(choice)) return null;

    stage.answered = true;
    const correct = choice === question.correctAnswer;
    stage.combo = correct ? stage.combo + 1 : 0;
    const earned = correct ? 10 + 2 * (stage.combo - 1) : 0;
    const damage = correct ? Math.min(stage.hp, 10 + Math.min(stage.combo - 1, 5) * 2) : 0;
    stage.hp -= damage;
    stage.xp += earned;
    stage.correct += Number(correct);
    stage.bestCombo = Math.max(stage.bestCombo, stage.combo);
    const result = { id: question.id, correct, earned, damage };
    stage.answers.push({ question, choice, correct });
    return result;
  }

  function advance(stage) {
    if (!stage.answered || stage.finished) return false;
    if (stage.index + 1 === stage.questions.length) {
      stage.finished = true;
    } else {
      stage.index++;
      stage.answered = false;
    }
    return true;
  }

  function level(xp) {
    return 1 + Math.floor(xp / POINTS_PER_LEVEL);
  }

  function daysUntilExam(now = new Date()) {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((Date.UTC(2027, 0, 23) - today) / 86400000);
  }

  return Object.freeze({
    STAGE_SIZE, ENEMY_HP, validateQuestions, validateReading, validateWriting, countWords,
    completeSentence, createStage, createListeningStage, createBossStage, prepareStage,
    answer, advance, level, daysUntilExam,
  });
})();
