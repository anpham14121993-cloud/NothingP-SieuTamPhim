import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import worker from './worker.js';

const CURL_BIN = process.platform === 'win32' ? 'curl.exe' : 'curl';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// In local Node.js tests, undici fails Cloudflare JA3 on abysscdn.com (whereas curl/OkHttp/CF edge pass).
// Wrap global fetch ONLY for abysscdn.com HTML fetches during local Node smoke tests.
const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const urlStr = typeof input === 'string' ? input : input.url;
  if (/^https:\/\/abysscdn\.com\//i.test(urlStr)) {
    const ref =
      (init.headers && (init.headers.Referer || init.headers.referer)) ||
      'https://server.sieutamphim.art/';
    const html = execFileSync(
      CURL_BIN,
      ['-sS', '-L', '--max-time', '15', '-A', UA, '-H', 'Referer: ' + ref, urlStr],
      { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024 }
    );
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return origFetch(input, init);
};

async function callWorker(path, headers = {}) {
  const req = new Request('https://sieutamphim.workers.dev' + path, { headers });
  const res = await worker.fetch(req, { ADDON_SECRET: 'test-secret-123' }, { waitUntil() {} });
  return res;
}

function assertMediaMagic(buf) {
  const isTs = buf.length >= 377 && buf[0] === 0x47 && buf[188] === 0x47 && buf[376] === 0x47;
  const box4 = buf.subarray(4, 8).toString('ascii');
  const isFmp4 = ['ftyp', 'styp', 'moof', 'sidx', 'free', 'mdat'].includes(box4);
  if (!isTs && !isFmp4) {
    throw new Error('Invalid media magic. First 16 bytes: ' + buf.subarray(0, 16).toString('hex'));
  }
  return isTs ? 'mpeg-ts' : 'fmp4:' + box4;
}

