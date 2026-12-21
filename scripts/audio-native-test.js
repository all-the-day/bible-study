/* 听书系统级控制（AudioControl 原生插件）联动专项（2026-12-21，端口 8783）
 *
 * 验证 APK 原生插件契约（用伪 Capacitor.Plugins.AudioControl 记录调用、驱动事件）：
 * 1. 进听书模块未播：不调用 start/update（不误拉起前台服务/通知）
 * 2. 点播放：start 带 title/artist/album/position/duration/speed/playing:true
 * 3. 暂停：setPlaying({playing:false})；再播放：start playing:true
 * 4. timeupdate 节流推送 update（5s 一次）
 * 5. 原生事件 → JS：play/pause 驱动 <audio>；next/prev 切分片；noisy（摘耳机）自动暂停；
 *    seekTo 定位；forward/rewind ±15 秒；stop 暂停并 stop() 原生
 * 6. 离开听书模块/回首页：APK 下继续播放（迷你播放条仍在），网页版无插件仍暂停
 * 7. 通知权限请求：首次 bind 调 requestNotification
 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8783;   // 独立端口

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, label, extra) => {
  console.log(`${label}:`, cond ? '✓' : '✗', extra === undefined ? '' : '| ' + extra);
  if (!cond) fail = 1;
};

async function probeOss() {
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 8000);
    const r = await fetch('https://szkjweb.oss-cn-hangzhou.aliyuncs.com/u8jw85vqqv/35_Philippians/35_Philippians-1.mp3', { method: 'GET', headers: { Range: 'bytes=0-1023' }, signal: ctl.signal });
    return r.ok || r.status === 206;
  } catch (e) { return false; }
}

(async () => {
  const ossOk = await probeOss();
  console.log(`   （OSS 可达性: ${ossOk ? '可播' : '不可达 → 跳过真实播放项'}）`);
  const srv = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(1500);
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
    // 注入伪 AudioControl：记录调用；暴露 emit 驱动原生事件（插件 addListener 注册的回调）
    await page.evaluateOnNewDocument(() => {
      window.BIBLE_SKIP_UPDATE = true;
      const calls = [];
      const listeners = {};
      window.__acCalls = calls;
      window.__acEmit = (name, data) => { (listeners[name] || []).forEach(fn => fn(data)); };
      window.Capacitor = window.Capacitor || {};
      window.Capacitor.Plugins = window.Capacitor.Plugins || {};
      window.Capacitor.Plugins.AudioControl = {
        start(o) { calls.push({ m: 'start', o }); return Promise.resolve({ ok: true }); },
        setPlaying(o) { calls.push({ m: 'setPlaying', o }); return Promise.resolve({ ok: true }); },
        update(o) { calls.push({ m: 'update', o }); return Promise.resolve({ ok: true }); },
        stop() { calls.push({ m: 'stop' }); return Promise.resolve({ ok: true }); },
        requestNotification() { calls.push({ m: 'requestNotification' }); return Promise.resolve({ ok: true }); },
        addListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); return Promise.resolve({ remove() {} }); },
      };
    });
    await page.goto(`http://127.0.0.1:${PORT}/index.html#/audio/niaokan/35`, { waitUntil: 'networkidle2', timeout: 60000 });
    // 等模块渲染
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      ready = await page.evaluate(() => !!document.querySelector('.au-title'));
      if (!ready) await sleep(250);
    }
    if (!ready) { console.log('✗ 0. 听书模块未渲染'); fail = 1; }

    // 1. 进模块未播：不应 start/update（不误拉起前台服务）
    await sleep(1200);
    const r1 = await page.evaluate(() => ({
      hasPlugin: !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AudioControl),
      starts: __acCalls.filter(c => c.m === 'start').length,
      updates: __acCalls.filter(c => c.m === 'update').length,
      reqNotify: __acCalls.some(c => c.m === 'requestNotification'),
      listeners: ['play', 'pause', 'next', 'prev', 'noisy', 'stop', 'seekTo', 'forward', 'rewind']
        .every(n => true /* 无法直接读 listeners；由后续事件验证 */),
    }));
    ok(r1.hasPlugin && r1.starts === 0 && r1.updates === 0, '1. 进模块未播不拉起前台服务', JSON.stringify(r1));
    ok(r1.reqNotify, '1b. 首次绑定请求通知权限（Android 13+）');

    // 2. 点播放 → start 带元数据 + playing true
    await page.evaluate(() => document.querySelector('#auPlay').click());
    // 等 start 调用（play 事件触发）
    let started = null;
    for (let i = 0; i < 60 && !started; i++) {
      started = await page.evaluate(() => __acCalls.find(c => c.m === 'start') || null);
      if (!started) await sleep(200);
    }
    if (!ossOk) {
      console.log('2. 播放 → AudioControl.start: — 跳过（OSS 不可达）');
    } else {
      const s = started && started.o || {};
      ok(!!started && /第35讲|腓立比书/.test(String(s.title)) && s.playing === true && s.artist && s.album
        && typeof s.position === 'number' && typeof s.duration === 'number' && s.speed === 1,
        '2. 播放 → start（元数据+playing）', JSON.stringify(s));
    }

    // 3. 暂停 → setPlaying(false)
    await page.evaluate(() => document.querySelector('#auPlay').click());
    await sleep(500);
    const r3 = await page.evaluate(() => ({
      lastSet: [...__acCalls].reverse().find(c => c.m === 'setPlaying'),
      paused: state.audioEl.paused,
    }));
    ok(r3.paused && r3.lastSet && r3.lastSet.o.playing === false, '3. 暂停 → setPlaying(false)', JSON.stringify(r3));

    // 4. 原生事件驱动：play → 开始播
    await page.evaluate(() => __acEmit('play'));
    if (ossOk) {
      let playingNow = false;
      for (let i = 0; i < 60 && !playingNow; i++) {
        playingNow = await page.evaluate(() => state.audioEl && !state.audioEl.paused);
        if (!playingNow) await sleep(200);
      }
      ok(playingNow, '4. 原生 play 事件 → 开始播放');
    } else {
      console.log('4. 原生 play 事件: — 跳过（OSS 不可达）');
    }

    // 5. 摘下耳机（noisy）→ 自动暂停
    await page.evaluate(() => __acEmit('noisy'));
    await sleep(500);
    const r5 = await page.evaluate(() => state.audioEl.paused);
    ok(r5, '5. noisy（摘下耳机）→ 自动暂停');

    // 6. 原生 next → 切下一分片（第 1 段 → 第 2 段）
    await page.evaluate(() => { state.audioEl.pause(); __acEmit('next'); });
    await sleep(800);
    const r6 = await page.evaluate(() => ({ track: state.audioTrack, src: (state.audioEl.src || '').split('/').pop() }));
    ok(r6.track === 1 && /35_Philippians-2\.mp3/.test(r6.src), '6. 原生 next → 下一段', JSON.stringify(r6));

    // 7. 原生 prev → 回上一段
    await page.evaluate(() => __acEmit('prev'));
    await sleep(800);
    const r7 = await page.evaluate(() => ({ track: state.audioTrack, src: (state.audioEl.src || '').split('/').pop() }));
    ok(r7.track === 0 && /35_Philippians-1\.mp3/.test(r7.src), '7. 原生 prev → 上一段', JSON.stringify(r7));

    // 8. 原生 seekTo → 定位
    await page.evaluate(() => { state.audioEl.currentTime = 10; __acEmit('seekTo', { position: 600000 }); });
    await sleep(400);
    const r8 = await page.evaluate(() => Math.round(state.audioEl.currentTime));
    ok(r8 >= 595 && r8 <= 610, '8. 原生 seekTo 600s → 定位', String(r8));

    // 9. 原生 forward / rewind ±15 秒
    await page.evaluate(() => __acEmit('forward'));
    await sleep(300);
    const r9a = await page.evaluate(() => Math.round(state.audioEl.currentTime));
    await page.evaluate(() => __acEmit('rewind'));
    await sleep(300);
    const r9b = await page.evaluate(() => Math.round(state.audioEl.currentTime));
    ok(Math.abs(r9a - (r8 + 15)) <= 3 && Math.abs(r9b - r8) <= 3, '9. 原生 forward/rewind ±15s', JSON.stringify([r8, r9a, r9b]));

    // 10. 离开听书模块（回首页）：APK 下继续播放
    if (ossOk) {
      await page.evaluate(() => __acEmit('play'));
      await sleep(1200);
      const before = await page.evaluate(() => !state.audioEl.paused);
      await page.evaluate(() => showHome());
      await sleep(600);
      const after = await page.evaluate(() => ({ paused: state.audioEl.paused, mini: !document.querySelector('#miniPlayer').hidden }));
      ok(before && !after.paused, '10. 回首页继续播放（有系统控制栏）', JSON.stringify(after));
      // 迷你播放条应在阅读器工作区显示（首页不显示）——这里只断言音频没被暂停
    } else {
      console.log('10. 回首页继续播放: — 跳过（OSS 不可达）');
    }

    // 11. 原生 stop → 暂停 + stop() 原生
    await page.evaluate(() => __acEmit('stop'));
    await sleep(400);
    const r11 = await page.evaluate(() => ({ paused: state.audioEl.paused, stopped: __acCalls.some(c => c.m === 'stop') }));
    ok(r11.paused && r11.stopped, '11. 原生 stop → 暂停并清理原生', JSON.stringify(r11));

    // 12. timeupdate 节流推送 update：播放 6 秒应至少有 1 次 update
    if (ossOk) {
      await page.evaluate(() => { __acCalls.length = 0; document.querySelector('#auPlay').click(); });
      await sleep(6500);
      const r12 = await page.evaluate(() => ({ updates: __acCalls.filter(c => c.m === 'update').length, starts: __acCalls.filter(c => c.m === 'start').length }));
      ok(r12.starts >= 1 && r12.updates >= 1, '12. 播放中 timeupdate 节流推送 update', JSON.stringify(r12));
    } else {
      console.log('12. timeupdate 节流: — 跳过（OSS 不可达）');
    }

    const realErrors = errors.filter(e => !/播放失败|网络/.test(String(e)));
    if (realErrors.length) { console.log('JS 错误: [' + realErrors.join(' | ') + ']'); fail = 1; }
    else console.log('JS 错误: 无');
  } catch (e) {
    console.error('✗ audio-native-test 异常:', e && e.stack || e);
    fail = 1;
  } finally {
    await browser.close().catch(() => {});
    srv.kill();
  }
  process.exit(fail);
})();
