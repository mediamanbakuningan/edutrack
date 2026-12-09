/*
 * EduTrack Service Worker (v2) - optimasi koneksi lambat & mode offline.
 * Ganti dari v1 lama: versi dinaikkan ke edutrack-v2 agar cache edutrack-v1
 * otomatis dihapus saat SW baru aktif. Naikkan SW_VER lagi (mis. edutrack-v3)
 * setiap kali app.html di-deploy ulang, lalu upload berkas ini di root domain
 * yang sama dengan app.html (mis. di Vercel).
 *
 * Strategi:
 * - Halaman & aset domain sendiri: cache dulu (buka instan), segarkan di latar.
 *   Kebaruan tetap terjaga: aplikasi punya tombol "Update tersedia" yang membandingkan
 *   salinan server (tanpa cache), dan fetch latar di bawah terus memperbarui cache
 *   sehingga navigasi berikutnya sudah memakai versi baru.
 * - Pustaka CDN cdnjs & font Google: cache-first (versi terkunci di URL).
 *   Respons opaque (pustaka dimuat via <script src>) ikut disimpan.
 * - Permintaan ke Google Apps Script TIDAK pernah disentuh SW (data selalu segar).
 */
const SW_VER = 'edutrack-v2';
const SHELL = SW_VER + '-shell'; // halaman & aset domain sendiri
const CDN = SW_VER + '-cdn';     // pustaka cdnjs & font Google

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // Menghapus semua cache versi lain, termasuk edutrack-v1 dari SW lama.
    await Promise.all(keys.filter(k => k !== SHELL && k !== CDN).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // POST API (Apps Script) selalu jaringan
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Data API Google Apps Script: jangan pernah disentuh SW
  if (url.hostname === 'script.google.com' || url.hostname === 'docs.google.com') return;

  // Pustaka cdnjs (versi terkunci di URL) & font Google: cache pertama, pakai selamanya
  if (url.hostname === 'cdnjs.cloudflare.com' ||
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, CDN));
    return;
  }

  // Navigasi halaman & aset domain sendiri: cache dulu (instan), segarkan di latar
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html') || url.origin === self.location.origin) {
    e.respondWith(staleWhileRevalidate(req, SHELL));
  }
});

// Respons CDN via <script src> berstatus opaque (0), jadi simpan jika ok ATAU opaque.
function simpan(cache, req, res) {
  if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    simpan(cache, req, res);
    return res;
  } catch (err) {
    return offlineRes();
  }
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  const refresh = fetch(req).then(res => {
    simpan(cache, req, res);
    return res;
  }).catch(() => null);
  if (hit) {
    return hit; // refresh promise berjalan di latar tanpa perlu ditunggu
  }
  const net = await refresh;
  return net || offlineRes();
}

function offlineRes() {
  return new Response(
    '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EduTrack - Offline</title></head><body style="font-family:sans-serif;background:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;padding:24px"><h1 style="font-size:20px;color:#1e293b">Tidak ada koneksi</h1><p style="color:#64748b">EduTrack belum tersimpan di cache untuk halaman ini. Sambungkan internet lalu muat ulang.</p></div></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}
