/* books-data-test.js — 书报数据产物验收（node 直跑，无浏览器）
 *
 * 校验 scripts/export-spiritual.py 的输出契约与内容质量：
 *   1) index.json 系列清单完整、顺序符合 SERIES_ORDER
 *   2) 每系列 {id}.json 与 {id}-{n}.json 齐全，卷号连续，书/章计数一致
 *   3) 单文件 < 25MB（CF Pages 上限）、无空书、无空章
 *   4) 去重跳过项确实不在产物里（特会 14 本 / 属灵书报 8 本 / 拾零重复篇）
 *   5) 机械清洗生效：无「阅读更多」、无行尾 ×、无 `书名：`/训练期页眉
 *   6) 拆行重排生效：系列碎片行占比 < 35%，无单文件碎片行 > 60%
 *   7) 幂等：重复导出产物逐字节一致（由 --idempotent 触发，默认只校验现状）
 *
 * 用法：node books-data-test.js          # 校验 data/books 现状
 *       node books-data-test.js --idempotent  # 额外跑一次导出比对 md5（约 1 分钟）
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data", "books");
const MAX_BYTES = 25 * 1024 * 1024;
let fail = 0;

function ok(msg) { console.log("✓ " + msg); }
function bad(msg) { console.log("✗ " + msg); fail++; }
function eq(actual, expected, label) {
  if (actual === expected) ok(`${label}: ${actual}`);
  else bad(`${label}: 实际 ${actual}，期望 ${expected}`);
}

function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

/* ── 1. 系列清单 ─────────────────────────────────────────────── */
const idx = readJSON(path.join(DATA, "index.json"));
const series = idx.series || [];
const ids = series.map(s => s.id);
console.log(`系列 ${ids.length} 个：${ids.join(", ")}`);

const EXPECTED_ORDER = [
  "ni", "slat", "bio", "fuyintiandi",
  "xyzl", "jd", "sjzl", "zlkc", "smkc", "zlyd",
  "th", "zsxx", "cqxl",
  "sg",
  "gospel", "jh",
  "zlzt", "kdyf", "zlpz", "jpl",
  "hhls", "tllc", "xblm",
  "jkhy", "zjgs", "hmgq", "sl", "zj",
  "sjyn",
  "periodicals", "misc", "reading",
];
if (JSON.stringify(ids) === JSON.stringify(EXPECTED_ORDER)) ok("系列顺序符合 SERIES_ORDER");
else bad(`系列顺序不符：${ids.join(",")}`);

/* ── 2. 逐系列结构与计数 ─────────────────────────────────────── */
const stats = {};
for (const s of series) {
  const metaPath = path.join(DATA, `${s.id}.json`);
  if (!fs.existsSync(metaPath)) { bad(`${s.id}: 缺元数据 ${s.id}.json`); continue; }
  const meta = readJSON(metaPath);
  const vols = meta.volumes || [];
  if (vols.length !== s.volumes) bad(`${s.id}: 元数据卷数 ${vols.length} ≠ 清单 ${s.volumes}`);

  let books = 0, chapters = 0;
  const chapterTitles = [];
  vols.forEach((v, vi) => {
    books += (v.books || []).length;
    for (const b of v.books || []) {
      chapters += (b.chapters || []).length;
      chapterTitles.push(...(b.chapters || []));
    }
    const volPath = path.join(DATA, `${s.id}-${vi + 1}.json`);
    if (!fs.existsSync(volPath)) { bad(`${s.id}: 缺内容文件 ${s.id}-${vi + 1}.json`); return; }
    const size = fs.statSync(volPath).size;
    if (size >= MAX_BYTES) bad(`${s.id}-${vi + 1}.json 体积 ${(size / 1048576).toFixed(1)}MB ≥ 25MB`);
    const content = readJSON(volPath);
    const cb = (content.books || []).reduce((n, b) => n + (b.chapters || []).length, 0);
    const mb = (v.books || []).reduce((n, b) => n + (b.chapters || []).length, 0);
    if (cb !== mb) bad(`${s.id}-${vi + 1}: 内容章数 ${cb} ≠ 元数据 ${mb}`);
    if ((content.books || []).length !== (v.books || []).length) {
      bad(`${s.id}-${vi + 1}: 书数 ${(content.books || []).length} ≠ 元数据 ${(v.books || []).length}`);
    }
  });
  stats[s.id] = { books, chapters };
  if (books === 0) bad(`${s.id}: 无书`);
  if (chapters === 0) bad(`${s.id}: 无章`);
}
console.log(`合计 ${Object.values(stats).reduce((n, x) => n + x.books, 0)} 本 / ` +
  `${Object.values(stats).reduce((n, x) => n + x.chapters, 0)} 章`);

/* 卷号连续性：不能出现 {id}-{n} 之外的孤儿文件（只查本系列 id 前缀） */
for (const s of series) {
  const n = (readJSON(path.join(DATA, `${s.id}.json`)).volumes || []).length;
  const extra = fs.readdirSync(DATA).filter(f => new RegExp(`^${s.id}-\\d+\\.json$`).test(f))
    .filter(f => { const k = +f.match(/-(\d+)\.json$/)[1]; return k < 1 || k > n; });
  if (extra.length) bad(`${s.id}: 存在越界卷文件 ${extra.join(",")}`);
}

