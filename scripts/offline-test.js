/* offline-test.js — 离线数据包引擎单测（node 直跑，无浏览器）
   覆盖：下载/进度/元数据、gz 往返、坏包拒收、半包清理、prune 不跨包误删、删除、在途去重、web+apk 双后端 */
'use strict';
const assert = require('assert');
const zlib = require('zlib');
const { makeOffline, makeApkStore, OFFLINE_PREFIX, GZIP_INFLATE } = require('../offline.js');

function fakeCaches() {
  const maps = new Map();
  return {
    async open(name) {
      if (!maps.has(name)) maps.set(name, new Map());
      const m = maps.get(name);
      return {
        async match(key) {
          const k = (() => { try { return new URL(String(key)).href; } catch (e) { return String(key); } })();
          const t = m.get(k);
          return t == null ? undefined : { ok: true, async text() { return t; } };
        },
        // 模拟浏览器 Cache Storage：key 按 URL 规范化（中文会被百分号编码）
        async put(key, res) {
          const k = (() => { try { return new URL(String(key)).href; } catch (e) { return String(key); } })();
          m.set(k, await res.text());
        },
        async keys() { return [...m.keys()].map(k => ({ url: k })); },
        async delete(key) {
          const raw = (key && typeof key === 'object' && key.url) ? key.url : String(key);
          const k = (() => { try { return new URL(raw).href; } catch (e) { return raw; } })();
          return m.delete(k);
        },
      };
    },
    _dump() { return Object.fromEntries([...maps].map(([k, v]) => [k, Object.fromEntries(v)])); },
  };
}
function memMetaStore() {
  const kv = new Map();
  return {
    transaction() {
      return {
        objectStore() {
          return {
            get(k) { const req = {}; setTimeout(() => { req.result = kv.get(k); if (req.onsuccess) req.onsuccess(); }, 0); return req; },
            put(v, k) { kv.set(k, v); },
          };
        },
        set oncomplete(fn) { setTimeout(fn, 0); },
        set onerror(fn) {},
      };
    },
  };
}
// 假 fetch：字符串文件走 text()；Buffer（gz）走 arrayBuffer()
function makeFetch(server) {
  return async (url) => {
    const u = String(url).replace(/^https?:\/\/[^/]+\//, '').replace(/^data\//, '');
    if (!(u in server)) return { ok: true, status: 200, async text() { return '<!DOCTYPE html><html>spa fallback</html>'; }, async arrayBuffer() { return new TextEncoder().encode('<!DOCTYPE html>').buffer; } };
    const v = server[u];
    if (typeof v === 'string') return { ok: true, status: 200, async text() { return v; }, async arrayBuffer() { const b = Buffer.from(v, 'utf8'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
    const b = Buffer.from(v);
    return { ok: true, status: 200, async text() { return b.toString('utf8'); }, async arrayBuffer() { return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
  };
}
const fakeStorage = () => ({ _m: {}, getItem(k) { return this._m[k] == null ? null : this._m[k]; }, setItem(k, v) { this._m[k] = v; } });
const gz = (obj) => zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));

async function testWeb() {
  const cachesApi = fakeCaches();
  const server = {
    'books/ni-1.json': JSON.stringify({ chapters: [{ content: 'x' }] }),
    'books/ni-2.json': JSON.stringify({ chapters: [{ content: 'y' }] }),
    'bible-text.json': JSON.stringify({ '创1:1': '起初神创造' }),
    'offline/books/ni-3.json.gz': gz({ chapters: [{ content: 'z' }] }),
    'offline/bible/创.text.json.gz': gz({ '创1:1': '起初' }),
  };
  const of = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: cachesApi, idb: memMetaStore(), storage: fakeStorage() });
  await of.init();
  assert.deepStrictEqual(of.list(), [], '初始无包');
  assert.strictEqual(of.fetchOffline('books/ni-1.json'), null, '未装不命中');

  const pack = {
    id: 'books:ni', type: 'books', title: '倪柝声文集', rev: 'v1',
    files: [{ path: 'books/ni-1.json' }, { path: 'books/ni-2.json' }, { path: 'offline/books/ni-3.json.gz' }],
  };
  const prog = [];
  const meta = await of.download(pack, (p) => prog.push(p));
  assert.strictEqual(meta.id, 'books:ni');
  assert.strictEqual(meta.rev, 'v1');
  assert.strictEqual(meta.files.length, 3);
  assert.strictEqual(prog[prog.length - 1].done, 3);
  assert.ok(of.status('books:ni'));
  assert.strictEqual(of.entryCount(), 1);
  assert.ok(of.isOfflinePath('data/books/ni-1.json'));
  assert.ok(of.isOfflinePath('data/offline/books/ni-3.json.gz'));
  assert.ok(!of.isOfflinePath('data/books/ni-3.json'), 'gz 不冒充原始大文件');
  assert.ok(!of.isOfflinePath('data/books/jh-1.json'));
  assert.strictEqual(of._packOfPath('books/ni-1.json'), 'books:ni');

  const res = await of.fetchOffline('books/ni-2.json');
  assert.ok(res && res.ok && /json/.test(res.headers.get('Content-Type')));
  assert.strictEqual(JSON.parse(await res.text()).chapters[0].content, 'y');
  // gz 解压 + 已解码文本同步命中
  const t3 = await of.decodeText('offline/books/ni-3.json.gz');
  assert.strictEqual(JSON.parse(t3).chapters[0].content, 'z');
  const rs = of.fetchOfflineSync('offline/books/ni-3.json.gz');
  assert.ok(rs && JSON.parse(await rs.text()).chapters[0].content === 'z');

  assert.ok(!of.hasUpdate({ id: 'books:ni', rev: 'v1' }));
  assert.ok(of.hasUpdate({ id: 'books:ni', rev: 'v2' }));

  // 3b. 中文路径包 → URL 百分号编码与原始中文两种形式都要命中（CacheStorage key.url 是编码的）
  await of.download({ id: 'bible:创', type: 'bible', title: '创世记（经文与注解）', rev: 'r1', files: ['offline/bible/创.text.json.gz'] });
  assert.ok(of.isOfflinePath('data/offline/bible/%E5%88%9B.text.json.gz'), '编码 URL 命中');
  assert.ok(of.isOfflinePath('data/offline/bible/创.text.json.gz'), '原始中文路径命中');
  assert.ok(await of.fetchOffline('data/offline/bible/%E5%88%9B.text.json.gz'), 'fetchOffline 编码 URL 命中');
  assert.ok(await of.fetchOffline('data/offline/bible/创.text.json.gz'), 'fetchOffline 中文路径命中');
  assert.ok(await of.remove('bible:创'), '删除中文包');
  assert.strictEqual(of.entryCount(), 1);
  // 第二包并存：彼此不误删（prune 回归）
  await of.download({ id: 'bible:创', type: 'bible', title: '创世记（经文与注解）', rev: 'r1', files: ['offline/bible/创.text.json.gz'] });
  assert.strictEqual(of.entryCount(), 2);
  const dumpMid = cachesApi._dump()['bible-study-offline'];
  const decKeys = Object.keys(dumpMid).map(k => { try { return decodeURIComponent(k); } catch (e) { return k; } });
  assert.ok(decKeys.some(k => k.includes('books/ni-1.json')), '第二个包不删第一个包文件');
  assert.ok(decKeys.some(k => k.includes('创.text.json.gz')), '中文路径文件仍在（prune 解码后比对）');

  // 进度总计应按压缩传输字节，不应超过 100%（大包不会提前到 100%）
  const progress = [];
  await of.download({ id: 'books:metrics', type: 'books', rev: 'v1', files: [{ path: 'books/ni-1.json', size: 12 }, { path: 'offline/books/ni-3.json.gz', size: 100 }] }, (p) => progress.push(p));
  const lastProgress = progress[progress.length - 1];
  assert.ok(lastProgress && lastProgress.got <= lastProgress.totalBytes, '进度不超过总量: ' + JSON.stringify(lastProgress));

  // 坏包拒收（坏包失败要清理本次 .tmp，不影响已装包）
  const before = JSON.stringify(of.status('books:ni'));
  await assert.rejects(() => of.download({ id: 'bad', type: 'x', rev: 'r', files: ['lifereading/创.json'] }), /数据损坏/);
  assert.strictEqual(of.status('bad'), null);
  assert.strictEqual(JSON.stringify(of.status('books:ni')), before);

  // 404
  const of404 = makeOffline({ backend: 'web', fetch: async () => ({ ok: false, status: 404, async text() { return 'nope'; } }), caches: fakeCaches(), idb: memMetaStore(), storage: fakeStorage() });
  await of404.init();
  await assert.rejects(() => of404.download({ id: 'x', type: 'x', rev: 'r', files: ['missing.json'] }), /404/);
  assert.strictEqual(of404.status('x'), null);

  // 删除：只清本包
  assert.ok(await of.remove('books:ni'));
  assert.strictEqual(of.status('books:ni'), null);
  const after = cachesApi._dump()['bible-study-offline'];
  const decAfter = Object.keys(after).map(k => { try { return decodeURIComponent(k); } catch (e) { return k; } });
  assert.ok(!decAfter.some(k => k.includes('books/ni')), '包文件清掉');
  assert.ok(decAfter.some(k => k.includes('创.text.json.gz')), '别的包不受影响');
  assert.strictEqual(await of.fetchOffline('books/ni-1.json'), null);

  // 半包（文件被清）→ 刷新后未安装
  await of.download(pack);
  const c = await cachesApi.open('bible-study-offline');
  for (const k of (await c.keys()).map(x => x.url)) if (k.includes('books/ni')) await c.delete(k);
  await of.refresh();
  assert.strictEqual(of.status('books:ni'), null);

  // 在途去重
  const of2 = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: fakeCaches(), idb: memMetaStore(), storage: fakeStorage() });
  await of2.init();
  const p1 = of2.download(pack), p2 = of2.download(pack);
  assert.strictEqual(p1, p2);
  await p1;

  // 第三实例（验证独立路径）
  const of3 = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: fakeCaches(), idb: memMetaStore(), storage: fakeStorage() });
  await of3.init();

  // 注入解压器（模拟无 DecompressionStream 的原生 WebView）
  let degzipCalls = 0;
  const of4 = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: fakeCaches(), idb: memMetaStore(), storage: fakeStorage(),
    degzip: async (b64) => { degzipCalls++; return zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8'); } });
  await of4.init();
  await of4.download(pack);
  assert.ok(degzipCalls >= 1);
  assert.strictEqual(JSON.parse(await of4.decodeText('offline/books/ni-3.json.gz')).chapters[0].content, 'z');
}