(async () => {
  console.log('=== 1. Testing Cloudflare Worker (worker.js) ===');

  const manifestRes = await callWorker('/manifest.json');
  assert.equal(manifestRes.status, 200);
  assert.equal(manifestRes.headers.get('access-control-allow-origin'), '*');
  const manifest = await manifestRes.json();
  assert.equal(manifest.id, 'com.nothingp.sieutamphim');
  assert.equal(manifest.catalogs.length, 5);
  console.log('[PASS] /manifest.json:', manifest.name, `(${manifest.catalogs.length} catalogs)`);

  const healthRes = await callWorker('/health');
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  console.log('[PASS] /health:', health);

  const catMovies = await (await callWorker('/catalog/movie/stp_movies.json')).json();
  assert.ok(catMovies.metas.length >= 20, 'Expected >= 20 movies');
  console.log('[PASS] /catalog/movie/stp_movies.json:', catMovies.metas.length, 'items. First:', catMovies.metas[0].name);

  const catSearch = await (await callWorker('/catalog/movie/stp_movies/search=conan.json')).json();
  assert.ok(catSearch.metas.length >= 5, 'Expected >= 5 search results for conan');
  console.log('[PASS] Search "conan":', catSearch.metas.length, 'items');

  const seriesMeta = await (
    await callWorker('/meta/series/stp:biet-doi-6-phan-2-tvh-thuyet-minh.json')
  ).json();
  assert.ok(seriesMeta.meta && seriesMeta.meta.videos.length === 10, `Expected 10 episodes, got ${seriesMeta.meta?.videos?.length}`);
  console.log('[PASS] Series meta:', seriesMeta.meta.name, 'year:', seriesMeta.meta.releaseInfo, 'videos:', seriesMeta.meta.videos.length);

  // Movie streams (both HX + LV)
  const movieSlug = 'tham-tu-conan-movie-29-thien-than-sa-nga-tren-xa-lo-ace-long-tieng';
  const movieStreams = await (await callWorker(`/stream/movie/stp:${movieSlug}.json`)).json();
  assert.ok(movieStreams.streams.length >= 3, 'Expected HX + HX Web + LV streams');
  console.log('[PASS] Movie streams:', movieStreams.streams.length);
  for (const s of movieStreams.streams) {
    console.log('  -', s.name.replace(/\n/g, ' | '), '=>', s.url.slice(0, 80));
  }

  // Verify HX direct MP4 magic bytes (ftyp)
  const hxDirect = movieStreams.streams.find((s) => s.url.includes('/sora/'));
  assert.ok(hxDirect, 'Missing HX direct /sora/ stream');
  const hxRes = await origFetch(hxDirect.url, {
    headers: { ...hxDirect.behaviorHints.proxyHeaders.request, Range: 'bytes=0-1023' },
  });
  assert.equal(hxRes.status, 206);
  const hxMagic = assertMediaMagic(Buffer.from(await hxRes.arrayBuffer()));
  console.log('[PASS] HX direct MP4 magic verified:', hxMagic);

  // Verify signed /p/ proxy relay magic bytes + tamper rejection
  const hxProxy = movieStreams.streams.find((s) => s.url.includes('/p/'));
  assert.ok(hxProxy, 'Missing HX signed proxy stream');
  const proxyPath = new URL(hxProxy.url).pathname;
  const proxyRes = await callWorker(proxyPath, { Range: 'bytes=0-1023' });
  assert.equal(proxyRes.status, 206);
  const proxyMagic = assertMediaMagic(Buffer.from(await proxyRes.arrayBuffer()));
  console.log('[PASS] Worker /p/ signed relay verified:', proxyMagic);

  const tamperedRes = await callWorker(proxyPath.replace(/\.mp4$/, 'X.mp4'));
  assert.equal(tamperedRes.status, 403);
  console.log('[PASS] Worker /p/ tamper rejection: HTTP 403');

  // Verify LoadVid /lv/<hash>.m3u8 + real TS segment magic bytes
  const lvStream = movieStreams.streams.find((s) => s.url.includes('/lv/'));
  assert.ok(lvStream, 'Missing LV /lv/*.m3u8 stream');
  const lvRes = await callWorker(new URL(lvStream.url).pathname);
  assert.equal(lvRes.status, 200);
  const lvM3u8 = await lvRes.text();
  assert.ok(lvM3u8.includes('#EXTM3U'));
  const firstSeg = lvM3u8.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  const segRes = await origFetch(firstSeg, { headers: { 'User-Agent': UA } });
  assert.equal(segRes.status, 200);
  const lvMagic = assertMediaMagic(Buffer.from(await segRes.arrayBuffer()));
  console.log('[PASS] Worker /lv/ HLS playlist + segment magic verified:', lvMagic);

  // Series episode stream
  const epStreams = await (
    await callWorker('/stream/series/stp:biet-doi-6-phan-2-tvh-thuyet-minh:1:1.json')
  ).json();
  assert.ok(epStreams.streams.length >= 2, 'Expected series ep 1 streams');
  console.log('[PASS] Series ep 1 streams:', epStreams.streams.length);

  // Cross-addon TMDB mapping (Dragon Ball Z Kai = TMDB TV 61709)
  const tmdbStreams = await (await callWorker('/stream/series/tmdb:61709:1:1.json')).json();
  console.log('[INFO] Cross-addon TMDB 61709 (Dragon Ball Z Kai) streams:', tmdbStreams.streams.length);
  assert.ok(tmdbStreams.streams.length >= 1, 'Expected TMDB cross-addon stream match');

  console.log('\n=== 2. Testing Aio-Stream Local JS (NothingP-Addons/addons/sieutamphim.js) ===');
  const localPath = '/data/data/com.termux/files/home/Project/NothingP-Addons/addons/sieutamphim.js';
  const localSrc = fs.readFileSync(localPath, 'utf8');

  // QuickJS forbidden API static check
  for (const forbidden of [
    /\brequire\s*\(/,
    /\bBuffer\b/,
    /\bTextEncoder\b/,
    /\bTextDecoder\b/,
    /\bURLSearchParams\b/,
    /crypto\.subtle/,
    /\bprocess\./,
  ]) {
    assert.ok(!forbidden.test(localSrc), 'Forbidden QuickJS API found: ' + forbidden);
  }
  console.log('[PASS] QuickJS static constraint audit (0 forbidden APIs)');

  // Load CommonJS module in isolated sandbox without Node globals (no Buffer/TextEncoder/URLSearchParams)
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'fetch', 'atob', 'btoa', 'console', localSrc);
  fn(mod, mod.exports, globalThis.fetch, globalThis.atob, globalThis.btoa, console);
  const localAddon = mod.exports;

  assert.equal(localAddon.manifest.id, 'community.sieutamphim.local');
  const lCat = await localAddon.handleCatalog({ type: 'movie', catalogId: 'stp_movies', extra: {} });
  assert.ok(lCat.metas.length >= 20);
  console.log('[PASS] Local JS handleCatalog:', lCat.metas.length, 'items');

  const lMeta = await localAddon.handleMeta({ type: 'series', id: 'stp:7-vien-ngoc-rong-zkai-htv3-long-tieng' });
  assert.ok(lMeta.meta && lMeta.meta.videos.length === 98, `Expected 98 eps, got ${lMeta.meta?.videos?.length}`);
  console.log('[PASS] Local JS handleMeta:', lMeta.meta.name, 'videos:', lMeta.meta.videos.length);

  const lStream = await localAddon.handleStream({ type: 'movie', id: 'stp:' + movieSlug, env: {} });
  assert.ok(lStream.streams.length >= 2, 'Expected HX + LV streams from Local JS');
  const lHx = lStream.streams.find((s) => s.url.includes('/sora/'));
  assert.ok(lHx && lHx.behaviorHints.localProxy.mode === 'http-headers');
  // Verify pure-JS AES-256-CTR + MD5 generated the EXACT working URL!
  const lHxRes = await origFetch(lHx.url, {
    headers: { ...lHx.behaviorHints.localProxy.headers, Range: 'bytes=0-1023' },
  });
  assert.equal(lHxRes.status, 206);
  const lHxMagic = assertMediaMagic(Buffer.from(await lHxRes.arrayBuffer()));
  console.log('[PASS] Local JS pure-JS MD5 + AES-256-CTR MP4 magic verified:', lHxMagic);

  const lLv = lStream.streams.find((s) => s.url.startsWith('data:application/vnd.apple.mpegurl;base64,'));
  assert.ok(lLv, 'Expected Local JS LV data: m3u8 stream');
  const decodedM3u8 = Buffer.from(lLv.url.split(',')[1], 'base64').toString('utf8');
  assert.ok(decodedM3u8.includes('#EXTM3U'));
  console.log('[PASS] Local JS LV HLS data URI verified (#EXTM3U)');

  // Verify repo.json is valid JSON containing community.sieutamphim.local
  const repoJson = JSON.parse(
    fs.readFileSync('/data/data/com.termux/files/home/Project/NothingP-Addons/repo.json', 'utf8')
  );
  assert.ok(repoJson.addons.some((a) => a.id === 'community.sieutamphim.local'));
  console.log('[PASS] NothingP-Addons/repo.json verified');

  console.log('\nALL TESTS PASSED 100%!');
})();
