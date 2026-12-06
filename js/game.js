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
        question.choices.length !== 4 || new Set(question.choices).size !== 4 ||
        !question.choices.every(choice => typeof choice === 'string' && choice.trim()) ||
        !question.choices.includes(question.correctAnswer) ||
        (mode === 'grammar' && question.question.split(BLANK).length !== 2)) {
        throw new Error('教材の形式にエラーがあります。');
      }
      ids.add(question.id);
    }
    return questions;
  }

  function shuffle(items, random) {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function createStage(questions, reviewIds, random = Math.random) {
    const priority = new Set(reviewIds);
    const review = questions.filter(question => priority.has(question.id));
    const other = questions.filter(question => !priority.has(question.id));
    const selection = [...shuffle(review, random), ...shuffle(other, random)];
    return {
      questions: selection.slice(0, STAGE_SIZE).map(question => ({
        ...question,
        choices: shuffle(question.choices, random),
      })),
      index: 0,
      hp: ENEMY_HP,
      combo: 0,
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
    return { id: question.id, correct, earned, damage };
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
    STAGE_SIZE, ENEMY_HP, validateQuestions, completeSentence, createStage, answer, advance, level, daysUntilExam,
  });
})();
