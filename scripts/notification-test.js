/* 全局轻提示（版本更新 / 公告）专项：8781
   覆盖：公告加载与可见性、过期/跳过、关闭持久化、更新提示优先与复用、离线缓存、移动端宽检查。
   用法：node scripts/notification-test.js */
const { spawn } = require('child_process');
const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8781;
const URL = 'http://127.0.0.1:' + PORT + '/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let failed = 0;
const check = (name, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' | ' + extra : ''}`);
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(1200);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (m.text().includes('Failed to load resource')) return;
      errors.push('console: ' + m.text());
    });
    await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('#splash')?.classList.contains('hidden'), { timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector('#globalNotice').hidden, { timeout: 5000 }).catch(() => {});
    const initial = await page.evaluate(() => ({
      hidden: document.querySelector('#globalNotice').hidden,
      text: document.querySelector('#globalNotice').textContent.trim(),
      action: document.querySelector('#globalNotice .global-notice-action')?.textContent || '',
      state: localStorage.getItem('bible-study.noticeState'),
    }));
    check('公告成功加载并显示顶部轻提示', !initial.hidden && initial.text.includes('离线数据页已更新') && !!initial.action, initial.text);
    check('公告提示不预先写入关闭状态', !initial.state, initial.state || '');

    await page.click('#globalNotice .global-notice-action');
    await page.waitForFunction(() => !document.querySelector('#popup').hidden, { timeout: 3000 });
    const modal = await page.evaluate(() => ({
      title: document.querySelector('#popupTitle').textContent,
      body: document.querySelector('#popupBody').textContent,
      state: JSON.parse(localStorage.getItem('bible-study.noticeState') || '{}'),
    }));
    check('公告查看打开详情弹窗', modal.title === '离线数据页已更新' && modal.body.includes('设置 → 离线数据'), modal.title);
    check('公告查看后顶部提示条已关闭', await page.evaluate(() => document.querySelector('#globalNotice').hidden));
    check('公告查看后记录 dismiss id', (modal.state.dismissedAnnouncements || []).includes('2026-12-welcome'));

    await page.evaluate(() => closePopupAll());
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('#splash')?.classList.contains('hidden'), { timeout: 30000 });
    await sleep(500);
    const after = await page.evaluate(() => ({ hidden: document.querySelector('#globalNotice').hidden, text: document.querySelector('#globalNotice').textContent.trim() }));
    check('已关闭的公告重启不再显示', after.hidden === true, JSON.stringify(after));

    const update = await page.evaluate(() => {
      showGlobalNotice({
        kind: 'update', key: 'update:9.9.9', text: '发现新版本 v9.9.9', actionLabel: '查看', seconds: 15000,
        onDismiss: () => saveNoticeState({ skippedUpdateVersion: '9.9.9' }),
        onAction: () => showToast('点击更新'),
      });
      const before = { hidden: document.querySelector('#globalNotice').hidden, text: document.querySelector('#globalNotice').textContent.trim() };
      document.querySelector('#globalNotice .global-notice-close').click();
      return { before, afterHidden: document.querySelector('#globalNotice').hidden, state: JSON.parse(localStorage.getItem('bible-study.noticeState') || '{}') };
    });
    check('更新提示显示并可关闭', !update.before.hidden && update.before.text.includes('发现新版本 v9.9.9'));
    check('关闭更新提示保存跳过版本', update.afterHidden && update.state.skippedUpdateVersion === '9.9.9', JSON.stringify(update.state));

    const priority = await page.evaluate(() => {
      localStorage.setItem('bible-study.noticeState', JSON.stringify({ skippedUpdateVersion: '', dismissedAnnouncements: [] }));
      _latestAnnouncements = [{ id: 'a1', title: '公告 A', body: 'B', publishedAt: '2026-12-01T00:00:00.000Z' }];
      showFinalTest();
      function showFinalTest() {
        showGlobalNotice({ kind: 'update', key: 'update:1.1.1', text: '发现新版本 v1.1.1', actionLabel: '查看', seconds: 0 });
        showAnnouncementNotice(latestAnnouncement());
      }
      return { text: document.querySelector('#globalNotice').textContent.trim(), kind: state.notice && state.notice.kind };
    });
    check('更新提示优先于公告', priority.kind === 'update' && priority.text.includes('v1.1.1'), JSON.stringify(priority));

    const offlineCache = await page.evaluate(async () => {
      closeGlobalNotice(false);
      localStorage.setItem('bible-study.announcementsCache', JSON.stringify({ announcements: [{ id: 'cached-a', title: '缓存公告', body: '缓存正文', publishedAt: '2026-12-01T00:00:00.000Z' }] }));
      localStorage.setItem('bible-study.noticeState', JSON.stringify({ skippedUpdateVersion: '', dismissedAnnouncements: [] }));
      window.fetch = (url) => url.includes('announcements.json') ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      await loadAnnouncements();
      return { text: document.querySelector('#globalNotice').textContent.trim(), kind: state.notice && state.notice.kind };
    });
    check('在线拉取失败时回退本地公告缓存', offlineCache.kind === 'announcement' && offlineCache.text.includes('缓存公告'), JSON.stringify(offlineCache));

    const splashTimer = await page.evaluate(() => {
      closeGlobalNotice(false);
      localStorage.setItem('bible-study.noticeState', JSON.stringify({ skippedUpdateVersion: '', dismissedAnnouncements: [] }));
      const splash = document.querySelector('#splash');
      splash.classList.remove('hidden');
      showGlobalNotice({ kind: 'announcement', key: 'announcement:slow-splash', text: '慢网公告', actionLabel: '查看', seconds: 80,
        onDismiss: () => { const st = noticeState(); st.dismissedAnnouncements.push('slow-splash'); saveNoticeState(st); } });
      const armedUnderSplash = !!_noticeTimer;
      splash.classList.add('hidden');
      splashHide();
      const armedAfterSplash = !!_noticeTimer;
      clearTimeout(_noticeTimer); _noticeTimer = null;
      closeGlobalNotice(false);
      return { armedUnderSplash, armedAfterSplash };
    });
    check('启动遮罩期间不启动公告自动关闭计时', !splashTimer.armedUnderSplash && splashTimer.armedAfterSplash, JSON.stringify(splashTimer));

    const searchTimer = await page.evaluate(() => {
      closeGlobalNotice(false);
      localStorage.setItem('bible-study.noticeState', JSON.stringify({ skippedUpdateVersion: '', dismissedAnnouncements: [] }));
      showGlobalNotice({ kind: 'announcement', key: 'announcement:search-open', text: '搜索浮层公告', actionLabel: '查看', seconds: 80,
        onDismiss: () => { const st = noticeState(); st.dismissedAnnouncements.push('search-open'); saveNoticeState(st); } });
      const before = !!_noticeTimer;
      openHomeSearch();
      const underSearch = !!_noticeTimer;
      closeHomeSearch();
      const afterClose = !!_noticeTimer;
      clearTimeout(_noticeTimer); _noticeTimer = null;
      closeGlobalNotice(false);
      return { before, underSearch, afterClose };
    });
    check('首页搜索浮层隐藏公告时暂停自动收起计时', searchTimer.before && !searchTimer.underSearch && searchTimer.afterClose, JSON.stringify(searchTimer));

    const mobile = await browser.newPage();
    await mobile.setViewport({ width: 390, height: 844 });
    await mobile.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await mobile.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
    await mobile.waitForFunction(() => document.querySelector('#splash')?.classList.contains('hidden'), { timeout: 30000 });
    await mobile.waitForFunction(() => !document.querySelector('#globalNotice').hidden, { timeout: 5000 }).catch(() => {});
    const mobileCheck = await mobile.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth, top: document.querySelector('#globalNotice').getBoundingClientRect().top }));
    check('移动端顶部提示不产生横向溢出', !mobileCheck.overflow && mobileCheck.top >= 52, JSON.stringify(mobileCheck));
    await mobile.close();

    check('无页面 JS 错误', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
