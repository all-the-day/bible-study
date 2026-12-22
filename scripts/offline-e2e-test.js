/* 离线数据专项 e2e（2026-12-21 改大类包，端口 8793）
   设置入口 → 离线页（5 个大类包：基础/圣经/生命读经/书报/听抄）→ 下载圣经/生命读经 → 断网重载读本机副本 →
   断网打开离线页 → 删除兜底。 */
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
      packs: [...document.querySelectorAll('#offlineMain .offline-card')].map(x => x.dataset.pack),
      groups: [...document.querySelectorAll('.offline-group-title')].map(x => x.textContent).join('|'),
      baseMeta: document.querySelector('.offline-card[data-pack="base"] .offline-card-meta')?.textContent || '',
    }));
    check('2. 离线数据页 #/offline：5 个大类包分组', info.screen === 'offline' && info.hash === '#/offline' && info.bodyOff &&
      info.cards === 5 && info.packs.join(',') === 'base,bible,lifereading,books,morning' &&
      info.groups.includes('基础') && info.groups.includes('圣经') && info.groups.includes('生命读经') &&
      info.groups.includes('书报') && info.groups.includes('听抄'),
      JSON.stringify({ cards: info.cards, packs: info.packs, groups: info.groups }));
    check('2a. base 包标「离线浏览目录/检索必需」', info.baseMeta.includes('必需'), info.baseMeta);

    // 3. 下载圣经/生命读经大类包（bible 包：66 卷 × 4 个 gz；下载大类自动带下 base）
    const dl = await page.evaluate(async () => {
      for (const id of ['bible', 'lifereading']) await downloadOfflinePack(id, false);
      const c = await caches.open('bible-study-offline');
      return { entries: state.offline.entryCount(), packs: state.offline.list().map(m => m.id).sort(), keys: (await c.keys()).length };
    });
    check('3. 下载圣经/生命读经（gzip 解压后存）', dl.entries === 3 && dl.packs.join(',') === 'base,bible,lifereading' && dl.keys >= 380, JSON.stringify(dl));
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
    const cardState = await page.evaluate(() => document.querySelector('.offline-card[data-pack="bible"] .offline-card-state')?.textContent);
    check('3a. 卡片显示「已下载」', cardState === '已下载', String(cardState));

    // 4. 断网重载：splash 放行 + 读创 1 章（本机副本）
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

    // 5. 断网也能打开离线管理页（清单已缓存到本机）
    await page.evaluate(() => { state.offlineManifest = null; });
    await page.setOfflineMode(true);
    await page.evaluate(async () => { await openOfflinePage(); await new Promise(r => setTimeout(r, 800)); });
    const offListCards = await page.evaluate(() => document.querySelectorAll('#offlineMain .offline-card').length);
    await page.setOfflineMode(false);
    check('5. 断网打开离线管理页（本地缓存清单）', offListCards === 5, 'cards=' + offListCards);

    // 6. 删除大类包不报错，卡片变回「下载」；删除走真实 UI 回调并清应用内存缓存
    await page.evaluate(async () => { state.offlineManifest = null; await openOfflinePage(); });
    await page.waitForSelector('.offline-card[data-pack="bible"]', { timeout: 8000 });
    const del = await page.evaluate(async () => {
      state.bibleText = { '创1:1': '旧内存缓存' }; state.verseWholeLoaded = true;
      const before = state.offline.entryCount();
      const btn = document.querySelector('.offline-card[data-pack="bible"] [data-offline-remove]');
      if (!btn) return { before, after: before, has: true, cache: true, missing: true };
      btn.click();
      await new Promise(r => setTimeout(r, 250));
      const ok = document.querySelector('#cfOk');
      if (ok) ok.click();
      await new Promise(r => setTimeout(r, 700));
      return { before, after: state.offline.entryCount(), has: !!state.offline.status('bible'),
        cacheCleared: state.bibleText === null && !state.verseWholeLoaded };
    });
    check('6. 删除大类包不报错', del.after === del.before - 1 && !del.has, JSON.stringify(del));
    check('6b. 删除离线包同步清空应用内存缓存', del.cacheCleared, JSON.stringify(del));
    const cardAfter = await page.evaluate(async () => {
      await renderOfflinePage();
      return document.querySelector('.offline-card[data-pack="bible"] .offline-btn')?.textContent;
    });
    check('6a. 删除后卡片按钮回到「下载」', cardAfter === '下载', String(cardAfter));

    if (errors.length) console.log('errors:', errors.slice(0, 5));
    check('7. 无页面错误', errors.length === 0, errors.join(' | ').slice(0, 200));
  } catch (e) { console.error('✗ 异常:', e && e.message); fail = 1; }
  try { await browser.close(); } catch (e) {}
  try { server.kill(); } catch (e) {}
  process.exit(fail);
}
main().catch(e => { console.error(e); process.exit(1); });
