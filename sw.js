// Service Worker EduTrack (v2)
// Halaman  : network-first DENGAN BATAS WAKTU. Bila jaringan belum menjawab dalam NAV_TIMEOUT dan ada salinan di cache,
//            salinan itu dipakai seketika (jaringan tetap menyegarkan cache di latar belakang). Ini mencegah layar
//            menggantung saat sinyal "ada tapi macet". Tanpa salinan cache (pembukaan pertama), tetap menunggu jaringan.
// CDN/font : cache-first + perbarui di latar belakang.
// Permintaan ke Google Apps Script (POST) TIDAK pernah ditangani/di-cache.
const VER = 'edutrack-v2';
const CDN = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const NAV_TIMEOUT = 3500;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);

  if (r.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(VER);
      const net = fetch(r).then(res => {
        // hanya simpan respons sehat (bukan 404/500) agar halaman rusak tidak menjadi cadangan
        if (res.ok && res.type === 'basic') cache.put(r, res.clone());
        return res;
      });
      net.catch(() => {});
      e.waitUntil(net.catch(() => {}));          // biarkan penyegaran cache selesai walau respons sudah dikirim
      let res = null;
      try { res = await Promise.race([net, new Promise(ok => setTimeout(() => ok(null), NAV_TIMEOUT))]); } catch (_) { res = null; }
      if (res) return res;
      const fb = (await cache.match(r)) || (await cache.match('./'));
      if (fb) return fb;
      return net;                                 // belum ada cadangan: tunggu jaringan apa adanya
    })());
    return;
  }

  if (CDN.includes(u.hostname)) {
    e.respondWith(caches.open(VER).then(ch => ch.match(r).then(hit => {
      const net = fetch(r).then(res => { if (res.ok || res.type === 'opaque') ch.put(r, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
  }
});
