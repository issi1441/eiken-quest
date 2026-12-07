'use strict';

// Only reports updates; activation is explicitly requested on update.html.
const AppUpdate = (() => {
  const CHECK_INTERVAL = 5 * 60 * 1000;
  function watch(serviceWorker, render, now = Date.now) {
    let registration, checking = false, lastCheck = -Infinity, failed = false;
    let controller = serviceWorker.controller, reloadNeeded = false;
    const watched = new WeakSet();
    function refresh() {
      if (reloadNeeded) render('reload');
      else if (registration?.waiting) render('ready');
      else if (registration?.installing && (registration.active || controller)) render('preparing');
      else if (failed && (registration?.active || controller)) render('retry');
      else render('idle');
    }
    function observe() {
      const installing = registration?.installing;
      if (installing && !watched.has(installing)) {
        watched.add(installing);
        failed = false;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'redundant') failed = true;
          refresh();
        });
      }
      refresh();
    }
    serviceWorker.addEventListener('controllerchange', () => {
      const next = serviceWorker.controller;
      if (controller && next && controller !== next) reloadNeeded = true;
      controller = next;
      observe();
    });
    async function check() {
      if (!registration || checking || registration.installing || registration.waiting ||
          now() - lastCheck < CHECK_INTERVAL) return;
      checking = true;
      lastCheck = now();
      try { await registration.update(); }
      catch { /* Offline: keep the current version usable. */ }
      finally { checking = false; observe(); }
    }
    const ready = serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      registration = reg;
      reg.addEventListener('updatefound', observe);
      observe();
      return check();
    });
    return { ready, check };
  }
  return Object.freeze({ watch });
})();
