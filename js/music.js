'use strict';

// Original 16-bit-style adventure theme, synthesized locally (no external music).
const GameMusic = (() => {
  const KEY = 'eiken-quest:music-enabled';
  const SCREENS = new Set(['home', 'collection', 'quest', 'records', 'quest-entry', 'results', 'exam-results']);
  const themeFor = screen => screen === 'quest-entry' ? 'challenge' : screen === 'results' ? 'victory' : 'home';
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

  // Original companion pieces: energetic minor-key challenge and a brighter
  // victory loop. Keep the original home synthesis completely unchanged.
  function makeQuestLoop(context, theme) {
    const victory = theme === 'victory';
    const rate = 22050, beat = 60 / (victory ? 124 : 136);
    const chords = victory ? [
      [48,52,55], [55,59,62], [45,48,52], [53,57,60],
      [50,53,57], [55,59,62], [48,52,55], [55,59,62],
    ] : [
      [45,48,52], [45,48,52], [41,45,48], [43,47,50],
      [45,48,52], [48,52,55], [50,53,57], [40,44,47],
      [45,48,52], [53,57,60], [48,52,55], [43,47,50],
      [50,53,57], [41,45,48], [40,44,47], [40,44,47],
    ];
    const melody = victory ? [
      [72,76,79,84,79,76,79,81], [83,79,74,79,83,86,83,79],
      [81,84,88,84,81,76,79,81], [77,81,84,81,77,76,74,72],
      [74,77,81,84,81,77,74,77], [79,83,86,83,79,74,76,79],
      [84,79,76,72,76,79,84,86], [83,79,74,71,74,79,83,0],
    ] : [
      [69,69,72,76,74,72,71,72], [69,76,72,69,67,69,72,76],
      [77,76,72,69,72,74,76,72], [74,71,67,71,74,79,77,74],
      [76,72,69,72,76,81,79,76], [79,76,72,76,79,84,79,76],
      [77,74,69,74,77,81,77,74], [76,71,68,71,76,80,76,71],
      [81,76,72,76,81,84,81,79], [77,81,84,81,77,76,74,72],
      [76,79,84,79,76,72,76,79], [79,74,71,74,79,83,79,74],
      [81,77,74,77,81,84,81,77], [81,77,72,77,81,84,81,77],
      [80,76,71,76,80,83,80,76], [71,68,76,80,76,71,68,0],
    ];
    const buffer = context.createBuffer(1, Math.round(rate * chords.length * 4 * beat), rate);
    const samples = buffer.getChannelData(0);
    function note(pitch, at, duration, gain, voice) {
      if (!pitch) return;
      const hz = 440 * 2 ** ((pitch - 69) / 12);
      const start = Math.round(at * rate);
      const n = Math.min(Math.round(duration * rate), samples.length - start);
      const attack = Math.round(rate * .009), release = Math.round(rate * .036);
      const step = 2 * Math.PI * hz / rate;
      for (let i = 0; i < n; i++) {
        const env = Math.min(1, i / attack, (n - 1 - i) / release);
        const phase = i * step;
        const wave = voice === 'bass'
          ? Math.sin(phase) + .18 * Math.sin(phase * 2)
          : voice === 'lead'
            ? Math.sin(phase) + .30 * Math.sin(phase * 3) + .10 * Math.sin(phase * 5)
            : Math.sin(phase) + .16 * Math.sin(phase * 2);
        samples[start + i] += gain * env * wave;
      }
    }
    // Soft, synthesized percussion; seeded noise is deterministic and local.
    let seed = 1987;
    function drum(at, kick) {
      const start = Math.round(at * rate);
      const n = Math.min(Math.round(rate * .13), samples.length - start);
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = seed / 4294967296 * 2 - 1;
        const env = Math.min(1, i / 80) * Math.exp(-t * (kick ? 28 : 38));
        const wave = kick ? Math.sin(2 * Math.PI * (95 * t - 180 * t * t)) : noise * .65 + Math.sin(2 * Math.PI * 175 * t) * .35;
        samples[start + i] += (kick ? .085 : .034) * env * wave;
      }
    }
    chords.forEach((chord, bar) => {
      const t = bar * 4 * beat;
      const bassOrder = [0,0,2,0,1,0,2,1];
      const arpOrder = [0,2,1,2,0,1,2,1];
      for (let i = 0; i < 8; i++) {
        note(chord[bassOrder[i]] - 12, t + i * beat / 2, beat * .43, .105, 'bass');
        note(chord[arpOrder[i]] + 12, t + i * beat / 2, beat * .35, .055, 'arp');
        note(melody[bar][i], t + i * beat / 2, beat * .46, .155, 'lead');
      }
      for (let i = 0; i < 4; i++) drum(t + i * beat, i % 2 === 0);
    });
    for (let i = 0; i < 128; i++) {
      samples[i] *= i / 128;
      samples[samples.length - 1 - i] *= i / 128;
    }
    return buffer;
  }

  function create(Context, storage, changed = () => {}) {
    let enabled = true, context, source, gain, wanted = false, activeTheme;
    const buffers = new Map();
    let homeOffset = 0, started = 0;
    try { enabled = storage?.getItem(KEY) !== 'false'; } catch { /* Optional preference. */ }
    function stop() {
      if (!source) return;
      if (activeTheme === 'home') homeOffset =
        (homeOffset + Math.max(0, context.currentTime - started)) % buffers.get('home').duration;
      try { gain.gain.value = 0; gain.disconnect(); } catch { /* Already disconnected. */ }
      try { source.stop(); source.disconnect(); } catch { /* Already stopped. */ }
      source = gain = activeTheme = undefined;
      changed();
    }
    function begin() {
      if (!wanted || source || context?.state !== 'running') return;
      try {
        activeTheme = wanted;
        if (!buffers.has(activeTheme)) buffers.set(activeTheme,
          activeTheme === 'home' ? makeLoop(context) : makeQuestLoop(context, activeTheme));
        const buffer = buffers.get(activeTheme);
        source = context.createBufferSource();
        gain = context.createGain();
        gain.gain.value = .18;
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain).connect(context.destination);
        started = context.currentTime;
        source.start(0, activeTheme === 'home' ? homeOffset : 0);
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
    function sync(allowed, gesture = false, theme = 'home') {
      wanted = enabled && allowed ? (['challenge', 'victory'].includes(theme) ? theme : 'home') : false;
      if (!wanted || (source && activeTheme !== wanted)) stop();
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
  return Object.freeze({ create, permitted, makeLoop, makeQuestLoop, themeFor });
})();
