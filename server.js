// ============================================================
//  NOTHING-P • SIÊU TẦM PHIM — STANDALONE NODE.JS / DOCKER SERVER
// ------------------------------------------------------------
//  Zero npm dependencies (Node.js 20+ built-ins + system curl).
//  Reuses worker.js routes with:
//   - Non-blocking async curl TLS bridge for abysscdn.com (HX) & *.streamc.xyz (NC)
//   - Bounded in-memory Cache API polyfill (replaces Cloudflare caches.default)
//   - Full streaming response piping (zero buffering on /vs-seg/ & /p/)
//   - Optional UPSTREAM_PROXY / HTTP_PROXY env var for VPS deployments
// ============================================================

import http from 'node:http';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';

const PORT = parseInt(process.env.PORT || '7000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const CURL_BIN = process.platform === 'win32' ? 'curl.exe' : 'curl';
const UPSTREAM_PROXY = process.env.UPSTREAM_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '';
const MAX_CACHE_ENTRIES = 500;

const ENV = {
  ADDON_SECRET: process.env.ADDON_SECRET || 'nothingp-stp-docker-secret-2026',
  TMDB_KEY: process.env.TMDB_KEY || '',
};

// ============================================================
// 1. Bounded In-Memory Cache Polyfill (Cloudflare caches.default)
// ============================================================

class BoundedMemoryCache {
  constructor(maxEntries = MAX_CACHE_ENTRIES) {
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  async match(request) {
    const key = typeof request === 'string' ? request : request.url;
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.exp && Date.now() > entry.exp) {
      this.store.delete(key);
      return undefined;
    }
    return new Response(entry.body, {
      status: entry.status,
      headers: entry.headers,
    });
  }

  async put(request, response) {
    const key = typeof request === 'string' ? request : request.url;
    const cc = response.headers.get('cache-control') || '';
    const m = cc.match(/max-age=(\d+)/i);
    const ttlSec = m ? parseInt(m[1], 10) : 300;
    if (ttlSec <= 0) return;

    const body = Buffer.from(await response.clone().arrayBuffer());
    const headers = {};
    response.headers.forEach((v, k) => {
      headers[k] = v;
    });

    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, {
      status: response.status,
      headers,
      body,
      exp: Date.now() + ttlSec * 1000,
    });
  }
}

if (typeof globalThis.caches === 'undefined') {
  globalThis.caches = { default: new BoundedMemoryCache() };
}

// ============================================================
// 2. Async curl Fetch Bridge for Cloudflare-JA3 Protected Hosts
// ============================================================

const CURL_HOST_PATTERNS = [
  /(?:^|\.)abysscdn\.com$/i,
  /(?:^|\.)streamc\.xyz$/i,
];

function shouldUseCurl(urlStr) {
  try {
    const host = new URL(urlStr).hostname;
    return CURL_HOST_PATTERNS.some((re) => re.test(host));
  } catch (_) {
    return false;
  }
}

function curlFetch(urlStr, init = {}) {
  return new Promise((resolve, reject) => {
    const method = String(init.method || 'GET').toUpperCase();
    const args = ['-sS', '-i', '-L', '--max-time', '20', '--compressed', '-X', method];
    if (UPSTREAM_PROXY) {
      args.push('-x', UPSTREAM_PROXY);
    }

    const headers = init.headers || {};
    const entries =
      typeof headers.entries === 'function'
        ? [...headers.entries()]
        : Object.entries(headers);
    for (const [k, v] of entries) {
      if (v != null && String(v) !== '') {
        args.push('-H', `${k}: ${v}`);
      }
    }

    if (init.body != null && method !== 'GET' && method !== 'HEAD') {
      const bodyStr = typeof init.body === 'string' ? init.body : String(init.body);
      args.push('--data-raw', bodyStr);
    }

    args.push(urlStr);

    execFile(
      CURL_BIN,
      args,
      { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(err);
        const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
        // Walk past any proxy/redirect HTTP header blocks to the final response block
        let offset = 0;
        let status = 200;
        let headerMap = new Headers();

        while (offset < buf.length) {
          const sepCrLf = buf.indexOf('\r\n\r\n', offset);
          const sepLf = buf.indexOf('\n\n', offset);
          let sep = -1;
          let sepLen = 4;
          if (sepCrLf !== -1 && (sepLf === -1 || sepCrLf < sepLf)) {
            sep = sepCrLf;
            sepLen = 4;
          } else if (sepLf !== -1) {
            sep = sepLf;
            sepLen = 2;
          }
          if (sep === -1) break;

          const headText = buf.subarray(offset, sep).toString('latin1');
          if (!/^HTTP\/\d(?:\.\d)?\s+\d{3}/i.test(headText)) break;

          const lines = headText.split(/\r?\n/);
          const sm = lines[0].match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/i);
          status = sm ? parseInt(sm[1], 10) : 200;
          headerMap = new Headers();
          for (let i = 1; i < lines.length; i++) {
            const idx = lines[i].indexOf(':');
            if (idx > 0) {
              const k = lines[i].slice(0, idx).trim();
              const v = lines[i].slice(idx + 1).trim();
              if (k && !/^content-encoding$/i.test(k) && !/^transfer-encoding$/i.test(k)) {
                headerMap.append(k, v);
              }
            }
          }
          offset = sep + sepLen;
          // Continue if this was a 1xx/3xx or CONNECT header block
          if (status >= 200 && !(status >= 300 && status < 400)) break;
        }

        const bodyBuf = buf.subarray(offset);
        resolve(new Response(bodyBuf, { status, headers: headerMap }));
      }
    );
  });
}

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init = {}) => {
  const urlStr = typeof input === 'string' ? input : input.url;
  if (shouldUseCurl(urlStr)) {
    try {
      return await curlFetch(urlStr, init);
    } catch (_) {
      return nativeFetch(input, init);
    }
  }
  return nativeFetch(input, init);
};

// Import worker AFTER polyfilling caches & fetch bridge
const { default: worker } = await import('./worker.js');

// ============================================================
// 3. Node.js HTTP Server Adapter
// ============================================================

const server = http.createServer(async (req, res) => {
  try {
    const proto =
      String(req.headers['x-forwarded-proto'] || 'http')
        .split(',')[0]
        .trim() || 'http';
    const host =
      String(req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`)
        .split(',')[0]
        .trim();
    const fullUrl = `${proto}://${host}${req.url || '/'}`;

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (v != null) {
        headers.set(k, v);
      }
    }

    const webReq = new Request(fullUrl, {
      method: req.method || 'GET',
      headers,
    });

    const ctx = {
      waitUntil(promise) {
        Promise.resolve(promise).catch(() => {});
      },
    };

    const webRes = await worker.fetch(webReq, ENV, ctx);
    const outHeaders = {};
    webRes.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    res.writeHead(webRes.status, outHeaders);

    if (req.method === 'HEAD' || !webRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(webRes.body);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    req.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
    }
    res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[NothingP-SieuTamPhim] Listening on http://${HOST}:${PORT}`);
  console.log(`[NothingP-SieuTamPhim] Manifest: http://127.0.0.1:${PORT}/manifest.json`);
  if (UPSTREAM_PROXY) {
    console.log('[NothingP-SieuTamPhim] Upstream proxy enabled for curl hosts');
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
