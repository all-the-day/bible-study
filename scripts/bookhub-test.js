/* 书报合集层专项（2026-10-12）：首页 8 块（倪文集/书报拆分 + 2026-10-21 活力八）→ 书报二级层 → 合集块直进 → 搜索 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8776;   // 测试专用端口：不碰用户遗留的 8765（否则会静默跑在旧代码上）

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox'],
  });
  let fail = 0;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
    // 等 init 收尾再点首页块：并发全量跑时启动数据处理变慢，固定 sleep 兜不住——
    // init 尾部的 selectBook 会覆写 crumb（第 2 步恰断言 crumb），2026-10-27 notes-module 实测踩过
    await page.waitForFunction(() => document.getElementById('splash').classList.contains('hidden'), { timeout: 30000 });

    // 1. 首页 7 块且含 倪文集/书报/活力八
    const r1 = await page.evaluate(() => [...document.querySelectorAll('#homeGrid .home-block')].map(b => b.dataset.entry));
    const ok1 = r1.length === 8 && r1.includes('ni') && r1.includes('bookhub') && r1.includes('vitality8') && r1.includes('audio');
    console.log('1. 首页 8 块（含活力八/听书）:', ok1 ? '✓' : '✗', '|', r1.join(','));
    if (!ok1) fail = 1;

    // 2. 点倪文集 → 直达 ni 阅读器
    await page.click('#homeGrid .home-block[data-entry="ni"]');
    await new Promise((r) => setTimeout(r, 2000));
    const r2 = await page.evaluate(() => ({
      work: state.screen === 'work',
      series: state.bookSeries,
      crumb: document.querySelector('#chapterLabel')?.textContent.slice(0, 14),
    }));
    const ok2 = r2.work && r2.series === 'ni' && r2.crumb;
    console.log('2. 倪文集直达:', ok2 ? '✓' : '✗', '|', r2.series, '|', r2.crumb);
    if (!ok2) fail = 1;

    // 3. ⌂ 回首页 → 点书报 → 合集层（无 ni）
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 500));
    await page.click('#homeGrid .home-block[data-entry="bookhub"]');
    await new Promise((r) => setTimeout(r, 1500));
    const r3 = await page.evaluate(() => ({
      bookhub: document.body.classList.contains('bookhub'),
      home: document.body.classList.contains('home'),
      blocks: [...document.querySelectorAll('#bookHubGrid .home-block')].map(b => b.dataset.series),
    }));
    const ok3 = r3.bookhub && !r3.home && r3.blocks.includes('slat') && r3.blocks.includes('bio')
      && r3.blocks.includes('gospel') && r3.blocks.includes('misc') && !r3.blocks.includes('ni')
      && r3.blocks.includes('fuyintiandi');
    console.log('3. 合集层:', ok3 ? '✓' : '✗', '| bookhub 态:', r3.bookhub, '| 块:', r3.blocks.join(','));
    if (!ok3) fail = 1;

    // 4. 点十二篮块 → slat 阅读器
    await page.click('#bookHubGrid .home-block[data-series="slat"]');
    await new Promise((r) => setTimeout(r, 2000));
    const r4 = await page.evaluate(() => ({
      work: state.screen === 'work',
      series: state.bookSeries,
      crumb: document.querySelector('#chapterLabel')?.textContent.slice(0, 16),
      bookhubGone: !document.body.classList.contains('bookhub'),
    }));
    const ok4 = r4.work && r4.series === 'slat' && r4.bookhubGone;
    console.log('4. 十二篮直进:', ok4 ? '✓' : '✗', '|', r4.series, '|', r4.crumb);
    if (!ok4) fail = 1;

    // 4b. 反馈 #32：读过别的书报系列 → 回首页 → 点倪文集，必须真的切到 ni
    //     （enterModule 同模块重入幂等，activeModule 回首页不重置；曾只刷 crumb 不切系列，
    //      表现为点了没反应、内容仍是上一个系列）
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 600));
    await page.click('#homeGrid .home-block[data-entry="ni"]');
    await new Promise((r) => setTimeout(r, 2500));
    const r4b = await page.evaluate(() => ({
      work: state.screen === 'work',
      series: state.bookSeries,
      metaName: document.querySelector('#bookName')?.textContent || '',
      hasText: !!document.querySelector('#bookMain .bk-para, #bookMain .bk-head'),
    }));
    const ok4b = r4b.work && r4b.series === 'ni' && r4b.metaName.includes('倪柝声') && r4b.hasText;
    console.log('4b. 换过系列后回首页点倪文集（反馈 #32）:', ok4b ? '✓' : '✗', '|', r4b.series, '|', r4b.metaName);
    if (!ok4b) fail = 1;

    // 5. 回合集层搜索「两种的认识」→ 跨合集命中：ezoe 分类系列（misc）篇目与十二篮篇目同列
    //    （展示顺序由导出层 SERIES_ORDER 决定，结果按系列顺序排列；5b 按系列名定位 misc）
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 400));
    await page.click('#homeGrid .home-block[data-entry="bookhub"]');
    await new Promise((r) => setTimeout(r, 1200));
    await page.type('#bookHubSearch', '两种的认识');
    await new Promise((r) => setTimeout(r, 600));
    const r5 = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#bookHubSearchResults .home-sr-item')];
      return {
        first: items[0]?.textContent || '',
        hasLoc: !!items[0]?.querySelector('.sr-loc'),
        hasMatch: items.some(x => x.textContent.includes('两种的认识')),
        hasSlat: items.some(x => x.textContent.includes('两种的认识主耶稣') && x.textContent.includes('十二篮')),
        hasMisc: items.some(x => x.textContent.includes('其他')),
      };
    });
    const ok5 = r5.hasMatch && r5.hasLoc && r5.hasSlat && r5.hasMisc;
    console.log('5. 合集层搜索:', ok5 ? '✓' : '✗', '|', r5.first.slice(0, 40));
    if (!ok5) fail = 1;

    // 5b. 点击「其他」那条搜索结果 → 直进 misc 该篇（合集层搜索跳转链路）
    //     系列展示顺序由导出层 SERIES_ORDER 决定（2026-10-19 起为策划顺序，不再按 id 字母序），
    //     故按结果里的系列名定位，不假设首条是 misc
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('#bookHubSearchResults .home-sr-item')];
      const el = items.find(x => x.textContent.includes('其他'));
      if (el) el.click();
    });
    await new Promise((r) => setTimeout(r, 1500));
    const r5b = await page.evaluate(() => ({
      work: state.screen === 'work',
      series: state.bookSeries,
      hubGone: !document.body.classList.contains('bookhub'),
      bkTitle: document.querySelector('.bk-title')?.textContent.slice(0, 20) || '',
    }));
    const ok5b = r5b.work && r5b.series === 'misc' && r5b.hubGone;
    console.log('5b. 搜索点击直进:', ok5b ? '✓' : '✗', '|', r5b.series, '|', r5b.bkTitle);
    if (!ok5b) fail = 1;

    console.log('\nJS 错误:', errors.length ? errors : '无');
    if (errors.length) fail = 1;
  } finally {
    await browser.close();
    server.kill();
  }
  process.exit(fail);
}
main().catch((e) => { console.error(e); process.exit(1); });
