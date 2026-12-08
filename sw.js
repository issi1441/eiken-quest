'use strict';

// アプリ本体または教材を更新するたびに変更する。
const CACHE_PREFIX = 'eiken-quest:' + self.registration.scope + ':';
const CACHE_NAME = CACHE_PREFIX + 'quest-v21';
const CONSENT_CACHE = CACHE_PREFIX + 'download-consent';
const AUDIO_REVISION = '?voice=male-piper-v2';
const AUDIO_INDEXES = [
  './data/listening-audio.json', './data/final-audio.json', './data/mock01-audio.json', './data/mock02-audio.json', './data/mock03-audio.json', './data/mock04-audio.json', './data/mock05-audio.json',
];
const APP_FILES = [
  './', './index.html', './css/style.css', './js/app.js', './js/game.js',
  './js/collection.js', './js/exam.js', './js/storage.js', './js/backup.js', './js/audio.js', './js/music.js', './js/update.js', './data/vocabulary.json', './data/grammar.json',
  './data/listening.json', './data/reading.json', './data/writing.json',
  './data/contextual.json', './data/conversation.json', './data/equipment.json',
  './data/final-exam.json', './data/mock01.json', './data/mock02.json', './data/mock03.json', './data/mock04.json', './data/mock05.json', './icons/mock-scenes.svg', './icons/equipment-atlas.svg',
  ...AUDIO_INDEXES, './manifest.webmanifest', './icons/monster.svg', './icons/quest-icon-180.png', './icons/quest-icon-192.png',
  './icons/quest-icon-512.png', './icons/moon-castle.svg', './icons/castle-hall.svg',
  './icons/title-dragon.webp', './icons/magic-book.webp', './icons/rpg-icons.svg', './icons/wizard.svg', './icons/chest.svg', './icons/chest-open.svg', './icons/shield.svg',
];
const scoped = path => new URL(path, self.registration.scope).href;
const urls = new Set(APP_FILES.map(scoped));
const audioRoot = scoped('./audio/');
const audioFilename = /^(?:l[0-9]{3}(?:-(?:012|021|102|120|201|210))?|lx1-[0-9]{3}-(?:012|021|102|120|201|210)|lx[23]-[0-9]{3}|(?:final|mock0[1-5])-l0(?:[012][0-9]|30))\.mp3$/;

function reloadRequest(path) {
  return new Request(scoped(path), { cache: 'reload' });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_FILES.map(reloadRequest));
    const groups = await Promise.all(AUDIO_INDEXES.map(async path => {
      const index = await cache.match(scoped(path));
      return index.json();
    }));
    const sources = await Promise.all((await caches.keys())
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== CONSENT_CACHE)
      .map(key => caches.open(key)));
    const requests = groups.flat().map(path => reloadRequest(path + AUDIO_REVISION));
    const missing = [];
    // Reuse only matching audio revisions, including partially downloaded updates.
    for (let offset = 0; offset < requests.length; offset += 24) {
      await Promise.all(requests.slice(offset, offset + 24).map(async request => {
        if (await cache.match(request.url)) return;
        for (const source of sources) {
          const cached = await source.match(request.url);
          if (cached?.status === 200) { await cache.put(request, cached); return; }
        }
        missing.push(request);
      }));
    }
    if (self.registration.active && missing.length >= 100) {
      const consent = await (await caches.open(CONSENT_CACHE)).match(scoped('./download-consent'));
      const expires = consent ? Number(await consent.text()) : 0;
      const connection = self.navigator?.connection;
      if (expires <= Date.now() || connection?.type === 'cellular' || connection?.saveData) {
        throw new Error('Large update requires Wi-Fi confirmation');
      }
    }
    // Successful batches remain available after interrupted installation.
    for (let offset = 0; offset < missing.length; offset += 12) {
      await cache.addAll(missing.slice(offset, offset + 12));
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_FROM_UPDATE_PAGE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function audioRange(cached, header) {
  const range = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!range || !(range[1] || range[2])) return cached;
  const audio = await cached.blob();
  const start = range[1] ? Number(range[1]) : Math.max(0, audio.size - Number(range[2]));
  const requestedEnd = range[1] && range[2] ? Number(range[2]) : audio.size - 1;
  const end = Math.min(audio.size - 1, requestedEnd);
  if (start >= audio.size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${audio.size}` } });
  }
  return new Response(audio.slice(start, end + 1), {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Type': 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${audio.size}`,
      'Content-Length': String(end - start + 1),
    },
  });
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  const audio = url.href.startsWith(audioRoot) && audioFilename.test(url.href.slice(audioRoot.length));
  if (!audio && !urls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(audio ? url.href + AUDIO_REVISION : url.href);
    if (!cached) return fetch(event.request);
    const range = audio && event.request.headers.get('Range');
    return range ? audioRange(cached, range) : cached;
  })());
});
