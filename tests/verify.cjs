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
const grammar = JSON.parse(read('data/grammar.json'));
const listening = JSON.parse(read('data/listening.json'));
const equipment = JSON.parse(read('data/equipment.json'));
const finalExam = JSON.parse(read('data/final-exam.json'));
const mockForms = ['mock01', 'mock02', 'mock03', 'mock04', 'mock05'].map(name => [name, JSON.parse(read('data/' + name + '.json'))]);
const contextual = JSON.parse(read('data/contextual.json'));
const conversation = JSON.parse(read('data/conversation.json'));
const passages = JSON.parse(read('data/reading.json'));
const writing = JSON.parse(read('data/writing.json'));
const readingQuestions = passages.flatMap(passage => passage.questions);
const ids = new Set([...questions, ...grammar, ...listening, ...readingQuestions].map(question => question.id));
const writingIds = new Set(writing.map(item => item.id));
const workerSource = read('sw.js');
const scope = 'https://example.test/eiken-quest/';

function gameContext(localStorage) {
  const context = vm.createContext({ localStorage });
  vm.runInContext(['js/game.js', 'js/collection.js', 'js/storage.js', 'js/exam.js'].map(read).join('\n'), context);
  return vm.runInContext('({ Game, Records, Collection, Exam })', context);
}

const { Game } = gameContext();
const makeStage = () => Game.createStage(questions, [], () => 0.5);
const current = stage => stage.questions[stage.index];
const wrong = question => question.choices.find(choice => choice !== question.correctAnswer);

test('JavaScript syntax and JSON structure', () => {
  for (const file of ['js/app.js', 'js/game.js', 'js/collection.js', 'js/exam.js', 'js/storage.js', 'js/audio.js', 'js/music.js', 'js/backup.js', 'js/update.js', 'sw.js']) {
    execFileSync(process.execPath, ['--check', path.join(root, file)]);
  }
  assert.equal(JSON.parse(read('manifest.webmanifest')).display, 'standalone');
  assert.equal(Game.validateQuestions(questions), questions);
  assert.equal(Game.validateQuestions(grammar, 'grammar'), grammar);
  assert.equal(questions.length, 1000);
  assert.equal(grammar.length, 300);
  assert.equal(ids.size, 1734);
  assert.deepEqual(questions.slice(0, 100).map(item => item.id),
    Array.from({ length: 100 }, (_, index) => `q${String(index + 1).padStart(2, '0')}`));
  assert.deepEqual(grammar.slice(0, 40).map(item => item.id),
    Array.from({ length: 40 }, (_, index) => `g${String(index + 1).padStart(3, '0')}`));
  assert.equal(new Set(questions.map(item => item.question)).size, 1000);
  assert.equal(new Set(grammar.map(item => item.question)).size, 300);
  for (const item of grammar) {
    assert.equal(item.choices.filter(choice => choice === item.correctAnswer).length, 1);
    assert.equal(Game.completeSentence(item), item.question.replace('(　)', item.correctAnswer));
    assert.ok(!Game.completeSentence(item).includes('(　)'));
  }
  assert.throws(() => Game.validateQuestions(
    [{ ...grammar[0], question: 'No blank.' }, ...grammar.slice(1)], 'grammar',
  ));
  for (const item of questions) {
    assert.equal(item.translation, item.correctAnswer);
    assert.equal(item.choices.filter(choice => choice === item.correctAnswer).length, 1);
  }
  assert.throws(() => Game.validateQuestions([...questions, questions[0]]));
  assert.throws(() => Game.validateQuestions([{ ...questions[0], correctAnswer: '?' }, ...questions.slice(1)]));
});

test('STEP 07 materials preserve counts, unique IDs, structure and word ranges', () => {
  assert.equal(Game.validateQuestions(listening, 'listening'), listening);
  assert.equal(Game.validateReading(passages), passages);
  assert.equal(Game.validateWriting(writing), writing);
  assert.equal(listening.length, 300);
  for (const part of [1, 2, 3]) assert.equal(listening.filter(item => item.part === part).length, 100);
  for (const question of listening.filter(item => item.part === 2)) {
    const speakers = question.script.map(line => line.speaker);
    assert.deepEqual([...new Set(speakers)], ['A', 'B']);
    assert.deepEqual([...question.translation.matchAll(/([AB])：/g)].map(match => match[1]), speakers);
    assert.doesNotMatch(question.translation, /(?:男性|女性|少年|少女|男|女)：/);
  }
  assert.equal(passages.length, 50);
  assert.equal(readingQuestions.length, 134);
  assert.equal(writing.filter(item => item.type === 'email').length, 50);
  assert.equal(writing.filter(item => item.type === 'opinion').length, 50);
  const all = [...ids, ...writingIds, ...passages.map(passage => passage.id)];
  assert.equal(new Set(all).size, 1884);
  assert.ok(all.every(id => /^[a-z0-9-]{1,64}$/.test(id)));
  for (const question of [...listening, ...readingQuestions]) {
    assert.equal(question.choices.filter(choice => choice === question.correctAnswer).length, 1);
  }
  assert.equal(Game.countWords("I'm twelve. Well-known people live in the U.S. (2027)!"), 9);
  assert.equal(Game.countWords('  ！—    '), 0);
});

test('Listening and boss quotas, priority review and preservation of each passage', () => {
  const review = ['q01', 'g001', 'l001', 'l011', 'l021', 'r001', 'r014'];
  const stage = Game.createListeningStage(listening, review, () => 0.5);
  assert.equal(stage.questions.length, 10);
  const count = part => stage.questions.filter(item => item.part === part).length;
  assert.deepEqual([count(1), count(2), count(3)], [4, 3, 3]);
  for (const id of ['l001', 'l011', 'l021']) assert.ok(stage.questions.some(item => item.id === id));
  const banks = {
    vocabulary: questions, grammar, listening,
    reading: passages.flatMap(passage => passage.questions.map(question => ({ ...question, passage }))),
  };
  for (const [mode, bank] of Object.entries(banks)) banks[mode] = bank.map(question => ({ ...question, mode }));
  const boss = Game.createBossStage(banks, review, () => 0.5);
  assert.equal(boss.questions.length, 10);
  assert.equal(new Set(boss.questions.map(item => item.id)).size, 10);
  for (const [mode, quota] of Object.entries({ vocabulary: 3, grammar: 3, listening: 2, reading: 2 })) {
    assert.equal(boss.questions.filter(item => item.mode === mode).length, quota);
  }
  for (const item of boss.questions.filter(item => item.mode === 'reading')) {
    assert.ok(['r001', 'r014'].includes(item.id));
    assert.ok(item.passage.questions.some(question => question.id === item.id));
  }
  const reading = Game.prepareStage(banks.reading.filter(item => item.passage === passages[0]));
  assert.equal(reading.questions.length, 2);
  for (const question of reading.questions) {
    Game.answer(reading, question.correctAnswer);
    Game.advance(reading);
  }
  assert.equal(reading.finished, true);
  assert.equal(reading.answers.length, 2);
});

test('Randomized unique questions and independent choices, prioritizing review', () => {
  const review = ['q05', 'q20', 'q12'];
  const first = Game.createStage(questions, review, () => 0);
  const second = Game.createStage(questions, review, () => 0.99);
  assert.equal(first.questions.length, 10);
  assert.equal(new Set(first.questions.map(item => item.id)).size, 10);
  assert.deepEqual([...first.questions.slice(0, 3).map(item => item.id)].sort(), [...review].sort());
  assert.notDeepEqual(first.questions.slice(0, 100).map(item => item.id), second.questions.map(item => item.id));
  assert.notDeepEqual(first.questions[0].choices, questions.find(item => item.id === first.questions[0].id).choices);
  const largeReview = questions.slice(0, 12).map(item => item.id);
  assert.ok(Game.createStage(questions, largeReview).questions.every(item => largeReview.includes(item.id)));
});

test('Grammar uses the same scoring rules and prioritizes only its own review IDs', () => {
  const reviewed = grammar[7];
  const stage = Game.createStage(grammar, ['q01', reviewed.id], () => 0.5);
  assert.equal(current(stage).id, reviewed.id);
  assert.equal(stage.questions.length, 10);
  assert.ok(stage.questions.every(item => ids.has(item.id) && /^g/.test(item.id)));
  const result = Game.answer(stage, current(stage).correctAnswer);
  assert.equal(stage.answers.length, 1);
  assert.equal(result.earned, 10);
  assert.equal(stage.combo, 1);
  assert.equal(Game.answer(stage, current(stage).correctAnswer), null);
});

