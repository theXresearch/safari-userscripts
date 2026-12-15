// 영상보기 페이지를 인터넷 없이도 열 수 있게 저장해 둠 (영상 파일은 페이지의 저장 공간에 따로 있음)
const CACHE = 'kw-videos-v3';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// ---- 영상 꺼내 주기: v/영상ID → 저장 공간(8MB 조각)에서 요청된 범위만 읽어 돌려줌 (재생·썸네일용) ----
const CH = 8 << 20;
const openDb = () => new Promise((res, rej) => {
  const r = indexedDB.open('kw-videos', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const get = (db, store, key) => new Promise((res, rej) => {
  const q = db.transaction(store).objectStore(store).get(key);
  q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
});
async function serveVideo(id, req) {
  const db = await openDb();
  const m = await get(db, 'meta', id);
  if (!m || !m.size) return new Response('', { status: 404 });
  const size = m.size, type = m.audio ? 'audio/mp4' : m.ts ? 'video/mp2t' : 'video/mp4';
  const r = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let a = 0, b = size - 1;
  if (r) {
    if (r[1] === '') a = Math.max(0, size - (+r[2] || 0));
    else { a = +r[1]; if (r[2]) b = Math.min(+r[2], size - 1); }
    // 한 번에 최대 4MB만 돌려줌 (iPhone 플레이어는 '전부 달라'고 요청하기도 하는데, 그대로 주면 메모리가 넘쳐 페이지가 꺼짐.
    //  범위를 줄여 답하면 플레이어가 나머지를 이어서 다시 요청함)
    b = Math.min(b, a + (4 << 20) - 1);
    if (a >= size) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const first = Math.floor(a / CH), parts = [];
  for (let i = first; i <= Math.floor(b / CH); i++) { const p = await get(db, 'files', [id, i]); if (p) parts.push(p); }
  const body = new Blob(parts).slice(a - first * CH, b - first * CH + 1, type);
  const h = { 'Content-Type': type, 'Content-Length': String(body.size), 'Accept-Ranges': 'bytes' };
  if (r) h['Content-Range'] = `bytes ${a}-${a + body.size - 1}/${size}`;
  return new Response(body, { status: r ? 206 : 200, headers: h });
}
// 페이지는 인터넷이 되면 새 것, 안 되면 저장해 둔 것
self.addEventListener('fetch', e => {
  const v = new URL(e.request.url).pathname.match(/\/videos\/v\/([^/]+)$/);
  if (v) return e.respondWith(serveVideo(decodeURIComponent(v[1]), e.request).catch(() => new Response('', { status: 500 })));
  if (e.request.method !== 'GET' || !new URL(e.request.url).pathname.match(/\/videos\/(index\.html)?$/)) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