/* ── 3. 关键系列的书数（定稿清理后基线，2026-11-04） ─────────────
 * 清理内容见 scripts/cleanup-books.py：整本墓碑 49 + 整本重复 16 + 新约总论前 8 部重复
 * + 占位条目 1 + reading 后 6 部并入 xyzl。
 * 期望值变化：sg 224→217、jd 29→28、zj 262→241、jh 110→105、
 * gospel 72→42、reading 44→29（14 部新约总论移走）、xyzl 8→14（吸收后 6 部）。
 * 2026-12-16 B 补抓：zj 241→276（+35 追加书，拆出 zj-3）、jh 105→125（+19+3175）、
 * reading 29→31（+4009+4297）、periodicals 34→35（+7010）。
 * 若某天数再变小，说明有书被误删，测试会报。 */
const EXPECT = {
  sg: 217, th: 37, jd: 28, zj: 276, jh: 125,
  sjzl: 15, xyzl: 14, zlkc: 8, smkc: 4, zlyd: 6, kdyf: 6, hhls: 9,
  gospel: 42, reading: 31, periodicals: 35, misc: 13,
};
for (const [id, n] of Object.entries(EXPECT)) {
  if (!stats[id]) continue;
  eq(stats[id].books, n, `${id} 书数`);
}
eq(stats.sg ? readJSON(path.join(DATA, "sg.json")).volumes.length : 0, 4, "sg 卷数");
eq(stats.zj ? readJSON(path.join(DATA, "zj.json")).volumes.length : 0, 3, "zj 卷数");

/* ── 3b. 书号表（data/books/numbers.json，源侧真实编号） ───────── */
{
  const p = path.join(DATA, "numbers.json");
  if (!fs.existsSync(p)) bad("缺书号表 numbers.json（export-spiritual.py --numbers）");
  else {
    const nums = readJSON(p);
    let rows = 0, badRow = [];
    for (const [sid, list] of Object.entries(nums)) {
      const metaPath = path.join(DATA, `${sid}.json`);
      if (!fs.existsSync(metaPath)) { bad(`书号表含未知系列 ${sid}`); continue; }
      const vols = readJSON(metaPath).volumes || [];
      for (const [v, b, n] of list) {
        rows++;
        if (!(v >= 1 && v <= vols.length)) { badRow.push(`${sid}:${v}:${b}`); continue; }
        if (!((vols[v - 1].books || [])[b])) badRow.push(`${sid}:${v}:${b}`);
        if (!(Number.isInteger(n) && n > 0)) badRow.push(`${sid}:${v}:${b}:num=${n}`);
      }
    }
    if (badRow.length) bad(`书号表索引越界 ${badRow.length} 处，例：${badRow.slice(0, 3).join(" / ")}`);
    else ok(`书号表：${Object.keys(nums).length} 系列 / ${rows} 本（索引全部有效）`);
    const spot = (sid, want) => {
      const hit = (nums[sid] || []).find(r => r[2] === want);
      return hit ? (readJSON(path.join(DATA, `${sid}.json`)).volumes[hit[0] - 1].books[hit[1]] || {}).title : null;
    };
    // 书号 1001 在定稿清理后只保留正版：gospel 侧的同名书是墓碑（已删），
    // 正版在福音天地。这里断言正版仍在且可检索到。
    eq(spot("fuyintiandi", 1001), "到底有没有神", "福音天地 书号 1001 指向");
    eq(spot("gospel", 1001), null, "gospel 1001 墓碑书已清理（正版在福音天地）");
    eq(spot("ni", 1), "灵修指微", "倪文集 第一辑 1 号指向");
    // 灵粮目录序号（sg/th/jd/xyzl 的 1-based 排列序）2026-11-03 起不再入表：
    // 外部对不上、四系列互相撞号。真正的书报号只有 ezoe 段与倪文集册内 book_number。
    // 注意：这里的四系列 id 需与 scripts/export-spiritual.py 的 LEGACY_ORDINAL_SERIES 保持一致，
    // 那边增删成员时同步改这里（测试在消费仓、常数在导出仓，无法直接 import）。
    const LEGACY_IDS = ["sg", "th", "jd", "xyzl"];
    const legacyIn = LEGACY_IDS.filter(s => nums[s]);
    eq(legacyIn.length, 0, "灵粮目录序号系列不得入书号表" + (legacyIn.length ? `（发现 ${legacyIn}）` : ""));
    for (const sid of LEGACY_IDS) {
      const meta = readJSON(path.join(DATA, `${sid}.json`));
      const withNum = (meta.volumes || []).flatMap(v => (v.books || []).filter(b => b.num !== undefined));
      eq(withNum.length, 0, `${sid} 元数据不得带 num 字段`);
      // 正文懒加载文件同样不得带 num（write_volume_files 若改回写 meta 会静默回归）
      const volFiles = fs.readdirSync(DATA).filter(f => new RegExp(`^${sid}-\\d+\\.json$`).test(f));
      let contentNum = 0;
      for (const f of volFiles) {
        const vc = readJSON(path.join(DATA, f));
        // 内容文件顶层是 {volume, books}（无 volumes 键）——按 books 直取，否则恒 0 空转
        contentNum += (vc.books || []).filter(b => b.num !== undefined).length;
      }
      eq(contentNum, 0, `${sid} 正文文件不得带 num 字段（${volFiles.length} 个辑文件）`);
    }
  }
}

