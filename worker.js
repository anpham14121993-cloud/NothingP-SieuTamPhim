// ============================================================
//  NOTHING-P • SIÊU TẦM PHIM — CLOUDFLARE WORKER STREMIO ADDON
// ------------------------------------------------------------
//  Single-file ES Module for Cloudflare Workers / Stremio / Nuvio
//  - Auto-routes between www.sieutamphim.cloud & official sieutamphim.pro proxies
//  - Resolves HX (AbyssCDN) to direct MP4 (1080p/720p/360p) with proxyHeaders + signed /p/ relay
//  - Resolves LV (LoadVid) via lightweight /lv/<hash>.m3u8 playlist route (0 video bandwidth)
//  - Supports stp:<slug> + cross-addon tmdb: / imdb: / tt IDs
// ============================================================

const PORTAL_URL = 'https://www.sieutamphim.pro/';
const FALLBACK_MAIN_URL = 'https://www.sieutamphim.cloud';
const FALLBACK_PROXY_URLS = [
  'https://server.sieutamphim.art',
  'https://play.sieutamphim.top',
  'https://bin.sieutamphim.fun',
  'https://get.sieutamphim.site',
];
const FALLBACK_PROXY_SECRET = 'sieutamphim_secret_proxy_key_2026';
const FALLBACK_IMG_BASE = 'https://server.sieutamphim.art';
const DEFAULT_TMDB_KEY = 'b97222227e0440713868b5d5b71898b0';
const PAGE_SIZE = 42;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATALOG_PATHS = {
  stp_movies: '/tu-khoa/movie/',
  stp_series: '/tu-khoa/series/',
  stp_vietdub: '/tu-khoa/vietdub/',
  stp_voiceover: '/tu-khoa/voice-over/',
  stp_latest: '/tat-ca-phim/',
};

const SEARCH_EXTRA = [
  { name: 'search', isRequired: false },
  { name: 'skip', isRequired: false },
];

const MANIFEST = {
  id: 'com.nothingp.sieutamphim',
  version: '1.5.1',
  name: 'Nothing-P • Siêu Tầm Phim',
  description:
    'Kho phim Lồng Tiếng & Thuyết Minh HD/Full HD từ Siêu Tầm Phim (Phim lẻ, Phim bộ, Hoạt hình lồng tiếng HTV3/TVH/ACE • đa server NC/FS/HX/LV/KP/VS/VH/OK/VK/GJ/BG/GR/YT)',
  resources: [
    'catalog',
    { name: 'meta', types: ['movie', 'series'], idPrefixes: ['stp:'] },
    {
      name: 'stream',
      types: ['movie', 'series'],
      idPrefixes: ['stp:', 'tt', 'imdb:', 'tmdb:'],
    },
  ],
  types: ['movie', 'series'],
  idPrefixes: ['stp:', 'tt', 'imdb:', 'tmdb:'],
  catalogs: [
    { type: 'movie', id: 'stp_movies', name: 'Nothing-P • STP - Phim Lẻ', extra: SEARCH_EXTRA },
    { type: 'series', id: 'stp_series', name: 'Nothing-P • STP - Phim Bộ', extra: SEARCH_EXTRA },
    { type: 'series', id: 'stp_vietdub', name: 'Nothing-P • STP - Lồng Tiếng', extra: SEARCH_EXTRA },
    { type: 'series', id: 'stp_voiceover', name: 'Nothing-P • STP - Thuyết Minh', extra: SEARCH_EXTRA },
    { type: 'movie', id: 'stp_latest', name: 'Nothing-P • STP - Mới Cập Nhật', extra: SEARCH_EXTRA },
  ],
  logo: 'https://server.sieutamphim.art/wp-content/uploads/2025/03/cropped-favicon-192x192.png',
  background: 'https://www.sieutamphim.pro/wp-content/themes/stp-linkhub-pro/assets/cover-banner.png',
};

const ALLOWED_PROXY_HOST_PATTERNS = [
  /^[a-z0-9-]+\.sssrr\.org$/i,
  /^[a-z0-9-]+\.stream-baby\d*\.top$/i,
  /^cdn\.loadvid\.com$/i,
  /^[a-z0-9-]+\.streamvsmov\.com$/i,
  /^[a-z0-9-]+\.googlevideo\.com$/i,
  /^[a-z0-9-]+\.okcdn\.ru$/i,
];

function isAllowedProxyHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return ALLOWED_PROXY_HOST_PATTERNS.some((re) => re.test(h));
}

// ============================================================
// Text, HTML & Formatting Helpers
// ============================================================

const VI_ASCII_MAP = {
  à: 'a', á: 'a', ạ: 'a', ả: 'a', ã: 'a',
  â: 'a', ầ: 'a', ấ: 'a', ậ: 'a', ẩ: 'a', ẫ: 'a',
  ă: 'a', ằ: 'a', ắ: 'a', ặ: 'a', ẳ: 'a', ẵ: 'a',
  è: 'e', é: 'e', ẹ: 'e', ẻ: 'e', ẽ: 'e',
  ê: 'e', ề: 'e', ế: 'e', ệ: 'e', ể: 'e', ễ: 'e',
  ì: 'i', í: 'i', ị: 'i', ỉ: 'i', ĩ: 'i',
  ò: 'o', ó: 'o', ọ: 'o', ỏ: 'o', õ: 'o',
  ô: 'o', ồ: 'o', ố: 'o', ộ: 'o', ổ: 'o', ỗ: 'o',
  ơ: 'o', ờ: 'o', ớ: 'o', ợ: 'o', ở: 'o', ỡ: 'o',
  ù: 'u', ú: 'u', ụ: 'u', ủ: 'u', ũ: 'u',
  ư: 'u', ừ: 'u', ứ: 'u', ự: 'u', ử: 'u', ữ: 'u',
  ỳ: 'y', ý: 'y', ỵ: 'y', ỷ: 'y', ỹ: 'y',
  đ: 'd',
};

function foldVietnamese(str) {
  let s = String(str || '').toLowerCase();
  try {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch (_) {}
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    out += Object.prototype.hasOwnProperty.call(VI_ASCII_MAP, ch) ? VI_ASCII_MAP[ch] : ch;
  }
  return out;
}

function normalizeMatchText(str) {
  return foldVietnamese(str)
    .replace(
      /\b(htv3|tvh|ace|media|iqiyi|netflix|fpt|play|tvb|sao|vtv|remux|ban quyen|vietdub|long tieng|thuyet minh|vietsub|phu de|voice-over|dubbing|full|hd|1080p|720p|4k)\b/gi,
      ' '
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&hellip;/g, '...')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .trim();
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
}

function rot13(str) {
  return String(str || '').replace(/[a-zA-Z]/g, (c) => {
    const code = c.charCodeAt(0);
    const limit = c <= 'Z' ? 90 : 122;
    const next = code + 13;
    return String.fromCharCode(next <= limit ? next : next - 26);
  });
}

function safeAtob(b64) {
  try {
    let s = String(b64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4 !== 0) s += '=';
    return atob(s);
  } catch (_) {
    return '';
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  return Math.round(n / (1024 * 1024)) + ' MB';
}

function extractSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const raw = res.headers.get('set-cookie');
  return raw ? [raw] : [];
}

function extractCookieByName(res, name) {
  const list = extractSetCookies(res);
  const re = new RegExp('(?:^|,\\s*)' + name + '=([^;,\\s]+)');
  for (const line of list) {
    const m = String(line).match(re);
    if (m) return m[1];
  }
  return '';
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  const bin = safeAtob(b64url);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ============================================================
// Crypto: Web Crypto (SHA-256, AES-256-CTR, HMAC) + Pure-JS MD5
// ============================================================

async function sha256Hex(str) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function md5BytesHex(bytes) {
  const len = bytes.length;
  const words = [];
  for (let i = 0; i < len; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | ((bytes[i] & 0xff) << ((i % 4) * 8));
  }
  const bitLen = len * 8;
  words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (bitLen % 32));
  const totalWords = (((len + 8) >> 6) + 1) * 16;
  while (words.length < totalWords) words.push(0);
  words[totalWords - 2] = bitLen >>> 0;
  words[totalWords - 1] = Math.floor(bitLen / 0x100000000);

  let a0 = 0x67452301 | 0;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476 | 0;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
  ];

  for (let off = 0; off < totalWords; off += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) & 15;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) & 15;
      }
      const temp = d;
      d = c;
      c = b;
      const sum = (a + f + K[i] + (words[off + g] | 0)) | 0;
      const rot = (sum << S[i]) | (sum >>> (32 - S[i]));
      b = (b + rot) | 0;
      a = temp;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const toLeHex = (v) =>
    [0, 8, 16, 24].map((sh) => ((v >>> sh) & 0xff).toString(16).padStart(2, '0')).join('');
  return toLeHex(a0) + toLeHex(b0) + toLeHex(c0) + toLeHex(d0);
}

// Replicates AbyssCDN's npm `md5(Number)` digit-byte quirk
function md5AbyssHex(input) {
  if (typeof input === 'number') {
    const s = String(input);
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = Number(s.charAt(i)) & 0xff;
    return md5BytesHex(bytes);
  }
  return md5BytesHex(new TextEncoder().encode(String(input || '')));
}

async function abyssDecryptMedia(latin1Cipher, passStr) {
  const keyBytes = new TextEncoder().encode(md5AbyssHex(passStr));
  const alg = { name: 'AES-CTR', length: 128, counter: new Uint8Array(keyBytes.slice(0, 16)) };
  const key = await crypto.subtle.importKey('raw', keyBytes, alg, false, ['decrypt']);
  const encBytes = new Uint8Array(latin1Cipher.length);
  for (let i = 0; i < latin1Cipher.length; i++) encBytes[i] = latin1Cipher.charCodeAt(i) & 0xff;
  const plain = await crypto.subtle.decrypt(alg, key, encBytes);
  return new TextDecoder().decode(plain);
}

async function abyssEncryptSoraPath(pathStr, sizeNum) {
  const keyBytes = new TextEncoder().encode(md5AbyssHex(Number(sizeNum)));
  const alg = { name: 'AES-CTR', length: 128, counter: new Uint8Array(keyBytes.slice(0, 16)) };
  const key = await crypto.subtle.importKey('raw', keyBytes, alg, false, ['encrypt']);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(alg, key, new TextEncoder().encode(pathStr))
  );
  let bin = '';
  for (let i = 0; i < ct.length; i++) bin += String.fromCharCode(ct[i]);
  const b1 = btoa(bin).replace(/=/g, '');
  return btoa(b1).replace(/=/g, '');
}

function hasMp4FtypSignature(bytes) {
  if (!bytes || bytes.length < 12) return false;
  // Standard MP4 header has 'ftyp' at bytes 4..7
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return true;
  }
  const lim = Math.min(bytes.length, 1024);
  let s = '';
  for (let i = 0; i < lim; i++) s += String.fromCharCode(bytes[i]);
  return s.indexOf('ftypisom') !== -1 || s.indexOf('ftypmp42') !== -1;
}

async function abyssDecryptFirst64K(rawBytes, filename) {
  if (!rawBytes || !rawBytes.length || !filename) return rawBytes;
  if (hasMp4FtypSignature(rawBytes)) return rawBytes;
  const keyBytes = new TextEncoder().encode(md5AbyssHex(String(filename)));
  const alg = { name: 'AES-CTR', length: 128, counter: new Uint8Array(keyBytes.slice(0, 16)) };
  const key = await crypto.subtle.importKey('raw', keyBytes, alg, false, ['decrypt']);
  const dec = new Uint8Array(await crypto.subtle.decrypt(alg, key, rawBytes));
  return hasMp4FtypSignature(dec) ? dec : rawBytes;
}

function isAbyssCdnHost(hostname) {
  return /^[a-z0-9-]+\.sssrr\.org$/i.test(String(hostname || '').toLowerCase());
}

