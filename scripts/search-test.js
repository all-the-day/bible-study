/* 统一检索专项（2026-10-20）
 *
 * 覆盖：首页分组检索（书报跨系列 / 书号 / 经文全文 / 注解全文 / 标注）、
 * 真实总数与「查看全部」、命中高亮、合集层搜索、抽屉书报跨系列与计数、
 * 抽屉「书卷+章」、空态。
 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8788;   // 测试专用端口：不碰用户遗留的 8765（否则会静默跑在旧代码上）

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox'],
  });
  let fail = 0;
  const check = (name, ok, extra) => {
    console.log(`${name}: ${ok ? '✓' : '✗'}${extra ? ' | ' + extra : ''}`);
    if (!ok) fail = 1;
  };
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 800));

    const typeSearch = async (q, wait) => {
      await page.evaluate(() => {
        const el = document.querySelector('#homeSearch');
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.type('#homeSearch', q);
      await new Promise((r) => setTimeout(r, wait || 1800));
    };
    const group = (k) => page.evaluate((kind) => {
      const g = document.querySelector(`#homeSearchResults .sr-group[data-g="${kind}"]`);
      if (!g) return null;
      const selector = kind === 'books' ? '.sr-book-card[data-k]' : '.home-sr-item[data-k]';
      return {
        count: +g.querySelector('.sr-count').textContent,
        items: [...g.querySelectorAll(selector)].map(x => x.textContent),
        more: !!g.querySelector('[data-more]'),
        open: g.open,
      };
    }, k);

    // 1. 书报跨系列：搜到的结果来自不同系列（不再是「当前系列」）
    await typeSearch('两种的认识');
    const g1 = await group('books');
    check('1. 书报跨系列', !!g1 && g1.items.length > 0
      && g1.items.some(t => t.includes('十二篮')) && g1.items.some(t => t.includes('其他')),
      g1 ? `首条:${(g1.items[0] || '').slice(0, 34)} 总数:${g1.count}` : '无书报组');

    // 搜索态浮层：结果不能撑开首页流，底层合集块保持原位；关闭后恢复首页。
    await page.click('#homeSearch');
    await page.type('#homeSearch', '10');
    await new Promise((r) => setTimeout(r, 500));
    const overlay = await page.evaluate(() => ({
      open: document.body.classList.contains('home-search-open'),
      position: getComputedStyle(document.querySelector('#homeSearchBox')).position,
      gridTop: document.querySelector('#homeGrid').getBoundingClientRect().top,
      hash: location.hash,
      closeVisible: !document.querySelector('#homeSearchClose').hidden,
    }));
    check('1a. 首页搜索为浮层', overlay.open && overlay.position === 'fixed'
      && overlay.hash.startsWith('#/search/') && overlay.closeVisible,
      `top=${overlay.gridTop} hash=${overlay.hash}`);
    await page.click('#homeSearchClose');
    await new Promise((r) => setTimeout(r, 100));
    const closed = await page.evaluate(() => ({
      open: document.body.classList.contains('home-search-open'),
      hash: location.hash,
      value: document.querySelector('#homeSearch').value,
    }));
    check('1b. 关闭搜索恢复首页', !closed.open && closed.hash === '' && closed.value === '');

    // 2. 书号：1001 → 到底有没有神，且结果带 #1001
    await typeSearch('1001');
    const g2 = await group('books');
    check('2. 书号精确匹配为单书卡', !!g2 && g2.count === 1 && g2.items.length === 1
      && g2.items[0].includes('#1001') && g2.items[0].includes('到底有没有神'),
      g2 ? `首条:${(g2.items[0] || '').slice(0, 40)} 总数:${g2.count}` : '无书报组');

    // 3. 书号点击直进：点 1001 首条 → 书报模块且该书为「到底有没有神」
    //    （1001 同时存在于 gospel 与 fuyintiandi，两者都算对）
    const jumped2 = await page.evaluate(() => {
      const g = document.querySelector('#homeSearchResults .sr-group[data-g="books"] .sr-book-card[data-k]');
      if (!g) return null;
      g.click();
      return true;
    });
    await new Promise((r) => setTimeout(r, 2500));
    const r3 = await page.evaluate(() => ({
      work: state.screen === 'work',
      mod: state.activeModule,
      series: state.bookSeries,
      book: state.bookMeta && state.bookMeta.volumes[state.bookVolume - 1]
        && state.bookMeta.volumes[state.bookVolume - 1].books[state.bookBook]
        && state.bookMeta.volumes[state.bookVolume - 1].books[state.bookBook].title,
      crumb: (document.querySelector('#chapterLabel') || {}).textContent || '',
    }));
    check('3. 书号结果跳转', jumped2 && r3.work && r3.mod === 'books'
      && /到底有没有神/.test((r3.book || '') + (r3.crumb || '')),
      `${r3.series} | ${r3.book || r3.crumb}`);

    // 4. 经文全文：起初神创造 → 创 1:1
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 400));
    await typeSearch('起初神创造');
    const g4 = await group('verse');
    check('4. 经文全文', !!g4 && g4.items.some(t => t.includes('创世记 1:1')),
      g4 ? `首条:${(g4.items[0] || '').slice(0, 40)}` : '无经文组');

    // 4b. 经文结果点击 → 读经模块并定位到该节
    await page.evaluate(() => {
      const group = document.querySelector('#homeSearchResults .sr-group[data-g="verse"]');
      if (group) group.open = true;
      const el = document.querySelector('#homeSearchResults .sr-group[data-g="verse"] .home-sr-item[data-k]');
      if (el) el.click();
    });
    await new Promise((r) => setTimeout(r, 2500));
    const r4b = await page.evaluate(() => ({
      mod: state.activeModule,
      book: state.currentBook && state.currentBook.index,
      ch: state.currentChapter,
      flash: !!document.querySelector('.verse.flash'),
    }));
    check('4b. 经文跳转定位', r4b.mod === 'bible' && r4b.book === 1 && r4b.ch === 1,
      `书卷:${r4b.book} 章:${r4b.ch} 高亮:${r4b.flash}`);

    // 5. 注解全文：诸天 → 命中的定位带「注N」
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 400));
    await typeSearch('诸天');
    const g5 = await group('fn');
    check('5. 注解全文', !!g5 && g5.items.some(t => /注\d+/.test(t)),
      g5 ? `首条:${(g5.items[0] || '').slice(0, 40)}` : '无注解组');

    // 6. 真实总数 + 查看全部：高频词的结果总数 > 预览条数，且能开弹窗
    await typeSearch('基督');
    const g6 = await group('books');
    const opened6 = await page.evaluate(() => {
      const more = document.querySelector('#homeSearchResults .sr-group[data-g="books"] [data-more]');
      if (!more) return null;
      more.click();
      return { title: document.querySelector('#popupTitle').textContent, rows: document.querySelectorAll('#popupBody .sr-book-card[data-k]').length };
    });
    await new Promise((r) => setTimeout(r, 300));
    const popup6 = opened6 || await page.evaluate(() => ({
      title: document.querySelector('#popupTitle').textContent,
      rows: document.querySelectorAll('#popupBody .sr-book-card[data-k]').length,
    }));
    check('6. 真实书数与查看全部', !!g6 && g6.count > 5 && g6.more && popup6.rows > 5 && /本/.test(popup6.title),
      g6 ? `总数:${g6.count} 弹窗:${popup6.title} 行:${popup6.rows}` : '无书报组');
    // 6a. “查看全部”结果跳转后必须清理首页搜索态；一次返回直接回到首页历史项。
    await page.evaluate(() => {
      const item = document.querySelector('#popupBody .sr-book-card[data-k]');
      if (item) item.click();
    });
    await new Promise((r) => setTimeout(r, 2200));
    const r6a = await page.evaluate(() => ({
      screen: state.screen,
      mod: state.activeModule,
      searchOpen: document.body.classList.contains('home-search-open'),
      searchFlag: _homeSearchOpen,
      value: document.querySelector('#homeSearch').value,
      results: document.querySelector('#homeSearchResults').textContent,
      hash: location.hash,
    }));
    check('6a. 查看全部跳转清理搜索态', r6a.screen === 'work' && r6a.mod === 'books'
      && !r6a.searchOpen && !r6a.searchFlag && !r6a.value && !r6a.results,
      `${r6a.mod} ${r6a.hash} searchOpen=${r6a.searchOpen}`);
    await page.evaluate(() => history.back());
    await new Promise((r) => setTimeout(r, 1200));
    const r6b = await page.evaluate(() => ({ screen: state.screen, hash: location.hash, searchOpen: _homeSearchOpen }));
    check('6b. 查看全部跳转后一次返回回首页', r6b.screen === 'home' && !r6b.hash && !r6b.searchOpen,
      `${r6b.screen} ${r6b.hash}`);
    await typeSearch('基督');
    await page.evaluate(() => { if (typeof closePopupAll === 'function') closePopupAll(); });

    // 7. 命中高亮：结果行含 <mark class="sr-hit">
    const r7 = await page.evaluate(() => document.querySelectorAll('#homeSearchResults mark.sr-hit').length);
    check('7. 命中高亮', r7 > 0, `mark 数:${r7}`);
    const r7b = await page.evaluate(() => [...document.querySelectorAll('#homeSearchResults .sr-group')]
      .map(g => ({ kind: g.dataset.g, open: g.open })));
    check('7b. 首页书报优先展开', r7b[0]?.kind === 'books' && r7b[0]?.open
      && r7b.filter(g => g.kind !== 'books').every(g => !g.open), JSON.stringify(r7b));

    // 8. 空态（此时已在首页，⌂ 隐藏不可点）
    await typeSearch('zzz不存在的词zzz');
    const r8 = await page.evaluate(() => {
      const el = document.querySelector('#homeSearchResults');
      return { none: !!el.querySelector('.sr-none'), text: (el.textContent || '').slice(0, 20) };
    });
    check('8. 空态', r8.none, r8.text);

    // 9. 抽屉：书报搜索跨系列 + 真实计数（含「显示前 N 条」）
    await page.evaluate(() => { document.querySelector('#homeSearch').value = ''; });
    await page.click('#homeGrid .home-block[data-entry="bookhub"]');
    await new Promise((r) => setTimeout(r, 1200));
    await page.evaluate(() => { document.querySelector('.home-block[data-series="slat"]')?.click(); });
    await new Promise((r) => setTimeout(r, 2000));
    // 桌面停靠列常驻，搜索条已在 DOM 里，直接触发 input（不必再点 ☰ 收起/展开）
    await page.evaluate(() => {
      const el = document.querySelector('#dwSearchInput');
      el.value = '两种的认识';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForFunction(() => {
      const head = document.querySelector('#dwSearchResults .dw-sr-head')?.textContent || '';
      return head && !head.includes('搜索中');
    }, { timeout: 15000 });
    const r9 = await page.evaluate(() => ({
      head: document.querySelector('#dwSearchResults .dw-sr-head')?.textContent || '',
      items: [...document.querySelectorAll('#dwSearchResults .dw-item[data-sr="books"],#dwSearchResults .dw-item[data-sr="books-cat"]')].map(x => x.textContent),
    }));
    check('9. 抽屉书报跨系列', r9.items.length > 0 && r9.items.some(t => t.includes('其他')) && r9.items.some(t => t.includes('十二篮')),
      `${r9.head.slice(0, 30)} | ${(r9.items[0] || '').slice(0, 34)}`);

    // 9b. 抽屉计数：高频词显示真实总数 + 「显示前 50 条」
    await page.evaluate(() => {
      const el = document.querySelector('#dwSearchInput');
      el.value = '基督';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForFunction(() => {
      const head = document.querySelector('#dwSearchResults .dw-sr-head')?.textContent || '';
      return head && !head.includes('搜索中');
    }, { timeout: 15000 });
    const r9b = await page.evaluate(() => document.querySelector('#dwSearchResults .dw-sr-head')?.textContent || '');
    const m9b = r9b.match(/共 (\d+) 本结果，显示前 (\d+) 本/);
    check('9b. 抽屉真实计数', !!m9b && +m9b[1] > +m9b[2], r9b.slice(0, 40));

    // 10. 抽屉「书卷+章」：切到读经模块后搜「创24」→ 章结果
    await page.evaluate(() => enterModule('bible'));
    await new Promise((r) => setTimeout(r, 1200));
    await page.evaluate(() => {
      const el = document.querySelector('#dwSearchInput');
      el.value = '创24';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await new Promise((r) => setTimeout(r, 1200));
    const r10 = await page.evaluate(() => {
      const el = document.querySelector('#dwSearchResults .dw-item[data-sr="bible-ch"]');
      return el ? { text: el.textContent, b: el.dataset.b, c: el.dataset.c } : null;
    });
    check('10. 抽屉书卷+章', !!r10 && r10.b === '1' && r10.c === '24', r10 ? r10.text : '无结果');
    // 10a. 结果层不遮搜索条/分段：结果层从搜索条+分段下方开始（此前 inset:0 盖住整个抽屉）
    const r10a = await page.evaluate(() => {
      const res = document.querySelector('#dwSearchResults');
      const cs = getComputedStyle(res);
      const top = parseFloat(cs.top) || 0;
      const search = document.querySelector('#navDrawer .dw-search');
      const seg = document.querySelector('#dwSeg');
      return {
        top,
        isAbsolute: cs.position === 'absolute',
        hasSearch: !!search, hasSeg: !!seg,
        paddingTop: parseFloat(cs.paddingTop) || 0,
      };
    });
    check('10a. 抽屉搜索结果层不盖住搜索条与分段', r10a.isAbsolute && r10a.top >= 90 && r10a.paddingTop === 0,
      JSON.stringify(r10a));
    await page.evaluate(() => document.querySelector('#dwSearchResults .dw-item[data-sr="bible-ch"]')?.click());
    await new Promise((r) => setTimeout(r, 1800));
    const r10b = await page.evaluate(() => ({ mod: state.activeModule, ch: state.currentChapter }));
    check('10b. 书卷+章跳转', r10b.mod === 'bible' && r10b.ch === 24, `章:${r10b.ch}`);

    // 11. 标注搜索：从非读经模块回首页点击，等待模块就位后再定位到创 24:5
    await page.evaluate(async () => {
      await enterModule('books', { series: 'slat', volume: 1, book: 0, chapter: 0 });
      const a = {
        id: 'search-ann-race', type: 'verse', book: 1, chapter: 24, verse: 5, half: '',
        start: 0, end: 2, text: '亚伯兰', prefix: '', suffix: '',
        colorId: 'c1', underline: false, note: '稳定性跳转唯一标记',
      };
      const i = state.annotations.findIndex(x => x.id === a.id);
      if (i >= 0) state.annotations[i] = a;
      else state.annotations.push(a);
      localStorage.setItem(LS_ANNOTATIONS, JSON.stringify(state.annotations));
      showHome();
    });
    await new Promise((r) => setTimeout(r, 400));
    await typeSearch('稳定性跳转唯一标记');
    const g11 = await group('ann');
    check('11. 标注搜索结果', !!g11 && g11.items.some(t => t.includes('稳定性跳转唯一标记')),
      g11 ? `总数:${g11.count}` : '无标注组');
    await page.evaluate(() => {
      const group = document.querySelector('#homeSearchResults .sr-group[data-g="ann"]');
      if (group) group.open = true;
      const el = document.querySelector('#homeSearchResults .sr-group[data-g="ann"] .home-sr-item[data-k]');
      if (el) el.click();
    });
    await new Promise((r) => setTimeout(r, 1000));
    const r11 = await page.evaluate(() => ({
      mod: state.activeModule,
      book: state.currentBook && state.currentBook.index,
      ch: state.currentChapter,
      flash: !!document.querySelector('.vtext[data-verse="5"]')?.closest('.verse.flash'),
    }));
    check('11b. 非读经模块搜索标注跳转', r11.mod === 'bible' && r11.book === 1
      && r11.ch === 24 && r11.flash,
      `模块:${r11.mod} 书卷:${r11.book} 章:${r11.ch} 高亮:${r11.flash}`);

    console.log('\nJS 错误:', errors.length ? errors : '无');
    // 12. 书号目录（booknums）：2039 → sg 4:3 包罗万有的基督（无号系列的跨源书号检索）
    await page.click('#homeBtn');
    await new Promise((r) => setTimeout(r, 400));
    await typeSearch('2039');
    const g12 = await group('books');
    check('12. 书号目录 2039', !!g12 && g12.items.some(t => t.includes('#2039') && t.includes('包罗万有的基督')),
      g12 ? `首条:${(g12.items[0] || '').slice(0, 40)}` : '无书报组');
    await typeSearch('包罗万有的基督 2039');
    const g12b = await group('books');
    check('12b. 多词含书号', !!g12b && g12b.items.some(t => t.includes('#2039')),
      g12b ? `首条:${(g12b.items[0] || '').slice(0, 40)}` : '无书报组');
    const jumped12 = await page.evaluate(() => {
      const el = document.querySelector('#homeSearchResults .sr-group[data-g="books"] .home-sr-item[data-k]');
      if (!el) return null;
      el.click(); return true;
    });
    await new Promise((r) => setTimeout(r, 2000));
    const r12 = await page.evaluate(() => ({ mod: state.activeModule, s: state.bookSeries, v: state.bookVolume, b: state.bookBook }));
    check('12c. 2039 跳转', jumped12 && r12.mod === 'books' && r12.s === 'sg' && r12.v === 4 && r12.b === 3,
      `${r12.s} ${r12.v}:${r12.b}`);
    await page.evaluate(() => { const b = document.querySelector('#homeBtn'); if (b) b.click(); });
    await new Promise((r) => setTimeout(r, 500));
    await typeSearch('包罗万有的基督');
    const title2039 = await group('books');
    check('12c2. 书名命中统一书号卡且不重复', !!title2039
      && title2039.items.filter(t => t.includes('#2039') && t.includes('包罗万有的基督')).length === 1,
      title2039 ? `总书卡:${title2039.count} | ${title2039.items.find(t => t.includes('#2039')) || '未命中 #2039'}` : '无书报组');
    const clickedBookChapter = await page.evaluate(() => {
      const group = document.querySelector('#homeSearchResults .sr-group[data-g="books"]');
      const card = group && [...group.querySelectorAll('.sr-book-card[data-k]')]
        .find(el => el.textContent.includes('#2039'));
      const details = card && card.nextElementSibling;
      if (!details || !details.matches('.sr-book-matches')) return false;
      details.open = true;
      const chapter = details.querySelector('.home-sr-item[data-k]');
      if (!chapter) return false;
      chapter.click();
      return true;
    });
    await new Promise((r) => setTimeout(r, 1800));
    const titleChapterRoute = await page.evaluate(() => ({
      mod: state.activeModule, series: state.bookSeries, volume: state.bookVolume,
      book: state.bookBook, chapter: state.bookChapter,
    }));
    check('12c3. 展开书卡后章目精确跳转', clickedBookChapter && titleChapterRoute.mod === 'books'
      && titleChapterRoute.series === 'sg' && titleChapterRoute.volume === 4 && titleChapterRoute.book === 3
      && titleChapterRoute.chapter >= 0,
      `${titleChapterRoute.series} ${titleChapterRoute.volume}:${titleChapterRoute.book}:${titleChapterRoute.chapter}`);
    await page.evaluate(() => { const b = document.querySelector('#homeBtn'); if (b) b.click(); });
    await new Promise((r) => setTimeout(r, 500));
    await typeSearch('1055');
    const g12d = await group('books');
    check('12d. 多部书号聚合成单卡', !!g12d && g12d.count === 1 && g12d.items.length === 1
      && g12d.items[0].includes('#1055') && g12d.items[0].includes('8 部'),
      g12d ? `总数:${g12d.count} 首条:${(g12d.items[0] || '').slice(0, 46)}` : '无书报组');
    await typeSearch('福音');
    const gospelBooks = await group('books');
    check('12d2. 系列名不扩散为章级噪音', !!gospelBooks && gospelBooks.count < 2590,
      gospelBooks ? `书卡数:${gospelBooks.count}` : '无书报组');
    await page.evaluate(() => { const b = document.querySelector('#homeBtn'); if (b) b.click(); });
    await new Promise((r) => setTimeout(r, 500));
    await typeSearch('3177');
    const g12e = await group('books');
    check('12e. 书号目录未收录（3177 线上无正文）', !!g12e && g12e.items.some(t => t.includes('库内暂无此书')),
      g12e ? `首条:${(g12e.items[0] || '').slice(0, 40)}` : '无书报组');
    // 12f. 抽屉搜索书号目录命中 → 点击跳转（go() 修复回归：曾丢 go 变 openBookChapter(NaN)）
    await page.evaluate(async () => {
      await ensureBookSearchIndex();
      dwState.query = '2039';
      await renderDrawerSearch('books');
    });
    await new Promise((r) => setTimeout(r, 800));
    const d2039 = await page.evaluate(() => {
      const it = document.querySelector('#dwSearchResults [data-sr="books-cat"]');
      if (!it) return { found: false };
      it.click();
      return { found: true };
    });
    await new Promise((r) => setTimeout(r, 1500));
    const r12f = await page.evaluate(() => ({ mod: state.activeModule, s: state.bookSeries, v: state.bookVolume, b: state.bookBook }));
    check('12f. 抽屉 2039 跳转', d2039.found && r12f.mod === 'books' && r12f.s === 'sg' && r12f.v === 4 && r12f.b === 3,
      `${r12f.s} ${r12f.v}:${r12f.b}`);

    if (errors.length) fail = 1;
  } finally {
    await browser.close();
    server.kill();
  }
  process.exit(fail);
}

main().catch((e) => { console.error(e); process.exit(1); });
