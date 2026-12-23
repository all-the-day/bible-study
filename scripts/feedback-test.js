/* 划线工具栏 + 选区内容错误反馈专项（2026-12-23）：
 * 1) 工具栏为图标+文字 4 按钮（下划线/加笔记/反馈/复制），等宽 ≥44px 触控区，无「引用到笔记」入口
 * 2) 选区点「反馈」→ 弹窗带 app 来源标识、定位与原文；转义 HTML 特殊字符
 * 3) 提交 payload 含 app 标识 + 内容错误定位 + 原文；长选区截断；服务端零改动
 * 4) 两入口不串状态：关闭选区反馈后从顶栏打开，不带旧选区上下文
 * 5) mousedown→mouseup 后工具栏不复弹；390px 不溢出；暗夜主题 --ft-report 提高对比度
 * 自起 :8792 静态服务器（与 run-all-tests 其他测试隔离），结束即 kill。 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8792;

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
  await page.evaluateOnNewDocument(() => { window.BIBLE_SKIP_UPDATE = true; });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForSelector('#homeGrid .home-block', { timeout: 15000 });
  let pass = 0, fail = 0;
  const check = (name, ok, extra) => {
    if (ok) { pass++; console.log(`✓ ${name}`); }
    else { fail++; console.log(`✗ ${name} ${extra || ''}`); }
  };
  await page.evaluate(() => enterWork());
  await new Promise((r) => setTimeout(r, 800));

  // 选中创1:1 的「起初」
  const selectText = async (len = 2) => page.evaluate((n) => {
    const el = document.querySelector('#verseContainer .vtext[data-verse]');
    const tn = [...el.childNodes].find(x => x.nodeType === 3 && x.textContent.includes('起初'));
    const i = tn.textContent.indexOf('起初');
    const r = document.createRange(); r.setStart(tn, i); r.setEnd(tn, i + n);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, len);

  await selectText();
  await new Promise((r) => setTimeout(r, 300));
  const btns = await page.evaluate(() => [...document.querySelectorAll('#floatTool .tool-btn')].map(b => ({
    text: b.innerText.trim(), svg: !!b.querySelector('svg'),
    w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height),
  })));
  check('1a. 工具栏图标+文字 4 按钮=下划线/加笔记/反馈/复制',
    btns.map(b => b.text).join('/') === '下划线/加笔记/反馈/复制' && btns.every(b => b.svg), JSON.stringify(btns));
  check('1b. 按钮触控区 ≥44px 且等宽',
    btns.every(b => b.w === btns[0].w && b.w >= 44 && b.h >= 44), JSON.stringify(btns));
  check('1c. 已撤掉「引用到笔记」入口', !btns.some(b => b.text.includes('引用')));

  // mock fetch 捕获提交 payload
  await page.evaluate(() => {
    window.__fb = [];
    const orig = window.fetch;
    window.fetch = function (url, opts) {
      if (String(url).includes('/api/feedback')) {
        window.__fb.push(opts.body);
        return Promise.resolve({ ok: true });
      }
      return orig.apply(this, arguments);
    };
  });

  // 点反馈（mousedown 触发 bindPress）
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('#floatTool .tool-btn')].find(x => x.innerText.includes('反馈'));
    b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    b.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  });
  await new Promise((r) => setTimeout(r, 300));
  const modal = await page.evaluate(() => ({
    app: (document.querySelector('.fb-app') || {}).innerText || '',
    ctx: (document.querySelector('.fb-ctx') || {}).innerText || '',
    type: (document.querySelector('#fbType') || {}).value || '',
  }));
  check('2a. 反馈弹窗带 app 来源标识', modal.app.includes('读经研读 · 网页版'), JSON.stringify(modal));
  check('2b. 反馈弹窗带定位与原文', modal.ctx.includes('创世记 1:1') && modal.ctx.includes('起初'), JSON.stringify(modal));
  check('2c. 选区反馈默认 Bug 类型', modal.type === 'bug', modal.type);
  check('2d. 反馈弹窗打开后工具栏不复弹',
    await page.evaluate(() => document.querySelector('#floatTool').hidden));

  await page.evaluate(() => { document.querySelector('#fbContent').value = '应是「起初」，误作「起初」'; });
  await page.evaluate(() => { document.querySelector('#fbSubmit').click(); });
  await new Promise((r) => setTimeout(r, 200));
  const payload = await page.evaluate(() => window.__fb[0] || '');
  check('3. 提交 payload 含 app 标识 + 内容错误定位 + 原文 + 用户说明',
    payload.includes('【读经研读 · 网页版】') && payload.includes('【内容错误 · 创世记 1:1】')
    && payload.includes('原文：起初') && payload.includes('应是「起初」'), payload);

  // 4. 两入口不串状态：关闭后从顶栏打开，不带旧选区
  await page.evaluate(() => { closePopupAll(); document.querySelector('#feedbackBtn').click(); });
  await new Promise((r) => setTimeout(r, 250));
  const topFb = await page.evaluate(() => ({
    hasCtx: !!document.querySelector('.fb-ctx'),
    hint: (document.querySelector('.fb-hint') || {}).innerText || '',
    app: (document.querySelector('.fb-app') || {}).innerText || '',
  }));
  check('4. 顶栏反馈不带旧选区上下文且有 app 标识',
    !topFb.hasCtx && topFb.hint.includes('遇到问题或有建议') && topFb.app.includes('读经研读'), JSON.stringify(topFb));
  await page.evaluate(() => closePopupAll());

  // 5. HTML 特殊字符转义（选区含 < > 时不执行脚本）
  const xss = await page.evaluate(() => {
    const el = document.querySelector('#verseContainer .vtext[data-verse]');
    const fake = { text: '<img src=x onerror=window.__xss=1>', citation: '创世记 1:1' };
    openFeedbackModal(fake);
    return { imgs: document.querySelectorAll('#popup img').length, text: document.querySelector('.fb-ctx').textContent };
  });
  check('5. 反馈上下文 HTML 转义', xss.imgs === 0 && xss.text.includes('<img'), JSON.stringify(xss));
  await page.evaluate(() => closePopupAll());

  // 6. 长选区 + 长用户说明，总 content 必须 ≤2000（服务端 server.py 硬限制）
  await page.evaluate(() => {
    window.__fb = [];
    openFeedbackModal({ text: '长'.repeat(1500), citation: '创世记 1:1' });
    document.querySelector('#fbContent').value = '说'.repeat(1500);
    document.querySelector('#fbSubmit').click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const longPayload = await page.evaluate(() => window.__fb[0] || '');
  const longContent = JSON.parse(longPayload || '{}').content || '';
  check('6. 长原文截断 + 总 content ≤2000（服务端上限）',
    longPayload.includes('已截断') && (longContent.match(/长/g) || []).length === 1000
    && longContent.length <= 2000 && longContent.endsWith('…(截断)'),
    'len=' + longContent.length + ' quote=' + (longContent.match(/长/g) || []).length);
  await page.evaluate(() => closePopupAll());

  // 7. 390px 不溢出
  await page.setViewport({ width: 390, height: 844 });
  await new Promise((r) => setTimeout(r, 200));
  await selectText();
  await new Promise((r) => setTimeout(r, 300));
  const mob = await page.evaluate(() => {
    const r = document.querySelector('#floatTool').getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), overflow: r.right > innerWidth || r.left < 0 };
  });
  check('7. 390px 工具栏不溢出', !mob.overflow, JSON.stringify(mob));

  // 8. 暗夜主题 --ft-report 对比度覆盖
  const dark = await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    return getComputedStyle(document.documentElement).getPropertyValue('--ft-report').trim();
  });
  check('8. 暗夜主题 --ft-report 走 --danger 提亮', dark === '#e07a76', dark);

  console.log(`\n${pass} passed, ${fail} failed`);
  console.log('JS 错误:', errors.length ? errors : '无');
  await browser.close();
  server.kill();
  process.exit(fail || errors.length ? 1 : 0);
}
main().catch((e) => { console.error('测试失败:', e.message); process.exit(1); });
