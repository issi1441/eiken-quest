'use strict';

const AudioGuide = (() => {
  function stop() {
    window.speechSynthesis?.cancel();
  }

  function englishVoice() {
    return window.speechSynthesis?.getVoices()
      .filter(voice => voice.localService && /^en(-|_|$)/i.test(voice.lang))
      .sort((first, second) => Number(second.lang === 'en-US') - Number(first.lang === 'en-US'))[0];
  }

  function speak(text, onError) {
    const voice = englishVoice();
    if (!voice || typeof SpeechSynthesisUtterance !== 'function') return false;
    stop();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.88;
    utterance.onerror = event => {
      if (!['canceled', 'interrupted'].includes(event.error)) onError();
    };
    window.speechSynthesis.speak(utterance);
    return true;
  }

  return Object.freeze({ speak, stop });
})();
