'use strict';

const AudioGuide = (() => {
  let active;
  let player;
  function recordingSource(question, originalChoices) {
    if (/^(?:final|mock0[1-5])-l0(?:[012][0-9]|30)$/.test(question.id)) return `./audio/${question.id}.mp3?voice=male-piper-v2`;
    if (!/^(?:l[0-9]{3}|lx[123]-[0-9]{3})$/.test(question.id)) return null;
    if (question.part !== 1) return `./audio/${question.id}.mp3?voice=male-piper-v2`;
    const order = question.choices.map(choice => originalChoices.indexOf(choice));
    if (order.length !== 3 || order.includes(-1) || new Set(order).size !== 3) return null;
    return `./audio/${question.id}-${order.join('')}.mp3?voice=male-piper-v2`;
  }

  function playRecording(question, originalChoices, onError, onEnd = () => {}) {
    try {
      const source = recordingSource(question, originalChoices);
      if (!source || typeof Audio !== 'function') return false;
      stop();
      player ||= new Audio();
      const playback = {
        stop() {
          player.onended = null;
          player.onerror = null;
          player.pause();
          player.removeAttribute('src');
          player.load();
        },
      };
      active = playback;
      player.onended = () => {
        if (active !== playback) return;
        stop();
        onEnd();
      };
      const fail = () => {
        if (active !== playback) return;
        stop();
        onError();
      };
      player.onerror = fail;
      player.src = source;
      // iOSではタップの処理中に再生を開始する。
      player.play()?.catch(fail);
      return true;
    } catch {
      stop();
      return false;
    }
  }

  function stop() {
    if (!active) return;
    const playback = active;
    active = undefined;
    try {
      if (playback.stop) playback.stop();
      else window.speechSynthesis.cancel();
    } catch {
      // 音声エンジンにアクセスできない場合も学習を続ける。
    }
  }

  function silence() {
    stop();
    try { window.speechSynthesis?.cancel(); } catch { /* Optional speech. */ }
  }

  function englishVoices() {
    return window.speechSynthesis?.getVoices()
      .filter(voice => voice.localService && /^en(-|_|$)/i.test(voice.lang))
      .sort((first, second) => Number(second.lang === 'en-US') - Number(first.lang === 'en-US')) || [];
  }

  function speakSequence(lines, onError) {
    stop();
    try {
      const voices = englishVoices();
      if (!voices.length || !lines.length || typeof SpeechSynthesisUtterance !== 'function') return false;
      const speakers = [...new Set(lines.map(line => line.speaker))];
      const playback = { remaining: lines.length };
      active = playback;
      for (const line of lines) {
        if (active !== playback) break;
        const voice = voices[speakers.indexOf(line.speaker) % voices.length];
        const utterance = new SpeechSynthesisUtterance(line.text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = 0.88;
        utterance.onend = () => {
          if (active === playback && --playback.remaining === 0) active = undefined;
        };
        utterance.onerror = event => {
          if (active !== playback) return;
          stop();
          if (!['canceled', 'interrupted'].includes(event.error)) onError();
        };
        // 全ての行を同じタップ処理でキューへ入れる。
        window.speechSynthesis.speak(utterance);
      }
      return true;
    } catch {
      stop();
      return false;
    }
  }

  function speak(text, onError) {
    return speakSequence([{ text }], onError);
  }

  return Object.freeze({ idle: () => !active, playRecording, speak, speakSequence, stop, silence });
})();
