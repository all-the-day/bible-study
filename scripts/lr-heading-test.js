/* 生命读经标题识别测试（#39）：编号式/短行标题 + 经节短语式长标题（独立成行且上下长段） */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8765;

async function main() {
  const server = spawn('python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const puppeteer = require('D:/AIWorkSpace/project/bible-reader/node_modules/puppeteer-core');  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  await page.waitForFunction(() => document.getElementById('splash').classList.contains('hidden'), { timeout: 30000 });

  // ---- A. 单元级：scanLrHeadings / detectLrHeading 规则（#39 核心判据）----
  const unit = await page.evaluate(() => {
    // 构造：长段 + 15字短语独立行 + 长段 → 应识别为 level0 标题；同一短语内嵌在长段中不得识别
    const long = '这是一段很长的正文内容用于构造上下邻居的长段落信号测试'.repeat(3);
    const content = [long, '丰丰富富的在悟性上有充分的确信', long].join('\n');
    const scanned = scanLrHeadings(content);
    const embedded = scanLrHeadings([`${long}丰丰富富的在悟性上有充分的确信${long}`].join('\n'));
    return {
      titleHeading: scanned[1].heading,
      embeddedHeading: embedded[0].heading,
      detectShort: detectLrHeading('需要操练我们的全人'),          // 9字（旧规则命中）
      detectLong: detectLrHeading('丰丰富富的在悟性上有充分的确信'), // 15字（旧规则不命中）
      detectNumbered: detectLrHeading('一 神的心意'),
    };
  });
  console.log('A1. 独立长短语识别为标题(level0):', unit.titleHeading && unit.titleHeading.level === 0 ? '✓' : '✗');
  console.log('A2. 内嵌短语不识别:', unit.embeddedHeading === null ? '✓' : '✗');
  console.log('A3. 旧规则保留(短行命中/长行不命中/编号命中):',
    unit.detectShort && unit.detectShort.level === 0 && unit.detectLong === null && unit.detectNumbered && unit.detectNumbered.level === 2 ? '✓' : '✗');

  // ---- B. 真实数据：歌罗西书·生命读经第十八篇（article 18）----
  const data = await page.evaluate(async () => {
    const d = await (await fetch('data/lifereading/%E8%A5%BF.json')).json();
    const a = d.articles.find(x => x.id === 18);
    const scanned = scanLrHeadings(a.content);
    return {
      found: !!a,
      headingTexts: scanned.filter(x => x.heading).map(x => x.line.trim()),
    };
  });
  const wantHeadings = ['需要操练我们的全人', '丰丰富富的在悟性上有充分的确信', '一切智慧和知识的宝藏，都藏在基督里面', '神格丰满的具体化身'];
  const allHit = wantHeadings.every(t => data.headingTexts.includes(t));
  console.log('B1. 西书十八篇 4 个小标题全部识别:', allHit ? '✓' : '✗',
    '| 命中:', data.headingTexts.length, '| 缺:', wantHeadings.filter(t => !data.headingTexts.includes(t)).join(' / ') || '无');

  // ---- C. 浏览器 e2e：进入生命读经模块 → 打开西书第十八篇 → 正文 lr-head 与 TOC 一致 ----
  await page.evaluate(() => enterModule('lifereading', { bookIndex: 51, articleId: 18 }));
  await new Promise((r) => setTimeout(r, 1800));
  const dom = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('#lrMain .lr-head')].map(el => ({
      cls: el.className.replace('lr-head ', ''),
      text: el.textContent.trim(),
      id: el.id,
    }));
    const toc = [...document.querySelectorAll('.lr-toc-item')].map(el => ({ text: el.textContent.trim(), target: el.dataset.target }));
    return { heads, toc };
  });
  const headTexts = dom.heads.map(h => h.text);
  const c1 = wantHeadings.every(t => headTexts.includes(t));
  const c2 = wantHeadings.every(t => dom.toc.some(x => x.text === t));
  const h15 = dom.heads.find(h => h.text === '丰丰富富的在悟性上有充分的确信');
  const t15 = dom.toc.find(x => x.text === '丰丰富富的在悟性上有充分的确信');
  const c3 = h15 && h15.cls === 'lr-h0' && t15 && t15.target === h15.id;
  console.log('C1. 正文渲染 4 个标题:', c1 ? '✓' : '✗', '|', headTexts.join(' / '));
  console.log('C2. 右栏纲目含 4 个标题:', c2 ? '✓' : '✗', '| 纲目项:', dom.toc.length);
  console.log('C3. 15字标题为 lr-h0 且 TOC 锚点对齐正文 id:', c3 ? '✓' : '✗',
    '| head id:', h15 && h15.id, '| toc target:', t15 && t15.target);

  // C4. 点 TOC 项 → 能定位到对应正文标题（id 存在）
  if (t15) {
    await page.evaluate((target) => {
      const item = [...document.querySelectorAll('.lr-toc-item')].find(x => x.dataset.target === target);
      if (item) item.click();
    }, t15.target);
    await new Promise((r) => setTimeout(r, 400));
    const located = await page.evaluate((target) => !!document.getElementById(target), t15.target);
    console.log('C4. 点 TOC 定位到 15 字标题:', located ? '✓' : '✗');
  } else {
    console.log('C4. 点 TOC 定位到 15 字标题: ✗ | 无 TOC 项');
  }

  // ---- D. 三套体系各自适配：ezoe 源站 srcheads / 非 ezoe 兜底 / 听抄 互不污染 ----
  const sep = await page.evaluate(() => {
    const long = '这是一段很长的正文内容用来模拟书报与听抄上下文的长段落环境信号。'.repeat(2);
    const bookContent = ['测试书名', '第一章 测试章名', '壹 编号大纲行', '短行标题', long, '十五字以上的普通短语猜测句不进入非ezoe兜底'].join('\n');
    const fallback = collectBookHeadings(bookContent, '第一章 测试章名', '测试书名', null).map(h => h.text);
    const forcedEmpty = collectBookHeadings(bookContent, '第一章 测试章名', '测试书名', []).length;
    const srcObj = { h: [{ t: '短行标题', l: 1 }], n: [{ t: '壹 编号大纲行', l: 1 }] };
    const srcToc = collectBookHeadings(bookContent, '第一章 测试章名', '测试书名', null, srcObj);
    const srcNums = collectBookSrcExtraNums(bookContent, '第一章 测试章名', '测试书名', srcObj, new Set(srcToc.map(x => x.line)));

    const mLines = [
      long,
      '信徒是麦子，里面有神圣的生命；生命乃是神自己给人享受',
      '信徒是麦子，里面有神圣的生命；生命乃是神自己给人享受（诗三六7～9）。我们要吃基督，让这神圣的生命在我们里面长大。' + long,
      '“救主以色列的神啊，你实在是自隐的神”',
      long,
      '众活星是“心中定大志的”，也是“心中设大谋的”',
      '众活星是“心中定大志的”，也是“心中设大谋的”；他们是爱神的人，如同“星宿”照耀穹苍，在同工中彰显基督。',
      long,
      '1　神借着一再向人显现，将祂自己灌输到人里面—创十二1～3。',
      'a　认识神是父，乃是认识祂是源头—太十五13。',
    ];
    const mScanned = scanMorningHeadings(mLines.join('\n'));
    const mQuoteExcluded = mScanned[3] === null;
    const lrScanned = scanLrHeadings(['long', '“救主以色列的神啊，你实在是自隐的神”', 'long'].map((x, idx) => idx !== 1 ? long : x).join('\n'));
    return {
      fallback, forcedEmpty,
      srcTocText: srcToc.map(x => x.text), srcTocLv: srcToc.map(x => x.level),
      srcNumLv: srcNums.get(2),
      mExtra: !!(mScanned[1] && mScanned[1].level === 0),
      mQuoteExcluded,
      mInnerQuoteKept: !!(mScanned[5] && mScanned[5].level === 0),
      mHalfNum: !!(mScanned[8] && mScanned[8].level === 3 && mScanned[9] && mScanned[9].level === 4),
      detectUnchanged: detectLrHeading('信徒是麦子，里面有神圣的生命；生命乃是神自己给人享受') === null,
      lrQuoteStillOwnRule: !!(lrScanned[1].heading && lrScanned[1].heading.level === 0),
    };
  });
  const d1 = sep.fallback.includes('壹 编号大纲行') && sep.fallback.includes('短行标题') &&
    !sep.fallback.includes('十五字以上的普通短语猜测句不进入非ezoe兜底') && sep.forcedEmpty === 0;
  console.log('D1. 非 ezoe 未策展兜底只走原编号/短行规则(不再做字数猜测)、[]仍压制:', d1 ? '✓' : '✗', '|', sep.fallback.join(' / '));
  const d2 = sep.srcTocText.length === 1 && sep.srcTocText[0] === '短行标题' && sep.srcTocLv[0] === 1 && sep.srcNumLv === 1;
  console.log('D2. 源站 srcheads {h,n} 解析：h 进 TOC 带层级、n 只进正文加粗:', d2 ? '✓' : '✗');
  console.log('D3. 听抄专属规则（复述长句命中+引文排除+半角编号3/4级）:', sep.mExtra && sep.mQuoteExcluded && sep.mInnerQuoteKept && sep.detectUnchanged && sep.mHalfNum ? '✓' : '✗');
  console.log('D4. 生命读经 scanLrHeadings 规则零改动:', sep.lrQuoteStillOwnRule ? '✓' : '✗');

  console.log('JS 错误:', errors.length ? errors : '无');
  await browser.close();
  server.kill();
  if (errors.length) process.exit(1);
}
main().catch((e) => { console.error('测试失败:', e.message); process.exit(1); });