function testBaseAbs() {
  // base 绝对 URL（APK 远程站点场景）：下载 URL 应为 https://study.duoban.xyz/data/offline/...
  const seen = [];
  const fakeFetch = async (url) => { seen.push(String(url)); return { ok: true, status: 200, async text() { return JSON.stringify({ a: 1 }); }, async arrayBuffer() { return new TextEncoder().encode(JSON.stringify({ a: 1 })).buffer; } }; };
  const store = { readMeta: async () => ({}), writeMeta: async () => {}, listPresent: async () => ({}), get: async () => null, put: async () => {}, prune: async () => {}, remove: async () => {}, removeOne: async () => {}, move: async () => {} };
  const of = makeOffline({ backend: 'web', store, fetch: fakeFetch, base: 'https://study.duoban.xyz/data/', storage: fakeStorage() });
  return of.init().then(() => of.download({ id: 't', type: 'x', rev: '1', files: ['offline/a.json'] })).then(() => {
    assert.ok(seen[0] === 'https://study.duoban.xyz/data/offline/a.json', '绝对 base 拼 URL: ' + seen[0]);
  });
}

async function testInflateFallback() {
  // 模拟 iOS 15 Safari：没有 DecompressionStream（旧 Safari 没有流式解压 API）也没有注入解压器
  // → gunzipText 必须走纯 JS inflate（GZIP_INFLATE）而不是抛「当前环境不支持解压」
  const savedDS = globalThis.DecompressionStream;
  try {
    delete globalThis.DecompressionStream;
    const cachesApi = fakeCaches();
    const server = {
      'offline/books/ni-3.json.gz': gz({ chapters: [{ content: 'z' }] }),
      'offline/bible/创.text.json.gz': gz({ '创1:1': '起初神创造诸天与地' }),
    };
    const of = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: cachesApi, idb: memMetaStore(), storage: fakeStorage() });
    await of.init();
    const pack = { id: 'base', type: 'base', rev: '1', files: [{ path: 'offline/books/ni-3.json.gz' }, { path: 'offline/bible/创.text.json.gz' }] };
    await of.download(pack);
    const a = JSON.parse(await of.decodeText('offline/books/ni-3.json.gz'));
    assert.strictEqual(a.chapters[0].content, 'z', '纯 JS inflate 解 JSON 块');
    const b = JSON.parse(await of.decodeText('offline/bible/创.text.json.gz'));
    assert.strictEqual(b['创1:1'], '起初神创造诸天与地', '纯 JS inflate 解中文内容');

    // ---- 块类型覆盖：stored / fixed / dynamic 三种 deflate 块 ----
    const Z = require('zlib');
    const stored = Z.gzipSync(Buffer.from('stored-block-payload'), { level: 0 });   // 存储块
    assert.strictEqual(new TextDecoder().decode(GZIP_INFLATE.gunzip(new Uint8Array(stored))), 'stored-block-payload', '存储块');
    // 固定霍夫曼：短且不可压缩的随机串通常会落到 fixed 或 dynamic；两种都过一遍
    const tiny = Z.gzipSync(Buffer.from('abc'), { level: 9 });
    assert.strictEqual(new TextDecoder().decode(GZIP_INFLATE.gunzip(new Uint8Array(tiny))), 'abc', 'fixed/小 dynamic 块');
    // 可选头字段：FNAME（gzip.cli 生成为空 → 手动构造）
    const base = Z.gzipSync(Buffer.from('with-name'));
    const named = Buffer.concat([base.subarray(0, 3), Buffer.from([base[3] | 8]), base.subarray(4, 10), Buffer.from('x.json\0'), base.subarray(10)]);
    assert.strictEqual(new TextDecoder().decode(GZIP_INFLATE.gunzip(new Uint8Array(named))), 'with-name', 'FNAME 可选头');

    // ---- 坏数据必须拒绝（不静默返回错数据）----
    const good = Z.gzipSync(Buffer.from('{ "k": "v" }'));
    const badCrc = Buffer.from(good); badCrc[badCrc.length - 8] ^= 0xff;
    assert.throws(() => GZIP_INFLATE.gunzip(new Uint8Array(badCrc)), /CRC32/, 'CRC 篡改应抛错');
    const badSize = Buffer.from(good); badSize[badSize.length - 4] ^= 0x01;
    assert.throws(() => GZIP_INFLATE.gunzip(new Uint8Array(badSize)), /ISIZE/, 'ISIZE 篡改应抛错');
    assert.throws(() => GZIP_INFLATE.gunzip(new Uint8Array(good.slice(0, good.length - 4))), /截断|尾部/, '尾部截断应抛错');
    assert.throws(() => GZIP_INFLATE.gunzip(new Uint8Array(Buffer.from('not gzip at all!!'))), /gzip/, '非 gzip 应抛错');

    // ---- DecompressionStream 存在但运行失败 → 仍应回退纯 JS ----
    globalThis.DecompressionStream = class { constructor() { throw new Error('old kernel DS broken'); } };
    const of2 = makeOffline({ backend: 'web', fetch: makeFetch(server), caches: cachesApi, idb: memMetaStore(), storage: fakeStorage() });
    await of2.init();
    await of2.download(pack);
    assert.strictEqual(JSON.parse(await of2.decodeText('offline/bible/创.text.json.gz'))['创1:1'], '起初神创造诸天与地', 'DS 失败回退纯 JS');
  } finally {
    if (savedDS !== undefined) globalThis.DecompressionStream = savedDS;
  }
}