function parseHttpByteRange(rangeHeader, totalSize, maxOpenSpan) {
  if (!rangeHeader) {
    const end = maxOpenSpan > 0 ? Math.min(totalSize - 1, maxOpenSpan - 1) : totalSize - 1;
    return { isRange: false, start: 0, end, invalid: false };
  }
  const m = String(rangeHeader).trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return { isRange: true, start: 0, end: 0, invalid: true };
  let start;
  let end;
  if (m[1] === '' && m[2] !== '') {
    // Suffix range: bytes=-N
    const suffix = parseInt(m[2], 10);
    if (!suffix || suffix <= 0) return { isRange: true, start: 0, end: 0, invalid: true };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else if (m[1] !== '') {
    start = parseInt(m[1], 10);
    if (isNaN(start) || start < 0 || start >= totalSize) {
      return { isRange: true, start: 0, end: 0, invalid: true };
    }
    if (m[2] !== '') {
      end = parseInt(m[2], 10);
      if (isNaN(end) || end < start) return { isRange: true, start: 0, end: 0, invalid: true };
      // RFC 9110: clamp end to totalSize - 1 (eliminates AbyssCDN 416 bug!)
      if (end >= totalSize) end = totalSize - 1;
    } else {
      end = maxOpenSpan > 0 ? Math.min(totalSize - 1, start + maxOpenSpan - 1) : totalSize - 1;
    }
  } else {
    return { isRange: true, start: 0, end: 0, invalid: true };
  }
  return { isRange: true, start, end, invalid: false };
}

async function handleAbyssCdnProxy(request, payload) {
  const totalSize = Number(payload.sz || 0);
  if (!totalSize || totalSize <= 0) {
    return new Response('Bad HX payload', { status: 400, headers: CORS_HEADERS });
  }
  if (request.method === 'HEAD' && !request.headers.get('range')) {
    return new Response(null, {
      status: 200,
      headers: new Headers({
        ...CORS_HEADERS,
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(totalSize),
        'Cache-Control': 'no-store',
      }),
    });
  }
  const mode = payload.m === 'r2' ? 'r2' : 'chk';
  // Cap open-ended ranges in chunk mode to 32MB (16 chunks, well under CF Worker 50-subrequest limit)
  // In R2 mode, each part is ~459MB (only ~6 parts total), so open-ended can safely stream up to 256MB per 206
  const maxOpenSpan = mode === 'chk' ? 32 * 1024 * 1024 : 256 * 1024 * 1024;
  const parsed = parseHttpByteRange(request.headers.get('range'), totalSize, maxOpenSpan);
  if (parsed.invalid) {
    return new Response(null, {
      status: 416,
      headers: { ...CORS_HEADERS, 'Content-Range': `bytes */${totalSize}` },
    });
  }
  const { isRange, start, end } = parsed;
  const contentLength = end - start + 1;
  const status = isRange || contentLength < totalSize ? 206 : 200;

  const outHeaders = new Headers({
    ...CORS_HEADERS,
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(contentLength),
    'Cache-Control': 'no-store',
  });
  if (status === 206) {
    outHeaders.set('Content-Range', `bytes ${start}-${end}/${totalSize}`);
  }

  if (request.method === 'HEAD') {
    return new Response(null, { status, headers: outHeaders });
  }

  const upBaseHeaders = {
    'User-Agent': UA,
    Referer: 'https://abysscdn.com/',
  };

  // ---- MODE 1: Cloudflare R2 Direct CDN Parts (459MB/part, cf=HIT, AES-CTR only on first 64KB) ----
  if (mode === 'r2') {
    const baseUrl = String(payload.b || '');
    const partSize = Number(payload.ps || 0);
    const filename = String(payload.k || '');
    let baseHost = '';
    try {
      baseHost = new URL(baseUrl).hostname;
    } catch (_) {
      return new Response('Bad R2 URL', { status: 400, headers: CORS_HEADERS });
    }
    if (!partSize || !isAbyssCdnHost(baseHost)) {
      return new Response('R2 host not allowed', { status: 403, headers: CORS_HEADERS });
    }

    const startPart = Math.floor(start / partSize);
    const endPart = Math.floor(end / partSize);

    // Zero-copy fast path: start >= 65536 and within a single 459MB R2 part (99.9% of playback requests)
    if (start >= 65536 && startPart === endPart) {
      const partUrl = baseUrl + (startPart ? String(startPart) : '');
      const relStart = start - startPart * partSize;
      const relEnd = end - startPart * partSize;
      const upRes = await fetch(partUrl, {
        headers: { ...upBaseHeaders, Range: `bytes=${relStart}-${relEnd}` },
      });
      if (!upRes.ok) {
        return new Response('Upstream R2 error', { status: 502, headers: CORS_HEADERS });
      }
      return new Response(upRes.body, { status, headers: outHeaders });
    }

    // Build ordered segments: optional decrypted [0..65535] slice + raw R2 part slices
    const segments = [];
    let pos = start;
    if (pos < 65536) {
      const decEnd = Math.min(end, 65535);
      segments.push({ type: 'r2-head', start: pos, end: decEnd });
      pos = decEnd + 1;
    }
    while (pos <= end) {
      const pIdx = Math.floor(pos / partSize);
      const pStartByte = pIdx * partSize;
      const pEndByte = Math.min(totalSize - 1, pStartByte + partSize - 1);
      const segEnd = Math.min(end, pEndByte);
      segments.push({
        type: 'raw',
        url: baseUrl + (pIdx ? String(pIdx) : ''),
        relStart: pos - pStartByte,
        relEnd: segEnd - pStartByte,
      });
      pos = segEnd + 1;
    }

    const stream = new ReadableStream({
      async start(controller) {
        try {
          for (const seg of segments) {
            if (seg.type === 'r2-head') {
              const headLen = Math.min(65535, totalSize - 1);
              const r = await fetch(baseUrl, {
                headers: { ...upBaseHeaders, Range: `bytes=0-${headLen}` },
              });
              if (!r.ok) throw new Error('R2 head HTTP ' + r.status);
              const raw = new Uint8Array(await r.arrayBuffer());
              const dec = await abyssDecryptFirst64K(raw, filename);
              controller.enqueue(dec.subarray(seg.start, seg.end + 1));
            } else {
              const r = await fetch(seg.url, {
                headers: { ...upBaseHeaders, Range: `bytes=${seg.relStart}-${seg.relEnd}` },
              });
              if (!r.ok || !r.body) throw new Error('R2 part HTTP ' + r.status);
              const reader = r.body.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength) controller.enqueue(value);
              }
            }
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(stream, { status, headers: outHeaders });
  }

  // ---- MODE 2: Cloudflare Edge 2MB Chunks + Optional fristDatas (12-24MB CDN head) ----
  const dom = String(payload.d || '');
  const md5Id = payload.id;
  const resId = payload.r;
  const cs = Number(payload.cs || 2097152);
  const fdUrl = String(payload.fd || '');
  const fdSize = Number(payload.fds || 0);
  if (!isAbyssCdnHost(dom) || !md5Id || !resId || !cs) {
    return new Response('HX chunk host not allowed', { status: 403, headers: CORS_HEADERS });
  }
  let fdValid = false;
  let fdFilename = '';
  if (fdUrl && fdSize > 0) {
    try {
      const u = new URL(fdUrl);
      if (isAbyssCdnHost(u.hostname)) {
        fdValid = true;
        fdFilename = u.pathname.split('/').pop() || '';
      }
    } catch (_) {}
  }

  const buildChunkUrl = async (partIdx) => {
    const p = `/mp4/${md5Id}/${resId}/${totalSize}/${cs}/${partIdx}`;
    const enc = await abyssEncryptSoraPath(p, totalSize);
    return `https://${dom}/sora/${totalSize}/${enc}`;
  };

  // Fast path #1: entirely inside raw region of fristDatas (64KB .. fdSize-1) -> 1 subrequest zero-copy
  if (fdValid && start >= 65536 && end < fdSize) {
    const rFd = await fetch(fdUrl, {
      headers: { ...upBaseHeaders, Range: `bytes=${start}-${end}` },
    });
    if (rFd.ok && rFd.body) {
      return new Response(rFd.body, { status, headers: outHeaders });
    }
  }

  // Fast path #2: entirely inside a single 2MB chunk (matches ExoPlayer ParallelRangeDataSource!) -> 1 subrequest zero-copy
  const startPart = Math.floor(start / cs);
  const endPart = Math.floor(end / cs);
  if (startPart === endPart && (!fdValid || start >= fdSize)) {
    const chunkUrl = await buildChunkUrl(startPart);
    const relStart = start - startPart * cs;
    const relEnd = end - startPart * cs;
    const upRes = await fetch(chunkUrl, {
      headers: { ...upBaseHeaders, Range: `bytes=${relStart}-${relEnd}` },
    });
    if (!upRes.ok) {
      return new Response('Upstream HX chunk error', { status: 502, headers: CORS_HEADERS });
    }
    return new Response(upRes.body, { status, headers: outHeaders });
  }

  // Multi-chunk / fristDatas head streaming via ReadableStream
  const stream = new ReadableStream({
    async start(controller) {
      try {
        let pos = start;
        // Serve [pos .. min(end, fdSize-1)] from fristDatas CDN when available
        if (fdValid && pos < fdSize) {
          const fdEnd = Math.min(end, fdSize - 1);
          let fdOk = true;
          if (pos < 65536) {
            const headLen = Math.min(65535, fdSize - 1);
            const r = await fetch(fdUrl, {
              headers: { ...upBaseHeaders, Range: `bytes=0-${headLen}` },
            });
            if (r.ok) {
              const raw = new Uint8Array(await r.arrayBuffer());
              const dec = await abyssDecryptFirst64K(raw, fdFilename);
              const sliceEnd = Math.min(fdEnd, headLen);
              controller.enqueue(dec.subarray(pos, sliceEnd + 1));
              pos = sliceEnd + 1;
            } else {
              fdOk = false;
            }
          }
          if (fdOk && pos <= fdEnd) {
            const r = await fetch(fdUrl, {
              headers: { ...upBaseHeaders, Range: `bytes=${pos}-${fdEnd}` },
            });
            if (r.ok && r.body) {
              const reader = r.body.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength) controller.enqueue(value);
              }
              pos = fdEnd + 1;
            }
          }
        }

        // Serve remaining bytes via 2MB Cloudflare CDN chunks
        while (pos <= end) {
          const pIdx = Math.floor(pos / cs);
          const pStartByte = pIdx * cs;
          const pEndByte = Math.min(totalSize - 1, pStartByte + cs - 1);
          const segEnd = Math.min(end, pEndByte);
          const relStart = pos - pStartByte;
          const relEnd = segEnd - pStartByte;
          const chunkUrl = await buildChunkUrl(pIdx);
          const r = await fetch(chunkUrl, {
            headers: { ...upBaseHeaders, Range: `bytes=${relStart}-${relEnd}` },
          });
          if (!r.ok || !r.body) throw new Error('HX chunk HTTP ' + r.status);
          const reader = r.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength) controller.enqueue(value);
          }
          pos = segEnd + 1;
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(stream, { status, headers: outHeaders });
}

async function signProxyToken(payloadObj, secret) {
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64))
  );
  return payloadB64 + '.' + toBase64Url(sig.slice(0, 16));
}

async function verifyProxyToken(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expected = toBase64Url(
    new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64))
    ).slice(0, 16)
  );
  if (expected.length !== sigB64.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ sigB64.charCodeAt(i);
  }
  if (diff !== 0) return null;
  try {
    return JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
  } catch (_) {
    return null;
  }
}

// ============================================================
// Edge Caching Helpers (Cloudflare caches.default)
// ============================================================

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch (_) {
    return null;
  }
}

