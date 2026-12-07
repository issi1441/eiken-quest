'use strict';

// Original 16-bit-style adventure theme, synthesized locally (no external music).
const GameMusic = (() => {
  const KEY = 'eiken-quest:music-enabled';
  const SCREENS = new Set(['home', 'collection', 'quest', 'records', 'results', 'exam-results']);
  const permitted = (screen, hidden, rewardOpen, audio, idle) =>
    SCREENS.has(screen) && !hidden && !rewardOpen && audio && idle;

  function makeLoop(context) {
    const rate = 22050, beat = 60 / 100, length = 16 * 4 * beat;
    const buffer = context.createBuffer(1, Math.round(rate * length), rate);
    const samples = buffer.getChannelData(0);
    // C major / A minor: 16 bars with a resolving melody and gentle arpeggios.
    const chords = [
      [48,52,55], [43,47,50], [45,48,52], [41,45,48],
      [48,52,55], [43,47,50], [41,45,48], [43,47,50],
      [45,48,52], [40,43,47], [41,45,48], [48,52,55],
      [50,53,57], [45,48,52], [43,47,50], [48,52,55],
    ];
    // [MIDI pitch, beats]; zero pitch represents a rest.
    const melody = [
      [[72,1],[76,1],[79,1.5],[76,.5]],
      [[74,1],[71,1],[74,1],[79,1]],
      [[81,1.5],[79,.5],[76,1],[72,1]],
      [[77,1],[76,1],[72,1.5],[0,.5]],
      [[72,.5],[74,.5],[76,1],[79,1],[84,1]],
      [[83,1],[79,1],[74,1],[71,1]],
      [[72,1],[77,1],[81,1],[79,1]],
      [[74,1.5],[76,.5],[74,1],[0,1]],
      [[76,1],[81,1],[84,1],[83,1]],
      [[79,1],[76,1],[71,1.5],[0,.5]],
      [[77,1],[81,1],[79,1],[76,1]],
      [[79,1.5],[76,.5],[72,1],[0,1]],
      [[74,.5],[76,.5],[77,1],[81,1],[77,1]],
      [[76,1],[72,1],[69,1],[72,1]],
      [[74,1],[79,1],[83,1],[74,1]],
      [[72,2],[76,1],[72,.5],[0,.5]],
    ];
    function note(pitch, at, duration, gain, voice) {
      if (!pitch) return;
      const hz = 440 * 2 ** ((pitch - 69) / 12);
      const start = Math.round(at * rate), n = Math.min(Math.round(duration * rate), samples.length - start);
      const step = 2 * Math.PI * hz / rate;
      const attack = Math.round(rate * .018), release = Math.round(rate * .055);
      for (let i = 0; i < n; i++) {
        const env = Math.min(1, i / attack, (n - 1 - i) / release);
        const phase = i * step;
        const wave = voice === 'bass' ? Math.sin(phase) + .12 * Math.sin(phase * 2)
          : voice === 'lead' ? Math.sin(phase) + .22 * Math.sin(phase * 3) + .07 * Math.sin(phase * 5)
          : Math.sin(phase) + .18 * Math.sin(phase * 2);
        samples[start + i] += gain * env * wave;
      }
    }
    chords.forEach((chord, bar) => {
      const t = bar * 4 * beat;
      note(chord[0] - 12, t, beat * 1.7, .12, 'bass');
      note(chord[2] - 12, t + 2 * beat, beat * 1.7, .10, 'bass');
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      order.forEach((index, i) => note(chord[index] + 12, t + i * beat / 2, beat * .42, .065, 'arp'));
      let elapsed = 0;
      for (const [pitch, duration] of melody[bar]) {
        note(pitch, t + elapsed * beat, duration * beat * .90, .19, 'lead');
        elapsed += duration;
      }
    });
    // Ensure a click-free seam for the repeating buffer.
    for (let i = 0; i < 128; i++) {
      samples[i] *= i / 128;
      samples[samples.length - 1 - i] *= i / 128;
    }
    return buffer;
  }

  function create(Context, storage, changed = () => {}) {
    let enabled = true, context, buffer, source, gain, wanted = false;
    let offset = 0, started = 0;
    try { enabled = storage?.getItem(KEY) !== 'false'; } catch { /* Optional preference. */ }
    function stop() {
      if (!source) return;
      offset = (offset + Math.max(0, context.currentTime - started)) % buffer.duration;
      try { gain.gain.value = 0; gain.disconnect(); } catch { /* Already disconnected. */ }
      try { source.stop(); source.disconnect(); } catch { /* Already stopped. */ }
      source = gain = undefined;
      changed();
    }
    function begin() {
      if (!wanted || source || context?.state !== 'running') return;
      try {
        buffer ||= makeLoop(context);
        source = context.createBufferSource();
        gain = context.createGain();
        gain.gain.value = .18;
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain).connect(context.destination);
        started = context.currentTime;
        source.start(0, offset);
        changed();
      } catch { stop(); }
    }
    function unlock() {
      if (!enabled || !Context) return;
      try {
        if (!context) {
          context = new Context();
          context.addEventListener?.('statechange', () => {
            if (context.state === 'running') begin();
            else stop();
            changed();
          });
        }
        if (context.state === 'running') begin();
        else {
          // Retry on every trusted gesture: Safari may leave earlier resume promises pending.
          Promise.resolve(context.resume()).then(() => { begin(); changed(); }).catch(() => changed());
        }
      } catch { /* Music is optional. */ }
    }
    function sync(allowed, gesture = false) {
      wanted = Boolean(enabled && allowed);
      if (!wanted) stop();
      if (gesture && wanted) unlock();
      else if (wanted && context?.state === 'running') begin();
      changed();
    }
    function silence() {
      sync(false);
      try { context?.suspend()?.catch(() => {}); } catch { /* Optional audio. */ }
    }
    return Object.freeze({
      silence,
      enabled: () => enabled,
      playing: () => Boolean(source && context?.state === 'running'),
      unlock,
      setEnabled(value) {
        enabled = Boolean(value);
        try { storage?.setItem(KEY, String(enabled)); } catch { /* Keep the session preference. */ }
        if (!enabled) sync(false);
      },
      sync,
    });
  }
  return Object.freeze({ create, permitted, makeLoop });
})();
