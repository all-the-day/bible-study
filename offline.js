'use strict';

/* ============ 离线数据包（offline.js） ============
   把运行数据（经文 / 生命读经 / 书报 / 听抄 / 目录）按「整包」下载到本机，
   之后的阅读完全走本机副本，不再每次回源。

   两个后端（装配时决定）：
   - web（默认）：Cache Storage（独立 cache `bible-study-offline`）+ 元数据存 IndexedDB
     （不可用时退回 localStorage）。SW 只做「直通网络」，离线包只有本模块读写。
   - apk（Capacitor）：原生文件系统（OfflineStore 插件，见 config/android/）；没有该
     插件时退回 web 后端（WebView 的 Cache Storage）。

   包（pack）：{ id, type, rev, title, files:[{ path, size }] }
     - files 的 path 相对 data/（如 'offline/books/ni-1.json.gz'、'offline/bible/创.text.json.gz'）
     - 以 .gz 结尾的文件 = gzip 压缩的 JSON，存为 base64 文本；读取时解压
       （解压器：注入的 degzip 优先 → 浏览器 DecompressionStream → 纯 JS inflate 兜底（旧 Safari）；
        全都不可用才报错）
     - rev：线上数据版本；已装包 rev 与当前线上不同 → 可在线更新
   逻辑路径（供 fetchOffline / isOfflinePath / status 判断）：去掉 .gz 后的相对 data/ 路径，
   例如 'books/ni-1.json'、'bible/创.text.json'、'data/books/ni-1.json' 都认。
   本文件不碰 DOM，可独立 require 测试（scripts/offline-test.js）。 */

const OFFLINE_PREFIX = '__offline__/';

function decodeUriSafe(s) {
  try { return decodeURIComponent(s); } catch (e) { return s; }
}

/* ============ 纯 JS gzip 解压兜底（2026-12-27） ============
   iOS 15 Safari 没有 DecompressionStream（iOS 16+ 才有）、也没有 CompressionStream。
   离线包全是 gzip（build-offline.py 用 gzip.open），这里按 RFC 1951 写一个最小 inflate，
   让旧 Safari 也能解包。只做「解压」（不做压缩）。错误时抛错（下载校验失败 → 不落坏包）。 */
