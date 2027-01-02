/* 经文引用识别回归测试：相对引用（无书卷前缀，如「创二四62，二五11」里的 二五11）识别、
 * 书卷上下文（defaultAcronym / 前文全书引用）、纯数字相对引用边界防护、章越界/节不存在过滤。
 * 覆盖 2026-08 修复：生命读经正文 ref-link 后续相对引用未识别。 */
const { spawn } = require('child_process');
const ROOT = require('path').resolve(__dirname, '..');
const PORT = 8766;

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

  let pass = 0, fail = 0;
  const check = (name, ok, extra) => {
    if (ok) { pass++; console.log(`✓ ${name}`); }
    else { fail++; console.log(`✗ ${name} ${extra || ''}`); }
  };

  // 进读经模块加载 bibleText（节存在校验需要）
  await page.evaluate(() => selectBook(1, 26));
  await page.waitForFunction(() => !!state.bibleText, { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 800));

  // detectRefs 返回 {start,end,refText}，refText 为 data-refs（相对引用是规范键如 创25:11）
  const refsOf = (text, defaultAcr) => page.evaluate(([t, a]) =>
    detectRefs(t, a).map(r => r.refText), [text, defaultAcr || null]);
  // 逐行取引用（书报注脚块：每行一条出处，不跨行累积上下文）
  const refsOfBook = (lines) => page.evaluate(
    ls => ls.map(t => detectRefs(t, null).map(r => r.refText)), lines);

  // 1. 用户报告：生命读经正文「创二四62，二五11」→ 二五11 识别为 创25:11
  let r = await refsOf('（创二四62，二五11。）', '创');
  check('1. 相对引用二五11 → 创25:11（defaultAcronym 提供上下文）', r.includes('创25:11'), JSON.stringify(r));
  r = await refsOf('（创二四62，二五11。）');
  check('2. 相对引用二五11 → 创25:11（前文全书引用提供上下文）', r.includes('创25:11'), JSON.stringify(r));

  // 3. 链式相对引用 + 范围
  r = await refsOf('（二五11，二六15～22，）', '创');
  check('3. 链式相对引用与范围', r.includes('创25:11') && r.includes('创26:15～22'), JSON.stringify(r));

  // 4. 注解相对引用（纯数字，defaultAcronym=注解所在书卷）
  r = await refsOf('（二一25，33。）见申十二5注1与17注1。', '创');
  check('4. 纯数字相对引用 33 → 创21:33', r.includes('创21:33'), JSON.stringify(r));

  // 5. em dash 前导的相对引用（真实注解数据）
  r = await refsOf('（由井所表征—二五11，二六15～22，）', '创');
  check('5. —后相对引用', r.includes('创25:11') && r.includes('创26:15～22'), JSON.stringify(r));

  // 6. 章越界过滤：弗只有6章，三二28 不识别（书卷推断错误）
  r = await refsOf('（弗一10，三2，三二28。）', '创');
  check('6. 章越界过滤（三二28 不识别）', r.includes('弗一10') && r.includes('弗3:2') && !r.includes('弗32:28'), JSON.stringify(r));

  // 7. 节不存在过滤：约壹1:18 不存在（约壹1仅10节），18 不识别
  r = await refsOf('（约壹一1，18。）');
  check('7. 节不存在过滤（约壹1:18 不识别）', r.includes('约壹一1') && !r.includes('约壹1:18'), JSON.stringify(r));

  // 7b. 书卷切分回退（反馈 #6）：数据源里 约一/约二/约三 = 约翰福音第 1/2/3 章，
  //     「约一14」= 约1:14，不能被最长别名 约一→约壹 抢走（约壹只有5章，14 越界）
  r = await refsOf('（约一14。）');
  check('7b. 约一14 识别为引用', r.length === 1 && r[0] === '约一14', JSON.stringify(r));
  let keys = await page.evaluate(() => resolveRefString('约一14'));
  check('7c. 约一14 解析为 约1:14', JSON.stringify(keys) === JSON.stringify(['约1:14']), JSON.stringify(keys));
  r = await refsOf('（约二11，约三16。）');
  check('7d. 约二11/约三16 归约翰福音', r.includes('约二11') && r.includes('约三16'), JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('约二11，约三16'));
  check('7e. 约二11/约三16 解析为 约2:11、约3:16',
    JSON.stringify(keys) === JSON.stringify(['约2:11', '约3:16']), JSON.stringify(keys));

  // 7f. 章…节至…节 范围（反馈 #7）：「彼后二章六至九节」
  r = await refsOf('我们若读彼后二章六至九节');
  check('7f. 二章六至九节 识别为引用', r.length === 1 && r[0] === '彼后二章六至九节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('彼后二章六至九节'));
  check('7g. 展开为 彼后2:6～2:9',
    JSON.stringify(keys) === JSON.stringify(['彼后2:6', '彼后2:7', '彼后2:8', '彼后2:9']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('创一章一节至二节'));
  // 创1:2 数据本身分上下半节，范围展开走 pushKey 兜底 → 创1:2上
  check('7h. 「一节至二节」写法', JSON.stringify(keys) === JSON.stringify(['创1:1', '创1:2上']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('创一章一节'));
  check('7i. 单节不受影响', JSON.stringify(keys) === JSON.stringify(['创1:1']), JSON.stringify(keys));

  // 7j. 全称简体引用（反馈 #8）：正文「路加十七章二十七节」→ 路加别名缺失时会把「加」
  //     当加拉太书识别成加17:27（越界死链），需整词命中 路17:27
  r = await refsOf('在路加十七章二十七节，当主说到挪亚的日子');
  check('7j. 路加十七章二十七节 识别为引用', r.length === 1 && r[0] === '路加十七章二十七节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('路加十七章二十七节'));
  check('7k. 解析为 路17:27', JSON.stringify(keys) === JSON.stringify(['路17:27']), JSON.stringify(keys));
  r = await refsOf('马可十六章九节');
  check('7l. 马可十六章九节 识别为引用', r.length === 1 && r[0] === '马可十六章九节', JSON.stringify(r));

  // 7m. 章数越界守卫：别名虽匹配但章号超出书卷章数（如伪造的加拉太17章）→ 不包裹成死链
  r = await refsOf('有人引用加拉太十七章二十七节');
  check('7m. 越界全量引用不包裹', r.length === 0, JSON.stringify(r));

  // 7n. 半节后缀回退（反馈 #12）：听抄正文「太十一29上，十七5下，彼前二21」——
  //     太11:29/太17:5 在数据里是整节（未拆分上下半），带 上/下 后缀引用须回退整节，
  //     否则弹窗「未收录」；相对引用「十七5下」也要带半节解析
  keys = await page.evaluate(() => resolveRefString('太十一29上，十七5下，彼前二21'));
  check('7n. 半节引用回退整节（太11:29/太17:5/彼前2:21）',
    JSON.stringify(keys) === JSON.stringify(['太11:29', '太17:5', '彼前2:21']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('太11:29上，太17:5下'));
  check('7o. 规范 key 带半节同样回退', JSON.stringify(keys) === JSON.stringify(['太11:29', '太17:5']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('民十一29上'));
  check('7p. 民11:29 半节引用回退', JSON.stringify(keys) === JSON.stringify(['民11:29']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('创一2下'));
  check('7q. 真实半节数据不受影响（创1:2下）', JSON.stringify(keys) === JSON.stringify(['创1:2下']), JSON.stringify(keys));

  // 7y. 上下半节范围（反馈 #22）：听抄「（启一4下～5上）」——此前裸节形式只允许一个上下后缀，
  //     「～5上」落在匹配外；范围须整体命中并按整节展开（弹窗 启1:4~5）
  r = await refsOf('（启一4下～5上）');
  check('7y. 半节范围整体命中（启一4下～5上）', r.length === 1 && r[0] === '启一4下～5上', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('启一4下～5上'));
  check('7z. 半节范围展开 启1:4/启1:5', JSON.stringify(keys) === JSON.stringify(['启1:4', '启1:5']), JSON.stringify(keys));
  r = await refsOf('一4下～5上', '启');
  check('7z-2. 相对半节范围 → 启1:4～5', r.length === 1 && r[0] === '启1:4～5', JSON.stringify(r));
  {
    const carryKeys = await page.evaluate(() => {
      const carry = { acronym: '启', chapter: 1 };
      const refs = detectRefs('4下～5上', null, carry);
      return refs.map(x => x.refText);
    });
    check('7z-3. carry 跨行半节范围 → 启1:4～5', JSON.stringify(carryKeys) === JSON.stringify(['启1:4～5']), JSON.stringify(carryKeys));
  }

  // 7r-7w. 列举式（反馈 #15）：章后多节用 、和与 连接（三章一、二节 / 七章三十七和三十八节），
  //       此前只认范围连接符 至/到/～，列举式仅第一处命中
  r = await refsOf('主耶稣在约翰七章三十七和三十八节也说到喝');
  check('7r. 七章三十七和三十八节 整段识别', r.length === 1 && r[0] === '约翰七章三十七和三十八节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('约翰七章三十七和三十八节'));
  check('7s. 和 列举展开 约7:37/约7:38',
    JSON.stringify(keys) === JSON.stringify(['约7:37', '约7:38']), JSON.stringify(keys));
  r = await refsOf('在撒迦利亚三章一、二节，我们看见');
  check('7t. 顿号列举整段识别（简称补漏后整词命中）', r.length === 1 && r[0] === '撒迦利亚三章一、二节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('亚三章一、二节'));
  check('7u. 顿号列举展开 亚3:1/亚3:2',
    JSON.stringify(keys) === JSON.stringify(['亚3:1', '亚3:2']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('创三章一、二、三节'));
  check('7v. 节只在末尾（一、二、三节）展开 创3:1～3:3',
    JSON.stringify(keys) === JSON.stringify(['创3:1', '创3:2', '创3:3']), JSON.stringify(keys));
  keys = await page.evaluate(() => resolveRefString('创三章一至三节、五至七节'));
  check('7w. 范围+列举混用展开 创3:1～3:3、3:5～3:7',
    JSON.stringify(keys) === JSON.stringify(['创3:1', '创3:2', '创3:3', '创3:5', '创3:6', '创3:7']), JSON.stringify(keys));
  // 7x. 列举延续项不吃进下一个「X章」引用（、十一章 不得当作 九章的第11节），
  //     后段由相对章节式独立成链接（上下文书卷=但）
  r = await refsOf('但以理九章九节、十一章七至十三节');
  check('7x. 列举不跨章吞并且各自成链接',
    JSON.stringify(r) === JSON.stringify(['但以理九章九节', '但十一章七至十三节']), JSON.stringify(r));

  // 8. 纯数字误判防护：25章 / 25:11 / 1920年 不识别
  r = await refsOf('（创二四62，25章）');
  check('8a. 25章 不识别', r.length === 1 && r[0] === '创二四62', JSON.stringify(r));
  r = await refsOf('（创二四62，25:11）');
  check('8b. 25:11 不拆出 11', r.length === 1 && r[0] === '创二四62', JSON.stringify(r));
  r = await refsOf('（创二四62，1920年）');
  check('8c. 1920年 不识别', r.length === 1 && r[0] === '创二四62', JSON.stringify(r));

  // 9. 无上下文时相对引用不识别
  r = await refsOf('二五11');
  check('9. 无上下文不识别', r.length === 0, JSON.stringify(r));

  // 10. DOM 级：生命读经 创 篇63 正文渲染出 二五11 ref-link（data-refs=创25:11）
  await page.evaluate(() => enterModule('lifereading'));
  await page.waitForSelector('#lrMain .lr-content', { timeout: 15000 });
  await page.evaluate(() => openLrArticle(1, state.lrVolumes[1].articles[63]));
  await new Promise((r) => setTimeout(r, 1200));
  const dom = await page.evaluate(() => {
    const span = [...document.querySelectorAll('#lrMain span.ref-link')]
      .find(s => s.textContent === '二五11');
    return span ? { refs: span.dataset.refs, text: span.textContent } : null;
  });
  check('10. 篇63 DOM 渲染：二五11 ref-link → 创25:11',
    !!dom && dom.refs === '创25:11' && dom.text === '二五11', JSON.stringify(dom));

  // 11. renderLrArticle 默认书卷接线：bookIndex=1（创）时裸相对引用落到 创
  r = await page.evaluate(() => {
    const div = document.createElement('div');
    div.appendChild(renderLrArticle({ id: 9999, title: '测试', verses: [], content: '（二五11。）' }, 1));
    const span = div.querySelector('span.ref-link');
    return span ? span.dataset.refs : null;
  });
  check('11. renderLrArticle 默认书卷接线（bookIndex=1 → 创25:11）', r === '创25:11', JSON.stringify(r));

  // 12. 串珠「节范围：引用」格式（全角冒号是分隔符，前半的 2～5 不是引用）
  keys = await page.evaluate(() => resolveRefString('2～5：代上一5～7'));
  check('12. 「2～5：代上一5～7」→ 代上1:5～7',
    keys.length === 3 && keys[0] === '代上1:5' && keys[2] === '代上1:7', JSON.stringify(keys));

  // 13. 引导词前缀（串珠常见「参创三五23～26」）
  keys = await page.evaluate(() => resolveRefString('参创三五23～26'));
  check('13a. 参 前缀解析', keys.length === 4 && keys[0] === '创35:23' && keys[3] === '创35:26', JSON.stringify(keys));
  r = await refsOf('（参申三三6～25）');
  check('13b. 正文「参申三三6～25」成链接', r.length === 1 && r[0] === '参申三三6～25', JSON.stringify(r));

  // 13c. 双字引导词（参看）：正文按捕获组取别名与章節尾，不能用 startsWith 反查
  r = await refsOf('（参看申三三6～25）');
  check('13c. 正文「参看申三三6～25」成链接', r.length === 1 && r[0] === '参看申三三6～25', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('参看申三三6～25'));
  check('13d. 参看 前缀解析为 申33:6～25',
    keys.length === 20 && keys[0] === '申33:6' && keys[19] === '申33:25', JSON.stringify(keys));

  // 14. 单章书卷的裸节号（犹16 = 犹1:16）
  keys = await page.evaluate(() => resolveRefString('犹16'));
  check('14. 犹16 → 犹1:16', JSON.stringify(keys) === JSON.stringify(['犹1:16']), JSON.stringify(keys));

  // 15. 相对章节式（无书卷前缀，靠 defaultAcronym / 前文上下文）：正文常写「在四十九章五、六节」
  r = await refsOf('在四十九章五、六节雅各说', '创');
  check('15a. 相对章节式列举 四十九章五、六节', r.length === 1 && r[0] === '创四十九章五、六节', JSON.stringify(r));
  r = await refsOf('雅各在二十八章二十、二十一节许愿说', '创');
  check('15b. 相对章节式列举 二十八章二十、二十一节', r.length === 1 && r[0] === '创二十八章二十、二十一节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('创四十九章五、六节'));
  check('15c. 解析为 创49:5/创49:6', JSON.stringify(keys) === JSON.stringify(['创49:5', '创49:6']), JSON.stringify(keys));

  // 15d. 跨章范围：首章起节→章末 + 中间整章 + 末章 1→止节（书10:28～12:24 = 16+23+24 = 63 节）
  r = await refsOf('约书亚十章二十八节至十二章二十四节记载', '书');
  check('15d. 跨章范围整段识别', r.length === 1 && r[0] === '约书亚十章二十八节至十二章二十四节', JSON.stringify(r));
  keys = await page.evaluate(() => resolveRefString('书十章二十八节至十二章二十四节'));
  check('15e. 跨章范围展开 63 节（书10:28…书12:24）',
    keys.length === 63 && keys[0] === '书10:28' && keys[62] === '书12:24' && keys[15] === '书10:43' && keys[16] === '书11:1',
    JSON.stringify(keys.slice(0, 3).concat(['…', keys.length])));

  // 15f. 书卷归属回退：最近上下文是加拉太（加仅 6 章），二十一章…越界 → 回退 defaultAcronym（创）
  r = await refsOf('保罗在加拉太四章二十二至三十一节讲得透彻，他也说到二十一章十三至三十四节', '创');
  check('15f. 上下文卷越界回退 defaultAcronym',
    r.length === 2 && r[0] === '加拉太四章二十二至三十一节' && r[1] === '创二十一章十三至三十四节', JSON.stringify(r));

  // 15g. 被否别名（「但」=but）只跳过别名，尾部按相对章节式归属上下文卷
  r = await refsOf('但二十三章十二和十三节论到守安息日', '出');
  check('15g. 越界别名回退（但=but → 出23:12/13）', r.length === 1 && r[0] === '出二十三章十二和十三节', JSON.stringify(r));

  // 15h. 书卷简称补漏：全名去「书」写法（哈巴谷/何西阿/希伯来/约书亚）整词命中
  r = await refsOf('哈巴谷二章四节说', '哈');
  check('15h. 哈巴谷二章四节 整词命中', r.length === 1 && r[0] === '哈巴谷二章四节', JSON.stringify(r));
  r = await refsOf('何西阿十一章一节说', '何');
  check('15i. 何西阿十一章一节 整词命中', r.length === 1 && r[0] === '何西阿十一章一节', JSON.stringify(r));
  r = await refsOf('希伯来一章五至十三节', '来');
  check('15j. 希伯来一章五至十三节 整词命中', r.length === 1 && r[0] === '希伯来一章五至十三节', JSON.stringify(r));

  // 15k. 阿拉伯数字混用（五章16）+ 顿号续节（25）
  keys = await page.evaluate(() => resolveRefString('加五章16，25'));
  check('15k. 加五章16，25 → 加5:16/加5:25', JSON.stringify(keys) === JSON.stringify(['加5:16', '加5:25']), JSON.stringify(keys));

  // 15l. 守卫：相对章节式以「节/上下」或标点收尾才认（防「第三章第二段」的「二」当节号）
  r = await refsOf('第三章第二段的内容', '创');
  check('15l. 第三章第二段 不识别', r.length === 0, JSON.stringify(r));
  r = await refsOf('第二十二章的记载', '创');
  check('15m. 第二十二章（无节号）不识别', r.length === 0, JSON.stringify(r));

  // 16. 听抄篇首经文串（反馈 #18）：多书卷串珠链，串首全书式引用自建上下文，
  // 后续相对续节（、16）/相对章节式（二一15～17）/半角 ~（林后六14~16）逐一归属
  r = await refsOf('约十11、16，二一15～17，彼前二25，五4，来十三20，启一13，二1、7');
  check('16a. 听抄经文串：约/彼前/来/启 链',
    JSON.stringify(r) === JSON.stringify(['约十11', '约10:16', '约21:15～17', '彼前二25', '彼前5:4', '来十三20', '启一13', '启2:1', '启2:7']), JSON.stringify(r));
  r = await refsOf('哈三2，徒二六19、22，太十四19、22～23，腓一19～22、25，约二一15～17');
  check('16b. 听抄经文串：哈/徒/太/腓/约 链',
    JSON.stringify(r) === JSON.stringify(['哈三2', '徒二六19', '徒26:22', '太十四19', '太14:22～23', '腓一19～22', '腓1:25', '约二一15～17']), JSON.stringify(r));
  r = await refsOf('约四24，彼后一1、4~11，约壹一5，四8、16，路十八1~18');
  check('16c. 听抄经文串：约壹消歧 + 半角~范围',
    JSON.stringify(r) === JSON.stringify(['约四24', '彼后一1', '彼后1:4～11', '约壹一5', '约壹4:8', '约壹4:16', '路十八1~18']), JSON.stringify(r));
  r = await refsOf('太五1，二八19，林后六14~16，林前一2，彼前四16');
  check('16d. 听抄经文串：相对续章（二八19/六14~16/一2/四16）',
    JSON.stringify(r) === JSON.stringify(['太五1', '太28:19', '林后六14~16', '林前一2', '彼前四16']), JSON.stringify(r));

  // 16e/16f. 反馈 #20：听抄正文逐行渲染，引用常在段首省略书卷——carry 参数携带跨行书卷上下文
  let cr = await page.evaluate(() => {
    const ctx = { acronym: '约', chapter: 12 };
    const refs = detectRefs('（四24，约壹一5，四8、16）', null, ctx).map(x => x.refText);
    return { refs, ctx };
  });
  check('16e. carry 上下文：段首四24 → 约4:24（并沿用 约壹 解 四8、16）',
    JSON.stringify(cr.refs) === JSON.stringify(['约4:24', '约壹一5', '约壹4:8', '约壹4:16']), JSON.stringify(cr.refs));
  check('16f. carry 写回最新上下文（约壹 第4章）', cr.ctx.acronym === '约壹' && cr.ctx.chapter === 4, JSON.stringify(cr.ctx));

  // 17. 反馈 #20 端到端：听抄 2026-04 第 2 篇正文段首「（四24，…）」渲成 ref-link 约4:24
  //     （上一段的「约一12」提供书卷上下文，逐行渲染须跨行继承）
  await page.evaluate(() => openMorningArticle('2026-04', 2));
  await page.waitForFunction(() => {
    const el = document.querySelector('#morningMain .morning-content');
    return el && el.querySelector('.ref-link');
  }, { timeout: 20000 });
  const bodyRefs = await page.evaluate(() =>
    [...document.querySelectorAll('#morningMain .morning-content .ref-link')].map(s => s.dataset.refs));
  check('17. 听抄正文跨行上下文：四24 → 约4:24', bodyRefs.includes('约4:24'), JSON.stringify(bodyRefs.slice(0, 12)));
  check('17b. 同段四8、16 → 约壹4:8/约壹4:16',
    bodyRefs.includes('约壹4:8') && bodyRefs.includes('约壹4:16'), JSON.stringify(bodyRefs));

  // 18. 反馈 #27/#28：正文裸书名/裸「书卷+章」提及作本行弱上下文（不带节号不成引用，
  //     但为其后相对引用提供书卷/章号归属）。约束：不跨句、被全书引用覆盖、
  //     只收全名形态书名（先知/使徒简称同为人名不收）、章号以最新带章号引用为准
  // 18a. #28 听抄 2026-04 篇3：「罗马八章所说的万有（28）」——「罗马八章」无节号，
  //      全书引用正则故意不认（防 雅各一/创世记十一 误判），此前（28）继承 carry 的
  //      陈旧上下文错链 耶4:28
  r = await page.evaluate(() => {
    const carry = { acronym: '耶', chapter: 4 };
    return detectRefs('我们所忍受一切的环境和境遇，就是罗马八章所说的万有（28）。', null, carry).map(x => x.refText);
  });
  check('18a. 裸章提及：罗马八章…（28）→ 罗8:28', JSON.stringify(r) === JSON.stringify(['罗8:28']), JSON.stringify(r));
  // 18b. #27 同篇：「尤其是哥林多后书，多处提到耶稣的治死（四10～13）」——裸书名不建
  //      上下文时按最近全书引用（耶四八11）归属，错链 耶4:10-13
  r = await page.evaluate(() => {
    const carry = { acronym: '耶', chapter: 4 };
    return detectRefs('在保罗的著作中，尤其是哥林多后书，多处提到耶稣的治死（四10～13）。', null, carry).map(x => x.refText);
  });
  check('18b. 裸书名提及：哥林多后书…（四10～13）→ 林后4:10～13',
    JSON.stringify(r) === JSON.stringify(['林后4:10～13']), JSON.stringify(r));
  // 18c. 弱上下文不跨句：提及在上一句、引用落在下一句，属行文旁及，仍归主题书卷
  //      （生命读经 出29：「彼前三章二十节追溯创世记中洪水…（十三3，14）」应归 出）
  r = await refsOf('彼前三章二十节追溯创世记中洪水所预表的浸水。我们已指出，挪亚一家和以色列人都是藉水得救的。（十三3，14。）', '出');
  check('18c. 弱上下文不跨句（创世记旁及 → 出13:3/13:14）',
    JSON.stringify(r) === JSON.stringify(['彼前三章二十节', '出13:3', '出13:14']), JSON.stringify(r));
  // 18d. 句末+括注式引用不判跨句（「…蒙拣选。（弗一4，）」「（10，）…；（14；）」），
  //      引用仍属该句——加太篇「在加拉太书…福。（三14。）」应归 加
  r = await refsOf('在加拉太书，这灵乃是福分的灵，就是福音那包括一切并包罗万有的福。（三14。）', '伯');
  check('18d. 句末+括注不判跨句（加拉太书…（三14）→ 加3:14）',
    JSON.stringify(r) === JSON.stringify(['加3:14']), JSON.stringify(r));
  r = await refsOf('在约翰四章，主耶稣说到活水，（10，）以及涌入永远生命的泉源；（14；）', '诗');
  check('18d-2. 分号后括注不判跨句（（14；）→ 约4:14）',
    JSON.stringify(r) === JSON.stringify(['约4:10', '约4:14']), JSON.stringify(r));
  // 18e. 章号新鲜度：本行先出现带章号的相对引用后，纯阿拉伯节号沿用它的章，
  //      不被后面的裸章提及抢走（但以理七章…（二32，39上）的 39上 = 但2:39）
  r = await refsOf('但以理二章的金头，（二37～38，）与但以理七章的四个兽相符。（二32，39上，）', '但');
  check('18e. 章号新鲜度（39上 → 但2:39上，不跟 七章）',
    JSON.stringify(r) === JSON.stringify(['但2:37～38', '但2:32', '但2:39上']), JSON.stringify(r));
  // 18f. 先知/使徒简称同时是人名，不作弱上下文（撒迦利亚书三章满篇「约书亚」，
  //      不能把后面引用劫到约书亚记）；全名形态（以 书/记/篇/音/传/录 收尾）才收
  r = await refsOf('撒迦利亚五章也说到那些指耶和华的名起假誓的人。（3下，4下。）', '亚');
  check('18f. 简称人名不建上下文（约书亚在场 → 亚5:3下/5:4下）',
    JSON.stringify(r) === JSON.stringify(['亚5:3下', '亚5:4下']), JSON.stringify(r));
  r = await refsOf('照着希伯来书，我们不但是有分于基督的人，也是祂的同伙。（三15。）', '彼前');
  check('18f-2. 全名裸书名建上下文（希伯来书…（三15）→ 来3:15）',
    JSON.stringify(r) === JSON.stringify(['来3:15']), JSON.stringify(r));
  // 18g. 全书引用覆盖弱上下文（同句内先提创世记三章、后引罗马八章二十八节）
  r = await refsOf('就如创世记三章所论，罗马八章二十八节也应许万有互相効力。（28）', null);
  check('18g. 全书引用覆盖裸章弱上下文 → 罗8:28',
    JSON.stringify(r) === JSON.stringify(['罗马八章二十八节', '罗8:28']), JSON.stringify(r));
  // 18h. 端到端：听抄 2026-04 篇3（反馈 #27/#28 同段）渲染出 林后4:10～13 与 罗8:28
  await page.evaluate(() => openMorningArticle('2026-04', 3));
  await page.waitForFunction(() => {
    const el = document.querySelector('#morningMain .morning-content');
    return el && el.querySelector('.ref-link');
  }, { timeout: 20000 });
  const fbRefs = await page.evaluate(() =>
    [...document.querySelectorAll('#morningMain .morning-content .ref-link')].map(s => s.dataset.refs));
  check('18h. 听抄 2026-04 篇3：四10～13 → 林后4:10～13', fbRefs.includes('林后4:10～13'), JSON.stringify(fbRefs.slice(0, 20)));
  check('18i. 听抄 2026-04 篇3：罗马八章（28）→ 罗8:28', fbRefs.includes('罗8:28'), JSON.stringify(fbRefs.slice(0, 20)));

  // 19. 反馈 #29/#30/#31（2026-10-22）
  // 19a. #29 腓立比书生命读经篇3：「腓立比书一章七至八节，十二至十四节，十六至十七节，
  //      二十八至三十节」——「，」分隔的裸节范围列举此前只命中第一项
  r = await refsOf('腓立比书一章七至八节，十二至十四节，十六至十七节，二十八至三十节。', '腓');
  check('19a. 节范围列举（一章七至八节，十二至十四节…）全部命中',
    JSON.stringify(r) === JSON.stringify(['腓立比书一章七至八节', '腓1:12～14', '腓1:16～17', '腓1:28～30']), JSON.stringify(r));
  // 19b. #30 同篇：「…赞同主耶稣在启示录里所用的辞；乃是祂用了『撒但会堂』这个辞。（二9。）」
  //      分号不判跨句 + 正文引号（“”/‘’）剥除 → 二9/24/三20 归启示录（原被归腓立比书）
  r = await refsOf('不过就是赞同主耶稣在启示录里所用的辞；乃是祂用了『撒但会堂』这个辞。（二9。）', '腓');
  check('19b. 分号不断弱上下文（二9 → 启2:9）', JSON.stringify(r) === JSON.stringify(['启2:9']), JSON.stringify(r));
  r = await refsOf('不过就是赞同主耶稣在启示录里所用的辞；乃是祂用了『撒但会堂』这个辞。（二9。）这个说法岂不指明…？再看推雅推喇，主说到『撒但深奥之事』。（24。）论到老底嘉，基督正站在召会的门外。（三20。）', '腓');
  check('19b-2. 后续裸节号沿用（（二9）→启2:9，24 → 启2:24，三20 → 启3:20）',
    JSON.stringify(r) === JSON.stringify(['启2:9', '启2:24', '启3:20']), JSON.stringify(r));
  // 19c. #31 听抄「马太十三章撒种的比喻里，五至六节说，“…”日头…（21）」
  //      裸节序列建上下文 + 引文里的句号不判跨句 → 太13:5～6、太13:21（原错链 创8:21）
  r = await page.evaluate(() => {
    const carry = { acronym: '创', chapter: 8 };
    return detectRefs('在马太十三章撒种的比喻里，五至六节说，“有的落在土浅石头地上…就枯干了。”日头及其炙热象征患难或逼迫（21）。', null, carry)
      .map(x => x.refText);
  });
  check('19c. 裸节序列 + 引文句号（五至六节 → 太13:5～6，（21）→ 太13:21）',
    JSON.stringify(r) === JSON.stringify(['太13:5～6', '太13:21']), JSON.stringify(r));
  // 19d. 守卫：节序列不跨句、不跨行继承章号（「…加拉太四章十九节。…在十三至二十七节」
  //      的十三至二十七节仍属约壹，无本行同句章上下文时不链，避免给出 加4 错链）
  r = await page.evaluate(() => {
    const carry = { acronym: '加', chapter: 4 };
    return detectRefs('这称呼用在约壹二章十二节。年老的使徒把受信者看作孩子。因此，一至十二节是写给一般的受信者。', null, carry)
      .map(x => x.refText);
  });
  check('19d. 节序列不跨行继承章号（无同句上下文 → 不链）',
    JSON.stringify(r) === JSON.stringify(['约壹二章十二节']), JSON.stringify(r));
  // 19e. 诗篇的章称「篇」（「诗篇一百零七篇二至六节」）→ 诗107:2～6，后续裸节号沿用该章
  r = await page.evaluate(() => {
    const carry = { acronym: '罗', chapter: 5 };
    return detectRefs('诗篇一百零七篇二至六节说，“愿耶和华的赎民说这话…”（13、19、28）。', null, carry).map(x => x.refText);
  });
  check('19e. 诗篇「N篇」作章提及（二至六节 → 诗107:2～6，（13）→ 诗107:13）',
    JSON.stringify(r) === JSON.stringify(['诗107:2～6', '诗107:13', '诗107:19', '诗107:28']), JSON.stringify(r));
  // 19f. 诗篇目录式列举省略「诗篇」前缀：后续裸「N篇」按诗篇语境作章提及
  //      （「诗篇七十三篇…，七十四篇二至三节」——不能沿用 73 章）
  r = await refsOf('诗篇七十三篇一至三节，十二至十七节，七十四篇二至三节，七至八节，七十五篇二节，四至七节。', '诗');
  check('19f. 诗篇目录式列举（七十四篇二至三节 → 诗74:2～3）',
    JSON.stringify(r) === JSON.stringify(['诗73:1～3', '诗73:12～17', '诗74:2～3', '诗74:7～8', '诗75:4～7']), JSON.stringify(r));
  // 19g. 跨章范围之后的续节按末章（「撒上一章一节至二章十一节，十八至二十一节」= 撒上2）
  r = await refsOf('撒母耳记上一章一节至二章十一节，十八至二十一节，二十六节。', '撒上');
  check('19g. 跨章范围续节按末章（十八至二十一节 → 撒上2:18～21）',
    JSON.stringify(r) === JSON.stringify(['撒母耳记上一章一节至二章十一节', '撒上2:18～21']), JSON.stringify(r));
  // 19h. 中文数字「零」（诗一百零二16）：检测与解析都必须成立，否则是「未收录」死链
  r = await refsOf('锡安是耶路撒冷城的中心，（诗一百零二16，21，）预表召会。（太十六18～19。）', '诗');
  check('19h. 零含引用可包裹（诗一百零二16）',
    JSON.stringify(r) === JSON.stringify(['诗一百零二16', '诗102:21', '太十六18～19']), JSON.stringify(r));
  const zeroKeys = await page.evaluate(() => [resolveRefString('诗一百零二24～27'), resolveRefString('诗一零三5'), resolveRefString('诗一一零1')]);
  check('19h-2. 零含引用可解析（诗102:24～27 / 诗103:5 / 诗110:1）',
    JSON.stringify(zeroKeys) === JSON.stringify([['诗102:24', '诗102:25', '诗102:26', '诗102:27'], ['诗103:5'], ['诗110:1']]),
    JSON.stringify(zeroKeys));
  // 19i. 跨章范围后的续节「就近边界」：可8:27～9:1 后的（27）（28）（29）仍属第 8 章
  //      （一律取末章会把它们错链成 可9:27～29，基线原本正确）
  r = await refsOf('八章二十七节至九章一节所揭示的，就是承认耶稣是基督。（27。）祂说（28。）又说（29。）', '可');
  check('19i. 跨章范围续节就近取章（可8:27～9:1 后 → 可8:27/8:28/8:29）',
    JSON.stringify(r) === JSON.stringify(['可八章二十七节至九章一节', '可8:27', '可8:28', '可8:29']), JSON.stringify(r));
  // 19j. 引文内的句末句号在「引文后另起论述」时仍终止弱上下文（只对“…”紧贴引用才忽略）：
  //      「马太十章…乃是爱情；这里十六章…人的“私我。”我们若读…（22，旧译本）」应归 太十六
  r = await page.evaluate(() => {
    const t = '主耶稣在马太十六章二十四到二十六节说到魂的生命。但是马太十章所注重魂生命的部分，乃是爱情；这里十六章所注重魂生命的部分，乃是人的“私我。”我们若读上文，就知道主耶稣告诉门徒以祂将来在十字架上所要受的苦；彼得因为爱主心切的缘故，就对主说，“主阿，可怜你的自己！”（22，旧译本）';
    return detectRefs(t, null).map(x => x.refText);
  });
  check('19j. 引文后另起论述仍判跨句（马太十章旁及 → 归太十六，不沿用十章）',
    JSON.stringify(r) === JSON.stringify(['马太十六章二十四到二十六节', '太16:22']), JSON.stringify(r));
  // 20. 书报注脚出处写法（2026-11-11 天路历程接入）：书名号包裹 + 第N章第M节 / 第N篇第M节
  //     注文里 97% 是「《旧约全书·以赛亚书》第64章第6节：经文原文」，此前一条都认不出
  r = await refsOfBook([
    '1.《旧约全书·以赛亚书》第64章第6节：我们都像不洁净的人。',
    '2.《新约全书·诗篇》第38篇第4节：我的罪孽高过我的头。',
    '3.《新约全书·使徒行传》第16章第29、30节：禁卒叫人拿灯来。',
    '4.《新约全书·希伯来书》第9章第17至21节：因为人死了。'
  ]);
  check('20a. 书名号+第N章第M节 出处可识别（含列举与范围）',
    JSON.stringify(r) === JSON.stringify([
      ['以赛亚书第64章第6节'], ['诗篇第38篇第4节'],
      ['使徒行传第16章第29、30节'], ['希伯来书第9章第17至21节']
    ]), JSON.stringify(r));
  // refText 去掉书名号「》」（弹窗标题不出现「以赛亚书》第64章第6节」）
  r = await page.evaluate(() => {
    const t = '《旧约全书·以赛亚书》第64章第6节';
    const x = detectRefs(t, null)[0];
    return [x.refText, t.slice(x.start, x.end)];
  });
  check('20b. refText 剥离书名号，包裹文本保持原样',
    r[0] === '以赛亚书第64章第6节' && r[1] === '以赛亚书》第64章第6节', JSON.stringify(r));
  // 第N章第M节只在「第M节」带节时成立：「第三章第二段」的「第二」不能被当节号
  r = await page.evaluate(() => [
    detectRefs('创世记第三章第二段', null).length,
    detectRefs('创世记第3章第2节', null).map(x => x.refText)
  ]);
  check('20c. 第N章第M节 不放宽到无节号的「第二段」',
    r[0] === 0 && JSON.stringify(r[1]) === JSON.stringify(['创世记第3章第2节']), JSON.stringify(r));
  // 「篇」只在「第N篇第M节」严格形态认（poem/目录式「一百零七篇二至六节」仍走裸章提及链路，见 19e）
  r = await page.evaluate(() => [
    detectRefs('诗篇第38篇第4节', null).map(x => x.refText),
    detectRefs('创世记第3篇第2节', null).length
  ]);
  check('20d. 篇→章 仅诗篇成立（其他书卷第N篇第M节 不包裹）',
    JSON.stringify(r[0]) === JSON.stringify(['诗篇第38篇第4节']) && r[1] === 0, JSON.stringify(r));

  // 21. 书报正文全角括号内的经文引用（2027-01-01 kdyf 整理：半角括号→全角后，
  //     如「显明在人里面；因为神已经给他们显明了。」（罗一19）此等天然的知识」）
  //     全角（…） 不应影响 detectRefs 识别其中的经文引用（回归防半角→全角转换破坏可点）
  r = await refsOf('因为神已经给他们显明了。”（罗一19）此等天然的知识');
  check('21. 书报全角括号内引用仍可识别（罗一19）', r.includes('罗一19'), JSON.stringify(r));
  // 且能解析到经节 key（弹窗可点）
  const key21 = await page.evaluate((t) => {
    const ref = detectRefs(t, null)[0];
    return ref ? resolveRefString(ref.refText) : [];
  }, '因为神已经给他们显明了。”（罗一19）此等天然的知识');
  check('21b. 全角括号内引用可解析为罗1:19 的经节 key', key21.includes('罗1:19'), JSON.stringify(key21));

  console.log(`\n${pass} passed, ${fail} failed`);
  console.log('JS 错误:', errors.length ? errors : '无');
  await browser.close();
  server.kill();
  process.exit(fail || errors.length ? 1 : 0);
}

main().catch((e) => { console.error('测试失败:', e.message); process.exit(1); });
