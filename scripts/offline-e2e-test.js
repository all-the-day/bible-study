/* 离线数据专项 e2e（2026-12-20，端口 8793）
   设置入口 → 离线页（167 包分组）→ 下载 base/创经文/创生命读经 → 断网重载读本机副本 →
   未下载卷断网不崩（联网后可读）→ 删除兜底。 */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const PORT = 8793;

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
  let fail = 0;
  const check = (name, ok, extra) => { console.log(`${name}: ${ok ? '✓' : '✗'}${extra ? ' | ' + extra : ''}`); if (!ok) fail = 1; };
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle2', timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('splash')?.classList.contains('hidden'), { timeout: 30000 });

    // 1. 设置 → 离线数据
    await page.click('#settingsBtn');
    await page.waitForSelector('#setOffline', { timeout: 5000 });
    const entry = await page.evaluate(() => {
      const row = document.querySelector('#setOffline'), upd = document.querySelector('#setUpdate');
      return { label: row.querySelector('.settings-label').textContent, beforeUpdate: row.compareDocumentPosition(upd) & Node.DOCUMENT_POSITION_FOLLOWING };
    });
    check('1. 设置「其他」组有「离线数据」行（检查更新上方）', entry.label === '离线数据' && !!entry.beforeUpdate, JSON.stringify(entry));
    await page.click('#setOffline');
    await page.waitForSelector('#offlineMain .offline-card', { timeout: 15000 });
    const info = await page.evaluate(() => ({
      screen: state.screen, hash: location.hash, bodyOff: document.body.classList.contains('offline'),
      cards: document.querySelectorAll('#offlineMain .offline-card').length,
      groups: [...document.querySelectorAll('.offline-group-title')].map(x => x.textContent).join('|'),
      baseMeta: document.querySelector('.offline-card[data-pack="base"] .offline-card-meta')?.textContent || '',
    }));
    check('2. 离线数据页 #/offline：186 包按类分组', info.screen === 'offline' && info.hash === '#/offline' && info.bodyOff &&
      info.cards === 186 && info.groups.includes('基础') && info.groups.includes('经文') && info.groups.includes('书报') && info.groups.includes('听抄'),
      JSON.stringify({ cards: info.cards, groups: info.groups }));
    check('2a. base 包标「离线浏览目录/检索必需」', info.baseMeta.includes('必需'), info.baseMeta);

    // 3. 下载（gzip 解压路径）
    const dl = await page.evaluate(async () => {
      for (const id of ['base', 'bible:创', 'lifereading:创']) await downloadOfflinePack(id, false);
      const c = await caches.open('bible-study-offline');
      return { entries: state.offline.entryCount(), packs: state.offline.list().map(m => m.id).sort(), keys: (await c.keys()).length };
    });
    check('3. 下载 base/创经文/创生命读经（gzip 解压后存）', dl.entries === 3 && dl.packs.join(',') === 'base,bible:创,lifereading:创' && dl.keys >= 110, JSON.stringify(dl));
    const tmpLeft = await page.evaluate(async () => (await (await caches.open('bible-study-offline')).keys()).map(r => r.url).filter(u => /\.tmp$/.test(u)).length);
    check('3a0. 暂存 .tmp 已清理（无 .tmp 残留）', tmpLeft === 0, 'tmpLeft=' + tmpLeft);
    // 3b. 中文路径：Cache Storage 里是百分号编码，但读回/命中/后续 prune 都要认（P1 回归）
    const zh = await page.evaluate(async () => {
      const c = await caches.open('bible-study-offline');
      const keys = (await c.keys()).map(k => k.url);
      const zhKeys = keys.filter(k => /%[0-9A-F]{2}/i.test(k));
      const hit = await fetch('data/offline/bible/%E5%88%9B.text.json.gz').then(r => r.ok ? r.text() : null).catch(() => null);
      return { zhCount: zhKeys.length, hitOk: !!hit && hit.includes('创1:1') };
    });
    check('3b. 中文路径缓存与命中（编码 URL）', zh.zhCount >= 4 && zh.hitOk, JSON.stringify(zh));
    const cardState = await page.evaluate(() => document.querySelector('.offline-card[data-pack="bible:创"] .offline-card-state')?.textContent);
    check('3a. 卡片显示「已下载」', cardState === '已下载', String(cardState));

    // 4. 断网重载：splash 放行 + 读创 1 章（本机副本）+ 未下载卷不崩
    await page.evaluate(() => { showHome(); });
    await page.setOfflineMode(true);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));
    const off = await page.evaluate(async () => {
      const splashHidden = document.getElementById('splash')?.classList.contains('hidden');
      try { await selectBook(1, 1); await new Promise(r => setTimeout(r, 700)); } catch (e) {}
      return { splashHidden, verse: (document.querySelector('#verseContainer')?.textContent || '').slice(0, 20),
               entries: state.offline.entryCount() };
    });
    check('4. 断网重载后 splash 放行 + 读创1 本机副本', off.splashHidden && off.verse.includes('神的创造') && off.entries >= 2, JSON.stringify(off));

    // 未下载卷（出 2）：断网不崩，联网后可读
    const offFail = await page.evaluate(async () => {
      await selectBook(2, 1); await new Promise(r => setTimeout(r, 900));
      return { text: (document.querySelector('#verseContainer')?.textContent || '').slice(0, 20) };
    });
    await page.setOfflineMode(false);
    const online = await page.evaluate(async () => {
      state.bibleText = null; state.outlines = null; state.bibleNotes = null; state.bibleXrefs = null;
      await selectBook(2, 1); await new Promise(r => setTimeout(r, 1500));
      return (document.querySelector('#verseContainer')?.textContent || '').slice(0, 20);
    });
    check('5. 未下载卷：断网不崩、联网后可读', online.includes('以色列') && offFail.text.length > 0, `断网:${offFail.text} / 联网:${online}`);

    // 5b. 断网也能打开离线管理页（清单已缓存到本机）——刷新页面再断网场景用缓存清单
    await page.evaluate(() => { state.offlineManifest = null; });
    await page.setOfflineMode(true);
    await page.evaluate(async () => { await openOfflinePage(); await new Promise(r => setTimeout(r, 800)); });
    const offListCards = await page.evaluate(() => document.querySelectorAll('#offlineMain .offline-card').length);
    await page.setOfflineMode(false);
    check('5b. 断网打开离线管理页（本地缓存清单）', offListCards === 186, 'cards=' + offListCards);

    // 6. 回到离线页删除创经文包 → 卡片变「下载」按钮
    await page.evaluate(async () => { state.offlineManifest = null; await openOfflinePage(); });
    await page.waitForSelector('.offline-card[data-pack="bible:创"]', { timeout: 8000 });
    await page.evaluate(async () => { await downloadOfflinePack('base', false).catch(() => {}); });
    const del = await page.evaluate(async () => {
      state.offline.remove('bible:创');
      await state.offline.remove('bible:创');
      return state.offline.entryCount();
    });
    check('6. 删除包不报错', typeof del === 'number');

    if (errors.length) console.log('errors:', errors.slice(0, 5));
    check('7. 无页面错误', errors.length === 0, errors.join(' | ').slice(0, 200));
  } catch (e) { console.error('✗ 异常:', e && e.message); fail = 1; }
  try { await browser.close(); } catch (e) {}
  try { server.kill(); } catch (e) {}
  process.exit(fail);
}
main().catch(e => { console.error(e); process.exit(1); });