async function cachedJson(cacheKeyUrl, ttlSec, ctx, producer) {
  const cache = getEdgeCache();
  const req = new Request(cacheKeyUrl, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(req);
      if (hit) return await hit.json();
    } catch (_) {}
  }
  const value = await producer();
  if (cache && value != null) {
    const resp = new Response(JSON.stringify(value), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=' + ttlSec,
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cache.put(req, resp));
    } else {
      await cache.put(req, resp).catch(() => {});
    }
  }
  return value;
}

// ============================================================
// Portal Discovery & Session Bootstrap
// ============================================================

async function fetchPortalConfig(ctx) {
  return cachedJson('https://stp-cache.internal/portal-config-v1', 1800, ctx, async () => {
    try {
      const res = await fetch(PORTAL_URL, {
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8' },
      });
      if (!res.ok) throw new Error('portal ' + res.status);
      const html = await res.text();
      const mainMatch = html.match(/MAIN_URL\s*=\s*"([^"]+)"/);
      const proxiesMatch = html.match(/ACTIVE_PROXY_URLS\s*=\s*(\[[^\]]+\])/);
      const secretMatch = html.match(/PROXY_SECRET\s*=\s*"([^"]+)"/);

      const mainUrl =
        mainMatch && mainMatch[1]
          ? mainMatch[1].replace(/\\\//g, '/').replace(/\/+$/, '')
          : FALLBACK_MAIN_URL;
      let proxies = FALLBACK_PROXY_URLS.slice();
      if (proxiesMatch && proxiesMatch[1]) {
        try {
          const parsed = JSON.parse(proxiesMatch[1]);
          if (Array.isArray(parsed) && parsed.length) {
            proxies = parsed.map((u) => String(u).replace(/\/+$/, ''));
          }
        } catch (_) {}
      }
      const secret =
        secretMatch && secretMatch[1] ? secretMatch[1] : FALLBACK_PROXY_SECRET;
      return { mainUrl, proxies, secret };
    } catch (_) {
      return {
        mainUrl: FALLBACK_MAIN_URL,
        proxies: FALLBACK_PROXY_URLS.slice(),
        secret: FALLBACK_PROXY_SECRET,
      };
    }
  });
}

async function bootstrapSession(ctx) {
  return cachedJson('https://stp-cache.internal/site-session-v1', 3600, ctx, async () => {
    const cfg = await fetchPortalConfig(ctx);

    // 1. Try official anti-block proxy pool with SHA-256 handshake (works everywhere)
    const tokenTime = Date.now();
    const token = await sha256Hex(tokenTime + ':' + cfg.secret);
    for (const baseUrl of cfg.proxies) {
      try {
        const res = await fetch(
          `${baseUrl}/?stp_token=${encodeURIComponent(token)}&stp_time=${tokenTime}`,
          {
            headers: { 'User-Agent': UA, Referer: PORTAL_URL },
            redirect: 'manual',
          }
        );
        const authVal = extractCookieByName(res, 'stp_portal_auth');
        if (authVal) {
          return { baseUrl, cookie: 'stp_portal_auth=' + authVal };
        }
        if (res.status >= 200 && res.status < 300) {
          return { baseUrl, cookie: '' };
        }
      } catch (_) {}
    }

    // 2. Fallback to MAIN_URL directly
    return { baseUrl: cfg.mainUrl, cookie: '' };
  });
}

function safeAsciiUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    return encodeURI(decodeURI(s));
  } catch (_) {
    return s.replace(/[^\x20-\x7e]/g, (ch) => encodeURIComponent(ch));
  }
}

async function fetchSiteText(session, pathOrUrl, referer) {
  const rawUrl = /^https?:\/\//i.test(pathOrUrl)
    ? pathOrUrl
    : session.baseUrl + (pathOrUrl.startsWith('/') ? pathOrUrl : '/' + pathOrUrl);
  const url = safeAsciiUrl(rawUrl);
  const headers = {
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
    'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  };
  if (session.cookie) headers.Cookie = session.cookie;
  if (referer) headers.Referer = safeAsciiUrl(referer);
  const res = await fetch(url, { headers });
  if (!res.ok) return { ok: false, status: res.status, text: '' };
  return { ok: true, status: res.status, text: await res.text() };
}

// ============================================================
// HTML Parsers: Catalog, Detail, Watch / Episodes
// ============================================================

function resolvePosterUrl(rawUrl, baseUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const activeBase = (baseUrl || FALLBACK_IMG_BASE).replace(/\/+$/, '');
  if (/^https?:\/\//i.test(s)) {
    return s.replace(
      /^https?:\/\/(?:[a-z0-9-]+\.)?sieutamphim\.[a-z]{2,}\b/i,
      activeBase
    );
  }
  if (s.startsWith('//')) return 'https:' + s;
  return activeBase + (s.startsWith('/') ? s : '/' + s);
}

function extractSlugFromHref(href) {
  const m = String(href || '').match(/\/xem-phim\/([^/?#]+)\/?/i);
  return m ? decodeURIComponent(m[1]).replace(/\/+$/, '') : '';
}

function guessItemType(badge, slug, defaultType) {
  const b = foldVietnamese(badge || '');
  if (/\b\d+\s*\/\s*\d+\b|\btap\s*\d+/i.test(b)) return 'series';
  if (/\bmovie\b|\bphim le\b/i.test(b)) return 'movie';
  if (/\bphan\s*\d+|\bseason\s*\d+/i.test(foldVietnamese(slug || ''))) return 'series';
  if (/\bhd\b|\bfull\b/i.test(b) && !/\//.test(b)) return 'movie';
  return defaultType || 'movie';
}

function parseCatalogCards(html, baseUrl, defaultType) {
  const metas = [];
  const seen = new Set();
  const listStart = html.indexOf('<div class="list-movies">');
  const slice = listStart >= 0 ? html.slice(listStart) : html;
  const cardRe =
    /<div class="item">\s*<a href="([^"]*\/xem-phim\/[^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/div>/gi;
  let m;
  while ((m = cardRe.exec(slice)) !== null) {
    const slug = extractSlugFromHref(m[1]);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const body = m[2];
    const titleMatch = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const altMatch = body.match(/alt="([^"]+)"/i);
    const imgMatch = body.match(/data-src="([^"]+)"/i) || body.match(/src="([^"]+)"/i);
    const badgeMatch = body.match(/<div class="tag-content">([\s\S]*?)<\/div>/i);

    const name = stripTags((titleMatch && titleMatch[1]) || (altMatch && altMatch[1]) || slug);
    const badge = badgeMatch ? stripTags(badgeMatch[1]) : '';
    const poster = imgMatch ? resolvePosterUrl(imgMatch[1], baseUrl) : '';
    const type = guessItemType(badge, slug, defaultType);

    metas.push({
      id: 'stp:' + slug,
      type,
      name,
      poster,
      posterShape: 'poster',
      description: badge || undefined,
    });
  }
  return metas;
}

function parseDetailPage(html, slug, baseUrl) {
  const favMatch = html.match(/id="stp-btn-favorite"([\s\S]*?)>/i);
  const favAttrs = favMatch ? favMatch[1] : '';
  const getAttr = (attrName) => {
    const hit = favAttrs.match(new RegExp(attrName + '="([^"]*)"', 'i'));
    return hit ? decodeHtml(hit[1]) : '';
  };

  let title = getAttr('data-title');
  if (!title) {
    const og = html.match(/<meta property="og:title" content="([^"]+)"/i);
    title = og ? decodeHtml(og[1]) : slug.replace(/-/g, ' ');
  }

  let poster = resolvePosterUrl(getAttr('data-poster'), baseUrl);
  if (!poster) {
    const ogImg = html.match(/<meta property="og:image" content="([^"]+)"/i);
    poster = ogImg ? resolvePosterUrl(ogImg[1], baseUrl) : '';
  }

  const currentEp = getAttr('data-current-ep');
  let servers = [];
  const rawServers = getAttr('data-servers');
  if (rawServers) {
    try {
      const parsed = JSON.parse(rawServers);
      if (Array.isArray(parsed)) servers = parsed;
    } catch (_) {}
  }

  const watchMatch = html.match(/<div class="watch-movie">[\s\S]*?<a href="([^"]+)"/i);
  const watchPath = watchMatch ? watchMatch[1].replace(/^https?:\/\/[^/]+/i, '') : '';

  const ratingMatch = html.match(/class="stp-star-rating"[^>]*data-avg="([^"]+)"/i);
  const imdbRating = ratingMatch ? ratingMatch[1] : '';

  const tags = [];
  const tagSlugs = new Set();
  const tagRe = /<a href="[^"]*\/tu-khoa\/([^"/]+)\/" class="tag-name">([^<]+)<\/a>/gi;
  let tm;
  while ((tm = tagRe.exec(html)) !== null) {
    tagSlugs.add(tm[1].toLowerCase());
    tags.push(decodeHtml(tm[2]));
  }

  const descBlockMatch = html.match(/<div class="description-movie">([\s\S]*?)<\/div>/i);
  const descLines = (descBlockMatch ? descBlockMatch[1] : '')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((l) => decodeHtml(l).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let origTitle = '';
  let year = '';
  const plotParts = [];
  let inPlot = false;
  for (const line of descLines) {
    if (/^tựa gốc\s*:/i.test(line)) {
      origTitle = line.replace(/^tựa gốc\s*:/i, '').trim();
      const ym = origTitle.match(/\b((?:19|20)\d{2})\b/);
      if (ym) year = ym[1];
    } else if (/^nội dung phim\s*:/i.test(line)) {
      inPlot = true;
      const rest = line.replace(/^nội dung phim\s*:/i, '').trim();
      if (rest) plotParts.push(rest);
    } else if (inPlot) {
      plotParts.push(line);
    }
  }
  if (!year) {
    const yt = tags.find((t) => /^(?:19|20)\d{2}$/.test(t));
    if (yt) year = yt;
  }

  let audioLabel = '';
  if (tagSlugs.has('long-tieng') || tagSlugs.has('vietdub') || /lồng tiếng/i.test(title)) {
    audioLabel = 'Lồng Tiếng';
  } else if (tagSlugs.has('thuyet-minh') || tagSlugs.has('voice-over') || /thuyết minh/i.test(title)) {
    audioLabel = 'Thuyết Minh';
  } else if (tagSlugs.has('vietsub') || /vietsub|phụ đề/i.test(title)) {
    audioLabel = 'Vietsub';
  }

  const isSeries =
    tagSlugs.has('series') ||
    tagSlugs.has('phim-bo') ||
    (/^\d+$/.test(currentEp) && parseInt(currentEp, 10) > 1);

  const genres = tags
    .filter((t) => !/^(?:19|20)\d{2}$/.test(t) && !/phim mới|bản quyền|remux/i.test(t))
    .slice(0, 8);

  return {
    slug,
    title,
    origTitle,
    year,
    audioLabel,
    poster,
    imdbRating,
    genres,
    description: plotParts.length ? plotParts.join('\n') : descLines.slice(0, 6).join('\n'),
    currentEp,
    servers,
    watchPath,
    isSeries,
  };
}

function parseWatchPage(html) {
  const encMatch = html.match(/var\s+encodedUrl\s*=\s*"([^"]*)"/);
  const embedPhpPath = encMatch && encMatch[1] ? safeAtob(encMatch[1]) : '';

  const servers = [];
  const srvStart = html.indexOf('id="stp-server-dropdown-menu"');
  if (srvStart >= 0) {
    const srvBlock = html.slice(srvStart, srvStart + 6000);
    const srvRe =
      /<a href="([^"]+)"[^>]*class="server-dropdown-item[^"]*"[^>]*>[\s\S]*?<span class="server-item-name">([^<]+)<\/span>/gi;
    let sm;
    while ((sm = srvRe.exec(srvBlock)) !== null) {
      const path = sm[1].replace(/^https?:\/\/[^/]+/i, '');
      const name = stripTags(sm[2]);
      const codeMatch = path.match(/-([a-z0-9]+)-server\/?$/i);
      servers.push({
        code: codeMatch ? codeMatch[1].toLowerCase() : name.toLowerCase(),
        name,
        path,
      });
    }
  }

  const episodes = [];
  const epStart = html.indexOf('id="stp-list-episode"');
  if (epStart >= 0) {
    const epEnd = html.indexOf('<!-- END EPISODE', epStart);
    const epBlock = html.slice(epStart, epEnd > epStart ? epEnd : epStart + 180000);
    const epRe =
      /<a href="([^"]+)"[^>]*class="ep-card-item[^"]*"[^>]*data-ep="([^"]*)"[^>]*title="([^"]*)"/gi;
    let em;
    const seen = new Set();
    while ((em = epRe.exec(epBlock)) !== null) {
      const rawEp = decodeHtml(em[2]).trim();
      if (!rawEp || seen.has(rawEp)) continue;
      seen.add(rawEp);
      episodes.push({
        rawEp,
        title: decodeHtml(em[3]).trim() || 'Tập ' + rawEp,
        path: em[1].replace(/^https?:\/\/[^/]+/i, ''),
      });
    }
  }

  return { embedPhpPath, servers, episodes };
}