async function testApk() {
  const fs = new Map();
  // 模拟 Java OfflineStorePlugin 的真实返回契约：
  //   read → {text} | null；list → {files:[...]}；write/remove → {ok}；gunzip → {text}
  // ★ Capacitor 插件方法只收一个对象参数：用位置参数的假 native 会让「调用签名写错」类 bug 漏掉
  const native = {
    async list({ path: root }) { return { files: [...fs.keys()].filter(k => k.startsWith(root)).map(k => k.replace(/^offline\//, '')) }; },
    async read({ path: p }) { return fs.has(p) ? { text: fs.get(p) } : { text: null }; },
    async write({ path: p, text: t }) { fs.set(p, t); return { ok: true }; },
    async remove({ path: p }) { if (p.endsWith('/')) { for (const k of [...fs.keys()]) if (k.startsWith(p)) fs.delete(k); } else fs.delete(p); return { ok: true }; },
    async gunzip({ data }) { return { text: zlib.gunzipSync(Buffer.from(data, 'base64')).toString('utf8') }; },
  };
  const server = { 'books/ni-1.json': JSON.stringify({ a: 1 }), 'books/ni-2.json': JSON.stringify({ b: 2 }),
    'offline/bible/创.text.json.gz': zlib.gzipSync(Buffer.from(JSON.stringify({ '创1:1': '起初' }), 'utf8')) };
  const of = makeOffline({ backend: 'apk', native, store: makeApkStore(native), fetch: makeFetch(server), storage: fakeStorage() });
  await of.init();
  const meta = await of.download({ id: 'books:ni', type: 'books', rev: 'v1', files: [{ path: 'books/ni-1.json' }, { path: 'books/ni-2.json' }] });
  assert.strictEqual(meta.files.length, 2);
  assert.ok(fs.has('books/ni-1.json'), 'root=files/offline/ 下的相对路径');
  assert.ok(fs.has('offline-meta.json'));
  // P1-2 回归：真实清单 path 带 offline/ 前缀（data/offline 下）；重启后必须仍识别已装包
  await of.download({ id: 'bible:创', type: 'bible', rev: '1', files: [{ path: 'offline/bible/创.text.json.gz' }] });
  const ofReload = makeOffline({ backend: 'apk', native, store: makeApkStore(native), fetch: makeFetch(server), storage: fakeStorage() });
  await ofReload.init();
  assert.ok(ofReload.status('bible:创'), '重启后 gzip 离线包仍被识别（listPresent 口径统一）');
  assert.ok(await of.remove('bible:创'));
  const of2 = makeOffline({ backend: 'apk', native, store: makeApkStore(native), fetch: makeFetch(server), storage: fakeStorage() });
  await of2.init();
  assert.ok(of2.status('books:ni'));
  assert.ok(of2.isOfflinePath('http://localhost/data/books/ni-1.json'));
  assert.strictEqual(JSON.parse(await of2.decodeText('books/ni-1.json')).a, 1);
  assert.ok(await of2.remove('books:ni'));
  assert.ok(!fs.has('books/ni-1.json'));
  const of3 = makeOffline({ backend: 'apk', native, store: makeApkStore(native), fetch: makeFetch(server), storage: fakeStorage() });
  await of3.init();
  assert.strictEqual(of3.status('books:ni'), null);

  // APK：gz 包经注入 gunzip（返回 {text}）+ 中文文件名 + 删除一个包不删同目录其他包
  const gzServer = {
    'offline/bible/创.text.json.gz': gz({ '创1:1': '起初' }),
    'offline/bible/创.notes.json.gz': gz({ '创1:1': { 1: '注' } }),
    'offline/bible/出.text.json.gz': gz({ '出1:1': '埃及' }),
  };
  const of4 = makeOffline({ backend: 'apk', native, store: makeApkStore(native), fetch: makeFetch(gzServer), storage: fakeStorage(),
    degzip: async (b64) => ({ text: zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8') }) });
  await of4.init();
  await of4.download({ id: 'bible:创', type: 'bible', rev: '1', files: [{ path: 'offline/bible/创.text.json.gz' }, { path: 'offline/bible/创.notes.json.gz' }] });
  await of4.download({ id: 'bible:出', type: 'bible', rev: '1', files: [{ path: 'offline/bible/出.text.json.gz' }] });
  assert.strictEqual(of4.entryCount(), 2, '两个中文包并存');
  assert.strictEqual(JSON.parse(await of4.decodeText('offline/bible/创.text.json.gz'))['创1:1'], '起初', 'apk gz 解压返回 {text} 也兼容');
  assert.ok(await of4.remove('bible:创'));
  assert.strictEqual(of4.entryCount(), 1);
  assert.ok(of4.status('bible:出'), '删「创」包后「出」包仍在（不递归删共享目录）');
  assert.ok(fs.has('bible/出.text.json.gz'), '「出」的文件还在: ' + [...fs.keys()].join(','));
}

(async () => {
  try {
    await testWeb();
    console.log('✓ web 后端');
    await testBaseAbs();
    console.log('✓ 绝对 base（APK 远程站点下载）');
    await testApk();
    console.log('✓ apk 后端');
    await testInflateFallback();
    console.log('✓ 无 DecompressionStream 时的纯 JS inflate 兜底');
    console.log('offline-test 全部通过');
  } catch (e) {
    console.error('✗ offline-test 失败:', e && e.stack || e);
    process.exit(1);
  }
})();