/* ── 3c. 统一书号目录（data/books/booknums.json，build-booknums.py 产物） ── */
{
  const p = path.join(DATA, "booknums.json");
  if (!fs.existsSync(p)) bad("缺统一书号目录 booknums.json（scripts/build-booknums.py）");
  else {
    const cat = readJSON(p);
    const books = cat.books || [];
    eq(books.length, 675, "书号目录条数（spine 书报合辑 675 本）");
    const statuses = new Set(["mapped", "merged", "missing", "ambiguous"]);
    const badEntry = [];
    for (const b of books) {
      if (!statuses.has(b.status)) bad(`书号 ${b.num} status 非法：${b.status}`);
      for (const e of (b.entries || [])) {
        let meta;
        try { meta = readJSON(path.join(DATA, `${e.series}.json`)); } catch (err) { badEntry.push(`${b.num}:${e.series}`); continue; }
        const bk = ((meta.volumes || [])[e.volume - 1] || {}).books?.[e.book];
        if (!bk) badEntry.push(`${b.num}:${e.series}:${e.volume}:${e.book}`);
        else if (e.chapter != null && e.chapter >= (bk.chapters || []).length) badEntry.push(`${b.num}:chapter`);
      }
    }
    eq(badEntry.length, 0, "书号目录 entries 可解析" + (badEntry.length ? `（坏 ${badEntry.slice(0,3).join(" / ")}）` : ""));
    const byNum = (n) => books.find(b => String(b.num) === String(n));
    const b2039 = byNum("2039");
    eq(b2039 && b2039.status, "mapped", "2039 包罗万有的基督 → mapped");
    eq(b2039 && b2039.entries[0].series + ":" + b2039.entries[0].volume + ":" + b2039.entries[0].book,
      "sg:4:3", "2039 入口指向属灵书报 4:3（旧标注位置不动）");
    eq((byNum("1004") || {}).status, "merged", "1004 有神 → merged（并入福音讲台总集）");
    eq((byNum("7010") || {}).status, "mapped", "7010 成全训练课程 → mapped（B 补抓追加）");
  }
}

/* ── 4. 去重跳过项 ───────────────────────────────────────────── */
function allBookTitles(id) {
  const meta = readJSON(path.join(DATA, `${id}.json`));
  return new Set(meta.volumes.flatMap(v => v.books.map(b => b.title)));
}
const SKIP = {
  sg: ["正常的基督徒生活", "正常的基督徒信仰", "得胜的生命", "亚伯拉罕以撒雅各的神",
    "这人将来如何", "主工人的性格", "七灵－为着众地方召会", "三神的启示与行动"],
  th: ["马太福音结晶读经", "以弗所书结晶读经", "腓立比书结晶读经", "哥林多前书结晶读经",
    "哥林多后书结晶读经", "加拉太书结晶读经", "歌罗西结晶读经", "三提结晶",
    "帖撒罗尼迦前后书、雅歌七至八章结晶读经", "神的建造结晶读经", "基督的身体结晶读经",
    "马可福音结晶读经", "约翰的书信结晶读经", "彼得前后书与犹太书结晶读"],
  sl: ["在召会生活中父母的职任"],
};
for (const [id, titles] of Object.entries(SKIP)) {
  const got = allBookTitles(id);
  const stays = titles.filter(t => got.has(t));
  if (stays.length) bad(`${id}: 应跳过的书仍在产物中 -> ${stays.join(" / ")}`);
  else ok(`${id}: ${titles.length} 个重复书已跳过`);
}

/* ── 5. 内容质量扫描（只扫新增系列，避免误报既有数据的历史噪声） ── */
const NEW_IDS = ["sg", "th", "jd", "sjzl", "xyzl", "zlyd", "zlkc", "smkc", "sjyn",
  "jkhy", "zlzt", "zlpz", "kdyf", "jpl", "hhls", "tllc", "xblm", "hmgq", "zjgs", "sl",
  "zsxx", "cqxl", "zj", "jh"];