function mapEpisodesToVideos(slug, episodes) {
  const videos = [];
  const seen = new Set();
  const hasPositive = episodes.some((e) => /^\d+$/.test(e.rawEp) && parseInt(e.rawEp, 10) >= 1);
  let specialIdx = 1;

  for (const ep of episodes) {
    const raw = ep.rawEp;
    if (raw === '0' && hasPositive) continue;
    let season = 1;
    let episode = 0;
    if (/^\d+$/.test(raw)) {
      episode = parseInt(raw, 10);
      if (episode === 0) {
        season = 0;
        episode = specialIdx++;
      }
    } else if (/^full$/i.test(raw)) {
      season = 1;
      episode = 1;
    } else {
      season = 0;
      const digits = raw.match(/(\d+)/);
      episode = digits ? parseInt(digits[1], 10) : specialIdx++;
    }
    const key = season + ':' + episode;
    if (seen.has(key)) continue;
    seen.add(key);
    videos.push({
      id: `stp:${slug}:${season}:${episode}`,
      title: ep.title || 'Tập ' + raw,
      season,
      episode,
    });
  }
  videos.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return videos;
}

// ============================================================
// Stream Resolvers: embed.php -> AbyssCDN (HX) / LoadVid (LV)
// ============================================================

async function resolveEmbedPhp(session, embedPhpPath, watchUrl) {
  if (!embedPhpPath) return '';
  const r = await fetchSiteText(session, embedPhpPath, watchUrl);
  if (!r.ok || !r.text) return '';
  const m =
    r.text.match(/data-payload="([^"]+)"/i) ||
    r.text.match(/name="player-payload"\s+content="([^"]+)"/i);
  if (!m || !m[1]) return '';
  return decodeHtml(rot13(safeAtob(m[1]))).replace(
    /^https?:\/\/(?:short\.ink|short\.icu|abyssplayer\.com|player\.abyssplayer\.com|play\.abyssplayer\.com)\//i,
    'https://abysscdn.com/'
  );
}

async function resolveAbyssStreams(providerUrl, session, metaInfo, origin, secret) {
  const streams = [];
  try {
    const res = await fetch(providerUrl, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        Referer: session.baseUrl + '/',
      },
    });
    if (!res.ok) return streams;
    const html = await res.text();
    const dm = html.match(/datas\s*=\s*"([^"]+)"/);
    if (!dm || !dm[1]) return streams;

    const datas = JSON.parse(safeAtob(dm[1]));
    const media = JSON.parse(
      await abyssDecryptMedia(datas.media, `${datas.user_id}:${datas.slug}:${datas.md5_id}`)
    );
    const mp4 = media && media.mp4;
    if (!mp4 || !Array.isArray(mp4.sources)) return streams;

    const domains = Array.isArray(mp4.domains) ? mp4.domains : [];
    const fristDatas = Array.isArray(mp4.fristDatas) ? mp4.fristDatas : [];
    const findFristData = (src) =>
      fristDatas.find(
        (f) =>
          f &&
          f.url &&
          f.partSize &&
          Number(f.size) === Number(src.size) &&
          Number(f.res_id) === Number(src.res_id) &&
          (!f.codec || String(f.codec).toLowerCase() === String(src.codec || 'h264').toLowerCase())
      ) || null;
    const isR2Source = (src) =>
      Boolean(src && src.url && src.path && Number(src.partSize) > 0 && /^https?:\/\//i.test(src.url));

    const groupsByLabel = new Map();
    for (const s of mp4.sources) {
      if (!s || !s.size) continue;
      const lbl = String(s.label || 'HD');
      const qNum = parseInt(lbl, 10);
      if (!isNaN(qNum) && qNum < 720) continue; // Only 720p and above
      if (!groupsByLabel.has(lbl)) groupsByLabel.set(lbl, []);
      groupsByLabel.get(lbl).push(s);
    }

    const sortedLabels = [...groupsByLabel.keys()].sort(
      (a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0)
    );

    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    const tokenExp = Date.now() + 12 * 3600 * 1000;

    for (const lbl of sortedLabels) {
      let list = groupsByLabel.get(lbl) || [];
      const nonAv1 = list.filter((x) => String(x.codec || '').toLowerCase() !== 'av1');
      if (nonAv1.length) list = nonAv1;
      const active = list.filter((x) => x.status);
      if (active.length) list = active;

      // Official AbyssCDN priority: R2 CDN (url+path) > fristDatas CDN > smaller size
      list = list.slice().sort((a, b) => {
        const ra = isR2Source(a) ? 2 : findFristData(a) ? 1 : 0;
        const rb = isR2Source(b) ? 2 : findFristData(b) ? 1 : 0;
        if (rb !== ra) return rb - ra;
        return Number(a.size || 0) - Number(b.size || 0);
      });

      const seenSub = new Set();
      const cands = [];
      for (const src of list) {
        const hasR2 = isR2Source(src);
        const dom = domains.find((d) => src.sub && d.includes(src.sub)) || domains[0];
        if (!hasR2 && !dom) continue;
        const key = (hasR2 ? src.path : src.sub || dom) + ':' + src.res_id + ':' + src.size;
        if (seenSub.has(key)) continue;
        seenSub.add(key);

        const fd = findFristData(src);
        let finalUrl = '';
        let viaCdn = false;
        let isR2 = false;
        let localProxyHint = null;

        if (hasR2) {
          const baseUrl = String(src.url).replace(/\/+$/, '') + '/' + String(src.path).replace(/^\/+/, '');
          const filename = String(src.path).split('/').pop() || '';
          localProxyHint = {
            enabled: true,
            mode: 'abyss-cdn',
            abyssType: 'r2',
            totalSize: Number(src.size),
            partSize: Number(src.partSize),
            baseUrl,
            headDecryptKey: filename,
            contentType: 'video/mp4',
            headers: {
              'User-Agent': UA,
              Referer: 'https://abysscdn.com/',
            },
          };
          isR2 = true;
          if (origin && secret) {
            const tok = await signProxyToken(
              { m: 'r2', b: baseUrl, ps: Number(src.partSize), sz: Number(src.size), k: filename, exp: tokenExp },
              secret
            );
            finalUrl = `${origin}/hx/${tok}.mp4`;
            viaCdn = true;
          }
        } else if (dom) {
          localProxyHint = {
            enabled: true,
            mode: 'abyss-cdn',
            abyssType: 'chunk',
            totalSize: Number(src.size),
            partSize: 2097152,
            baseUrl: `https://${dom}`,
            abyssMd5Id: String(datas.md5_id),
            abyssResId: Number(src.res_id),
            contentType: 'video/mp4',
            headers: {
              'User-Agent': UA,
              Referer: 'https://abysscdn.com/',
            },
          };
          if (fd) {
            localProxyHint.firstDataUrl = fd.url;
            localProxyHint.firstDataSize = Number(fd.partSize);
          }
          if (origin && secret) {
            const payload = {
              m: 'chk',
              d: dom,
              id: datas.md5_id,
              r: src.res_id,
              sz: Number(src.size),
              cs: 2097152,
              exp: tokenExp,
            };
            if (fd) {
              payload.fd = fd.url;
              payload.fds = Number(fd.partSize);
            }
            const tok = await signProxyToken(payload, secret);
            finalUrl = `${origin}/hx/${tok}.mp4`;
            viaCdn = true;
          }
        }

        if (!finalUrl && dom) {
          const urlPath = `/mp4/${datas.md5_id}/${src.res_id}/${src.size}?v=${datas.slug}`;
          const enc = await abyssEncryptSoraPath(urlPath, src.size);
          finalUrl = `https://${dom}/sora/${src.size}/${enc}`;
        }
        if (!finalUrl) continue;

        cands.push({ src, finalUrl, viaCdn, isR2, localProxyHint });
        // R2 CDN is globally cached & reliable -> 1 stream is enough; non-R2 keeps up to 2 mirrors
        if (isR2 || cands.length >= 2) break;
      }

      const hasMulti = cands.length > 1;
      for (let idx = 0; idx < cands.length; idx++) {
        const { src, finalUrl, viaCdn, isR2, localProxyHint } = cands[idx];
        const qual = String(src.label || 'HD');
        const codecTag = String(src.codec || 'h264').toUpperCase();
        const sizeStr = formatBytes(src.size);
        const mirrorTag = hasMulti ? ` #${idx + 1}` : '';
        const cdnBadge = isR2 ? ' ⚡' : '';

        streams.push({
          name: `Nothing-P • STP\n${qual}${cdnBadge}${mirrorTag}`,
          title: `${metaInfo.displayTitle}\nHX Server${isR2 ? ' ⚡ CDN' : ''}${mirrorTag} • MP4 ${codecTag}${sizeStr ? ' • ' + sizeStr : ''}${audioTag}`,
          url: finalUrl,
          behaviorHints: viaCdn
            ? {
                notWebReady: false,
                bingeGroup: `stp-${metaInfo.slug}-hx-${qual}`,
                localProxy: localProxyHint || {
                  enabled: false,
                },
              }
            : {
                notWebReady: true,
                bingeGroup: `stp-${metaInfo.slug}-hx-${qual}`,
                proxyHeaders: {
                  request: {
                    'User-Agent': UA,
                    Referer: 'https://abysscdn.com/',
                  },
                },
                localProxy: localProxyHint || {
                  enabled: false,
                },
              },
        });
      }
    }
  } catch (_) {}
  return streams;
}

async function fetchLoadVidM3u8(videoHash) {
  const playUrl = `https://cdn.loadvid.com/videos/play/${encodeURIComponent(videoHash)}?autoplay=1`;
  const res = await fetch(playUrl, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      Referer: FALLBACK_MAIN_URL + '/',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const directUrlMatch = html.match(/videoUrl:\s*'([^']+)'/);
  if (directUrlMatch && directUrlMatch[1] && /\.m3u8/i.test(directUrlMatch[1])) {
    const r = await fetch(directUrlMatch[1], {
      headers: { 'User-Agent': UA, Referer: 'https://cdn.loadvid.com/' },
    });
    if (r.ok) {
      const text = await r.text();
      if (text.includes('#EXTM3U')) return text;
    }
  }
  const csrfMatch = html.match(/name="csrf-token"\s+content="([^"]+)"/i);
  const tokenMatch = html.match(/videoToken:\s*'([^']+)'/);
  const hashMatch = html.match(/videoHash:\s*'([^']+)'/);
  if (!csrfMatch || !tokenMatch || !hashMatch) return null;

  const cookiePairs = [];
  for (const name of ['XSRF-TOKEN', 'prisave_session', 'loadvid_session']) {
    const v = extractCookieByName(res, name);
    if (v) cookiePairs.push(`${name}=${v}`);
  }

  const r2 = await fetch('https://cdn.loadvid.com/videos/resolve-token', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      'X-CSRF-TOKEN': csrfMatch[1],
      Accept: 'application/vnd.apple.mpegurl,*/*',
      Origin: 'https://cdn.loadvid.com',
      Referer: playUrl,
      Cookie: cookiePairs.join('; '),
    },
    body: JSON.stringify({ token: tokenMatch[1], hash: hashMatch[1] }),
  });
  if (!r2.ok) return null;
  const m3u8 = await r2.text();
  return m3u8 && m3u8.includes('#EXTM3U') ? m3u8 : null;
}

