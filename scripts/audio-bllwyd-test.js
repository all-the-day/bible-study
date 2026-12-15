/* 《包罗万有的基督》合集专项：真实播放（OSS 直连）+ 深链 + 抽屉 / 移动端
   端口 8780（独立，8765 常被遗留服务器占用）

   本测试进 pre-push 全量门禁，**不能让 CDN 抖动变成假失败**（同 audio-test 的做法）：
   启动时探测 OSS 可达性，不可达时跳过第 2 项（真实播放推进），其余项仍全部断言。
   注意：探活失败时对「真实播放行为」零覆盖，别把它当保障。 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8780;
const OSS_PROBE = 'https://szkjweb.oss-cn-hangzhou.aliyuncs.com/k7q3mz9wd2/01_Chapter-01/01_Chapter-01.mp3';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, label, extra) => {
  console.log(`${label}:`, cond ? '✓' : '✗', extra === undefined ? '' : '| ' + extra);
  if (!cond) fail = 1;
};

// 轮询直到 fn() 返回真值（慢网下不靠固定 sleep 猜时序）
async function waitFor(page, fn, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
}

(async () => {
  let ossOk = false;
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(OSS_PROBE, { method: 'GET', headers: { Range: 'bytes=0-1023' }, signal: ctl.signal });
    ossOk = r.ok || r.status === 206;
  } catch (e) { ossOk = false; }
  console.log(`   （OSS 可达性: ${ossOk ? '可播' : '不可达 → 跳过真实播放项'}）`);

  let srv = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(1500);
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    page.on('pageerror', (e) => { console.log('JS 错误:', e.message); fail = 1; });
    // 深链直达新合集第 6 讲
    await page.goto(`http://127.0.0.1:${PORT}/index.html#/audio/bllwyd/6`, { waitUntil: 'networkidle2', timeout: 60000 });
    // 等目标讲次渲染出来再断言（慢网下启动数据可能还没就绪）
    const ready = await waitFor(page, () => {
      const t = document.querySelector('.au-title');
      return !!t && t.textContent.includes('美地测不透的丰富(三)');
    }, 30000);

    const r1 = await page.evaluate(() => ({
      title: (document.querySelector('.au-title') || {}).textContent,
      meta: (document.querySelector('.au-meta') || {}).textContent,
      book: document.querySelector('#bookName').textContent,
      crumb: document.querySelector('#chapterLabel').textContent,
      hash: location.hash,
      tracks: document.querySelectorAll('.au-track').length,
      // <audio> 是不在 DOM 里的单例（state.audioEl），从 state 取 src
      src: (state.audioEl && (state.audioEl.currentSrc || state.audioEl.src)) || '',
    }));
    ok(ready && r1.title === '美地测不透的丰富(三)食物(续)' && r1.book === '包罗万有的基督'
      && r1.hash === '#/audio/bllwyd/6' && r1.src.includes('k7q3mz9wd2/06_Chapter-06'),
      '1. 深链直达（第 6 讲 / OSS 新前缀）', JSON.stringify(r1));

    // 真实播放推进（OSS 不可达时跳过，避免网络抖动变成假失败）
    if (!ossOk) {
      console.log('2. 播放推进: - | 跳过（OSS 不可达）');
    } else {
      await page.evaluate(() => document.querySelector('[data-aplay]').click());
      await sleep(5000);
      const r2 = await page.evaluate(() => {
        const a = state.audioEl;
        return { cur: a.currentTime, dur: a.duration, t: (document.querySelector('#auTotal') || {}).textContent };
      });
      ok(r2.cur > 1 && r2.dur > 2000, '2. 播放推进（OSS 直连可播）', `cur=${r2.cur.toFixed(1)} dur=${r2.dur}`);
    }

    // 抽屉：两合集在列、当前在第 6 讲高亮
    // 1280px 下抽屉是停靠列（DRAWER_DOCK_MIN=1400 才收起），openNavDrawer() 不适用；
    // 直接用 renderDrawer() 重绘（与 ☰/crumb 同一入口）。不要在这里再 enterModule('audio')
    // ——同模块重入会重跑 enter()、按上一位置重算讲次，反而把当前讲次冲掉
    await page.evaluate(() => renderDrawer());
    // 右栏是 await ensureAudioCollection() 之后才填的（慢网可能 >1s），等到 .cur 出现再断言
    for (let i = 0; i < 20 && !(await page.evaluate(() => !!document.querySelector('#dwBody .dw-item.cur[data-r]'))); i++) {
      await sleep(300);
    }
    const r5 = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#dwBody .dw-item[data-r]')];
      const cur = items.find(x => x.classList.contains('cur'));
      return {
        colls: [...document.querySelectorAll('#dwBody .dw-item[data-ac]')].map(x => x.textContent.trim()),
        curR: cur ? cur.getAttribute('data-r') : null,
        foot: document.querySelectorAll('#dwFoot [data-t]').length,
      };
    });
    ok(r5.colls.includes('包罗万有的基督') && r5.curR === '6' && r5.foot === 0,
      '3. 抽屉双栏高亮当前讲次', JSON.stringify(r5));

    // 移动端不溢出
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await sleep(1200);
    const r6 = await page.evaluate(() => ({
      player: (document.querySelector('.au-player') || {}).getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    ok(!r6.overflow && r6.player > 300, '4. 移动端 390px 不溢出', JSON.stringify(r6));
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(fail ? '\n✗ 有失败项' : '\n全部通过');
  process.exit(fail);
})();
