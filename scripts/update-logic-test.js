/* update.js 下载与版本检查逻辑本地模拟测试：mock 原生插件和 fetch，
 * 验证原生下载 fallback、进度、listener 清理、APK 清理与 manifest 失败重试。
 * 用法：node scripts/update-logic-test.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8766;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  let browser;
  let failed = 0;
  const check = (name, ok, extra) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' | ' + extra : ''}`);
    if (!ok) failed++;
  };

  try {
    await new Promise((r) => setTimeout(r, 1500));
    const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
    browser = await puppeteer.launch({
      executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless: 'new',
      args: ['--no-sandbox'],
    });
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 15000 });
    const source = fs.readFileSync(path.join(ROOT, 'update.js'), 'utf8');

    /* 场景 1：首源成功，进度透传，安装与监听清理完整 */
    const r1 = await page.evaluate(async ({ source }) => {
      const calls = [];
      const listeners = [];
      const fileNames = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url, fileName }) => {
              calls.push('download:' + url.replace('https://', '').split('/')[0]);
              fileNames.push(fileName);
              if (url.startsWith('https://github.com')) {
                listeners.forEach((l) => l.ev === 'progress' && l.cb({ fraction: 0.5 }));
                return new Promise((resolve) => setTimeout(() => {
                  listeners.forEach((l) => l.ev === 'progress' && l.cb({ fraction: 1 }));
                  resolve({ uri: '/cache/downloads/test.apk' });
                }, 30));
              }
              return Promise.reject({ message: 'timeout' });
            },
            install: ({ filePath }) => { calls.push('install:' + filePath); return Promise.resolve({ message: 'ok' }); },
            addListener: (ev, cb) => { listeners.push({ ev, cb }); return Promise.resolve({ remove() {} }); },
            removeAllListeners: () => { calls.push('removeAllListeners'); listeners.length = 0; },
          },
        },
      };
      eval(source);
      const progress = [];
      const res = await window.BibleStudyUpdate.download(
        { downloadUrl: 'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study.apk' },
        (f) => progress.push(f),
      );
      return { res, calls, progress, fileNames, listenerCount: listeners.length };
    }, { source });
    check('场景1 首源下载与安装成功', r1.res.ok === true
      && r1.calls.includes('install:/cache/downloads/test.apk'));
    check('场景1 进度事件完整透传', same(r1.progress, [0.5, 1]), r1.progress.join(', '));
    check('场景1 监听器已清理', r1.listenerCount === 0
      && r1.calls.filter((x) => x === 'removeAllListeners').length >= 2
      && r1.calls.lastIndexOf('removeAllListeners') < r1.calls.findIndex((x) => x.startsWith('install:')));
    check('场景1 无版本时沿用固定兜底文件名', same(r1.fileNames, ['bible-study-update.apk']));

    /* 场景 2：直连与镜像 1 失败，镜像 2 成功 */
    const r2 = await page.evaluate(async ({ source }) => {
      const calls = [];
      const listeners = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url }) => {
              calls.push(url.replace('https://', '').split('/')[0]);
              if (url.startsWith('https://github.com')) return Promise.reject({ message: 'timeout' });
              if (url.startsWith('https://gh-proxy.com')) return Promise.reject({ message: 'HTTP 403' });
              return Promise.resolve({ uri: '/cache/downloads/test.apk' });
            },
            install: ({ filePath }) => { calls.push('install:' + filePath); return Promise.resolve({ message: 'ok' }); },
            addListener: (ev, cb) => { listeners.push({ ev, cb }); return Promise.resolve({ remove() {} }); },
            removeAllListeners: () => { calls.push('removeAllListeners'); listeners.length = 0; },
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({ downloadUrl: 'https://github.com/x/y.apk' });
      return { res, calls, listenerCount: listeners.length };
    }, { source });
    check('场景2 按直连、镜像1、镜像2顺序切换', same(r2.calls.filter((x) => !x.startsWith('install:') && x !== 'removeAllListeners'), [
      'github.com', 'gh-proxy.com', 'ghproxy.net',
    ]), r2.calls.join(' → '));
    check('场景2 镜像成功后只安装一次', r2.res.ok === true
      && r2.calls.filter((x) => x.startsWith('install:')).length === 1);
    check('场景2 完成后清理监听器', r2.listenerCount === 0
      && r2.calls.filter((x) => x === 'removeAllListeners').length >= 2
      && r2.calls.lastIndexOf('removeAllListeners') < r2.calls.findIndex((x) => x.startsWith('install:')));

    /* 场景 3：三个候选全部失败，保留首个超时错误且不安装 */
    const r3 = await page.evaluate(async ({ source }) => {
      const calls = [];
      const listeners = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: () => { calls.push('download'); return Promise.reject({ message: 'timeout' }); },
            install: () => { calls.push('install'); return Promise.resolve({}); },
            addListener: (ev, cb) => { listeners.push({ ev, cb }); return Promise.resolve({ remove() {} }); },
            removeAllListeners: () => { calls.push('removeAllListeners'); listeners.length = 0; },
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({ downloadUrl: 'https://github.com/x/y.apk' });
      return { res, calls, listenerCount: listeners.length };
    }, { source });
    check('场景3 全部失败时恰好尝试三个候选', r3.calls.filter((x) => x === 'download').length === 3);
    check('场景3 全部失败返回超时且不安装', r3.res.ok === false
      && /下载超时/.test(r3.res.msg || '') && !r3.calls.includes('install'));
    check('场景3 失败后清理监听器', r3.listenerCount === 0
      && r3.calls[r3.calls.length - 1] === 'removeAllListeners');

    /* 场景 4：所有镜像候选与原生下载参数都保留版本化文件名 */
    const r4 = await page.evaluate(async ({ source }) => {
      const urls = [];
      const fileNames = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url, fileName }) => {
              urls.push(url);
              fileNames.push(fileName);
              if (!url.startsWith('https://ghproxy.net')) return Promise.reject({ message: 'timeout' });
              return Promise.resolve({ uri: '/cache/t.apk' });
            },
            install: () => Promise.resolve({ message: 'ok' }),
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      await window.BibleStudyUpdate.download({
        version: '1.0.26',
        downloadUrl: 'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study-v1.0.26.apk',
      });
      return { urls, fileNames };
    }, { source });
    check('场景4 直连与两个镜像共三个候选（OSS 主源已下线）', r4.urls.length === 3, JSON.stringify(r4.urls));
    check('场景4 首个候选就是 GitHub 直连资产', r4.urls[0] === 'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study-v1.0.26.apk', r4.urls[0]);
    check('场景4 不再出现 OSS 候选', r4.urls.every((u) => !/aliyuncs\.com/.test(u)), JSON.stringify(r4.urls));
    check('场景4 所有候选 URL 带版本化文件名', r4.urls.every((u) => /bible-study-v1\.0\.26\.apk/.test(u)), JSON.stringify(r4.urls));
    check('场景4 原生下载参数带版本化文件名', same(r4.fileNames, Array(3).fill('bible-study-v1.0.26.apk')), JSON.stringify(r4.fileNames));

    /* 场景 4b：首个候选（GitHub 直连）成功后不再请求任何镜像 */
    const r4b = await page.evaluate(async ({ source }) => {
      const calls = [];
      const fileNames = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url, fileName }) => {
              calls.push(url);
              fileNames.push(fileName);
              if (!url.startsWith('https://github.com/')) {
                return Promise.reject({ message: '不应请求镜像' });
              }
              return Promise.resolve({ uri: '/cache/downloads/direct.apk' });
            },
            install: ({ filePath }) => { calls.push('install:' + filePath); return Promise.resolve({ message: 'ok' }); },
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({
        version: '1.0.65',
        downloadUrl: 'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study-v1.0.65.apk',
      });
      return { res, calls, fileNames };
    }, { source });
    check('场景4b 首源（GitHub 直连）成功后不请求镜像', r4b.res.ok === true && r4b.calls.length === 2
      && r4b.calls[0] === 'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study-v1.0.65.apk'
      && r4b.calls[1] === 'install:/cache/downloads/direct.apk', r4b.calls.join(' → '));
    check('场景4b 本地文件名与版本一致', same(r4b.fileNames, ['bible-study-v1.0.65.apk']));

    /* 场景 5：只保留当前包；固定名作为历史包可删，作为当前兜底包时保留 */
    const r5 = await page.evaluate(async ({ source }) => {
      const reads = [];
      const deleted = [];
      const fileNames = [];
      const files = [
        { name: 'bible-study-v2.0.0.apk' },
        { name: 'bible-study-update.apk' },
        { name: 'bible-study-v1.0.0.apk' },
        { name: 'notes.txt' },
      ];
      window.Capacitor = {
        isNativePlatform: () => true,
        Filesystem: {
          readdir: ({ directory, path }) => {
            reads.push(directory + ':' + path);
            return Promise.resolve({ files });
          },
          deleteFile: ({ directory, path }) => {
            deleted.push(directory + ':' + path);
            return Promise.resolve();
          },
        },
        Plugins: {
          ApkInstaller: {
            download: ({ fileName }) => {
              fileNames.push(fileName);
              return Promise.resolve({ uri: '/cache/downloads/current.apk' });
            },
            install: () => Promise.resolve({ message: 'ok' }),
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      const latest = {
        version: '2.0.0',
        downloadUrl: 'https://github.com/x/bible-study-v2.0.0.apk',
      };
      const res = await window.BibleStudyUpdate.download(latest);
      await new Promise((r) => setTimeout(r, 30));
      const versionedDeleted = deleted.slice();
      deleted.length = 0;
      await window.BibleStudyUpdate.download({ downloadUrl: 'https://github.com/x/bible-study-update.apk' });
      await new Promise((r) => setTimeout(r, 30));
      return { res, reads, deleted, versionedDeleted, fileNames };
    }, { source });
    check('场景5 CACHE 与 DATA 的 downloads 均检查', same(r5.reads.slice(0, 2), [
      'CACHE:downloads', 'DATA:downloads',
    ]));
    check('场景5 历史固定名与旧版本 APK 均删除', same(r5.versionedDeleted, [
      'CACHE:downloads/bible-study-update.apk',
      'CACHE:downloads/bible-study-v1.0.0.apk',
      'DATA:downloads/bible-study-update.apk',
      'DATA:downloads/bible-study-v1.0.0.apk',
    ]), r5.versionedDeleted.join(', '));
    check('场景5 当前版本包与非 APK 未删除', !r5.versionedDeleted.some((x) => /v2\.0\.0|notes\.txt/.test(x)));
    check('场景5 当前固定兜底包保留，其他 APK 仍清理', r5.deleted.length === 4
      && !r5.deleted.some((x) => x.endsWith('/bible-study-update.apk'))
      && r5.deleted.every((x) => /bible-study-v(?:1\.0\.0|2\.0\.0)\.apk$/.test(x)));

    /* 场景 6：manifest 失败不缓存占位版本，后续检查重试且同版本不误报。
       OSS 清单也一并失败 → 走 GitHub 兜底（两个源都试） */
    const r6 = await page.evaluate(async ({ source }) => {
      let manifestAttempts = 0;
      let apiAttempts = 0;
      let ossAttempts = 0;
      window.BIBLE_SKIP_UPDATE = false;
      window.fetch = (url) => {
        if (url === 'manifest.json') {
          manifestAttempts++;
          if (manifestAttempts === 1) return Promise.reject(new Error('temporary failure'));
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ version: '1.0.64' }) });
        }
        if (url.includes('aliyuncs.com')) {
          ossAttempts++;
          return Promise.reject(new Error('oss down'));
        }
        if (url.includes('api.github.com')) {
          apiAttempts++;
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({
              name: '读经 v1.0.64 · 云同步版', tag_name: 'bible-study-main',
              body: '', html_url: '', assets: [],
            }),
          });
        }
        return Promise.reject(new Error('unexpected ' + url));
      };
      eval(source);
      const first = await window.BibleStudyUpdate.check();
      const second = await window.BibleStudyUpdate.check();
      const cached = await window.BibleStudyUpdate.localVersion();
      return { first, second, cached, manifestAttempts, apiAttempts, ossAttempts };
    }, { source });
    check('场景6 manifest 首次失败时检查失败而非误报更新', r6.first === null);
    check('场景6 第二次重试成功且同版本不提示更新', !!r6.second
      && r6.second.current === '1.0.64' && r6.second.hasUpdate === false);
    check('场景6 有效版本只读取一次并缓存', r6.cached === '1.0.64'
      && r6.manifestAttempts === 2 && r6.apiAttempts === 2);
    check('场景6 OSS 清单不可达时回落 GitHub release', r6.ossAttempts === 2
      && r6.second.latest.source === undefined && r6.second.latest.version === '1.0.64');

    /* 场景 7：OSS 清单优先于 GitHub（检查更快、不受 API 配额影响） */
    const r7 = await page.evaluate(async ({ source }) => {
      let apiAttempts = 0;
      let ossUrl = null;
      window.BIBLE_SKIP_UPDATE = false;
      window.fetch = (url) => {
        if (url === 'manifest.json') {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ version: '1.0.70' }) });
        }
        if (url.includes('aliyuncs.com')) {
          ossUrl = url;
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({
              version: '1.0.76',
              key: 'jsd7k2pqxe/bible-study-v1.0.76.bin',
              bytes: 30000000,
              sha256: 'abc',
            }),
          });
        }
        if (url.includes('api.github.com')) { apiAttempts++; return Promise.reject(new Error('should not')); }
        return Promise.reject(new Error('unexpected ' + url));
      };
      eval(source);
      const res = await window.BibleStudyUpdate.check();
      return { res, apiAttempts, ossUrl };
    }, { source });
    check('场景7 OSS 清单可达时不请求 GitHub API', r7.apiAttempts === 0
      && Array.isArray(r7.ossUrl) === false && /aliyuncs\.com\/jsd7k2pqxe\/bible-study\.json$/.test(r7.ossUrl || ''), String(r7.ossUrl));
    check('场景7 版本取自 OSS 清单并判定有更新', !!r7.res && r7.res.hasUpdate === true
      && r7.res.latest.version === '1.0.76' && r7.res.latest.source === 'oss');
    check('场景7 下载地址指向 OSS 版本化 .bin', r7.res.latest.downloadUrl
      === 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/jsd7k2pqxe/bible-study-v1.0.76.bin',
      r7.res.latest.downloadUrl);

    /* 场景 8：OSS 候选排第一，其后是 GitHub 直连 + 两个镜像；OSS 失败自动回落 */
    const r8 = await page.evaluate(async ({ source }) => {
      const urls = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url }) => {
              urls.push(url);
              if (url.includes('aliyuncs.com')) return Promise.reject({ message: 'HTTP 404' });
              if (!url.startsWith('https://gh-proxy.com')) return Promise.reject({ message: 'timeout' });
              return Promise.resolve({ uri: '/cache/t.apk' });
            },
            install: () => Promise.resolve({ message: 'ok' }),
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({
        version: '1.0.77',
        source: 'oss',
        downloadUrl: 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/jsd7k2pqxe/bible-study-v1.0.77.bin',
      });
      return { res, urls };
    }, { source });
    check('场景8 OSS 候选排第一', r8.urls[0] === 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/jsd7k2pqxe/bible-study-v1.0.77.bin', r8.urls[0]);
    check('场景8 OSS 地址不套镜像 host、其后回落 GitHub 链', same(r8.urls.slice(1), [
      'https://github.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study.apk',
      'https://gh-proxy.com/all-the-day/bible-study/releases/download/bible-study-main/bible-study.apk',
    ]), r8.urls.join(' → '));
    check('场景8 OSS 失败后镜像成功安装', r8.res.ok === true && r8.urls.length === 3);

    /* 场景 8b：OSS 首源成功即止，不再请求 GitHub */
    const r8b = await page.evaluate(async ({ source }) => {
      const urls = [];
      const fileNames = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url, fileName }) => {
              urls.push(url);
              fileNames.push(fileName);
              return Promise.resolve({ uri: '/cache/downloads/oss.apk' });
            },
            install: ({ filePath }) => { urls.push('install:' + filePath); return Promise.resolve({ message: 'ok' }); },
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({
        version: '1.0.77',
        source: 'oss',
        downloadUrl: 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/jsd7k2pqxe/bible-study-v1.0.77.bin',
      });
      return { res, urls, fileNames };
    }, { source });
    check('场景8b OSS 成功后只请求一次并安装', r8b.res.ok === true && r8b.urls.length === 2
      && r8b.urls[1] === 'install:/cache/downloads/oss.apk', r8b.urls.join(' → '));
    check('场景8b 本地文件名仍是 .apk（OSS 对象是 .bin）', same(r8b.fileNames, ['bible-study-v1.0.77.apk']), JSON.stringify(r8b.fileNames));

    /* 场景 8c：OSS 与直连、镜像 1 全失败，最后落到 ghproxy.net（兜底链末端可达） */
    const r8c = await page.evaluate(async ({ source }) => {
      const urls = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          ApkInstaller: {
            download: ({ url }) => {
              urls.push(url);
              if (!url.startsWith('https://ghproxy.net')) return Promise.reject({ message: 'timeout' });
              return Promise.resolve({ uri: '/cache/t.apk' });
            },
            install: () => Promise.resolve({ message: 'ok' }),
            addListener: () => Promise.resolve({ remove() {} }),
            removeAllListeners: () => {},
          },
        },
      };
      eval(source);
      const res = await window.BibleStudyUpdate.download({
        version: '1.0.77',
        source: 'oss',
        downloadUrl: 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/jsd7k2pqxe/bible-study-v1.0.77.bin',
      });
      return { res, urls };
    }, { source });
    check('场景8c 末端 ghproxy.net 仍能兜住', r8c.res.ok === true && r8c.urls.length === 4
      && r8c.urls[3].startsWith('https://ghproxy.net/'), r8c.urls.join(' → '));

    console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项失败`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