async function resolveOkRuStreams(providerUrl, metaInfo) {
  const streams = [];
  try {
    const res = await fetch(providerUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8' },
    });
    if (!res.ok) return streams;
    const html = await res.text();
    const dm = html.match(/data-options="([^"]+)"/i);
    if (!dm || !dm[1]) return streams;
    const opts = JSON.parse(decodeHtml(dm[1]));
    const rawMeta = opts?.flashvars?.metadata;
    const meta =
      typeof rawMeta === 'string'
        ? JSON.parse(rawMeta)
        : rawMeta && typeof rawMeta === 'object'
          ? rawMeta
          : null;
    const hlsUrl = meta?.ondemandHls || meta?.hlsManifestUrl || '';
    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    if (hlsUrl) {
      streams.push({
        name: 'Nothing-P • STP\nOK HLS',
        title: `${metaInfo.displayTitle}\nOK Server • HLS${audioTag}`,
        url: hlsUrl,
        behaviorHints: {
          notWebReady: false,
          bingeGroup: `stp-${metaInfo.slug}-ok`,
          proxyHeaders: { request: { 'User-Agent': UA, Referer: 'https://ok.ru/' } },
        },
      });
    }
  } catch (_) {}
  return streams;
}

async function resolveGanJingStreams(providerUrl, metaInfo) {
  const streams = [];
  try {
    const res = await fetch(providerUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8' },
    });
    if (!res.ok) return streams;
    const html = await res.text();
    const m = html.match(/https?:\/\/[^"'\s\\<>]+master\.m3u8[^"'\s\\<>]*/i);
    if (!m || !m[0]) return streams;
    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    streams.push({
      name: 'Nothing-P • STP\nGJ HLS',
      title: `${metaInfo.displayTitle}\nGJ Server • HLS${audioTag}`,
      url: m[0],
      behaviorHints: {
        notWebReady: false,
        bingeGroup: `stp-${metaInfo.slug}-gj`,
        proxyHeaders: { request: { 'User-Agent': UA, Referer: 'https://www.ganjingworld.com/' } },
      },
    });
  } catch (_) {}
  return streams;
}

async function resolveNguonCStreams(providerUrl, metaInfo) {
  const streams = [];
  try {
    const cleanUrl = String(providerUrl || '').replace(/[?&]autoplay=1\b/i, '');
    const m = cleanUrl.match(/^(https?:\/\/[^/]+)\//i);
    if (!m) return streams;
    const ncOrigin = m[1];
    const safariUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const res = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'User-Agent': safariUa,
        'Content-Type': 'application/json',
        Accept: '*/*',
        Origin: ncOrigin,
        Referer: cleanUrl,
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({
        action: 'bootstrap',
        referrer: FALLBACK_MAIN_URL + '/',
        frame_origins: [FALLBACK_MAIN_URL],
        request_grant: true,
        playlist_format: 'hls',
        pretty_url: true,
        path_chunks: true,
        bootstrap_format: 'json',
      }),
    });
    if (!res.ok) return streams;
    const data = await res.json();
    const playlistUrl = data?.preissued?.playlist;
    if (!playlistUrl) return streams;

    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    streams.push({
      name: 'Nothing-P • STP\nNC HLS',
      title: `${metaInfo.displayTitle}\nNC Server • HLS${audioTag}`,
      url: playlistUrl,
      behaviorHints: {
        notWebReady: false,
        bingeGroup: `stp-${metaInfo.slug}-nc`,
        proxyHeaders: {
          request: {
            'User-Agent': safariUa,
            Referer: ncOrigin + '/',
          },
        },
      },
    });
  } catch (_) {}
  return streams;
}

async function resolveF4Stream(providerUrl, session, metaInfo) {
  const streams = [];
  try {
    const embedUrl = String(providerUrl || '').trim();
    if (!embedUrl) return streams;
    const safariUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const refBase = (session && session.baseUrl ? session.baseUrl : FALLBACK_MAIN_URL) + '/';

    const r1 = await fetch(embedUrl, {
      headers: {
        'User-Agent': safariUa,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        Referer: refBase,
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    if (!r1.ok) return streams;
    const finalEmbedUrl = r1.url && /^https?:\/\//i.test(r1.url) ? r1.url : embedUrl;
    const om = finalEmbedUrl.match(/^(https?:\/\/[^/]+)/i);
    if (!om) return streams;
    const f4sOrigin = om[1];

    const html = await r1.text();
    let apiPath = '';
    const apiMatch = html.match(/data-api="([^"]+)"/i);
    if (apiMatch && apiMatch[1]) {
      apiPath = decodeHtml(apiMatch[1]);
    } else {
      const vidMatch = html.match(/data-video-id="([^"]+)"/i);
      if (vidMatch && vidMatch[1]) apiPath = '/api/play/' + vidMatch[1];
    }
    if (!apiPath) return streams;

    const sep = apiPath.indexOf('?') === -1 ? '?' : '&';
    const baseApi = /^https?:\/\//i.test(apiPath) ? apiPath : f4sOrigin + apiPath;
    const apiUrl = `${baseApi}${sep}ab=0&ad=1&n=1&sb=1&r=${encodeURIComponent(refBase)}`;

    const apiHeaders = {
      'User-Agent': safariUa,
      Accept: 'application/json',
      Referer: finalEmbedUrl,
      Origin: f4sOrigin,
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'same-origin',
    };
    const sc = r1.headers.get('set-cookie');
    if (sc) apiHeaders.Cookie = sc.split(';')[0];

    const r2 = await fetch(apiUrl, { headers: apiHeaders });
    if (!r2.ok) return streams;
    const data = await r2.json();
    const rawStream = data && (data.src || data.url);
    if (!rawStream) return streams;
    const streamUrl = /^https?:\/\//i.test(rawStream) ? rawStream : f4sOrigin + rawStream;
    const isFile = data.type === 'file' || /\.mp4(?:$|\?)/i.test(streamUrl);
    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';

    streams.push({
      name: `Nothing-P • STP\n${isFile ? 'FS MP4' : 'FS HLS'}`,
      title: `${metaInfo.displayTitle}\nFS / F4S Server • ${isFile ? 'MP4' : 'HLS'}${audioTag}`,
      url: streamUrl,
      behaviorHints: {
        notWebReady: isFile,
        bingeGroup: `stp-${metaInfo.slug}-fs`,
        proxyHeaders: {
          request: {
            'User-Agent': safariUa,
            Referer: f4sOrigin + '/',
          },
        },
      },
    });
  } catch (_) {}
  return streams;
}

async function resolveBloggerStreams(providerUrl, metaInfo, origin, secret) {
  const streams = [];
  try {
    const cleanUrl = String(providerUrl || '').replace(/[?&]autoplay=1\b/i, '');
    const res = await fetch(cleanUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8' },
    });
    if (!res.ok) return streams;
    const sc = res.headers.get('set-cookie') || '';
    const cookie = sc ? sc.split(';')[0] : '';
    const rawHtml = await res.text();
    const decoded = rawHtml
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\\//g, '/')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"');
    const urlMatches = decoded.match(/https:\/\/[a-z0-9.-]+\.googlevideo\.com\/videoplayback\?[^"'\s<>\\\]]+/gi) || [];
    const byItag = new Map();
    for (const u of urlMatches) {
      const im = u.match(/[?&]itag=(\d+)/);
      if (!im) continue; // skip SABR URLs without itag
      const itag = parseInt(im[1], 10);
      if (itag !== 22 && itag !== 37) continue; // Only 720p (22) & 1080p (37)
      if (!byItag.has(itag)) byItag.set(itag, u);
    }
    const order = [37, 22];
    const itags = [...byItag.keys()].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    for (const itag of itags.slice(0, 2)) {
      const qLabel = itag === 37 ? '1080p' : '720p';
      const tok = await signProxyToken(
        {
          u: byItag.get(itag),
          r: 'https://www.blogger.com/',
          c: cookie || undefined,
          exp: Date.now() + 5 * 3600 * 1000,
        },
        secret
      );
      streams.push({
        name: `Nothing-P • STP\nBG ${qLabel}`,
        title: `${metaInfo.displayTitle}\nBG Server • ${qLabel} MP4${audioTag}`,
        url: `${origin}/p/${tok}.mp4`,
        behaviorHints: {
          notWebReady: false,
          bingeGroup: `stp-${metaInfo.slug}-bg-${qLabel}`,
        },
      });
    }
  } catch (_) {}
  return streams;
}

async function resolveVkStreams(providerUrl, metaInfo, origin, secret) {
  const streams = [];
  try {
    const cleanUrl = decodeHtml(String(providerUrl || ''));
    const oidM = cleanUrl.match(/[?&]oid=(-?\d+)/i);
    const idM = cleanUrl.match(/[?&]id=(\d+)/i);
    if (!oidM || !idM) return streams;
    const vidKey = `${oidM[1]}_${idM[1]}`;
    const res = await fetch('https://vk.com/al_video.php?act=show', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `https://vk.com/video${vidKey}`,
      },
      body: `act=show&al=1&autoplay=0&video=${encodeURIComponent(vidKey)}`,
    });
    if (!res.ok) return streams;
    const text = await res.text();
    const unesc = (u) => u.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const hlsM = text.match(/"hls(?:_ondemand)?"\s*:\s*"(https?:[^"]+)"/i);
    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    if (hlsM && hlsM[1]) {
      const hlsUrl = unesc(hlsM[1]);
      let finalUrl = hlsUrl;
      if (origin && secret && /\.okcdn\.ru\//i.test(hlsUrl)) {
        const tok = await signProxyToken(
          { u: hlsUrl, r: 'https://vk.com/', exp: Date.now() + 4 * 3600 * 1000 },
          secret
        );
        finalUrl = `${origin}/vs/${tok}.m3u8`;
      }
      streams.push({
        name: 'Nothing-P • STP\nVK HLS',
        title: `${metaInfo.displayTitle}\nVK Server • HLS${audioTag}`,
        url: finalUrl,
        behaviorHints: {
          notWebReady: false,
          bingeGroup: `stp-${metaInfo.slug}-vk`,
          ...(finalUrl === hlsUrl
            ? { proxyHeaders: { request: { 'User-Agent': UA, Referer: 'https://vk.com/' } } }
            : {}),
        },
      });
      return streams;
    }
    const mp4Re = /"(?:url|mp4_)(\d+)"\s*:\s*"(https?:[^"]+)"/gi;
    let m;
    const mp4s = [];
    while ((m = mp4Re.exec(text)) !== null) {
      const q = parseInt(m[1], 10);
      if (q >= 720) mp4s.push({ q, u: unesc(m[2]) });
    }
    mp4s.sort((a, b) => b.q - a.q);
    if (mp4s.length) {
      const best = mp4s[0];
      streams.push({
        name: `Nothing-P • STP\nVK ${best.q}p`,
        title: `${metaInfo.displayTitle}\nVK Server • ${best.q}p MP4${audioTag}`,
        url: best.u,
        behaviorHints: {
          notWebReady: true,
          bingeGroup: `stp-${metaInfo.slug}-vk`,
          proxyHeaders: { request: { 'User-Agent': UA, Referer: 'https://vk.com/' } },
        },
      });
    }
  } catch (_) {}
  return streams;
}

