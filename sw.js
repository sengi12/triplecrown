/* TripleCrown service worker.
 *
 * The app is one big self-contained HTML file plus a set of pre-gzipped seed sidecars —
 * about 3MB on a cold load, none of which changes between deploys. Without a worker every
 * visit re-downloads all of it (and before the cache fix, even the HTTP cache was opted out
 * of), which on a phone is several seconds of staring at a loading state for bytes the
 * device already had.
 *
 * Strategy, by asset class:
 *   • index.html  — network-first with a cache fallback. A new deploy must win, but a flaky
 *                   connection should still open the app you already have.
 *   • seeds/*.gz  — cache-first, revalidated in the background. These are large and change at
 *                   most once per seed rebuild; serving yesterday's seed instantly and
 *                   refreshing it silently is the right trade for a projection tool.
 *   • images/     — cache-first. They never change.
 * Everything else (Sleeper, ESPN, CDN scripts) is left alone — those are live data and must
 * not be served stale.
 *
 * Two caches with two lifetimes:
 *   • the APP cache is named after the app's own content hash (tools/site_stamp.py), so it is
 *     retired only when the app itself changes — not by the dozen seed refreshes a day.
 *   • the SEED cache is permanent. The app asks for `seed?v=<content hash>` (from
 *     seeds/manifest.json), so an entry can never be stale: it is served without touching the
 *     network, and a new version of a file replaces the old one.
 * Caches this worker does not own (the app's saved Sleeper weeks and player DB) are never
 * touched — the old "delete every cache but mine" swept those away on every deploy.
 */
const CACHE_VERSION = 'tc-app-__BUILD_ID__';
const SEED_CACHE = 'tc-seeds-v1';
const CORE = ['./', './index.html', './images/app-icon.png'];
const NAV_PATIENCE_MS = 3000;   // a slow network gets this long before the saved app opens instead

self.addEventListener('install', e=>{
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then(c=>c.addAll(CORE).catch(()=>{}))   // a missing optional asset must not fail install
      .then(()=>self.skipWaiting())
  );
});

// Mine to retire: earlier app caches (tc-app-<id>) and the commit-stamped ones before them
// (tc-<12 hex>). Anything else belongs to the page.
function isOldAppCache(k){
  return k!==CACHE_VERSION && (/^tc-app-/.test(k) || /^tc-[0-9a-f]{12}$/.test(k) || k==='tc-__BUILD_ID__');
}
self.addEventListener('activate', e=>{
  e.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(isOldAppCache).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

function cacheFirst(req, revalidate){
  return caches.match(req).then(hit=>{
    if(hit){
      if(revalidate){
        // Refresh in the background; this request is already answered.
        fetch(req).then(res=>{
          if(res && res.ok) caches.open(CACHE_VERSION).then(c=>c.put(req, res.clone()));
        }).catch(()=>{});
      }
      return hit;
    }
    return fetch(req).then(res=>{
      if(res && res.ok){ const copy=res.clone(); caches.open(CACHE_VERSION).then(c=>c.put(req, copy)); }
      return res;
    });
  });
}

// A seed asked for by content hash: the cached copy IS the file. On a miss, fetch it, keep
// it, and drop the versions of the same file it replaces.
function seedByHash(req, url){
  return caches.open(SEED_CACHE).then(c=>c.match(req).then(hit=>{
    if(hit) return hit;
    return fetch(req).then(res=>{
      if(res && res.ok){
        const copy=res.clone();
        c.put(req, copy).then(()=>c.keys()).then(keys=>Promise.all(keys.filter(k=>{
          try{ const u=new URL(k.url); return u.pathname===url.pathname && u.search!==url.search; }catch(e){ return false; }
        }).map(k=>c.delete(k)))).catch(()=>{});
      }
      return res;
    });
  }));
}

// Network first; `patience` (ms) lets a saved copy answer when the network is slow rather
// than only when it has failed outright — the late response still refreshes the cache.
function networkFirst(req, cacheName, patience){
  const net = fetch(req).then(res=>{
    if(res && res.ok){ const copy=res.clone(); caches.open(cacheName).then(c=>c.put(req, copy)); }
    return res;
  });
  const saved = ()=>caches.match(req).then(hit=>hit || caches.match('./index.html'));
  if(!patience) return net.catch(saved);
  return new Promise((resolve, reject)=>{
    let done=false;
    const timer=setTimeout(()=>{ saved().then(hit=>{ if(hit && !done){ done=true; resolve(hit); } }); }, patience);
    net.then(res=>{ clearTimeout(timer); if(!done){ done=true; resolve(res); } },
             ()=>{ clearTimeout(timer); if(done) return; saved().then(hit=>{ done=true; hit ? resolve(hit) : reject(new TypeError('offline')); }); });
  });
}

self.addEventListener('fetch', e=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  let url;
  try{ url = new URL(req.url); }catch(err){ return; }
  if(url.origin !== self.location.origin) return;      // live APIs and CDNs: never intercept

  const path = url.pathname;
  if(req.mode === 'navigate' || path.endsWith('/') || path.endsWith('/index.html')){
    e.respondWith(networkFirst(req, CACHE_VERSION, NAV_PATIENCE_MS));
    return;
  }
  if(path.indexOf('/seeds/') >= 0){
    if(path.endsWith('/manifest.json')){ e.respondWith(networkFirst(req, SEED_CACHE, 0)); return; }   // which seeds are current: always ask
    if(/[?&]v=[0-9a-f]{12}(&|$)/.test(url.search)){ e.respondWith(seedByHash(req, url)); return; }
    e.respondWith(cacheFirst(req, true));
    return;
  }
  if(path.indexOf('/images/') >= 0){ e.respondWith(cacheFirst(req, false)); return; }
});
