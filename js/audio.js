'use strict';

const AudioGuide = (() => {
  let active;

  function stop() {
    if (!active) return;
    active = undefined;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 音声エンジンにアクセスできない場合も学習を続ける。
    }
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

  return Object.freeze({ speak, speakSequence, stop });
})();
