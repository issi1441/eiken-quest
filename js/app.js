'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const setText = (id, text) => { byId(id).textContent = text; };
  const headings = {
    title: 'title-heading', home: 'home-title', battle: 'question', results: 'results-title', review: 'review-title',
    quest: 'quest-title', writing: 'writing-title', records: 'records-title',
    'quest-entry': 'quest-entry-title',
    collection: 'collection-title', 'exam-entry': 'exam-entry-title', exam: 'exam-title', 'exam-results': 'exam-results-title',
  };
  const modes = {
    vocabulary: { label: '単語クエスト', file: './data/vocabulary.json', reviewList: 'review-list' },
    grammar: { label: '文法クエスト', file: './data/grammar.json', reviewList: 'review-grammar-list' },
    listening: { label: 'リスニングクエスト', file: './data/listening.json', reviewList: 'review-listening-list' },
    contextual: { label: '語句空所補充', file: './data/contextual.json', reviewList: 'review-contextual-list' },
    conversation: { label: '会話文空所補充', file: './data/conversation.json', reviewList: 'review-conversation-list' },
    reading: { label: '長文読解', file: './data/reading.json', reviewList: 'review-reading-list' },
  };
  const gameButtons = [
    ['start', 'vocabulary'], ['grammar-start', 'grammar'],
    ['listening-start', 'listening'], ['boss-start', 'boss'],
  ];
  const writingFile = './data/writing.json';
  const banks = {};
  let passages = [];
  let writingItems = [];
  let validIds = new Set();
  let writingIds = new Set();
  let activeMode = 'vocabulary';
  let activePassage;
  let activeWriting;
  let progress;
  let stage;
  let screen = 'title';
  let importCandidate;
  let equipment, catalog, finalData;
  const mockData = new Map();
  let achievementView = false;
  let catalogNew = new Set();
  let lastExamFinal = false, lastExamMock = 0;
  let activeOrder, activeFocus;
  let pendingQuest;
  let questionClock, questionTimer;
  let leavingBattle = false;
  let audioContext;
  let audioBackground = false;
  const rewardOscillators = new Set();
  let musicStorage;
  try { musicStorage = window.localStorage; } catch { /* Optional device setting. */ }
  const music = GameMusic.create(window.AudioContext || window.webkitAudioContext, musicStorage, renderMusicPrompt);
  let saveIds;
  let backupSettings = Backup.load();
  let exportBusy = false;
  const timeFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' });

  function insertIcon(element, name) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('class', 'rpg-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const drawing = byId('rpg-inline-' + name);
    if (!drawing) return;
    icon.setAttribute('viewBox', drawing.getAttribute('viewBox'));
    icon.setAttribute('shape-rendering', 'crispEdges');
    for (const path of drawing.children) icon.append(path.cloneNode(true));
    element.prepend(icon);
  }

  const actionIcons = {
    start: 'book', 'grammar-start': 'scroll', 'listening-start': 'crystal', 'quest-open': 'quill',
    'boss-start': 'temple', 'exam-open': 'tower', 'collection-open': 'shield', 'achievements-open': 'trophy',
    'review-open': 'arrows', 'records-open': 'log', 'goal-heading': 'flag',
    'review-title': 'arrows', 'records-title': 'log', 'quest-title': 'book', 'results-title': 'trophy',
    'exam-entry-title': 'tower', 'exam-results-title': 'trophy', 'save-title': 'log', 'contextual-start': 'scroll',
    'conversation-start': 'scroll', 'quest-reading-title': 'book', 'quest-email-title': 'quill',
    'quest-opinion-title': 'quill', 'quest-entry-title': 'crystal',
  };
  for (const [id, image] of Object.entries(actionIcons)) {
    const element = byId(id);
    element.querySelector(':scope > span[aria-hidden="true"]')?.remove();
    insertIcon(element, image);
  }

  function notify(message = '') {
    setText('notice', message);
    byId('notice').hidden = !message;
  }

  function showSaveConflict() {
    if (!progress || !Records.hasConflict()) return false;
    byId('save-conflict').hidden = false;
    return true;
  }

  function saveProgress() {
    const updatedAt = Date.now();
    const next = { ...progress, updatedAt };
    if (Records.save(next, saveIds)) {
      progress.updatedAt = updatedAt;
      if (backupSettings.changed <= backupSettings.exported) backupSettings.changed = updatedAt;
      Backup.save(backupSettings);
      return true;
    }
    if (!showSaveConflict()) notify('端末に保存できませんでした。学習記録からJSONを保存できます。');
    return false;
  }

  function renderMusicPrompt() {
    const button = byId('music-start');
    if (!button) return;
    button.hidden = !(screen === 'home' && progress?.audio && music.enabled() && !music.playing() && !document.hidden);
  }

  function syncMusic(gesture = false) {
    music.sync(GameMusic.permitted(screen, document.hidden || audioBackground, byId('reward-dialog').open,
      progress?.audio === true, AudioGuide.idle()), gesture, GameMusic.themeFor(screen));
    renderMusicPrompt();
  }

  function renderMusicSetting() {
    const enabled = music.enabled();
    byId('music-toggle').setAttribute('aria-pressed', String(enabled));
    setText('music-toggle', enabled ? 'BGM ON' : 'BGM OFF');
  }

  function updateSound() {
    const enabled = progress?.audio ?? true;
    byId('sound').setAttribute('aria-pressed', String(enabled));
    setText('sound-label', enabled ? '音声 ON' : '音声 OFF');
    setText('sound-icon', enabled ? '♫' : '♪');
    byId('audio-word').disabled = !enabled;
    byId('audio-example').disabled = !enabled;
    byId('quest-entry-toggle').setAttribute('aria-pressed', String(enabled));
    setText('quest-entry-toggle', enabled ? '音声 ON' : '音声 OFF');
    const auto = ['vocabulary','listening','boss'].includes(pendingQuest?.mode);
    setText('quest-entry-sound', !enabled ? '音声 OFF · ボタンでONにできます。' :
      auto ? '音声 ON · 単語・リスニングの問題音声を自動再生します。' : '音声 ON');
    renderMusicSetting();
    syncMusic();
  }

  function play(text, automatic = false) {
    const message = '端末内の英語音声で読み上げできませんでした。英語音声の設定を確認してください。';
    if (!progress.audio || audioBackground || document.hidden) return;
    const reportError = () => { if (!automatic) notify(message); };
    const started = Array.isArray(text) ? AudioGuide.speakSequence(text, reportError) : AudioGuide.speak(text, reportError);
    if (!started) reportError();
  }

  function show(target) {
    AudioGuide.stop();
    if (target !== 'battle') stopQuestionTimer();
    screen = target;
    syncMusic();
    document.body.dataset.screen = target;
    byId('top-back').hidden = !['collection', 'quest', 'quest-entry'].includes(target);
    setText('top-back', target === 'collection' ? '← 戻る' : '← ホーム');
    if (target === 'home') updateBackupStatus();
    for (const id of Object.keys(headings)) byId(id).hidden = id !== screen;
    if (target !== 'battle') byId(headings[screen]).focus();
  }

  function renderHome() {
    const days = Game.daysUntilExam();
    setText('countdown', days > 0 ? `あと ${days} 日` : days === 0 ? '試験当日' : '試験日を経過');
    if (!progress) return;
    setText('home-level', Game.level(progress.xp));
    setText('home-xp', `${progress.xp} XP`);
    const count = Collection.ordinaryCount(progress.collection, equipment);
    setText('home-stages', `${count} / ${equipment.ordinaryCount}`);
    const pending = progress.newEquipment.length;
    setText('home-new-equipment', `NEW ✦ ${pending}`);
    byId('home-new-equipment').hidden = !pending;
    const revealed = count === equipment.ordinaryCount;
    const finalSlot = byId('final-home-slot');
    finalSlot.hidden = !revealed;
    if (revealed && !finalSlot.firstChild) {
      const button = makeButton('隠し試練へ', () => openExam(true));
      button.className = 'button primary';
      finalSlot.append(button);
    } else if (!revealed) finalSlot.replaceChildren();
    if (revealed) finalSlot.firstChild.textContent = progress.checkpoint ? '隠し試練の続きへ' : '隠し試練へ';
    byId('home-final').hidden = !revealed;
    setText('home-final', revealed ? `隠し装備 ${progress.collection.final ? 1 : 0} / 1` : '');
    const next = collectionRows().filter(row => !row.earned && row.item.id !== equipment.finalId).sort(byNear)[0];
    byId('goal-panel').hidden = false;
    setText('home-goal', next ? `${next.item.achievement} · ${next.item.condition.description}` :
      progress.collection.final ? `GAME COMPLETE · ${progress.collection.final.date}` : '装備100種を達成。隠し試練に挑戦できます。');
    byId('goal-meter').hidden = !next;
    if (next) {
      byId('goal-progress').max = next.item.condition.target;
      byId('goal-progress').value = next.value;
      setText('goal-progress-label', `${next.value} / ${next.item.condition.target} · 残り ${next.item.condition.target - next.value}`);
    }
    setText('review-count', progress.review.length);
    updateBackupStatus();
  }

  function confirmAction(message, { backup = false, accept = '続ける', cancel = '戻る' } = {}) {
    const dialog = byId('confirmation-dialog');
    setText('confirmation-text', message);
    setText('confirmation-accept', accept);
    setText('confirmation-cancel', cancel);
    byId('export-before-reset').hidden = !backup;
    dialog.returnValue = 'cancel';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close',
      () => resolve(dialog.returnValue === 'accept'), { once: true }));
  }

  async function goHome() {
    if (screen === 'title') return;
    if (screen === 'exam') { byId('exam-leave').click(); return; }
    if (screen === 'battle') {
      if (leavingBattle) return;
      leavingBattle = true;
      pauseQuestionTimer();
      const leave = await confirmAction('クエストを中断しますか？ ここまでの回答と獲得経験値は保存されます。ホームへ戻ると、次回は新しいクエストになります。',
        { cancel: 'クエストを続ける', accept: 'クエストを中断する' });
      leavingBattle = false;
      if (!leave) { resumeQuestionTimer(); return; }
    }
    stopQuestionTimer();
    pendingQuest = undefined;
    stage = undefined;
    renderHome();
    show('home');
  }

  function renderBattleStats() {
    byId('quest-progress').max = stage.questions.length;
    byId('quest-progress').value = stage.answers.length;
    setText('quest-progress-label', `${stage.answers.length} / ${stage.questions.length}`);
    setText('combo', stage.combo);
    setText('battle-level', Game.level(progress.xp));
    setText('stage-xp', stage.xp);
  }

  function listen(question, automatic = false) {
    if (!progress.audio || audioBackground || document.hidden) return;
    const original = banks.listening.find(item => item.id === question.id);
    const reportError = () => {
      if (!automatic) notify('音声を再生できませんでした。「問題を聞く」で再試行してください。');
    };
    if (!automatic) notify();
    if (AudioGuide.playRecording(question, original.choices, reportError)) return;
    const lines = [...question.script];
    if (question.part === 1) {
      const numbers = ['One', 'Two', 'Three'];
      question.choices.forEach((choice, index) => {
        lines.push({ speaker: 'Options', text: `${numbers[index]}. ${choice}` });
      });
    } else {
      lines.push({ speaker: 'Question', text: question.question });
    }
    play(lines, automatic);
  }

  function makeButton(text, handler, language) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary';
    button.textContent = text;
    if (language) button.lang = language;
    button.addEventListener('click', handler);
    return button;
  }

  function renderQuestionTimer(remaining) {
    byId('question-time-progress').value = remaining;
    setText('question-time-label', remaining > 0 ? `残り ${Math.ceil(remaining / 1000)}秒` : '時間切れ');
    byId('question-timer').dataset.urgent = String(remaining <= 3000);
  }

  function stopQuestionTimer() {
    clearInterval(questionTimer);
    questionTimer = undefined;
    questionClock = undefined;
    byId('question-timer').hidden = true;
  }

  function pauseQuestionTimer() {
    clearInterval(questionTimer);
    questionTimer = undefined;
    if (questionClock) questionClock.pause();
  }

  function tickQuestionTimer() {
    if (!questionClock || screen !== 'battle' || !stage || stage.answered ||
        leavingBattle || audioBackground || document.hidden) return;
    const left = questionClock.remaining();
    renderQuestionTimer(left);
    if (left <= 0) grade(null, stage.questions[stage.index]);
  }

  function resumeQuestionTimer() {
    if (!questionClock || questionTimer !== undefined || screen !== 'battle' ||
        leavingBattle || audioBackground || document.hidden || stage.answered) return;
    questionClock.resume();
    questionTimer = setInterval(tickQuestionTimer, 100);
    tickQuestionTimer();
  }

  function startQuestionTimer(question) {
    stopQuestionTimer();
    const duration = Game.questionTimeLimit(question.mode, activeOrder);
    if (!duration) return;
    questionClock = Game.createQuestionClock(duration);
    byId('question-time-progress').max = duration;
    byId('question-timer').hidden = false;
    renderQuestionTimer(duration);
    resumeQuestionTimer();
  }

  function renderQuestion() {
    const question = stage.questions[stage.index];
    const { mode, part } = question;
    const listenByNumber = mode === 'listening' && part === 1;
    const vocabulary = mode === 'vocabulary';
    const listening = mode === 'listening';
    const reading = mode === 'reading';
    const modeLabel = listening ? `リスニング 第${part}部` : modes[mode].label;
    const prompt = {
      vocabulary: '日本語の意味を選ぼう。',
      grammar: '空欄に入る語句を選ぼう。',
      contextual: '文の空欄に入る語句を選ぼう。',
      conversation: '会話がつながる語句を選ぼう。',
      listening: listenByNumber ? 'この練習ではイラストを使いません。応答を聞き、番号を選ぼう。' : '音声を聞き、答えを選ぼう。繰り返し聞けます。',
      reading: '英文を読み、答えを選ぼう。',
    };
    byId('battle').dataset.field = mode;
    byId('battle-mode').hidden = false;
    setText('battle-mode', activeMode === 'boss' ? `総合クエスト · ${modeLabel}` : modeLabel);
    insertIcon(byId('battle-mode'), activeMode === 'boss' ? 'temple' : ({
      vocabulary: 'book', grammar: 'scroll', contextual: 'scroll', conversation: 'scroll', listening: 'crystal', reading: 'book',
    })[mode]);
    setText('question-number', `第 ${stage.index + 1} / ${stage.questions.length} 問${progress.review.includes(question.id) ? ' · 復習' : ''}`);
    setText('question', listenByNumber ? '応答を選ぼう' : question.question);
    byId('question').lang = listenByNumber ? 'ja' : 'en';
    setText('prompt', prompt[mode]);
    byId('audio-word').hidden = !(vocabulary || listening);
    setText('audio-word-label', listening ? '問題を聞く' : '単語を聞く');
    byId('audio-example').hidden = !(vocabulary || mode === 'grammar');
    setText('audio-example-label', vocabulary ? '例文を聞く' : '英文を聞く');
    byId('passage').hidden = !reading;
    setText('passage-title', question.passage?.title || '');
    setText('passage-text', question.passage?.passage || '');
    byId('feedback').hidden = true;
    for (const id of ['answer-label', 'explanation', 'example', 'example-translation']) setText(id, '');
    byId('choices').replaceChildren();
    question.choices.forEach((choice, index) => {
      const button = makeButton(listenByNumber ? `選択肢 ${index + 1}` : choice,
        () => grade(choice, question, button), vocabulary || listenByNumber ? 'ja' : 'en');
      button.className = 'button choice';
      byId('choices').append(button);
    });
    renderBattleStats();
    byId('question').focus();
    // 初回も次問もユーザー操作と同じ処理で自動再生する。
    if (vocabulary) play(question.audioText, true);
    if (listening) listen(question, true);
    startQuestionTimer(question);
  }

  function startStage(mode, passage, order = byId('study-order').value, focus) {
    if (!progress) return;
    const info = {
      vocabulary: ['book','全10問に挑戦！ 英単語・熟語の意味を選ぼう。','音声ONなら問題の英語を自動再生します。'],
      grammar: ['scroll','全10問に挑戦！ 正しい文法を選ぼう。','採点後に英文の音声を聞けます。'],
      listening: ['crystal','全10問に挑戦！ 英語を聞いて答えよう。','音量を確認しよう。音声は何度でも聞き直せます。'],
      contextual: ['scroll','全10問に挑戦！ 文脈に合う語句を選ぼう。','準備ができたらスタートしよう。'],
      conversation: ['scroll','全10問に挑戦！ 会話に合う語句を選ぼう。','準備ができたらスタートしよう。'],
      reading: ['book',passage ? `全${passage.questions.length}問 · ${passage.title}` : '長文読解','英文を読んで、すべての設問に答えよう。'],
      boss: ['temple','全10問に挑戦！ 単語・文法・読解・リスニングの総合クエスト。','途中で英語音声が流れます。音量を確認しよう。'],
    };
    const [icon, description, guidance] = info[mode];
    const timed = Game.questionTimeLimit(mode, order) || (mode === 'boss' && Game.questionTimeLimit('grammar', order));
    const timerGuidance = timed ? (mode === 'boss' ? ' 単語・文法は1問10秒、読解・リスニングは制限なし。' :
      ' 1問10秒。時間切れは不正解になります。') : ' 1問ごとの制限時間はありません。';
    prepareQuest({ mode, passage, order, focus }, mode === 'boss' ? '総合クエスト' : modes[mode].label, icon, description, guidance + timerGuidance);
  }

  function prepareQuest(request, title, icon, description, guidance) {
    pendingQuest = { ...request, from: screen };
    notify();
    setText('quest-entry-title', title);
    insertIcon(byId('quest-entry-title'), icon);
    setText('quest-entry-description', description);
    setText('quest-entry-guidance', guidance);
    show('quest-entry');
    updateSound();
  }

  function beginStage(mode, passage, order, focus) {
    if (!progress) return;
    notify();
    activeMode = mode;
    activePassage = passage;
    activeOrder = order;
    activeFocus = focus;
    const bank = mode === 'boss' ? Object.values(banks).flat() : banks[mode];
    const today = Collection.today();
    const target = Collection.priority(progress.collection, bank, progress.review, order, today);
    if (focus) {
      for (const entry of bank.filter(focus)) {
        if (!progress.collection.questions[entry.id]?.c && !target.includes(entry.id)) target.push(entry.id);
      }
      const focused = target.filter(id => bank.some(entry => entry.id === id && focus(entry)));
      if (focused.length) target.splice(0, target.length, ...focused);
    }
    if (mode === 'boss') {
      stage = Game.createBossStage(banks, target);
    } else if (mode === 'reading') {
      stage = Game.prepareStage(banks.reading.filter(item => item.passage === passage));
    } else if (mode === 'listening') {
      stage = Game.createListeningStage(banks.listening, target);
    } else {
      stage = Game.createStage(banks[mode], target);
    }
    byId('battle').dataset.mode = mode;
    show('battle');
    renderQuestion();
  }

  function grade(choice, question, selectedButton) {
    if (screen !== 'battle' || !stage || stage.questions[stage.index] !== question ||
        leavingBattle || audioBackground || document.hidden) return;
    // Check the actual deadline even if the browser delayed the timer callback.
    const timedOut = !!questionClock && questionClock.remaining() <= 0;
    if (choice === null && !timedOut) return;
    const result = timedOut ? Game.timeout(stage) : Game.answer(stage, choice);
    if (!result) return;
    stopQuestionTimer();
    const { mode } = question;
    Collection.answer(progress.collection, question.id, result.correct, activeOrder === 'review' || progress.review.includes(question.id), Collection.today());
    const field = mode === 'vocabulary' ? null : progress[mode];
    progress.answered++;
    if (field) field.answered++;
    progress.xp += result.earned;
    progress.bestCombo = Math.max(progress.bestCombo, stage.bestCombo);
    if (result.correct) {
      progress.correct++;
      if (field) field.correct++;
      progress.review = progress.review.filter(id => id !== result.id);
    } else if (!progress.review.includes(result.id)) {
      progress.review.push(result.id);
    }
    if (stage.answers.length === stage.questions.length) {
      progress.stages++;
      if (activeMode === 'boss') progress.bossStages++;
      else if (activeMode !== 'vocabulary') progress[activeMode].stages++;
      Collection.complete(progress.collection, activeMode, stage.correct, activePassage, stage.questions.length);
    }
    for (const [index, button] of [...byId('choices').children].entries()) {
      button.disabled = true;
      if (question.choices[index] === question.correctAnswer) button.classList.add('correct');
    }
    if (!result.correct && !timedOut) selectedButton?.classList.add('incorrect');

    setText('feedback-title', result.correct
      ? `正解！ +${result.earned} XP`
      : timedOut ? '時間切れ！ 復習リストに追加したよ。' : '不正解。復習リストに追加したよ。');
    renderExplanation(question);
    setText('next', stage.index + 1 === stage.questions.length ? '結果を見る →' : '次の問題 →');
    byId('feedback').hidden = false;
    renderBattleStats();
    byId('feedback-title').focus();
    saveLearning();
  }

  function renderExplanation(question) {
    if (question.mode === 'reading') return;
    setText('explanation', question.explanation);
    if (question.mode === 'listening') {
      const transcript = question.script.map(line => question.part === 2
        ? `${line.speaker}: ${line.text}` : line.text);
      setText('answer-label', `正解　${question.correctAnswer}`);
      setText('example', transcript.join('\n'));
      setText('example-translation', question.translation);
    } else if (question.mode === 'grammar') {
      setText('answer-label', `文法　${question.grammar}`);
      setText('example', Game.completeSentence(question));
      setText('example-translation', question.translation);
    } else if (question.mode === 'contextual' || question.mode === 'conversation') {
      setText('answer-label', `正解　${question.correctAnswer}`);
      setText('example', Game.completeSentence(question));
      setText('example-translation', question.translation);
    } else {
      setText('answer-label', `意味　${question.translation}`);
      setText('example', question.example);
      setText('example-translation', question.exampleTranslation);
    }
  }

  function addText(container, tag, text, options = {}) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (options.lang) element.lang = options.lang;
    if (options.className) element.className = options.className;
    container.append(element);
    return element;
  }

  function renderResultDetails() {
    const isBoss = activeMode === 'boss';
    const title = isBoss ? '総合クエスト' : modes[activeMode].label;
    setText('results-title', activeMode === 'vocabulary' ? '学習結果' : `${title}の学習結果`);
    byId('result-breakdown').hidden = !isBoss;
    byId('results-quest').hidden = activeMode !== 'reading';
    const list = byId('result-fields');
    list.replaceChildren();
    if (isBoss) {
      const scores = Object.entries(modes).filter(([mode]) => stage.answers.some(answer => answer.question.mode === mode)).map(([mode, config]) => {
        const answers = stage.answers.filter(answer => answer.question.mode === mode);
        const correct = answers.filter(answer => answer.correct).length;
        addText(list, 'li', `${config.label}　${correct} / ${answers.length}（${accuracy(correct, answers.length)}）`);
        return { label: config.label, rate: correct / answers.length };
      });
      const minimum = Math.min(...scores.map(score => score.rate));
      setText('result-weak', minimum === 1 ? '苦手分野：今回は全問正解' :
        `苦手分野：${scores.filter(score => score.rate === minimum).map(score => score.label).join('、')}`);
    }
    const readingResults = byId('reading-results');
    readingResults.replaceChildren();
    const readAnswers = stage.answers.filter(answer => answer.question.mode === 'reading');
    readingResults.hidden = !readAnswers.length;
    if (!readAnswers.length) return;
    addText(readingResults, 'h2', '長文の日本語訳と解説');
    for (const passage of new Set(readAnswers.map(answer => answer.question.passage))) {
      const card = addText(readingResults, 'article', '', { className: 'feedback' });
      addText(card, 'h3', passage.title, { lang: 'en' });
      addText(card, 'p', passage.translation);
      const list = addText(card, 'ol', '', { className: 'record-modes' });
      for (const { question, choice, correct } of readAnswers.filter(answer => answer.question.passage === passage)) {
        const item = addText(list, 'li', question.question, { lang: 'en' });
        addText(item, 'p', `正解　${question.correctAnswer}`, { lang: 'ja' });
        if (!correct) addText(item, 'p', `選んだ答え　${choice}`, { lang: 'ja' });
        addText(item, 'p', question.explanation, { lang: 'ja' });
      }
    }
  }

  function nextQuestion() {
    if (screen !== 'battle' || !Game.advance(stage)) return;
    AudioGuide.stop();
    if (!stage.finished) {
      renderQuestion();
      return;
    }
    const completion = activeMode === 'reading' ? '長文読解の解答が完了しました。' : 'クエスト完走！';
    setText('result-summary', completion);
    setText('result-score', `${stage.correct} / ${stage.questions.length}`);
    setText('result-xp', `+${stage.xp}`);
    setText('result-combo', stage.bestCombo);
    setText('restart', activeMode === 'reading' ? 'この長文をもう一度' : '▶ もう10問');
    renderResultDetails();
    show('results');
  }

  function reviewHeading(question) {
    switch (question.mode) {
      case 'grammar': case 'contextual': case 'conversation': return Game.completeSentence(question);
      case 'listening': return question.script.map(line => line.text).join(' ');
      case 'reading': return `${question.passage.title} · ${question.question}`;
      default: return question.question;
    }
  }

  function showReview() {
    if (!progress) return;
    const reviewPassages = new Set();
    for (const [mode, config] of Object.entries(modes)) {
      const list = byId(config.reviewList);
      list.replaceChildren();
      const questionsById = new Map(banks[mode].map(question => [question.id, question]));
      for (const id of progress.review) {
        const question = questionsById.get(id);
        if (!question) continue;
        const item = addText(list, 'li', '');
        if (mode === 'reading') reviewPassages.add(question.passage);
        addText(item, 'strong', reviewHeading(question), { lang: 'en' });
        item.append(`　${question.translation || question.explanation}`);
      }
      byId(`review-${mode}`).hidden = !list.children.length;
    }
    byId('review-passages').replaceChildren(...[...reviewPassages].map(makePassageButton));
    byId('review-empty').hidden = progress.review.length > 0;
    show('review');
  }

  function accuracy(correct, answered) {
    return answered ? `${Math.round(100 * correct / answered)}%` : '未回答';
  }

  function renderRecords() {
    updateBackupStatus();
    byId('restore-previous').hidden = !Records.previous(...saveIds);
    const history = progress.examHistory.filter(entry => entry.kind !== 'final' ||
      Collection.ordinaryCount(progress.collection, equipment) === equipment.ordinaryCount);
    byId('exam-history').hidden = !history.length;
    const historyList = byId('exam-history-list');
    historyList.replaceChildren();
    for (const entry of history) addText(historyList, 'li',
      `${timeFormat.format(entry.at)} · ${entry.kind === 'final' ? '隠し試練' : entry.kind === 'mock' ? Exam.mockTitle(entry.mockNumber) : '本番形式練習テスト'} · 読解 ${entry.reading}/30 · 聴解 ${entry.listening}/30`);
    const { answered, correct, bestCombo } = progress;
    setText('record-summary', `合計：回答 ${answered}問 ／ 正解 ${correct}問 ／ 最大コンボ ${bestCombo}`);
    for (const [mode, config] of Object.entries(modes)) {
      const stats = Records.fieldStats(progress, mode);
      setText(`record-${mode}`,
        `${config.label}：回答 ${stats.answered}問 ／ 正解 ${stats.correct}問（${accuracy(stats.correct, stats.answered)}） ／ 完走 ${stats.stages}回`);
    }
  }

  function makePassageButton(passage) {
    return makeButton(passage.title, () => startStage('reading', passage), 'en');
  }

  function showQuest() {
    notify();
    byId('quest-passages').replaceChildren(...passages.map(makePassageButton));
    for (const type of ['email', 'opinion']) {
      const activities = writingItems.filter(item => item.type === type);
      byId(`quest-${type}`).replaceChildren(...activities.map((item, index) => {
        const status = progress.drafts[item.id]?.completed ? '・入力完了' :
          progress.drafts[item.id]?.text ? '・下書きあり' : '';
        return makeButton(`第 ${index + 1} 題${status}`, () => showWriting(item));
      }));
    }
    show('quest');
  }

  function showWriting(item) {
    prepareQuest({ mode: 'writing', item }, item.type === 'email' ? 'Eメール返信' : '意見英作文',
      'quill', `目安 ${item.minWords}〜${item.maxWords}語`, '下書きは端末に自動保存されます。');
  }

  function beginWriting(item) {
    activeWriting = item;
    setText('writing-title', item.type === 'email' ? 'Eメール返信' : '意見英作文');
    insertIcon(byId('writing-title'), 'quill');
    setText('writing-prompt', item.prompt);
    const checks = byId('writing-checks');
    checks.replaceChildren();
    item.checkpoints.forEach((checkpoint, index) => {
      const li = addText(checks, 'li', checkpoint);
      if (item.type === 'email') addText(li, 'p', item.questions[index], { lang: 'en' });
    });
    byId('writing-answer').value = progress.drafts[item.id]?.text || '';
    byId('writing-copy-fallback').hidden = true;
    renderWriting();
    show('writing');
  }

  function renderWriting() {
    const item = activeWriting;
    const count = Game.countWords(byId('writing-answer').value);
    setText('writing-count', `${count}語 ／ 目安 ${item.minWords}〜${item.maxWords}語`);
    byId('writing-done').disabled = !count;
    byId('writing-copy').disabled = !count;
    const completed = progress.drafts[item.id]?.completed;
    byId('writing-sample').hidden = !completed;
    setText('writing-sample-text', completed ? item.sample : '');
  }

  function updateWriting(completed) {
    const text = byId('writing-answer').value;
    if (completed && !Game.countWords(text)) return;
    byId('writing-copy-fallback').hidden = true;
    progress.drafts[activeWriting.id] = { text, completed };
    if (completed) {
      const eligible = Collection.submitWriting(progress.collection, activeWriting, text, Collection.today());
      if (!eligible) notify('目安語数に収まった提出が、英作文の実績になります。');
      saveLearning();
    } else saveProgress();
    renderWriting();
  }

  async function copyWriting() {
    const item = activeWriting;
    const text = byId('writing-answer').value.trim();
    const request = [
      '英検3級の練習で書いた英文です。課題への答え方、文法、語彙を確認し、小学生向けに日本語で添削してください。',
      `課題（${item.minWords}〜${item.maxWords}語が目安）`, item.prompt, '',
      '確認する点', ...item.checkpoints, '', '自分の英文', text,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(request);
      if (screen === 'writing' && activeWriting === item) notify('添削依頼用テキストをコピーしました。');
    } catch {
      if (screen === 'writing' && activeWriting === item) {
        byId('writing-copy-text').value = request;
        byId('writing-copy-fallback').hidden = false;
        byId('writing-copy-text').select();
        notify('コピー用テキストを選択しました。端末のコピー操作を使ってください。');
      }
    }
  }

  function updateBackupStatus() {
    const last = backupSettings.exported;
    setText('backup-last', last ? `最終書き出し ${timeFormat.format(last)}（日本時間）` : 'バックアップの書き出し記録はありません。');
    byId('backup-enabled').checked = !backupSettings.disabled;
    byId('backup-reminder').hidden = !progress || !Backup.due(backupSettings);
  }

  function downloadBackup(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function exportRecords() {
    if (exportBusy || !progress) return;
    exportBusy = true;
    const now = Date.now();
    try {
      const file = new File([Records.exportText(progress, now)], Backup.fileName(now), { type: 'application/json' });
      const outcome = await Backup.handoff(file, downloadBackup);
      if (outcome === 'cancelled') return;
      backupSettings.exported = now;
      Backup.save(backupSettings);
      updateBackupStatus();
      notify('バックアップを書き出しました。選んだ保存先を確認してください。');
    } catch {
      notify('バックアップを書き出せませんでした。');
    } finally {
      exportBusy = false;
    }
  }

  function previewImport(candidate, backedUpAt, local = false) {
    importCandidate = candidate;
    const summary = byId('import-summary');
    summary.replaceChildren();
    const count = data => Collection.ordinaryCount(data.collection, equipment);
    for (const [label, data] of [['現在', progress], [local ? '端末内の前回記録' : 'バックアップ', candidate]]) {
      addText(summary, 'p', `${label}　${data.xp} XP · 回答 ${data.answered}問 · 装備 ${count(data)} / ${equipment.ordinaryCount}`);
    }
    const date = backedUpAt || candidate.updatedAt;
    if (date) addText(summary, 'p', `取り込む記録の日時 ${timeFormat.format(date)}（日本時間）`);
    addText(summary, 'p', '現在の学習記録と作文の下書きを置き換えます。');
    const older = Boolean(date && date < progress.updatedAt || candidate.xp < progress.xp ||
      candidate.answered < progress.answered || count(candidate) < count(progress));
    setText('import-warning', older ? '現在より古い、または進捗の少ない記録です。' : '');
    byId('import-warning').hidden = !older;
    const dialog = byId('import-dialog');
    dialog.returnValue = 'cancel';
    dialog.showModal();
  }

  async function readImport(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    notify();
    try {
      if (file.size > Records.FILE_LIMIT) throw new Error('file too large');
      const candidate = Records.readBackup(await file.text(), ...saveIds);
      if (screen === 'records') previewImport(candidate.data, candidate.backedUpAt);
    } catch (error) {
      importCandidate = undefined;
      notify(error.code === 'backup-edition' ? '開発版などのバックアップは復元できません。正式版で保存したファイルを選んでください。' :
        '読み込めませんでした。正式版から保存した有効なJSONファイルを選んでください。');
    }
  }

  function applyImport() {
    const candidate = importCandidate;
    importCandidate = undefined;
    if (byId('import-dialog').returnValue !== 'replace' || !candidate) return;
    unlock(candidate, null);
    if (!Records.save(candidate, saveIds)) {
      if (!showSaveConflict()) notify('書き込みに失敗しました。現在の学習記録をそのまま使います。');
      return;
    }
    progress = candidate;
    if (backupSettings.changed <= backupSettings.exported) backupSettings.changed = Date.now();
    Backup.save(backupSettings);
    updateSound();
    renderRecords();
    notify('学習記録を読み込みました。');
  }

  async function resetProgress() {
    if (exportBusy || !await confirmAction(
      '最初からやり直す前に、現在の記録のバックアップをおすすめします。',
      { backup: true, accept: '次の確認へ' })) return;
    if (exportBusy || !await confirmAction(
      '正式版の学習記録、装備、実績、作文の下書き、模擬試験の結果を端末から削除します。本当に最初からやり直しますか？',
      { accept: '削除して最初から' })) return;
    const fresh = Records.reset();
    if (!fresh) {
      if (!showSaveConflict()) notify('初期化できませんでした。現在の学習記録をそのまま使います。');
      return;
    }
    progress = fresh;
    backupSettings = Backup.defaults();
    Backup.save(backupSettings);
    updateSound();
    renderHome();
    show('home');
    notify('正式版の学習記録を初期化しました。');
  }

  async function loadContent() {
    try {
      const entries = await Promise.all([
        ...Object.entries(modes).map(([mode, config]) => [mode, config.file]),
        ['writing', writingFile], ['equipment', './data/equipment.json'], ['final', './data/final-exam.json'], [1, './data/mock01.json'], [2, './data/mock02.json'], [3, './data/mock03.json'], [4, './data/mock04.json'], [5, './data/mock05.json'],
      ].map(async ([mode, file]) => {
        const response = await fetch(file);
        if (!response.ok) throw new Error('教材を取得できませんでした。');
        return [mode, await response.json()];
      }));
      for (const [mode, items] of entries) {
        if (mode === 'equipment') {
          equipment = items;
        } else if (mode === 'final') {
          finalData = Exam.validateFinal(items);
        } else if (typeof mode === 'number') {
          mockData.set(mode, Exam.validateForm(items, 'mock' + String(mode).padStart(2, '0')));
        } else if (mode === 'writing') {
          writingItems = Game.validateWriting(items);
        } else if (mode === 'reading') {
          passages = Game.validateReading(items);
          banks.reading = passages.flatMap(passage =>
            passage.questions.map(question => ({ ...question, mode, passage })));
        } else {
          banks[mode] = Game.validateQuestions(items, mode).map(question => ({ ...question, mode }));
        }
      }
      const questionIds = Object.values(banks).flatMap(items => items.map(item => item.id));
      const dedicatedIds = [finalData, ...mockData.values()].flatMap(form =>
        [...Object.values(form).flat(), ...form.reading.flatMap(passage => passage.questions)].map(item => item.id));
      const allIds = [...questionIds, ...passages.map(item => item.id), ...writingItems.map(item => item.id), ...dedicatedIds];
      if (new Set(allIds).size !== allIds.length || allIds.some(id => !/^[a-z0-9-]{1,64}$/.test(id))) {
        throw new Error('教材IDにエラーがあります。');
      }
      validIds = new Set(questionIds);
      writingIds = new Set(writingItems.map(item => item.id));
      catalog = {
        questions: new Map(Object.values(banks).flat().map(item => [item.id, item])),
        passages: new Map(passages.map(item => [item.id, item])),
        writing: new Map(writingItems.map(item => [item.id, item])),
      };
      saveIds = [validIds, writingIds, new Set(catalog.passages.keys())];
      const saved = Records.load(...saveIds);
      progress = saved.data;
      if (!backupSettings.changed && (progress.answered || progress.updatedAt || Object.keys(progress.drafts).length)) {
        backupSettings.changed = progress.updatedAt || Date.now();
        Backup.save(backupSettings);
      }
      if (unlock(progress, null).length && !saved.issue) saveProgress();
      if (saved.issue === 'recoverable') notify('現在の保存を読み込めなかったため、端末内の前回の記録を開きました。セーブデータ管理から復元できます。');
      if (saved.issue === 'invalid') notify('保存済みの記録を読み込めなかったため、新しい記録で開始します。');
      if (saved.issue === 'unavailable') notify('端末の保存領域にアクセスできません。学習記録はJSONで保存できます。');
      setText('home-status', '目安は1日30分。好きなペースで進めよう。');
      for (const id of [...gameButtons.map(([id]) => id), 'quest-open', 'sound', 'review-open', 'records-open', 'collection-open', 'achievements-open', 'exam-open']) byId(id).disabled = false;
      updateSound();
      renderHome();
      setText('title-status', '冒険の準備ができました。');
      byId('game-start').disabled = false;
    } catch {
      setText('title-status', '教材を読み込めませんでした。通信を確認して開き直してください。');
      setText('home-status', '教材を読み込めませんでした。');
      notify('通信を確認してページを開き直してください。');
      byId('home-status').dataset.error = 'true';
    }
  }

  function unlock(data, date) {
    const added = Collection.unlocks(equipment.items, Collection.metrics(data, catalog), data.collection.earned);
    for (const item of added) {
      data.collection.earned[item.achievementId] = date ??
        (item.id === equipment.finalId ? data.collection.final.date : null);
      if (date) data.newEquipment.push(item.achievementId);
    }
    return added;
  }

  function stopRewardSound() {
    for (const oscillator of rewardOscillators) {
      try { oscillator.stop(); oscillator.disconnect(); } catch { /* Already finished. */ }
    }
    rewardOscillators.clear();
  }

  function rewardSound(rare) {
    if (!progress.audio || audioBackground || document.hidden || !AudioGuide.idle()) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      audioContext ||= new Context();
      audioContext.resume().catch(() => {});
      (rare ? [392, 523, 659, 784, 1047] : [523, 659, 784]).forEach((hz, index) => {
        const start = audioContext.currentTime + index * 0.075;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.value = hz;
        gain.gain.setValueAtTime(0.045, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
        oscillator.connect(gain).connect(audioContext.destination);
        rewardOscillators.add(oscillator);
        oscillator.onended = () => { rewardOscillators.delete(oscillator); gain.disconnect(); };
        oscillator.start(start);
        oscillator.stop(start + 0.13);
      });
    } catch { /* Audio is optional. */ }
  }

  function saveLearning() {
    const added = unlock(progress, Collection.today());
    const saved = saveProgress();
    if (!saved || !added.length) return;
    const dialog = byId('reward-dialog');
    const list = byId('reward-list');
    const alreadyOpen = dialog.open;
    if (!alreadyOpen) list.replaceChildren();
    const seen = new Set([...list.querySelectorAll('[data-item-id]')].map(entry => entry.dataset.itemId));
    for (const item of added) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const entry = addText(list, 'li', '', { className: 'reward-item' });
      entry.dataset.itemId = item.id;
      entry.dataset.rarity = item.rarity;
      equipmentSprite(entry, item, true);
      const description = addText(entry, 'div', '');
      addText(description, 'strong', item.name);
      addText(description, 'p', equipment.rarities[item.rarity], { className: 'rarity' });
      addText(description, 'p', `実績解除 · ${item.achievement}`);
    }
    if (!progress.collection.final && Collection.ordinaryCount(progress.collection, equipment) === equipment.ordinaryCount &&
        added.some(item => item.id !== equipment.finalId) && !list.querySelector('.trial-reveal')) {
      addText(list, 'li', '装備100種達成。隠し試練が出現しました！', { className: 'trial-reveal' });
    }
    const entries = [...list.querySelectorAll('[data-item-id]')];
    const highest = Object.keys(equipment.rarities).reverse().find(rarity => entries.some(entry => entry.dataset.rarity === rarity));
    dialog.dataset.rarity = highest;
    setText('reward-title', entries.length + '個の装備を獲得！');
    setText('reward-close', entries.length > 1 ? 'すべて閉じる（' + entries.length + '個）' : '閉じる');
    if (!alreadyOpen) {
      dialog.showModal();
      syncMusic();
      list.scrollTop = 0;
      rewardSound(['legendary', 'mythic', 'ultimate'].includes(highest));
    }
  }

  function collectionRows() {
    const values = Collection.metrics(progress, catalog);
    return equipment.items.map(item => ({
      item, value: values[item.condition.metric], earned: Object.hasOwn(progress.collection.earned, item.achievementId),
    }));
  }

  function byNear(a, b) {
    return Number(a.earned) - Number(b.earned) ||
      b.value / b.item.condition.target - a.value / a.item.condition.target || a.item.number - b.item.number;
  }

  function prepareFilters() {
    const options = (id, rows) => {
      const select = byId(id);
      select.replaceChildren(new Option('すべて', ''), ...rows.map(([key, label]) => new Option(label, key)));
    };
    const revealed = Collection.ordinaryCount(progress.collection, equipment) === equipment.ordinaryCount;
    const series = equipment.groups.map(group => [group.series, group.series]);
    const final = equipment.items.find(item => item.id === equipment.finalId);
    if (revealed) series.push([final.series, final.series]);
    options('collection-series', series);
    options('collection-rarity', Object.entries(equipment.rarities).filter(([key]) => revealed || key !== final.rarity));
  }

  function showCollection(achievements = false) {
    achievementView = achievements;
    catalogNew = new Set(achievements ? [] : progress.newEquipment);
    byId('collection-new-sort').hidden = achievements;
    byId('collection').dataset.view = achievements ? 'achievements' : 'catalog';
    prepareFilters();
    byId('collection-order').value = achievements ? 'near' : catalogNew.size ? 'new' : 'number';
    for (const id of ['collection-series', 'collection-rarity', 'collection-state']) byId(id).value = '';
    setText('collection-title', achievements ? '実績一覧' : '装備図鑑');
    insertIcon(byId('collection-title'), achievements ? 'trophy' : 'book');
    renderCollection();
    show('collection');
    if (catalogNew.size) {
      // Keep badges for this visit; acknowledge only after rendering the catalog.
      const next = { ...progress, newEquipment: [] };
      if (Records.save(next, saveIds)) progress.newEquipment = [];
      else if (!showSaveConflict()) notify('新着装備の確認状態を保存できませんでした。');
    }
  }

  function renderCollection() {
    const state = progress.collection;
    const ordinary = Collection.ordinaryCount(state, equipment);
    const revealed = ordinary === equipment.ordinaryCount;
    setText('collection-count', `${achievementView ? '実績' : '装備'} ${ordinary} / ${equipment.ordinaryCount}${revealed ? `　隠し装備 ${state.final ? 1 : 0} / 1` : ''}`);
    const newNotice = byId('collection-new-notice');
    newNotice.hidden = achievementView || !catalogNew.size;
    setText('collection-new-notice', `NEW ✦ 新しく獲得した装備 ${catalogNew.size}個`);
    const proof = byId('collection-proof');
    proof.hidden = !state.final;
    proof.textContent = state.final
      ? `GAME COMPLETE · 完全攻略証明　${state.final.date}　読解 ${state.final.reading}/30・聴解 ${state.final.listening}/30（EIKEN QUEST アプリ内の達成証）` : '';
    const list = byId('collection-list');
    list.replaceChildren();
    const filter = id => byId(id).value;
    const rows = collectionRows().filter(({ item, earned }) =>
      (revealed || item.id !== equipment.finalId) &&
      (!filter('collection-series') || item.series === filter('collection-series')) &&
      (!filter('collection-rarity') || item.rarity === filter('collection-rarity')) &&
      (!filter('collection-state') || earned === (filter('collection-state') === 'earned')));
    if (filter('collection-order') === 'near') rows.sort(byNear);
    if (!achievementView && filter('collection-order') === 'new') rows.sort((a,b) =>
      Number(catalogNew.has(b.item.achievementId)) - Number(catalogNew.has(a.item.achievementId)) || a.item.number - b.item.number);
    if (!rows.length) addText(list, 'p', '条件に合う装備はありません。');
    for (const row of rows) {
      const { item, earned } = row;
      const card = addText(list, 'article', '', { className: 'equipment-card' });
      card.dataset.rarity = item.rarity;
      card.dataset.status = earned ? 'earned' : 'locked';
      card.dataset.itemId = item.id;
      if (!achievementView && earned && catalogNew.has(item.achievementId)) {
        card.dataset.new = 'true';
        addText(card, 'span', 'NEW ✦', { className: 'new-equipment-badge' });
      }
      const trigger = makeButton('', () => inspectEquipment(row));
      trigger.className = 'equipment-trigger';
      equipmentSprite(trigger, item, earned);
      const body = addText(trigger, 'span', '', { className: 'item-label' });
      addText(body, 'small', `No.${String(item.number).padStart(3, '0')}`);
      addText(body, 'strong', achievementView ? item.achievement : item.name);
      addText(body, 'span', equipment.rarities[item.rarity], { className: 'rarity' });
      card.append(trigger);
      if (achievementView && earned) clearStamp(card);
      const condition = addText(card, 'div', '', { className: 'condition' });
      addText(condition, 'p', item.condition.description);
      equipmentProgress(condition, row);
      if (achievementView && !earned) condition.append(makeButton('対応する学習へ', () => followAchievement(item)));
    }
  }

  function positionSprite(sprite, item) {
    sprite.style.backgroundPosition = `${100 * item.sprite.col / (equipment.spriteSheet.columns - 1)}% ${100 * item.sprite.row / (equipment.spriteSheet.rows - 1)}%`;
  }

  function equipmentSprite(container, item, earned) {
    const frame = addText(container, 'span', '', { className: `sprite-frame${earned ? ' earned' : ''}` });
    frame.setAttribute('aria-hidden', 'true');
    positionSprite(addText(frame, 'span', '', { className: `equipment-sprite${earned ? '' : ' locked'}` }), item);
  }

  function clearStamp(container) {
    const line = addText(container, 'div', '', { className: 'clear-stamp-line' });
    const stamp = addText(line, 'span', 'クリア', { className: 'clear-stamp' });
    stamp.setAttribute('aria-hidden', 'true');
  }

  function equipmentProgress(container, { item, value, earned }) {
    const target = item.condition.target;
    const label = achievementView ? (earned ? '解除済み' : '未解除') : (earned ? '獲得済み' : '未獲得');
    addText(container, 'p', earned ? `${label} · ${value} / ${target}` : `${label} · ${value} / ${target} · 残り ${Math.max(0, target - value)}`, { className: 'equipment-status' });
    const meter = document.createElement('progress');
    meter.max = target;
    meter.value = Math.min(value, target);
    meter.setAttribute('aria-label', item.condition.description);
    container.append(meter);
  }

  function inspectEquipment(row) {
    const { item, earned } = row;
    const dialog = byId('equipment-dialog');
    const detail = byId('equipment-detail');
    detail.replaceChildren();
    dialog.dataset.rarity = item.rarity;
    dialog.dataset.status = earned ? 'earned' : 'locked';
    dialog.dataset.view = achievementView ? 'achievements' : 'catalog';
    equipmentSprite(detail, item, earned);
    const heading = addText(detail, 'h2', item.name);
    heading.id = 'equipment-detail-title';
    addText(detail, 'p', `${equipment.rarities[item.rarity]} / ${equipment.rarityNames?.[item.rarity] || equipment.rarities[item.rarity]}`, { className: 'rarity' });
    addText(detail, 'p', `No.${String(item.number).padStart(3, '0')} · ${item.series} · ${item.achievement}`);
    if (achievementView && earned) clearStamp(detail);
    addText(detail, 'p', item.condition.description);
    equipmentProgress(detail, row);
    if (earned) addText(detail, 'p', progress.collection.earned[item.achievementId] || '旧記録から引き継ぎ（日付なし）');
    else detail.append(makeButton('対応する学習へ', () => { dialog.close(); followAchievement(item); }));
    dialog.showModal();
  }

  function followAchievement(item) {
    if (item.id === equipment.finalId) openExam(true);
    else goToAchievement(item);
  }

  function goToAchievement(item) {
    const { metric } = item.condition;
    const order = metric.startsWith('spaced') ? 'mastery' : 'new';
    if (/Practice|practiceExam/.test(metric)) { show('exam-entry'); return; }
    if (item.category === 'writing') {
      const type = metric.includes('Email') ? 'email' : 'opinion';
      const choices = writingItems.filter(q => q.type === type);
      showWriting(choices.find(q => !progress.collection.writing[q.id]) || choices[0]);
      return;
    }
    if (item.category === 'reading') {
      const type = { perfectNoticePassages: 'notice', perfectEmailPassages: 'email', perfectStoryPassages: 'story' }[metric];
      const choices = passages.filter(p => !type || p.type === type);
      const s = progress.collection;
      const chosen = choices.find(p => type ? !s.passages[p.id] :
        metric === 'distinctCompletedPassages' ? !Object.hasOwn(s.passages, p.id) :
          p.questions.some(q => !s.questions[q.id]?.c));
      startStage('reading', chosen || choices[0], order);
      return;
    }
    const mode = /Contextual/.test(metric) ? 'contextual' : /Conversation/.test(metric) ? 'conversation' :
      /Grammar/.test(metric) || item.category === 'grammar' ? 'grammar' :
      /Listening/.test(metric) || item.category === 'listening' ? 'listening' :
      item.category === 'mixed' ? 'boss' : 'vocabulary';
    byId('study-order').value = order;
    const part = /Part([123])/.exec(metric)?.[1];
    const focus = /Idioms/.test(metric) ? q => q.category === '熟語' : part ? q => q.part === Number(part) : undefined;
    startStage(mode, undefined, order, focus);
  }

  async function openExam(final, mock = 0) {
    if (!progress || (final && Collection.ordinaryCount(progress.collection, equipment) < equipment.ordinaryCount)) return;
    if (!progress.audio) { notify('試験を始める前に音声をONにしてください。'); return; }
    if (final && !await confirmAction(progress.checkpoint ?
      '隠し試練を再開しますか？ 試験時間は中断中も進みます。' :
      '隠し試練を始めますか？ 筆記65分、リスニング約25分です。')) return;
    notify();
    lastExamFinal = final;
    lastExamMock = mock;
    byId('exam').dataset.final = String(final);
    show('exam');
    exam.start(final ? finalData : mock ? mockData.get(mock) : { ...banks, reading: passages, writing: writingItems }, final, final ? progress.checkpoint : null, mock);
  }

  function examDone(result, final, mock) {
    if (final) progress.checkpoint = null;
    Records.recordExam(progress, result, final ? 'final' : mock ? 'mock' : 'practice', Date.now(), mock);
    Collection.completeExam(progress.collection, equipment, result, final, Collection.today());
    const report = byId('exam-report');
    report.replaceChildren();
    const s = progress.collection;
    byId('exam-results').dataset.final = String(final);
    if (final && s.final) addText(report, 'p', '神剣エターナルを手にした冒険者が帰還した。月夜の城に祝福の鐘が鳴り響く。', { className: 'ending-story' });
    setText('exam-results-title', final ? s.final ? 'GAME COMPLETE' : '最終試練の結果' : mock ? Exam.mockTitle(mock) + 'の結果' : '本番形式練習テストの結果');
    insertIcon(byId('exam-results-title'), 'trophy');
    addText(report, 'p', `読解 ${result.reading} / 30　聴解 ${result.listening} / 30`);
    if (final) {
      addText(report, 'p', Collection.qualifies(result) ? `完全攻略証明 · ${s.final.date}` :
        '今回の合格条件は、時間内の提出、読解・聴解それぞれ27問、作文2題の目安語数と自己チェックです。');
      if (s.final && !Collection.qualifies(result)) addText(report, 'p', `完全攻略証明 · ${s.final.date}`);
    }
    addText(report, 'p', 'アプリ内の結果です。英検公式の合否・CSEスコアは算出しません。');
    for (const essay of result.essays) {
      addText(report, 'h2', essay.item.type === 'email' ? 'Eメール返信' : '意見英作文');
      addText(report, 'p', essay.text || '未解答', { className: 'passage-text', lang: 'en' });
      addText(report, 'p', `${essay.words}語 ／ 目安 ${essay.item.minWords}〜${essay.item.maxWords}語`);
      const list = addText(report, 'ul', '');
      essay.item.checkpoints.forEach((check, i) => addText(list, 'li', `${essay.checks[i] ? '確認済み' : '未確認'} · ${check}`));
    }
    show('exam-results');
    saveLearning();
  }

  const exam = Exam.mount({
    button: makeButton, confirmAction, onDone: examDone, onLeave: () => goHomeFromExam(), sound: () => progress?.audio,
    onCheckpoint(checkpoint) { progress.checkpoint = checkpoint; saveProgress(); },
  });
  function goHomeFromExam() { renderHome(); show('home'); }
  byId('exam-open').onclick = () => show('exam-entry');
  byId('exam-start').onclick = () => openExam(false);
  byId('mock-start').onclick = () => openExam(false, 1);
  for (const number of [2, 3, 4, 5]) byId(`mock0${number}-start`).onclick = () => openExam(false, number);
  byId('exam-retry').onclick = () => openExam(lastExamFinal, lastExamMock);
  byId('collection-open').onclick = () => showCollection(false);
  byId('achievements-open').onclick = () => showCollection(true);
  for (const id of ['collection-series', 'collection-rarity', 'collection-state', 'collection-order']) {
    byId(id).onchange = renderCollection;
  }

  function setUpOffline() {
    const renderUpdate = state => {
      const messages = {
        idle: 'オンラインで最新版を確認できます。',
        preparing: '新しいバージョンを準備しています。学習はそのまま続けられます。',
        ready: '新しいバージョンがあります！ アップデートできます。',
        retry: '更新を準備できませんでした。Wi-Fi接続後にアップデートを押してください。',
        reload: '新しいバージョンが適用されました。ゲームを開き直してください。',
      };
      setText('records-update-status', messages[state]);
      setText('home-update-status', messages[state]);
      byId('update-reminder').hidden = state === 'idle';
      setText('home-update', state === 'reload' ? 'ゲームを開き直す' : 'アップデート');
      if (navigator.serviceWorker?.controller) setText('offline-status', 'オフラインで学習できます');
    };
    for (const id of ['home-update', 'records-update']) byId(id).onclick = () => {
      if (!progress || !['home', 'records'].includes(screen)) return;
      location.assign('./update.html');
    };
    if (!('serviceWorker' in navigator)) {
      setText('records-update-status', 'このブラウザは自動更新確認に対応していません。');
      return;
    }
    const update = AppUpdate.watch(navigator.serviceWorker, renderUpdate);
    update.ready.catch(() => setText('offline-status', 'オフラインの準備ができませんでした'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) update.check(); });
    window.addEventListener('online', () => update.check());
  }

  for (const id of ['sound', 'review-open', 'records-open']) byId(id).disabled = true;
  for (const [id, mode] of [
    ...gameButtons, ['review-start', 'vocabulary'], ['review-grammar-start', 'grammar'],
    ['review-listening-start', 'listening'], ['review-contextual-start', 'contextual'], ['review-conversation-start', 'conversation'],
    ['contextual-start', 'contextual'], ['conversation-start', 'conversation'],
  ]) byId(id).addEventListener('click', () => startStage(mode, undefined, id.startsWith('review-') ? 'review' : undefined));
  byId('restart').addEventListener('click', () => startStage(activeMode, activePassage, activeOrder, activeFocus));
  byId('quest-begin').addEventListener('click', () => {
    if (screen !== 'quest-entry' || !pendingQuest) return;
    const { mode, passage, order, focus, item } = pendingQuest;
    pendingQuest = undefined;
    // Start audio synchronously within the trusted start-button gesture.
    if (mode === 'writing') beginWriting(item);
    else beginStage(mode, passage, order, focus);
  });
  byId('quest-entry-toggle').addEventListener('click', () => byId('sound').click());
  byId('quest-cancel').addEventListener('click', () => {
    if (screen !== 'quest-entry' || !pendingQuest) return;
    const { from } = pendingQuest;
    pendingQuest = undefined;
    show(from);
  });
  for (const element of document.querySelectorAll('[data-home], #brand, #leave')) {
    element.addEventListener('click', goHome);
  }
  byId('reward-close').addEventListener('click', () => {
    const dialog = byId('reward-dialog');
    stopRewardSound();
    if (dialog.open) dialog.close();
  });
  byId('reward-dialog').addEventListener('close', () => { stopRewardSound(); syncMusic(); });
  byId('music-toggle').addEventListener('click', () => {
    music.setEnabled(!music.enabled());
    renderMusicSetting();
    syncMusic(true);
  });
  // iOS's trusted touchend/pointerup/click can unlock the context even when the
  // first interaction enters a silent study screen. Never start music there.
  const unlockMusic = event => {
    if (audioBackground || document.hidden || !event.isTrusted || !progress?.audio || !music.enabled()) return;
    music.unlock();
  };
  for (const event of ['touchend', 'pointerup', 'keydown']) {
    document.addEventListener(event, unlockMusic, { capture: true, passive: true });
  }
  document.addEventListener('click', event => {
    if (!audioBackground && !document.hidden && event.isTrusted && progress?.audio && music.enabled()) music.unlock();
    syncMusic(event.isTrusted);
  });
  byId('game-start').addEventListener('click', event => {
    if (screen !== 'title' || !progress || byId('game-start').disabled) return;
    // Start is a trusted gesture, not a navigation or reload.
    renderHome();
    show('home');
    syncMusic(event.isTrusted);
  });
  byId('music-start').addEventListener('click', event => syncMusic(event.isTrusted));
  function suspendAudio() {
    audioBackground = true;
    pauseQuestionTimer();
    if (screen === 'exam') exam.setBackground(true);
    AudioGuide.silence();
    stopRewardSound();
    if (audioContext) {
      const context = audioContext;
      audioContext = undefined;
      try { context.close()?.catch(() => {}); } catch { /* Optional audio. */ }
    }
    music.silence();
  }
  function foregroundAudio() {
    if (document.hidden) return;
    audioBackground = false;
    resumeQuestionTimer();
    if (screen === 'exam') exam.setBackground(false);
    syncMusic();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? suspendAudio() : foregroundAudio());
  document.addEventListener('freeze', suspendAudio);
  window.addEventListener('pagehide', suspendAudio);
  window.addEventListener('pageshow', foregroundAudio);
  byId('next').addEventListener('click', nextQuestion);
  byId('review-open').addEventListener('click', showReview);
  function showRecords() {
    if (!progress) return;
    renderRecords();
    show('records');
  }
  byId('records-open').addEventListener('click', showRecords);
  byId('reminder-backup').addEventListener('click', showRecords);
  byId('reminder-snooze').addEventListener('click', () => {
    backupSettings.snooze = Date.now() + Backup.DAY;
    Backup.save(backupSettings);
    updateBackupStatus();
  });
  byId('backup-enabled').addEventListener('change', event => {
    backupSettings.disabled = !event.target.checked;
    Backup.save(backupSettings);
  });
  byId('restore-previous').addEventListener('click', () => {
    const previous = Records.previous(...saveIds);
    if (previous) previewImport(previous, undefined, true);
  });
  byId('export-before-import').addEventListener('click', exportRecords);
  byId('sound').addEventListener('click', () => {
    if (!progress) return;
    AudioGuide.stop();
    progress.audio = !progress.audio;
    if (!progress.audio) stopRewardSound();
    updateSound();
    if (screen === 'exam') exam.soundChanged();
    saveProgress();
  });
  byId('audio-word').addEventListener('click', () => {
    if (screen !== 'battle') return;
    const question = stage.questions[stage.index];
    if (question.mode === 'vocabulary') play(question.audioText);
    if (question.mode === 'listening') listen(question);
  });
  byId('audio-example').addEventListener('click', () => {
    if (screen !== 'battle' || !stage.answered) return;
    const { mode } = stage.questions[stage.index];
    if (mode === 'grammar' || mode === 'vocabulary') play(byId('example').textContent);
  });
  byId('quest-open').addEventListener('click', showQuest);
  byId('results-quest').addEventListener('click', showQuest);
  byId('writing-back').addEventListener('click', showQuest);
  byId('writing-answer').addEventListener('input', () => updateWriting(false));
  byId('writing-done').addEventListener('click', () => updateWriting(true));
  byId('writing-copy').addEventListener('click', copyWriting);
  byId('export').addEventListener('click', exportRecords);
  byId('export-before-reset').addEventListener('click', exportRecords);
  byId('reset-progress').addEventListener('click', resetProgress);
  // No forced reload: the learner can export unsaved work before reopening.
  window.addEventListener('storage', event => {
    if (event.key === 'eiken-quest:release:progress' || event.key === null) showSaveConflict();
  });
  window.addEventListener('pageshow', showSaveConflict);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) showSaveConflict(); });
  byId('save-conflict-export').addEventListener('click', exportRecords);
  byId('save-conflict-reload').addEventListener('click', () => {
    if (window.confirm('保存できていない学習は失われます。必要なら先にこの画面のJSONを保存してください。最新の端末内記録を開き直しますか？')) location.reload();
  });
  byId('import').addEventListener('click', () => byId('import-file').click());
  byId('import-file').addEventListener('change', readImport);
  byId('import-dialog').addEventListener('close', applyImport);
  function fitVisualViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const input = document.activeElement;
    const editing = input?.matches('textarea, input[type="text"]');
    const inset = editing && viewport.scale === 1
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    root.style.setProperty('--visible-height', `${viewport.height}px`);
    root.style.setProperty('--keyboard-inset', `${inset}px`);
    if (inset > 0) {
      const bounds = input.getBoundingClientRect();
      if (bounds.top < viewport.offsetTop || bounds.bottom > viewport.offsetTop + viewport.height) {
        input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitVisualViewport);
    document.addEventListener('focusin', fitVisualViewport);
    document.addEventListener('focusout', () => requestAnimationFrame(fitVisualViewport));
    fitVisualViewport();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderHome(); });
  show('title');
  renderHome();
  loadContent();
  setUpOffline();
})();