async function resolveGoogleDriveStreams(providerUrl, metaInfo) {
  const streams = [];
  try {
    const cleanUrl = String(providerUrl || '');
    const idM =
      cleanUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
      cleanUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
    if (!idM || !idM[1]) return streams;
    const fileId = idM[1];
    let dlUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;

    try {
      const probe = await fetch(dlUrl, {
        headers: { 'User-Agent': UA, Range: 'bytes=0-63' },
      });
      const ct = (probe.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        const html = await probe.text();
        const uuidM = html.match(/name="uuid"\s+value="([^"]+)"/i);
        if (uuidM && uuidM[1]) {
          dlUrl += '&uuid=' + encodeURIComponent(uuidM[1]);
        } else if (/quota\s+exceeded|too\s+many\s+users/i.test(html)) {
          return streams;
        }
      }
    } catch (_) {}

    const audioTag = metaInfo.audioLabel ? ' • ' + metaInfo.audioLabel : '';
    streams.push({
      name: 'Nothing-P • STP\nGR Direct',
      title: `${metaInfo.displayTitle}\nGR Server • Google Drive${audioTag}`,
      url: dlUrl,
      behaviorHints: {
        notWebReady: true,
        bingeGroup: `stp-${metaInfo.slug}-gr`,
        proxyHeaders: { request: { 'User-Agent': UA } },
        localProxy: { enabled: false },
      },
    });
  } catch (_) {}
  return streams;
}

// Streaming zero-RAM PNG/fake-header -> MPEG-TS TransformStream (detects 0x47 at +0/+188/+376)
function createPngToTsTransform() {
  let stripped = false;
  let pending = new Uint8Array(0);
  return new TransformStream({
    transform(chunk, controller) {
      if (stripped) {
        controller.enqueue(chunk);
        return;
      }
      const merged = new Uint8Array(pending.length + chunk.length);
      merged.set(pending, 0);
      merged.set(chunk, pending.length);
      if (merged.length < 4096) {
        pending = merged;
        return;
      }
      let off = 0;
      const limit = Math.min(merged.length - 377, 4096);
      for (let i = 0; i <= limit; i++) {
        if (merged[i] === 0x47 && merged[i + 188] === 0x47 && merged[i + 376] === 0x47) {
          off = i;
          break;
        }
      }
      stripped = true;
      pending = new Uint8Array(0);
      controller.enqueue(off > 0 ? merged.subarray(off) : merged);
    },
    flush(controller) {
      if (pending.length > 0) {
        let off = 0;
        const limit = Math.min(pending.length - 377, 4096);
        for (let i = 0; i <= limit; i++) {
          if (pending[i] === 0x47 && pending[i + 188] === 0x47 && pending[i + 376] === 0x47) {
            off = i;
            break;
          }
        }
        controller.enqueue(off > 0 ? pending.subarray(off) : pending);
      }
    },
  });
}

// ============================================================
// Cross-Addon TMDB / IMDb Resolution with Identity Hard-Gate
// ============================================================

async function resolveExternalMetadata(prefix, extId, mediaType, env, ctx) {
  const tmdbKey = (env && env.TMDB_KEY) || DEFAULT_TMDB_KEY;
  const cacheKey = `https://stp-cache.internal/extmeta/${prefix}/${mediaType}/${encodeURIComponent(extId)}`;

  return cachedJson(cacheKey, 12 * 3600, ctx, async () => {
    if (prefix === 'tmdb') {
      const ep = mediaType === 'series' ? 'tv' : 'movie';
      const r = await fetch(
        `https://api.themoviedb.org/3/${ep}/${encodeURIComponent(extId)}?api_key=${encodeURIComponent(tmdbKey)}&language=vi-VN`,
        { headers: { 'User-Agent': UA } }
      );
      if (!r.ok) return null;
      const d = await r.json();
      return {
        title: d.title || d.name || '',
        origTitle: d.original_title || d.original_name || '',
        year: (d.release_date || d.first_air_date || '').slice(0, 4),
        mediaType,
      };
    }

    // IMDb -> TMDB find -> Cinemeta fallback
    try {
      const r = await fetch(
        `https://api.themoviedb.org/3/find/${encodeURIComponent(extId)}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id&language=vi-VN`,
        { headers: { 'User-Agent': UA } }
      );
      if (r.ok) {
        const d = await r.json();
        const arr =
          mediaType === 'series'
            ? d.tv_results?.length ? d.tv_results : d.movie_results
            : d.movie_results?.length ? d.movie_results : d.tv_results;
        if (arr && arr.length) {
          const hit = arr[0];
          return {
            title: hit.title || hit.name || '',
            origTitle: hit.original_title || hit.original_name || '',
            year: (hit.release_date || hit.first_air_date || '').slice(0, 4),
            mediaType,
          };
        }
      }
    } catch (_) {}

    try {
      const cmType = mediaType === 'series' ? 'series' : 'movie';
      const r = await fetch(
        `https://v3-cinemeta.strem.io/meta/${cmType}/${encodeURIComponent(extId)}.json`,
        { headers: { 'User-Agent': UA } }
      );
      if (r.ok) {
        const d = await r.json();
        const m = d && d.meta;
        if (m && m.name) {
          const ym = String(m.releaseInfo || m.year || '').match(/(19|20)\d{2}/);
          return { title: m.name, origTitle: m.name, year: ym ? ym[0] : '', mediaType };
        }
      }
    } catch (_) {}
    return null;
  });
}

async function searchSiteCandidates(session, query) {
  const results = [];
  const seen = new Set();
  const q = String(query || '').trim();
  if (!q) return results;

  try {
    const r = await fetchSiteText(
      session,
      '/wp-admin/admin-ajax.php?action=stp_live_search&keyword=' + encodeURIComponent(q),
      session.baseUrl + '/'
    );
    if (r.ok && r.text) {
      const json = JSON.parse(r.text);
      const list = json?.data?.results || [];
      for (const item of list) {
        const slug = extractSlugFromHref(item.url || '');
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        results.push({
          slug,
          title: decodeHtml(item.clean_title || item.title || ''),
          status: decodeHtml(item.status || ''),
          poster: resolvePosterUrl(item.thumb || '', session.baseUrl),
        });
      }
    }
  } catch (_) {}

  if (results.length < 3) {
    try {
      const r = await fetchSiteText(session, '/?s=' + encodeURIComponent(q), session.baseUrl + '/');
      if (r.ok && r.text) {
        for (const card of parseCatalogCards(r.text, session.baseUrl, 'movie')) {
          const slug = card.id.replace(/^stp:/, '');
          if (seen.has(slug)) continue;
          seen.add(slug);
          results.push({ slug, title: card.name, status: card.description || '', poster: card.poster });
        }
      }
    } catch (_) {}
  }
  return results;
}

function scoreCandidate(cand, metaQuery, seasonNum) {
  const candNorm = normalizeMatchText(cand.title + ' ' + cand.slug.replace(/-/g, ' '));
  const qNorms = [normalizeMatchText(metaQuery.title), normalizeMatchText(metaQuery.origTitle)].filter(Boolean);
  if (!candNorm || !qNorms.length) return 0;

  let bestTokenScore = 0;
  for (const qn of qNorms) {
    if (candNorm === qn) {
      bestTokenScore = Math.max(bestTokenScore, 100);
      continue;
    }
    if (candNorm.includes(qn) || qn.includes(candNorm)) {
      bestTokenScore = Math.max(bestTokenScore, 80);
    }
    const qTokens = qn.split(' ').filter((t) => t.length >= 2);
    if (qTokens.length) {
      const matched = qTokens.filter((t) => candNorm.includes(t)).length;
      const ratio = matched / qTokens.length;
      if (ratio >= 0.6) bestTokenScore = Math.max(bestTokenScore, Math.round(ratio * 75));
    }
  }
  if (bestTokenScore < 50) return 0;

  let score = bestTokenScore;
  const isSeriesCand = guessItemType(cand.status, cand.slug, 'movie') === 'series';
  score += (metaQuery.mediaType === 'series') === isSeriesCand ? 15 : -20;

  if (metaQuery.mediaType === 'series' && seasonNum > 1) {
    const pMatch = foldVietnamese(cand.title).match(/(?:phan|season|mua)\s*(\d+)/i);
    if (pMatch && parseInt(pMatch[1], 10) === seasonNum) score += 25;
    else if (pMatch && parseInt(pMatch[1], 10) !== seasonNum) score -= 35;
  }
  return score;
}

