'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const setText = (id, text) => { byId(id).textContent = text; };
  const headings = {
    home: 'home-title', battle: 'question', results: 'results-title',
    review: 'review-title', records: 'records-title',
  };
  let questions = [];
  let questionById = new Map();
  let validIds = new Set();
  let progress;
  let stage;
  let screen = 'home';
  let importCandidate;

  function notify(message = '') {
    setText('notice', message);
    byId('notice').hidden = !message;
  }

  function saveProgress() {
    if (Records.save(progress)) return true;
    notify('端末に保存できませんでした。学習記録からJSONを保存できます。');
    return false;
  }

  function updateSound() {
    const enabled = progress?.audio ?? true;
    byId('sound').setAttribute('aria-pressed', String(enabled));
    setText('sound-label', enabled ? '音声 ON' : '音声 OFF');
    setText('sound-icon', enabled ? '♫' : '♪');
    byId('audio-word').disabled = !enabled;
    byId('audio-example').disabled = !enabled;
  }

  function play(text) {
    const message = '端末内の英語音声で読み上げできませんでした。英語音声の設定を確認してください。';
    if (progress.audio && !AudioGuide.speak(text, () => notify(message))) notify(message);
  }

  function show(target) {
    AudioGuide.stop();
    screen = target;
    for (const id of Object.keys(headings)) byId(id).hidden = id !== screen;
    byId(headings[screen]).focus();
  }

  function renderHome() {
    const days = Game.daysUntilExam();
    setText('countdown', days > 0 ? `あと ${days} 日` : days === 0 ? '試験当日' : '試験日を経過');
    if (!progress) return;
    setText('home-level', Game.level(progress.xp));
    setText('home-xp', `${progress.xp} XP`);
    setText('home-stages', progress.stages);
    setText('review-count', progress.review.length);
  }

  function goHome() {
    if (screen === 'battle' && !window.confirm('バトルを終了してホームへ戻りますか？ ここまでの回答は保存されます。')) {
      return;
    }
    stage = undefined;
    renderHome();
    show('home');
  }

  function renderBattleStats() {
    byId('hp').value = stage.hp;
    setText('hp-label', `${stage.hp} / ${Game.ENEMY_HP}`);
    setText('combo', stage.combo);
    setText('battle-level', Game.level(progress.xp));
    setText('stage-xp', stage.xp);
  }

  function renderQuestion() {
    const question = stage.questions[stage.index];
    setText('question-number', `第 ${stage.index + 1} / ${stage.questions.length} 問${progress.review.includes(question.id) ? ' · 復習' : ''}`);
    setText('question', question.question);
    byId('feedback').hidden = true;
    byId('choices').replaceChildren();
    question.choices.forEach(choice => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button choice';
      button.textContent = choice;
      button.addEventListener('click', () => grade(choice, question, button));
      byId('choices').append(button);
    });
    renderBattleStats();
    byId('question').focus();
  }

  function startStage() {
    if (!questions.length) return;
    notify();
    stage = Game.createStage(questions, progress.review);
    renderQuestion();
    show('battle');
  }

  function grade(choice, question, selectedButton) {
    if (screen !== 'battle' || stage.questions[stage.index] !== question) return;
    const result = Game.answer(stage, choice);
    if (!result) return;
    progress.answered++;
    progress.xp += result.earned;
    progress.bestCombo = Math.max(progress.bestCombo, stage.bestCombo);
    if (result.correct) {
      progress.correct++;
      progress.review = progress.review.filter(id => id !== result.id);
    } else if (!progress.review.includes(result.id)) {
      progress.review.push(result.id);
    }
    saveProgress();
    for (const button of byId('choices').children) {
      button.disabled = true;
      if (button.textContent === question.correctAnswer) button.classList.add('correct');
    }
    if (!result.correct) selectedButton.classList.add('incorrect');

    setText('feedback-title', result.correct
      ? `正解！ +${result.earned} XP${result.damage ? ` ／ ${result.damage} ダメージ` : ''}`
      : '不正解。復習リストに追加したよ。');
    setText('answer-label', `意味　${question.translation}`);
    setText('explanation', question.explanation);
    setText('example', question.example);
    setText('example-translation', question.exampleTranslation);
    setText('next', stage.index + 1 === stage.questions.length ? '結果を見る →' : '次の問題 →');
    byId('feedback').hidden = false;
    renderBattleStats();
    byId('feedback-title').focus();
  }

  function nextQuestion() {
    if (screen !== 'battle' || !Game.advance(stage)) return;
    AudioGuide.stop();
    if (!stage.finished) {
      renderQuestion();
      return;
    }
    progress.stages++;
    saveProgress();
    setText('result-summary', stage.hp === 0 ? 'モンスターを倒した！' : '10問のチャレンジ完了！');
    setText('result-score', `${stage.correct} / ${stage.questions.length}`);
    setText('result-xp', `+${stage.xp}`);
    setText('result-combo', stage.bestCombo);
    show('results');
  }

  function showReview() {
    if (!progress) return;
    const list = byId('review-list');
    list.replaceChildren();
    for (const id of progress.review) {
      const question = questionById.get(id);
      const item = document.createElement('li');
      const term = document.createElement('strong');
      term.lang = 'en';
      term.textContent = question.question;
      item.append(term, `　${question.translation}`);
      list.append(item);
    }
    byId('review-empty').hidden = list.children.length > 0;
    byId('review-start').hidden = list.children.length === 0;
    show('review');
  }

  function renderRecords() {
    setText('record-summary',
      `回答 ${progress.answered}問 ／ 正解 ${progress.correct}問 ／ 最大コンボ ${progress.bestCombo}`);
  }

  function exportRecords() {
    const blob = new Blob([Records.serialize(progress)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'eiken-quest-progress.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function readImport(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    notify();
    try {
      if (file.size > Records.FILE_LIMIT) throw new Error('file too large');
      importCandidate = Records.parse(await file.text(), validIds);
      if (screen !== 'records') {
        importCandidate = undefined;
        return;
      }
      setText('import-summary',
        `取り込む記録は ${importCandidate.xp} XP、回答 ${importCandidate.answered}問です。この端末の記録が置き換わります。`);
      const dialog = byId('import-dialog');
      dialog.returnValue = 'cancel';
      dialog.showModal();
    } catch {
      importCandidate = undefined;
      notify('読み込めませんでした。このアプリから保存した有効なJSONファイルを選んでください。');
    }
  }

  function applyImport() {
    const candidate = importCandidate;
    importCandidate = undefined;
    if (byId('import-dialog').returnValue !== 'replace' || !candidate) return;
    if (!Records.save(candidate)) {
      notify('書き込みに失敗しました。現在の学習記録をそのまま使います。');
      return;
    }
    progress = candidate;
    updateSound();
    renderRecords();
    notify('学習記録を読み込みました。');
  }

  async function loadContent() {
    try {
      const response = await fetch('./data/vocabulary.json');
      if (!response.ok) throw new Error('vocabulary unavailable');
      questions = Game.validateQuestions(await response.json());
      questionById = new Map(questions.map(question => [question.id, question]));
      validIds = new Set(questionById.keys());
      const saved = Records.load(validIds);
      progress = saved.data;
      if (saved.issue === 'invalid') notify('保存済みの記録を読み込めなかったため、新しい記録で開始します。');
      if (saved.issue === 'unavailable') notify('端末の保存領域にアクセスできません。学習記録はJSONで保存できます。');
      setText('home-status', '目安は1日30分。好きなペースで進めよう。');
      for (const id of ['start', 'sound', 'review-open', 'records-open']) byId(id).disabled = false;
      updateSound();
      renderHome();
    } catch {
      setText('home-status', '教材を読み込めませんでした。通信を確認してページを開き直してください。');
    }
  }

  function setUpOffline() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then(() => {
      if (navigator.serviceWorker.controller) {
        setText('offline-status', 'オフラインで学習できます');
      } else {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          setText('offline-status', 'オフラインで学習できます');
        }, { once: true });
      }
    }).catch(() => setText('offline-status', 'オフラインの準備ができませんでした'));
  }

  for (const id of ['sound', 'review-open', 'records-open']) byId(id).disabled = true;
  for (const id of ['start', 'restart', 'review-start']) byId(id).addEventListener('click', startStage);
  for (const element of document.querySelectorAll('[data-home], #brand, #leave')) {
    element.addEventListener('click', goHome);
  }
  byId('next').addEventListener('click', nextQuestion);
  byId('review-open').addEventListener('click', showReview);
  byId('records-open').addEventListener('click', () => {
    if (!progress) return;
    renderRecords();
    show('records');
  });
  byId('sound').addEventListener('click', () => {
    AudioGuide.stop();
    progress.audio = !progress.audio;
    updateSound();
    saveProgress();
  });
  byId('audio-word').addEventListener('click', () => play(stage.questions[stage.index].audioText));
  byId('audio-example').addEventListener('click', () => play(stage.questions[stage.index].example));
  byId('export').addEventListener('click', exportRecords);
  byId('import').addEventListener('click', () => byId('import-file').click());
  byId('import-file').addEventListener('change', readImport);
  byId('import-dialog').addEventListener('close', applyImport);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderHome(); });
  renderHome();
  loadContent();
  setUpOffline();
})();
