'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const questions = JSON.parse(read('data/vocabulary.json'));
const ids = new Set(questions.map(question => question.id));
const workerSource = read('sw.js');
const scope = 'https://example.test/eiken-quest/';

function gameContext(localStorage) {
  const context = vm.createContext({ localStorage });
  vm.runInContext(read('js/game.js') + '\n' + read('js/storage.js'), context);
  return vm.runInContext('({ Game, Records })', context);
}

const { Game } = gameContext();
const makeStage = () => Game.createStage(questions, [], () => 0.5);
const current = stage => stage.questions[stage.index];
const wrong = question => question.choices.find(choice => choice !== question.correctAnswer);

test('JavaScript syntax and JSON structure', () => {
  for (const file of ['js/app.js', 'js/game.js', 'js/storage.js', 'js/audio.js', 'sw.js']) {
    execFileSync(process.execPath, ['--check', path.join(root, file)]);
  }
  assert.equal(JSON.parse(read('manifest.webmanifest')).display, 'standalone');
  assert.equal(Game.validateQuestions(questions), questions);
  assert.equal(questions.length, 20);
  assert.equal(ids.size, 20);
  for (const item of questions) {
    assert.equal(item.translation, item.correctAnswer);
    assert.equal(item.choices.filter(choice => choice === item.correctAnswer).length, 1);
  }
  assert.throws(() => Game.validateQuestions([...questions, questions[0]]));
  assert.throws(() => Game.validateQuestions([{ ...questions[0], correctAnswer: '?' }, ...questions.slice(1)]));
});

test('Randomized unique questions and independent choices, prioritizing review', () => {
  const review = ['q05', 'q20', 'q12'];
  const first = Game.createStage(questions, review, () => 0);
  const second = Game.createStage(questions, review, () => 0.99);
  assert.equal(first.questions.length, 10);
  assert.equal(new Set(first.questions.map(item => item.id)).size, 10);
  assert.deepEqual([...first.questions.slice(0, 3).map(item => item.id)].sort(), [...review].sort());
  assert.notDeepEqual(first.questions.map(item => item.id), second.questions.map(item => item.id));
  assert.notDeepEqual(first.questions[0].choices, questions.find(item => item.id === first.questions[0].id).choices);
  const largeReview = questions.slice(0, 12).map(item => item.id);
  assert.ok(Game.createStage(questions, largeReview).questions.every(item => largeReview.includes(item.id)));
});

test('Grading, HP, combo, XP, level, invalid choices and duplicate guards', () => {
  const stage = makeStage();
  assert.equal(Game.advance(stage), false);
  assert.equal(Game.answer(stage, 'invalid'), null);
  assert.equal(Game.answer(stage, current(stage).correctAnswer).earned, 10);
  assert.equal(Game.answer(stage, current(stage).correctAnswer), null);
  assert.equal(stage.hp, 90);
  assert.equal(stage.xp, 10);
  assert.equal(stage.combo, 1);
  assert.equal(Game.advance(stage), true);
  assert.equal(Game.advance(stage), false);
  assert.equal(Game.answer(stage, current(stage).correctAnswer).damage, 12);
  assert.equal(stage.xp, 22);
  Game.advance(stage);
  assert.equal(Game.answer(stage, wrong(current(stage))).correct, false);
  assert.equal(stage.combo, 0);
  assert.equal(stage.bestCombo, 2);
  assert.equal(stage.hp, 78);
  Game.advance(stage);
  assert.equal(Game.answer(stage, current(stage).correctAnswer).earned, 10);
  assert.equal(Game.level(99), 1);
  assert.equal(Game.level(100), 2);
});

test('All-correct and all-incorrect sessions finish after exactly ten questions', () => {
  for (const allCorrect of [true, false]) {
    const stage = makeStage();
    for (let index = 0; index < 10; index++) {
      assert.equal(stage.index, index);
      assert.equal(stage.finished, false);
      Game.answer(stage, allCorrect ? current(stage).correctAnswer : wrong(current(stage)));
      assert.equal(Game.advance(stage), true);
    }
    assert.equal(stage.finished, true);
    assert.equal(stage.hp, allCorrect ? 0 : 100);
    assert.equal(stage.xp, allCorrect ? 190 : 0);
    assert.equal(stage.correct, allCorrect ? 10 : 0);
    assert.equal(Game.answer(stage, current(stage).correctAnswer), null);
  }
});

test('Countdown is based on calendar days', () => {
  assert.equal(Game.daysUntilExam(new Date(2026, 11, 6, 23, 59)), 48);
  assert.equal(Game.daysUntilExam(new Date(2027, 0, 23, 12)), 0);
  assert.equal(Game.daysUntilExam(new Date(2027, 0, 24)), -1);
});

