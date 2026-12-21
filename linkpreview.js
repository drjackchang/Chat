'use strict';
/* ───────────── 網址預覽 ─────────────
 * 伺服器代替使用者去抓網頁，讀出標題、說明、縮圖（og:* / twitter:* / <title>），
 * 預覽圖也由伺服器轉送，所以對方網站看不到聊天成員的 IP。
 * 安全：只連 http/https 的公開位址（擋掉 127.0.0.1、區網、NAS 自己等內部位址，DNS 解析後再檢查，
 * 而且實際連線就用檢查過的 IP），每次轉址都重新檢查，網頁最多讀 800KB、圖片最多 5MB。
 */
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

const UA = 'Mozilla/5.0 (compatible; LianLinkPreview/1.0; +https://github.com/drjackchang/Chat)';
const MAX_HTML = 800 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;
const TIMEOUT = 8000;

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  const s = ip.toLowerCase();
  if (s.startsWith('::ffff:')) return privateIp(s.slice(7));
  return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff') || s.startsWith('64:ff9b');
}

// 解析後只接受公開位址；把檢查過的 IP 直接交給連線用，避免 DNS 改指向內部位址
function safeLookup(host, opts, cb) {
  dns.lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = addrs.filter((a) => !privateIp(a.address));
    if (!ok.length || ok.length !== addrs.length) return cb(new Error('blocked address'));
    if (opts?.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) return null;
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && privateIp(u.hostname.replace(/^\[|\]$/g, ''))) return null;
  if (/^(localhost|.*\.local|.*\.internal|.*\.lan)$/i.test(u.hostname)) return null;
  u.hash = '';
  return u;
}

// GET，最多轉址 4 次；回傳 { res, url }（res 還沒讀）
function get(raw, accept, hops = 0) {
  return new Promise((resolve, reject) => {
    const u = checkUrl(raw);
    if (!u) return reject(new Error('bad url'));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(u, {
      lookup: safeLookup, timeout: TIMEOUT,
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8', 'Accept-Encoding': 'gzip, deflate, br' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hops >= 4) return reject(new Error('too many redirects'));
        let next;
        try { next = new URL(res.headers.location, u).href; } catch { return reject(new Error('bad redirect')); }
        return get(next, accept, hops + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('status ' + res.statusCode)); }
      resolve({ res, url: u.href });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function decoded(res) {
  const enc = String(res.headers['content-encoding'] || '').toLowerCase();
  if (enc === 'gzip' || enc === 'x-gzip') return res.pipe(zlib.createGunzip());
  if (enc === 'deflate') return res.pipe(zlib.createInflate());
  if (enc === 'br') return res.pipe(zlib.createBrotliDecompress());
  return res;
}

function readCapped(stream, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0; let done = false;
    const finish = () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } };
    stream.on('data', (c) => {
      if (done) return;
      const room = max - size;
      chunks.push(room < c.length ? c.subarray(0, room) : c); size += Math.min(room, c.length);
      if (size >= max) { finish(); stream.destroy?.(); }
    });
    stream.on('end', finish);
    stream.on('close', finish);
    stream.on('error', (e) => (done ? null : (done = true, size ? resolve(Buffer.concat(chunks)) : reject(e))));
  });
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function unescape(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); try { return String.fromCodePoint(n); } catch { return m; } }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const clean = (s, n) => s ? unescape(s).replace(/\s+/g, ' ').trim().slice(0, n) : '';

function charsetOf(res, head) {
  const h = /charset=["']?([\w-]+)/i.exec(String(res.headers['content-type'] || ''));
  if (h) return h[1];
  const m = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  return m ? m[1] : 'utf-8';
}

function parse(html, base) {
  const head = html.slice(0, 400000);
  const meta = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const attr = {};
    for (const a of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) attr[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[5] ?? '';
    const key = (attr.property || attr.name || attr.itemprop || '').toLowerCase();
    if (key && attr.content != null && !(key in meta)) meta[key] = attr.content;
  }
  const title = clean(meta['og:title'] || meta['twitter:title'] || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1], 200);
  const description = clean(meta['og:description'] || meta['twitter:description'] || meta.description, 300);
  const siteName = clean(meta['og:site_name'] || meta['application-name'], 80) || new URL(base).hostname.replace(/^www\./, '');
  let image = meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || meta.image || '';
  if (image) { try { image = new URL(unescape(image).trim(), base).href; } catch { image = ''; } }
  if (image && !checkUrl(image)) image = '';
  return { title, description, siteName, image };
}

// YouTube 對機器人只給空白頁，改用它公開的 oEmbed
function youtubeId(raw) {
  try {
    const u = new URL(raw); const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1, 12);
    if (host === 'youtube.com') return u.searchParams.get('v') || (/^\/(shorts|live|embed)\/([\w-]{11})/.exec(u.pathname)?.[2]) || null;
  } catch { /* ignore */ }
  return null;
}
async function youtube(raw, id) {
  const { res } = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`, 'application/json');
  const j = JSON.parse((await readCapped(decoded(res), 64 * 1024)).toString('utf8'));
  return { url: raw, title: clean(j.title, 200), description: clean(j.author_name, 300), siteName: 'YouTube', image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

async function fetchPreview(raw) {
  const yt = youtubeId(raw);
  if (yt && /^[\w-]{11}$/.test(yt)) { try { return await youtube(raw, yt); } catch { /* 改用一般方式 */ } }
  const { res, url } = await get(raw, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5');
  const type = String(res.headers['content-type'] || '').toLowerCase();
  const host = new URL(url).hostname.replace(/^www\./, '');
  if (type.startsWith('image/')) { res.resume(); return { url, title: '', description: '', siteName: host, image: url }; }
  if (type && !/html|xml/.test(type)) { res.resume(); return { url, title: '', description: '', siteName: host, image: '' }; }
  const buf = await readCapped(decoded(res), MAX_HTML);
  const ascii = buf.subarray(0, 4096).toString('latin1');
  let html;
  try { html = new TextDecoder(charsetOf(res, ascii)).decode(buf); } catch { html = buf.toString('utf8'); }
  return { url, ...parse(html, url) };
}

const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|avif)$/;
// 把預覽圖轉送給 App：回傳 { type, body }（Buffer）
async function fetchImage(raw) {
  const { res } = await get(raw, 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9');
  const type = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.test(type)) { res.resume(); throw new Error('not an image'); }
  const len = Number(res.headers['content-length'] || 0);
  if (len > MAX_IMAGE) { res.resume(); throw new Error('too large'); }
  const body = await readCapped(decoded(res), MAX_IMAGE + 1);
  if (body.length > MAX_IMAGE) throw new Error('too large');
  return { type, body };
}

module.exports = { fetchPreview, fetchImage, checkUrl, privateIp };