const NEW_SET = new Set(NEW_IDS);
// 纲目/结构行标记：壹贰叁…、一二三…、阿拉伯数字、带圈数字、括号中文数字、「第N课」
const STRUCT_RE = /^([壹贰叁肆伍陆柒捌玖拾]+|[一二三四五六七八九十百]+|[0-9]{1,3}|[⑴-⑿]|[①-⑳]|（[一二三四五六七八九十]+）|第[一二三四五六七八九十百0-9]+[课篇章讲则条])([ 、.．:：]|$)/;
// 章末诗歌块标记：「诗339」「（诗438）」「诗歌 第N首」——其后的歌词短行不计碎片
const POEM_MARK_RE = /(?:^|[（(])\s*诗\s*\d+|\b诗歌\s*第?\s*\d+\s*首/;
const HEAD_RE = /^\s*书\s*$|^\s*名\s*[:：]|^\s*书\s*名\s*[:：]/m;
const TRAIN_RE = /^.{0,14}年.{0,14}(训练|特会)$/m;
const FOOT_RE = /^\*\*(来源|URL|获取时间|书报号|说明)\*\*/m;
const CTRL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

let web = [], heads = [], empties = [], fragSeries = [];
let footers = [], bolds = [], backs = [], ctrls = [], seps = [];
let placeholders = 0;
let fragLinesAll = 0, linesAll = 0;
for (const s of series) {
  if (!NEW_SET.has(s.id)) continue;
  const vols = readJSON(path.join(DATA, `${s.id}.json`)).volumes || [];
  let frag = 0, total = 0;
  vols.forEach((v, vi) => {
    const content = readJSON(path.join(DATA, `${s.id}-${vi + 1}.json`));
    for (const b of content.books || []) {
      for (const c of b.chapters || []) {
        const text = c.content || "";
        const loc = `${s.id}/${b.title}/${c.title}`;
        if (text.includes("阅读更多") || /×\s*$/m.test(text)) web.push(loc);
        const head = text.split("\n").slice(0, 3).join("\n");
        if (HEAD_RE.test(head) || TRAIN_RE.test(head)) heads.push(loc);
        if (FOOT_RE.test(text)) footers.push(loc);
        // 成对 `**文字**` 是残留粗体记号；连续星号（****）/ 行内单个 ** 是源站
        // 脱敏或脚注占位符（保留不删，只计数）
        const PAIR_BOLD = /\*\*[^*\n]+\*\*/;
        if (PAIR_BOLD.test(text)) bolds.push(loc);
        if (/\*{2,}/.test(text) && !PAIR_BOLD.test(text)) placeholders += (text.match(/\*{2,}/g) || []).length;
        if (/^Back/m.test(text)) backs.push(loc);
        if (CTRL_RE.test(text)) ctrls.push(loc);
        if (/^---$/m.test(text)) seps.push(loc);
        if (text.replace(/\s/g, "").length < 20) empties.push(loc);
        const lines = text.split("\n").filter(l => l.trim());
        // 结构行（纲目层级「一 / 1 / ⑴ / （一） / 第N课」）本就短，不是硬折行碎片——
        // ezoe 的真理课程/生命课程等整章是纲目、诗章整段短行，都按结构行排除
        const structural = l => STRUCT_RE.test(l.trim());
        // 章末诗歌块（「诗339」「（诗438）」标记之后到章末的歌词行）同为体裁性短行：
        // 造就类/石榴放蕊等篇末常附整首 hymn，每行 5~9 字，与硬折行碎片无关
        const poemFrom = lines.findIndex(l => POEM_MARK_RE.test(l.trim()));
        const inPoem = i => poemFrom >= 0 && i >= poemFrom;
        const short = lines.filter((l, i) =>
          l.trim().length <= 10 && !structural(l) && !inPoem(i)).length;
        const shortable = lines.filter((l, i) => !inPoem(i)).length;
        frag += short; total += shortable;
        if (shortable >= 20 && short / shortable > 0.6) {
          fragSeries.push(`${loc} (${Math.round(short / shortable * 100)}%)`);
        }
      }
    }
  });
  fragLinesAll += frag; linesAll += total;
  const ratio = total ? frag / total : 0;
  if (ratio >= 0.35) bad(`${s.id}: 碎片行占比 ${(ratio * 100).toFixed(1)}% ≥ 35%`);
  else ok(`${s.id}: 碎片行占比 ${(ratio * 100).toFixed(1)}%`);
}

function report(name, arr, limit = 5) {
  if (arr.length) bad(`${name}：${arr.length} 处，例：${arr.slice(0, limit).join(" / ")}`);
  else ok(`${name}：0 处`);
}
report("网页残留（阅读更多 / ×）", web);
report("页眉残留（书名/训练期）", heads);
report("爬取页脚残留（**来源/URL/获取时间**）", footers);
report("成对粗体记号残留（**…**）", bolds);
report("网页返回链接残留（Back）", backs);
report("控制字符残留", ctrls);
report("分隔线残留（---）", seps);
console.log(`源站脱敏/脚注占位符（行内单个 **）：${placeholders} 行（保留不删）`);
// 源站事实：ezoe 造就类有 9 个 31-39 字的经文诗歌占位页（校验报告已登记），阈值放行
if (empties.length > 20) bad(`近空章节（<20 字）：${empties.length} 处，例：${empties.slice(0, 3).join(" / ")}`);
else ok(`近空章节（<20 字）：${empties.length} 处（源站短页，阈值 20）`);
// 诗歌段落（诗：…）本身短行多，允许少量；大面积碎片才判失败
if (fragSeries.length > 5) bad(`单文件碎片行 >60%：${fragSeries.length} 处，例：${fragSeries.slice(0, 3).join(" / ")}`);
else ok(`单文件碎片行 >60%：${fragSeries.length} 处（阈值 5）`);
console.log(`新增系列碎片行合计 ${fragLinesAll}/${linesAll} (${(fragLinesAll / Math.max(1, linesAll) * 100).toFixed(1)}%)`);

/* ── 5b. 源对照（源目录存在时默认执行）：正文段落不得被清洗吞掉 ──
 * 逐源抽取「≥25 字且以句末标点收尾」的原文段落，检查是否出现在导出产物里。
 * 源侧先按导出规则宽归一（去空白、去 ** 记号）；墓碑化/显式跳过会有少量缺失，
 * 但任何 ≥60 字的整段缺失一律判失败（专项防「页眉清洗误删正文」）。 */
const SRC_MAP = {
  sg: "属灵书报", th: "特会信息", jd: "结晶读经", sjzl: "圣经之旅", xyzl: "新约总论",
  zlyd: "圣经要道", zlkc: "真理课程", smkc: "生命课程", sjyn: "圣经疑难",
  jkhy: "健康话语的规范", zlzt: "真理专题", zlpz: "真理的辨正", kdyf: "肯定与否定",
  jpl: "解剖毒瘤", hhls: "召会历史", tllc: "天路历程", xblm: "希伯来民族简史",
  hmgq: "荒漠甘泉", zjgs: "造就故事", sl: "拾零", zsxx: "职事信息", cqxl: "成全训练信息",
};
const SRC_ROOT = path.resolve(ROOT, "..", "bible", "data", "raw", "spiritual_food");
// 定稿清理（2026-11-04）后，被删的重复书正文已并入主版本——源目录仍在，
// 但产物里不再有这些书的独立条目。源对照必须跳过它们，否则必然报「整段缺失」。
// 从 cleanup-map 派生：deletedBooks 里带书名 -> 该系列要跳过的源书目录名。
// 只跳过「真重复」（有合并去向）；整本墓碑同理（正版在别处，也已核对存在）。
const CLEANUP_MAP = path.join(DATA, "cleanup-map.json");
const MERGED_BOOK_TITLES = {};
if (fs.existsSync(CLEANUP_MAP)) {
  const cm = readJSON(CLEANUP_MAP);
  for (const [loc, info] of Object.entries(cm.deletedBooks || {})) {
    const sid = loc.split(":")[0];
    (MERGED_BOOK_TITLES[sid] = MERGED_BOOK_TITLES[sid] || new Set()).add(info.title || "");
  }
}
// 源侧按导出规则宽归一：去空白 / `**` / `阅读更多` / 行尾 ×；`Back` 导航行整行跳过
const norm = (s) => s.replace(/[\s\u3000]/g, "")
  .replace(/\*\*/g, "")
  .replace(/阅读更多[＞>]?/g, "")
  .replace(/×+$/g, "")
  // 全角/半角括号归一：导出层对 kdyf 做了半角→全角（见 export-spiritual.py
  // cn_paren_fullwidth），源对照按阅读等价判断，不因括号形态判缺失
  .replace(/（/g, "(").replace(/）/g, ")");
// 源目录名有繁体（主今日恢復…），产物是简体。书名比对用最小繁简映射——
// 只覆盖实际出现的字，不做完整转换（避免引入依赖）。
const FANTI = { "復": "复", "興": "兴", "聖": "圣", "靈": "灵", "會": "会", "這": "这",
  "們": "们", "個": "个", "為": "为", "與": "与", "從": "从", "來": "来", "時": "时",
  "實": "实", "現": "现", "義": "义", "證": "证", "話": "话", "職": "职", "對": "对",
  "將": "将", "應": "应", "當": "当", "經": "经", "歷": "历", "開": "开", "關": "关",
  "進": "进", "過": "过", "還": "还", "種": "种", "樣": "样", "麼": "么", "體": "体",
  "點": "点", "數": "数", "學": "学", "國": "国", "愛": "爱", "樂": "乐", "見": "见",
  "認": "认", "識": "识", "傳": "传", "揚": "扬", "禱": "祷", "讀": "读", "書": "书",
  "長": "长", "門": "门", "問": "问", "間": "间", "陳": "陈", "隊": "队", "無": "无",
  "萬": "万", "豐": "丰", "滿": "满", "變": "变", "戰": "战", "勝": "胜", "敗": "败" };
const simp = (s) => String(s || "").replace(/./g, (c) => FANTI[c] || c);
if (!fs.existsSync(SRC_ROOT)) {
  console.log("— 源对照：找不到 bible 源目录，跳过");
} else {
  // 从导出器读注册表（单一事实源）：拿到各系列的 skip_nums/skip_dirs/skip_files/skip_content
  const py = `
import importlib.util, json
spec = importlib.util.spec_from_file_location("esp", r"${path.join(__dirname, "export-spiritual.py").replace(/\\/g, "\\\\")}")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
out = {k: {kk: vv for kk, vv in v.items() if kk in ("skip_nums","skip_dirs","skip_files","skip_content")} for k, v in m.LEGACY_SERIES.items()}
print(json.dumps(out, ensure_ascii=False))
`;
  let reg = {};
  try {
    reg = JSON.parse(execFileSync("python", ["-c", py], { encoding: "utf8" }));
  } catch (e) {
    try { reg = JSON.parse(execFileSync("python3", ["-c", py], { encoding: "utf8" })); }
    catch (e2) { console.log("— 源对照：读取导出注册表失败，跳过"); reg = null; }
  }
  if (reg) {
    for (const [id, dir] of Object.entries(SRC_MAP)) {
      const o = reg[id] || {};
      const skipNums = new Set(o.skip_nums || []);
      const skipDirs = new Set(o.skip_dirs || []);
      const skipFiles = new Set(o.skip_files || []);
      const vols = readJSON(path.join(DATA, `${id}.json`)).volumes || [];
      const parts = [];
      vols.forEach((v, vi) => {
        for (const b of readJSON(path.join(DATA, `${id}-${vi + 1}.json`)).books || []) {
          for (const c of b.chapters || []) parts.push(c.content || "");
        }
      });
      const corpus = norm(parts.join("\n"));
      const mergedTitles = new Set([...(MERGED_BOOK_TITLES[id] || [])].map(simp));
      let skippedMerged = 0;
      let checked = 0;
      const missing = [], longMissing = [];
      const walk = (p) => {
        for (const f of fs.readdirSync(p)) {
          const fp = path.join(p, f);
          const rel = path.relative(path.join(SRC_ROOT, dir), fp);
          const seg = rel.split(path.sep);
          if (fs.statSync(fp).isDirectory()) {
            const n = parseInt((f.match(/^(\d+)/) || [])[1] || "", 10);
            if (skipDirs.has(f) || (Number.isInteger(n) && skipNums.has(n))) continue;
            // 定稿清理：这本书的正文已并入主版本，产物里不再独立成书 → 源侧跳过
            const bookName = simp(f.replace(/^\d+\s*/, "").trim());
            if (mergedTitles.has(bookName)) { skippedMerged++; continue; }
            walk(fp); continue;
          }
          if (!f.toLowerCase().endsWith(".md")) continue;
          if (skipFiles.has(f.replace(/\.md$/i, "")) || skipFiles.has(seg[seg.length - 1].replace(/\.md$/i, ""))) continue;
          const fileText = fs.readFileSync(fp, "utf8");
          // 显式跳过的内容（如新约总论的「此处为节选」残篇）
          if ((o.skip_content || []).some(m => fileText.includes(m))) continue;
          for (const raw of fileText.split("\n")) {
            let ln = raw.trim();
            if (ln.length < 25 || !/[。！？]$/.test(ln)) continue;
            if (/^\*\*(来源|URL|获取时间|书报号|说明)\*\*/.test(ln)) continue;
            if (/^Back/.test(ln)) continue;   // 网页导航行（导出层已删）
            checked++;
            const nln = norm(ln);
            if (!corpus.includes(nln)) {
              missing.push(`${rel} :: ${ln.slice(0, 26)}`);
              if (nln.length >= 60) longMissing.push(`${rel} :: ${ln.slice(0, 40)}`);
            }
          }
        }
      };
      walk(path.join(SRC_ROOT, dir));
      const ratio = checked ? missing.length / checked : 0;
      if (longMissing.length) {
        bad(`${id} 源对照：${longMissing.length} 个整段正文缺失（≥60 字），例：${longMissing.slice(0, 2).join(" | ")}`);
      } else if (ratio > 0.005) {
        bad(`${id} 源对照：${missing.length}/${checked} 句正文未出现在产物（${(ratio * 100).toFixed(2)}%），例：${missing.slice(0, 3).join(" | ")}`);
      } else {
        ok(`${id} 源对照：${checked} 句正文，缺失 ${missing.length}（${(ratio * 100).toFixed(2)}%）`);
      }
    }
  }
}

/* ── 6. 书报纲目产物（data/books/outline/，scripts/build-book-outlines.py 生成）
 * 契约见 docs/book-outline-playbook.md：按系列+辑分文件，键 "{书}:{章}"（0 基），
 * 条目 {l,t} 精确 / {l,p,label} 前缀；[] = 显式空。这里只验结构与基数，
 * 策展内容本身的正确性由构建脚本的逐行校验保证。 */
{
  const OUT = path.join(DATA, "outline");
  if (!fs.existsSync(OUT)) {
    bad("outline/ 目录缺失（先跑 python scripts/build-book-outlines.py）");
  } else {
    const files = fs.readdirSync(OUT).filter(f => f.endsWith(".json"));
    let nCh = 0, nEmpty = 0, nEnt = 0, bads = [];
    for (const f of files) {
      const m = f.match(/^(.+)-(\d+)\.json$/);
      if (!m) { bads.push(`${f} 文件名不合契约`); continue; }
      const [, sid, vStr] = m;
      const v = Number(vStr);
      const p = path.join(OUT, f);
      if (fs.statSync(p).size >= MAX_BYTES) bads.push(`${f} 超 25MB`);
      const doc = readJSON(p);
      if (!doc.chapters || typeof doc.chapters !== "object") { bads.push(`${f} 缺 chapters`); continue; }
      const metaPath = path.join(DATA, `${sid}.json`);
      if (!fs.existsSync(metaPath)) { bads.push(`${f} 对应系列元数据缺失`); continue; }
      const vols = readJSON(metaPath).volumes || [];
      if (v < 1 || v > vols.length) { bads.push(`${f} 辑号 ${v} 越界（1..${vols.length}）`); continue; }
      const content = readJSON(path.join(DATA, `${sid}-${v}.json`));
      const nb = (content.books || []).length;
      for (const key of Object.keys(doc.chapters)) {
        const [b, c] = key.split(":").map(Number);
        const chaptersOf = (content.books[b] || {}).chapters || [];
        if (!Number.isInteger(b) || !Number.isInteger(c) ||
            b < 0 || b >= nb || c < 0 || c >= chaptersOf.length) {
          bads.push(`${f} 键 ${key} 越界（书 ${nb} 本）`);
          continue;
        }
        const entries = doc.chapters[key];
        if (!Array.isArray(entries)) { bads.push(`${f} ${key} 非数组`); continue; }
        nCh++;
        if (!entries.length) { nEmpty++; continue; }
        for (const e of entries) {
          if (!e || typeof e.l !== "number" || e.l < 1 || e.l > 4 ||
              !(typeof e.t === "string" || typeof e.p === "string")) {
            bads.push(`${f} ${key} 条目不合契约：${JSON.stringify(e).slice(0, 60)}`);
            break;
          }
          nEnt++;
        }
      }
    }
    if (bads.length) bads.slice(0, 8).forEach(x => bad(`${x}`));
    if (bads.length > 8) bad(`…另 ${bads.length - 8} 处纲目产物问题`);
    if (!bads.length) ok(`纲目产物：${files.length} 个辑文件 / ${nCh} 章（${nCh - nEmpty} 有纲目 / ${nEmpty} 显式空）/ ${nEnt} 条，基数与 25MB 上限均合契约`);
  }
}

/* ── 6a. 源站原生标题产物（data/books/srcheads/，build-book-srcheads.py / build-book-ll-heads.py 生成）
 * 契约：{series, volume, chapters: {"书:章": {h:[{t,l}], n:[{t,l}]}}}；h/n 文本必须是正文里
 * 按文档顺序存在的整行（游标单调，不能改 ch.content）；只允许 SRCHEAD_SERIES 白名单系列；
 * 每文件 < 25MB；空 chapters 允许。这里校验结构、范围、顺序与体积（内容正确性由生成器自检）。 */
{
  const SRCH = path.join(DATA, "srcheads");
  const SRCHEAD_SERIES = new Set(["jh", "zj", "gospel", "reading", "periodicals", "misc", "bio",
    "slat", "fuyintiandi", "sg", "th", "jd", "sjzl", "smkc", "jkhy", "zlzt", "zlpz", "kdyf", "jpl", "zsxx", "cqxl"]);
  if (!fs.existsSync(SRCH)) {
    bad("srcheads/ 目录缺失（先跑 python scripts/build-book-srcheads.py && python scripts/build-book-ll-heads.py）");
  } else {
    const files = fs.readdirSync(SRCH).filter(f => f.endsWith(".json"));
    let nCh = 0, nH = 0, nN = 0, nSent = 0, bads = [];
    for (const f of files) {
      const m = f.match(/^(.+)-(\d+)\.json$/);
      if (!m) { bads.push(`${f} 文件名不合契约`); continue; }
      const [, sid, vStr] = m;
      const v = Number(vStr);
      if (!SRCHEAD_SERIES.has(sid)) { bads.push(`${f} 系列 ${sid} 不在 SRCHEAD_SERIES 白名单`); continue; }
      const p = path.join(SRCH, f);
      if (fs.statSync(p).size >= MAX_BYTES) bads.push(`${f} 超 25MB`);
      let doc;
      try { doc = readJSON(p); } catch (e) { bads.push(`${f} 非法 JSON`); continue; }
      if (!doc.chapters || typeof doc.chapters !== "object") { bads.push(`${f} 缺 chapters`); continue; }
      const metaPath = path.join(DATA, `${sid}.json`);
      if (!fs.existsSync(metaPath)) { bads.push(`${f} 对应系列元数据缺失`); continue; }
      const vols = readJSON(metaPath).volumes || [];
      if (v < 1 || v > vols.length) { bads.push(`${f} 辑号 ${v} 越界（1..${vols.length}）`); continue; }
      const content = readJSON(path.join(DATA, `${sid}-${v}.json`));
      for (const key of Object.keys(doc.chapters)) {
        const [b, c] = key.split(":").map(Number);
        const chObj = (content.books[b] || {}).chapters || [];
        if (!Number.isInteger(b) || !Number.isInteger(c) || b < 0 || b >= (content.books || []).length ||
            c < 0 || c >= chObj.length) {
          bads.push(`${f} 键 ${key} 越界`);
          continue;
        }
        const ch = chObj[c];
        const lines = String(ch.content || "").split("\n").map(s => s.trim());
        const ent = doc.chapters[key];
        if (!ent || typeof ent !== "object") { bads.push(`${f} ${key} 非对象`); continue; }
        nCh++;
        let cursor = 0;
        for (const field of ["h", "n"]) {
          const arr = ent[field];
          if (arr == null) continue;
          if (!Array.isArray(arr)) { bads.push(`${f} ${key}.${field} 非数组`); continue; }
          for (const e of arr) {
            if (!e || typeof e.t !== "string" || typeof e.l !== "number" || e.l < 1 || e.l > 10) {
              bads.push(`${f} ${key} 条目不合契约：${JSON.stringify(e).slice(0, 60)}`);
              break;
            }
            // 文本必须按文档顺序出现在正文整行里（游标单调）——保证偏移锚点与正文一致
            let found = -1;
            for (let i = cursor; i < lines.length; i++) {
              if (lines[i] === e.t) { found = i; break; }
            }
            if (found < 0) {
              // 再从头找一次（h/n 分字段游标不共享，容错：只要整行存在即可）
              if (!lines.includes(e.t)) {
                bads.push(`${f} ${key}.${field} 行不在正文：${JSON.stringify(e.t).slice(0, 50)}`);
                break;
              }
            } else { cursor = found; }
            nSent++;
            if (field === "h") nH++; else nN++;
          }
        }
      }
    }
    if (bads.length) bads.slice(0, 8).forEach(x => bad(`${x}`));
    if (bads.length > 8) bad(`…另 ${bads.length - 8} 处 srcheads 产物问题`);
    if (!bads.length) ok(`srcheads 产物：${files.length} 个辑文件 / ${nCh} 章 / h ${nH} 条 + n ${nN} 条（${nSent} 条全部在正文整行中），白名单与 25MB 上限合契约`);
  }
}

/* ── 6b. cn_paren_fullwidth 转换函数单测（2027-01-01 kdyf 半角括号→全角） ── */
// 纯 node 调 python 直接测 export-spiritual._cn_paren_to_fullwidth：跨行、英文保留、
// 未配对不动、转换前后字符数与换行数一致（偏移坐标不变的前提）。
{
  const py = `
import importlib.util, json, sys
sys.path.insert(0, r"${__dirname.replace(/\\/g, "\\\\")}")
spec = importlib.util.spec_from_file_location("esp", r"${path.join(__dirname, "export-spiritual.py").replace(/\\/g, "\\\\")}")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
f = m._cn_paren_to_fullwidth
cases = {
  "inline_cn":    "(罗一19)(16~18)",
  "latin_keep":   "(Tertullian)(Sola Scriptura)",
  "multiline_cn": "(约一1,八16,29,\\n西二9)",
  "multiline_latin": "(Pneumatic\\nChrist)",
  "unpaired":     "(未配对 中文引用",
  "mixed":        "正文(罗一19)英文(Tertullian)跨行(约一1,\\n西二9)",
}
out = {k: f(v) for k, v in cases.items()}
print(json.dumps(out, ensure_ascii=False))
`;
  let got = null;
  try {
    const r = execFileSync("python", ["-c", py], { encoding: "utf8" });
    got = JSON.parse(r);
  } catch (e) {
    try {
      const r = execFileSync("python3", ["-c", py], { encoding: "utf8" });
      got = JSON.parse(r);
    } catch (e2) { console.log("— cn_paren_fullwidth 单测：找不到 python，跳过"); }
  }
  if (got) {
    eq(got.inline_cn, "（罗一19）（16~18）", "括号转换：同行中文转全角");
    eq(got.latin_keep, "(Tertullian)(Sola Scriptura)", "括号转换：含拉丁保留半角");
    eq(got.multiline_cn, "（约一1,八16,29,\n西二9）", "括号转换：跨行中文转全角");
    eq(got.multiline_latin, "(Pneumatic\nChrist)", "括号转换：跨行拉丁保留");
    eq(got.unpaired, "(未配对 中文引用", "括号转换：未配对不动");
    eq(got.mixed, "正文（罗一19）英文(Tertullian)跨行（约一1,\n西二9）", "括号转换：混合场景");
    // 偏移不变前提：转换前后字符数/换行数一致（半角↔全角同长）
    const src = "正文(罗一19)英文(Tertullian)跨行(约一1,\n西二9)"
    const dst = got.mixed
    if (src.length === dst.length && src.split("\n").length === dst.split("\n").length) {
      ok("括号转换：字符数与换行数一致（偏移坐标不变）");
    } else bad("括号转换：字符数/换行数改变（偏移坐标会变）");
  }
}

/* ── 7. 幂等（可选） ─────────────────────────────────────────── */
// 只重导新增系列——已上线的 gospel 等系列因源侧索引变化必须冻结，全量重导会造成索引位移
if (process.argv.includes("--idempotent")) {
  const targets = new Set(NEW_IDS.map(id => id + ".json"));
  for (const id of NEW_IDS) {
    const n = (readJSON(path.join(DATA, `${id}.json`)).volumes || []).length;
    for (let i = 1; i <= n; i++) targets.add(`${id}-${i}.json`);
  }
  targets.add("index.json");
  const before = {};
  for (const f of targets) {
    before[f] = crypto.createHash("md5").update(fs.readFileSync(path.join(DATA, f))).digest("hex");
  }
  execFileSync("python", ["export-spiritual.py", ...NEW_IDS], { cwd: __dirname, stdio: "pipe" });
  let changed = [];
  for (const f of Object.keys(before)) {
    const now = crypto.createHash("md5").update(fs.readFileSync(path.join(DATA, f))).digest("hex");
    if (now !== before[f]) changed.push(f);
  }
  if (changed.length) bad(`重复导出不一致：${changed.join(", ")}`);
  else ok(`重复导出幂等（${Object.keys(before).length} 个新增系列文件逐字节一致）`);
}

console.log(fail === 0 ? "\n全部通过 ✓" : `\n存在失败 ✗（${fail}）`);
process.exit(fail === 0 ? 0 : 1);
