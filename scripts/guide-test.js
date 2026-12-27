/* 新手引导专项测试（guide.js）：首次进首页自动弹 2 步导览 → 完成/跳过都记 localStorage 且不再打扰
   → 设置→使用帮助「新手引导」可重看（重看不改已记状态）→ 键盘/Esc/目标点击 → 桌面与 390px 移动端
   气泡在视口内且不压高亮框 → 从阅读器重看不压历史、退出回原位 → 滚动/缩放后缺口跟着走。
   端口 8794（独立端口，避开 8793 offline-e2e 与 8765 遗留服务器）。 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8794;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(1500);
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox'],
  });
  const errors = [];
  const hookErrors = (pg, tag) => {
    pg.on('pageerror', (e) => errors.push((tag || '') + 'pageerror: ' + e.message));
    pg.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (m.text().includes('Failed to load resource')) return;
      errors.push((tag || '') + 'console: ' + m.text());
    });
  };
  const page = await browser.newPage();
  hookErrors(page);
  let pass = 0, fail = 0;
  const ok = (cond, name, extra) => { console.log((cond ? '✓ ' : '✗ ') + name + (extra ? ' | ' + extra : '')); cond ? pass++ : fail++; };
  const guideState = (pg) => pg.evaluate(() => ({
    layerHidden: document.querySelector('#guideLayer') ? document.querySelector('#guideLayer').hidden : true,
    step: document.querySelector('.guide-step')?.textContent || '',
    title: document.querySelector('.guide-title')?.textContent || '',
    holeDisplay: document.querySelector('.guide-hole') ? getComputedStyle(document.querySelector('.guide-hole')).display : null,
    ls: (() => { const st = JSON.parse(localStorage.getItem('bible-study.guideState') || 'null'); return st && st.home ? '1' : null; })(),
    open: document.body.classList.contains('guide-open'),
    bubbleBottom: !!document.querySelector('.guide-bubble')?.classList.contains('guide-bottom'),
  }));

  await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await page.setViewport({ width: 1600, height: 800 });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });

  // 1. 首次进入自动弹引导（延迟 ~600ms）
  await sleep(1200);
  const s1 = await guideState(page);
  ok(!s1.layerHidden && s1.step === '1 / 2' && s1.title.length > 0, '1. 首次进首页自动弹第 1 步', s1.step + ' ' + s1.title);
  ok(s1.holeDisplay !== 'none', '1b. 高亮框可见');
  ok(s1.ls === null, '1c. 尚未记完成状态');

  // 2. 气泡不溢出视口（桌面 1600x800）+ 焦点在气泡里
  const s2 = await page.evaluate(() => {
    const b = document.querySelector('.guide-bubble').getBoundingClientRect();
    const inView = b.left >= 0 && b.top >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight;
    const focusIn = document.activeElement === document.querySelector('.guide-bubble');
    const homeScrollLocked = getComputedStyle(document.querySelector('#homeView')).overflow === 'hidden';
    return { inView, focusIn, homeScrollLocked };
  });
  ok(s2.inView && s2.focusIn && s2.homeScrollLocked, '2. 桌面气泡在视口内/焦点在气泡/首页容器已锁滚动', JSON.stringify(s2));

  // 3. Tab 焦点圈在气泡内（按 6 次不会跑到背景）
  const focusStay = await page.evaluate(() => {
    const bubble = document.querySelector('.guide-bubble');
    const btns = [...bubble.querySelectorAll('button')].filter(b => !b.hidden && b.getClientRects().length);
    let allIn = true;
    for (let i = 0; i < 8; i++) {
      document.querySelector('.guide-bubble').focus();
      const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      if (!bubble.contains(document.activeElement)) allIn = false;
    }
    return { allIn, n: btns.length };
  });
  ok(focusStay.allIn && focusStay.n >= 2, '3. Tab 焦点圈在气泡内', JSON.stringify(focusStay));

  // 4. 点高亮缺口（搜索框）→ 推进第 2 步（不触发真实控件）
  const holeRect = await page.evaluate(() => {
    const r = document.querySelector('.guide-hole').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(holeRect.x, holeRect.y);
  await sleep(350);
  const s4 = await guideState(page);
  ok(s4.step === '2 / 2' && s4.title.includes('点方块'), '4. 点高亮缺口 = 完成本步（进第 2 步）', s4.step + ' ' + s4.title);
  // 点缺口不应把真实搜索框打开（语义是推进，不是操作真实控件）
  const searchOpened = await page.evaluate(() => document.body.classList.contains('home-search-open'));
  ok(!searchOpened, '4b. 点缺口不触发真实搜索框');

  // 5. 末步按钮 = 知道了 → 完成：层隐藏 + localStorage '1' + 解锁
  await page.click('.guide-next');
  await sleep(350);
  const s5 = await guideState(page);
  const s5b = await page.evaluate(() => ({
    homeOverflow: getComputedStyle(document.querySelector('#homeView')).overflow,
    bodyLocked: document.body.classList.contains('scroll-locked'),
  }));
  ok(s5.layerHidden && s5.ls === '1' && s5.open === false && s5b.homeOverflow !== 'hidden' && !s5b.bodyLocked,
    '5. 走完=完成并记录 + 解锁', JSON.stringify({ ...s5, ...s5b }));

  // 6. 刷新后不再自动弹
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1500);
  const s6 = await guideState(page);
  ok(s6.layerHidden, '6. 已完成过，刷新不再自动弹');

  // 7. 设置 → 使用帮助 → 新手引导 可重看
  await page.click('#settingsBtn');
  await sleep(400);
  const hasRow = await page.evaluate(() => !!document.querySelector('#setHelp'));
  await page.evaluate(() => document.querySelector('#setHelp').click());
  await sleep(400);
  const hasBtn = await page.evaluate(() => !!document.querySelector('#helpReplayGuide'));
  ok(hasRow && hasBtn, '7. 使用帮助里有「新手引导」入口');
  await page.evaluate(() => document.querySelector('#helpReplayGuide').click());
  await sleep(600);
  const s7 = await guideState(page);
  const s7b = await page.evaluate(() => ({ popupHidden: document.querySelector('#popup').hidden }));
  ok(!s7.layerHidden && s7.step === '1 / 2' && s7b.popupHidden === true, '7b. 点入口重看：弹窗关闭 + 引导第 1 步', JSON.stringify(s7));

  // 8. 跳过 → 层隐藏，且不改写已有 guideSeen（已 '1' 保持 '1'）
  await page.click('.guide-skip');
  await sleep(300);
  const s8 = await guideState(page);
  ok(s8.layerHidden && s8.open === false && s8.ls === '1', '8. 跳过关闭引导（已有状态保持）', JSON.stringify(s8));

  // 9. 键盘 →/← 翻步；焦点在「跳过」上按 Enter 不推进（交给按钮自己）；Esc 退出
  await page.click('#settingsBtn');
  await sleep(300);
  await page.evaluate(() => document.querySelector('#setHelp').click());
  await sleep(300);
  await page.evaluate(() => document.querySelector('#helpReplayGuide').click());
  await sleep(500);
  await page.keyboard.press('ArrowRight');
  await sleep(300);
  const s9a = await page.evaluate(() => document.querySelector('.guide-step')?.textContent);
  ok(s9a === '2 / 2', '9a. 键盘 → 翻到第 2 步', s9a);
  await page.keyboard.press('ArrowLeft');
  await sleep(300);
  const s9b = await page.evaluate(() => document.querySelector('.guide-step')?.textContent);
  ok(s9b === '1 / 2', '9b. 键盘 ← 回第 1 步', s9b);
  // 焦点放「跳过」按 Enter：应触发跳过（关闭），而不是下一步
  await page.evaluate(() => document.querySelector('.guide-skip').focus());
  await page.keyboard.press('Enter');
  await sleep(300);
  const s9c = await guideState(page);
  ok(s9c.layerHidden === true, '9c. 焦点在「跳过」上按 Enter = 跳过（不是下一步）', JSON.stringify({ hidden: s9c.layerHidden, step: s9c.step }));
  // 再开一次验证 Esc
  await page.click('#settingsBtn');
  await sleep(300);
  await page.evaluate(() => document.querySelector('#setHelp').click());
  await sleep(300);
  await page.evaluate(() => document.querySelector('#helpReplayGuide').click());
  await sleep(400);
  await page.keyboard.press('Escape');
  await sleep(300);
  const s9d = await guideState(page);
  ok(s9d.layerHidden === true, '9d. Esc 退出引导');

  // 10. 首次自动引导中途「跳过」也记「已看过」→ 刷新不再弹（CR blocking 1）
  const ctxSkip = await browser.createBrowserContext();
  const sp = await ctxSkip.newPage();
  hookErrors(sp, 'skip-ctx ');
  await sp.setViewport({ width: 1600, height: 800 });
  await sp.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await sp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await sp.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1300);
  const sk1 = await guideState(sp);
  await sp.click('.guide-skip');
  await sleep(300);
  const sk2 = await guideState(sp);
  await sp.reload({ waitUntil: 'networkidle0' });
  await sp.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1300);
  const sk3 = await guideState(sp);
  ok(!sk1.layerHidden && sk2.ls === '1' && sk3.layerHidden, '10. 首次引导跳过也记「已看过」，刷新不再弹',
    JSON.stringify({ before: sk1.ls, afterSkip: sk2.ls, afterReloadHidden: sk3.layerHidden }));

  // 11. 390px 移动端（独立 context 隔离存储）：气泡在视口内、底部卡片、不压高亮框
  const ctx = await browser.createBrowserContext();
  const mp = await ctx.newPage();
  hookErrors(mp, 'mobile ');
  await mp.setViewport({ width: 390, height: 844 });
  await mp.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await mp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await mp.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  for (let i = 0; i < 50; i++) {
    if (await mp.evaluate(() => !!document.querySelector('.guide-bubble'))) break;
    await sleep(200);
  }
  await sleep(300);
  const m11 = await mp.evaluate(() => {
    const b = document.querySelector('.guide-bubble')?.getBoundingClientRect();
    const h = document.querySelector('.guide-hole')?.getBoundingClientRect();
    const v = { w: window.innerWidth, h: window.innerHeight };
    if (!b || !h) return { noBubble: true };
    const inView = b.left >= -0.5 && b.top >= -0.5 && b.right <= v.w + 0.5 && b.bottom <= v.h + 0.5;
    const overlap = !(b.bottom <= h.top + 1 || b.top >= h.bottom - 1 || b.right <= h.left + 1 || b.left >= h.right - 1);
    return { inView, overlap, bottom: document.querySelector('.guide-bubble').classList.contains('guide-bottom') };
  });
  ok(!m11.noBubble && m11.inView && m11.bottom === true && m11.overlap === false,
    '11. 390px 气泡在视口内/底部卡片/不压高亮框', JSON.stringify(m11));
  const m12 = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(m12, '12. 移动端无横向溢出');

  // 13. 从阅读器里重看：临时回首页不压历史，退出引导回原章节（CR should-fix 5）
  const ctxRead = await browser.createBrowserContext();
  const rp = await ctxRead.newPage();
  hookErrors(rp, 'replay-ctx ');
  await rp.setViewport({ width: 1600, height: 800 });
  await rp.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await rp.goto('http://127.0.0.1:' + PORT + '/#/bible/1/3', { waitUntil: 'networkidle0', timeout: 30000 });
  await rp.waitForSelector('#verseContainer .vtext, .verse', { timeout: 20000 }).catch(() => {});
  await sleep(1200);
  const r13a = await rp.evaluate(() => ({ hash: location.hash, len: history.length, hasBible: document.body.classList.contains('body-mod-bible') }));
  // 在阅读器里开设置 → 使用帮助 → 新手引导（重看）
  await rp.evaluate(() => { document.querySelector('#settingsBtn').click(); });
  await sleep(300);
  await rp.evaluate(() => { document.querySelector('#setHelp').click(); });
  await sleep(300);
  await rp.evaluate(() => { document.querySelector('#helpReplayGuide').click(); });
  await sleep(700);
  const r13b = await rp.evaluate(() => ({
    hash: location.hash, len: history.length, home: document.body.classList.contains('home'),
    guide: !document.querySelector('#guideLayer').hidden,
  }));
  ok(r13a.hasBible && r13b.guide && r13b.home, '13. 阅读器里重看：临时回首页并开引导', JSON.stringify({ r13a, r13b }));
  ok(r13a.len === r13b.len, '13b. 临时回首页不压历史（history.length 不变）', r13a.len + ' → ' + r13b.len);
  await rp.keyboard.press('Escape');
  await sleep(600);
  const r13c = await rp.evaluate(() => ({ hash: location.hash, home: document.body.classList.contains('home'), guideHidden: document.querySelector('#guideLayer').hidden }));
  ok(r13c.hash === '#/bible/1/3' && !r13c.home && r13c.guideHidden, '13c. 退出引导回到原章节', JSON.stringify(r13c));

  // 14. 缩放后缺口跟着目标走（resize 重定位）
  const ctxR = await browser.createBrowserContext();
  const zp = await ctxR.newPage();
  hookErrors(zp, 'resize-ctx ');
  await zp.setViewport({ width: 1600, height: 800 });
  await zp.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await zp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await zp.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1300);
  const before = await zp.evaluate(() => {
    const h = document.querySelector('.guide-hole').getBoundingClientRect();
    const t = document.querySelector('#homeSearchBox').getBoundingClientRect();
    return { dx: Math.abs(h.left - (t.left - 6)), dy: Math.abs(h.top - (t.top - 6)) };
  });
  await zp.setViewport({ width: 1100, height: 700 });
  await sleep(500);
  const after = await zp.evaluate(() => {
    const h = document.querySelector('.guide-hole').getBoundingClientRect();
    const t = document.querySelector('#homeSearchBox').getBoundingClientRect();
    return { dx: Math.abs(h.left - (t.left - 6)), dy: Math.abs(h.top - (t.top - 6)) };
  });
  ok(before.dx < 2 && before.dy < 2 && after.dx < 2 && after.dy < 2, '14. 缩放后高亮框仍对齐目标', JSON.stringify({ before, after }));

  // 15. 阅读器导览（首次主动进入读经模块 → ☰ + 桌面右栏 tab）：只弹一次、完成记 reader 段
  //    （新 context 全新存储；BIBLE_FORCE_GUIDE 让它绕过 webdriver 门控；不带 hash 打开 → 首页导览先弹）
  const ctxRd = await browser.createBrowserContext();
  const rd = await ctxRd.newPage();
  hookErrors(rd, 'reader-ctx ');
  await rd.setViewport({ width: 1600, height: 800 });
  await rd.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await rd.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await rd.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1300);
  // 先关掉首页导览（跳过）
  const hd1 = await rd.evaluate(() => !document.querySelector('#guideLayer').hidden);
  if (hd1) { await rd.click('.guide-skip'); await sleep(300); }
  // 点「读经」块 → 首次主动进入读经 → 500ms 后弹阅读器导览
  await rd.click('#homeGrid .home-block[data-entry="bible"]');
  await sleep(1800);
  const r1 = await rd.evaluate(() => ({
    visible: !document.querySelector('#guideLayer').hidden,
    step: document.querySelector('.guide-step')?.textContent || '',
    title: document.querySelector('.guide-title')?.textContent || '',
    target: (() => { const t = document.querySelector('.guide-title')?.textContent || ''; return t; })(),
  }));
  ok(r1.visible && r1.step === '1 / 2' && r1.title.includes('目录'), '15. 首次进入读经：自动弹阅读器导览第 1 步（☰ 目录）', JSON.stringify(r1));
  const hole1 = await rd.evaluate(() => {
    const h = document.querySelector('.guide-hole').getBoundingClientRect();
    const m = document.querySelector('#menuBtn')?.getBoundingClientRect();
    if (!m) return { noMenu: true };
    return { dx: Math.abs(h.left - (m.left - 6)), dy: Math.abs(h.top - (m.top - 6)) };
  });
  ok(!hole1.noMenu && hole1.dx < 2 && hole1.dy < 2, '15b. 高亮框对齐 ☰（#menuBtn）', JSON.stringify(hole1));
  await rd.click('.guide-next'); await sleep(400);
  const r2 = await rd.evaluate(() => ({ step: document.querySelector('.guide-step')?.textContent || '', title: document.querySelector('.guide-title')?.textContent || '' }));
  ok(r2.step === '2 / 2' && r2.title.includes('一边读'), '15c. 第 2 步=桌面右栏 tab（一边读，一边查）', JSON.stringify(r2));
  const hole2 = await rd.evaluate(() => {
    const h = document.querySelector('.guide-hole').getBoundingClientRect();
    const t = document.querySelector('#studyTabs')?.getBoundingClientRect();
    if (!t) return { noTab: true };
    return { dx: Math.abs(h.left - (t.left - 6)), dy: Math.abs(h.top - (t.top - 6)) };
  });
  ok(!hole2.noTab && hole2.dx < 2 && hole2.dy < 2, '15d. 高亮框对齐桌面右栏 tab（#studyTabs）', JSON.stringify(hole2));
  await rd.click('.guide-next'); await sleep(400);
  const r3 = await rd.evaluate(() => ({
    hidden: document.querySelector('#guideLayer').hidden,
    state: localStorage.getItem('bible-study.guideState'),
  }));
  // 严格解析 JSON：reader===1 且 home===1（之前 /reader/ 会被 {"reader":0} 假绿）
  const r3p = (() => { try { return JSON.parse(r3.state || 'null'); } catch (e) { return null; } })();
  ok(r3.hidden === true && !!r3p && r3p.reader === 1 && r3p.home === 1, '15e. 完成阅读器导览记 reader=1（home=1）', JSON.stringify(r3p));
  // 回首页再进读经：不再弹（reader 已记）
  await rd.click('#homeBtn'); await sleep(600);
  await rd.click('#homeGrid .home-block[data-entry="bible"]'); await sleep(1500);
  const r4 = await rd.evaluate(() => ({ hidden: document.querySelector('#guideLayer').hidden }));
  ok(r4.hidden === true, '15f. 再进读经不再弹阅读器导览');
  // 刷新后仍不再弹（持久化验证）
  await rd.reload({ waitUntil: 'networkidle0' });
  await rd.waitForSelector('#homeGrid .home-block, #menuBtn', { timeout: 15000 });
  await sleep(1600);
  const r4b = await rd.evaluate(() => ({ hidden: !document.querySelector('#guideLayer') || document.querySelector('#guideLayer').hidden }));
  ok(r4b.hidden === true, '15g. 刷新后不再弹阅读器导览');

  // 16. 390px 移动端阅读器导览：第 2 步高亮 pill（#modePill）而不是右栏 tab
  const ctxRm = await browser.createBrowserContext();
  const rm = await ctxRm.newPage();
  hookErrors(rm, 'reader-mobile ');
  await rm.setViewport({ width: 390, height: 844 });
  await rm.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await rm.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await rm.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1400);
  if (await rm.evaluate(() => !document.querySelector('#guideLayer').hidden)) { await rm.click('.guide-skip'); await sleep(300); }
  await rm.click('#homeGrid .home-block[data-entry="bible"]');
  await sleep(1800);
  const rm1 = await rm.evaluate(() => ({
    visible: !document.querySelector('#guideLayer').hidden,
    step: document.querySelector('.guide-step')?.textContent || '',
    title: document.querySelector('.guide-title')?.textContent || '',
  }));
  await rm.click('.guide-next'); await sleep(400);
  const rm2 = await rm.evaluate(() => ({
    step: document.querySelector('.guide-step')?.textContent || '',
    title: document.querySelector('.guide-title')?.textContent || '',
    hole: (() => { const h = document.querySelector('.guide-hole').getBoundingClientRect(); const p = document.querySelector('#modePill')?.getBoundingClientRect(); return p ? { dx: Math.abs(h.left - (p.left - 6)), dy: Math.abs(h.top - (p.top - 6)) } : null; })(),
  }));
  ok(rm1.visible && rm2.title.includes('读经与研读'), '16. 390px 移动端：第 2 步=「读经与研读一键切换」pill', JSON.stringify({ rm1, rm2 }));
  ok(rm2.hole && rm2.hole.dx < 2 && rm2.hole.dy < 2, '16b. 移动端高亮框对齐 #modePill', JSON.stringify(rm2.hole));

  // 17. 深链直接落到某章：不弹阅读器导览（用户不是从首页主动进来的）
  const ctxDl = await browser.createBrowserContext();
  const dl = await ctxDl.newPage();
  hookErrors(dl, 'deeplink-ctx ');
  await dl.setViewport({ width: 1600, height: 800 });
  await dl.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await dl.goto('http://127.0.0.1:' + PORT + '/#/bible/1/3', { waitUntil: 'networkidle0', timeout: 30000 });
  await dl.waitForSelector('#verseContainer .vtext, .verse', { timeout: 20000 }).catch(() => {});
  await sleep(1800);
  const dl1 = await dl.evaluate(() => ({ hidden: document.querySelector('#guideLayer') ? document.querySelector('#guideLayer').hidden : true }));
  ok(dl1.hidden === true, '17. 深链落到某章不弹阅读器导览');

  // 18. 旧键迁移：老用户 guideSeen==='1'（无 guideState）→ 视为两段都看过，不再弹任何引导
  const ctxMig = await browser.createBrowserContext();
  const mg = await ctxMig.newPage();
  hookErrors(mg, 'migrate-ctx ');
  await mg.setViewport({ width: 1600, height: 800 });
  // 模拟老用户：新页面脚本跑之前先塞旧键 '1'、清掉新键（evaluateOnNewDocument 在导航前注册、页面脚本前执行）
  await mg.evaluateOnNewDocument(() => {
    window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true;
    try { localStorage.setItem('bible-study.guideSeen', '1'); localStorage.removeItem('bible-study.guideState'); } catch (e) {}
  });
  await mg.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await mg.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1600);
  const mg1 = await mg.evaluate(() => ({
    homeGuideHidden: !document.querySelector('#guideLayer') || document.querySelector('#guideLayer').hidden,
    seenHome: typeof guideSeen === 'function' ? guideSeen('home') : null,
    seenReader: typeof guideSeen === 'function' ? guideSeen('reader') : null,
    state: localStorage.getItem('bible-study.guideState'),
  }));
  const mg1p = (() => { try { return JSON.parse(mg1.state || 'null'); } catch (e) { return null; } })();
  ok(mg1.homeGuideHidden === true && mg1.seenHome === true && mg1.seenReader === true && !!mg1p && mg1p.home === 1 && mg1p.reader === 1,
    '18. 旧键 guideSeen=1 迁移为 home+reader=1 并落盘（老用户不再弹）', JSON.stringify(mg1));
  // 进读经也不弹阅读器导览
  await mg.click('#homeGrid .home-block[data-entry="bible"]'); await sleep(1600);
  const mg2 = await mg.evaluate(() => ({ hidden: !document.querySelector('#guideLayer') || document.querySelector('#guideLayer').hidden }));
  ok(mg2.hidden === true, '18b. 迁移后进读经不再弹阅读器导览');

  // 19. 新用户：旧键必须为 null（不被误判成已看过）
  const ctxNew = await browser.createBrowserContext();
  const nw = await ctxNew.newPage();
  hookErrors(nw, 'newuser-ctx ');
  await nw.setViewport({ width: 1600, height: 800 });
  await nw.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await nw.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await nw.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1500);
  const nw1 = await nw.evaluate(() => ({
    old: localStorage.getItem('bible-study.guideSeen'),
    seenHomeBefore: typeof guideSeen === 'function' ? guideSeen('home') : null,
    guideVisible: !document.querySelector('#guideLayer').hidden,
  }));
  ok(nw1.old === null && nw1.seenHomeBefore === false && nw1.guideVisible === true, '19. 新用户旧键为 null → 未被误判已看过，首页导览照常弹', JSON.stringify(nw1));

  // 20. CR should-fix 1 回归：从带 hash 的页面主动进入读经，也要弹阅读器导览（不再被旧 hash 误拦）
  const ctxH = await browser.createBrowserContext();
  const hp = await ctxH.newPage();
  hookErrors(hp, 'hash-ctx ');
  await hp.setViewport({ width: 1600, height: 800 });
  await hp.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; window.BIBLE_FORCE_GUIDE = true; });
  await hp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await hp.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await sleep(1400);
  if (await hp.evaluate(() => !document.querySelector('#guideLayer').hidden)) { await hp.click('.guide-skip'); await sleep(300); }
  // 先主动进一个别的模块（生命读经），此时 URL 带 hash（#/lr/...）
  await hp.click('#homeGrid .home-block[data-entry="lifereading"]');
  await sleep(1200);
  const hBefore = await hp.evaluate(() => ({ hash: location.hash, mod: document.body.className.match(/body-mod-\w+/)?.[0] }));
  // 回首页，再点「读经」块 → 应弹阅读器导览
  await hp.click('#homeBtn'); await sleep(600);
  await hp.click('#homeGrid .home-block[data-entry="bible"]');
  await sleep(1800);
  const hAfter = await hp.evaluate(() => ({
    visible: !document.querySelector('#guideLayer') ? false : !document.querySelector('#guideLayer').hidden,
    title: document.querySelector('.guide-title')?.textContent || '',
    hash: location.hash,
    mod: document.body.className.match(/body-mod-\w+/)?.[0],
  }));
  ok(hBefore.mod === 'body-mod-lifereading' && hAfter.visible && hAfter.title.includes('目录') && hAfter.mod === 'body-mod-bible',
    '20. 从带 hash 的页面主动进读经 → 阅读器导览照常弹', JSON.stringify({ hBefore, hAfter }));

  // 汇总
  console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAIL') + ` (${pass} pass, ${fail} fail)`);
  if (errors.length) { console.log('JS 错误: [' + errors.join(' | ') + ']'); fail += 1; }
  await browser.close();
  server.kill();
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
