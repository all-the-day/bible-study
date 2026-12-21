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

  console.log('JS 错误:', errors.length ? errors : '无');
  await browser.close();
  if (errors.length) process.exit(1);
  server.kill();
}
main().catch((e) => { console.error('测试失败:', e.message); process.exit(1); });
