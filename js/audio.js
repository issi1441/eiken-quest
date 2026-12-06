'use strict';

const AudioGuide = (() => {
  let activeUtterance;

  function stop() {
    if (!activeUtterance) return;
    activeUtterance = undefined;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 音声エンジンにアクセスできない場合もゲーム操作を続ける。
    }
  }

  function englishVoice() {
    return window.speechSynthesis?.getVoices()
      .filter(voice => voice.localService && /^en(-|_|$)/i.test(voice.lang))
      .sort((first, second) => Number(second.lang === 'en-US') - Number(first.lang === 'en-US'))[0];
  }

  function speak(text, onError) {
    stop();
    try {
      const voice = englishVoice();
      if (!voice || typeof SpeechSynthesisUtterance !== 'function') return false;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 0.88;
      utterance.onend = () => {
        if (activeUtterance === utterance) activeUtterance = undefined;
      };
      utterance.onerror = event => {
        if (activeUtterance !== utterance) return;
        activeUtterance = undefined;
        if (!['canceled', 'interrupted'].includes(event.error)) onError();
      };
      activeUtterance = utterance;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      activeUtterance = undefined;
      return false;
    }
  }

  return Object.freeze({ speak, stop });
})();
