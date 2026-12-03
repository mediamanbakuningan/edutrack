// Pengambilan Pengaturan aplikasi (nama, keterangan, logo) dari Google Apps Script.
// File berawalan "_" tidak dijadikan endpoint oleh Vercel.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// waitUntil (bila tersedia) membiarkan penyegaran data berjalan di latar setelah respons dikirim
let waitUntil = null;
try { waitUntil = require('@vercel/functions').waitUntil; } catch (e) { waitUntil = null; }

const DEF = { nama: 'EduTrack', tag: 'Laporan Kinerja & absensi guru', sek: '', logo: '' };
const TTL_OK = 5 * 60 * 1000;    // data berhasil: dipakai ulang 5 menit per instance
const TTL_FAIL = 30 * 1000;      // gagal: coba lagi setelah 30 detik
const WAIT_COLD = 2500;          // instance baru tanpa data: tunggu Apps Script paling lama 2,5 dtk (dulu 6 dtk), lalu pakai bawaan
let cache = { t: 0, ttl: 0, cfg: null };
let inflight = null;
let html = null;

function appHtml() {
  if (!html) html = fs.readFileSync(path.join(process.cwd(), 'app.html'), 'utf8');
  return html;
}

// URL Web App dibaca dari window.__API_URL di app.html (atau env GAS_URL bila diisi)
function apiUrl() {
  if (process.env.GAS_URL) return process.env.GAS_URL;
  const h = appHtml();
  const m = /__API_URL\s*=\s*['"]([^'"]+)['"]/.exec(h) || /const\s+API_URL\s*=\s*['"]([^'"]+)['"]/.exec(h);
  return m ? m[1] : '';
}

async function fetchCfg() {
  const url = apiUrl();
  if (!/^https:\/\/script\.google\.com\//.test(url)) throw new Error('API_URL belum diisi');
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'publik', token: null, p: {} })
    });
    const j = await res.json();
    if (!j || !j.ok || !j.data) throw new Error('Respons tidak valid');
    const d = j.data, logo = String(d.logo || '');
    return {
      nama: String(d.nama || DEF.nama), tag: d.tag !== undefined ? String(d.tag) : DEF.tag,
      sek: String(d.sek || ''), logo: logo,
      ver: /^data:image\/(png|jpeg);base64,/.test(logo) ? crypto.createHash('md5').update(logo + '|p300').digest('hex').slice(0, 8) : ''
    };
  } finally { clearTimeout(tm); }
}

// Satu penyegaran pada satu waktu (permintaan bersamaan berbagi hasil yang sama)
function refresh() {
  if (!inflight) {
    inflight = fetchCfg().then(
      (cfg) => { cache = { t: Date.now(), ttl: TTL_OK, ok: true, cfg: cfg }; },
      (e) => { cache = { t: Date.now(), ttl: TTL_FAIL, ok: false, err: String((e && e.message) || e), cfg: (cache.cfg && cache.ok) ? cache.cfg : DEF }; }
    ).then(() => { inflight = null; });
  }
  return inflight;
}

// TIDAK lagi memblokir halaman menunggu Apps Script:
//  - data masih segar        -> langsung dipakai
//  - data kedaluwarsa        -> pakai data lama SEKARANG, segarkan di latar belakang
//  - instance baru (kosong)  -> tunggu singkat (WAIT_COLD); bila belum ada jawaban pakai nilai bawaan
async function getCfg() {
  const now = Date.now();
  if (cache.cfg && now - cache.t < cache.ttl) return cache;
  const p = refresh();
  if (waitUntil) { try { waitUntil(p); } catch (e) { /* abaikan */ } }
  if (cache.cfg) return cache;
  await Promise.race([p, new Promise((r) => setTimeout(r, WAIT_COLD))]);
  return cache.cfg ? cache : { t: 0, ttl: 0, ok: false, err: 'Apps Script belum menjawab (' + WAIT_COLD + ' ms)', cfg: DEF };
}

module.exports = { getCfg, appHtml, apiUrl, DEF };
