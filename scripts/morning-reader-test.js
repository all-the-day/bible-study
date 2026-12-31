/* 听抄阅读器专项测试：直进第一篇、期条切期、篇列表切篇、层级标题渲染、
 * 听抄划线标注、全局笔记听抄分组跳转、回首页再进恢复 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8765;

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });   // 跳过启动静默更新检查（省 GitHub API 配额）

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  // 等 init 收尾再点首页块：并发全量跑时启动数据处理变慢，固定 sleep 兜不住——
  // init 尾部的 selectBook 会覆写 crumb（本步恰断言 crumb），2026-10-27 notes-module 实测踩过
  await page.waitForFunction(() => document.getElementById('splash').classList.contains('hidden'), { timeout: 30000 });

  // 1. 点晨兴块 → 直进（默认第 1 期第 1 篇，听抄层级标题渲染）
  await page.click('#homeGrid .home-block[data-entry="morning"]');
  await new Promise((r) => setTimeout(r, 3500));
  const r1 = await page.evaluate(() => ({
    modMorning: document.body.classList.contains('body-mod-morning'),
    crumb: document.querySelector('#chapterLabel').textContent.slice(0, 20),
    filter: (() => { const el = document.querySelector('#dwSearchInput'); return !!el && getComputedStyle(el).display !== 'none'; })(),
    artCount: document.querySelectorAll('#navDrawer .dw-cols .dw-col:nth-child(2) .dw-item').length,
    heads: document.querySelectorAll('.morning-head').length,
    paras: document.querySelectorAll('.morning-para').length,
    sideTa: !!document.querySelector('#morningSide .lr-note-ta'),
    actionsHidden: getComputedStyle(document.querySelector('#viewModeBtn')).display === 'none',
  }));
  console.log('1. 晨兴直进:', r1.modMorning && r1.filter && r1.paras >= 10 ? '✓' : '✗',
    '| 篇数:', r1.artCount, '| 层级标题:', r1.heads, '| 段落:', r1.paras, '| crumb:', r1.crumb);

  // 1b. 反馈 #18：篇首经文串（多书卷串珠）包 ref-link 可点击
  const sc1 = await page.evaluate(() =>
    [...document.querySelectorAll('.morning-scripture .ref-link')].map(s => s.dataset.refs));
  console.log('1b. 篇首经文串链接:', sc1.length === 5 ? '✓' : '✗', '|', sc1.join(' , '));

  // 1c. 反馈 #18 配套：经文数据未载时点引用 → 立即弹「加载中」占位，补载后原位填充。
  // init 启动预渲染已加载 bibleText，须清空模拟「模块直进早于经文数据加载」时序；
  // 占位在 showRefsPopup 的 await 前同步弹出，断言无需等待
  await page.evaluate(() => { state.bibleText = null; });
  await page.evaluate(() => document.querySelector('.morning-scripture .ref-link').click());
  const popLoading = await page.evaluate(() => ({
    open: !document.querySelector('#popup').hidden,
    loading: document.querySelector('#popupBody').textContent.includes('加载中'),
  }));
  console.log('1c-1. 立即弹加载占位:', popLoading.open && popLoading.loading ? '✓' : '✗');
  await new Promise((r) => setTimeout(r, 4000));   // ensureBibleData 补载 4 文件（~8.7MB）
  const pop1 = await page.evaluate(() => ({
    open: !document.querySelector('#popup').hidden,
    verses: document.querySelectorAll('#popupBody .popup-verse').length,
    backHidden: document.querySelector('#popupBack').hidden,
  }));
  console.log('1c-2. 补载后填充经文:', pop1.open && pop1.verses > 0 ? '✓' : '✗', '| 节数:', pop1.verses);
  console.log('1c-3. 占位层未入弹窗栈:', pop1.backHidden ? '✓' : '✗', '| 返回键:', pop1.backHidden ? '隐藏' : '可见');
  await page.click('#popupClose');
  await new Promise((r) => setTimeout(r, 300));
  const popClosed = await page.evaluate(() => document.querySelector('#popup').hidden);
  console.log('1c-4. 关一次即净:', popClosed ? '✓' : '✗');

  // 2. 统一导航抽屉（期列表 + 篇列表）切期（国殇节特会，6 篇）
  await page.evaluate(() => openNavDrawer());
  await new Promise((r) => setTimeout(r, 800));
  await page.evaluate(() => { document.querySelectorAll('#dwBody .dw-col .dw-item[data-l]')[1].click(); });
  await new Promise((r) => setTimeout(r, 1200));
  const r2a = await page.evaluate(() => ({
    periodCur: document.querySelector('#dwBody .dw-col .dw-item.cur')?.textContent,
    arts: document.querySelectorAll('#dwBody .dw-cols .dw-col:nth-child(2) .dw-item').length,
    // #38 回归：抽屉切期只刷新右栏篇目列表，正文区不得被写成 loading/error
    lrLoading: document.querySelectorAll('#morningMain .loading-hint, #morningMain .loading-spin, #morningMain .loading-error').length,
    hasTitle: !!document.querySelector('.morning-title'),
  }));
  await page.evaluate(() => { document.querySelector('#dwBody .dw-cols .dw-col:nth-child(2) .dw-item').click(); });
  await new Promise((r) => setTimeout(r, 2000));
  const r2 = await page.evaluate(() => ({
    artCount: document.querySelectorAll('#navDrawer .dw-cols .dw-col:nth-child(2) .dw-item').length,
    title: document.querySelector('.morning-title')?.textContent.slice(0, 14),
  }));
  console.log('2. 抽屉切期:', r2a.periodCur === '国殇节国际相调特会' && r2a.arts === 6 && r2.artCount === 6 ? '✓' : '✗',
    '| 期:', r2a.periodCur, '|', r2.title);
  console.log('2a. 切期不碰正文(无 spinner 泄漏):', r2a.lrLoading === 0 && r2a.hasTitle ? '✓' : '✗',
    '| loading 节点:', r2a.lrLoading, '| 原篇标题仍在:', r2a.hasTitle);

  // 2b. 反馈 #18：切期后经文串链接跟随新篇目（2026-03 第 1 篇 8 个引用）
  const sc2 = await page.evaluate(() =>
    [...document.querySelectorAll('.morning-scripture .ref-link')].map(s => s.dataset.refs));
  console.log('2b. 切期后经文串链接:', sc2.length === 8 ? '✓' : '✗', '|', sc2.join(' , '));

  // 3. 切篇（第2篇，停靠列右栏）
  await page.evaluate(() => { document.querySelectorAll('#navDrawer .dw-cols .dw-col:nth-child(2) .dw-item')[1].click(); });
  await new Promise((r) => setTimeout(r, 1200));
  const r3 = await page.evaluate(() => ({
    crumb: document.querySelector('#chapterLabel').textContent.slice(0, 22),
    artActive: document.querySelector('#navDrawer .dw-cols .dw-col:nth-child(2) .dw-item.cur')?.textContent.slice(0, 10),
  }));
  console.log('3. 切篇:', r3.crumb.includes('第2篇') ? '✓' : '✗', '|', r3.crumb, '| active:', r3.artActive);

  // 4. 篇级笔记持久化
  await page.type('#morningSide .lr-note-ta', '晨兴测试笔记');
  await new Promise((r) => setTimeout(r, 400));
  const r4 = await page.evaluate(() => JSON.parse(localStorage.getItem('bible-study.morningNotes') || '{}'));
  const noteKey = Object.keys(r4)[0];
  console.log('4. 篇级笔记:', r4[noteKey] === '晨兴测试笔记' ? '✓' : '✗', '| key:', noteKey);

  // 5. 划线标注 → type 'morning' + 高亮
  await page.evaluate(() => {
    const content = document.querySelector('#morningMain .morning-content');
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let t = walker.nextNode();
    while (t && (t.parentElement.tagName === 'SUP' || t.parentElement.classList.contains('ref-link'))) t = walker.nextNode();
    const len = Math.min(4, t.textContent.length);
    const range = document.createRange();
    range.setStart(t, 0); range.setEnd(t, len);
    const sel = getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.click('#floatTool .sw.c4');
  await new Promise((r) => setTimeout(r, 500));
  const r5 = await page.evaluate(() => {
    const anns = JSON.parse(localStorage.getItem('bible-study.annotations') || '[]');
    const last = anns[anns.length - 1];
    // 笔记管理只收纳带 note 的标注——补一条笔记并同步内存态，供第 6 步在模块内选中
    if (last) {
      last.note = '听抄测试笔记';
      localStorage.setItem('bible-study.annotations', JSON.stringify(anns));
      state.annotations = anns;
    }
    return {
      type: last && last.type, period: last && last.period, chapterId: last && last.chapterId,
      mark: !!document.querySelector('#morningMain mark.c4'),
      sideItems: document.querySelectorAll('#morningSide .hl-item').length,
    };
  });
  console.log('5. 晨兴划线:', r5.type === 'morning' && r5.period === '2026-03' && r5.mark && r5.sideItems >= 1 ? '✓' : '✗',
    '| 主区高亮:', r5.mark, '| 右栏汇总条数:', r5.sideItems);

  // 6. 笔记管理模块：听抄 tab 分组 + 点击条目选中进编辑面板（不再跳回原文）
  await page.click('#homeBtn');
  await new Promise((r) => setTimeout(r, 300));
  await page.click('#homeGrid .home-block[data-entry="notes"]');
  await new Promise((r) => setTimeout(r, 1200));
  const r6 = await page.evaluate(() => ({
    mod: document.body.classList.contains('body-mod-notes'),
    tabs: [...document.querySelectorAll('.notes-tab')].map(t => t.textContent).join('|'),
    groups: [...document.querySelectorAll('.notes-group')].map(g => g.textContent).join('|'),
  }));
  console.log('6. 笔记模块:', r6.mod && r6.tabs.includes('听抄') ? '✓' : '✗', '| 分组:', r6.groups);
  // 切到听抄 tab 找条目，点击 → 右栏编辑面板出现
  await page.evaluate(() => { [...document.querySelectorAll('.notes-tab')].find(t => t.textContent === '听抄').click(); });
  await new Promise((r) => setTimeout(r, 500));
  const itemCount = await page.$$eval('.notes-item', els => els.length);
  if (itemCount) {
    // 大段笔记项带 .notes-item-kind 图标，标注项没有——点标注项
    await page.evaluate(() => {
      const ann = [...document.querySelectorAll('.notes-item')].find(el => !el.querySelector('.notes-item-kind'));
      if (ann) ann.click();
    });
    await new Promise((r) => setTimeout(r, 500));
    const r6b = await page.evaluate(() => ({
      panelTitle: document.querySelector('.notes-panel-title')?.textContent,
      modMorning: document.body.classList.contains('body-mod-morning'),
      stayNotes: document.body.classList.contains('body-mod-notes'),
    }));
    console.log('   点击选中:', r6b.panelTitle === '听抄标注' && r6b.stayNotes && !r6b.modMorning ? '✓' : '✗', '| 面板:', r6b.panelTitle);
  } else {
    console.log('   点击选中: ✗ 无条目');
  }

  // 7. ⌂ 回首页再进晨兴 → 恢复上次位置
  await page.click('#homeBtn');
  await new Promise((r) => setTimeout(r, 300));
  await page.click('#homeGrid .home-block[data-entry="morning"]');
  await new Promise((r) => setTimeout(r, 2500));
  const r7 = await page.evaluate(() => ({
    crumb: document.querySelector('#chapterLabel').textContent.slice(0, 22),
    periodName: document.querySelector('#bookName').textContent,
  }));
  console.log('7. 回首页再进恢复:', r7.periodName === '国殇节国际相调特会' && r7.crumb.includes('第2篇') ? '✓' : '✗', '|', r7.crumb);

  // 8. 听抄专属长短句小标题（scanMorningHeadings）：六月半年度训练第 1 篇补识「我们学基督，就是借着吃基督而被基督顶替」，
  //    纯经文引文「“救主以色列的神啊…”」在第 2 篇不误加粗（放在末尾，不影响前面按默认期断言的步骤）
  await page.evaluate(() => openMorningArticle('2026-04', 1));
  await page.waitForFunction(() =>
    document.querySelector('#morningMain .morning-content')?.dataset.period === '2026-04' &&
    [...document.querySelectorAll('#morningMain .morning-head')].some(e => e.textContent.includes('我们学基督，就是借着吃基督')), { timeout: 10000 });
  const r8a = await page.evaluate(() => ({
    period: document.querySelector('#morningMain .morning-content')?.dataset.period,
    has: [...document.querySelectorAll('#morningMain .morning-head')].some(e => e.textContent.trim() === '我们学基督，就是借着吃基督而被基督顶替'),
  }));
  console.log('8a. 听抄长句小标题补识(2026-04 第1篇):', r8a.period === '2026-04' && r8a.has ? '✓' : '✗', '| period:', r8a.period);
  await page.evaluate(() => openMorningArticle('2026-04', 2));
  await page.waitForFunction(() =>
    document.querySelector('#morningMain .morning-content')?.dataset.chapter === '2' &&
    document.querySelectorAll('#morningMain .morning-head').length > 0, { timeout: 10000 });
  const r8b = await page.evaluate(() =>
    [...document.querySelectorAll('#morningMain .morning-head')].some(e => e.textContent.trim() === '“救主以色列的神啊，你实在是自隐的神”'));
  console.log('8b. 听抄经文引文不误判为小标题:', !r8b ? '✓' : '✗');

  console.log('\nJS 错误:', errors.length ? errors : '无');
  await browser.close();
  server.kill();
}

main().catch((e) => { console.error(e); process.exit(1); });