test('Grading, progress, combo, XP, level, invalid choices and duplicate guards', () => {
  const stage = makeStage();
  assert.equal(Game.advance(stage), false);
  assert.equal(Game.answer(stage, 'invalid'), null);
  assert.equal(Game.answer(stage, current(stage).correctAnswer).earned, 10);
  assert.equal(Game.answer(stage, current(stage).correctAnswer), null);
  assert.equal(stage.answers.length, 1);
  assert.equal(stage.xp, 10);
  assert.equal(stage.combo, 1);
  assert.equal(Game.advance(stage), true);
  assert.equal(Game.advance(stage), false);
  assert.equal(Game.answer(stage, current(stage).correctAnswer).earned, 12);
  assert.equal(stage.xp, 22);
  Game.advance(stage);
  assert.equal(Game.answer(stage, wrong(current(stage))).correct, false);
  assert.equal(stage.combo, 0);
  assert.equal(stage.bestCombo, 2);
  assert.equal(stage.answers.length, 3);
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
    assert.equal(stage.answers.length, 10);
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

test('Legacy version 1 and 2 data preserve progress, and version 3 validates drafts and fields', () => {
  const old = {
    version: 1, xp: 224, stages: 2, bestCombo: 9,
    answered: 23, correct: 19, review: ['q01', 'q09'], audio: false,
  };
  const { Records, Collection } = gameContext({ getItem: () => JSON.stringify(old) });
  const empty = { answered: 0, correct: 0, stages: 0 };
  const migrated = {
    ...old, version: 8, newEquipment: [], updatedAt: 0, checkpoint: null, examHistory: [], grammar: empty, listening: empty, reading: empty, contextual: empty, conversation: empty,
    bossStages: 0, drafts: {}, collection: JSON.parse(JSON.stringify(Collection.fresh())),
  };
  const normalized = value => JSON.parse(Records.serialize(value));
  assert.deepEqual(normalized(Records.load(ids).data), migrated);
  assert.deepEqual(normalized(Records.parse(JSON.stringify(old), ids)), migrated);
  const mixed = {
    ...migrated, xp: 290, answered: 33, correct: 26, stages: 3, review: ['q01', 'g002'],
    grammar: { answered: 10, correct: 7, stages: 1 },
  };
  assert.deepEqual(normalized(Records.parse(JSON.stringify(mixed), ids)), mixed);
  const v2 = { ...mixed, version: 2 };
  assert.deepEqual(normalized(Records.parse(JSON.stringify(v2), ids)), mixed);
  const updated = {
    ...mixed, xp: 300, answered: 45, correct: 27, stages: 5, bossStages: 1,
    grammar: { answered: 13, correct: 7, stages: 1 },
    listening: { answered: 2, correct: 0, stages: 0 },
    reading: { answered: 4, correct: 1, stages: 1 },
    drafts: { we01: { text: 'My reply.', completed: true } },
  };
  assert.deepEqual(normalized(Records.parse(JSON.stringify(updated), ids, writingIds)), updated);
  assert.deepEqual(normalized(Records.parse(JSON.stringify({ ...updated, version: 3 }), ids, writingIds)), updated);
  assert.deepEqual(normalized(Records.fieldStats(updated, 'vocabulary')), { stages: 2, answered: 26, correct: 19 });
  assert.throws(() => Records.parse(JSON.stringify({
    ...updated, drafts: { we01: { text: 'a'.repeat(3001), completed: false } },
  }), ids, writingIds));
  assert.throws(() => Records.parse(JSON.stringify({ ...updated, bossStages: 2 }), ids, writingIds));
  assert.throws(() => Records.parse(JSON.stringify({
    ...mixed, grammar: { answered: 10, correct: 11, stages: 1 },
  }), ids));
  assert.throws(() => Records.parse(JSON.stringify({
    ...mixed, grammar: { answered: 29, correct: 26, stages: 1 },
  }), ids));
  assert.throws(() => Records.parse(JSON.stringify({
    ...mixed, grammar: { answered: 9, correct: 7, stages: 1 },
  }), ids));
});

test('Speech synthesis cancels active audio before replay, handles errors and prefers local English', () => {
  const calls = [];
  const native = {
    getVoices: () => [
      { lang: 'en-US', localService: false },
      { lang: 'ja-JP', localService: true },
      { lang: 'en-GB', localService: true },
    ],
    speak: utterance => calls.push(utterance),
    cancel: () => calls.push('stop'),
  };
  const context = vm.createContext({
    window: { speechSynthesis: native },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
  });
  const audio = vm.runInContext(read('js/audio.js') + '\nAudioGuide', context);
  const onError = () => calls.push('error');
  assert.equal(audio.speak('accept', onError), true);
  assert.equal(calls[0].lang, 'en-GB');
  assert.equal(audio.speak('allow', onError), true);
  assert.equal(calls[1], 'stop');
  assert.equal(calls[2].text, 'allow');
  calls[0].onerror({ error: 'synthesis-failed' });
  assert.equal(calls.length, 3);
  calls[2].onerror({ error: 'synthesis-failed' });
  assert.equal(calls.at(-1), 'error');
  audio.stop();
  assert.equal(calls.length, 5);
  native.getVoices = () => { throw new Error('blocked'); };
  assert.equal(audio.speak('appear', onError), false);
});

test('Dialogue queues speakers in order and works with a single English voice', () => {
  const spoken = [];
  let cancels = 0;
  const voices = [{ lang: 'en-US', localService: true }, { lang: 'en-GB', localService: true }];
  const context = vm.createContext({
    window: { speechSynthesis: { getVoices: () => voices, speak: value => spoken.push(value), cancel: () => cancels++ } },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
  });
  const audio = vm.runInContext(read('js/audio.js') + '\nAudioGuide', context);
  const lines = [{ speaker: 'Boy', text: 'Hi!' }, { speaker: 'Girl', text: 'Hello.' }, { speaker: 'Boy', text: 'Goodbye.' }];
  assert.equal(audio.speakSequence(lines, () => {}), true);
  assert.deepEqual(spoken.map(item => [item.text, item.lang]), [['Hi!', 'en-US'], ['Hello.', 'en-GB'], ['Goodbye.', 'en-US']]);
  voices.pop();
  audio.speakSequence(lines, () => {});
  assert.equal(cancels, 1);
  assert.ok(spoken.slice(3).every(item => item.lang === 'en-US'));
  spoken.slice(0, 3).forEach(item => item.onend());
  audio.stop();
  assert.equal(cancels, 2);
});

test('Standalone files cover all listening choices and stop before switching', () => {
  const index = JSON.parse(read('data/listening-audio.json'));
  const events = [];
  const mock = vm.createContext({
    Audio: class {
      play() { events.push(this.src); return Promise.resolve(); }
      pause() { events.push('pause'); }
      removeAttribute() {}
      load() {}
    },
  });
  const audio = vm.runInContext(read('js/audio.js') + '\nAudioGuide', mock);
  const item = listening[0];
  const shuffled = [item.choices[2], item.choices[0], item.choices[1]];
  assert.equal(audio.playRecording({ ...item, choices: shuffled }, item.choices, assert.fail), true);
  assert.equal(audio.playRecording(listening[10], listening[10].choices, assert.fail), true);
  audio.stop();
  assert.deepEqual(events, ['./audio/l001-201.mp3?voice=male-piper-v2', 'pause', './audio/l011.mp3?voice=male-piper-v2', 'pause']);
  assert.equal(new Set(index).size, 800);
  for (const question of listening) {
    const paths = question.part === 1
      ? ['012', '021', '102', '120', '201', '210'].map(order => `./audio/${question.id}-${order}.mp3`)
      : [`./audio/${question.id}.mp3`];
    for (const file of paths) {
      assert.ok(index.includes(file));
      assert.ok(fs.statSync(path.join(root, file)).size > 1000);
    }
  }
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
    Response,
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
          put: async (request, value) => cache.set(request.url, value),
          match: async url => {
            if (!cache.has(url)) return undefined;
            if (/\/data\/(listening|final|mock0[1-5])-audio\.json$/.test(url)) {
              return new Response(read(`data/${url.split('/').at(-1)}`));
            }
            if (url.includes('/audio/')) {
              return new Response(fs.readFileSync(path.join(root, new URL(url).pathname.split('/').slice(-2).join('/'))));
            }
            return cache.get(url);
          },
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
  const data = [...read('js/app.js').matchAll(/(?:file: |writingFile = )'([^']+\.json)'/g)].map(match => match[1]);
  for (const ref of [...attributes, ...manifest.icons.map(icon => icon.src), ...data, './', './index.html']) {
    assert.match(ref, /^\.\//);
    assert.ok(cached.has(new URL(ref, scope).href), ref);
  }
  for (const url of cached.keys()) {
    assert.ok(url.startsWith(scope));
    assert.ok(fs.existsSync(path.join(root, new URL(url).pathname.slice(new URL(scope).pathname.length) || 'index.html')), url);
  }
  assert.ok(fs.existsSync(path.join(root, 'sw.js')));
  assert.equal(await serviceWorker.run('fetch', { method: 'GET', url: scope + '?reload=1' }), 'cached');
  assert.equal(serviceWorker.run('fetch', { method: 'POST', url: scope }), undefined);
  assert.equal(serviceWorker.run('fetch', { method: 'GET', url: 'https://example.test/other/' }), undefined);
});

test('Cached listening media supports Safari-style byte-range requests', async () => {
  const workerApi = worker(workerSource, new Map());
  await workerApi.run('install');
  const url = scope + 'audio/l001-012.mp3';
  const media = fs.readFileSync(path.join(root, 'audio/l001-012.mp3'));
  const partial = await workerApi.run('fetch', new Request(url, { headers: { Range: 'bytes=0-1' } }));
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 0-1/${media.length}`);
  assert.equal(partial.headers.get('content-length'), '2');
  assert.equal(partial.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), media.subarray(0, 2));
  const tail = await workerApi.run('fetch', new Request(url, { headers: { Range: 'bytes=-3' } }));
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), media.subarray(-3));
  const beyond = await workerApi.run('fetch', new Request(url, { headers: { Range: `bytes=${media.length}-` } }));
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers.get('content-range'), `bytes */${media.length}`);
});

test('Cache replacement preserves unrelated caches and the old cache on failed install', async () => {
  const other = 'another-app';
  const storage = new Map([[other, new Map()]]);
  const oldKey = `eiken-quest:${scope}:collection-v1`;
  storage.set(oldKey, new Map());
  const updateSource = workerSource;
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

const { Collection, Exam, Records } = gameContext({ getItem: () => null });
const collectionQuestions = new Map(Object.entries({
  vocabulary: questions, grammar, listening, contextual, conversation, reading: readingQuestions,
}).flatMap(([mode, bank]) => bank.map(q => [q.id, { ...q, mode }])));
const catalog = { questions: collectionQuestions, passages: new Map(passages.map(p => [p.id, p])),
  writing: new Map(writing.map(q => [q.id, q])) };

test('Equipment catalogue matches every atlas cell, condition and achievable target', () => {
  assert.equal(equipment.items.length, 101);
  assert.equal(equipment.groups.length, 10);
  assert.equal(new Set(equipment.items.map(q => q.id)).size, 101);
  assert.equal(new Set(equipment.items.map(q => q.achievementId)).size, 101);
  assert.equal(new Set(equipment.items.map(q => q.condition.metric)).size, 38);
  const atlas = read('icons/equipment-atlas.svg');
  assert.match(atlas, /viewBox="0 0 320 352"/);
  assert.equal([...atlas.matchAll(/<g id="eq/g)].length, 101);
  const rarities = {};
  for (const [i, item] of equipment.items.entries()) {
    const { col, row } = item.sprite;
    assert.equal(item.number, i + 1);
    assert.equal(col, i % 10);
    assert.equal(row, Math.floor(i / 10));
    assert.ok(atlas.includes(`id="${item.id}" transform="translate(${col * 32} ${row * 32})"`));
    rarities[item.rarity] = (rarities[item.rarity] || 0) + 1;
  }
  assert.deepEqual(rarities, { normal: 30, rare: 30, epic: 20, legendary: 15, mythic: 5, ultimate: 1 });

  const p = Records.load(new Set(collectionQuestions.keys())).data;
  const state = p.collection;
  const day = '2026-12-21';
  for (const id of collectionQuestions.keys()) {
    Collection.answer(state, id, true, false, '2026-12-01');
    Collection.answer(state, id, true, true, '2026-12-02');
  }
  for (let i = 3; i <= 20; i++) for (let n = 0; n < 10; n++) {
    Collection.answer(state, questions[0].id, true, true, `2026-12-${String(i).padStart(2, '0')}`);
  }
  for (const q of writing) assert.equal(Collection.submitWriting(state, q, q.sample, day), true);
  for (const passage of passages) Collection.complete(state, 'reading', passage.questions.length, passage, passage.questions.length);
  Object.assign(p, { stages: 80, answered: 1800, correct: 1800, bossStages: 5,
    grammar: { stages: 5, answered: 69, correct: 69 }, listening: { stages: 8, answered: 90, correct: 90 }, reading: { stages: 5, answered: 20, correct: 20 } });
  for (const mode of ['vocabulary', 'grammar', 'listening', 'boss']) Collection.complete(state, mode, 10);
  Collection.completeExam(state, equipment, { reading: 26, listening: 24 }, false, day);
  const good = { reading: 27, listening: 27, writing: true, inTime: true };
  Collection.completeExam(state, equipment, good, true, day);
  assert.equal(state.final, null);
  const added = Collection.unlocks(equipment.items, Collection.metrics(p, catalog), state.earned);
  assert.equal(added.length, 100);
  for (const item of added) state.earned[item.achievementId] = day;
  assert.equal(Collection.ordinaryCount(state, equipment), 100);
  for (const fail of [{ reading: 26 }, { listening: 26 }, { writing: false }, { inTime: false }]) {
    Collection.completeExam(state, equipment, { ...good, ...fail }, true, day);
    assert.equal(state.final, null);
  }
  Collection.completeExam(state, equipment, good, true, day);
  const final = Collection.unlocks(equipment.items, Collection.metrics(p, catalog), state.earned);
  assert.equal(final.length, 1);
  assert.equal(final[0].id, 'eq101');
  state.earned.ach101 = day;
  const payload = Records.serialize(p);
  assert.equal(Records.serialize(Records.parse(payload, new Set(collectionQuestions.keys()), writingIds, new Set(catalog.passages.keys()))), payload);
  Collection.completeExam(state, equipment, { ...good, inTime: false }, true, '2026-12-22');
  assert.equal(state.final.date, day);
  assert.equal(Collection.unlocks(equipment.items, Collection.metrics(p, catalog), state.earned).length, 0);
  assert.throws(() => Records.parse(payload.replace('"ach101": "2026-12-21"', '"ach101": "2026-12-22"'),
    new Set(collectionQuestions.keys()), writingIds, new Set(catalog.passages.keys())));
});

test('Calendar dates, mastery, writing eligibility and practice scores do not infer history', () => {
  const p = Records.load(ids).data;
  const s = p.collection;
  assert.equal(Collection.today(new Date('2026-12-05T14:59:59Z')), '2026-12-05');
  assert.equal(Collection.today(new Date('2026-12-05T15:00:00Z')), '2026-12-06');
  for (let i = 0; i < 10; i++) Collection.answer(s, questions[0].id, true, true, '2026-12-05');
  assert.equal(Collection.metrics(p, catalog).spacedMasteredIds, 0);
  assert.equal(Collection.metrics(p, catalog).studyDays, 1);
  Collection.answer(s, questions[0].id, true, true, '2026-12-06');
  Collection.answer(s, questions[0].id, true, true, '2026-12-08');
  assert.equal(Collection.metrics(p, catalog).spacedMasteredIds, 1);
  assert.equal(Collection.metrics(p, catalog).distinctCorrectVocabulary, 1);
  assert.equal(Collection.submitWriting(s, writing[0], 'Too short.', '2026-12-07'), false);
  assert.equal(Collection.submitWriting(s, writing[0], writing[0].sample, '2026-12-09'), true);
  assert.equal(Collection.submitWriting(s, writing[0], writing[0].sample, '2026-12-10'), true);
  assert.equal(Collection.metrics(p, catalog).validEmailSubmissions, 1);
  assert.equal(Collection.metrics(p, catalog).studyDays, 3);
  Collection.completeExam(s, equipment, { reading: 30, listening: 23 }, false, '2026-12-10');
  Collection.completeExam(s, equipment, { reading: 23, listening: 30 }, false, '2026-12-10');
  assert.equal(Collection.metrics(p, catalog).practiceExamBoth80, 0);
  assert.equal(Collection.metrics(p, catalog).bestPracticeReadingCorrect, 30);
  Collection.complete(s, 'grammar', 8);
  Collection.complete(s, 'grammar', 3);
  assert.equal(Collection.metrics(p, catalog).bestGrammarQuestCorrect, 8);
});

test('Exam uses whole passages, distinct final materials and grades blanks and self-checks', () => {
  assert.equal(Game.validateQuestions(contextual, 'contextual').length, 150);
  assert.equal(Game.validateQuestions(conversation, 'conversation').length, 150);
  assert.equal(Exam.validateFinal(finalExam), finalExam);
  const standard = { contextual, conversation, reading: passages, writing, listening };
  assert.equal(new Set([...collectionQuestions.keys()]).size, 2034);
  for (let i = 0; i < 10; i++) {
    const practice = Exam.create(standard, false, 0);
    const long = practice.written.filter(item => item.passage);
    assert.equal(long.length, 10);
    assert.equal(long.filter(q => q.passage.type === 'notice').length, 2);
    assert.equal(long.filter(q => q.passage.type === 'email').length, 3);
    assert.equal(long.filter(q => q.passage.type === 'story').length, 5);
    for (const passage of new Set(long.map(q => q.passage))) {
      assert.equal(long.filter(q => q.passage === passage).length, passage.questions.length);
    }
    assert.equal(practice.deadline, 65 * 60000);
  }
  const final = Exam.create(finalExam, true, 0);
  assert.equal(final.written.length + final.listening.length, 62);
  for (const q of [...final.written, ...final.listening]) assert.ok(!collectionQuestions.has(q.id));
  for (const q of final.written) final.answers[q.id] = q.writing ? q.sample : q.correctAnswer;
  for (const q of final.listening.slice(0, 27)) final.answers[q.id] = q.correctAnswer;
  assert.equal(Exam.grade(final).reading, 30);
  assert.equal(Exam.grade(final).listening, 27);
  assert.equal(Exam.grade(final).writing, false);
  for (const q of final.written.filter(q => q.writing)) final.checks[q.id] = q.checkpoints.map(() => true);
  assert.equal(Exam.grade(final).writing, true);
  const audio = JSON.parse(read('data/final-audio.json'));
  assert.equal(audio.length, 30);
  for (const q of final.listening) assert.ok(audio.includes(`./audio/${q.id}.mp3`));
});

test('Expanded banks and independent mocks have unique content and stable IDs', () => {
  const formItems = form => [...Object.values(form).flat(), ...form.reading.flatMap(p => p.questions)];
  const all = [...collectionQuestions.values(), ...writing, ...passages, ...formItems(finalExam), ...mockForms.flatMap(([, form]) => formItems(form))];
  assert.equal(new Set(all.map(q => q.id)).size, all.length);
  const key = q => (q.script ? q.script.map(line => line.text).join(' ') : q.prompt || q.passage || q.question)
    .normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu, '');
  const sources = all.filter(q => !q.id.startsWith('r') && !/^(?:final|mock0[1-5])-rp\d+-\d+$/.test(q.id));
  assert.equal(new Set(sources.map(key)).size, sources.length);
  for (const [index, [name, form]] of mockForms.entries()) {
    assert.equal(Exam.validateForm(form, name), form);
    const exam = Exam.create(form, false, 0, index + 1);
    assert.equal(exam.written.length + exam.listening.length, 62);
    assert.equal(exam.deadline, 65 * 60_000);
    assert.deepEqual(Array.from(exam.listening, q => q.id), form.listening.map(q => q.id));
    const scenes = form.listening.filter(q => q.part === 1).map(q => q.scene);
    assert.equal(new Set(scenes).size, 10);
    for (const id of scenes) assert.ok(read('icons/mock-scenes.svg').includes('id="' + id + '"'));
    assert.deepEqual(JSON.parse(read('data/' + name + '-audio.json')), form.listening.map(q => './audio/' + q.id + '.mp3'));
    for (const q of [...exam.written, ...exam.listening]) {
      if (q.writing) {
        exam.answers[q.id] = q.sample;
        exam.checks[q.id] = Object.fromEntries(q.checkpoints.map((_, i) => [i, true]));
      } else exam.answers[q.id] = q.correctAnswer;
    }
    const result = Exam.grade(exam);
    assert.deepEqual([result.reading, result.listening, result.writing], [30, 30, true]);
  }
  assert.equal(questions.filter(q => q.category === '熟語').length, 200);
});

test('Version 4 recovery, backup round-trip, invalid checkpoint and storage failure', () => {
  const key = 'eiken-quest:release:progress';
  const store = new Map();
  let blocked = false;
  const { Records } = gameContext({
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => { if (blocked) throw new Error('quota'); store.set(k, v); },
  });
  const validators = [new Set(collectionQuestions.keys()), writingIds, new Set(catalog.passages.keys())];
  const old = Records.load(...validators).data;
  old.version = 4;
  old.xp = 240;
  store.set(key, Records.serialize(old));
  const current = Records.load(...validators).data;
  assert.equal(current.version, 8);
  assert.equal(current.xp, 240);
  Records.recordExam(current, { reading: 28, listening: 29, writing: true, inTime: true }, 'practice', 200);
  const invalid = { ...current, checkpoint: { phase: 'written', index: 0, deadline: 200, inTime: true, heard: 0, answers: {}, checks: {} } };
  assert.throws(() => Records.parse(Records.serialize(invalid), ...validators));
  for (const item of equipment.items.slice(0, 100)) current.collection.earned[item.achievementId] = '2026-12-06';
  current.checkpoint = { ...invalid.checkpoint, answers: { 'final-x001': 'answer' } };
  assert.equal(Records.save(current, validators), true);
  const backup = Records.readBackup(Records.exportText(current, 500), ...validators);
  assert.equal(backup.backedUpAt, 500);
  assert.equal(Records.serialize(backup.data), Records.serialize(current));
  blocked = true;
  assert.equal(Records.save({ ...current, xp: 900 }, validators), false);
  assert.equal(Records.load(...validators).data.xp, 240);
  store.set(key, '{corrupt');
  assert.equal(Records.load(...validators).issue, 'recoverable');
  assert.equal(Records.load(...validators).data.xp, 240);
});

test('Backup reminders, JST names and share cancellation or download fallback', async () => {
  const Backup = vm.runInNewContext(read('js/backup.js') + '\nBackup', {});
  const { DAY } = Backup;
  const settings = { changed: 1, exported: 0, snooze: 0, disabled: false };
  assert.equal(Backup.due(settings, 7 * DAY), false);
  assert.equal(Backup.due(settings, 7 * DAY + 1), true);
  assert.equal(Backup.due({ ...settings, snooze: 9 * DAY }, 8 * DAY), false);
  assert.equal(Backup.due({ ...settings, exported: 2 }, 8 * DAY), false);
  assert.equal(Backup.due({ ...settings, disabled: true }, 8 * DAY), false);
  assert.equal(Backup.fileName(Date.parse('2026-12-06T16:30:01Z')), 'eiken-quest-release-20261207-013001.json');
  const file = {};
  let downloads = 0;
  const download = () => downloads++;
  assert.equal(await Backup.handoff(file, download, { canShare: () => true,
    share: async value => assert.equal(value.files[0], file) }), 'shared');
  assert.equal(await Backup.handoff(file, download, { canShare: () => true,
    share: async () => { throw { name: 'AbortError' }; } }), 'cancelled');
  assert.equal(downloads, 0);
  assert.equal(await Backup.handoff(file, download, { canShare: () => false, share: assert.fail }), 'downloaded');
  assert.equal(downloads, 1);
});


test('Version 5 mock history migrates to form 1 and form 2 survives backup', () => {
  const { Records } = gameContext({ getItem: () => null });
  const current = Records.load(ids, writingIds, new Set()).data;
  const score = { reading: 28, listening: 27, writing: true, inTime: true };
  Records.recordExam(current, score, 'mock', 100, 1);
  const legacy = { ...current, version: 5 };
  delete legacy.examHistory[0].mockNumber;
  const migrated = Records.parse(JSON.stringify(legacy), ids, writingIds);
  assert.equal(migrated.examHistory[0].mockNumber, 1);
  Records.recordExam(migrated, score, 'mock', 200, 2);
  const restored = Records.readBackup(Records.exportText(migrated, 300), ids, writingIds);
  assert.deepEqual(Array.from(restored.data.examHistory, entry => entry.mockNumber), [2, 1]);
});


test('Formal release starts fresh, rejects developer backups and keeps the two storage namespaces apart', () => {
  const legacyKey = 'eiken-quest:progress';
  const releaseKey = 'eiken-quest:release:progress';
  const store = new Map();
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  const { Records, Collection } = gameContext(storage);
  const validators = [new Set(collectionQuestions.keys()), writingIds, new Set(catalog.passages.keys())];
  const initial = Records.load(...validators).data;
  const trial = { ...initial, version: 6, answered: 5, xp: 50 };
  trial.collection.earned.ach001 = '2026-12-06';
  store.set(legacyKey, JSON.stringify(trial));
  store.set(legacyKey + ':previous', JSON.stringify(trial));
  const fresh = Records.load(...validators).data;
  assert.equal(Game.level(fresh.xp), 1);
  assert.equal(fresh.xp, 0);
  assert.equal(Collection.ordinaryCount(fresh.collection, equipment), 0);
  assert.deepEqual(Object.keys(fresh.collection.earned), []);
  assert.deepEqual(Array.from(Collection.unlocks(equipment.items, Collection.metrics(fresh, catalog), fresh.collection.earned)), []);
  assert.equal(Records.previous(...validators), null);
  assert.throws(() => Records.readBackup(JSON.stringify({ ...trial, backedUpAt: 50 }), ...validators),
    { code: 'backup-edition' });
  assert.throws(() => Records.readBackup(Records.serialize(fresh), ...validators), { code: 'backup-edition' });
  const formal = { ...fresh, answered: 1, correct: 1, xp: 10 };
  assert.equal(Records.save(formal, validators), true);
  assert.equal(gameContext(storage).Records.load(...validators).data.xp, 10);
  assert.equal(JSON.parse(store.get(releaseKey)).version, 8);
  assert.equal(JSON.parse(store.get(legacyKey)).xp, 50);
  assert.equal(JSON.parse(store.get(legacyKey + ':previous')).xp, 50);
  const backup = Records.readBackup(Records.exportText(formal, 100), ...validators);
  assert.equal(backup.data.xp, 10);
});

test('Formal reset clears active and recovery progress and blocks a stale tab', () => {
  const legacyKey = 'eiken-quest:progress';
  const key = 'eiken-quest:release:progress';
  const store = new Map([[legacyKey, 'trial'], ['unrelated', 'keep']]);
  let failWrites = false;
  const storage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => { if (failWrites && k === key) throw new Error('quota'); store.set(k, v); },
    removeItem: k => store.delete(k),
  };
  const { Records } = gameContext(storage);
  const progress = Records.load(ids).data;
  Object.assign(progress, { xp: 10, answered: 1, correct: 1, audio: false });
  assert.equal(Records.save(progress, [ids]), true);
  assert.equal(Records.save({ ...progress, xp: 20 }, [ids]), true);
  assert.equal(Records.previous(ids).xp, 10);
  const stale = gameContext(storage).Records;
  assert.equal(stale.load(ids).data.xp, 20);
  failWrites = true;
  assert.equal(Records.reset(), null);
  assert.equal(Records.load(ids).data.xp, 20);
  assert.equal(Records.previous(ids).xp, 10);
  failWrites = false;
  const blank = Records.reset();
  assert.equal(blank.xp, 0);
  assert.equal(blank.audio, true);
  assert.equal(Records.previous(ids), null);
  assert.equal(stale.resetInAnotherTab({ key, newValue: store.get(key) }), true);
  assert.equal(stale.save(progress, [ids]), false);
  assert.equal(Records.load(ids).data.xp, 0);
  assert.equal(Records.save(progress, [ids]), true);
  assert.equal(store.get(legacyKey), 'trial');
  assert.equal(store.get('unrelated'), 'keep');
});


test('Complete vocabulary has 800 words and 200 idioms with complete question fields and stable candidate IDs', () => {
  const expansion = JSON.parse(read('drafts/vocabulary-expansion.json')).items;
  const added = questions.slice(170);
  const normalized = text => text.normalize('NFKC').trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
  assert.deepEqual(added.map(q => q.id), expansion.map(q => q.id));
  assert.equal(added.filter(q => q.category === '熟語').length, 160);
  assert.equal(questions.filter(q => q.category !== '熟語').length, 800);
  assert.equal(new Set(questions.map(q => normalized(q.question))).size, 1000);
  assert.equal(new Set(added.map(q => normalized(q.example))).size, 830);
  for (const [index, q] of added.entries()) {
    assert.equal(q.category === '熟語', expansion[index].category === '熟語', q.id);
    assert.ok(['基礎', '標準', '発展'].includes(q.difficulty), q.id);
    assert.equal(new Set(q.choices.map(normalized)).size, 4, q.id);
    assert.equal(q.audioText, q.question, q.id);
    assert.match(q.example, /^“?[A-Z].*[.!?]”?$/, q.id);
    assert.match(q.exampleTranslation, /[ぁ-んァ-ヶ一-龯]/, q.id);
    assert.match(q.explanation, /[ぁ-んァ-ヶ一-龯]/, q.id);
    assert.doesNotMatch(JSON.stringify(q), /要校閲|TODO|未設定/, q.id);
  }
});

test('Vocabulary practice and formal save restoration work with old and new IDs together', () => {
  const previouslyPublished = questions[0];
  const newWord = questions.find(q => q.id === 'vx0001');
  const newIdiom = questions.find(q => q.id === 'vx0830');
  const review = [previouslyPublished.id, newWord.id, newIdiom.id];
  const stage = Game.createStage(questions, review, () => 0.5);
  assert.deepEqual(new Set(Array.from(stage.questions.slice(0, 3), q => q.id)), new Set(review));
  const record = Records.load(ids).data;
  record.review = review;
  for (const item of review) Collection.answer(record.collection, item, true, true, '2026-12-06');
  const restored = Records.readBackup(Records.exportText(record, 100), ids).data;
  assert.deepEqual(Array.from(restored.review), review);
  for (const item of review) assert.equal(restored.collection.questions[item].c, 1);
});


test('Expanded grammar and conversation banks are complete and have stable candidate IDs', () => {
  const groups = [
    ['grammar', grammar, 73, 227],
    ['conversation', conversation, 40, 110],
  ];
  const key = text => text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [mode, bank, published, additions] of groups) {
    const draft = JSON.parse(read('drafts/' + mode + '-expansion.json')).items;
    const added = bank.slice(published);
    assert.equal(added.length, additions);
    assert.deepEqual(added.map(q => q.id), draft.map(q => q.id));
    for (const item of added) {
      assert.equal(new Set(item.choices.map(key)).size, 4, item.id);
      assert.ok(['基礎', '標準', '発展'].includes(item.difficulty), item.id);
      assert.match(item.translation, /[ぁ-んァ-ヶ一-龯]/, item.id);
      assert.match(item.explanation, /[ぁ-んァ-ヶ一-龯]/, item.id);
      assert.doesNotMatch(Game.completeSentence(item), /\(　\)/, item.id);
    }
  }
});

test('Grammar and conversation practice and formal backups support old and new IDs', () => {
  const review = ['g001', 'gx0001', 'c001', 'cx0001'];
  for (const [bank, first, second] of [[grammar, ...review.slice(0, 2)], [conversation, ...review.slice(2)]]) {
    const stage = Game.createStage(bank, review, () => 0.5);
    assert.deepEqual(new Set(Array.from(stage.questions.slice(0, 2), q => q.id)), new Set([first, second]));
    assert.equal(Game.answer(stage, stage.questions[0].correctAnswer).correct, true);
  }
  const allQuestionIds = new Set(collectionQuestions.keys());
  const progress = Records.load(allQuestionIds).data;
  progress.review = review;
  for (const id of review) Collection.answer(progress.collection, id, true, true, '2026-12-07');
  const restored = Records.readBackup(Records.exportText(progress, 100), allQuestionIds).data;
  assert.deepEqual(Array.from(restored.review), review);
  for (const id of review) assert.equal(restored.collection.questions[id].c, 1);
});

test('Expanded audio IDs, all six permutations and five mock launch entries', () => {
  const events = [];
  const context = vm.createContext({ Audio: class {
    play() { events.push(this.src); return Promise.resolve(); }
    pause() {} removeAttribute() {} load() {}
  } });
  const audio = vm.runInContext(read('js/audio.js') + '\nAudioGuide', context);
  const orders = ['012', '021', '102', '120', '201', '210'];
  const q = listening.find(q => q.id === 'lx1-001');
  for (const order of orders) {
    assert.equal(audio.playRecording({ ...q, choices: [...order].map(i => q.choices[Number(i)]) }, q.choices, assert.fail), true);
  }
  for (const id of ['lx2-001', 'lx3-001']) {
    const q = listening.find(x => x.id === id);
    assert.equal(audio.playRecording(q, q.choices, assert.fail), true);
  }
  assert.deepEqual(events, [...orders.map(o => './audio/lx1-001-' + o + '.mp3?voice=male-piper-v2'), './audio/lx2-001.mp3?voice=male-piper-v2', './audio/lx3-001.mp3?voice=male-piper-v2']);
  audio.stop();
  for (let n = 2; n <= 5; n++) assert.ok(read('index.html').includes('id="mock0' + n + '-start"'));
  const files = [...JSON.parse(read('data/listening-audio.json')), ...mockForms.flatMap(([name]) => JSON.parse(read('data/' + name + '-audio.json'))), ...JSON.parse(read('data/final-audio.json'))];
  const matcher = vm.runInNewContext(workerSource.match(/const audioFilename = (\/[^\n]+\/);/)[1]);
  assert.equal(files.length, 980);
  assert.equal(new Set(files).size, 980);
  for (const file of files) {
    assert.ok(matcher.test(path.basename(file)), file);
    assert.ok(fs.statSync(path.join(root, file)).size > 1000, file);
  }
  assert.deepEqual(equipment.rarities, { normal:'N', rare:'R', epic:'SR', legendary:'SSR', mythic:'UR', ultimate:'GR' });
});


test('Quest interruption buttons distinguish staying and leaving and reset labels', async () => {
  const source = read('js/app.js');
  const start = source.indexOf('  function confirmAction(');
  const end = source.indexOf('  function renderBattleStats(', start);
  assert.ok(start >= 0 && end > start);
  const labels = {};
  const dialog = { returnValue: 'cancel', showModal() {}, addEventListener(_, cb) { this.closeHandler = cb; } };
  let homes = 0;
  const api = Function('byId', 'setText', 'renderHome', 'show', 'let screen = "battle", stage = { index: 2 }, leavingBattle = false;\nconst pauseQuestionTimer = () => {}, resumeQuestionTimer = () => {}, stopQuestionTimer = () => {};\n' +
    source.slice(start, end) + '\nreturn { confirmAction, goHome, currentStage: () => stage };')(
    id => id === 'confirmation-dialog' ? dialog : {}, (id, text) => { labels[id] = text; }, () => homes++, () => {});
  let action = api.goHome();
  assert.equal(labels['confirmation-cancel'], 'クエストを続ける');
  assert.equal(labels['confirmation-accept'], 'クエストを中断する');
  dialog.returnValue = 'cancel'; dialog.closeHandler(); await action;
  assert.equal(api.currentStage().index, 2); assert.equal(homes, 0);
  action = api.goHome();
  dialog.returnValue = 'accept'; dialog.closeHandler(); await action;
  assert.equal(api.currentStage(), undefined); assert.equal(homes, 1);
  action = api.confirmAction('別の確認');
  assert.equal(labels['confirmation-cancel'], '戻る');
  assert.equal(labels['confirmation-accept'], '続ける');
  dialog.returnValue = 'cancel'; dialog.closeHandler(); assert.equal(await action, false);
  assert.match(read('index.html'), /id="confirmation-cancel" value="cancel"/);
});


test('Update notices distinguish initial install, staged update, activation and offline failure', async () => {
  const { watch } = vm.runInNewContext(read('js/update.js') + '\nAppUpdate', {});
  const eventTarget = props => {
    const handlers = {};
    return Object.assign(props, {
      addEventListener(name, cb) { (handlers[name] ||= []).push(cb); },
      emit(name) { for (const cb of handlers[name] || []) cb(); }
    });
  };
  let clock = 0, checks = 0, fail = false;
  const states = [];
  const reg = eventTarget({ active: null, waiting: null, installing: eventTarget({ state: 'installing' }),
    async update() { checks++; if (fail) throw Error('offline'); } });
  const sw = eventTarget({ controller: null, async register(path, opts) {
    assert.equal(path, './sw.js'); assert.equal(opts.updateViaCache, 'none'); return reg;
  } });
  const api = watch(sw, state => states.push(state), () => clock);
  await api.ready;
  assert.equal(states.at(-1), 'idle'); // First install is not an available update.
  reg.active = sw.controller = reg.installing; reg.installing = null;
  sw.emit('controllerchange');
  assert.equal(states.at(-1), 'idle');
  await api.check(); await api.check(); assert.equal(checks, 1);
  clock += 300000; fail = true;
  await api.check(); assert.equal(checks, 2); assert.equal(states.at(-1), 'idle');
  reg.installing = eventTarget({ state: 'installing' }); reg.emit('updatefound');
  assert.equal(states.at(-1), 'preparing');
  const next = reg.installing; reg.installing = null; reg.waiting = next; next.state = 'installed'; next.emit('statechange');
  assert.equal(states.at(-1), 'ready');
  reg.waiting = null; reg.active = sw.controller = next; sw.emit('controllerchange');
  assert.equal(states.at(-1), 'reload');
  assert.match(read('index.html'), /id="records-update"/);
  assert.match(read('index.html'), /id="update-reminder" hidden/);
  assert.match(read('js/app.js'), /location\.assign\('\.\/update\.html'\)/);
});


test('Pixel icons are embedded with the original path art and reward close is an explicit button', () => {
  const html = read('index.html');
  const original = read('icons/rpg-icons.svg');
  for (const [, id, paths] of original.matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) {
    assert.ok(html.includes('id="rpg-inline-' + id + '"'), id);
    assert.ok(html.includes(paths), id);
  }
  assert.match(read('js/app.js'), /path\.cloneNode\(true\)/);
  assert.doesNotMatch(read('js/app.js'), /rpg-icons\.svg#/);
  assert.match(html, /id="reward-close" type="button"/);
  assert.match(read('js/app.js'), /if \(dialog\.open\) dialog\.close\(\)/);
});


test('Approved title-art app icons have correct PNG dimensions and versioned references', () => {
  const expected = [180, 192, 512];
  for (const size of expected) {
    const file = './icons/quest-icon-' + size + '.png';
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
    assert.ok(workerSource.includes("'" + file + "'"));
  }
  assert.match(read('index.html'), /rel="apple-touch-icon" sizes="180x180" href="\.\/icons\/quest-icon-180\.png"/);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual(manifest.icons.map(i => [i.src, i.sizes]), [
    ['./icons/quest-icon-192.png', '192x192'], ['./icons/quest-icon-512.png', '512x512']
  ]);
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
});


test('Original BGM is gesture-gated, quiet, persistent and restricted to non-study screens', async () => {
  const Music = vm.runInNewContext(read('js/music.js') + '\nGameMusic', {});
  for (const name of ['home','collection','quest','records','quest-entry','results','exam-results']) {
    assert.ok(Music.permitted(name,false,false,true,true),name);
  }
  for (const name of ['battle','writing','review','exam','exam-entry']) {
    assert.equal(Music.permitted(name,false,false,true,true),false,name);
  }
  for (const flags of [[true,false,true,true],[false,true,true,true],[false,false,false,true],[false,false,true,false]]) {
    assert.equal(Music.permitted('home',...flags),false);
  }
  const store = new Map();
  let created=0, started=0, stopped=0, lastGain, buffer;
  class Context {
    constructor() { created++; this.state='suspended'; this.currentTime=0; this.destination={}; }
    resume() { this.state='running'; return Promise.resolve(); }
    createBuffer(channels,n,rate) {
      const samples = new Float32Array(n);
      buffer={duration:n/rate,getChannelData:()=>samples};
      return buffer;
    }
    createBufferSource() { return {connect(node){return node},disconnect(){},start(){started++},stop(){stopped++}}; }
    createGain() { lastGain={gain:{value:0},connect(){},disconnect(){}};return lastGain; }
  }
  const storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  const music=Music.create(Context,storage);
  music.sync(true);
  assert.equal(created,0);
  music.sync(true,true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(music.playing(),true);
  assert.equal(started,1);
  assert.equal(lastGain.gain.value,.18);
  assert.ok(buffer.duration>38 && buffer.duration<39);
  const samples=buffer.getChannelData(0);
  let peak=0; for(const v of samples){assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));}
  assert.ok(peak>.1 && peak<1);
  assert.equal(samples[0],0);assert.equal(samples.at(-1),0);
  music.sync(false);
  assert.equal(stopped,1);assert.equal(music.playing(),false);
  music.sync(true);assert.equal(started,2);
  music.setEnabled(false);assert.equal(stopped,2);
  assert.equal(Music.create(Context,storage).enabled(),false);
  music.sync(true,true);assert.equal(started,2);
  assert.match(read('index.html'), /id="start" class="button secondary"/);
  assert.match(read('index.html'), /id="music-toggle"/);
  assert.ok(workerSource.includes("'./js/music.js'"));
});

test('BGM can unlock on a study-screen gesture and resume on home without toggling sound', async () => {
  const Music = vm.runInNewContext(read('js/music.js') + '\nGameMusic', {});
  let starts=0, resumes=0, resolveResume;
  class Context {
    constructor(){this.state='suspended';this.currentTime=0;this.destination={}}
    resume(){resumes++;if(resumes===1)return new Promise(r=>{resolveResume=r});this.state='running';return Promise.resolve()}
    createBuffer(c,n,r){const a=new Float32Array(n);return {duration:n/r,getChannelData:()=>a}}
    createBufferSource(){return {connect(n){return n},disconnect(){},start(){starts++},stop(){}}}
    createGain(){return {gain:{value:0},connect(){},disconnect(){}}}
  }
  const m=Music.create(Context,null);
  m.sync(false);m.unlock();m.unlock();
  await new Promise(r=>setImmediate(r));
  assert.equal(resumes,2);assert.equal(starts,0);
  m.sync(true);assert.equal(starts,1);
  m.sync(false);resolveResume();await new Promise(r=>setImmediate(r));
  assert.equal(m.playing(),false);assert.equal(starts,1);
  assert.match(read('index.html'),/id="music-start"/);
});


test('Title screen requires an explicit start without altering saved progress', () => {
  const html=read('index.html'), app=read('js/app.js');
  assert.match(html, /<body data-screen="title">/);
  assert.match(html, /id="game-start"[^>]*disabled>ゲームを開始する/);
  assert.match(html, /id="home" aria-labelledby="home-title" hidden/);
  assert.match(app, /let screen = 'title'/);
  assert.match(app, /byId\('game-start'\)\.disabled = false/);
  assert.match(app, /byId\('game-start'\)\.addEventListener\('click', event => \{[\s\S]*?show\('home'\);\s*syncMusic\(event\.isTrusted\);/);
});


test('All regular quests use an explicit synchronous start gesture and cancel path', () => {
  const html=read('index.html'), app=read('js/app.js');
  assert.match(html,/id="quest-entry"[^>]*hidden/);
  assert.match(html,/id="quest-begin">クエスト開始/);
  assert.match(html,/id="quest-entry-toggle"/);
  assert.ok(app.includes("prepareQuest({ mode, passage, order, focus }"));
  assert.ok(app.includes("prepareQuest({ mode: 'writing', item }"));
  assert.ok(app.includes("else beginStage(mode, passage, order, focus);"));
  assert.ok(app.includes("show(from);"));
  const Music=vm.runInNewContext(read('js/music.js')+'\nGameMusic',{});
  assert.equal(Music.permitted('quest-entry',false,false,true,true),true);
});
test('Unchanged audio is copied from the previous cache and not downloaded again', async () => {
  const storage=new Map();
  const old=worker(workerSource.replace('quest-v24','quest-v23'),storage);
  await old.run('install');
  const next=worker(workerSource,storage);
  await next.run('install');
  const cached=storage.get(`eiken-quest:${scope}:quest-v24`);
  assert.equal([...cached.keys()].filter(k=>k.includes('/audio/')).length,980);
  assert.ok([...cached.entries()].filter(([k])=>k.includes('/audio/')).every(([,v])=>v instanceof Response));
  await next.run('activate');
  assert.equal(storage.size,1);
});
test('Background lifecycle stops recordings, speech, BGM and exam repeats', () => {
  const app=read('js/app.js'), exam=read('js/exam.js');
  assert.ok(app.includes('AudioGuide.silence();'));
  assert.ok(app.includes('music.silence();'));
  assert.ok(app.includes('exam.setBackground(true)'));
  assert.ok(exam.includes('clearAudio();'));
  assert.ok(read('js/audio.js').includes('window.speechSynthesis?.cancel()'));
  assert.ok(read('update.html').includes('Wi-Fi接続済み・更新する'));
});

test('Collection cards distinguish permanent earned state from locked silhouettes', () => {
  const app=read('js/app.js'), css=read('css/style.css');
  assert.ok(app.includes("card.dataset.status = earned ? 'earned' : 'locked'"));
  assert.ok(app.includes("if (achievementView && earned) clearStamp(card)"));
  assert.ok(app.includes("if (achievementView && earned) clearStamp(detail)"));
  assert.ok(app.includes("'クリア', { className: 'clear-stamp' }"));
  assert.ok(css.includes('.equipment-sprite.locked { filter: brightness(0) invert(.40); }'));
  assert.ok(css.includes('transform: rotate(-12deg)'));
  assert.ok(app.includes("revealed || item.id !== equipment.finalId"));
});

test('New equipment is persisted, backup-compatible and never assigned to old acquisitions', () => {
  const state=Records.load(ids,writingIds,new Set()).data;
  state.collection.earned.ach001='2026-12-07';
  state.newEquipment=['ach001'];
  const restored=Records.readBackup(Records.exportText(state,100),ids,writingIds,new Set()).data;
  assert.deepEqual(Array.from(restored.newEquipment),['ach001']);
  const old={...state,version:7};
  delete old.newEquipment;
  const migrated=Records.parse(JSON.stringify(old),ids,writingIds,new Set());
  assert.deepEqual(Array.from(migrated.newEquipment),[]);
  assert.equal(migrated.collection.earned.ach001,'2026-12-07');
  assert.throws(()=>Records.parse(JSON.stringify({...state,newEquipment:['ach002']}),ids,writingIds,new Set()));
  assert.throws(()=>Records.parse(JSON.stringify({...state,newEquipment:['ach001','ach001']}),ids,writingIds,new Set()));
});

test('Quest home uses supplied local magic book and accessible pixel heading', () => {
  const html=read('index.html'), app=read('js/app.js');
  assert.match(html,/id="home-title"[^>]*><span class="quest-heading-text">QUEST SELECT<\/span>/);
  assert.ok(html.includes('class="quest-pixel-heading"'));
  assert.ok(html.includes('src="./icons/magic-book.webp"'));
  assert.ok(!app.includes("querySelector('.showcase')"));
  assert.ok(workerSource.includes("'./icons/magic-book.webp'"));
  assert.ok(fs.statSync(path.join(root,'icons/magic-book.webp')).size < 10000);
});

test('Title scene keeps original castle and uses local transparent dragon sprite', () => {
  const html=read('index.html'), css=read('css/style.css');
  const scene=html.match(/<div class="title-landscape"[^>]*>[\s\S]*?<\/div>/)[0];
  assert.ok(scene.includes('src="./icons/title-dragon.webp"'));
  assert.ok(!scene.includes('wizard.svg'));
  assert.ok(css.includes("url('../icons/moon-castle.svg') center 56% / cover no-repeat"));
  assert.ok(workerSource.includes("'./icons/title-dragon.webp'"));
  assert.ok(fs.statSync(path.join(root,'icons/title-dragon.webp')).size < 5000);
});

test('Stale tabs cannot overwrite learning, imports, reset or acknowledged equipment', () => {
  const key='eiken-quest:release:progress';
  const map=new Map();
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const a=gameContext(storage), b=gameContext(storage);
  const p=a.Records.load(ids).data, q=b.Records.load(ids).data;
  p.answered=1; p.correct=1; p.xp=10;
  a.Collection.answer(p.collection,'q01',true,false,'2026-12-08');
  p.collection.earned.ach001='2026-12-08'; p.newEquipment=['ach001'];
  assert.equal(a.Records.save(p,[ids]),true);
  const saved=map.get(key);
  q.answered=1; q.correct=1; q.xp=10;
  b.Collection.answer(q.collection,'q02',true,false,'2026-12-08');
  assert.equal(b.Records.hasConflict(),true);
  assert.equal(b.Records.save(q,[ids]),false);
  assert.equal(b.Records.save({...q,newEquipment:[]},[ids]),false);
  assert.equal(b.Records.reset(),null);
  assert.equal(map.get(key),saved);
  assert.equal(b.Records.readBackup(b.Records.exportText(q,100),ids).data.collection.questions.q02.c,1);
  const reloaded=b.Records.load(ids).data;
  assert.equal(b.Records.hasConflict(),false);
  assert.equal(reloaded.collection.questions.q01.c,1);
  assert.equal(reloaded.newEquipment[0],'ach001');
  reloaded.answered++; reloaded.correct++; reloaded.xp+=10;
  b.Collection.answer(reloaded.collection,'q02',true,false,'2026-12-08');
  assert.equal(b.Records.save(reloaded,[ids]),true);
  assert.equal(a.Records.hasConflict(),true);
  assert.equal(a.Records.save(p,[ids]),false);
  assert.deepEqual(Object.keys(b.Records.load(ids).data.collection.questions),['q01','q02']);
});

test('Final trial automatic end accepts a perfect timely attempt and rejects late answers', async () => {
  let now=1000000, tick, result, calls=0;
  const nodes=new Map();
  const make=()=>({children:[],dataset:{},classList:{add(){}},textContent:'',value:'',
    hidden:false,disabled:false,focus(){},setAttribute(){},append(...x){this.children.push(...x);},
    replaceChildren(...x){this.children=x;},addEventListener(){}});
  const document={hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);},
    createElement:make,createElementNS:make};
  const context=vm.createContext({document,Date:{now:()=>now},
    AudioGuide:{stop(){},playRecording(){return true;}},
    setInterval:fn=>{tick=fn;return 1;},clearInterval(){},setTimeout:()=>2,clearTimeout(){}});
  vm.runInContext(read('js/game.js')+'\n'+read('js/exam.js')+'\n'+read('js/collection.js'),context);
  const {Exam,Collection}=vm.runInContext('({Exam,Collection})',context);
  const mounted=Exam.mount({button:(_text,handler)=>Object.assign(make(),{handler}),confirmAction:async()=>true,
    onDone:r=>{result=r;calls++;},onLeave(){},onCheckpoint(){},sound:()=>true});
  const session=Exam.create(finalExam,true,now);
  const answers=Object.fromEntries([...session.written,...session.listening].map(q=>[q.id,q.writing?q.sample:q.correctAnswer]));
  const checks=Object.fromEntries(session.written.filter(q=>q.writing).map(q=>[q.id,Object.fromEntries(q.checkpoints.map((_,i)=>[i,true]))]));
  const resume=(overrides={})=>mounted.start(finalExam,true,{phase:'listening',index:29,deadline:now+50000,answers:{...answers},checks,inTime:true,heard:2,...overrides});
  resume(); now+=50000; tick();
  assert.equal(result.reading,30); assert.equal(result.listening,30);
  assert.equal(result.writing,true); assert.equal(result.inTime,true); assert.equal(Collection.qualifies(result),true);
  tick(); assert.equal(calls,1);
  const late={...answers}; delete late[session.listening[29].id];
  resume({answers:late});
  const last=nodes.get('exam-question').children.at(-1);
  const correctIndex=session.listening[29].choices.indexOf(session.listening[29].correctAnswer);
  now+=50000; last.children[correctIndex].handler();
  assert.equal(result.listening,29); assert.equal(result.inTime,true);
  resume({deadline:now-1}); assert.equal(result.inTime,true);
  resume({inTime:false}); now+=50000; tick(); assert.equal(result.inTime,false);
  mounted.start(finalExam,true,{phase:'written',index:0,deadline:now-1,answers:{...answers},checks,inTime:true,heard:0});
  assert.equal(nodes.get('exam-action').textContent,'リスニングを開始');
  await nodes.get('exam-action').onclick();
  now+=30*50000; tick();
  assert.equal(result.inTime,false);
});

test('Mixed quest reports only attempted fields and correctly handles tied weak fields', () => {
  const app=read('js/app.js');
  const modes=app.slice(app.indexOf('  const modes ='),app.indexOf('  const gameButtons'));
  const fn=app.slice(app.indexOf('  function renderResultDetails()'),app.indexOf('  function nextQuestion()'));
  const calculate=allCorrect=>{
    const nodes=new Map(), values={}, rows=[];
    const stage={answers:Object.entries({vocabulary:3,grammar:3,reading:2,listening:2}).flatMap(([mode,n])=>
      Array.from({length:n},(_,i)=>({question:{mode,passage:mode==='reading'?{title:'Story',translation:'訳'}:undefined},choice:'A',correct:allCorrect||i!==0})))};
    const context=vm.createContext({activeMode:'boss',stage,byId:id=>{if(!nodes.has(id))nodes.set(id,{replaceChildren(){}});return nodes.get(id);},
      setText:(id,value)=>{values[id]=value;},addText:(_node,tag,value)=>{if(tag==='li')rows.push(value);},
      accuracy:(c,n)=>n?Math.round(c/n*100)+'%':'—'});
    vm.runInContext(modes+'\n'+fn+'\nrenderResultDetails();',context);
    return {values,rows};
  };
  const mixed=calculate(false);
  assert.equal(mixed.values['result-weak'],'苦手分野：リスニングクエスト、長文読解');
  assert.ok(!mixed.rows.some(row=>typeof row==='string'&&row.includes('0 / 0')));
  assert.equal(calculate(true).values['result-weak'],'苦手分野：今回は全問正解');
});

test('English writing fields request no spelling assistance, correction or capitalization', () => {
  const tag=read('index.html').match(/<textarea id="writing-answer"[^>]*>/)[0];
  const attrs={lang:'en',inputmode:'text',autocomplete:'off',autocorrect:'off',autocapitalize:'none',spellcheck:'false'};
  for (const [name,value] of Object.entries(attrs)) assert.ok(tag.includes(name+'="'+value+'"'),name);
  const nodes=new Map();
  const make=()=>({children:[],attributes:{},classList:{add(){}},textContent:'',value:'',
    focus(){},setAttribute(k,v){this.attributes[k]=v;},append(...x){this.children.push(...x);},
    replaceChildren(...x){this.children=x;},addEventListener(){}});
  const document={hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);},
    createElement:make,createElementNS:make};
  const context=vm.createContext({document,Date:{now:()=>1000000},
    AudioGuide:{stop(){},playRecording(){return true;}},
    setInterval:()=>1,clearInterval(){},setTimeout:()=>2,clearTimeout(){}});
  vm.runInContext(read('js/game.js')+'\n'+read('js/exam.js'),context);
  const Exam=vm.runInContext('Exam',context);
  const mounted=Exam.mount({button:()=>make(),confirmAction:async()=>true,
    onDone(){},onLeave(){},onCheckpoint(){},sound:()=>true});
  for (const index of [30,31]) {
    mounted.start(finalExam,true,{phase:'written',index,deadline:1000001,answers:{},checks:{},inTime:true,heard:0});
    const field=nodes.get('exam-question').children.find(n=>n.attributes['aria-label']==='英作文の解答');
    assert.ok(field);
    for (const [k,v] of Object.entries(attrs)) assert.equal(field.attributes[k],v,k);
  }
});

test('Quest preparation and completion use distinct original loops without overlapping the home theme', async () => {
  const Music=vm.runInNewContext(read('js/music.js')+'\nGameMusic',{});
  assert.equal(Music.themeFor('home'),'home');
  assert.equal(Music.themeFor('quest-entry'),'challenge');
  assert.equal(Music.themeFor('results'),'victory');
  assert.equal(Music.themeFor('exam-results'),'home');
  const events=[], buffers=[];
  let clock=0, active=0;
  class Context {
    constructor(){this.state='running';this.destination={};}
    get currentTime(){return clock;}
    createBuffer(c,n,r){const a=new Float32Array(n),b={duration:n/r,getChannelData:()=>a};buffers.push(b);return b;}
    createBufferSource(){return {connect(n){return n},disconnect(){},start(_t,offset){
      assert.equal(active,0);active++;events.push(['start',this.buffer.duration,offset]);
    },stop(){assert.equal(active,1);active--;events.push(['stop']);}}}
    createGain(){return {gain:{value:0},connect(){},disconnect(){}}}
    suspend(){this.state='suspended';return Promise.resolve();}
    resume(){this.state='running';return Promise.resolve();}
  }
  const m=Music.create(Context,null);
  const sync=(screen,flags=[false,false,true,true])=>m.sync(Music.permitted(screen,...flags),true,Music.themeFor(screen));
  sync('home');clock=3;
  sync('quest-entry');assert.equal(events[2][2],0);
  const challenge=events[2][1];assert.ok(challenge>28&&challenge<29);
  sync('quest-entry');assert.equal(events.length,3);
  sync('battle');assert.equal(active,0);
  sync('results');const victory=events.at(-1)[1];assert.ok(victory>15&&victory<16);
  sync('results',[false,true,true,true]);assert.equal(active,0);
  sync('results');assert.equal(active,1);
  sync('home');assert.equal(events.at(-1)[2],3);
  assert.equal(buffers.length,3);
  for(const buffer of buffers){
    const a=buffer.getChannelData(0);let peak=0,rms=0;
    for(const v of a){assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));rms+=v*v;}
    assert.equal(a[0],0);assert.equal(a.at(-1),0);
    assert.ok(peak>.1&&peak<.8);assert.ok(Math.sqrt(rms/a.length)>.03);
  }
  for(const flags of [[true,false,true,true],[false,true,true,true],[false,false,false,true],[false,false,true,false]]){
    sync('quest-entry',flags);assert.equal(active,0);
    sync('quest-entry');assert.equal(active,1);
  }
  m.setEnabled(false);assert.equal(active,0);sync('results');assert.equal(active,0);
});

test('Short-question countdown is paused and resumed without resetting the deadline', () => {
  for (const mode of ['vocabulary','grammar','contextual','conversation']) {
    assert.equal(Game.questionTimeLimit(mode,'new'),60000);
    assert.equal(Game.questionTimeLimit(mode,'review'),0);
  }
  for (const mode of ['listening','reading','writing','boss','exam']) assert.equal(Game.questionTimeLimit(mode,'new'),0);
  let now=100;
  const clock=Game.createQuestionClock(60000,()=>now);
  assert.equal(clock.remaining(),60000);
  clock.resume();now+=10000;
  assert.equal(clock.remaining(),50000);
  now+=47000;
  assert.equal(clock.remaining(),3000);
  clock.pause();now+=40000;clock.pause();
  assert.equal(clock.remaining(),3000);
  clock.resume();now+=2000;clock.resume();
  assert.equal(clock.remaining(),1000);
  now+=1001;assert.equal(clock.remaining(),0);
});

test('Time-out is one wrong answer, no XP, breaks combo, and advances once', () => {
  const stage=makeStage();
  Game.answer(stage,current(stage).correctAnswer);
  assert.equal(stage.combo,1);
  assert.equal(Game.advance(stage),true);
  assert.equal(Game.answer(stage,null),null);
  const question=current(stage);
  const result=Game.timeout(stage);
  assert.equal(result.id,question.id);
  assert.equal(result.correct,false);
  assert.equal(result.earned,0);
  assert.equal(stage.answers[1].choice,null);
  assert.equal(stage.combo,0);
  assert.equal(stage.xp,10);
  assert.equal(Game.timeout(stage),null);
  assert.equal(Game.answer(stage,question.correctAnswer),null);
  assert.equal(Game.advance(stage),true);
  assert.equal(Game.advance(stage),false);
  while(!stage.finished) { Game.timeout(stage); Game.advance(stage); }
  assert.equal(stage.answers.length,10);
  assert.equal(stage.correct,1);
});