const GZIP_INFLATE = (function () {
  // ---- 位读取器（LSB-first） ----
  function BitReader(bytes, pos) {
    this.buf = bytes; this.pos = pos || 0; this.bit = 0;
  }
  BitReader.prototype.readBits = function (n) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.pos >= this.buf.length) throw new Error('gzip 数据截断');
      v |= ((this.buf[this.pos] >> this.bit) & 1) << i;
      this.bit++;
      if (this.bit === 8) { this.bit = 0; this.pos++; }
    }
    return v;
  };
  BitReader.prototype.alignByte = function () { if (this.bit) { this.bit = 0; this.pos++; } };
  BitReader.prototype.readByte = function () {
    if (this.pos >= this.buf.length) throw new Error('gzip 数据截断');
    return this.buf[this.pos++];
  };
  BitReader.prototype.readU16 = function () { return this.readByte() | (this.readByte() << 8); };
  BitReader.prototype.readU32 = function () {
    let v = 0;
    for (let i = 0; i < 4; i++) v |= this.readByte() << (8 * i);
    return v >>> 0;
  };

  // ---- 霍夫曼码表 ----
  // 构造「一次查表」表（RFC 1951 §3.2.2）。返回 { table, maxLen }，或抛错。
  // 校验：码空间不能 oversubscribed（left < 0 表示码太多）。
  // 表项：(len << 16) | sym，0 表示未定义（解码遇未定义码 → 后续 readSymbol 抛错）。
  function buildHuffman(lengths, what) {
    let maxLen = 0, numSyms = 0;
    for (let i = 0; i < lengths.length; i++) {
      const l = lengths[i];
      if (l > 15) throw new Error('gzip ' + (what || '') + '霍夫曼码长非法');
      if (l) { numSyms++; if (l > maxLen) maxLen = l; }
    }
    if (!numSyms) return { table: new Int32Array(1), maxLen: 0, empty: true };
    const count = new Uint16Array(maxLen + 1);
    for (let i = 0; i < lengths.length; i++) if (lengths[i]) count[lengths[i]]++;
    // 每个长度的起始码 + oversubscribed 检查
    const nextCode = new Uint16Array(maxLen + 2);
    let code = 0, left = 1;
    for (let bits = 1; bits <= maxLen; bits++) {
      left = (left << 1) - count[bits];
      if (left < 0) throw new Error('gzip ' + (what || '') + '霍夫曼码空间溢出');
      code = (code + count[bits - 1]) << 1;
      nextCode[bits] = code;
    }
    const size = 1 << maxLen;
    const table = new Int32Array(size);
    for (let sym = 0; sym < lengths.length; sym++) {
      const len = lengths[sym];
      if (!len) continue;
      let c = nextCode[len]++;
      let rev = 0;
      for (let b = 0; b < len; b++) { rev = (rev << 1) | (c & 1); c >>= 1; }
      const entry = (len << 16) | sym;
      for (let i = rev; i < size; i += (1 << len)) {
        if (table[i]) throw new Error('gzip ' + (what || '') + '霍夫曼码重复');
        table[i] = entry;
      }
    }
    return { table, maxLen };
  }
  function readSymbol(br, huff) {
    if (huff.empty) throw new Error('gzip 霍夫曼表为空');
    let acc = 0, len = 0;
    for (;;) {
      if (len >= huff.maxLen) throw new Error('gzip 霍夫曼码无效');
      acc |= br.readBits(1) << len;
      len++;
      const e = huff.table[acc & ((1 << huff.maxLen) - 1)];
      if (e && (e >>> 16) === len) return e & 0xffff;
    }
  }

  // 长度/距离表（RFC 1951 §3.2.5）
  const LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LEXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DEXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CLEN_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

  // ---- 分块输出缓冲（避免 JS number 数组逐字节的 8 倍内存尖峰；大文件解压才安全） ----
  function OutBuf() {
    this.chunks = []; this.cur = new Uint8Array(65536); this.len = 0; this.total = 0;
  }
  OutBuf.prototype._push = function (b) {
    if (this.len === this.cur.length) { this.chunks.push(this.cur); this.cur = new Uint8Array(65536); this.len = 0; }
    this.cur[this.len++] = b; this.total++;
  };
  OutBuf.prototype._get = function (back) {
    // 从末尾往回第 back 个字节（back = 1 即最后一个）
    if (back <= this.len) return this.cur[this.len - back];
    let rest = back - this.len;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      if (rest <= c.length) return c[c.length - rest];
      rest -= c.length;
    }
    throw new Error('gzip 距离越界');
  };
  OutBuf.prototype.toUint8Array = function () {
    const out = new Uint8Array(this.total);
    let p = 0;
    for (const c of this.chunks) { out.set(c, p); p += c.length; }
    out.set(this.cur.subarray(0, this.len), p);
    return out;
  };

  // ---- deflate 原流解压（返回 { bytes: Uint8Array, endPos, aligned }） ----
  function inflateRaw(bytes, startPos) {
    const br = new BitReader(bytes, startPos);
    const out = new OutBuf();
    let final = 0;
    while (!final) {
      final = br.readBits(1);
      const type = br.readBits(2);
      if (type === 0) {
        // 存储块（未压缩）
        br.alignByte();
        const len = br.readU16();
        const nlen = br.readU16();
        if ((len ^ 0xffff) !== nlen) throw new Error('gzip 存储块长度不符');
        for (let i = 0; i < len; i++) out._push(br.readByte());
      } else if (type === 1 || type === 2) {
        let litHuff, distHuff;
        if (type === 1) {
          const ll = new Uint8Array(288);
          for (let i = 0; i <= 143; i++) ll[i] = 8;
          for (let i = 144; i <= 255; i++) ll[i] = 9;
          for (let i = 256; i <= 279; i++) ll[i] = 7;
          for (let i = 280; i <= 287; i++) ll[i] = 8;
          litHuff = buildHuffman(ll, 'literal ');
          distHuff = buildHuffman(new Uint8Array(30).fill(5), 'distance ');
        } else {
          const hlit = br.readBits(5) + 257;
          const hdist = br.readBits(5) + 1;
          const hclen = br.readBits(4) + 4;
          if (hlit > 286 || hdist > 30) throw new Error('gzip 动态块码表长度越界');
          const clen = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) clen[CLEN_ORDER[i]] = br.readBits(3);
          const clenHuff = buildHuffman(clen, 'code-length ');
          const lens = new Uint8Array(hlit + hdist);
          for (let i = 0; i < hlit + hdist;) {
            const sym = readSymbol(br, clenHuff);
            if (sym < 16) { lens[i++] = sym; }
            else if (sym === 16) {
              if (i === 0) throw new Error('gzip 重复码无前值');
              const prev = lens[i - 1];
              let n = br.readBits(2) + 3;
              if (i + n > lens.length) throw new Error('gzip 重复码越界');
              while (n-- > 0) lens[i++] = prev;
            } else if (sym === 17) {
              let n = br.readBits(3) + 3;
              if (i + n > lens.length) throw new Error('gzip 重复码越界');
              while (n-- > 0) lens[i++] = 0;
            } else if (sym === 18) {
              let n = br.readBits(7) + 11;
              if (i + n > lens.length) throw new Error('gzip 重复码越界');
              while (n-- > 0) lens[i++] = 0;
            } else throw new Error('gzip code-length 符号非法');
          }
          litHuff = buildHuffman(lens.subarray(0, hlit), 'literal ');
          distHuff = buildHuffman(lens.subarray(hlit), 'distance ');
        }
        for (;;) {
          const sym = readSymbol(br, litHuff);
          if (sym < 256) out._push(sym);
          else if (sym === 256) break;
          else if (sym < 286) {
            const li = sym - 257;
            const len = LBASE[li] + br.readBits(LEXTRA[li]);
            const di = readSymbol(br, distHuff);
            if (di > 29) throw new Error('gzip 距离符号非法');
            const dist = DBASE[di] + br.readBits(DEXTRA[di]);
            if (dist > out.total) throw new Error('gzip 距离越界');
            for (let i = 0; i < len; i++) out._push(out._get(dist));
          } else throw new Error('gzip literal/length 符号非法');
        }
      } else {
        throw new Error('gzip 块类型无效');
      }
    }
    return { bytes: out.toUint8Array(), endPos: br.pos, aligned: br.bit === 0 };
  }

  // ---- CRC32（gzip trailer 校验） ----
  const CRC_TABLE = (function () {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // gzip 外壳：10 字节头（可选 FEXTRA/FNAME/FCOMMENT/FHCRC）+ 原始 deflate + 8 字节尾（CRC32/ISIZE）
  function gunzip(bytes) {
    if (bytes.length < 18) throw new Error('gzip 数据太短');
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('不是 gzip 数据');
    if (bytes[2] !== 8) throw new Error('gzip 压缩方式不支持');
    const flags = bytes[3];
    if (flags & 0xE0) throw new Error('gzip 头部标志保留位非零');
    let p = 10;
    if (flags & 4) { // FEXTRA
      if (p + 2 > bytes.length) throw new Error('gzip 数据截断');
      const xlen = bytes[p] | (bytes[p + 1] << 8); p += 2;
      if (p + xlen > bytes.length) throw new Error('gzip 数据截断');
      p += xlen;
    }
    if (flags & 8) { // FNAME
      while (p < bytes.length && bytes[p] !== 0) p++;
      if (p >= bytes.length) throw new Error('gzip 数据截断');
      p++;
    }
    if (flags & 16) { // FCOMMENT
      while (p < bytes.length && bytes[p] !== 0) p++;
      if (p >= bytes.length) throw new Error('gzip 数据截断');
      p++;
    }
    if (flags & 2) { // FHCRC
      if (p + 2 > bytes.length) throw new Error('gzip 数据截断');
      p += 2;   // 不校验头部 CRC（RFC 允许；离线包由我们生成，不依赖此项完整性）
    }
    if (p >= bytes.length) throw new Error('gzip 数据截断');
    const infl = inflateRaw(bytes, p);
    // trailer：8 字节（CRC32 LE + ISIZE LE），紧跟 deflate 流（按字节对齐后）
    let tp = infl.endPos;
    if (!infl.aligned) tp++;
    if (tp + 8 > bytes.length) throw new Error('gzip 缺少尾部校验');
    const wantCrc = (bytes[tp] | (bytes[tp + 1] << 8) | (bytes[tp + 2] << 16) | (bytes[tp + 3] << 24)) >>> 0;
    const wantSize = (bytes[tp + 4] | (bytes[tp + 5] << 8) | (bytes[tp + 6] << 16) | (bytes[tp + 7] << 24)) >>> 0;
    if ((infl.bytes.length >>> 0) !== wantSize) throw new Error('gzip 解压长度不符（ISIZE）');
    if (crc32(infl.bytes) !== wantCrc) throw new Error('gzip CRC32 校验失败（数据损坏）');
    return infl.bytes;
  }

  return { gunzip };
})();