test('Versioned localStorage, corrupt recovery and JSON import/export', () => {
  let saved = null;
  const { Records } = gameContext({ getItem: () => saved, setItem: (_, value) => { saved = value; } });
  const state = Records.load(ids).data;
  Object.assign(state, { xp: 34, answered: 4, correct: 3, bestCombo: 2, review: ['q01'], audio: false });
  assert.equal(Records.save(state), true);
  assert.equal(Records.serialize(Records.load(ids).data), saved);
  assert.equal(Records.serialize(Records.parse(saved, ids)), saved);
  assert.throws(() => Records.parse('{}', ids));
  assert.throws(() => Records.parse(Records.serialize({ ...state, audio: 0 }), ids));
  assert.throws(() => Records.parse(Records.serialize({ ...state, correct: 5 }), ids));
  assert.throws(() => Records.parse(Records.serialize({ ...state, review: ['q01', 'q01'] }), ids));
  assert.throws(() => Records.parse(Records.serialize({ ...state, version: 99 }), ids));
  assert.equal(Records.parse(Records.serialize({ ...state, review: ['retired'] }), ids).review.length, 0);
  saved = '{bad';
  assert.equal(Records.load(ids).issue, 'invalid');
  assert.equal(Records.load(ids).data.xp, 0);
  assert.equal(saved, '{bad');
  const blocked = gameContext(new Proxy({}, { get() { throw new Error('blocked'); } })).Records;
  assert.equal(blocked.load(ids).issue, 'unavailable');
  assert.equal(blocked.save(state), false);
});

function worker(source, cacheStore, failInstall = false) {
  const handlers = {};
  let claimed = false;
  const context = {
    self: {
      registration: { scope },
      addEventListener: (name, callback) => { handlers[name] = callback; },
      clients: { claim: () => { claimed = true; } },
    },
    URL,
    Request,
    fetch: async () => 'network',
    caches: {
      keys: async () => [...cacheStore.keys()],
      delete: async key => cacheStore.delete(key),
      open: async key => {
        if (!cacheStore.has(key)) cacheStore.set(key, new Map());
        const cache = cacheStore.get(key);
        return {
          addAll: async requests => {
            if (failInstall) throw new Error('download failed');
            for (const request of requests) {
              assert.equal(request.cache, 'reload');
              cache.set(request.url, 'cached');
            }
          },
          match: async url => cache.get(url),
        };
      },
    },
  };
  vm.runInNewContext(source, context);
  return {
    claimed: () => claimed,
    run(name, request) {
      let result;
      handlers[name]({
        request,
        waitUntil: task => { result = task; },
        respondWith: task => { result = task; },
      });
      return result;
    },
  };
}

test('All static references work below /eiken-quest/ and are precached', async () => {
  const storage = new Map();
  const serviceWorker = worker(workerSource, storage);
  await serviceWorker.run('install');
  const cached = [...storage.values()][0];
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  const attributes = [...read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  const data = [...read('js/app.js').matchAll(/fetch\('([^']+)'\)/g)].map(match => match[1]);
  for (const ref of [...attributes, ...manifest.icons.map(icon => icon.src), ...data, './', './index.html']) {
    assert.match(ref, /^\.\//);
    assert.ok(cached.has(new URL(ref, scope).href), ref);
  }
  for (const url of cached.keys()) {
    assert.ok(url.startsWith(scope));
    assert.ok(fs.existsSync(path.join(root, url.slice(scope.length) || 'index.html')), url);
  }
  assert.ok(fs.existsSync(path.join(root, 'sw.js')));
  assert.equal(await serviceWorker.run('fetch', { method: 'GET', url: scope + '?reload=1' }), 'cached');
  assert.equal(serviceWorker.run('fetch', { method: 'POST', url: scope }), undefined);
  assert.equal(serviceWorker.run('fetch', { method: 'GET', url: 'https://example.test/other/' }), undefined);
});

test('Cache replacement preserves unrelated caches and the old cache on failed install', async () => {
  const other = 'another-app';
  const storage = new Map([[other, new Map()]]);
  const original = worker(workerSource, storage);
  await original.run('install');
  const oldKey = [...storage.keys()].find(key => key !== other);
  const updateSource = workerSource.replace('step03-v1', 'step03-test-update');
  await assert.rejects(worker(updateSource, storage, true).run('install'));
  assert.ok(storage.has(oldKey));
  const update = worker(updateSource, storage);
  await update.run('install');
  assert.ok(storage.has(oldKey));
  await update.run('activate');
  assert.equal(storage.size, 2);
  assert.ok(storage.has(other));
  assert.equal(storage.has(oldKey), false);
  assert.ok(update.claimed());
});
