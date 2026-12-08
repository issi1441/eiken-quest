'use strict';

const Exam = (() => {
  const WRITTEN_MS = 65 * 60_000;
  const SLOT_MS = 50_000;

  function selectPassages(bank) {
    // 練習テストも案内文2問・Eメール3問・物語文5問を含む。
    // 通常教材の短い物語は本文を分割せず2題で5問にできる。
    const shuffled = Game.shuffle(bank, Math.random);
    const notice = shuffled.find(p => p.type === 'notice' && p.questions.length === 2);
    const email = shuffled.find(p => p.type === 'email' && p.questions.length === 3);
    const stories = shuffled.filter(p => p.type === 'story');
    const byCount = new Map([[0, []]]);
    for (const passage of stories) {
      for (const [count, chosen] of [...byCount.entries()]) {
        const total = count + passage.questions.length;
        if (total <= 5 && !byCount.has(total)) byCount.set(total, [...chosen, passage]);
      }
      if (byCount.has(5)) break;
    }
    if (notice && email && byCount.has(5)) return [notice, email, ...byCount.get(5)];
    throw new Error('読解10問を分野別・本文単位で構成できません。');
  }

  function validateForm(data, prefix) {
    Game.validateQuestions(data.contextual, 'contextual', 15);
    Game.validateQuestions(data.conversation, 'conversation', 5);
    Game.validateReading(data.reading);
    Game.validateWriting(data.writing);
    Game.validateQuestions(data.listening, 'listening', 30);
    const all = [...data.contextual, ...data.conversation, ...data.reading,
      ...data.reading.flatMap(passage => passage.questions), ...data.writing, ...data.listening];
    if (new Set(all.map(q => q.id)).size !== all.length || all.some(q => !q.id.startsWith(prefix + '-')) ||
      data.contextual.length !== 15 || data.conversation.length !== 5 || data.writing.length !== 2 ||
      data.reading.reduce((sum, p) => sum + p.questions.length, 0) !== 10 ||
      [1, 2, 3].some(part => data.listening.filter(q => q.part === part).length !== 10) ||
      ['email', 'opinion'].some(type => data.writing.filter(q => q.type === type).length !== 1)) {
      throw new Error('専用試験の教材構成に誤りがあります。');
    }
    return data;
  }

  const validateFinal = data => validateForm(data, 'final');

  const mockTitle = number => '模擬試験 第' + number + '回';

  function create(data, final = false, now = Date.now(), mock = 0) {
    const fixed = final || mock;
    const pick = (list, n) => fixed ? list.slice(0, n) : Game.shuffle(list, Math.random).slice(0, n);
    const reading = fixed ? data.reading : selectPassages(data.reading);
    const written = [
      ...pick(data.contextual, 15), ...pick(data.conversation, 5),
      ...reading.flatMap(p => p.questions.map(q => ({ ...q, passage: p }))),
      ...['email', 'opinion'].map(type => ({ ...pick(data.writing.filter(q => q.type === type), 1)[0], writing: true })),
    ];
    const listening = [1, 2, 3].flatMap(part => pick(data.listening.filter(q => q.part === part), 10));
    if (written.length !== 32 || listening.length !== 30) throw new Error('試験教材の件数に誤りがあります。');
    return { written, listening, final, mock, phase: 'written', index: 0, answers: {}, checks: {},
      deadline: now + WRITTEN_MS, inTime: true };
  }

  function grade(session) {
    const score = questions => questions.filter(q => session.answers[q.id] === q.correctAnswer).length;
    const essays = session.written.filter(q => q.writing).map(q => {
      const text = session.answers[q.id] || '';
      const words = Game.countWords(text);
      const checks = session.checks[q.id] || {};
      return { item: q, text, words, checks,
        valid: words >= q.minWords && words <= q.maxWords && q.checkpoints.every((_, i) => checks[i] === true) };
    });
    return { reading: score(session.written.filter(q => !q.writing)), listening: score(session.listening),
      writing: essays.every(e => e.valid), essays, inTime: session.inTime };
  }

  function mount({ button, confirmAction, onDone, onLeave, onCheckpoint, sound }) {
    const el = id => document.getElementById(id);
    let session;
    let ticker;
    let repeat;
    let heard = 0;
    let played = false;
    let background = false;

    function clearAudio() {
      clearTimeout(repeat);
      AudioGuide.stop();
    }

    function checkpoint() {
      if (!session.final || session.phase === 'finished') return;
      const { phase, index, answers, checks, deadline, inTime } = session;
      onCheckpoint({ phase, index, answers, checks, deadline, inTime, heard });
    }

    function start(data, final, previous, mock = 0) {
      background = false;
      session = create(data, final, Date.now(), mock);
      heard = 0;
      played = false;
      if (previous) {
        Object.assign(session, previous);
        heard = previous.heard;
      }
      el('exam-title').textContent = final ? '隠し試練' : mock ? mockTitle(mock) : '本番形式練習テスト';
      el('exam-title').focus();
      clearInterval(ticker);
      ticker = setInterval(tick, 250);
      skipExpiredListening();
      if (session.phase === 'listening') played = heard >= (session.listening[session.index].part === 1 ? 1 : 2);
      render();
      if (session.phase === 'listening') play();
      if (session.phase !== 'finished') checkpoint();
    }

    function skipExpiredListening() {
      if (session.phase !== 'listening') return;
      while (session.index < 29 && session.deadline <= Date.now()) {
        session.index++;
        session.deadline += SLOT_MS;
        heard = 0;
      }
    }

    function tick() {
      const seconds = Math.max(0, Math.ceil((session.deadline - Date.now()) / 1000));
      el('exam-clock').textContent = ['written', 'listening'].includes(session.phase)
        ? `残り ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
      if (seconds > 0) return;
      if (session.phase === 'written') {
        session.inTime = false;
        advanceToListening();
      } else if (session.phase === 'listening') {
        if (session.index === 29) {
          // Listening ends at its scheduled deadline; normal automatic
          // submission is not an overtime failure.
          finish();
        } else nextListening(session.deadline);
      }
    }

    function advanceToListening() {
      clearAudio();
      session.phase = 'ready';
      session.index = 0;
      render();
      checkpoint();
    }

    function nextListening(startTime) {
      clearAudio();
      if (session.phase === 'listening') session.index++;
      session.phase = 'listening';
      session.deadline = startTime + SLOT_MS;
      heard = 0;
      played = false;
      skipExpiredListening();
      render();
      if (session.phase === 'listening') { checkpoint(); play(); }
    }

    function play() {
      if (background || (typeof document !== 'undefined' && document.hidden) || session.phase !== 'listening' || played || !sound()) return;
      const q = session.listening[session.index];
      const current = session.index;
      played = true;
      el('exam-audio').disabled = true;
      const fail = () => {
        played = false;
        el('exam-audio').disabled = !sound();
        el('exam-note').textContent = '音声を開始できませんでした。再生ボタンを押してください。';
      };
      const ended = () => {
        heard++;
        checkpoint();
        if (heard < (q.part === 1 ? 1 : 2)) {
          repeat = setTimeout(() => {
            if (session.phase === 'listening' && session.index === current) {
              played = false;
              play();
            }
          }, 1700);
        }
      };
      if (!AudioGuide.playRecording(q, q.choices, fail, ended)) fail();
      else el('exam-note').textContent = '';
    }

    function canAnswer(phase, index) {
      if (session.phase !== phase || session.index !== index) return false;
      if (Date.now() >= session.deadline) { tick(); return false; }
      return true;
    }

    function render() {
      const { phase, index } = session;
      const written = phase === 'written';
      const listening = phase === 'listening';
      const ready = phase === 'ready';
      const q = written ? session.written[index] : listening ? session.listening[index] : null;
      el('exam-note').textContent = ready ? '各問50秒で自動進行します。第1部は1回、第2・3部は2回放送します。' : '';
      el('exam-prev').hidden = !written || index === 0;
      el('exam-next').hidden = !written || index === 31;
      el('exam-audio').hidden = !listening;
      el('exam-audio').disabled = background || played || !sound();
      el('exam-action').hidden = !(written || ready || (listening && index === 29));
      el('exam-action').textContent = written ? '筆記を提出' : ready ? 'リスニングを開始' : '試験を提出';
      el('exam-navigation').hidden = !written;
      el('exam-nav').replaceChildren();
      if (written) session.written.forEach((item, i) => {
        const link = button(`${i + 1}${session.answers[item.id]?.trim() ? ' ✓' : ''}`, () => move(i));
        link.setAttribute('aria-current', i === index ? 'step' : 'false');
        el('exam-nav').append(link);
      });
      const area = el('exam-question');
      area.replaceChildren();
      if (!q) return;
      const heading = document.createElement('h2');
      heading.tabIndex = -1;
      heading.textContent = written ? `筆記 ${index + 1} / 32` : `リスニング 第${q.part}部　${index + 1} / 30`;
      area.append(heading);
      if (q.passage) {
        const passage = document.createElement('p');
        passage.className = 'passage-text';
        passage.lang = 'en';
        passage.textContent = `${q.passage.title}\n\n${q.passage.passage}`;
        area.append(passage);
      }
      if (listening && q.scene) {
        const ns = 'http://www.w3.org/2000/svg';
        const picture = document.createElementNS(ns, 'svg');
        const frame = document.createElementNS(ns, 'use');
        picture.classList.add('exam-scene');
        picture.setAttribute('role', 'img');
        picture.setAttribute('aria-label', '会話の場面を示すイラスト');
        frame.setAttribute('href', `./icons/mock-scenes.svg#${q.scene}`);
        picture.append(frame);
        area.append(picture);
      }
      const prompt = document.createElement('p');
      prompt.className = 'passage-text';
      prompt.textContent = listening && q.part === 1 ? '音声を聞き、番号を選んでください。' : q.prompt || q.question;
      if (!(listening && q.part === 1)) prompt.lang = 'en';
      area.append(prompt);
      if (q.writing) {
        const text = document.createElement('textarea');
        // English practice: do not request spelling hints or automatic correction.
        for (const [name, value] of Object.entries({
          lang: 'en', inputmode: 'text', autocomplete: 'off', autocorrect: 'off',
          autocapitalize: 'none', spellcheck: 'false',
        })) text.setAttribute(name, value);
        text.maxLength = 3000;
        text.rows = 5;
        text.value = session.answers[q.id] || '';
        text.setAttribute('aria-label', '英作文の解答');
        area.append(text);
        const words = document.createElement('p');
        const countWords = () => { words.textContent = `${Game.countWords(text.value)}語 ／ 目安 ${q.minWords}〜${q.maxWords}語`; };
        countWords();
        text.addEventListener('input', () => {
          if (!canAnswer(phase, index)) return;
          session.answers[q.id] = text.value;
          el('exam-nav').children[index].textContent = `${index + 1}${text.value.trim() ? ' ✓' : ''}`;
          countWords();
          checkpoint();
        });
        area.append(words);
        q.checkpoints.forEach((description, i) => {
          const label = document.createElement('label');
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = Boolean(session.checks[q.id]?.[i]);
          box.addEventListener('change', () => { if (!canAnswer(phase, index)) return; (session.checks[q.id] ||= {})[i] = box.checked; checkpoint(); });
          label.className = 'exam-check';
          label.append(box, description);
          area.append(label);
        });
      } else {
        const choices = document.createElement('div');
        choices.className = 'choices';
        q.choices.forEach((choice, i) => {
          const hidden = listening && q.part === 1;
          const option = button(hidden ? `選択肢 ${i + 1}` : choice, () => {
            if (!canAnswer(phase, index)) return;
            session.answers[q.id] = choice;
            if (written) el('exam-nav').children[index].textContent = `${index + 1} ✓`;
            for (const node of choices.children) node.setAttribute('aria-pressed', node === option);
            checkpoint();
          }, hidden ? 'ja' : 'en');
          option.classList.add('choice');
          option.setAttribute('aria-pressed', session.answers[q.id] === choice);
          choices.append(option);
        });
        area.append(choices);
      }
      heading.focus();
      tick();
    }

    function move(index) {
      if (session.phase !== 'written' || !canAnswer('written', session.index)) return;
      session.index = index;
      render();
      checkpoint();
    }

    function finish() {
      if (session.phase !== 'listening') return;
      clearAudio();
      clearInterval(ticker);
      session.phase = 'finished';
      const result = grade(session);
      onDone(result, session.final, session.mock);
    }

    el('exam-prev').onclick = () => move(session.index - 1);
    el('exam-next').onclick = () => move(session.index + 1);
    el('exam-audio').onclick = play;
    el('exam-action').onclick = async () => {
      if (session.phase === 'written') {
        const submitted = await confirmAction('筆記を確定しますか？ 未解答は不正解扱いになり、筆記には戻れません。', { cancel: '筆記を続ける', accept: '筆記を確定する' });
        if (!submitted || session.phase !== 'written') return;
        if (Date.now() >= session.deadline) tick();
        else advanceToListening();
      } else if (session.phase === 'ready') nextListening(Date.now());
      else if (session.phase === 'listening' && session.index === 29 &&
        await confirmAction('試験を提出しますか？ 未解答は不正解扱いです。', { cancel: '提出しない', accept: '試験を提出する' })) {
        if (session.phase !== 'listening') return;
        if (Date.now() >= session.deadline) tick();
        else finish();
      }
    };
    el('exam-leave').onclick = async () => {
      if (!await confirmAction(session.final
        ? 'ホームに戻りますか？ 続きから再開できます。試験時間は中断中も進みます。'
        : '試験を中断しますか？ この回の解答は保存されません。',
        { cancel: '試験を続ける', accept: session.final ? 'ホームへ戻る' : '試験を中断する' }) || session.phase === 'finished') return;
      checkpoint();
      clearInterval(ticker);
      clearAudio();
      onLeave();
    };

    return { start, setBackground(value) {
      background = Boolean(value);
      if (background) {
        clearAudio();
        if (session?.phase === 'listening') {
          played = heard >= (session.listening[session.index].part === 1 ? 1 : 2);
          el('exam-audio').disabled = true;
        }
      } else if (session?.phase === 'listening') {
        el('exam-audio').disabled = played || !sound();
      }
    }, soundChanged() {
      if (!sound()) {
        clearAudio();
        if (session?.phase === 'listening') {
          played = heard >= (session.listening[session.index].part === 1 ? 1 : 2);
          el('exam-audio').disabled = true;
        }
      } else if (session?.phase === 'listening' && !played) el('exam-audio').disabled = false;
    } };
  }

  return Object.freeze({ create, grade, mount, validateFinal, validateForm, mockTitle });
})();