function makeOffline(opts) {
  const o = opts || {};
  const base = o.base || 'data/';
  const fetchFn = o.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const backendName = o.backend || 'web';

  const store = o.store || (backendName === 'apk' && o.native ? makeApkStore(o.native) : makeWebStore(o));
  let packs = null;              // { packId: meta }
  let inited = false;            // 元数据已加载（isOfflinePath 同步查询依赖）
  const inflightPacks = {};      // packId → Promise（下载在途去重）
  const inflightFiles = {};      // 逻辑路径 → Promise（并发读同文件只读一次）
  const mem = new Map();         // 本次会话的解码缓存：逻辑路径 → { size, text }
  const memOrder = [];           // LRU 顺序
  const MEM_BUDGET = 48 * 1024 * 1024;   // 解码文本缓存上限（字节，防翻遍整本圣经撑爆内存）
  let usedBytes = null;          // 本机离线总字节（懒惰计算）
  let deGzipRaw = o.degzip || null;  // 注入的解压器：base64(b64) → Promise<string>（无 DecompressionStream 时用）

  // URL 里的中文/特殊字符可能被百分号编码（Cache Storage 的 key.url 就是编码后的）：
  // 统一解码一次，让「清单里的原始路径」与「URL 里的编码路径」对得上。
  // base 可能是相对（'data/'）也可能是绝对 URL（APK 用远程站点 'https://study.duoban.xyz/data/'）：
  // 逻辑路径只剥相对 'data/'（绝对 URL 的 pathname 在 fetchOffline 里另行剥 base 前缀）
  const relBase = base.startsWith('http') ? 'data/' : base;
  const rel = (path) => {
    let p = String(path || '').replace(/^\.?\//, '');
    p = decodeUriSafe(p);
    return p.startsWith(relBase) ? p.slice(relBase.length) : p;
  };
  // 逻辑路径：去 data/ 前缀 + 去 offline/ 前缀（gz 包都落在 data/offline/ 下）+ 去 .gz 后缀。
  // 压缩包文件（.gz）与原始未压缩文件是「同一份数据的两个名字」：
  //   offline/books/ni-1.json.gz  ↔  data/books/ni-1.json
  //   offline/bible/创.text.json.gz ↔ data/bible-text.json 的「创」书卷片段（按卷拆出来的）
  // 所以 .gz 的逻辑键统一加 'gz:' 前缀，与原始大文件（键为 'books/ni-1.json'）区分开——
  // 否则两者会撞名：装了按卷包时原始大文件的 URL 也会命中，返回的内容却不完整。
  function logical(path) {
    let p = rel(path);
    if (p.startsWith(OFFLINE_PREFIX)) p = p.slice(OFFLINE_PREFIX.length);
    const gz = /\.gz$/i.test(p);
    if (p.startsWith('offline/')) p = p.slice('offline/'.length);
    p = p.replace(/\.gz$/i, '');
    return gz ? 'gz:' + p : p;
  }
  function byteLen(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(s)).length;
    return Buffer.byteLength(String(s), 'utf8');
  }
  function normFile(f) {
    if (typeof f === 'string') return { path: rel(f), size: 0 };
    if (!f || !f.path) return null;
    return { path: rel(f.path), size: +f.size || 0 };
  }
  function bytesToB64(bytes) {
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return (typeof btoa === 'function') ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  }
  function b64ToBytes(b64) {
    const bin = (typeof atob === 'function') ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  /* 解压：bytes → 文本。注入解压器 → 浏览器 DecompressionStream('gzip')
     → 纯 JS inflate 兜底（iOS 15 Safari 没有 DecompressionStream，2026-12-27）。
     全都不行才抛错（下载校验失败 → 不落坏包）。 */
  async function gunzipText(bytes) {
    if (typeof deGzipRaw === 'function') {
      let out = await deGzipRaw(bytesToB64(bytes));
      if (out && typeof out === 'object' && 'text' in out) out = out.text;   // 原生插件返回 {text}
      if (out != null) return String(out);
    }
    if (typeof DecompressionStream === 'undefined') {
      // 旧 Safari（iOS 15 等）：没有流式解压 API，走纯 JS inflate
      return new TextDecoder('utf-8').decode(GZIP_INFLATE.gunzip(bytes));
    }
    let ds;
    try { ds = new DecompressionStream('gzip'); } catch (e) {
      // DecompressionStream 存在但构造失败（旧内核的半成品实现）：直接走纯 JS
      return new TextDecoder('utf-8').decode(GZIP_INFLATE.gunzip(bytes));
    }
    // 流管道的错误要显式接住：坏包时 Node 会产生未处理的流错误直接崩进程
    const writer = ds.writable.getWriter();
    const abort = (err) => { try { writer.abort(err); } catch (e) { /* 忽略 */ } };
    try {
      writer.write(bytes);
      writer.close().catch(abort);
      const ab = await new Response(ds.readable).arrayBuffer();
      return new TextDecoder('utf-8').decode(ab);
    } catch (e) {
      abort(e);
      // 兼容路径：Blob.stream() 走 gzip 解压（WebView 的 DecompressionStream 在部分旧内核不可用）
      try {
        if (typeof Blob === 'function' && typeof Response === 'function') {
          const blob = new Blob([bytes]);
          const out = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
          if (out != null) return out;
        }
      } catch (e2) { /* 忽略，抛原始错 */ }
      // 流式解压也失败（旧内核的 DecompressionStream 不可用）：再退纯 JS
      try {
        return new TextDecoder('utf-8').decode(GZIP_INFLATE.gunzip(bytes));
      } catch (e3) { /* 忽略，抛原始错 */ }
      throw e;
    }
  }

  /* ---- 元数据：以「本机确实存在」为准（元数据写了但文件被系统清掉 → 当未安装） ---- */
  async function loadMeta() {
    if (packs) return packs;
    let raw;
    // 超时保护：IndexedDB 打开被阻塞（多标签页等）不能把启动卡死在 splash 上；
    // 超时视为「没有离线包」（纯在线启动），下次 refresh/init 再试
    const withTimeout = (pr, ms) => Promise.race([
      pr,
      new Promise((resolve) => setTimeout(() => resolve({ __timeout: true }), ms)),
    ]);
    let timedOut = false;
    try { raw = await withTimeout(store.readMeta(), 4000); } catch (e) { raw = null; }
    if (raw && raw.__timeout) { raw = null; timedOut = true; }
    if (timedOut) {
      // 超时：显式试 localStorage 备用（store.readMeta 被卡住时它自己走不到备用）
      try { raw = JSON.parse((store.storage && store.storage.getItem('bible-study.offlineMeta')) || 'null'); } catch (e) { raw = null; }
      if (raw && typeof raw === 'object') {
        for (const id of Object.keys(raw)) if (!raw[id] || !Array.isArray(raw[id].files)) delete raw[id];
      }
    }
    raw = raw && typeof raw === 'object' ? raw : {};
    try {
      const present = await withTimeout(store.listPresent(Object.keys(raw).map(id => raw[id])), 4000);
      if (present && !present.__timeout) {
        for (const id of Object.keys(raw)) if (!present[id]) delete raw[id];
      }
    } catch (e) { /* 列表失败：乐观保留，读取失败自会降级 */ }
    if (timedOut && !Object.keys(raw).length) {
      // 两处都拿不到：本次当「无离线包」纯在线启动，但**不缓存空集合**（packs 保持 null → 下次 loadMeta 重读）
      return {};
    }
    packs = raw;
    inited = true;
    return packs;
  }
  async function saveMeta() {
    try { await store.writeMeta(packs || {}); } catch (e) { /* 元数据写失败不阻断阅读 */ }
  }
  async function refresh() {
    packs = null;
    inited = false;
    usedBytes = null;
    mem.clear(); memOrder.length = 0;
    return loadMeta();
  }
  async function init() {
    if (backendName === 'apk' && o.native && typeof o.native.ensure === 'function' && !init._apkDone) {
      init._apkDone = true;
      try { await o.native.ensure(); } catch (e) { /* 原生插件不可用：保持纯在线 */ }
    }
    return loadMeta();
  }

  // 逻辑路径属于哪个已装包（按逻辑键比较：装的是 .gz、查的是 .json 也能命中）
  function packOfPath(logicalPath) {
    if (!packs) return null;
    const key = logical(logicalPath);
    for (const id of Object.keys(packs)) {
      const m = packs[id];
      if (m && m.files && m.files.some(f => logical(f.path) === key)) return m;
    }
    return null;
  }

  /* ---- 解一个文件为文本（mem 缓存 + 在途去重 + .gz 解压） ---- */
  function fileEntry(key) {
    const m = packOfPath(key);
    if (!m) return null;
    return m.files.find(f => logical(f.path) === key) || null;
  }
  // 有界并发（顺序）解码队列：避免并发解压多个大文件把 WebView 内存/句柄打爆
  let _decodeQ = Promise.resolve();
  function enqueueDecode(fn) {
    const run = _decodeQ.then(fn, fn);
    _decodeQ = run.then(() => null, () => null);
    return run;
  }
  function decodeText(logicalPath) {
    const key = logical(logicalPath);
    if (mem.has(key)) {
      const e = mem.get(key);
      const i = memOrder.indexOf(key);
      if (i >= 0) memOrder.splice(i, 1);
      memOrder.push(key);
      return Promise.resolve(e.text);
    }
    if (inflightFiles[key]) return inflightFiles[key];
    const pr = enqueueDecode(async () => {
      const m = packOfPath(key);
      const f = fileEntry(key);
      if (!f) return null;
      const raw = await store.get(f.path);
      if (raw == null) {
        // 元数据说装了但文件读不出：作废该包（半包状态），下次走网络
        if (m && packs[m.id]) {
          delete packs[m.id];
          usedBytes = null;
          await saveMeta();
        }
        return null;
      }
      const text = /\.gz$/i.test(f.path) ? await gunzipText(b64ToBytes(raw)) : raw;
      putMem(key, { size: byteLen(text), text });
      return text;
    });
    inflightFiles[key] = pr;
    pr.then(() => { delete inflightFiles[key]; }, () => { delete inflightFiles[key]; });
    return pr;
  }
  function putMem(key, entry) {
    if (mem.has(key)) {
      const old = mem.get(key);
      if (old) { const i = memOrder.indexOf(key); if (i >= 0) memOrder.splice(i, 1); }
    }
    mem.set(key, entry);
    memOrder.push(key);
    let total = memOrder.reduce((s, k) => s + (mem.get(k) ? mem.get(k).size : 0), 0);
    while (total > MEM_BUDGET && memOrder.length > 1) {
      const k = memOrder.shift();
      const e = mem.get(k);
      if (e) total -= e.size;
      mem.delete(k);
    }
  }
  function peek(logicalPath) {
    const e = mem.get(logical(logicalPath));
    return e ? { size: e.size, text: e.text } : null;
  }

  /* ---- 给 app.js 的 fetch 拦截器：命中返回 Response，否则 null ----
     入参：'books/ni-1.json'（逻辑路径）/ 'data/books/ni-1.json' / 完整 URL。 */
  function fetchOffline(pathOrUrl) {
    if (!inited || !packs) return null;
    let p = String(pathOrUrl || '');
    try { p = decodeUriSafe(new URL(p, 'http://x/').pathname); } catch (e) { /* 直接当相对路径 */ }
    p = p.replace(/^\/+/, '');
    let target = p;
    if (p.startsWith(OFFLINE_PREFIX)) target = p.slice(OFFLINE_PREFIX.length);
    else if (p.startsWith(base)) target = p.slice(base.length);
    const key = logical(target);
    if (!packOfPath(key)) return null;
    return decodeText(key).then((text) => {
      if (text == null) return null;
      const ct = /\.json$/i.test(key) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
      if (typeof Response === 'function') return new Response(text, { status: 200, headers: { 'Content-Type': ct } });
      // 无 Response（老 WebView / node 测试）：给最小兼容对象
      return { ok: true, status: 200, headers: { get: (k) => (/content-type/i.test(k) ? ct : null) }, text: async () => text, json: async () => JSON.parse(text) };
    });
  }
  /* 同步版：只对已解码（mem 命中）的文件返回 Response 形对象，否则 null。
     ensureBibleData 合并按卷数据时先用它，避免再发异步请求。 */
  function fetchOfflineSync(pathOrUrl) {
    if (!inited || !packs) return null;
    let p = String(pathOrUrl || '');
    try { p = decodeUriSafe(new URL(p, 'http://x/').pathname); } catch (e) { /* 直接当路径 */ }
    p = p.replace(/^\/+/, '');
    let target = p;
    if (p.startsWith(OFFLINE_PREFIX)) target = p.slice(OFFLINE_PREFIX.length);
    else if (p.startsWith(base)) target = p.slice(base.length);
    const key = logical(target);
    const e = mem.get(key);
    if (!e) return null;
    const text = e.text;
    return { ok: true, status: 200, headers: { get: () => 'application/json; charset=utf-8' }, text: async () => text, json: async () => JSON.parse(text) };
  }

  /* ---- 本机状态查询 ---- */
  function status(id) { return (packs && packs[id]) || null; }
  function list() {
    if (!packs) return [];
    return Object.keys(packs).map(id => packs[id]);
  }
  function hasUpdate(pack) {
    const m = packs && packs[pack.id];
    if (!m) return false;
    return String(m.rev || '') !== String(pack.rev || '');
  }
  function hasPathSync(path) { return !!packOfPath(path); }
  async function hasPath(path) { await loadMeta(); return hasPathSync(path); }
  // 请求 URL 是否落在已装包内（app.js：装了就走离线副本，不再回源）
  function isOfflinePath(urlOrPath) {
    if (!inited || !packs) return false;
    let p = String(urlOrPath || '');
    try { p = decodeUriSafe(new URL(p, 'http://x/').pathname); } catch (e) { /* 直接当路径 */ }
    p = p.replace(/^\/+/, '');
    if (p.startsWith(OFFLINE_PREFIX)) p = p.slice(OFFLINE_PREFIX.length);
    else if (p.startsWith(base)) p = p.slice(base.length);
    return !!packOfPath(logical(p));
  }
  async function totalBytes() {
    await loadMeta();
    if (usedBytes == null) usedBytes = Object.keys(packs).reduce((s, id) => s + (+packs[id].bytes || 0), 0);
    return usedBytes;
  }
  function entryCount() { return packs ? Object.keys(packs).length : 0; }

  /* ---- 下载 / 更新（整包下载，全部成功后才替换本机旧副本） ---- */
  function download(pack, onProgress) {
    const id = pack && pack.id;
    if (!id) return Promise.reject(new Error('missing pack id'));
    if (inflightPacks[id]) return inflightPacks[id];
    // 首个 Promise 直接带 finally 清理并原样返回（不包新 Promise，在途去重可 === 比较）
    const p = runDownload(pack, onProgress).finally(() => { delete inflightPacks[id]; });
    inflightPacks[id] = p;
    return p;
  }
  async function fetchPackFiles(pack) {
    let files = pack.files;
    if (!files) {
      if (!pack.manifest) throw new Error('pack has no files');
      const r = await fetchFn(pack.manifest, { cache: 'no-store' });
      if (!r.ok) throw new Error('manifest ' + r.status);
      const m = await r.json();
      files = (m && m.files) || [];
    }
    return files.map(normFile).filter(Boolean);
  }
  async function runDownload(pack, onProgress) {
    const files = await fetchPackFiles(pack);
    const totalExpect = files.reduce((s, f) => s + (f.size || 0), 0);
    let done = 0, got = 0;
    const out = [];
    const report = (name) => {
      if (onProgress) onProgress({ id: pack.id, done, total: files.length, got, totalBytes: totalExpect, name: name || '' });
    };
    report('');
    // 大包不能把全部 base64 留在内存：每验完一个文件立即写 .tmp，字符串随即释放。
    // 全部成功后按路径原子替换正式文件，任何一步失败都保留旧包与旧元数据。
    try {
      for (const f of files) {
        const url = (pack.base || base) + f.path;
        const r = await fetchFn(url, { cache: 'no-store' });
        if (!r.ok) throw new Error('下载失败 ' + f.path + ' (' + r.status + ')');
        let stored, size;
        if (/\.gz$/i.test(f.path)) {
          const bytes = new Uint8Array(await r.arrayBuffer());
          let probe;
          try { probe = await gunzipText(bytes); } catch (e) { throw new Error('数据损坏 ' + f.path + '（无法解压）'); }
          try { JSON.parse(probe); } catch (e) { throw new Error('数据损坏 ' + f.path + '（内容不是 JSON）'); }
          stored = bytesToB64(bytes);
          size = bytes.byteLength;   // 进度统一按传输后的压缩字节数统计
        } else {
          const text = await r.text();
          // CF Pages 的 SPA fallback 会把 404 回成 200+HTML：JSON 按内容校验，防坏包写进离线区
          if (/\.json$/i.test(f.path)) {
            try { JSON.parse(text); } catch (e) { throw new Error('数据损坏 ' + f.path); }
          }
          stored = text;
          size = byteLen(text);
        }
        await store.put(f.path + '.tmp', stored);
        out.push({ path: f.path, size });
        done++; got += size;
        report(f.path);
      }
    } catch (e) {
      for (const f of out) await store.removeOne(f.path + '.tmp').catch(() => {});
      throw e;
    }
    // 先写正式文件再删 .tmp；旧元数据在新元数据写入前始终保留，prune 只清本包旧路径且不碰其他包。
    // 存储后端没有 rename 时逐文件从暂存读回，避免把整包内容重新留在内存。
    for (const f of out) {
      await store.move(f.path + '.tmp', f.path);
    }
    const meta = {
      id: pack.id, type: pack.type || pack.id, rev: String(pack.rev || ''),
      title: pack.title || pack.id, ts: Date.now(),
      bytes: out.reduce((s, f) => s + f.size, 0),
      files: out.map(f => ({ path: f.path, size: f.size })),
      paths: pack.paths || 'listed',
    };
    await loadMeta();
    packs[meta.id] = meta;
    usedBytes = null;
    await saveMeta();
    mem.clear(); memOrder.length = 0;   // 数据换了：内存里的旧文本作废
    // 新元数据落盘后才清理本包旧路径，避免 prune 删到尚未进入 meta 的正式文件。
    if (pack.paths !== 'all') await store.prune(pack, out.map(f => ({ path: f.path })));
    return meta;
  }

  /* ---- 删除 ---- */
  async function remove(id) {
    await loadMeta();
    const m = packs[id];
    if (!m) return false;
    if (inflightPacks[id]) { try { await inflightPacks[id]; } catch (e) { /* 在途失败也继续删 */ } }
    await store.remove(m);
    delete packs[id];
    usedBytes = null;
    await saveMeta();
    mem.clear(); memOrder.length = 0;
    return true;
  }
  async function removeAll() {
    await loadMeta();
    const ids = Object.keys(packs);
    for (const id of ids) await remove(id);
    return ids.length;
  }

  return {
    backend: backendName,
    store,
    init,
    refresh,
    setDegzip: (fn) => { deGzipRaw = fn; },
    decodeText,
    peek,
    fetchOffline,
    fetchOfflineSync,
    hasPath,
    hasPathSync,
    isOfflinePath,
    download,
    remove,
    removeAll,
    status,
    list,
    hasUpdate,
    entryCount,
    totalBytes,
    _packOfPath: (path) => { const m = packOfPath(path); return m ? m.id : null; },
    _resetForTest: () => { packs = null; usedBytes = null; inited = false; mem.clear(); memOrder.length = 0; for (const k in inflightPacks) delete inflightPacks[k]; for (const k in inflightFiles) delete inflightFiles[k]; },
  };
}

/* ---------------- Web 后端：Cache Storage + IndexedDB（失败退回 localStorage） ---------------- */
function makeWebStore(opts) {
  const o = opts || {};
  const CACHE_NAME = 'bible-study-offline';
  const DB_NAME = 'bible-study-offline-meta';
  const META_KEY = 'packs';
  const cachesApi = o.caches || (typeof caches !== 'undefined' ? caches : null);
  const idb = o.idb || null;   // 测试可注入
  const storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!cachesApi) throw new Error('Cache Storage 不可用');
  const origin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : 'http://localhost';
  const keyOf = (p) => origin + '/' + OFFLINE_PREFIX + p;

  function dbOpen() {
    if (idb) return Promise.resolve(idb);
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function dbGet(key) {
    const db = await dbOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbSet(key, val) {
    const db = await dbOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const store = {
    storage,
    async readMeta() {
      try {
        const v = await dbGet(META_KEY);
        if (v != null) return v;
      } catch (e) { /* IDB 不可用（隐私模式等）→ 走下面 */ }
      try { return JSON.parse((storage && storage.getItem('bible-study.offlineMeta')) || '{}'); } catch (e) { return {}; }
    },
    async writeMeta(m) {
      try { await dbSet(META_KEY, m); } catch (e) { /* 退回 localStorage */ }
      try { storage && storage.setItem('bible-study.offlineMeta', JSON.stringify(m)); } catch (e) { /* 忽略 */ }
    },
    // 给定待查 meta 列表，返回 { id: 该包文件是否齐全（抽查首尾文件） }
    async listPresent(metas) {
      const out = {};
      const c = await cachesApi.open(CACHE_NAME);
      for (const m of metas) {
        const files = (m && m.files) || [];
        if (!files.length) { out[m.id] = false; continue; }
        let ok = true;
        for (const f of files) if (!(await c.match(keyOf(f.path)))) { ok = false; break; }
        out[m.id] = ok;
      }
      return out;
    },
    async get(p) {
      const c = await cachesApi.open(CACHE_NAME);
      const res = await c.match(keyOf(p));
      return res ? await res.text() : null;
    },
    async put(p, text) {
      const c = await cachesApi.open(CACHE_NAME);
      const body = new Response(text, { headers: { 'Content-Type': /\.json$/i.test(p) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' } });
      await c.put(keyOf(p), body);
    },
    // prune：删除「本包不再需要的文件」——只动**不属于其他已装包**的文件（2026-12-20 修复：
    // 原实现按本包 keep 清整个 cache，下载第二个包会把第一个包全删光，只剩最后下的那个）
    async prune(pack, keepFiles) {
      if (pack.paths === 'all') return;
      const keep = new Set(keepFiles.map(f => f.path));
      // 其他已装包的文件（都保留）+ 本包要保留的
      let meta = {};
      try { meta = await (storage && storage.getItem('bible-study.offlineMeta') ? JSON.parse(storage.getItem('bible-study.offlineMeta')) : {}); } catch (e) {}
      for (const id of Object.keys(meta || {})) {
        if (id === pack.id) continue;
        for (const f of (meta[id] && meta[id].files) || []) keep.add(f.path);
      }
      const c = await cachesApi.open(CACHE_NAME);
      const keys = await c.keys();
      for (const req of keys) {
        const u = new URL(req.url);
        const p = decodeUriSafe(u.pathname.replace(/^\/__offline__\//, ''));
        if (!keep.has(p)) await c.delete(req);
      }
    },
    async remove(m) {
      const c = await cachesApi.open(CACHE_NAME);
      for (const f of (m.files || [])) await c.delete(keyOf(f.path));
    },
    async removeOne(p) {
      const c = await cachesApi.open(CACHE_NAME);
      await c.delete(keyOf(p));
    },
    async move(from, to) {
      const c = await cachesApi.open(CACHE_NAME);
      const res = await c.match(keyOf(from));
      if (!res) throw new Error('暂存文件丢失 ' + from);
      await c.put(keyOf(to), res);
      await c.delete(keyOf(from));
    },
  };
  return store;
}

/* ---------------- APK 后端：原生文件系统 ---------------- */
/* native 接口（app.js 装配时从 Capacitor 插件 OfflineStore 拿；插件缺失 → 不支持，不报错）：
     list(path) → string[]                        列出相对路径文件
     read(path) → string                          读文本
     write(path, text) → void                     写文本（自动建目录）
     remove(path) → void                          删目录或文件（以 / 结尾表示目录） */
function makeApkStore(native) {
  // native 插件的根目录已经是 files/offline/（Java ROOT='offline'），这里传相对该根的文件路径，
  // 不再加 'offline/' 前缀——否则落成 files/offline/offline/...（真机实测踩过 2026-12-21）
  const ROOT = '';
  const META = 'offline-meta.json';
  const storage = (typeof localStorage !== 'undefined') ? localStorage : null;
  // 返回的路径口径统一为 rel() 形式（去 data/ 前缀；清单 files[].path 原样是 'offline/bible/...'，
  // 而本地测试/简化调用也可能给 'books/...'——所以**比较时双方都过 rel()**，listAll 保持原生相对路径）。
  async function listAll() {
    // ★ Capacitor 插件方法只收**一个对象参数**（JS 侧的位置参数会被忽略）：
    //   native.list({ path }) / read({ path }) / write({ path, text }) / remove({ path }) / gunzip({ data })
    const r = await native.list({ path: ROOT });
    const files = Array.isArray(r) ? r : (r && r.files) || [];
    return files.map(f => String(f).replace(/^\.?\//, '').replace(/^offline\//, ''));
  }
  return {
    async readMeta() {
      try {
        let s = await native.read({ path: META });
        if (s && typeof s === 'object' && 'text' in s) s = s.text;
        if (s) return JSON.parse(s);
      } catch (e) { /* 走下面兜底 */ }
      try { return JSON.parse((storage && storage.getItem('bible-study.offlineMeta')) || '{}'); } catch (e) { return {}; }
    },
    async writeMeta(m) {
      try { await native.write({ path: META, text: JSON.stringify(m) }); } catch (e) { /* 忽略 */ }
      try { storage && storage.setItem('bible-study.offlineMeta', JSON.stringify(m)); } catch (e) { /* 忽略 */ }
    },
    async listPresent(metas) {
      const out = {};
      let all;
      try { all = new Set(await listAll()); } catch (e) { all = new Set(); }
      for (const m of metas) {
        const files = (m && m.files) || [];
        out[m.id] = files.length > 0 && files.every(f => all.has(String(f.path).replace(/^offline\//, '')));
      }
      return out;
    },
    async get(p) {
      try {
        const r = await native.read({ path: ROOT + String(p).replace(/^offline\//, '') });
        if (r == null) return null;
        return (typeof r === 'object' && 'text' in r) ? r.text : r;
      } catch (e) { return null; }
    },
    // p 是相对 data/ 的路径（如 'offline/bible/创.text.json.gz'）：去掉 'offline/' 前缀再交给 native
    // （native 根即 files/offline/；不能保留 'offline/'，否则双层 offline/offline/）
    async put(p, text) { await native.write({ path: ROOT + String(p).replace(/^offline\//, ''), text }); },
    async prune(pack, keepFiles) {
      const keep = new Set(keepFiles.map(f => String(f.path).replace(/^offline\//, '')));
      let all;
      try { all = await listAll(); } catch (e) { return; }
      let meta = {};
      try {
        const r = await native.read({ path: META });
        if (r && typeof r === 'object' && 'text' in r && r.text) meta = JSON.parse(r.text);
        else if (typeof r === 'string') meta = JSON.parse(r);
      } catch (e) {}
      if (!meta || !Object.keys(meta).length) {
        try { meta = JSON.parse((storage && storage.getItem('bible-study.offlineMeta')) || '{}'); } catch (e) { meta = {}; }
      }
      for (const id of Object.keys(meta || {})) {
        if (id === pack.id) continue;
        for (const f of (meta[id] && meta[id].files) || []) keep.add(String(f.path).replace(/^offline\//, ''));
      }
      for (const f of all) {
        if (f === META || keep.has(f) || /\.tmp$/i.test(f)) continue;
        try { await native.remove({ path: ROOT + f }); } catch (e) { /* 忽略 */ }
      }
      // 包切换完成后顺手清掉上次中断遗留的 .tmp（不属于任何已装包的正式文件）
      for (const f of all) {
        if (/\.tmp$/i.test(f)) { try { await native.remove({ path: ROOT + f }); } catch (e) { /* 忽略 */ } }
      }
    },
    async removeOne(p) { try { await native.remove({ path: ROOT + String(p).replace(/^offline\//, '') }); } catch (e) { /* 忽略 */ } },
    async move(from, to) {
      const src = ROOT + String(from).replace(/^offline\//, '');
      const dst = ROOT + String(to).replace(/^offline\//, '');
      let r;
      try { r = await native.read({ path: src }); } catch (e) { r = null; }
      if (r == null) throw new Error('暂存文件丢失 ' + from);
      const text = (typeof r === 'object' && 'text' in r) ? r.text : r;
      await native.write({ path: dst, text });
      await native.remove({ path: src }).catch(() => {});
    },
    async remove(m) {
      // 逐个删本包的文件（★ 不能删父目录：native.remove 对目录是递归删，
      // 会连共享目录里的其他包一起清掉——如删一卷经文会把整个 offline/bible/ 删光）
      for (const f of (m.files || [])) {
        try { await native.remove({ path: ROOT + String(f.path).replace(/^offline\//, '') }); } catch (e) { /* 忽略 */ }
      }
    },
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { makeOffline, makeWebStore, makeApkStore, OFFLINE_PREFIX, GZIP_INFLATE };
}
if (typeof window !== 'undefined') window.BibleOffline = { makeOffline, makeWebStore, makeApkStore, OFFLINE_PREFIX, GZIP_INFLATE };