async function resolveExternalToSlug(session, metaQuery, seasonNum) {
  const queries = [];
  if (metaQuery.title) {
    if (metaQuery.mediaType === 'series' && seasonNum > 1) {
      queries.push(`${metaQuery.title} Phần ${seasonNum}`);
    }
    queries.push(metaQuery.title);
  }
  if (metaQuery.origTitle && metaQuery.origTitle !== metaQuery.title) {
    queries.push(metaQuery.origTitle);
  }

  const allCands = [];
  const seen = new Set();
  for (const q of queries) {
    for (const c of await searchSiteCandidates(session, q)) {
      if (!seen.has(c.slug)) {
        seen.add(c.slug);
        allCands.push(c);
      }
    }
    if (allCands.length >= 6) break;
  }

  let best = null;
  let bestScore = 0;
  for (const c of allCands) {
    const sc = scoreCandidate(c, metaQuery, seasonNum);
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  if (!best || bestScore < 60) return null;

  if (metaQuery.year) {
    const dRes = await fetchSiteText(
      session,
      `/xem-phim/${encodeURIComponent(best.slug)}/`,
      session.baseUrl + '/'
    );
    if (dRes.ok && dRes.text) {
      const detail = parseDetailPage(dRes.text, best.slug, session.baseUrl);
      if (detail.year && metaQuery.mediaType === 'movie') {
        const diff = Math.abs(parseInt(detail.year, 10) - parseInt(metaQuery.year, 10));
        if (diff > 2) return null;
      }
      return { slug: best.slug, detail };
    }
  }
  return { slug: best.slug, detail: null };
}

// ============================================================
// Stremio Route Handlers
// ============================================================

async function handleCatalog(type, catalogId, extra, ctx) {
  const session = await bootstrapSession(ctx);
  const search = extra.search ? String(extra.search).trim() : '';
  const skip = parseInt(extra.skip || '0', 10) || 0;
  const page = Math.floor(skip / PAGE_SIZE) + 1;
  const defaultType = type === 'series' ? 'series' : 'movie';

  if (search) {
    const searchPath =
      page > 1
        ? `/page/${page}/?s=${encodeURIComponent(search)}`
        : `/?s=${encodeURIComponent(search)}`;
    const r = await fetchSiteText(session, searchPath, session.baseUrl + '/');
    if (r.ok && r.text) {
      const cards = parseCatalogCards(r.text, session.baseUrl, defaultType);
      if (cards.length) return { metas: cards };
    }
    if (page === 1) {
      const list = await searchSiteCandidates(session, search);
      return {
        metas: list.map((it) => ({
          id: 'stp:' + it.slug,
          type: guessItemType(it.status, it.slug, defaultType),
          name: it.title,
          poster: it.poster,
          posterShape: 'poster',
          description: it.status || undefined,
        })),
      };
    }
    return { metas: [] };
  }

  const basePath = CATALOG_PATHS[catalogId] || CATALOG_PATHS.stp_movies;
  const pagePath = page > 1 ? `${basePath}page/${page}/` : basePath;
  const cacheKey = `https://stp-cache.internal/cat-v3/${catalogId}/p${page}`;

  return cachedJson(cacheKey, 600, ctx, async () => {
    const r = await fetchSiteText(session, pagePath, session.baseUrl + '/');
    if (!r.ok || !r.text) return { metas: [] };
    return { metas: parseCatalogCards(r.text, session.baseUrl, defaultType) };
  });
}

async function handleMeta(type, id, ctx) {
  const parts = String(id || '').split(':');
  const slug = parts[0].toLowerCase() === 'stp' ? parts[1] : parts[0];
  if (!slug) return { meta: null };

  const cacheKey = `https://stp-cache.internal/meta-v3/${encodeURIComponent(slug)}`;
  return cachedJson(cacheKey, 1800, ctx, async () => {
    const session = await bootstrapSession(ctx);
    const detailPath = `/xem-phim/${encodeURIComponent(slug)}/`;
    const dRes = await fetchSiteText(session, detailPath, session.baseUrl + '/');
    if (!dRes.ok || !dRes.text) return { meta: null };

    const detail = parseDetailPage(dRes.text, slug, session.baseUrl);
    const metaType = detail.isSeries ? 'series' : type === 'series' ? 'series' : 'movie';
    const meta = {
      id: 'stp:' + slug,
      type: metaType,
      name: detail.title,
      poster: detail.poster,
      background: detail.poster,
      posterShape: 'poster',
      description: detail.description,
      releaseInfo: detail.year || undefined,
      imdbRating: detail.imdbRating || undefined,
      genres: detail.genres.length ? detail.genres : undefined,
    };

    if (metaType === 'series') {
      const watchPath = detail.watchPath || `${detailPath}tap-1-${detail.servers[0] || 'hx'}-server`;
      const wRes = await fetchSiteText(session, watchPath, session.baseUrl + detailPath);
      if (wRes.ok && wRes.text) {
        const parsedWatch = parseWatchPage(wRes.text);
        if (parsedWatch.episodes.length) {
          meta.videos = mapEpisodesToVideos(slug, parsedWatch.episodes);
        }
      }
      if ((!meta.videos || !meta.videos.length) && /^\d+$/.test(detail.currentEp)) {
        const total = parseInt(detail.currentEp, 10);
        meta.videos = Array.from({ length: total }, (_, idx) => ({
          id: `stp:${slug}:1:${idx + 1}`,
          title: `Tập ${idx + 1}`,
          season: 1,
          episode: idx + 1,
        }));
      }
    }
    return { meta };
  });
}

async function handleStream(type, id, origin, env, ctx) {
  const session = await bootstrapSession(ctx);
  const isSeries = type === 'series' || type === 'tv';
  const stremioType = isSeries ? 'series' : 'movie';
  const parts = String(id || '').split(':');
  const prefix = (parts[0] || '').toLowerCase();

  let slug = '';
  let seasonNum = 1;
  let episodeNum = 1;
  let preloadedDetail = null;

  if (prefix === 'stp') {
    slug = (parts[1] || '').trim();
    if (isSeries) {
      seasonNum = parseInt(parts[2] || '1', 10);
      episodeNum = parseInt(parts[3] || '1', 10) || 1;
    }
  } else if (prefix === 'tmdb') {
    const tmdbId = parts[1] || '';
    if (!tmdbId) return { streams: [] };
    if (isSeries) {
      seasonNum = parseInt(parts[2] || '1', 10) || 1;
      episodeNum = parseInt(parts[3] || '1', 10) || 1;
    }
    const extMeta = await resolveExternalMetadata('tmdb', tmdbId, stremioType, env, ctx);
    if (!extMeta) return { streams: [] };
    const mapped = await resolveExternalToSlug(session, extMeta, seasonNum);
    if (!mapped) return { streams: [] };
    slug = mapped.slug;
    preloadedDetail = mapped.detail;
  } else if (prefix === 'imdb' || /^tt\d+$/i.test(prefix)) {
    const isImdbPrefix = prefix === 'imdb';
    const imdbId = isImdbPrefix ? parts[1] || '' : parts[0];
    if (isSeries) {
      seasonNum = parseInt((isImdbPrefix ? parts[2] : parts[1]) || '1', 10) || 1;
      episodeNum = parseInt((isImdbPrefix ? parts[3] : parts[2]) || '1', 10) || 1;
    }
    const extMeta = await resolveExternalMetadata('imdb', imdbId, stremioType, env, ctx);
    if (!extMeta) return { streams: [] };
    const mapped = await resolveExternalToSlug(session, extMeta, seasonNum);
    if (!mapped) return { streams: [] };
    slug = mapped.slug;
    preloadedDetail = mapped.detail;
  } else {
    slug = prefix;
  }

  if (!slug) return { streams: [] };

  const detailPath = `/xem-phim/${encodeURIComponent(slug)}/`;
  let detail = preloadedDetail;
  if (!detail) {
    const dRes = await fetchSiteText(session, detailPath, session.baseUrl + '/');
    if (!dRes.ok || !dRes.text) return { streams: [] };
    detail = parseDetailPage(dRes.text, slug, session.baseUrl);
  }

  const serverCodes = detail.servers?.length ? [...detail.servers] : ['hx', 'lv'];
  const rankSrv = (s) => {
    const k = String(s || '').toLowerCase();
    if (k === 'kp') return 0;
    if (k === 'nc') return 1;
    if (k === 'fs' || k === 'f4s') return 2;
    if (k === 'hx') return 3;
    if (k === 'lv') return 4;
    if (k === 'vs') return 5;
    if (k === 'vh') return 6;
    if (k === 'ok') return 7;
    if (k === 'vk') return 8;
    if (k === 'gj') return 9;
    if (k === 'gr') return 10;
    if (k === 'bg') return 11;
    if (k === 'yt') return 12;
    return 15;
  };
  serverCodes.sort((a, b) => rankSrv(a) - rankSrv(b));

  const epTag = isSeries ? String(episodeNum) : 'Full';
  const candidatePaths = [];
  const seenPath = new Set();
  const addPath = (p) => {
    if (!p) return;
    const norm = p.replace(/^https?:\/\/[^/]+/i, '');
    if (!seenPath.has(norm)) {
      seenPath.add(norm);
      candidatePaths.push(norm);
    }
  };

  if (!isSeries && detail.watchPath) addPath(detail.watchPath);
  for (const code of serverCodes) {
    const lc = String(code).toLowerCase();
    if (lc === 'vc' || lc === 'fm' || lc === 'dl' || lc === 'sn') continue;
    addPath(`${detailPath}tap-${epTag}-${lc}-server`);
  }

  const displayTitle = isSeries ? `${detail.title} • Tập ${episodeNum}` : detail.title;
  const metaInfo = { slug, displayTitle, audioLabel: detail.audioLabel };
  const secret = (env && env.ADDON_SECRET) || 'nothingp-stp-worker-default-secret-2026';

  const visitedEmbeds = new Set();
  const embedJobs = [];

  // 1) Fetch first candidate watch page to discover exact server dropdown paths
  if (candidatePaths.length > 0) {
    const firstPath = candidatePaths[0];
    const wRes = await fetchSiteText(session, firstPath, session.baseUrl + detailPath);
    if (wRes.ok && wRes.text) {
      const parsed = parseWatchPage(wRes.text);
      for (const s of parsed.servers) {
        if (s.code !== 'vc' && s.code !== 'fm' && s.code !== 'dl' && s.code !== 'sn') addPath(s.path);
      }
      if (parsed.embedPhpPath && !visitedEmbeds.has(parsed.embedPhpPath)) {
        visitedEmbeds.add(parsed.embedPhpPath);
        embedJobs.push({ wPath: firstPath, embedPhpPath: parsed.embedPhpPath });
      }
    }
  }

  // 2) Fetch remaining candidate watch pages in parallel
  if (candidatePaths.length > 1) {
    const restPaths = candidatePaths.slice(1);
    const restPages = await Promise.all(
      restPaths.map(async (wPath) => {
        try {
          const wRes = await fetchSiteText(session, wPath, session.baseUrl + detailPath);
          if (!wRes.ok || !wRes.text) return null;
          return { wPath, parsed: parseWatchPage(wRes.text) };
        } catch (_) {
          return null;
        }
      })
    );
    for (const item of restPages) {
      if (!item || !item.parsed.embedPhpPath) continue;
      if (visitedEmbeds.has(item.parsed.embedPhpPath)) continue;
      visitedEmbeds.add(item.parsed.embedPhpPath);
      embedJobs.push({ wPath: item.wPath, embedPhpPath: item.parsed.embedPhpPath });
    }
  }

  // 3) Resolve all embed.php + providers in parallel while preserving server rank order
  const audioTag = detail.audioLabel ? ' • ' + detail.audioLabel : '';
  const resolvedGroups = await Promise.all(
    embedJobs.map(async ({ wPath, embedPhpPath }) => {
      const out = [];
      try {
        const providerUrl = await resolveEmbedPhp(session, embedPhpPath, session.baseUrl + wPath);
        if (!providerUrl) return out;

        if (/abysscdn\.com/i.test(providerUrl)) {
          out.push(...(await resolveAbyssStreams(providerUrl, session, metaInfo, origin, secret)));
        } else if (/loadvid\.com/i.test(providerUrl)) {
          const hashMatch = providerUrl.match(/\/play\/([a-zA-Z0-9_-]+)/);
          if (hashMatch && hashMatch[1]) {
            out.push({
              name: 'Nothing-P • STP\nLV HLS',
              title: `${displayTitle}\nLV Server • HLS Direct CDN${audioTag}`,
              url: `${origin}/lv/${encodeURIComponent(hashMatch[1])}.m3u8`,
              behaviorHints: {
                notWebReady: false,
                bingeGroup: `stp-${slug}-lv`,
              },
            });
          }
        } else if (/streamc\.xyz\/embed\.php/i.test(providerUrl)) {
          out.push(...(await resolveNguonCStreams(providerUrl, metaInfo)));
        } else if (/(?:[a-z0-9-]+\.)?(?:f4scdn\.com|f4splay\.vip|f4stream\.com|f4s\.top)\/e\//i.test(providerUrl)) {
          out.push(...(await resolveF4Stream(providerUrl, session, metaInfo)));
        } else if (/streamvsmov\.com\/video\//i.test(providerUrl)) {
          const vm = providerUrl.match(/^(https?:\/\/[^/]+)\/video\/([a-zA-Z0-9-]+)/i);
          if (vm) {
            const masterUrl = `${vm[1]}/stream/${vm[2]}/master.m3u8`;
            const tok = await signProxyToken(
              { u: masterUrl, r: vm[1] + '/', exp: Date.now() + 6 * 3600 * 1000 },
              secret
            );
            out.push({
              name: 'Nothing-P • STP\nVS HLS',
              title: `${displayTitle}\nVS Server • HLS${audioTag}`,
              url: `${origin}/vs/${tok}.m3u8`,
              behaviorHints: {
                notWebReady: false,
                bingeGroup: `stp-${slug}-vs`,
              },
            });
          }
        } else if (/vidhold\.com\/e\//i.test(providerUrl)) {
          const vh = providerUrl.match(/^(https?:\/\/[^/]+)\/e\/([a-zA-Z0-9_-]+)/i);
          if (vh) {
            out.push({
              name: 'Nothing-P • STP\nVH HLS',
              title: `${displayTitle}\nVH Server • HLS${audioTag}`,
              url: `${vh[1]}/api/stream/${vh[2]}`,
              behaviorHints: {
                notWebReady: false,
                bingeGroup: `stp-${slug}-vh`,
                proxyHeaders: { request: { 'User-Agent': UA, Referer: `${vh[1]}/e/${vh[2]}` } },
              },
            });
          }
        } else if (/ok\.ru\/videoembed\//i.test(providerUrl)) {
          out.push(...(await resolveOkRuStreams(providerUrl, metaInfo)));
        } else if (/(?:vk\.com|vkvideo\.ru)\/video_ext\.php/i.test(providerUrl)) {
          out.push(...(await resolveVkStreams(providerUrl, metaInfo, origin, secret)));
        } else if (/ganjingworld\.com\/embed\//i.test(providerUrl)) {
          out.push(...(await resolveGanJingStreams(providerUrl, metaInfo)));
        } else if (/blogger\.com\/video\.g/i.test(providerUrl)) {
          out.push(...(await resolveBloggerStreams(providerUrl, metaInfo, origin, secret)));
        } else if (/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?)/i.test(providerUrl)) {
          out.push(...(await resolveGoogleDriveStreams(providerUrl, metaInfo)));
        } else if (/(?:youtube\.com\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/i.test(providerUrl)) {
          const ym = providerUrl.match(/(?:youtube\.com\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
          if (ym && ym[1]) {
            out.push({
              name: 'Nothing-P • STP\nYT',
              title: `${displayTitle}\nYT Server • YouTube${audioTag}`,
              ytId: ym[1],
              behaviorHints: { notWebReady: false, bingeGroup: `stp-${slug}-yt` },
            });
          }
        } else if (/\.m3u8(?:$|\?)/i.test(providerUrl)) {
          const cleanM3u8 = providerUrl.replace(/[?&]autoplay=1\b/i, '');
          const isKp = /kkphim/i.test(cleanM3u8);
          out.push({
            name: `Nothing-P • STP\n${isKp ? 'KP 1080p' : 'HLS'}`,
            title: `${displayTitle}\n${isKp ? 'KP Server' : 'Direct HLS'} • HLS${audioTag}`,
            url: cleanM3u8,
            behaviorHints: {
              notWebReady: false,
              bingeGroup: `stp-${slug}-${isKp ? 'kp' : 'hls'}`,
              proxyHeaders: { request: { 'User-Agent': UA, Referer: session.baseUrl + '/' } },
            },
          });
        } else if (/\.mp4(?:$|\?)/i.test(providerUrl)) {
          out.push({
            name: 'Nothing-P • STP\nMP4',
            title: `${displayTitle}\nDirect MP4${audioTag}`,
            url: providerUrl,
            behaviorHints: {
              notWebReady: true,
              bingeGroup: `stp-${slug}-mp4`,
              proxyHeaders: { request: { 'User-Agent': UA, Referer: session.baseUrl + '/' } },
            },
          });
        }
      } catch (_) {}
      return out;
    })
  );

  const allStreams = [];
  for (const grp of resolvedGroups) allStreams.push(...grp);
  return { streams: allStreams };
}

// ============================================================
// HTTP Response Helpers & Main Worker Router
// ============================================================

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

function jsonResponse(data, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge > 0 ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}

function parseExtraPath(extraStr) {
  const out = {};
  if (!extraStr) return out;
  for (const seg of String(extraStr).split('&')) {
    const eq = seg.indexOf('=');
    if (eq > 0) {
      out[decodeURIComponent(seg.slice(0, eq))] = decodeURIComponent(seg.slice(eq + 1));
    }
  }
  return out;
}

function renderLandingPage(origin) {
  const manifestUrl = `${origin}/manifest.json`;
  const stremioUrl = manifestUrl.replace(/^https?:\/\//i, 'stremio://');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${MANIFEST.name}</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1020;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;padding:24px}
  .card{max-width:520px;width:100%;background:#131b31;border:1px solid #243154;border-radius:18px;padding:28px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.45)}
  img{width:76px;height:76px;border-radius:18px;margin-bottom:14px}
  h1{margin:0 0 8px;font-size:22px;color:#fff}
  p{margin:0 0 20px;font-size:14px;color:#94a3b8;line-height:1.6}
  .btn{display:inline-block;background:#e11d48;color:#fff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:12px;margin:6px}
  .btn.sec{background:#1e293b;color:#cbd5e1}
  code{display:block;margin-top:16px;padding:10px;border-radius:10px;background:#0b1020;font-size:12px;word-break:break-all;color:#38bdf8}
</style>
</head>
<body>
  <div class="card">
    <img src="${MANIFEST.logo}" alt="Logo">
    <h1>${MANIFEST.name}</h1>
    <p>${MANIFEST.description}</p>
    <a class="btn" href="${stremioUrl}">Cài đặt vào Stremio</a>
    <a class="btn sec" href="${manifestUrl}">Xem manifest.json</a>
    <code>${manifestUrl}</code>
  </div>
</body>
</html>`;
}

export default {
  async fetch(request, env, ctx) {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const proto = request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '');
      const host = request.headers.get('host') || url.host;
      const origin = `${proto}://${host}`;
      const path = url.pathname;

      if (path === '/' || path === '/configure') {
        return new Response(renderLandingPage(origin), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
        });
      }

      if (path === '/health') {
        const session = await bootstrapSession(ctx);
        return jsonResponse({ ok: true, version: MANIFEST.version, baseUrl: session.baseUrl });
      }

      if (path === '/manifest.json') {
        return jsonResponse(MANIFEST, 200, 0);
      }

      // LoadVid lightweight playlist endpoint (/lv/<hash>.m3u8) — 0 video bandwidth on Worker
      const lvMatch = path.match(/^\/lv\/([a-zA-Z0-9_-]+)\.m3u8$/);
      if (lvMatch) {
        const hash = lvMatch[1];
        const m3u8 = await fetchLoadVidM3u8(hash);
        if (!m3u8) {
          return new Response('Playlist unavailable', { status: 502, headers: CORS_HEADERS });
        }
        return new Response(m3u8, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      // VSmov HLS playlist rewriter (/vs/<token>.m3u8) -> rewrites .png segments to /vs-seg/<token>.ts
      const vsMatch = path.match(/^\/vs\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\.m3u8$/);
      if (vsMatch) {
        const secret = (env && env.ADDON_SECRET) || 'nothingp-stp-worker-default-secret-2026';
        const payload = await verifyProxyToken(vsMatch[1], secret);
        if (!payload || !payload.u || (payload.exp && Date.now() > payload.exp)) {
          return new Response('Invalid or expired token', { status: 403, headers: CORS_HEADERS });
        }
        const target = new URL(payload.u);
        if (!isAllowedProxyHost(target.hostname)) {
          return new Response('Host not allowed', { status: 403, headers: CORS_HEADERS });
        }
        const upRes = await fetch(target.toString(), {
          headers: { 'User-Agent': UA, Referer: payload.r || target.origin + '/' },
        });
        if (!upRes.ok) {
          return new Response('Upstream playlist error', { status: 502, headers: CORS_HEADERS });
        }
        const rawText = await upRes.text();
        const lines = rawText.split(/\r?\n/);
        const outLines = [];
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) {
            outLines.push(line);
          } else {
            const abs = new URL(trimmed, target.toString()).toString();
            const segTok = await signProxyToken(
              { u: abs, r: payload.r || target.origin + '/', exp: Date.now() + 6 * 3600 * 1000 },
              secret
            );
            const ext = /\.m3u8(?:\?|$)/i.test(abs) ? '.m3u8' : '.ts';
            const route = ext === '.m3u8' ? '/vs/' : '/vs-seg/';
            outLines.push(`${origin}${route}${segTok}${ext}`);
          }
        }
        return new Response(outLines.join('\n'), {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      // VSmov streaming PNG-to-TS segment unmasker (/vs-seg/<token>.ts)
      const vsSegMatch = path.match(/^\/vs-seg\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\.ts$/);
      if (vsSegMatch) {
        const secret = (env && env.ADDON_SECRET) || 'nothingp-stp-worker-default-secret-2026';
        const payload = await verifyProxyToken(vsSegMatch[1], secret);
        if (!payload || !payload.u || (payload.exp && Date.now() > payload.exp)) {
          return new Response('Invalid or expired token', { status: 403, headers: CORS_HEADERS });
        }
        const target = new URL(payload.u);
        if (!isAllowedProxyHost(target.hostname)) {
          return new Response('Host not allowed', { status: 403, headers: CORS_HEADERS });
        }
        const upRes = await fetch(target.toString(), {
          headers: { 'User-Agent': UA, Referer: payload.r || target.origin + '/' },
        });
        if (!upRes.ok || !upRes.body) {
          return new Response('Upstream segment error', { status: upRes.status || 502, headers: CORS_HEADERS });
        }
        const cleanStream = upRes.body.pipeThrough(createPngToTsTransform());
        return new Response(cleanStream, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'video/mp2t',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }

      // Signed AbyssCDN (HX) Edge-CDN Range proxy (/hx/<token>.mp4)
      // Uses Cloudflare R2 parts (cf=HIT, 459MB/part) or 2MB CDN chunks + fristDatas (no 302 trycloudflare, no 416)
      const hxMatch = path.match(/^\/hx\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(?:\.mp4)?$/);
      if (hxMatch) {
        const secret = (env && env.ADDON_SECRET) || 'nothingp-stp-worker-default-secret-2026';
        const payload = await verifyProxyToken(hxMatch[1], secret);
        if (!payload || !payload.sz || (payload.exp && Date.now() > payload.exp)) {
          return new Response('Invalid or expired HX token', { status: 403, headers: CORS_HEADERS });
        }
        return await handleAbyssCdnProxy(request, payload);
      }

      // Signed streaming proxy (/p/<token>.mp4) with strict host allowlist & zero-buffer pipe
      const proxyMatch = path.match(/^\/p\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(?:\.[a-z0-9]+)?$/);
      if (proxyMatch) {
        const secret = (env && env.ADDON_SECRET) || 'nothingp-stp-worker-default-secret-2026';
        const payload = await verifyProxyToken(proxyMatch[1], secret);
        if (!payload || !payload.u || (payload.exp && Date.now() > payload.exp)) {
          return new Response('Invalid or expired token', { status: 403, headers: CORS_HEADERS });
        }
        let targetUrl;
        try {
          targetUrl = new URL(payload.u);
        } catch (_) {
          return new Response('Bad target URL', { status: 400, headers: CORS_HEADERS });
        }
        if (!isAllowedProxyHost(targetUrl.hostname)) {
          return new Response('Host not allowed', { status: 403, headers: CORS_HEADERS });
        }

        const upHeaders = new Headers({ 'User-Agent': UA });
        if (payload.r) upHeaders.set('Referer', payload.r);
        if (payload.c) upHeaders.set('Cookie', payload.c);
        const range = request.headers.get('range');
        if (range) upHeaders.set('Range', range);
        const ifNoneMatch = request.headers.get('if-none-match');
        if (ifNoneMatch) upHeaders.set('If-None-Match', ifNoneMatch);

        const upRes = await fetch(targetUrl.toString(), {
          method: request.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upHeaders,
        });

        const outHeaders = new Headers(CORS_HEADERS);
        for (const h of [
          'content-type',
          'content-length',
          'content-range',
          'accept-ranges',
          'etag',
          'last-modified',
        ]) {
          const val = upRes.headers.get(h);
          if (val) outHeaders.set(h, val);
        }
        if (!outHeaders.has('accept-ranges')) outHeaders.set('Accept-Ranges', 'bytes');

        return new Response(request.method === 'HEAD' ? null : upRes.body, {
          status: upRes.status,
          headers: outHeaders,
        });
      }

      // Stremio Catalog: /catalog/:type/:id.json or /catalog/:type/:id/:extra.json
      const catMatch = path.match(/^\/catalog\/([^/]+)\/([^/]+?)(?:\/([^/]+))?\.json$/);
      if (catMatch) {
        const type = decodeURIComponent(catMatch[1]);
        const catalogId = decodeURIComponent(catMatch[2]);
        const extra = parseExtraPath(catMatch[3] ? decodeURIComponent(catMatch[3]) : '');
        const data = await handleCatalog(type, catalogId, extra, ctx);
        return jsonResponse(data, 200, extra.search ? 0 : 300);
      }

      // Stremio Meta: /meta/:type/:id.json
      const metaMatch = path.match(/^\/meta\/([^/]+)\/(.+)\.json$/);
      if (metaMatch) {
        const type = decodeURIComponent(metaMatch[1]);
        const id = decodeURIComponent(metaMatch[2]);
        const data = await handleMeta(type, id, ctx);
        return jsonResponse(data, 200, 600);
      }

      // Stremio Stream: /stream/:type/:id.json
      const streamMatch = path.match(/^\/stream\/([^/]+)\/(.+)\.json$/);
      if (streamMatch) {
        const type = decodeURIComponent(streamMatch[1]);
        const id = decodeURIComponent(streamMatch[2]);
        const data = await handleStream(type, id, origin, env, ctx);
        return jsonResponse(data, 200, 0);
      }

      return jsonResponse({ error: 'Not Found' }, 404);
    } catch (err) {
      return jsonResponse({ error: String(err && err.message ? err.message : err) }, 500);
    }
  },
};
