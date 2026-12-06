'use strict';

// アプリ本体または教材を更新するたびに変更する。
const CACHE_PREFIX = 'eiken-quest:' + self.registration.scope + ':';
const CACHE_NAME = CACHE_PREFIX + 'step07-v2';
const APP_FILES = [
  './', './index.html', './css/style.css', './js/app.js', './js/game.js',
  './js/storage.js', './js/audio.js', './data/vocabulary.json', './data/grammar.json',
  './data/listening.json', './data/reading.json', './data/writing.json',
  './data/listening-audio.json', './audio/listening-1.mp3', './audio/listening-2.mp3',
  './audio/listening-3.mp3', './manifest.webmanifest', './icons/monster.svg', './icons/icon-192.png',
  './icons/icon-512.png',
];
const urls = new Set(APP_FILES.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(APP_FILES.map(path => new Request(
      new URL(path, self.registration.scope), { cache: 'reload' },
    ))),
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  if (!urls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(url.href)) || fetch(event.request);
  })());
});
