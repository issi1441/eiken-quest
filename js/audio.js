'use strict';

const AudioGuide = (() => {
  let active;
  let player;
  let clipIndex = {};
  const packs = new Map();
  const recordingsFile = './data/listening-audio.json';

  async function loadRecordings() {
    await Promise.allSettled([
      (async () => {
        const response = await fetch(recordingsFile);
        if (response.ok) clipIndex = await response.json();
      })(),
      ...[1, 2, 3].map(async part => {
        const response = await fetch(`./audio/listening-${part}.mp3`);
        if (response.ok) packs.set(part, await response.arrayBuffer());
      }),
    ]);
  }

  function recordingParts(question, originalChoices) {
    const pack = packs.get(question.part);
    const offsets = clipIndex[question.id];
    if (!pack || !offsets) return null;
    const clip = (index, from = offsets) => {
      const start = from?.[index];
      const end = from?.[index + 1];
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || start >= end || end > pack.byteLength) throw new Error('Invalid clip');
      return new Uint8Array(pack, start, end - start);
    };
    const parts = [clip(0)];
    if (question.part === 1) {
      question.choices.forEach((choice, index) => {
        const slot = originalChoices.indexOf(choice);
        if (slot < 0) throw new Error('Unknown choice');
        parts.push(clip(index, clipIndex.numbers), clip(slot + 1));
      });
    }
    return parts;
  }

  function playRecording(question, originalChoices, onError) {
    try {
      const parts = recordingParts(question, originalChoices);
      if (!parts || typeof Audio !== 'function') return false;
      stop();
      player ||= new Audio();
      const url = URL.createObjectURL(new Blob(parts, { type: 'audio/mpeg' }));
      const playback = {
        stop() {
          player.onended = null;
          player.onerror = null;
          player.pause();
          player.removeAttribute('src');
          player.load();
          URL.revokeObjectURL(url);
        },
      };
      active = playback;
      player.onended = () => { if (active === playback) stop(); };
      const fail = () => {
        if (active !== playback) return;
        stop();
        onError();
      };
      player.onerror = fail;
      player.src = url;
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

  return Object.freeze({ loadRecordings, playRecording, speak, speakSequence, stop });
})();
