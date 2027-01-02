'use strict';

/* ============ 配置：5 色语义（沿用 bible-reader） ============ */
const COLORS = [
  { id: 'c1', name: '黄', hex: '#FFEB3B', desc: '重要的句子' },
  { id: 'c2', name: '绿', hex: '#4CAF50', desc: '「耶和华我的神」等' },
  { id: 'c3', name: '紫', hex: '#9C27B0', desc: '「我是耶和华」' },
  { id: 'c4', name: '蓝', hex: '#2196F3', desc: '神所喜愛、讚賞的' },
  { id: 'c5', name: '红', hex: '#F44336', desc: '神所恨惡、審判、禁止的' },
];

/* ============ 状态 ============ */
const LS_ANNOTATIONS = 'bible-study.annotations';
const LS_CHAPTER_NOTES = 'bible-study.chapterNotes';
const LS_LAST = 'bible-study.last';
const LS_HIDE_MARKS = 'bible-study.hideMarks';
const LS_VIEW_MODE = 'bible-study.viewMode';
const LS_STUDY_WIDTH = 'bible-study.studyWidth';
const LS_LR_MAP = 'bible-study.lrMap';
const LS_ACCOUNT = 'bible-study.account';
const LS_LR_LAST = 'bible-study.lrLast';    // {book, articleId} 生命读经阅读器上次位置
const LS_LR_NOTES = 'bible-study.lrNotes';  // {"bookIndex:articleId": text} 篇级笔记
const LS_BOOK_LAST = 'bible-study.bookLast';   // {volume, book, chapter} 书报阅读器上次位置
const LS_BOOK_NOTES = 'bible-study.bookNotes'; // {"volume:book:chapter": text} 章级笔记
const LS_MORNING_LAST = 'bible-study.morningLast';   // {period, chapterId} 晨兴阅读器上次位置
const LS_MORNING_NOTES = 'bible-study.morningNotes'; // {"period:chapterId": text}
const LS_NOTES_PREFS = 'bible-study.notesPrefs';     // {source, color, sort} 笔记管理模块偏好
const LS_DRAWER_DOCKED = 'bible-study.drawerDocked'; // 桌面导航抽屉是否停靠展开（收起后 ☰/crumb 再展开）
const LS_VCONSOLE = 'bible-study.vconsole';          // 调试模式（PageSpy）开关：'1'=开启，设置弹窗版本号连点 5 次切换
const LS_TYPO = 'bible-study.typography';            // {scale, lh} 阅读排版（字号倍率 / 行距），纯本地不入云同步
const LS_THEME = 'bible-study.theme';                // 阅读主题：classic|indigo|paper|minimal，纯本地不入云同步（index.html 头部 early script 同步读）
const LS_TOPIC_NOTES = 'bible-study.topicNotes';     // 旧版（1.0.59）专题屏级笔记：作业单页已无正文，只保留旧数据与云同步通道
const LS_LAST_MARK = 'bible-study.lastMark';         // 最近使用的标注色（评审 F8，纯本地）
const LS_READ_POS = 'bible-study.readPos';           // 各模块最后读到的位置 {module:{u,k,d,t}}（纯本地，不入云同步）
const LS_AUDIO_LAST = 'bible-study.audioLast';       // {collection, lecture, track, time} 听书断点（纯本地，不进云同步）
const LS_NOTICE_STATE = 'bible-study.noticeState';   // {skippedUpdateVersion, dismissedAnnouncements[]} 全局轻提示状态（纯本地）
const LS_ANNOUNCEMENTS_CACHE = 'bible-study.announcementsCache'; // data/announcements.json 最近成功拉取副本
// 阅读排版取值约束（必须在 state 初始化前声明：state.typography 依赖 normalizeTypo 读取这两个常量）
const TYPO_DEFAULTS = { scale: 1, lh: 2, font: 'sans' };
const TYPO_RANGE = { scale: [0.85, 2], lh: [1.5, 2.4] };   // 字号上限 2.0：满足 WCAG 1.4.4「文字可放大 200%」
const TYPO_STEP = 0.05;
// 各模块正文基准字号（对应 style.css 的 calc(Npx * var(--reading-scale))，仅用于面板上的 px 显示）
const TYPO_BASE_FS = { bible: 18, lifereading: 17, books: 15, morning: 15 };
const PAGE_SPY_API = 'pagespy.duoban.xyz';           // PageSpy 服务端（Caddy 反代 127.0.0.1:6752，面板有 basic_auth）

// 反馈提交地址（bible-kv 服务器，Caddy /bible-api/ 反代）
const FEEDBACK_API = 'https://duoban.xyz/bible-api';

const state = {
  books: [],            // [{index, name, acronym, chapters}]
  bookIndexByIdx: {},   // acronym+index -> book
  currentBook: null,
  currentChapter: null,
  bibleText: null,      // {key: markedText}
  bibleNotes: null,     // {key: {seq: note}}
  bibleXrefs: null,     // {key: {letter: rawString}}
  outlines: null,       // {key: {theme: [{level,text}], items: [{level,text,section,flag}]}}
  verseLoaded: null,    // {acronym: true} 按卷离线加载过的书卷（ensureBibleData 据此判断当前卷要不要加载）
  verseWholeLoaded: false, // 完整四件套已加载（此时 verseLoaded 不再有意义）
  lifereading: null,    // {articles: [...]} 当前书卷
  lrMap: load(LS_LR_MAP, {}),  // {key: [articleId]} 手动指定某章的生命读经篇目（覆盖自动匹配）
  annotations: load(LS_ANNOTATIONS, []),
  chapterNotes: load(LS_CHAPTER_NOTES, {}),
  hideMarks: load(LS_HIDE_MARKS, false),
  viewMode: load(LS_VIEW_MODE, 'default'),
  studyWidth: load(LS_STUDY_WIDTH, 480),
  studyFull: false,
  activeTab: 'notes',
  account: load(LS_ACCOUNT, null),  // {uid, token}；null = 未启用云同步（纯本地）
  // 首页 + 合集（2026-08 阶段 1）：screen 是唯一视图正交开关
  screen: 'home',        // 'home' | 'work' —— 首页全屏层 / 工作区
  activeModule: 'bible', // 当前阅读器模块：'bible' | 'lifereading' | 'books' | 'morning' | 'notes'
  lrVolumes: {},         // { bookIndex: {name,acronym,articles} } 生命读经卷懒加载缓存
  lrBookIndex: null,     // 生命读经阅读器当前卷（null=未进入过）
  lrArticleId: null,     // 生命读经阅读器当前篇
  lrSideTab: 'outline',  // 生命读经右栏 tab：'outline' | 'notes'
  bookSideTab: 'outline', // 书报右栏 tab：'outline'（纲目，2026-11 策展数据） | 'notes'
  bookSideTabPinned: false, // 用户点过 tab → 不再按「本章有无纲目」自动切换
  lrNotes: load(LS_LR_NOTES, {}),
  // 专题（topics，2026-10-21 活力八）：screen='topic' 与 home/bookhub 正交，不复用 body-mod-* 阅读器容器
  topicId: null,         // 当前专题 id（TOPICS 的键）
  topicData: {},         // {topicId: data/topics/{id}.json} 专题数据缓存
  topicPending: null,    // 在途去重
  topicNotes: load(LS_TOPIC_NOTES, {}),
  // 书报阅读器（倪柝声文集等，多系列）
  bookMeta: null,        // data/books/{series}.json 元数据（懒加载）
  bookVolumes: {},       // {series: {volume: {volume, books}}} 按系列+辑内容缓存（懒加载）
  bookOutlines: {},      // {series: {volume: {"书:章": [纲目条目]}}} 纲目策展数据缓存（懒加载，docs/book-outline-playbook.md）
  bookOutlinePending: {},// 纲目文件在途去重（同 bookVolPending）
  bookSrcHeads: {},      // {series: {volume: {"书:章": {h:[{t,l}], n:[{t,l}]}}}} 源站原生标题/大纲（仅 SRCHEAD_SERIES 启用）
  bookSrcHeadsPending: {},// srcheads 在途去重
  bookSeriesIndex: null, // data/books/index.json 系列清单（懒加载）
  bookNumbers: null,      // data/books/numbers.json（{series:[[vol,book,num]]}，源侧真实编号）
  bookSearchIndex: null,  // 全部系列元数据就绪后一次构建的章级索引
  bookSearchPending: null,
  bookSearchFailed: false, // 构建失败（元数据全挂）——UI 不再显示「加载中」，下次检索重试
  verseSearchIndex: null, // 经文全文（剥 {N}/[a] 标记后的小写正文）
  noteSearchIndex: null,  // 注解全文
  morningAllDone: false,  // 听抄各期已全部加载（首页检索用）
  bookSeries: 'ni',      // 当前系列（左栏系列条切换）
  bookVolume: null,      // 当前辑（1-3）
  bookBook: null,        // 当前书（辑内序号 0 基）
  bookChapter: null,     // 当前章（书内序号 0 基）
  bookNotes: load(LS_BOOK_NOTES, {}),
  // 统一检索（2026-10-20）：书号表 + 全局标题索引 + 经文/注解全文索引（均为惰性构建）
  bookNumbers: null,      // data/books/numbers.json（{series:[[vol,book,num]]}，源侧真实编号）
  bookSearchIndex: null,  // 全部系列元数据就绪后一次构建的章级索引
  bookSearchPending: null,
  bookSearchFailed: false,   // 构建失败（系列清单/元数据全挂）——UI 不再显示「加载中」，下次检索重试
  bookSearchNeedsNumbers: false, // 上次建索引时书号表没取到，下次检索补到号后重建
  bookSearchAttempts: 0,     // 构建尝试次数（离线时不无限重试：3 次后本会话放弃）
  bookNumbersTries: 0,       // 书号表尝试次数（同上）
  bookCatalog: null,         // data/books/booknums.json（build-booknums.py 产物：统一书号目录 675 书号 → entries）
  bookCatalogTries: 0,       // 统一书号目录尝试次数（同上）
  verseSearchIndex: null, // 经文全文（剥 {N}/[a] 标记后的小写正文）
  noteSearchIndex: null,  // 注解全文
  morningAllDone: false,  // 听抄各期已全部加载（首页检索用）
  // 晨兴阅读器
  morningIndex: null,        // data/morning/index.json（懒加载）
  morningData: {},           // {periodId: {title, chapters}} 期内容缓存（懒加载）
  morningPeriod: null,       // 当前期（如 '2026-04'）
  morningChapterId: null,    // 当前篇（篇 number，1 基）
  morningNotes: load(LS_MORNING_NOTES, {}),
  // 笔记管理模块（三列：分类树 / 条目列表 / 编辑面板）
  notesPrefs: load(LS_NOTES_PREFS, {}),  // 持久化：{source, color, sort}
  notesSource: 'all',    // 来源过滤：'all' | 'verse' | 'lr' | 'book' | 'morning' | 'topic'
  notesColor: 'all',     // 颜色过滤：'all' | c1..c5
  notesSort: 'book',     // 排序：'book' 书卷序 | 'time' createdAt 倒序
  notesQuery: '',        // 搜索关键词（匹配划文本/笔记文字/大段笔记内容）
  notesSelectMode: false,
  notesSelected: new Set(),   // 多选模式选中的标注 id
  notesCollapsed: new Set(),  // 分类树折叠节点
  drawerDocked: load(LS_DRAWER_DOCKED, true),  // 桌面导航抽屉停靠展开（可收起）
  typography: normalizeTypo(load(LS_TYPO, null)),  // {scale, lh} 阅读排版（Aa 面板可调，本机保存）
  lrTitleIndex: null,    // 生命读经全卷篇目标题索引缓存（data/lr-titles.json）
  personsData: null,     // data/persons.json 人物词典（原型：仅十二篮正文启用人物链接）
  personEntries: null,   // 由 personsData 编译的匹配表（别名+复合词保护，按长度降序，最长优先）
  personsPending: null,  // 在途去重
  notesGroup: null,           // 左栏树选中的叶子分组（过滤主区）
  notesSelectedItem: null,    // 右栏编辑目标：{kind:'ann',id} | {kind:'note',dict,key}
  notesListScroll: 0,         // 移动端：打开全屏编辑面板前的列表滚动位置（返回时恢复）
  // 听书阅读器（audio）：音频本体在 OSS，本仓库只放元数据（data/audio/）
  audioIndex: null,          // data/audio/index.json（合集清单）
  audioData: {},             // {collectionId: {baseUrl, groups, lectures}} 合集元数据缓存
  audioPending: {},          // 在途去重
  audioAllDone: false,       // 全合集已加载（首页检索用）
  audioColl: null,           // 当前合集 id
  audioLecture: null,        // 当前讲次号（合集内 1 基顺序号，不是书卷号）
  audioTrack: 0,             // 当前分片索引（0 基）
  audioResume: 0,            // 进模块时要恢复的秒数（仅同一讲同一分片）
  audioEl: null,             // 单例 <audio>：自绘控件驱动，重渲染不重建（保留播放状态）
  audioSpeed: 1,             // 倍速（纯本地偏好，随 audioLast 一起落盘）
  audioLastSave: 0,          // 播放位置落盘节流时间戳
  // 离线数据包（offline.js 装配）：状态 + 清单 + 下载进度
  offline: null,          // BibleOffline 实例（init 时装配）
  offlineManifest: null,  // data/offline.json 的 packs 列表（离线页用）
  offlineProg: {},        // {packId: {done,total,got,totalBytes,name}} 下载进度
  offlineDownloading: {}, // {packId: true} 在途
  audioBuffering: false,     // <audio> waiting 中（卡片内显示「缓冲中…」）
  audioError: false,         // 当前源加载失败（卡片内显示重试，按钮回 ▶）
  notice: null,              // 当前顶部轻提示：{kind,key,text,actionLabel,action,onDismiss,seconds}
  notices: [],               // 公告列表（最近一次成功拉取的 data/announcements.json）
};

/* 合集注册表（数据驱动）：首页块列表，点击 = 直接进入对应阅读器模块。
   晨兴/书报数据导出后各加一行即可上块，UI 零改动 */
const COLLECTIONS = [
  { id: 'bible', title: '读经', icon: '📖', entry: () => enterModule('bible') },
  { id: 'lifereading', title: '生命读经', icon: '📗', entry: () => enterModule('lifereading') },
  { id: 'vitality8', title: '活力八', icon: '🔥', entry: () => openTopic('vitality8') },
  { id: 'notes', title: '我的笔记', icon: '📝', entry: () => enterModule('notes') },
  { id: 'morning', title: '听抄', icon: '🌅', entry: () => enterModule('morning') },
  { id: 'audio', title: '听书', icon: '🎧', entry: () => enterModule('audio') },
  { id: 'ni', title: '倪文集', icon: '📚', entry: () => openBookSeries('ni') },
  { id: 'bookhub', title: '书报', icon: '🗂️', entry: () => openBookHub() },
];

/* 专题注册表（见 AGENTS.md「专题」节）：页面 = 阅读记录按块归拢的快速查找页，
   块的范围（哪几卷原文 / 生命读经、哪本书报）由 scripts/build-topics.py 的 REGISTRY
   装配成 data/topics/{id}.json；记录本身来自本机阅读历史，不进数据文件。
   页面不渲染标题区（顶栏 crumb 已是「活力八 记录」），title/icon 只用于顶栏与阅读历史文案。 */
const TOPICS = {
  vitality8: {
    id: 'vitality8',
    title: '活力八',
    icon: '🔥',
  },
};

/* ── 阅读主题（设置 → 阅读主题；style.css 末尾 :root[data-theme=…] 变量覆盖）── */
const THEMES = { classic: '经典', indigo: '靛蓝', paper: '暖纸', minimal: '素灰', dark: '暗夜' };
const THEME_SWATCH = {   // 选择器里的三圆点预览：[主色, 页面底, 正文色]
  classic: ['#5B67D4', '#f0f3f9', '#1f2937'],
  indigo: ['#5662CE', '#f4f5f8', '#26272b'],
  paper: ['#8a6a2f', '#faf7f1', '#33302a'],
  minimal: ['#5662CE', '#f6f6f8', '#1c1c1e'],
  dark: ['#8b96ff', '#111318', '#e7e9f0'],
};
function blockIconHtml(emoji) {
  // 磁贴图标=彩色 emoji 直出（2026-11-09 用户品味决策 A：色彩身份/暖感优先；Lucide 保留在顶栏与控件位）
  return `<span class="hb-ic-em">${emoji}</span>`;
}
function currentTheme() {
  const t = document.documentElement.dataset.theme;
  return THEMES[t] ? t : 'classic';
}
function applyTheme(t) {
  if (!THEMES[t]) t = 'classic';
  document.documentElement.dataset.theme = t;
  save(LS_THEME, t);
  // 评审 P2-9：浏览器框染色（iOS Safari/Android Chrome 顶栏）跟随主题，读各主题自己的 --topbar-solid
  requestAnimationFrame(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const solid = getComputedStyle(document.documentElement).getPropertyValue('--topbar-solid').trim();
      if (solid) meta.content = solid;
    }
  });
}
function openThemePicker() {
  const cur = currentTheme();
  openPopup('阅读主题', `
    <div class="theme-list">
      ${Object.entries(THEMES).map(([id, name]) => `
        <div class="theme-item${id === cur ? ' cur' : ''}" data-theme-id="${id}">
          <span class="theme-dots">${THEME_SWATCH[id].map(c => `<i class="theme-dot" style="background:${c}"></i>`).join('')}</span>
          <span class="theme-name">${name}</span>
          ${id === cur ? '<span class="theme-check">✓</span>' : '<span class="theme-check"></span>'}
        </div>`).join('')}
    </div>
    <div class="fb-hint">主题只改变观感，标注与笔记不受影响；排版（Aa）设置各主题通用。</div>
  `, { replace: true });   // 原位替换设置层：选完 ← 一步出弹窗，避免返回后设置行残留旧值
  const body = $('popupBody');
  body.querySelectorAll('.theme-item').forEach(el => {
    el.addEventListener('click', () => {
      applyTheme(el.dataset.themeId);
      openThemePicker();   // 重渲染选中态（replace 原位，不压栈）
    });
  });
}

/* ── 用户语言版本记录（单一来源）：① 使用帮助弹窗「最近更新」；② 更新弹窗「本次更新」。
   纪律：只记用户可见变化、不记 chore/内部改动；用户可见功能发布时在顶部补一行（AGENTS.md 发版流程）。 ── */
const CHANGELOG = [
  { v: '1.0.95', date: '2027-01-03', items: [
    '听书新增合集《2020 圣经讲座（王生台）》：44 讲，撒母耳记、扫罗、大卫',
    '书报纲目按源站原生标题还原：21 个系列（ezoe 7 类 + 灵粮 14 系列）的纲目与正文小标题改用源站原样，不再用机器草案猜测',
    '《肯定与否定》正文中的括号统一为全角，阅读更顺',
  ] },
  { v: '1.0.94', date: '2026-12-27', items: [
    '新增新手引导（首次进首页自动弹，只一次）：高亮搜索框和合集方块，说明怎么搜、点哪里开始',
    '新增阅读器导览（首次进入读经时自动弹，只一次）：介绍顶栏的目录按钮（☰）、手机上的「读经 / 研读」切换、桌面右栏的注解 / 生命读经 / 我的笔记',
    '设置 → 使用帮助里可以随时重看「新手引导」和「阅读器导览」',
  ] },
  { v: '1.0.93', date: '2026-12-27', items: [
    '修复 iPhone 上划线的下划线/笔记波浪线不显示：旧版 iOS（15）的 Safari 不认这种样式写法，现在改用兼容写法',
    '修复 iPhone（旧版 iOS）上离线数据包下载失败：新增了解压兜底，旧版 Safari 也能下载离线数据',
    '修复浏览或刷新页面时，在深链加载完成的瞬间点了别的模块，网址会停在旧位置的问题',
  ] },
  { v: '1.0.92', date: '2026-12-23', items: [
    '划线工具栏改为「下划线 / 加笔记 / 反馈 / 复制」四项，图标加文字、按钮更大更好点；移除「引用到笔记」入口',
    '选中正文点红色「反馈」可直接报告内容错误，自动带上位置和原文；反馈会标明来自读经研读网页版或 APK',
  ] },
  { v: '1.0.91', date: '2026-12-22', items: [
    '新增顶部更新轻提示与公告提示：有新版本或公告时显示在顶栏下方，15 秒后自动收起；关掉后同一版本或公告不再反复打扰',
    '公告可以点「查看」阅读详情，并记录已读状态',
  ] },
  { v: '1.0.90', date: '2026-12-21', items: [
    '从旧版（按书卷/按辑下载）升级过来的，之前下载的零散数据包会自动清理掉，不占空间',
  ] },
  { v: '1.0.88', date: '2026-12-21', items: [
    '离线数据下载改成按大类：离线数据页现在只有 5 项——圣经、生命读经、书报、听抄、目录与检索数据（基础包），不再按书卷/按辑列出上百个包',
    '下载任意大类时如果还没下基础包，会先自动把它带上',
  ] },
  { v: '1.0.87', date: '2026-12-21', items: [
    '生命读经里没有编号的短标题（如「丰丰富富的在悟性上有充分的确信」）现在能识别成小标题，右栏纲目也有，点纲目能定位',
    '修复在抽屉里切换生命读经书卷或听抄期数时，正文区被「加载中」转圈顶掉、要再点一次才恢复的问题',
  ] },
  { v: '1.0.86', date: '2026-12-21', items: [
    '修复通知栏/锁屏的播放暂停按钮点了没反应的问题（Android 13 以上系统要求动态广播注册必须声明不对外导出）',
  ] },
  { v: '1.0.85', date: '2026-12-21', items: [
    '听书做成系统级播放：锁屏和通知栏出现播放控制（上一段 / 播放暂停 / 下一段 / 停止），蓝牙耳机和有线耳机的播放/暂停键也能用',
    '摘下耳机自动暂停；息屏后继续播放不再被系统掐断（App 在前台服务里保活）',
    '回到首页或别的页面听书仍在播放，从通知栏或锁屏就能暂停，不用再切回听书页',
  ] },
  { v: '1.0.84', date: '2026-12-21', items: [
    '修复 App 内离线数据存进双重目录的问题：下载的包现在放在正确位置，断网重开后也能被识别到',
  ] },
  { v: '1.0.83', date: '2026-12-21', items: [
    '修复 App 内离线数据下载完成后没有落到本机的问题：原生写入的参数格式改对了，下载的经卷/书报/生命读经/听抄现在能真正存到手机里',
  ] },
  { v: '1.0.82', date: '2026-12-21', items: [
    '修复 App 内「离线数据」点击下载报 404 的问题：现在从正式服务器下载离线数据包，下载后断网也能读',
  ] },
  { v: '1.0.81', date: '2026-12-21', items: [
    '新增「离线数据下载」：在设置 → 其他 → 离线数据里，按书卷/生命读经/书报/听抄把内容下载到本机；下载过的内容断网也能读，不再每次从服务器重新拉取',
    '下载内容可单独更新或删除，也能一次全部下载；首页打开 App 的启动速度不再依赖网络重新拉数据',
  ] },
  { v: '1.0.80', date: '2026-12-19', items: [
    '首页搜索改成浮层：点搜索框后结果浮在首页上方，首页合集和最近阅读不再被结果推下去；关闭（×/遮罩/Esc/返回）后回到原来的首页位置',
    '书报搜索结果按书聚合：同一本书的多个命中章节收在一张书卡里，可展开查看再点进去，不再一章一条铺满屏幕',
    '首页搜索结果跳到阅读页后，按一次返回就直接回首页；设置弹窗补齐键盘操作（Tab 圈闭、Esc 关闭、关闭后焦点回到原处），读屏也能正确识别弹窗',
    '分享当前位置的链接改为固定的正式网址：之前在电脑预览或 App 里分享出去的是 localhost 地址，对方打开只会指向自己的设备，现在扫码或点链接都能直接落到同一章',
  ] },
  { v: '1.0.79', date: '2026-12-16', items: [
    '按书号就能找到书报：输入书号（如 2039）直接定位到对应书报，不管它原本藏在哪套书里；同一书号的多部书会合并成一条，点进去能看',
    '补齐 59 本之前搜不到的书报；已并入别的书的书号会告诉你并到哪本，能定位的会直接跳到相应章节',
  ] },
  { v: '1.0.78', date: '2026-12-15', items: [
    '听书里多了 18 本有声书：倪柝声的《得胜的生命》《正常的基督徒信仰》《正常的基督徒生活》《在基督里》《告诉祂》《爱神》《我们是什么》《亚伯拉罕以撒雅各的神》《耶稣的见证》等，以及李常受的《神的经纶》《主观经历内住的基督》《给在职圣徒的信息》等，共 167 个音频、约 82 小时，每本一个合集，在听书抽屉左栏按书名选择',
    '讲次标题更准：同一本书里编号不同的讲次（如「亚伯拉罕与儿子（二）」）不再显示成同一个标题',
  ] },
  { v: '1.0.77', date: '2026-12-15', items: [
    'App 内升级快多了：安装包改从国内的对象存储下载，一百多兆几秒就能下完（原来走 GitHub 镜像常常只有几百 KB/s 甚至断流）',
    '「检查更新」也变快了，打开就能立刻知道有没有新版',
  ] },
  { v: '1.0.76', date: '2026-12-14', items: [
    '目录里「历史」只列当前这个模块的阅读记录，清空也只清当前模块——读经里的历史不会再混进书报、生命读经的条目',
    '首页「最近阅读」和目录历史不再因为列表刚更新过就点错条目；同一个浏览器开了多个标签页时，另一个标签页清空历史会在这里同步消失',
  ] },
  { v: '1.0.75', date: '2026-11-19', items: [
    '长按顶栏标题就能分享当前位置：弹出二维码和网址，可「复制链接」或走系统分享。对方扫码或打开链接，直接落到你正在读的这一章/这一篇',
    '电脑上用键盘 ←/→ 就能翻上一章、下一章（生命读经、书报、听抄同样可用）',
  ] },
  { v: '1.0.74', date: '2026-11-16', items: [
    '「活力八」改成快速查找页：腓立比书、歌罗西书各分「原文」与「生命读经」两块，《福音的托付》单独一块——每块只列你读过的章节与篇目，点一下回到那个位置，不再按周排作业单',
    '读过别的书报合集后回首页点「倪文集」，现在会真的切到倪文集（之前停在刚才那个合集，像点了没反应）',
    '首页「最近阅读」第一次点不再跳错条目（列表刚更新过时曾整体错开一条）',
    '书报里按「整本书」记下的阅读记录，点开会回到那本书第 1 章（之前会落到上次读的那一章）',
  ] },
  { v: '1.0.73', date: '2026-11-11', items: [
    '手机阅读时顶栏只留「回首页 / 目录 / 标题 / 读经|研读」，排版（Aa）与设置（⚙️）收进首页——标题因此能多显示一倍多的字数',
    '天路历程的正文不再是一句一行：源页按窄栏折行的地方接回成整段，读起来是连续的文字而不是碎句',
    '天路历程章末的注释能点了：每一条的出处（如「《旧约全书·以赛亚书》第64章第6节」）点开就是那段经文；正文里的小注号改成灰色上标，不再像正文里的错别字',
  ] },
  { v: '1.0.72', date: '2026-11-10', items: [
    '重开 App 或刷新页面后，回到上次读到的那一行（读经 / 生命读经 / 书报 / 听抄各记各的）；翻到别的章仍从章首开始',
    '暗夜主题下划线看得清了：五种颜色各自配了亮色文字，之前绿色标注的字几乎看不见',
    '键盘能用了：首页合集块、最近阅读和目录抽屉都能用 Tab 选中、回车打开，抽屉里还能用上下键翻书卷与章',
    '手指更容易点中：顶栏的 Aa、读经|研读切换、划线的色点和「撤销」按钮都加大了点击范围',
    '手机顶栏的章节名不再被切掉半截：生命读经、听抄、书报都能看到完整的「第几篇」或带省略号；生命读经标题里重复的「001第一篇」已去掉',
    '听书的迷你播放条在阅读时显示（含「我的笔记」），回首页或进听书本身就不再挡着正文',
    '首页、书报合集层与作业单页不再显示排版按钮（那里没有正文，点了没反应）',
    '开启系统「减弱动态」时，加载与缓冲的转圈仍在转，只是更慢',
    '排版面板新增字体选择（黑体 / 宋体）',
    '删错划线可以撤销：删除后 5 秒内点「撤销」即恢复，鼠标划过不会让提示提前消失，期间的其他提示也不会顶掉它',
    '一条笔记都没有时，「我的笔记」给出「去读经 · 划第一处」的入口',
  ] },
  { v: '1.0.70', date: '2026-11-05', items: [
    '书报大整理：同一本书在多个合集中重复收录的，只保留内容最全的一份，目录里不再出现「已并入别处」的空条目',
    '重复收录的书不再占位：以前点进去只有一句「本文已并入…」，现在直接进到正文所在的合集',
    '书报正文清理：夹在段落里的重复经文块（同一节经文连着列两三遍）已清掉，读起来更连贯',
    '《新约总论》合并为一套：原先散在读经类里的后半部分并回独立系列，436 篇现在可以连续读完',
    '书报纲目更准了：章节小标题按层级列出，点一下跳到那一节',
    '书号搜索统一为出版物原编号，更稳定',
  ] },
  { v: '1.0.69', date: '2026-11-02', items: [
    '书报新增「纲目」：倪柝声文集与福音类的章内小标题按层级列在右栏，点一下跳到那一节，长文不用再翻',
    '正文里的标题更准了：经文引用、页码与诗句不再被加粗成标题',
    '没有纲目的章（纯叙事、诗集等）右栏直接显示笔记，不多一层空页',
  ] },
  { v: '1.0.68', date: '2026-10-31', items: [
    '中等宽度屏幕（如 iPad 横屏）不再被目录栏挤成一行一个字：目录只在宽屏常驻，更窄时点 ☰ 弹出，正文读满',
    '手机「我的笔记」的颜色筛选与排序入口不再跑到屏幕外，点得到',
    '顶栏把位置让给章名/篇名：长书卷名不再把正在读的章篇压没',
    '读经的「指定篇目」弹窗打开即定位到当前勾选的篇目，不用自己翻',
  ] },
  { v: '1.0.66', date: '2026-10-27', items: ['App 内更新接入国内加速下载：新版 APK 优先从阿里云 OSS 版本化地址下载，大陆网络更快更稳；原有 GitHub 通道完整保留作兜底'] },
  { v: '1.0.65', date: '2026-10-27', items: ['从首页搜索「我的笔记」点开一条标注时，跳回经文更稳：不再偶发丢高亮或停在上一处', '检查更新遇到网络抖动时不再误报「有新版本」', '笔记同步更可靠：本地队列写入异常时会提示，并在恢复后自动补推'] },
  { v: '1.0.64', date: '2026-10-26', items: ['首页新增「听书」：鸟瞰圣经 41 讲，可边听边标记进度，下次进来接着听', '听书支持倍速、±15 秒快进快退，同一讲的各段会自动接续播放'] },
  { v: '1.0.63', date: '2026-10-22', items: ['经文引用认得更全：像「一章七至八节，十二至十四节，十六至十七节」这样的后续节范围也能点开了', '括号里的节号不再跟错书卷：「（二9。）」这类引用会归到正文正在讲的卷（如启示录）而不是上一篇的卷', '诗篇按「篇」写的引用（如「诗篇一百零七篇二至六节」）现在也能识别，后面的裸节号跟着它走'] },
  { v: '1.0.61', date: '2026-10-21', items: ['书报正文修正：属灵书报、特会信息、结晶读经等合集里的乱码与错字改对了，与源一致', '重复收录的几篇正文改为「已并入」指引，不再重复阅读', '书号查找覆盖新约总论、造就类、教会与事奉类等合集'] },
  { v: '1.0.60', date: '2026-10-21', items: ['「活力八」改成作业单页：按周列出原文、三篇生命读经、指定书报、背经与注解，点条目直达对应位置，不用再自己翻卷翻篇'] },
  { v: '1.0.59', date: '2026-10-21', items: ['首页新增「活力八」专题：腓立比书、歌罗西书按一条主线串起八屏内容，经文、生命读经与书报都在一处', '专题里可以划线和写笔记，会自动归到「我的笔记」的「专题」来源', '专题里的经文引用可一键「打开出处」跳回读经原文'] },
  { v: '1.0.58', date: '2026-10-20', items: ['搜索大升级：书报一次搜遍全部合集（含倪文集），并支持按书号查找', '首页搜索现在能搜经文和注解全文，命中处直接跳转', '搜索结果显示真实命中总数，关键词高亮'] },
  { v: '1.0.57', date: '2026-10-20', items: ['24 个新合集的图标在靛蓝/暖纸/素灰主题下逐一适配（此前统一显示默认图标）', '书报数据修正：属灵书报补全 3 章源站内容，正文清洗更干净'] },
  { v: '1.0.56', date: '2026-10-19', items: ['书报全量上线：属灵书报、特会信息、结晶读经、新约总论、圣经之旅、真理课程等 24 个新合集', '书报正文清理了网页页眉、断行与重复收录，阅读更顺'] },
  { v: '1.0.55', date: '2026-10-16', items: ['设置新增「使用帮助」：功能介绍、五色划线含义与最近更新一目了然', '更新弹窗改为用户语言的「本次更新」，不再显示工程提交记录'] },
  { v: '1.0.54', date: '2026-10-16', items: ['阅读主题上线：经典 / 靛蓝 / 暖纸 / 素灰四种观感任选', '手机滑动翻页：正文左右横扫切章/篇'] },
  { v: '1.0.53', date: '2026-10-16', items: ['每个位置都有独立网址，可分享、可收藏'] },
  { v: '1.0.51', date: '2026-10-15', items: ['「重读」按钮：一键清掉本章读过的无笔记划线', '倪文集正文的人名可点，查看人物小传', '福音天地合集上线（书报合集层）'] },
  { v: '1.0.50', date: '2026-10-14', items: ['重复收录的篇目自动给出指引，不再重复阅读'] },
];
// 更新弹窗用：严格晚于本地版本的全部条目（数值逐位比较，不依赖「本地版本在记录里」）——
// 记录空隙（该版无条目）只展示真正更新的；记录比本地旧/漏补时自然为空 → 回退原始提交信息；本地过老自然全量
function changelogSince(current) {
  const cur = String(current || '').split('.').map(n => parseInt(n, 10) || 0);
  return CHANGELOG.filter(e => {
    const v = e.v.split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(cur.length, v.length); i++) {
      const a = cur[i] || 0, b = v[i] || 0;
      if (b !== a) return b > a;
    }
    return false;   // 相同版本不算「更新」
  });
}
function openHelpPopup() {
  const upd = CHANGELOG.slice(0, 3).map(e => `
    <div class="help-ver">v${escapeHtml(e.v)} · ${escapeHtml(e.date.slice(5))}</div>
    ${e.items.map(i => `<div class="help-up-item">${escapeHtml(i)}</div>`).join('')}`).join('');
  openPopup('使用帮助', `
    <div class="help-h"><span class="n">1</span>从这里开始</div>
    <div class="help-li">首页的方块就是各模块入口，点进去直接用</div>
    <div class="help-li">顶部搜索：输 <span class="help-k">创24</span> 直达创世记 24 章；也能搜篇目和你自己的笔记</div>
    <div class="help-h"><span class="n">2</span>阅读</div>
    <div class="help-li">经文里橙色小数字 = 注解，蓝色字母 = 串珠，点开看</div>
    <div class="help-li">正文里紫色虚线是引用经文，点一下跳过去</div>
    <div class="help-li">书报里青绿色的名字是人名，点开看他的人物小传</div>
    <div class="help-h"><span class="n">3</span>划线与笔记</div>
    <div class="help-li">选中文字 → 选颜色划下来。五色各有含义：<mark class="c1">黄</mark>=重要句子 · <mark class="c2">绿</mark>=「耶和华我的神」等 · <mark class="c3">紫</mark>=「我是耶和华」 · <mark class="c4">蓝</mark>=神所喜爱赞赏的 · <mark class="c5">红</mark>=神所恨恶审判禁止的</div>
    <div class="help-li">同一工具条还能写笔记、复制文字（复制自动附上出处）</div>
    <div class="help-li">点已划的线：改色 / 补笔记 / 删除</div>
    <div class="help-li">所有划线笔记在首页「我的笔记」块里统一管理</div>
    <div class="help-h"><span class="n">4</span>实用技巧</div>
    <div class="help-li">手机：正文左右横向一划 = 翻下一章/篇</div>
    <div class="help-li">字号行距：桌面在阅读时点顶栏 <span class="help-k">Aa</span>，手机回首页点 <span class="help-k">Aa</span></div>
    <div class="help-li">观感主题：设置 → 阅读主题（经典 / 靛蓝 / 暖纸 / 素灰）</div>
    <div class="help-li">多设备同步：设置 → 云同步</div>
    <div class="help-li">分享：长按顶栏标题 → 复制链接或扫码，对方打开就是这一章</div>
    <div class="help-li">电脑上按 ←/→ 翻上一章、下一章</div>
    <div class="help-li"><button class="help-guide-btn" id="helpReplayGuide" type="button">新手引导</button> 回到首页重新看一遍首页导览；<button class="help-guide-btn" id="helpReplayReaderGuide" type="button">阅读器导览</button> 看顶栏按钮（☰ 目录 / 研读切换）</div>
    <div class="help-up">
      <div class="help-h">最近更新</div>
      ${upd}
    </div>
  `);
  const rg = $('helpReplayGuide');
  if (rg) rg.addEventListener('click', () => { closePopupAll(); if (typeof startHomeGuide === 'function') startHomeGuide({ replay: true }); });
  const rg2 = $('helpReplayReaderGuide');
  if (rg2) rg2.addEventListener('click', () => {
    closePopupAll();
    if (typeof startReaderGuideSoon === 'function') { startReaderGuideSoon({ replay: true }); return; }
    if (typeof startReaderGuide === 'function' && state.screen === 'work' && state.activeModule === 'bible') startReaderGuide({ replay: true });
  });
}

function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    const parsed = v ? JSON.parse(v) : fallback;
    // 剔除删除墓碑桩（{_del:1}）：已删条目不入内存态。
    // 注意不能引用下面的 Sync 常量——state 初始化早于它（TDZ），直接取 window
    const mod = window.BibleStudySync;
    return mod ? mod.stripDeleted(parsed) : parsed;
  } catch (e) { return fallback; }
}
// 云同步客户端（sync.js 加载失败时静默降级为纯本地）
const Sync = window.BibleStudySync || null;
// 运行时门控：未启用同步（无 account）时即使 sync.js 存在也不参与云同步
function syncActive() { return !!(Sync && state.account); }
const SYNC_KEYS = [LS_ANNOTATIONS, LS_CHAPTER_NOTES, LS_LR_NOTES, LS_BOOK_NOTES, LS_MORNING_NOTES, LS_TOPIC_NOTES];

let _saveWarnAt = 0;
function save(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    // 配额/隐私模式等写入失败：不抛异常（防打断渲染链/输入处理），节流提示；
    // 本次未落盘 → 不推同步（diff 以存储为准，避免误解基准）
    if (Date.now() - _saveWarnAt > 10000) {
      _saveWarnAt = Date.now();
      showToast('保存失败：存储空间不足或被限制');
    }
    return;
  }
  if (syncActive() && SYNC_KEYS.includes(key)) {
    // 防抖推送（sync.js schedulePush）：合并 800ms 内的连续写为一次推送；
    // 推送前先拉服务器当前值合并（防旧快照覆盖其他设备），落笔即标 pending（防抖窗口内关页面不丢数据）
    Sync.schedulePush(key);
  }
}

/* 删除落盘：live 为内存态（条目已移除），deletedIds 为本次删除的标识（数组传 id / 笔记传 key）。
   并集合并语义下「本地少了一条」与「本地从来没有这条」无法区分，推送后服务器旧记录仍在，
   下次 pullAll 会把它复活 → 必须在存储与云端留下墓碑桩（sync.js saveWithTombstones）。
   墓碑始终落盘（日后启用同步时删除也能生效），但只在启用同步时才推送 */
function saveDeleted(key, live, deletedIds) {
  if (Sync && Sync.saveWithTombstones) return Sync.saveWithTombstones(key, live, deletedIds, syncActive());
  save(key, live); // sync.js 不可用时退化为纯本地删除
}

// 本地原文读取（含墓碑桩）：flushPending/强制覆盖的 getter 都必须给原文，不能给过滤后的内存态
function getRaw(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : undefined; }
  catch (e) { return undefined; }
}

// 同步后重载内存态并重渲染（syncFromRemote / 强制覆盖共用）
function applySyncedState() {
  state.annotations = load(LS_ANNOTATIONS, []);
  state.chapterNotes = load(LS_CHAPTER_NOTES, {});
  state.lrNotes = load(LS_LR_NOTES, {});
  state.bookNotes = load(LS_BOOK_NOTES, {});
  state.morningNotes = load(LS_MORNING_NOTES, {});
  // 专题笔记虽已停止产生，通道仍在同步：不重载会让笔记管理用旧内存整体回写，
  // 把刚拉下来的条目判成「本地删除」并推成墓碑（连带删掉其它设备上的）
  state.topicNotes = load(LS_TOPIC_NOTES, {});
  renderChapter();
  renderStudy();
}

// 启动时后台同步：服务器为主，成功后覆盖本地；再重试离线未推送的改动（先合并服务器当前值再推）
async function syncFromRemote() {
  if (!syncActive()) return;
  await Sync.pullAll(SYNC_KEYS);
  // flushPending 推送前会拉取服务器当前值合并（防旧快照覆盖新数据），成功后把合并结果写回 localStorage，
  // 因此状态重载必须放在 flush 之后，UI 与后续 save 才基于合并结果
  await Sync.flushPending((key) => getRaw(key));
  applySyncedState();
}

/* 手动立即同步（设置弹窗「立即同步」行）：拉取 + 补推 + 结果可见。
   自动同步全程静默，这里把结果 toast 出来（尤其 pending 清没清干净） */
async function manualSyncNow() {
  if (!syncActive()) { showToast('未启用云同步', 'off'); return; }
  const el = $('setSyncNowVal');
  if (el) el.textContent = '同步中…';
  try {
    await syncFromRemote();
    const pend = Sync.getPending().length;
    const conflicts = (Sync.getConflicts ? Sync.getConflicts() : []).length;
    let msg = '同步完成';
    if (pend > 0) msg = `同步完成，${pend} 条待推送（稍后自动重试）`;
    if (conflicts > 0) msg += ` · ${conflicts} 条冲突已备份`;
    showToast(msg, pend > 0 ? 'pending' : 'on');
  } catch (e) {
    showToast('同步失败，请检查网络', 'offline');
  } finally {
    if (el) el.textContent = '拉取并推送';
    updateSyncStatus();
  }
}

/* 数据对比（设置弹窗「数据对比」行）：本机 ↔ 云端逐模块条目数。
   两边都剔除墓碑后计数，与界面所见一致；数字不一致标红——定位「某设备落后/没推上去」 */
function countAnns(arr) {
  // 返回 {verse:[总数,带笔记数], lr:…, book:…, morning:…, topic:…}
  const agg = { verse: [0, 0], lr: [0, 0], book: [0, 0], morning: [0, 0], topic: [0, 0] };
  for (const a of arr || []) {
    const t = agg[a.type]; if (!t) continue;
    t[0]++; if (a.note) t[1]++;
  }
  return agg;
}
function countBigNotes(val) {
  // 4 个笔记 dict 的 live 条目合计
  let n = 0;
  for (const v of Object.values(val || {})) if (v && !v._del) n++;
  return n;
}
async function openSyncCompareModal() {
  if (!syncActive()) { showToast('未启用云同步', 'off'); return; }
  openPopup('数据对比（本机 ↔ 云端）', `
    <div class="sync-cmp" id="syncCmpBody"><div class="fb-hint">读取中…</div></div>
    <div class="fb-hint">两边均不含已删除条目。数字不一致 = 该类数据有一端没同步上。</div>
  `);
  const localAnn = countAnns(Sync.stripDeleted(getRaw(LS_ANNOTATIONS) || []));
  const BIG_KEYS = [LS_CHAPTER_NOTES, LS_LR_NOTES, LS_BOOK_NOTES, LS_MORNING_NOTES, LS_TOPIC_NOTES];
  const localBig = BIG_KEYS.reduce((s, k) => s + countBigNotes(getRaw(k) || {}), 0);
  const stats = await Sync.getServerStats();
  const body = $('syncCmpBody');
  if (!body) return;   // 弹窗已被关闭
  if (!stats || !stats.annotations) {
    body.innerHTML = '<div class="fb-hint">云端数据读取失败，请检查网络。</div>';
    return;
  }
  const sAnn = stats.annotations.types || { verse: [0, 0], lr: [0, 0], book: [0, 0], morning: [0, 0], topic: [0, 0] };
  const sBig = BIG_KEYS.reduce((s, k) => {
    const kind = k.replace('bible-study.', '');
    return s + (stats[kind] ? stats[kind].live : 0);
  }, 0);
  const MODULES = [['verse', '读经标注'], ['lr', '生命读经标注'], ['book', '书报标注'], ['morning', '听抄标注'], ['topic', '专题标注']];
  const fmt = (t) => `${t[0]}（笔记 ${t[1]}）`;
  const conflicts = (Sync.getConflicts ? Sync.getConflicts() : []).length;
  body.innerHTML = `
    <div class="sync-cmp-head"><span></span><span>本机</span><span>云端</span></div>
    ${MODULES.map(([type, label]) => {
      const l = localAnn[type] || [0, 0], r = sAnn[type] || [0, 0];   // 服务端旧库的 types 可能缺 topic 键
      const diff = l[0] !== r[0] || l[1] !== r[1];
      return `<div class="sync-cmp-row${diff ? ' diff' : ''}">
        <span class="sync-cmp-label">${label}</span>
        <span>${fmt(l)}</span><span>${fmt(r)}</span>
      </div>`;
    }).join('')}
    <div class="sync-cmp-row${localBig !== sBig ? ' diff' : ''}">
      <span class="sync-cmp-label">大段笔记</span>
      <span>${localBig}</span><span>${sBig}</span>
    </div>
    ${conflicts ? `<div class="fb-hint">⚠️ 本地有 ${conflicts} 条冲突备份（两侧同时被编辑过的条目，胜者已生效，败者在此留档）。</div>` : ''}`;
}

// 同步状态文案（设置弹窗「同步状态」行 + 冷启动 toast 共用）
function syncStatusInfo() {
  if (!syncActive()) return { text: '未启用云同步', cls: 'off' };
  const st = Sync.getStatus ? Sync.getStatus() : {};
  const pend = Sync.getPending().length;
  if (st.lastError) return { text: `最近同步失败 · ${pend} 条待推`, cls: 'offline' };
  if (pend > 0) return { text: `有 ${pend} 条待同步`, cls: 'pending' };
  if (Sync.isRemoteOk()) {
    return { text: st.lastSuccess ? `已同步 · ${fmtTime(st.lastSuccess)}` : '已同步到云端', cls: 'on' };
  }
  return { text: '离线，改动保存在本地', cls: 'offline' };
}

function updateSyncStatus() {
  const el = $('setSyncStatusVal');
  if (!el) return;
  const info = syncStatusInfo();
  el.textContent = info.text;
  el.className = `settings-value sync-val ${info.cls}`;
}

// 冷启动同步状态提示（sessionStorage 控制：每个新会话只弹一次；未启用云同步不打扰）
function showStartupSyncToast() {
  if (typeof sessionStorage === 'undefined' || sessionStorage.getItem('bible-study.syncToastShown')) return;
  sessionStorage.setItem('bible-study.syncToastShown', '1');
  if (!syncActive()) return;
  const info = syncStatusInfo();
  showToast(info.text, info.cls);
}

/* ============ 调试模式（PageSpy）============ */
// 设置弹窗底部版本号连点 5 次（3 秒内）切换。默认关闭，按需动态加载 PageSpy SDK
// （由 pagespy.duoban.xyz 服务端自托管），数据远传 PC 面板可复制。
// vConsole 已移除（PageSpy 的 Network/Console 覆盖其全部功能）
let _dbgClicks = 0, _dbgClickTimer = null;
function loadPageSpy() {
  if (window._pageSpy || window.PageSpy) {
    if (!window._pageSpy && window.PageSpy) {
      try {
        window._pageSpy = new window.PageSpy({
          api: PAGE_SPY_API, project: 'bible-study',
          title: '读经 · ' + (window.Capacitor && window.Capacitor.isNativePlatform() ? 'APK' : 'Web'),
        });
      } catch (e) {}
    }
    return;
  }
  if (document.querySelector('script[data-pagespy]')) return;   // 正在加载，防重复注入
  const s = document.createElement('script');
  s.src = 'https://' + PAGE_SPY_API + '/page-spy/index.min.js';
  s.crossOrigin = 'anonymous';
  s.dataset.pagespy = '1';
  s.onload = () => {
    try {
      window._pageSpy = new window.PageSpy({
        api: PAGE_SPY_API, project: 'bible-study',
        title: '读经 · ' + (window.Capacitor && window.Capacitor.isNativePlatform() ? 'APK' : 'Web'),
      });
    } catch (e) {}
  };
  document.head.appendChild(s);
}
function unloadPageSpy() {
  if (window._pageSpy) {
    try { window._pageSpy.abort(); } catch (e) {}
    window._pageSpy = null;
  }
}
function toggleDebugMode() {
  const on = localStorage.getItem(LS_VCONSOLE) === '1';
  if (on) {
    localStorage.removeItem(LS_VCONSOLE);
    unloadPageSpy();
    showToast('调试模式已关闭', 'off');
  } else {
    localStorage.setItem(LS_VCONSOLE, '1');
    loadPageSpy();
    showToast('调试模式已开启——用完再次连点版本号关闭', 'on');
  }
}
function initDebugMode() {
  if (localStorage.getItem(LS_VCONSOLE) === '1') loadPageSpy();
}

/* ============ 阅读排版（Aa 面板）：字号 / 行距 ============ */
// 纯本地偏好（与 viewMode/studyWidth 同类），不入云同步。通过 :root 上的
// --reading-scale / --reading-lh 驱动，style.css 各正文元素以 calc(基准px * scale) 消费。
// 取值约束常量 TYPO_DEFAULTS / TYPO_RANGE / TYPO_STEP / TYPO_BASE_FS 见文件顶部常量区。

// 读入值归一：越界钳制到边界（步进越界时停在上下限，不能跳回默认），非数字/缺失回退默认
function normalizeTypo(v) {
  const out = { ...TYPO_DEFAULTS };
  out.font = (v && v.font === 'serif') ? 'serif' : 'sans';   /* 评审 F9 */
  ['scale', 'lh'].forEach((k) => {
    const n = v ? v[k] : undefined;
    const [lo, hi] = TYPO_RANGE[k];
    // 只认真正的 number：Number(null) === 0 是有限数，若按 isFinite 判断会把「无存储」误当成
    // 合法值 0 再钳到下限——首次安装的用户会直接拿到最小字号
    out[k] = typeof n === 'number' && Number.isFinite(n)
      ? Math.min(hi, Math.max(lo, n))
      : TYPO_DEFAULTS[k];
  });
  return out;
}

function applyTypography() {
  const root = document.documentElement.style;
  root.setProperty('--reading-scale', String(state.typography.scale));
  root.setProperty('--reading-font', state.typography.font === 'serif' ? '"Noto Serif SC","Source Han Serif SC","Songti SC",SimSun,serif' : 'inherit');
  root.setProperty('--reading-lh', String(state.typography.lh));
}

// 面板上的「18px · 1.00×」按当前模块基准换算（切模块时同步刷新）
function typoFsLabel() {
  const base = TYPO_BASE_FS[state.activeModule] || TYPO_BASE_FS.bible;
  return `${Math.round(base * state.typography.scale)}px · ${state.typography.scale.toFixed(2)}×`;
}

function syncTypoUI() {
  const fs = $('fsRange'), lh = $('lhRange');
  if (!fs || !lh) return;
  fs.value = Math.round(state.typography.scale * 100);
  lh.value = Math.round(state.typography.lh * 100);
  $('fsVal').textContent = typoFsLabel();
  $('lhVal').textContent = state.typography.lh.toFixed(2);
  const serif = state.typography.font === 'serif';
  const fsSans = $('fontSans'), fsSerif = $('fontSerif');
  if (fsSans && fsSerif) {
    fsSans.classList.toggle('on', !serif);
    fsSerif.classList.toggle('on', serif);
    fsSans.setAttribute('aria-pressed', String(!serif));
    fsSerif.setAttribute('aria-pressed', String(serif));
  }
}

function setTypography(patch) {
  state.typography = normalizeTypo({ ...state.typography, ...patch });
  applyTypography();
  save(LS_TYPO, state.typography);
  syncTypoUI();
}

function stepTypography(key, delta) {
  setTypography({ [key]: +(state.typography[key] + delta).toFixed(2) });
}

function openTypoModal() {
  const m = $('typoModal');
  if (!m || !m.hidden) return;
  m.hidden = false;
  $('typographyBtn').classList.add('active');
  lockScroll(true);
  syncTypoUI();
}

function closeTypoModal() {
  const m = $('typoModal');
  if (!m || m.hidden) return;
  m.hidden = true;
  $('typographyBtn').classList.remove('active');
  lockScroll(false);
}

function resetTypography() {
  setTypography({ ...TYPO_DEFAULTS });
  showToast('已恢复默认排版');
}

/* ============ 设置菜单 ============ */
let _manifestVersion = null;

function loadAppVersion() {
  if (_manifestVersion !== null) return Promise.resolve(_manifestVersion);
  return fetchJSON('manifest.json')
    .then(m => { _manifestVersion = m.version || '1.0.0'; return _manifestVersion; })
    .catch(() => { _manifestVersion = '1.0.0'; return _manifestVersion; });
}

function openSettingsModal() {
  const enabled = syncActive();
  const uid = state.account ? state.account.uid : '';
  openPopup('设置', `
    <div class="settings-wrap">
      <div class="settings-card">
        <div class="settings-group">同步</div>
        <div class="settings-row" id="setSync">
          <span class="settings-label">云同步</span>
          <span class="settings-badge ${enabled ? 'on' : 'off'}">${enabled ? `已启用 ${escapeHtml(uid)}` : '未启用'}</span>
        </div>
        <div class="settings-row" id="setSyncStatus">
          <span class="settings-label">同步状态</span>
          <span class="settings-value sync-val" id="setSyncStatusVal">…</span>
        </div>
        ${enabled ? `
        <div class="settings-row" id="setSyncNow">
          <span class="settings-label">立即同步</span>
          <span class="settings-value" id="setSyncNowVal">拉取并推送</span>
        </div>
        <div class="settings-row" id="setSyncCompare">
          <span class="settings-label">数据对比</span>
          <span class="settings-arrow">›</span>
        </div>` : ''}
      </div>
      <div class="settings-card">
        <div class="settings-group">阅读</div>
        <div class="settings-row" id="setHideMarks">
          <span class="settings-label">隐藏注号</span>
          <span class="switch${state.hideMarks ? ' on' : ''}"></span>
        </div>
        <div class="settings-row" id="setViewMode">
          <span class="settings-label">视图模式</span>
          <span class="settings-value">${VIEW_MODE_LABELS[state.viewMode] || '双页'}</span>
        </div>
        <div class="settings-row" id="setTheme">
          <span class="settings-label">阅读主题</span>
          <span class="settings-value">${THEMES[currentTheme()] || '经典'}</span>
        </div>
      </div>
      <div class="settings-card">
        <div class="settings-group">其他</div>
        <div class="settings-row" id="setHelp">
          <span class="settings-label">使用帮助</span>
          <span class="settings-arrow">›</span>
        </div>
        <div class="settings-row" id="setOffline">
          <span class="settings-label">离线数据</span>
          <span class="settings-value" id="setOfflineVal">${offlineHomeSub()}</span>
        </div>
        <div class="settings-row" id="setUpdate">
          <span class="settings-label">检查更新</span>
          <span class="settings-value" id="setUpdateVal">${_updateInfo ? (_updateInfo.hasUpdate ? `新版本 v${_updateInfo.latest.version}` : '已是最新') : '检查更新'}</span>
        </div>
        <div class="settings-row" id="setFeedback">
          <span class="settings-label">反馈</span>
          <span class="settings-arrow">›</span>
        </div>
      </div>
      <div class="settings-footer" id="setAbout">读经 v${_manifestVersion !== null ? _manifestVersion : '…'}</div>
    </div>
  `, { returnFocus: $('settingsBtn'), firstFocus: '.settings-row[role="button"]' });
  // 设置行是自定义交互控件：补齐键盘可达与按钮语义，事件仍由 document 委托统一处理。
  $('popupBody').querySelectorAll('.settings-row').forEach((row) => {
    if (row.id === 'setSyncStatus') return;   // 纯状态展示，不伪装成可操作控件
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
  });
  const marksRow = $('setHideMarks');
  if (marksRow) marksRow.setAttribute('aria-pressed', String(state.hideMarks));
  focusPopupFirst('.settings-row[role="button"]');
  // 行点击走 document 委托（onSettingsRow），弹窗栈返回恢复 innerHTML 后监听不丢失
  updateSyncStatus();   // 填充「同步状态」行（Sync.onStatus 已绑定实时更新）
  loadAppVersion().then(v => {
    const el = $('setAbout');
    if (el) el.textContent = `读经 v${v}`;
  });
}

// 设置行点击（事件委托：doc 级监听，兼容弹窗栈返回后的 innerHTML 恢复）
function onSettingsRow(e) {
  const row = e.target.closest('.settings-row');
  if (!row) return;
  const id = row.id;
  if (id === 'setSync') {
    openSyncModal();
  } else if (id === 'setHideMarks') {
    state.hideMarks = !state.hideMarks;
    applyHideMarks();
    save(LS_HIDE_MARKS, state.hideMarks);
    row.setAttribute('aria-pressed', String(state.hideMarks));
    const sw = row.querySelector('.switch');
    if (sw) sw.classList.toggle('on', state.hideMarks);
  } else if (id === 'setViewMode') {
    state.studyFull = false;
    const order = ['default', 'stacked', 'full'];
    const i = order.indexOf(state.viewMode);
    state.viewMode = order[(i + 1) % order.length];
    applyLayout();
    save(LS_VIEW_MODE, state.viewMode);
    const v = row.querySelector('.settings-value');
    if (v) v.textContent = VIEW_MODE_LABELS[state.viewMode] || '双页';
  } else if (id === 'setTheme') {
    openThemePicker();
  } else if (id === 'setSyncNow') {
    manualSyncNow();
  } else if (id === 'setSyncCompare') {
    openSyncCompareModal();
  } else if (id === 'setFeedback') {
    openFeedbackModal();
  } else if (id === 'setHelp') {
    openHelpPopup();
  } else if (id === 'setUpdate') {
    openUpdateModal();
  } else if (id === 'setOffline') {
    closePopupAll();
    openOfflinePage();
  }
}

/* ============ 云同步设置 ============ */
function openSyncModal() {
  const enabled = syncActive();
  const uid = state.account ? state.account.uid : '';
  openPopup('云同步', `
    <div class="fb-hint">标注与笔记跨设备同步。未启用时本设备完全本地保存。</div>
    <div class="sync-row"><span>状态</span><b class="${enabled ? 'sync-st-on' : 'sync-st-off'}">${enabled ? `已启用（${escapeHtml(uid)}）` : '未启用（纯本地）'}</b></div>
    ${enabled ? `
    <div class="fb-actions">
      <span id="fbMsg" class="fb-msg"></span>
      <button class="popup-btn" id="syncDisable">停用同步</button>
    </div>
    <div class="sync-danger">
      <div class="sync-danger-title">强制覆盖（多设备数据冲突时用）</div>
      <div class="fb-actions">
        <button class="popup-btn" id="syncForcePull">以云端为准覆盖本机</button>
        <button class="popup-btn" id="syncForcePush">以本机为准上传</button>
      </div>
    </div>`
    : `
    <div class="fb-hint">输入账号密码启用本设备同步（账号由管理员开通）。</div>
    <input id="syncUser" class="fb-input" placeholder="账号名" autocomplete="username" spellcheck="false">
    <input id="syncPass" class="fb-input" type="password" placeholder="密码" autocomplete="current-password">
    <div class="fb-actions">
      <span id="fbMsg" class="fb-msg"></span>
      <button class="popup-btn primary" id="syncLogin">登录并启用</button>
    </div>
    <details style="margin-top:10px"><summary class="fb-hint" style="cursor:pointer">没有账号？用授权码启用 ›</summary>
      <div class="fb-hint" style="margin-top:6px">输入授权码启用本设备同步（向管理员申请）。</div>
      <input id="syncCode" class="fb-input" placeholder="8 位授权码" autocomplete="off" spellcheck="false">
      <div class="fb-actions">
        <span id="fbMsgCode" class="fb-msg"></span>
        <button class="popup-btn" id="syncEnable">授权码启用</button>
      </div>
    </details>`}
  `);
  const en = $('syncEnable');
  if (en) en.addEventListener('click', claimAndEnable);
  const lg = $('syncLogin');
  if (lg) lg.addEventListener('click', loginAndEnable);
  // 密码框回车直接登录
  const sp = $('syncPass');
  if (sp) sp.addEventListener('keydown', (e) => { if (e.key === 'Enter') loginAndEnable(); });
  const dis = $('syncDisable');
  if (dis) dis.addEventListener('click', () => {
    state.account = null;
    localStorage.removeItem(LS_ACCOUNT);
    closePopupAll();
    updateSyncStatus();
  });
  const fp = $('syncForcePush');
  if (fp) fp.addEventListener('click', () => {
    confirmDialog('以本机为准上传', '将把本机全部标注与笔记直接上传并覆盖云端（跳过合并），其他设备上更新的改动会被覆盖。确定继续？', async () => {
      fp.disabled = true;
      const r = await Sync.forcePushAll(Object.fromEntries(SYNC_KEYS.map((k) => [k, () => getRaw(k)])));
      showToast(`已上传 ${r.pushed} 项${r.failed ? `，${r.failed} 项失败` : ''}`, r.failed ? 'offline' : 'on');
      updateSyncStatus();
      openSyncModal();   // 重开刷新按钮态
    }, '覆盖上传');
  });
  const fl = $('syncForcePull');
  if (fl) fl.addEventListener('click', () => {
    confirmDialog('以云端为准覆盖本机', '将用云端数据直接覆盖本机全部标注与笔记，本机未同步的改动会丢失。确定继续？', async () => {
      fl.disabled = true;
      const r = await Sync.forcePullAll(SYNC_KEYS);
      applySyncedState();
      showToast(`已下载 ${r.pulled} 项${r.failed ? `，${r.failed} 项失败` : ''}`, r.failed ? 'offline' : 'on');
      updateSyncStatus();
      openSyncModal();
    }, '覆盖本机');
  });
}

// 账密登录（2026-10-11）：POST /api/account/login → {uid, token}；与 claim 同路径建设备
async function loginAndEnable() {
  const btn = $('syncLogin');
  const msg = $('fbMsg');
  if (btn.disabled) return;   // 在途防重入：密码框回车监听不受按钮 disabled 保护，连按会并发打请求消耗限流配额
  const username = ($('syncUser').value || '').trim().toLowerCase();
  const password = $('syncPass').value || '';
  if (!username || !password) { msg.textContent = '请输入账号名与密码'; return; }
  btn.disabled = true;
  msg.textContent = '登录中…';
  try {
    const res = await fetch(`${FEEDBACK_API}/api/account/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      const err = data && data.error;
      msg.textContent = err === 'invalid_credentials' ? '账号名或密码不正确'
        : err === 'rate_limited' ? '尝试太频繁，请稍后再试'
        : '登录失败，请稍后再试';
      btn.disabled = false;
      return;
    }
    const data = await res.json();
    state.account = { uid: data.account.uid, token: data.device.token };
    save(LS_ACCOUNT, state.account);
    closePopupAll();
    updateSyncStatus();
    syncFromRemote();  // 启用后立即拉取云端数据
  } catch {
    msg.textContent = '网络错误，请稍后再试';
    btn.disabled = false;
  }
}

// 授权码兑换（RFC 8628 简化版）：POST /api/account/claim → {uid, token}
async function claimAndEnable() {
  const btn = $('syncEnable');
  const msg = $('fbMsgCode') || $('fbMsg');
  const code = ($('syncCode').value || '').trim().toUpperCase();
  if (!code) { msg.textContent = '请输入授权码'; return; }
  btn.disabled = true;
  msg.textContent = '验证中…';
  try {
    const res = await fetch(`${FEEDBACK_API}/api/account/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      const err = data && data.error;
      msg.textContent = err === 'used_code' ? '授权码已被使用'
        : err === 'expired_code' ? '授权码已过期，请向管理员申请新码'
        : err === 'rate_limited' ? '尝试太频繁，请稍后再试'
        : err === 'invalid_code' ? '授权码无效'
        : '启用失败，请稍后再试';
      btn.disabled = false;
      return;
    }
    const data = await res.json();
    state.account = { uid: data.account.uid, token: data.device.token };
    save(LS_ACCOUNT, state.account);
    closePopupAll();
    updateSyncStatus();
    syncFromRemote();  // 启用后立即拉取云端数据
  } catch {
    msg.textContent = '网络错误，请稍后再试';
    btn.disabled = false;
  }
}

function applyHideMarks() {
  document.body.classList.toggle('hide-marks', state.hideMarks);
  const label = state.hideMarks ? '显示注号' : '隐藏注号';
  $('hideMarksBtn').textContent = label;
  $('hideMarksBtn').classList.toggle('active', state.hideMarks);
}

const VIEW_MODE_LABELS = { default: '双页', stacked: '上下', full: '全屏' };

function applyLayout() {
  const layout = document.querySelector('.layout');
  layout.classList.toggle('view-stacked', state.viewMode === 'stacked');
  layout.classList.toggle('view-full', state.viewMode === 'full');
  layout.classList.toggle('study-full', state.studyFull);
  layout.style.setProperty('--study-w', state.studyWidth + 'px');
  $('viewModeBtn').textContent = VIEW_MODE_LABELS[state.viewMode] || '双页';
  $('viewModeBtn').classList.toggle('active', state.viewMode !== 'default');
  $('studyFullBtn').classList.toggle('active', state.studyFull);
}

function bindResize() {
  const handle = $('resizeHandle');
  // 同时支持鼠标与触摸（APK WebView 只有 pointer 事件）
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = state.studyWidth;
    handle.classList.add('dragging');
    const onMove = (ev) => {
      const newW = Math.min(720, Math.max(260, startW + (startX - ev.clientX)));
      state.studyWidth = newW;
      document.querySelector('.layout').style.setProperty('--study-w', newW + 'px');
    };
    const onUp = () => {
      handle.classList.remove('dragging');
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      save(LS_STUDY_WIDTH, state.studyWidth);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  });
}

/* 维护 --app-h：用真实 WebView 高度（visualViewport 优先），
   随键盘弹出 / 窗口缩放 / 旋转实时更新，替代不响应的 100vh */
function syncAppHeight() {
  const h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
  document.documentElement.style.setProperty('--app-h', h + 'px');
}
function bindViewport() {
  syncAppHeight();
  window.addEventListener('resize', syncAppHeight);
  window.addEventListener('orientationchange', syncAppHeight);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncAppHeight);
    window.visualViewport.addEventListener('scroll', syncAppHeight);
  }
}

const $ = (id) => document.getElementById(id);

/* ============ 离线数据包装配（offline.js） ============
   把运行数据按包下载到本机（web = Cache Storage；APK = 原生目录），之后 fetch('data/...')
   若命中已装包就直接读本机副本（经 __rawFetch 跳过拦截，防递归），断网也能读。
   未装包时一切照旧回源；装了的包永远优先（装了就用本机副本，不每次回源）。 */
const OFFLINE_MANIFEST_URL = 'data/offline.json';
let _rawFetch = typeof fetch === 'function' ? fetch.bind(window) : null;
let _offlineReady = Promise.resolve();   // initOffline 的元数据加载 Promise（拦截器等它 resolve）
function offlineFetchWrapper() {
  if (!_rawFetch) return;
  if (window.__offlineFetchWrapped) return;
  window.__offlineFetchWrapped = true;
  window.fetch = function (input, init) {
    const url = (typeof input === 'string') ? input : (input && input.url) || '';
    const off = state.offline;
    if (off && off.backend && !/offline\.json/.test(String(url))) {
      // 只拦截同源 data/ 请求（跨域同步 API 等一律放行）；离线清单本身永远走网络
      // 用 URL 解析判断同源（支持相对路径、/data/..、同源绝对 URL，生产域名也可）
      let u = String(url), sameOrigin = true;
      try {
        const parsed = new URL(u, location.href);
        sameOrigin = parsed.origin === location.origin;
        u = parsed.pathname;
      } catch (e) { sameOrigin = false; }
      if (sameOrigin && /^\/?data\//.test(u.replace(/^\/+/, ''))) {
        // 已解码（mem 命中）先同步返回，省一次微任务；否则走异步解压路径
        const syncRes = off.fetchOfflineSync ? off.fetchOfflineSync(u) : null;
        if (syncRes) return Promise.resolve(syncRes);
        const hit = off.fetchOffline(u);
        if (hit) {
          return Promise.resolve(hit).then((res) => {
            if (res) return res;
            return _rawFetch(input, init);
          }, () => _rawFetch(input, init));   // 离线解码异常 → 回退网络（断网时再报到加载失败）
        }
      }
    }
    return _rawFetch(input, init);
  };
}
function initOffline() {
  if (state.offline) return _offlineReady;
  const BO = window.BibleOffline;
  if (!BO) return Promise.resolve(null);
  const native = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.OfflineStore) || null;
  try {
    // 没有原生 OfflineStore 插件（旧 APK）→ 退回 web 后端（WebView Cache Storage 也可用）。
    // APK WebView 的 origin 是 https://localhost，data/offline/*.gz 并不在 APK 内置资源里
    // （APK 只带 offline.json 清单）→ 下载 URL 必须指到远程生产站点（同 shareUrl 的站点选择：
    // 本地预览/生产 pages.dev 用当前 origin；APK 用 SHARE_SITE 生产域名）。
    const offlineBase = (() => {
      try {
        if (native && location.protocol === 'https:' && location.hostname === 'localhost') {
          // APK WebView：用远程站点（相对路径会被 WebView 解析成 https://localhost/... → 404）
          return SHARE_SITE + 'data/';
        }
      } catch (e) { /* 忽略 */ }
      return 'data/';
    })();
    state.offline = BO.makeOffline({ backend: native ? 'apk' : 'web', native, base: offlineBase });
  } catch (e) {
    state.offline = null;
    return Promise.resolve(null);
  }
  // 解压器注入：原生侧用 OfflineStore.gunzip（WebView 的 DecompressionStream 视内核版本）；
  // 浏览器有 DecompressionStream，走内置路径（gunzipText 先看注入、再回落到内置）
  if (native && typeof native.gunzip === 'function') {
    state.offline.setDegzip((b64) => native.gunzip({ data: b64 }));
  }
  offlineFetchWrapper();
  // 元数据加载（已装包清单）完成前，fetch 拦截会看到 inited=false → 一律回源，不会读错
  _offlineReady = state.offline.init().catch(() => null);
  return _offlineReady;
}


/* ============ 离线数据包：URL 映射 + 读取 ============
   离线包里每个原始数据文件 data/<rel> 对应 data/offline/<rel>.gz（build-offline.py 生成）。
   ensure* 拉数据时先问 state.offline 有没有这一份：有就 fetch data/offline/<rel>.gz
   （走 fetch 拦截 → 解压读本机副本；没装包时 fetch 打回原有网络请求，行为完全不变）。
   ★ 不要改 ensure* 里的 url 常量：拦截层按原 url 判断命中，改路径反而让离线副本找不到。 */
function offlineUrlOf(url) {
  if (!state.offline) return null;
  let raw = String(url || '');
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (typeof location !== 'undefined' && u.origin !== location.origin) return null;
      raw = u.pathname.replace(/^\/+/, '');
    } catch (e) { return null; }
  }
  raw = raw.replace(/^\.?\//, '');
  if (!raw.startsWith('data/')) return null;
  const rel = raw.slice(5);
  if (rel.startsWith('offline/')) return null;   // 已是离线副本路径
  return 'data/offline/' + rel + '.gz';
}
// 装了包就改走离线副本路径，否则原样返回（未装包 = 纯在线，一字不改）
function withOfflineUrl(url) {
  if (!state.offline) return url;
  const off = offlineUrlOf(url);
  if (!off) return url;
  // 装了对应离线包？（isOfflinePath 按元数据同步判断：装没装）
  try { if (state.offline.isOfflinePath(off)) return off; } catch (e) { /* 忽略 */ }
  return url;
}

/* ============ 数据加载 ============ */
async function fetchJSON(url, timeoutMs = 25000) {
  url = withOfflineUrl(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`加载失败 ${url}: ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/* 流式读取响应体并解析 JSON；onChunk 每块回调（字节累计由调用方管）。
   无流式读取支持（极旧 WebView）退回整体 json()；CF SPA fallback 的 HTML 会在 json() 解析失败按加载错误处理 */
async function streamBodyJSON(r, onChunk) {
  if (!r.body || !r.body.getReader) {
    const j = await r.json();
    if (onChunk) onChunk(0);
    return j;
  }
  const reader = r.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    if (onChunk) onChunk(value.length);
  }
  return await new Response(new Blob(chunks)).json();
}

/* 大数据文件（书报辑/生命读经卷/听抄期，MB 级）单文件加载：不设总超时，30s 空闲看门狗——
   慢网下载 46s 也会被旧 25s 总超时误杀成「加载失败」（2026-10-10 HAR 实录 ni-1.json 7MB 慢网超时） */
async function fetchJSONStall(url, idleTimeoutMs = 30000) {
  url = withOfflineUrl(url);
  const ctrl = new AbortController();
  let idleTimer = setTimeout(() => ctrl.abort(), idleTimeoutMs);
  const bump = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => ctrl.abort(), idleTimeoutMs); };
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`加载失败 ${url}: ${r.status}`);
    return await streamBodyJSON(r, bump);
  } finally {
    clearTimeout(idleTimer);
  }
}

/* 启动数据批量加载（首屏进度显示用）：
   多文件并发流式读取，按 Content-Length 聚合字节级总进度；
   不设总超时（跨境慢网 2.94MB 可能远超旧 25s），30s 空闲看门狗——只要有字节进来就续命，
   真正断流才 abort（进度条在转，用户不会误判死机） */
async function fetchJSONBatchProgress(files, onProgress, idleTimeoutMs = 30000) {
  const ctrl = new AbortController();
  let idleTimer = setTimeout(() => ctrl.abort(), idleTimeoutMs);
  const bump = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => ctrl.abort(), idleTimeoutMs); };
  const stats = files.map(() => ({ len: 0, got: 0 }));
  let totalLen = 0, lenKnown = true, finished = 0;
  const report = () => {
    if (!lenKnown) { onProgress(0, stats.reduce((s, x) => s + x.got, 0), files.length, finished); return; }
    onProgress(totalLen, stats.reduce((s, x) => s + x.got, 0), files.length, finished);
  };
  async function readOne(i) {
    const u = withOfflineUrl(files[i].url);
    const r = await fetch(u, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`加载失败 ${files[i].url}: ${r.status}`);
    stats[i].len = +r.headers.get('Content-Length') || 0;
    if (!stats[i].len) lenKnown = false; else totalLen += stats[i].len;
    const j = await streamBodyJSON(r, (n) => {
      if (n) { stats[i].got += n; bump(); }
      else { stats[i].got = stats[i].len; bump(); }   // 无流式退回：一次性计满
      report();
    });
    finished++; report();
    return j;
  }
  try {
    return await Promise.all(files.map(async (f, i) => {
      try {
        return await readOne(i);
      } catch (e) {
        if (f.optional) { finished++; report(); return null; }   // 生命读经缺失卷容忍（selectChapter 兜底），不拖垮整体启动
        throw e;
      }
    }));
  } finally {
    clearTimeout(idleTimer);
  }
}

// 首屏 splash 控制：静态 HTML 已含兜底经节，JS 拉到 verses.json 后替换随机节，启动数据就绪后隐藏
function splashSetVerse(v) {
  const el = $('splashVerse'), ref = $('splashVerseRef');
  if (el && v && v.text) el.textContent = v.text;
  if (ref && v && v.ref) ref.textContent = v.ref;
}
// splash 进度：total=0 表示总长未知（无 Content-Length），显示已收 MB
function splashSetProgress(total, got, fileCount, finished) {
  const bar = $('splashProgressFill'), txt = $('splashProgressText');
  if (!bar || !txt) return;
  if (total > 0) {
    bar.style.width = Math.min(99, Math.floor(got / total * 100)) + '%';
    txt.textContent = `正在准备经文数据 ${Math.min(99, Math.floor(got / total * 100))}%`;
  } else {
    txt.textContent = finished >= fileCount ? '正在准备经文数据…' : `正在准备经文数据 ${(got / 1048576).toFixed(1)}MB`;
  }
}
function splashHide() {
  const s = $('splash');
  if (s) s.classList.add('hidden');
  armGlobalNoticeTimer();   // 启动遮罩期间不计时，防止慢网 splash 超过 15s 时公告未展示就被记为已读
}

// 启动关键数据（books.json）加载失败：splash 上显示错误提示 + 重试按钮
function splashShowError(retryFn) {
  const s = $('splash');
  if (!s) return;
  const spin = s.querySelector('.splash-spinner');
  if (spin) spin.style.display = 'none';
  const prog = s.querySelector('.splash-progress');
  if (prog) prog.style.display = 'none';
  const pt = s.querySelector('.splash-progress-text');
  if (pt) pt.style.display = 'none';
  let err = s.querySelector('.splash-error');
  if (!err) {
    err = document.createElement('div');
    err.className = 'splash-error';
    s.appendChild(err);
  }
  err.innerHTML = '';
  const label = document.createElement('div');
  label.textContent = '数据加载失败，请检查网络后重试';
  const btn = document.createElement('button');
  btn.className = 'splash-retry-btn';
  btn.textContent = '重试';
  btn.addEventListener('click', retryFn);
  err.appendChild(label);
  err.appendChild(btn);
}

// 重试时恢复 splash 的加载态（spinner/进度条被 splashShowError 隐藏过）
function splashRestoreLoading() {
  const s = $('splash');
  if (!s) return;
  s.querySelector('.splash-error')?.remove();
  for (const sel of ['.splash-spinner', '.splash-progress', '.splash-progress-text']) {
    const el = s.querySelector(sel);
    if (el) el.style.removeProperty('display');
  }
  splashSetProgress(0, 0, 0, 0);
}

// 模块数据加载指示（ensure* 未缓存时占位；渲染完成后被内容替换）
function showLoadingHint(container, text) {
  if (!container) return;
  container.innerHTML = `<div class="loading-hint"><span class="loading-spin"></span>${escapeHtml(text)}</div>`;
}
function showLoadingError(container, msg, retryFn) {
  if (!container) return;
  const div = document.createElement('div');
  div.className = 'loading-error';
  const label = document.createElement('span');
  label.textContent = (msg || '加载失败');
  const btn = document.createElement('button');
  btn.className = 'popup-btn primary';
  btn.textContent = '重试';
  btn.addEventListener('click', retryFn);
  div.appendChild(label);
  div.appendChild(btn);
  container.innerHTML = '';
  container.appendChild(div);
}

async function init() {
  // 离线数据包装配（offline.js）：必须在任何数据请求前完成，命中已装包即读本机副本
  let offlineOk = false;
  try { offlineOk = !!(await initOffline()); } catch (e) { offlineOk = false; }   // 离线不可用（无 Cache Storage / 隐私模式）：保持在线，不阻断启动
  // 标记：离线包元数据已就绪（离线冷启动兜底用它判断「装了哪些包」）；只有 init 真正成功才算
  window.__offlineInited = offlineOk;
  state.offlineReady = offlineOk;
  // 首屏：splash 已由 HTML 静态显示（app.js 加载前即可见），这里并行拉取经节与书卷目录
  // 关键数据加载失败：splash 显示错误+重试（不静默挂死；重试整个 init——失败发生在任何绑定之前，可安全重入）
  let booksData, versesData;
  try {
    const versesP = fetchJSON('data/verses.json').catch(() => null);
    [booksData, versesData] = await Promise.all([
      fetchJSON('data/books.json'),
      versesP,
    ]);
  } catch (e) {
    splashShowError(() => init());
    return;
  }
  if (versesData && versesData.length) splashSetVerse(versesData[Math.floor(Math.random() * versesData.length)]);
  state.books = booksData;
  state.books.forEach(b => state.bookIndexByIdx[b.acronym + b.index] = b);
  state.books.forEach(b => { REF_ALIASES[b.acronym] = b.acronym; });
  _refAliasesSorted = Object.keys(REF_ALIASES).sort((a, b) => b.length - a.length);
  _bareMentionRe = null;   // 别名表变了，裸书名大正则随之失效（buildBareMentionRegex 缓存见其定义处）
  applyHideMarks();
  applyLayout();
  applyTypography();   // 冷启动应用本机排版偏好（字号/行距）
  bindViewport();
  state.activeModule = 'bible';
  applyModuleBodyClass('bible');
  renderHome();
  showHome();   // 首页在 splash 之下先渲染好（数据就绪即放行、放行即可点）
  bindEvents();
  // 调试模式：上次会话开着 vConsole 则自动恢复（排障跨重启）
  initDebugMode();
  // 云同步：状态指示 + 后台拉取服务器数据
  if (Sync) Sync.onStatus(updateSyncStatus);
  updateSyncStatus();
  syncFromRemote();
  primeGlobalNotice();   // 已有缓存公告时提前顶栏轻提示，随后在线刷新公告列表
  // 冷启动同步状态 toast（延迟等 pullAll 出结果）
  setTimeout(showStartupSyncToast, 2500);
  // 启动数据（经文四件套 + 上次位置卷生命读经）首屏可见加载：splash 显示字节级进度，
  // 全部就绪才隐藏（首次访问跨境慢网 2.94MB 要数十秒，此前静默后台预取导致首页「看似
  // 就绪、点什么都要等」无任何指示——2026-10-10 iOS 用户反馈；二次访问 SW 缓存秒开不受影响）
  splashRestoreLoading();   // 兼容重试：清掉上次错误态、恢复进度条
  try {
    const last = load(LS_LAST, null);
    const target = (last && state.books.some(b => b.index === last.book)) ? last : { book: 1, chapter: 1 };
    const targetBook = state.books.find(b => b.index === target.book);
    // 离线包已下载当前卷经文时（bible:<缩写>），启动只读该卷四个 gz 小包，不再拉 9MB 四件套大文件
    // （ensureBibleData 内部同款判定；这里先预取它是因为 splash 按本段结果决定是否放行）
    let offBible = false;
    if (state.offline) {
      try { offBible = await ensureBibleBundleBook(targetBook.acronym); } catch (e) { offBible = false; }
    }
    const lrUrl = `data/lifereading/${encodeURIComponent(targetBook.acronym)}.json`;
    const lrOptional = { url: lrUrl, optional: true };   // 生命读经缺失卷按 optional 容忍，selectChapter 兜底
    const batchFiles = offBible ? [lrOptional]
      : [{ url: 'data/bible-text.json' }, { url: 'data/bible-notes.json' }, { url: 'data/bible-xrefs.json' }, { url: 'data/bible-outlines.json' }, lrOptional];
    let lrData;
    if (batchFiles.length === 1) {
      // 只剩生命读经一个可选文件：不要为它冒启动失败风险（可选项拉到哪算哪）
      try { lrData = await fetchJSONStall(lrUrl); } catch (e) { lrData = null; }
    } else {
      const res = await fetchJSONBatchProgress(batchFiles, splashSetProgress);
      if (offBible) { lrData = res[0]; } else {
        const [text, notes, xrefs, outlines, lr] = res;
        state.bibleText = text;
        state.bibleNotes = notes;
        state.bibleXrefs = xrefs;
        state.outlines = outlines;
        state.verseWholeLoaded = true;
        state.verseLoaded = null;
        lrData = lr;
      }
    }
    if (lrData) {
      lrData.bookIndex = targetBook.index;
      lrData.name = targetBook.name;
      state.lrVolumes[targetBook.index] = lrData;   // 预填卷缓存，selectChapter 懒加载直接命中
    }
    await selectBook(target.book, target.chapter);
  } catch (e) {
    // 离线兜底（2026-12-20）：断网 + 状态里已装了当前卷经文包 → 不报错，直接放行首页
    // （未下载的卷/模块进来时再由各自的 ensure 报「加载失败」并给重试）
    let recovered = false;
    if (window.__offlineInited && state.offline) {
      try {
        const last = load(LS_LAST, null);
        const tb = state.books.find(b => last && b.index === last.book) || state.books[0];
        // 必须真正解压并解析出当前卷经文（不能只看 hasPath：文件坏/读失败时放行会得到空白经文页）
        const ok = await ensureBibleBundleBook(tb.acronym);
        if (ok && state.bibleText && Object.keys(state.bibleText).some(k => k.startsWith(tb.acronym))) {
          state.currentBook = tb;
          state.currentChapter = Math.min((last && last.chapter) || 1, tb.chapters || 1);
          state.lifereading = state.lrVolumes[tb.index] || null;
          recovered = true;
        }
      } catch (e2) { /* 忽略 */ }
    }
    if (!recovered) {
      // P1-3（CR 2026-12-21）：断网 + 当前卷没下载 → 不能把用户卡死在 splash。
      // 只要离线子系统已初始化（装过包/有本地元数据），就放行首页与离线管理页：
      // 已下载的书报/生命读经/听抄都能进；未下载的经卷进去时由各 ensure 显示「加载失败 + 重试」。
      // 完全没离线包（纯网页首次断网）仍走原有错误+重试，保持旧行为不变。
      let offlineHasAny = false;
      try { offlineHasAny = !!(window.__offlineInited && state.offline && state.offline.entryCount() > 0); } catch (e2) { offlineHasAny = false; }
      if (offlineHasAny) {
        // 目标卷没包：清掉半成品状态，首页/离线页可进；点进读经时再按需显示加载失败
        if (state.bibleText && state.verseLoaded) { delete state.verseLoaded[targetBook === undefined ? '' : targetBook.acronym]; }
        recovered = true;   // 放行（跳过 splashShowError）
      }
    }
    if (!recovered) {
      // 经文数据加载失败：splash 显示错误+重试（首页已渲染在 splash 下，重试只重载数据与预渲染）
      splashShowError(() => init());
      return;
    }
  }
  splashHide();   // 启动数据全部就绪，放行首页
  initRoute();      // 深链：带 hash 冷启动直接就位（无 hash = 首页；非法 hash 净化回首页）
  initNativeBack(); // APK：接管 Android 返回键（仅原生生效，浏览器为 no-op）
  // 新手引导：首次进首页自动导 2 步（已完成/跳过即记 localStorage，不再打扰；
  // 设置 → 使用帮助 →「新手引导」可随时重看）。guide.js 缺失（旧版本缓存等）时静默跳过。
  try { if (typeof maybeAutoStartGuide === 'function') maybeAutoStartGuide(); } catch (e) {}
  // 启动后异步刷新公告，不阻塞首屏；结果未到时缓存优先。
  loadAnnouncements().catch(() => {});
  // 更新检查：APK 端启动 ~3s 静默检查（网页版跳过，避免打满 GitHub 配额）；详见 update.js
  scheduleUpdateCheck();
}

/* ============ 首页 + 合集块 ============ */
// 渲染合集块网格（COLLECTIONS 注册表数据驱动；sub 为动态副标题）
function renderHome() {
  const grid = $('homeGrid');
  if (!grid) return;
  grid.innerHTML = COLLECTIONS.map(c => `
    <div class="home-block" data-entry="${c.id}" role="button" tabindex="0">
      <div class="home-block-icon">${blockIconHtml(c.icon)}</div>
      <div class="home-block-title">${c.title}</div>
    </div>`).join('');
  renderHomeHistory();
}

// 首页「最近阅读」（反馈 #16）：取 LS_HISTORY 最近 HOME_HIST_MAX 条，置于合集块下方。
// 数据源与抽屉历史段共用，点击复用 jumpHistory；无历史时整块不渲染（不留空态）。
function renderHomeHistory() {
  const box = $('homeHist');
  if (!box) return;
  const list = load(LS_HISTORY, []).slice(0, HOME_HIST_MAX);
  if (!list.length) { box.innerHTML = ''; return; }   // 无历史整块不渲染（离线入口走设置弹窗；home-test 12 锁定空历史隐藏）
  box.innerHTML = `<div class="home-hist-head">
      <span class="home-hist-title">最近阅读</span>
      <button class="home-hist-more" data-hist-all>全部 ›</button>
    </div>
    <div class="home-hist-list">` + list.map((h) => `
      <div class="home-hist-item" data-hist-key="${escapeHtml(historyEntryKey(h))}" role="button" tabindex="0">
        <span class="t">${escapeHtml(h.title || '')}</span>
        <span class="sub">${HISTORY_LABELS[h.module] || ''} · ${relTime(h.t)}</span>
      </div>`).join('') + '</div>';
}

// 进首页：body.home 隐藏工作区（CSS 驱动），清掉研读 overlay 残留与弹窗
// 离开工作区（首页/合集层/专题）：听书继续播放（2026-12-21 改成系统级后，主页/合集没有播放控件
// 也能从通知栏/锁屏控制——音乐软件式）；网页版没有系统控制栏，仍暂停。
function pauseAudioForScreen() {
  const a = state.audioEl;
  if (!a || a.paused) return;
  if (audioNative()) { audioSavePos(true); return; }   // APK：继续播，位置由 timeupdate 节流落盘
  if (state.audioLecture && audioLectureData()) audioSavePos(true);
  a.pause();
}

function showHome() {
  saveReadingScroll();   // 离开工作区前先落一次位置（screen 一变就不再记录）
  if (typeof Guide !== 'undefined' && Guide.isActive()) Guide.finish(false);   // 回首页/切屏时收起引导（防跨屏残留遮挡）
  state.screen = 'home';
  pauseAudioForScreen();
  document.body.classList.add('home');
  document.body.classList.remove('mobile-study', 'topic', 'offline');   // 专题/离线页是正交屏幕，回首页一并退出
  closeBookHub();
  closeHomeSearch(false, true);
  _homeSearchSeq++;   // 使在途索引补渲染失效：否则返回首页后异步结果又填回已关闭的浮层
  const hs = $('homeSearch');
  if (hs) hs.value = '';
  // 清除模块残留类：body-mod-* 会隐藏顶栏按钮（如 #feedbackBtn），不清会导致回首页后顶栏与首次进入不一致
  [...document.body.classList].filter(c => c.startsWith('body-mod-')).forEach(c => document.body.classList.remove(c));
  closePopupAll();
  closeNavDrawer();
  applyDrawerDock();   // 首页隐藏停靠列（isDocked 含 screen==='work' 条件）
  audioSyncMini();     // 首页不显示迷你播放条（评审 S5：门控含 screen==='work'）
  const hb = $('homeBtn');
  if (hb) hb.classList.add('active');
  renderHome();
  const res = $('homeSearchResults');
  if (res) res.innerHTML = '';
  syncRoute();   // 回首页：URL 回根（有历史则 push，可后退返回阅读位置）
}

/* ============ 专题（topics，活力八 · 记录块） ============
   专题 = **阅读记录按块归拢的快速查找页**：每块一个范围（某卷原文 / 某卷生命读经 / 某本书报），
   块内只列读过的记录（来自 LS_HISTORY），点一下回到那个位置；正文与篇目清单一律不复制。
   块的范围由 scripts/build-topics.py 的 REGISTRY 装配成 data/topics/{id}.json（只有范围与展示名）。
   screen='topic' 是第三种屏幕（同 home / bookhub）：独立的 #topicView，不复用 body-mod-* 阅读器容器；
   页面没有正文，所以没有专题内划线 / 屏级笔记——点记录直接进各阅读器模块，标注归各模块自己。 */

/* ============ 离线数据页（screen='offline'，2026-12-20） ============
   同 topicView 的正交屏幕：#offlineView。列出 data/offline.json 里的数据包（按类型分组），
   每包可下载 / 更新（线上 rev 变了）/ 删除；显示已装体积。
   离线包下载后，正常阅读路径会自动走本机副本（withOfflineUrl / fetchOffline），
   无网时只有已下载的包能读，其余显示加载失败并重试。 */
let _offlineRerenderTimer = null;

function openOfflinePage(opts) {
  if (state.screen === 'offline') { renderOfflinePage(); return; }
  saveReadingScroll();   // 离开工作区前先落一次位置
  state.screen = 'offline';
  pauseAudioForScreen();
  document.body.classList.add('offline');
  document.body.classList.remove('home', 'bookhub', 'topic', 'mobile-study');
  [...document.body.classList].filter(c => c.startsWith('body-mod-')).forEach(c => document.body.classList.remove(c));
  closePopupAll();
  closeNavDrawer();
  applyDrawerDock();
  audioSyncMini();
  $('bookName').textContent = '离线数据';
  setChapterLabel([{ text: '下载到本机' }]);
  renderOfflinePage();
  if (!(opts && opts.silent)) syncRoute();
}

let _offlineManifestP = null;
const LS_OFFLINE_MANIFEST = 'bible-study.offlineManifest';
function offlineManifestCached() {
  try { const s = localStorage.getItem(LS_OFFLINE_MANIFEST); return s ? (JSON.parse(s) || null) : null; } catch (e) { return null; }
}
async function ensureOfflineManifest() {
  if (state.offlineManifest) return state.offlineManifest;
  if (_offlineManifestP) return _offlineManifestP;
  _offlineManifestP = (async () => {
    const cached = offlineManifestCached();
    let fresh = null;
    try {
      const m = await fetchJSON(OFFLINE_MANIFEST_URL, 20000);
      fresh = (m && m.packs) || null;
    } catch (e) { /* 断网：用本地缓存清单（离线管理页仍可列已装包/删除） */ }
    if (fresh && fresh.length) {
      try { localStorage.setItem(LS_OFFLINE_MANIFEST, JSON.stringify(fresh)); } catch (e) { /* 忽略 */ }
      state.offlineManifest = fresh;
      // 2026-12-21 包粒度由 186 细包改为 5 大类：清掉已装的「不在新清单里」的旧细包
      // （旧 id 如 bible:创 / books:ni:1 在新清单下没有卡片，用户无从删除、白占空间）。
      // 必须先完成清理再开放下载，否则一键下载新圣经包时可能被并发 prune 删掉同名文件。
      await pruneUnknownOfflinePacks(fresh).catch(() => null);
    } else {
      state.offlineManifest = cached || [];
    }
    _offlineManifestP = null;
    return state.offlineManifest;
  })();
  return _offlineManifestP;
}

// 清理不在当前清单里的旧离线包（2026-12-21 细包 → 大类包迁移遗留；只删本地，不影响线上清单）
async function pruneUnknownOfflinePacks(manifest) {
  const off = state.offline;
  if (!off || !off.list) return;
  const known = new Set((manifest || []).map(p => p.id));
  // 旧细包可能带前缀匹配新大类（如 bible:创 属 bible）：这些是旧格式残留，一并清掉
  const stale = (off.list() || []).map(m => m.id).filter(id => !known.has(id));
  for (const id of stale) {
    const old = off.status(id);
    try {
      await off.remove(id);
      if (old) clearAppCacheForPack(old);
    } catch (e) { /* 忽略 */ }
  }
  if (stale.length && state.screen === 'offline') renderOfflinePage();
  return stale.length;
}

// 首页/设置入口的副标题：已下载几个包 / 共几个
function offlineHomeSub() {
  const off = state.offline;
  if (!off || !off.backend) return '暂不可用';
  const n = off.entryCount ? off.entryCount() : 0;
  const total = (state.offlineManifest || []).length;
  if (!total) return '管理离线数据';
  return n ? `已下载 ${n} / ${total} 个包` : `共 ${total} 个包`;
}

function fmtBytes(b) {
  b = +b || 0;
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  if (b >= 1024) return Math.round(b / 1024) + ' KB';
  return b + ' B';
}

async function renderOfflinePage() {
  const main = $('offlineMain');
  if (!main) return;
  main.innerHTML = '<div class="loading-hint"><span class="loading-spin"></span>离线数据加载中…</div>';
  const off = state.offline;
  if (!off || !off.backend) {
    main.innerHTML = '<div class="empty-hint">当前离线包功能不可用（浏览器不支持 Cache Storage）</div>';
    return;
  }
  await off.init().catch(() => null);
  const packs = await ensureOfflineManifest();
  if (state.screen !== 'offline') return;
  if (!packs.length) {
    main.innerHTML = `<div class="empty-hint">离线数据清单为空（${OFFLINE_MANIFEST_URL} 加载失败或未生成）——请联网后重试</div>`;
    return;
  }
  // 按类型分组：基础 / 经文 / 生命读经 / 书报 / 听抄
  const order = ['基础', '圣经', '生命读经', '书报', '听抄'];
  const groups = {};
  packs.forEach(p => { const g = p.group || '其他'; (groups[g] = groups[g] || []).push(p); });
  const installed = off.list ? off.list() : [];
  const installedBytes = installed.reduce((s, m) => s + (m.bytes || 0), 0);
  const installedCount = off.entryCount();
  const updatable = packs.filter(p => off.hasUpdate(p)).length;

  let html = `<div class="offline-summary">
    <div class="offline-summary-txt">已下载 <b>${installedCount}</b> / ${packs.length} 个数据包（${fmtBytes(installedBytes)}）。下载后断网也能读对应的经卷、生命读经、书报和听抄；未下载的内容仍按需在线加载。</div>
    <div class="offline-summary-actions">
      <button class="offline-btn primary" id="offlineDownloadAll">全部下载</button>
      <button class="offline-btn danger" id="offlineRemoveAll"${installedCount ? '' : ' disabled'}>清除全部</button>
    </div>
  </div>`;
  if (updatable) html += `<div class="offline-home-entry-tip">有 ${updatable} 个包可更新（线上数据比本机新）。</div>`;
  for (const g of order.concat(Object.keys(groups).filter(x => !order.includes(x)))) {
    if (!groups[g]) continue;
    html += `<div class="offline-group-title">${escapeHtml(g)}<span class="offline-group-count">· ${groups[g].length} 个</span></div>`;
    html += groups[g].map(p => offlinePackCard(p)).join('');
  }
  main.innerHTML = html;
  bindOfflinePageEvents();
  // 下载中刷新卡片进度（定时重绘，只更新进度条与状态文字）
  clearInterval(_offlineRerenderTimer);
  _offlineRerenderTimer = setInterval(() => {
    if (state.screen !== 'offline' || !Object.keys(state.offlineDownloading || {}).length) { clearInterval(_offlineRerenderTimer); _offlineRerenderTimer = null; return; }
    refreshOfflineProgress();
  }, 250);
}

function offlinePackCard(p) {
  const off = state.offline;
  const st = off.status(p.id);
  const prog = state.offlineProg && state.offlineProg[p.id];
  const downloading = !!(state.offlineDownloading && state.offlineDownloading[p.id]);
  const canUpdate = !!st && off.hasUpdate(p);
  const size = (p.files || []).reduce((s, f) => s + (f.size || 0), 0);
  const metaParts = [fmtBytes(size)];
  if (st) metaParts.push('已装 ' + fmtBytes(st.bytes || size));
  let stateCls = '', stateTxt = '';
  if (downloading && prog) { stateCls = 'busy'; stateTxt = `下载中 ${prog.done}/${prog.total}`; }
  else if (canUpdate) { stateCls = 'update'; stateTxt = '可更新'; }
  else if (st) { stateCls = 'installed'; stateTxt = '已下载'; }
  let actions = '';
  if (downloading) actions = `<button class="offline-btn" disabled>下载中…</button>`;
  else if (canUpdate) actions = `<button class="offline-btn primary" data-offline-update="${escapeHtml(p.id)}">更新</button><button class="offline-btn danger" data-offline-remove="${escapeHtml(p.id)}">删除</button>`;
  else if (st) actions = `<button class="offline-btn danger" data-offline-remove="${escapeHtml(p.id)}">删除</button>`;
  else actions = `<button class="offline-btn primary" data-offline-dl="${escapeHtml(p.id)}">下载</button>`;
  if (p.id === 'base') actions = `<button class="offline-btn" data-offline-dl="base">${st ? '重新下载' : '下载'}</button>`;
  return `<div class="offline-card" data-pack="${escapeHtml(p.id)}">
    <div class="offline-card-info">
      <div class="offline-card-title">${escapeHtml(p.title || p.id)}${stateCls ? ` <span class="offline-card-state ${stateCls}">${escapeHtml(stateTxt)}</span>` : ''}</div>
      <div class="offline-card-meta">${escapeHtml(metaParts.join(' · '))}${p.id === 'base' ? ' · 离线浏览目录/检索必需' : ''}</div>
      ${downloading && prog ? `<div class="offline-prog"><i style="width:${Math.min(100, Math.floor((prog.got / (prog.totalBytes || 1)) * 100))}%"></i></div>` : ''}
    </div>
    <div class="offline-card-actions">${actions}</div>
  </div>`;
}

function refreshOfflineProgress() {
  const cards = document.querySelectorAll('#offlineMain .offline-card');
  cards.forEach(card => {
    const id = card.dataset.pack;
    const prog = state.offlineProg && state.offlineProg[id];
    if (!prog) return;
    const bar = card.querySelector('.offline-prog > i');
    if (bar) bar.style.width = Math.min(100, Math.floor((prog.got / (prog.totalBytes || 1)) * 100)) + '%';
    const meta = card.querySelector('.offline-card-state.busy');
    if (meta) meta.textContent = `下载中 ${prog.done}/${prog.total}`;
  });
}

function bindOfflinePageEvents() {
  const main = $('offlineMain');
  if (!main || main.__offlineBound) return;
  main.__offlineBound = true;
  main.addEventListener('click', (e) => {
    const dl = e.target.closest('[data-offline-dl]');
    const up = e.target.closest('[data-offline-update]');
    const rm = e.target.closest('[data-offline-remove]');
    if (dl) { downloadOfflinePack(dl.dataset.offlineDl, false); return; }
    if (up) { downloadOfflinePack(up.dataset.offlineUpdate, true); return; }
    if (rm) {
      const id = rm.dataset.offlineRemove;
      confirmDialog('删除离线包', '删除这个包的离线副本？删除后需要时会重新联网加载，阅读笔记不受影响。', async () => {
        rm.disabled = true;
        const pack = (state.offlineManifest || []).find(p => p.id === id) || state.offline.status(id) || { id };
        await state.offline.remove(id).catch(() => {});
        clearAppCacheForPack(pack);
        await renderOfflinePage();
        renderHomeHistory();
      });
      return;
    }
    if (e.target.closest('#offlineDownloadAll')) {
      (async () => {
        const packs = state.offlineManifest || [];
        for (const p of packs) {
          const has = !!state.offline.status(p.id);
          if (!has || state.offline.hasUpdate(p)) {
            await downloadOfflinePack(p.id, has).catch(() => null);
          }
        }
        renderOfflinePage();
      })();
      return;
    }
    if (e.target.closest('#offlineRemoveAll')) {
      confirmDialog('清除全部离线数据', '删除所有已下载的离线数据包？阅读笔记/划线不受影响。', async () => {
        const installed = state.offline.list ? state.offline.list() : [];
        await state.offline.removeAll().catch(() => {});
        installed.forEach(clearAppCacheForPack);
        await renderOfflinePage();
        renderHomeHistory();
      });
    }
  });
}

async function downloadOfflinePack(id, isUpdate) {
  const off = state.offline;
  if (!off) return;
  const pack = (state.offlineManifest || []).find(p => p.id === id);
  if (!pack) { showToast('找不到该数据包', 'offline'); return; }
  // 占位必须在首个 await 前：否则 base 预下载期间连点/全部下载会并发进入同一包。
  if (state.offlineDownloading[id]) return;
  state.offlineDownloading[id] = true;
  try {
    // 基础包（目录/检索，必需）未装时，下载任意大类包先带下 base（省用户一次点击）
    if (id !== 'base' && !off.status('base')) {
      const basePack = (state.offlineManifest || []).find(p => p.id === 'base');
      if (basePack) await downloadOfflinePack('base', false).catch(() => null);
    }
    state.offlineProg[id] = { done: 0, total: (pack.files || []).length, got: 0, totalBytes: 0, name: '' };
    if (state.screen === 'offline') renderOfflinePage();
    await off.download(pack, (p) => { state.offlineProg[p.id] = p; });
    // 更新后清应用侧内存缓存（否则当前会话仍读旧数据；下次进入该模块时重载新包）
    if (isUpdate) {
      clearAppCacheForPack(pack);
      showToast(`${pack.title} 已更新，重新进入该内容后生效`);
    } else {
      showToast(`${pack.title} 已下载`);
    }
  } catch (e) {
    showToast(`「${pack.title}」下载失败：${(e && e.message) || '网络错误'}`, 'offline');
  } finally {
    delete state.offlineDownloading[id];
    delete state.offlineProg[id];
    if (state.screen === 'offline') renderOfflinePage();
    renderHomeHistory();
  }
}

// 离线包更新/删除后：清掉 app 内存里对应类型的缓存（避免旧数据留在会话里）
function clearAppCacheForPack(pack) {
  const id = String(pack.id || '');
  if (!id) return;
  if (id === 'base') {
    // 目录类：下一次 ensure 重建
    state.personsData = null; state.lrTitleIndex = null; state.seriesMetaCache = null;
    state.bookSeriesIndex = null; state.bookNumbers = null; state.bookCatalog = null;
    state.topicData = {}; state.morningIndex = null; state.audioIndex = null;
  } else if (id === 'bible' || id.startsWith('bible:')) {
    // 大类包 bible（66 卷合并）；bible:<卷> 为旧包 id 兼容
    if (id === 'bible') {
      state.verseLoaded = null;
      state.bibleText = null; state.bibleNotes = null; state.bibleXrefs = null; state.outlines = null;
      state.verseWholeLoaded = false;
    } else {
      const acr = id.slice(6);
      if (state.verseLoaded) delete state.verseLoaded[acr];
      // 从合并后的 bibleText 里去掉该卷键（否则按卷加载判断会认为还在）
      // 完整四件套加载过（verseWholeLoaded）时也要重置：否则 ensureBibleData 直接 return 不重载该卷。
      const isMine = (k) => k.startsWith(acr) && /^\d/.test(k.slice(acr.length));
      for (const dict of [state.bibleText, state.bibleNotes, state.bibleXrefs, state.outlines]) {
        if (dict) for (const k of Object.keys(dict)) if (isMine(k)) delete dict[k];
      }
      if (state.verseWholeLoaded) state.verseWholeLoaded = false;
    }
    state.verseSearchIndex = null; state.noteSearchIndex = null; _chapterVersesMap = null;
  } else if (id === 'lifereading' || id.startsWith('lifereading:')) {
    // 大类包 lifereading（全部书卷）；lifereading:<卷> 为旧包 id 兼容
    state.lrVolumes = {};
    state.lifereading = null;
  } else if (id === 'books' || id.startsWith('books:')) {
    // 大类包 books（全部系列/辑）；books:<series>[:<vol>] 为旧包 id 兼容
    state.bookVolumes = {};
    state.bookMeta = null; state.bookMetaSeries = null;
    if (state.seriesMetaCache) state.seriesMetaCache = {};   // 系列元数据来自 base 包而非 books 包，不动亦可
  } else if (id === 'morning' || id.startsWith('morning:')) {
    // 大类包 morning（全部期）；morning:<期> 为旧包 id 兼容
    state.morningData = {};
  } else if (id === 'audio') {
    state.audioIndex = null; state.audioData = {};
  }
  // 若清理的是当前正在显示的模块，下一次进入/切章会用新的离线策略重新加载；
  // 这里不主动销毁正在阅读的 DOM（避免删除离线包把用户正在看的正文瞬间清空）。
}

function openTopic(id, opts) {
  const topic = TOPICS[id];
  if (!topic) return;
  const prevTopic = state.topicId;
  saveReadingScroll();   // 离开工作区前先落一次位置
  state.screen = 'topic';
  pauseAudioForScreen();
  state.topicId = id;
  document.body.classList.add('topic');
  document.body.classList.remove('home', 'bookhub', 'mobile-study', 'offline');
  [...document.body.classList].filter(c => c.startsWith('body-mod-')).forEach(c => document.body.classList.remove(c));
  closePopupAll();
  closeNavDrawer();
  applyDrawerDock();
  audioSyncMini();   // 专题页不显示迷你播放条（评审 S5；不经首页的路径：抽屉历史 → 专题）
  $('bookName').textContent = topic.title;
  setChapterLabel([{ text: '记录' }]);
  // 同专题再进入（从记录跳走再返回）保留滚动位置；换专题/首次进入回到顶部。
  // 必须在 renderTopicPage 重写 innerHTML 前取旧位置。
  const col = $('topicTextCol');
  const keepTop = prevTopic === id && col ? (col.scrollTop || 0) : 0;
  renderTopicPage(id, keepTop);
  pushHistory('topic', { topic: id }, `${topic.title} · 记录`);
  if (!(opts && opts.silent)) syncRoute();
}

// 专题页：只有记录块（每块 = 一个范围，列出落在该范围内的阅读记录，点一下回到读过的地方）
async function renderTopicPage(id, keepTop = 0) {
  const main = $('topicMain');
  if (!main) return;
  main.innerHTML = '<div class="loading-hint"><span class="loading-spin"></span>记录加载中…</div>';
  let data = null;
  try { data = await ensureTopicData(id); } catch (e) { data = null; }
  if (state.screen !== 'topic' || state.topicId !== id) return;   // 已离开
  if (!data) {
    main.innerHTML = '<div class="empty-hint">专题数据缺失（请检查 data/topics/' + escapeHtml(id) + '.json）</div>';
    return;
  }
  if (!(data.blocks || []).length) {
    // 旧版 SW 缓存 / 旧 APK 里可能是 1.0.60 起的「作业单」schema（weeks）：提示刷新拿新数据
    main.innerHTML = '<div class="empty-hint">专题数据待更新，刷新一次即可。</div>';
    return;
  }
  // 标题区（图标 + 专题名 + 说明）已去掉：顶栏 crumb 已是「活力八 记录」，
  // 页面只留记录块本身（用户 2026-11-16 定稿：这些内容不需要）
  main.innerHTML = `<div class="topic-home">
      ${(data.blocks || []).map(renderTopicBlock).join('')}
    </div>`;
  const col = $('topicTextCol');
  if (col && keepTop) col.scrollTop = keepTop;
}

// 一个记录块：范围标签 + 该范围内的阅读记录（历史顺序 = 新到旧）
function renderTopicBlock(b) {
  const recs = topicBlockRecords(b);
  const rows = recs.length
    ? recs.map(h => `<a class="topic-row" href="${topicRecordHref(h)}">
        <span class="topic-row-t">${escapeHtml(h.title || '')}</span>
        <span class="topic-row-time">${relTime(h.t)}</span>
        <span class="topic-row-x">›</span>
      </a>`).join('')
    : '<div class="topic-empty">还没有阅读记录</div>';
  return `<section class="topic-block">
    <div class="topic-block-head">
      <span class="topic-block-title">${escapeHtml(b.label || b.name || '')}</span>
      ${recs.length ? `<span class="topic-block-meta">${recs.length} 条</span>` : ''}
    </div>
    ${rows}
  </section>`;
}

// 块范围内的阅读记录：按 history 的 module + 定位字段筛选（块定义见 scripts/build-topics.py 的 REGISTRY）
function topicBlockRecords(b) {
  const hist = load(LS_HISTORY, []);
  if (b.kind === 'bible') {
    return hist.filter(h => h.module === 'bible' && h.loc && h.loc.book === b.book);
  }
  if (b.kind === 'lifereading') {
    return hist.filter(h => h.module === 'lifereading' && h.loc && h.loc.book === b.book);
  }
  if (b.kind === 'books') {
    return hist.filter(h => h.module === 'books' && h.loc && h.loc.series === b.series
      && (b.volume == null || h.loc.volume === b.volume)
      && (b.book == null || h.loc.book === b.book));
  }
  return [];
}

// 记录 → 深链（与 jumpHistory 同一套路由）
function topicRecordHref(h) {
  const l = h.loc || {};
  if (h.module === 'bible') return `#/bible/${Number(l.book) || 1}/${Number(l.chapter) || 1}`;
  if (h.module === 'lifereading') return `#/lr/${Number(l.book) || 1}/${Number(l.articleId) || 1}`;
  if (h.module === 'books') {
    const series = String(l.series || '').replace(/[^a-z0-9_-]/gi, '');
    return `#/book/${series}/${Number(l.volume) || 1}/${Number(l.book) || 0}/${Number(l.chapter) || 0}`;
  }
  return '#/';
}

// 专题数据懒加载（在途去重；失败置 null 由调用方降级）
function ensureTopicData(id) {
  if (state.topicData[id]) return Promise.resolve(state.topicData[id]);
  if (state.topicPending && state.topicPending[id]) return state.topicPending[id];
  state.topicPending = state.topicPending || {};
  const p = fetchJSON(`data/topics/${encodeURIComponent(id)}.json`)
    .then((d) => { state.topicData[id] = d; return d; })
    .finally(() => { if (state.topicPending) state.topicPending[id] = null; });
  state.topicPending[id] = p;
  return p;
}

/* ============ 书报二级合集层（2026-10-12） ============ */
// 书报首页块进入：展示小书报合集块网格（数据驱动自 books 系列清单，排除倪文集）。
// 点合集块 enterModule('books', {series}) 直进该系列阅读器；⌂/搜索跳转照常。
function openBookHub() {
  saveReadingScroll();   // 离开工作区前先落一次位置
  state.screen = 'bookhub';
  pauseAudioForScreen();
  document.body.classList.add('bookhub');
  document.body.classList.remove('home', 'mobile-study', 'topic', 'offline');
  [...document.body.classList].filter(c => c.startsWith('body-mod-')).forEach(c => document.body.classList.remove(c));
  closePopupAll();
  closeNavDrawer();
  applyDrawerDock();
  audioSyncMini();   // 合集层不显示迷你播放条（评审 S5）
  const grid = $('bookHubGrid');
  if (grid) grid.dataset.epoch = String(Number(grid.dataset.epoch || '0') + 1);   // 使旧补渲染失效
  renderBookHub();
  syncRoute();
}

function closeBookHub() {
  document.body.classList.remove('bookhub');
}

function renderBookHub() {
  const grid = $('bookHubGrid');
  if (!grid) return;
  const render = (list) => {
    grid.innerHTML = list.map(s => `
      <div class="home-block" data-series="${s.id}" role="button" tabindex="0">
        <div class="home-block-icon">${blockIconHtml(s.icon || '📄')}</div>
        <div class="home-block-title">${escapeHtml(s.name)}</div>
      </div>`).join('');
  };
  grid.innerHTML = '<div class="loading-hint"><span class="loading-spin"></span>合集加载中…</div>';
  let renderEpoch = (grid.dataset.epoch = (grid.dataset.epoch || '0'));
  const stale = () => grid.dataset.epoch !== renderEpoch;   // 用户已离开/重开合集层，丢弃过期渲染
  ensureBookSeriesIndex().then((idx) => {
    // 只渲染非 ni 系列（倪文集是独立首页块）；图标映射表缺省用 📄
    const list = (idx.series || []).filter(s => s.id !== 'ni').map(s => ({ ...s, icon: BOOK_HUB_ICONS[s.id] }));
    render(list);
    grid.dataset.loaded = '1';
    // 旧系列清单缓存（SW stale-while-revalidate 首帧回旧值/HTTP 启发式缓存）会导致
    // 首开缺块或旧名——元数据全部预取完成后重读一次索引（此时 SWR 背景更新多半已落缓存），
    // 清单有变就更新缓存并补渲染（2026-10-16 修复：原 `.then((m) => if (!m …))` 因
    // prefetchSeriesMeta 无返回值，补渲染从未生效）
    Promise.all(list.map(s => prefetchSeriesMeta(s.id))).then(() => {
      if (stale()) return;
      // 元数据已齐 → 顺手把全局检索索引建好（合集层搜索首键即出结果）。
      // 必须走 ensureBookSearchIndex（它先取书号表），直接 build 会漏掉 numbers.json
      ensureBookSearchIndex().catch(() => null);
      fetchJSON('data/books/index.json').then((fresh) => {
        if (stale()) return;
        const cached = state.bookSeriesIndex;
        if (cached && JSON.stringify(cached) === JSON.stringify(fresh)) return;
        state.bookSeriesIndex = fresh;
        state.bookSearchIndex = null;   // 系列清单变了，索引下次检索时重建
        render((fresh.series || []).filter(s => s.id !== 'ni').map(s => ({ ...s, icon: BOOK_HUB_ICONS[s.id] })));
      }).catch(() => {});
    });
  });
}

const BOOK_HUB_ICONS = {
  slat: '🧺', bio: '👤', fuyintiandi: '🌏', gospel: '💗', reading: '📕',
  periodicals: '🗞️', misc: '🧩',
  // 灵粮全量导入（2026-10-19）：按来源给块图标，缺省回落 📄
  sg: '📚', th: '🎤', jd: '💎', sjzl: '📔', xyzl: '📘', zlyd: '📗',
  zlkc: '🎓', smkc: '🌱', sjyn: '❓', jkhy: '🗣️', zlzt: '📄', zlpz: '⚖️',
  kdyf: '✅', jpl: '🔍', hhls: '🏛️', tllc: '🛤️', xblm: '🕍', hmgq: '🌅',
  zjgs: '📖', sl: '🗃️', zsxx: '🗂️', cqxl: '🏫', zj: '🪴', jh: '⛪',
};

// 进工作区：移除 body.home，.layout 恢复显示。幂等，任何工作区入口调用
function enterWork() {
  state.screen = 'work';
  document.body.classList.remove('home');
  document.body.classList.remove('bookhub');
  document.body.classList.remove('topic');
  document.body.classList.remove('offline');
  // 恢复模块类（showHome 会清除，防止 body-mod-* 残留影响首页顶栏样式）
  applyModuleBodyClass(state.activeModule);
  syncModePill();   // pill 高亮与实际视图对齐（跨模块进入时防残留，见 syncModePill 注释）
  applyDrawerDock();   // 恢复停靠列（isDocked 依赖 screen==='work'）
  const hb = $('homeBtn');
  if (hb) hb.classList.remove('active');
}

/* ============ 路由（URL ↔ 视图同步，2026-10-15） ============
   hash 方案（如 #/bible/1/24）：URL 只变 fragment，不发网络请求——SW/CF 部署/相对资源
   路径/APK 全部零改动。路由串全 ASCII（卷用 1-66 序号），无编码问题。
   写入规则：容器内位置变化 = replace（翻章不堆历史）；容器/屏幕/模块变化 = push（可逐级
   后退）。三个来源：① 我们的导航函数（pushState/replaceState，不触发事件）；② 浏览器/
   系统前进后退（popstate/hashchange → onUrlChange → 走既有统一入口就位）；③ 冷启动带
   hash（initRoute 就位；非法 hash 净化回首页）。 */
let _routeReady = false;         // init 裁决初始路由前禁止写入（防 showHome 冲掉冷启动深链）
let _routeApplying = false;      // applyRoute 期间禁止回写（防事件环）
let _routeBusy = false;          // onUrlChange 重入守卫（parse 是异步的，防连按后退交叉）
let _routeRerun = false;         // busy 期间又来的 URL 变化，完成后补跑一次
let _routePending = false;       // 微任务合并：一次事务内多次导航只写一次 URL
let _routeDeferred = false;      // initRoute 异步窗口里用户点了模块（enterModule）→ 就绪后按当前状态补写 URL、不让深链改回去
let _routeLastContainer = null;  // 上次写入 URL 的容器（决定 push/replace）
let _navFromSearch = false;      // 搜索结果跳转：微任务里跳过第一次的中间态写入
let _popupReturnFocus = null;     // 通用弹窗关闭后恢复焦点的触发元素
let _popupReturnFocusId = '';      // 触发元素 ID，弹窗重绘后仍可恢复

// 容器 = 屏幕/模块 + 一级定位（读经按卷、生命读经按卷、书报按系列·辑·书、听抄按期）
function routeContainer() {
  if (state.screen === 'home') return _homeSearchOpen ? 'home:search' : 'home';
  if (state.screen === 'bookhub') return 'hub';
  if (state.screen === 'topic') return `topic:${state.topicId}`;   // 专题：按专题分容器（换屏/换卷 = replace）
  if (state.screen === 'offline') return 'offline';
  const m = state.activeModule;
  if (m === 'bible') return state.currentBook ? `bible:${state.currentBook.index}` : null;
  if (m === 'lifereading') return state.lrBookIndex ? `lr:${state.lrBookIndex}` : null;
  if (m === 'books') return state.bookSeries ? `books:${state.bookSeries}:${state.bookVolume}:${state.bookBook}` : null;
  if (m === 'morning') return state.morningPeriod ? `morning:${state.morningPeriod}` : null;
  if (m === 'audio') return state.audioColl ? `audio:${state.audioColl}` : null;
  if (m === 'notes') return 'notes';
  return null;
}

// 当前状态 → 路由串（'' = 首页；null = 状态未就绪，调用方跳过写入）
function formatRoute() {
  if (state.screen === 'home') {
    if (!_homeSearchOpen) return '';
    const q = $('homeSearch') ? $('homeSearch').value.trim() : '';
    return q ? `#/search/${encodeURIComponent(q)}` : '#/search';
  }
  if (state.screen === 'bookhub') return '#/hub';
  if (state.screen === 'topic') return `#/topic/${state.topicId}`;
  if (state.screen === 'offline') return '#/offline';
  const m = state.activeModule;
  if (m === 'bible') return (state.currentBook && state.currentChapter)
    ? `#/bible/${state.currentBook.index}/${state.currentChapter}` : null;
  if (m === 'lifereading') return (state.lrBookIndex && state.lrArticleId)
    ? `#/lr/${state.lrBookIndex}/${state.lrArticleId}` : null;
  if (m === 'books') return (state.bookSeries && state.bookVolume)
    ? `#/book/${state.bookSeries}/${state.bookVolume}/${state.bookBook || 0}/${state.bookChapter || 0}` : null;
  if (m === 'morning') return (state.morningPeriod && state.morningChapterId)
    ? `#/morning/${state.morningPeriod}/${state.morningChapterId}` : null;
  if (m === 'audio') return (state.audioColl && state.audioLecture)
    ? `#/audio/${state.audioColl}/${state.audioLecture}` : null;
  if (m === 'notes') return '#/notes';
  return null;
}

// 导航函数尾部调用：把当前状态写进 URL（微任务合并；applyRoute 期间跳过）。
// 我们自己的写入用 history API（不触发 popstate/hashchange），不会回灌 onUrlChange。
function syncRoute() {
  if (!_routeReady || _routeApplying || _routePending) return;
  _routePending = true;
  queueMicrotask(() => {
    _routePending = false;
    if (!_routeReady || _routeApplying) return;
    // 搜索跳转：hit.go() 同步改 state，但 enterModule 的中间态按旧位置先写一次；
    // 跳过这次（want 是旧书），让最终目标位置成为唯一入栈项，返回即回首页。
    if (_navFromSearch) {
      _navFromSearch = false;
      return;
    }
    const want = formatRoute();
    if (want === null) return;
    const cur = location.hash || '';
    if (want === cur) { _routeLastContainer = routeContainer(); return; }
    const container = routeContainer();
    const url = want || (location.pathname + location.search);   // 首页 = 清理 hash 的干净 URL
    // 帮助重看临时回首页（guide.js showHomeNoPush 把门闩放 :root dataset——微任务里还在）：只 replace 不 push
    if (document.documentElement.dataset.guideKeepRoute === '1') {
      delete document.documentElement.dataset.guideKeepRoute;
      history.replaceState(null, '', url); _routeLastContainer = container; return;
    }
    if (container && container === _routeLastContainer) history.replaceState(null, '', url);
    else history.pushState(null, '', url);
    _routeLastContainer = container;
  });
}

// hash → 目标（null = 非法，回落首页）。越界钳制：章按 books.json、书报按元数据。
async function parseRoute() {
  const h = decodeURIComponent(location.hash || '').replace(/^#/, '');
  if (!h || h === '/') return { kind: 'home' };
  const parts = h.split('/').filter(Boolean);
  const seg = parts[0];
  if (seg === 'hub') return { kind: 'hub' };
  if (seg === 'search') return { kind: 'search', query: parts.slice(1).join('/') };
  if (seg === 'notes') return { kind: 'notes' };
  if (seg === 'offline') return { kind: 'offline' };
  if (seg === 'topic') {
    const id = parts[1];
    if (!id || !TOPICS[id]) return null;
    // 记录页是单页：旧版分屏深链（#/topic/{id}/{卷}/{屏}）忽略多余段，归一到专题页
    return { kind: 'topic', id };
  }
  if (seg === 'bible') {
    const book = +parts[1], chapter = +parts[2];
    if (!Number.isInteger(book) || book < 1 || book > 66) return null;
    if (!Number.isInteger(chapter) || chapter < 1) return null;
    const meta = state.books.find(b => b.index === book);
    if (!meta) return null;
    return { kind: 'bible', book, chapter: Math.min(chapter, meta.chapters) };
  }
  if (seg === 'lr') {
    const book = +parts[1], article = +parts[2];
    if (!Number.isInteger(book) || book < 1 || book > 66) return null;
    if (!Number.isInteger(article) || article < 1) return null;
    return { kind: 'lr', book, article };
  }
  if (seg === 'book') {
    const series = parts[1], volume = +parts[2], book = +parts[3], chapter = +parts[4];
    if (!series || !/^[a-z0-9_-]+$/i.test(series)) return null;
    if (!Number.isInteger(volume) || volume < 1) return null;
    if (!Number.isInteger(book) || book < 0) return null;
    if (!Number.isInteger(chapter) || chapter < 0) return null;
    const idx = await ensureBookSeriesIndex();
    if (!((idx.series || []).some(s => s.id === series))) return null;
    // prefetchSeriesMeta 是 fire-and-forget（无返回值），统一经 seriesMeta() 同步读缓存
    let meta = seriesMeta(series);
    if (!meta) { await prefetchSeriesMeta(series); meta = seriesMeta(series); }
    if (!meta || !(meta.volumes || []).length) return { kind: 'book', series, volume: 1, book: 0, chapter: 0 };
    const vi = Math.min(volume, meta.volumes.length) - 1;
    const books = meta.volumes[vi].books || [];
    const bi = Math.min(book, Math.max(0, books.length - 1));
    const chs = (books[bi] && books[bi].chapters) || [];
    return { kind: 'book', series, volume: vi + 1, book: bi, chapter: Math.min(chapter, Math.max(0, chs.length - 1)) };
  }
  if (seg === 'morning') {
    const period = parts[1], chapter = +parts[2];
    if (!period || !Number.isInteger(chapter) || chapter < 1) return null;
    const idx = await ensureMorningIndex();
    if (!((idx.trainings || []).some(t => t.id === period))) return null;
    return { kind: 'morning', period, chapter };
  }
  if (seg === 'audio') {
    const coll = parts[1], lecture = +parts[2];
    if (!coll || !/^[a-z0-9_-]+$/i.test(coll)) return null;
    if (!Number.isInteger(lecture) || lecture < 1) return null;
    const idx = await ensureAudioIndex();
    if (!((idx.collections || []).some(c => c.id === coll))) return null;
    const d = await ensureAudioCollection(coll);
    const lecs = (d && d.lectures) || [];
    if (!lecs.length) return null;
    // 讲次号越界钳制到最近存在的讲次（与 bible 章号钳制同语义）
    const hit = lecs.find(l => l.n === lecture) || lecs[lecs.length - 1];
    return { kind: 'audio', collection: coll, lecture: hit.n };
  }
  return null;
}

// 路由 → 视图（一律走既有统一入口，行为与点击/搜索完全一致）
async function applyRoute(r) {
  _routeApplying = true;
  try {
    if (r.kind === 'home') { showHome(); return; }
    if (r.kind === 'search') {
      showHome();
      const input = $('homeSearch');
      if (input) {
        input.value = r.query || '';
        openHomeSearch(false);
        if (input.value.trim()) runHomeSearch(input.value.trim());
      }
      return;
    }
    if (r.kind === 'hub') { openBookHub(); return; }
    if (r.kind === 'notes') { await enterModule('notes'); return; }
    if (r.kind === 'topic') { await openTopic(r.id); return; }
    if (r.kind === 'offline') { openOfflinePage(); return; }
    if (r.kind === 'bible') {
      await enterModule('bible');
      if (!state.currentBook || state.currentBook.index !== r.book) await selectBook(r.book, r.chapter);
      else if (state.currentChapter !== r.chapter) await selectChapter(r.chapter);
      return;
    }
    if (r.kind === 'lr') { await openLrArticle(r.book, { id: r.article }); return; }
    if (r.kind === 'book') {
      await openBookChapter(r.volume, r.book, r.chapter, r.series);
      // enter 路径的「续接上次位置」只认 truthy opts（chapter 0 会被 last 顶替，既有行为）——
      // 深链要求精确就位，显式纠偏
      if (state.bookSeries === r.series &&
          (state.bookVolume !== r.volume || state.bookBook !== r.book || state.bookChapter !== r.chapter)) {
        await selectBookChapter(r.volume, r.book, r.chapter);
      }
      return;
    }
    if (r.kind === 'morning') { await openMorningArticle(r.period, r.chapter); return; }
    if (r.kind === 'audio') { await openAudioLecture(r.collection, r.lecture); return; }
  } finally {
    _routeApplying = false;
    _routeLastContainer = routeContainer();
  }
}

// URL 变化（浏览器前进/后退、系统返回、手动改 hash）→ 就位 + 归一化
async function onUrlChange() {
  if (!_routeReady) return;
  // 上一次就位还在进行（applyRoute/_routeBusy）时来的变化不能丢：排队补跑（parse 读的是最新 URL）
  if (_routeApplying || _routeBusy) { _routeRerun = true; return; }
  _routeBusy = true;
  _routeRerun = false;   // 本次就位读取的是最新 URL，此前排队的补跑作废
  try {
    let r = null;
    try { r = await parseRoute(); } catch (e) { /* 数据缺失等 → 回落首页 */ }
    if (!r) {
      history.replaceState(null, '', location.pathname + location.search);
      await applyRoute({ kind: 'home' });
      return;
    }
    try {
      await applyRoute(r);
    } catch (e) {
      // 就位中途失败（数据缺失等）：回落首页并净化 URL，不留悬空态与未处理 rejection
      await applyRoute({ kind: 'home' }).catch(() => showHome());
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    // 钳制/回退后的真实位置可能与请求不同（如章号越界）→ replace 修正 URL，不新增历史
    const want = formatRoute();
    if (want !== null && (location.hash || '') !== want) {
      history.replaceState(null, '', want || (location.pathname + location.search));
    }
  } finally {
    _routeBusy = false;
    if (_routeRerun) { _routeRerun = false; onUrlChange(); }
  }
}

// 冷启动：数据就绪（splash 放行）后应用深链；无效 hash 净化回首页
async function initRoute() {
  let r = null;
  try { r = await parseRoute(); } catch (e) { /* 同 onUrlChange */ }
  // 异步窗口（parseRoute 对书报/听抄/听书深链要 await 网络）里用户已经点了别的模块：
  // 那一跳的 syncRoute 被 _routeReady=false 拦下并记了 _routeDeferred —— 用户的点击优先，
  // 不再用深链把界面改回去，直接按当前状态补写 URL。
  if (_routeDeferred) {
    _routeDeferred = false;
    _routeLastContainer = routeContainer();
    _routeReady = true;
    syncRoute();
    return;
  }
  if (r && r.kind !== 'home') {
    try { await applyRoute(r); } catch (e) { showHome(); }
    const want = formatRoute();
    if (want !== null && (location.hash || '') !== want) {
      history.replaceState(null, '', want || (location.pathname + location.search));
    }
  }
  _routeLastContainer = routeContainer();
  _routeReady = true;
}

/* Android 返回键（APK）：先逐层关浮层，再走 history 后退，首页/无历史才退出 app。
   注册 backButton 监听会禁用 @capacitor/app 的原生默认行为（见 AGENTS.md「路由」节），
   故 canGoBack 判定与 history.back 都在这里显式实现。 */
// 首页搜索态：输入框与结果固定在首页之上，打开/关闭期间底层首页保持原位。
let _homeSearchOpen = false;
let _homeSearchRouteSyncing = false;
function openHomeSearch(sync = true) {
  if (!document.body.classList.contains('home')) return;
  if (!_homeSearchOpen) {
    _homeSearchOpen = true;
    document.body.classList.add('home-search-open');
    const close = $('homeSearchClose');
    if (close) close.hidden = false;
    armGlobalNoticeTimer();   // 搜索浮层盖住公告：暂停自动收起计时
  }
  const input = $('homeSearch');
  if (input && document.activeElement !== input) input.focus();
  if (sync) syncRoute();
}
function closeHomeSearch(reset = true, keepRoute = false) {
  if (!_homeSearchOpen && !document.body.classList.contains('home-search-open')) return;
  const wasOpen = _homeSearchOpen;
  _homeSearchOpen = false;
  document.body.classList.remove('home-search-open');
  const close = $('homeSearchClose');
  if (close) close.hidden = true;
  armGlobalNoticeTimer();   // 搜索浮层关闭、公告重新可见：恢复计时
  if (reset) {
    const input = $('homeSearch');
    if (input) input.value = '';
    const results = $('homeSearchResults');
    if (results) results.innerHTML = '';
    _homeSearchLast = [];
    _homeSearchSeq++;
  }
  const input = $('homeSearch');
  if (input && document.activeElement === input) input.blur();
  if (wasOpen && !keepRoute) syncRoute();
}

// 搜索结果是从首页临时打开的状态。跳到结果前把当前搜索路由原地替换成首页，
// 这样目标页的第一次 Android 返回就回到首页，不会先回到已经离开的搜索浮层。
function closeHomeSearchForNavigation(skipNextSync = true) {
  closeHomeSearch(true, true);
  // 搜索结果跳转：抑制紧随 enterModule 的中间态写入，让最终目标位置成为唯一入栈项；
  // 否则历史栈多一条旧位置，返回退到旧书而不是首页（search-test 6b / router-test 15b2）。
  if (skipNextSync) _navFromSearch = true;
  if (location.hash.startsWith('#/search')) {
    history.replaceState(null, '', location.pathname + location.search);
  }
}

function handleNativeBack(info) {
  if (typeof Guide !== 'undefined' && Guide.isActive()) { Guide.finish(false); return; }   // 新手引导：返回键退出
  if (!$('popup').hidden) { closePopup(); return; }                      // 设置/注脚/人物/确认框…（弹窗栈逐层）
  if (_homeSearchOpen) { closeHomeSearchForNavigation(false); return; }   // 消费 search 历史项（replace 根 URL），避免再次返回重开搜索
  if (!$('floatTool').hidden || !$('markTool').hidden) { hideFloatTool(); hideMarkTool(); return; }   // 划词浮动工具栏（瞬态浮层）
  if (!$('typoModal').hidden) { closeTypoModal(); return; }
  if (!$('updateModal').hidden) { closeUpdateModal(); return; }
  if (!$('noteModal').hidden) { cancelNoteEditor(); return; }
  if (state.activeModule === 'notes' && isMobile() && document.body.classList.contains('mobile-study')) {
    closeNotesEditor(); return;
  }
  const dw = $('navDrawer');
  if (dw && !dw.hidden && dw.classList.contains('open') && !isDocked()) { closeNavDrawer(); return; }
  if (info && info.canGoBack) { history.back(); return; }
  const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (App && App.exitApp) App.exitApp();
}

let _nativeBackBound = false;
function initNativeBack() {
  if (_nativeBackBound) return;
  if (!window.Capacitor || typeof window.Capacitor.isNativePlatform !== 'function') return;
  if (!window.Capacitor.isNativePlatform()) return;
  const App = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (!App || !App.addListener) return;
  App.addListener('backButton', handleNativeBack);
  _nativeBackBound = true;
}

/* ============ 移动端滑动翻页（2026-10-16，小说阅读器式横扫切章/篇） ============
   正文区快速横扫：向左 = 下一篇，向右 = 上一篇。四模块各自边界内切换（读经切章、
   生命读经/听抄切本卷/本期内篇、书报切本书内章），到边界不动。
   与划线选区互斥：touchend 时有选区 → 走既有标注流程，不当滑动。
   弹窗/抽屉/研读视图（mobile-study）不响应；动画 = 新内容轻淡入（长文滚动型阅读器
   不做整页翻页动画）。 */
let _swipeStart = null;

// dir: 1 = 下一篇/章，-1 = 上一篇/章；返回是否触发
function swipeTargetChapter(dir) {
  const m = state.activeModule;
  if (m === 'bible') {
    const ch = state.currentChapter + dir;
    if (!state.currentBook || ch < 1 || ch > state.currentBook.chapters) return false;
    selectChapter(ch);
    return true;
  }
  if (m === 'lifereading') {
    const vol = state.lrVolumes[state.lrBookIndex];
    const arts = (vol && vol.articles) || [];
    const i = arts.findIndex(a => a.id === state.lrArticleId);
    const next = i >= 0 ? arts[i + dir] : null;
    if (!next) return false;
    selectLrArticle(next.id);
    return true;
  }
  if (m === 'books') {
    const metaVol = state.bookMeta && state.bookMeta.volumes[state.bookVolume - 1];
    const book = metaVol && metaVol.books[state.bookBook];
    const ch = state.bookChapter + dir;
    if (!book || !book.chapters || ch < 0 || ch >= book.chapters.length) return false;
    selectBookChapter(state.bookVolume, state.bookBook, ch);
    return true;
  }
  if (m === 'morning') {
    const data = state.morningData[state.morningPeriod];
    const chs = (data && data.chapters) || [];
    const i = chs.findIndex(c => c.number === state.morningChapterId);
    const next = i >= 0 ? chs[i + dir] : null;
    if (!next) return false;
    selectMorningChapter(next.number);
    return true;
  }
  return false;
}

// 切换反馈：新内容轻淡入（方向感：下一篇从右进来，上一篇从左进来）
function swipeFeedback(dir) {
  const col = $('textCol');
  if (!col) return;
  col.classList.remove('swipe-in-l', 'swipe-in-r');
  void col.offsetWidth;   // 重置动画
  col.classList.add(dir === 1 ? 'swipe-in-l' : 'swipe-in-r');
}

function bindSwipeNav() {
  const col = $('textCol');
  if (!col) return;
  col.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { _swipeStart = null; return; }
    const t = e.touches[0];
    _swipeStart = { x: t.clientX, y: t.clientY, t: Date.now(), target: e.target };
  }, { passive: true });
  col.addEventListener('touchend', (e) => {
    if (!_swipeStart) return;
    const s = _swipeStart;
    _swipeStart = null;
    if (!e.changedTouches || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    const dt = Date.now() - s.t;
    // 手势判定：快扫（<600ms）、明显横向（|dx|≥60 且几乎无上下偏移 |dy|<40）
    if (dt > 600 || Math.abs(dx) < 60 || Math.abs(dy) >= 40) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;                                  // 有选区 = 划线标注流程
    if (document.body.classList.contains('mobile-study')) return;         // 研读视图不响应
    if (_routeApplying || _routeBusy) return;                             // 路由就位进行中不响应（防与深链纠偏互相踩）
    if (state.screen !== 'work' || !READER_MODULES[state.activeModule]) return;
    if (!$('popup').hidden || !$('typoModal').hidden || !$('updateModal').hidden || !$('noteModal').hidden) return;
    const dw = $('navDrawer');
    if (dw && !dw.hidden && dw.classList.contains('open')) return;        // 抽屉开着不响应
    if (s.target && s.target.closest && s.target.closest('button, a, input, textarea, select, .tool-btn, .sw, .study-tab, .dw-item, .hl-tab')) return;
    const dir = dx < 0 ? 1 : -1;
    if (swipeTargetChapter(dir)) swipeFeedback(dir);
  }, { passive: true });
}

/* ============ 键盘翻页（反馈 #33，PC 端 ←/→ 切上下章） ============
   复用 swipeTargetChapter（与触屏横扫同一套边界/模块分派），只在阅读器工作区响应；
   下列情形一律让位：输入/可编辑焦点、弹窗、抽屉、有选区（防误触标注）、研读视图、
   听书模块（播放器自己用 ←/→ 调 ±5 秒）、路由就位进行中。 */
function bindKeyNav() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (state.screen !== 'work' || !READER_MODULES[state.activeModule]) return;
    if (state.activeModule === 'audio') return;
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (typeof Guide !== 'undefined' && Guide.isActive()) return;   // 新手引导自己用 ←/→ 翻步
    if (!$('popup').hidden || !$('typoModal').hidden || !$('updateModal').hidden || !$('noteModal').hidden) return;
    const dw = $('navDrawer');
    if (dw && !dw.hidden && dw.classList.contains('open')) return;
    if (document.body.classList.contains('mobile-study')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (_routeApplying || _routeBusy) return;
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (swipeTargetChapter(dir)) {
      e.preventDefault();   // 已翻页就别再让浏览器横向滚动
      swipeFeedback(dir);
    }
  });
}

/* ============ 分享当前位置（反馈 #34，长按顶栏标题） ============
   路由是 hash 的，当前位置本来就是可直接分享的网址：复制链接 / 系统分享 / 二维码三选一。
   二维码由 vendor/qrcode.js 本地生成（离线 APK 同样可用，不把网址发给第三方）。 */
const SHARE_PRESS_MS = 550;   // 长按判定阈值（短于系统的文本选择/呼出菜单）
let _sharePressTimer = null;
let _sharePressFired = false;   // 本次长按已触发分享 → 吞掉随后的 click（否则同时开抽屉）
let _sharePressAt = 0;          // 触发时刻：只吞紧跟其后的那一次 click（防陈旧标记误吞下一次正常点击）

function bindCrumbLongPress() {
  const crumb = document.querySelector('.crumb');
  if (!crumb) return;
  let start = null;
  const clear = () => {
    if (_sharePressTimer) { clearTimeout(_sharePressTimer); _sharePressTimer = null; }
    start = null;
  };
  const press = (e) => {
    // 只对「有位置可分享」的屏生效；crumb 内按钮（翻页）不参与
    if (state.screen !== 'work' && state.screen !== 'topic') return;
    if (e.target.closest('button')) return;
    const p = e.touches ? e.touches[0] : e;
    start = { x: p.clientX, y: p.clientY };
    _sharePressFired = false;
    if (_sharePressTimer) clearTimeout(_sharePressTimer);
    _sharePressTimer = setTimeout(() => {
      _sharePressTimer = null;
      _sharePressFired = true;
      _sharePressAt = Date.now();
      openSharePopup();
    }, SHARE_PRESS_MS);
  };
  const move = (e) => {
    if (!_sharePressTimer || !start) return;
    const p = e.touches ? e.touches[0] : e;
    if (Math.abs(p.clientX - start.x) > 10 || Math.abs(p.clientY - start.y) > 10) clear();
  };
  crumb.addEventListener('touchstart', press, { passive: true });
  crumb.addEventListener('touchmove', move, { passive: true });
  crumb.addEventListener('touchend', clear);
  crumb.addEventListener('touchcancel', clear);
  crumb.addEventListener('mousedown', press);
  crumb.addEventListener('mousemove', move);
  crumb.addEventListener('mouseup', clear);
  crumb.addEventListener('mouseleave', clear);
}

// 分享链接必须指向生产地址，不能用 location.origin：
// 本地预览是 http://127.0.0.1:8765，APK 的 WebView 默认是 http://localhost，
// 二者分享出去对方都打不开。生产入口见 AGENTS.md「部署（Cloudflare Pages）」节：
// study.duoban.xyz（CNAME → bible-study-7rb.pages.dev，大陆可直连）。
// 若线上恰好用 pages.dev 域名访问，则沿用当前域名，不需要写死两套。
const SHARE_SITE = 'https://study.duoban.xyz/';
function shareUrl() {
  const route = formatRoute();
  let base = SHARE_SITE;
  try {
    const h = location.hostname;
    if (h === 'bible-study-7rb.pages.dev') {
      base = location.origin + location.pathname;
      if (!base.endsWith('/')) base += '/';
    }
  } catch (e) { /* 跨域/无 location 时退回常量 */ }
  return base + (route || '');
}

// 当前位置的人类可读标题（顶栏两段拼起来）
function shareTitle() {
  const name = ($('bookName') || {}).textContent || '';
  const label = ($('chapterLabel') || {}).textContent || '';
  return [name, label].filter(Boolean).join(' ').trim();
}

function openSharePopup() {
  const url = shareUrl();
  const title = shareTitle();
  const qr = qrSvgHtml(url);
  openPopup('分享', `
    <div class="share-card">
      ${title ? `<div class="share-loc">${escapeHtml(title)}</div>` : ''}
      ${qr ? `<div class="share-qr">${qr}</div>` : ''}
      <div class="share-url">${escapeHtml(url)}</div>
      <div class="popup-actions">
        <button class="popup-btn" id="shareCopy">复制链接</button>
        ${navigator.share ? '<button class="popup-btn primary" id="shareSys">分享…</button>' : ''}
      </div>
    </div>`);
  const copy = $('shareCopy');
  if (copy) {
    copy.addEventListener('click', () => {
      const done = () => showToast('链接已复制');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, () => { fallbackCopy(url); done(); });
      } else {
        fallbackCopy(url);
        done();
      }
    });
  }
  const sys = $('shareSys');
  if (sys) {
    sys.addEventListener('click', () => {
      navigator.share({ title: title || document.title, url }).catch(() => null);
    });
  }
}

// 二维码 SVG（vendor/qrcode.js；库缺失或生成失败时返回空串，弹窗退化为复制链接）
function qrSvgHtml(text) {
  try {
    if (typeof qrcode !== 'function') return '';
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    // scalable：尺寸交给 CSS（手机上按容器宽度自适应，不写死像素）；
    // margin 4 个模块 = 扫码软件要求的静区，太小手机不好扫
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt: '分享二维码' });
  } catch (e) {
    return '';
  }
}

/* ============ 阅读器外壳 + 模块注册表 ============ */
/* 每个合集模块 = 一套三列阅读器配置。模块切换只发生在首页（⌂ → 点合集块 → enterModule）。 */
const READER_MODULES = {
  bible: {
    id: 'bible',
    title: '读经',
    enter() { setMobileView('read'); },
    renderNav() { renderDrawer(); },   // 层级导航统一走停靠抽屉（左栏已删）
    renderMain() { renderChapter(); },
    renderSide() { renderStudy(); },
    renderCrumb() {
      // 模块切换后显式写回读经位置（selectBook/selectChapter 也写，幂等）
      if (!state.currentBook) return;
      $('bookName').textContent = state.currentBook.name;
      setChapterLabel([{ text: `${state.currentChapter}章`, fixed: true }]);   // 章号是全部内容且必须完整（320–360px 放不下时由书卷名让位）
      renderChapterNav();
    },
    onMenu() { toggleDrawerDock(); },   // ☰：桌面=停靠列收起/展开，移动端=浮层抽屉
    onCrumbClick() { openNavDrawer(); },
  },
  lifereading: {
    id: 'lifereading',
    title: '生命读经',
    // 直接进上次篇目（LS_LR_LAST），无记录则第一卷第一篇；读经专属布局态归一化
    async enter(opts) {
      const last = load(LS_LR_LAST, null) || {};
      state.lrBookIndex = (opts && opts.bookIndex) || last.book || 1;
      state.lrArticleId = (opts && opts.articleId) || last.articleId || null;
      const bookIndex = state.lrBookIndex;
      // 首次进入读数据：未缓存时这里写 loading 占位（#38：提示归正文入口，不归 ensureLrVolume）
      showLrMainLoading(bookIndex);
      const vol = await ensureLrVolume(bookIndex);
      if (state.lrBookIndex !== bookIndex) return;
      if (!vol) { showLrMainError(bookIndex); showToast('该卷生命读经数据缺失'); return; }
      if (!vol.articles.some(a => a.id === state.lrArticleId)) state.lrArticleId = (vol.articles[0] || {}).id;
      state.studyFull = false;
      state.viewMode = 'default';
      applyLayout();
    },
    async renderNav() { renderDrawer(); },   // 停靠抽屉即左栏（含懒加载与搜索）
    async renderMain() {
      const bookIndex = state.lrBookIndex;
      showLrMainLoading(bookIndex);
      const vol = await ensureLrVolume(bookIndex);
      if (state.lrBookIndex !== bookIndex) return;
      if (!vol) { showLrMainError(bookIndex); return; }
      const art = vol.articles.find(a => a.id === state.lrArticleId);
      if (!art) return;
      // 渲染前自愈该篇标注（坐标系 = 源 content 全文）
      const anns = state.annotations.filter(x => x.type === 'lr' && x.book === state.lrBookIndex && x.articleId === art.id);
      if (healAnnotations(anns, art.content || '')) save(LS_ANNOTATIONS, state.annotations);
      const main = $('lrMain');
      main.innerHTML = '';
      main.appendChild(renderLrArticle(art, state.lrBookIndex));
    },
    renderSide() { renderLrSide(); },
    renderCrumb() {
      const vol = state.lrVolumes[state.lrBookIndex];
      const art = vol && vol.articles.find(a => a.id === state.lrArticleId);
      $('bookName').textContent = (vol && vol.name) || '';
      // 2026-11-10：源标题带「001第一篇 」双编号（创世记 120/120 篇都如此），crumb 又自己加
      // 「第N篇」，实测窄屏直接把篇名挤没（390px 只剩「第1篇 00」）。先剥数字化前缀（dwArtLabel）
      // 再剥中文序号（dwChapterLabel），与抽屉右栏同一套口径，消掉重复编号占宽。
      setChapterLabel(art ? [{ text: `第${art.id}篇`, fixed: true }, { text: dwChapterLabel(dwArtLabel(art.title)) }] : []);
    },
    onMenu() { toggleDrawerDock(); },
    onCrumbClick() { openNavDrawer(); },
    // 切走前解绑 #textCol 滚动高亮监听（防读经模块残留无效 listener）
    onLeave() {
      if (_lrSpy) { $('textCol').removeEventListener('scroll', _lrSpy); _lrSpy = null; }
    },
  },
  books: {
    id: 'books',
    title: '书报',
    async enter(opts) {
      await ensureBookSeriesIndex();
      const last = load(LS_BOOK_LAST, null) || {};
      if (opts && opts.series) state.bookSeries = opts.series;
      else if (last.series) state.bookSeries = last.series;
      else state.bookSeries = (state.bookSeriesIndex.series[0] || {}).id || 'ni';
      state.bookVolume = (opts && opts.volume) || last.volume || 1;
      state.bookBook = (opts && opts.book) || last.book || 0;
      state.bookChapter = (opts && opts.chapter) || last.chapter || 0;
      await ensureBookMeta();
      const vol = await ensureBookVolume(state.bookVolume);
      if (!vol) { showToast('该辑数据缺失'); return; }
      // 纲目策展数据预热：enterModule 的 renderMain/renderSide 是 Promise.all 并发分发，
      // 不预热则右栏会早于主区的懒加载完成、回退成 detectLrHeading 结果（2026-11-02 深链实测竞态）
      await Promise.all([
        ensureBookOutline(state.bookSeries, state.bookVolume),
        ensureBookSrcHeads(state.bookSeries, state.bookVolume),
      ]);
      const metaVol = state.bookMeta && state.bookMeta.volumes[state.bookVolume - 1];
      if (metaVol && state.bookBook >= metaVol.books.length) { state.bookBook = 0; state.bookChapter = 0; }
      const book = vol.books[state.bookBook];
      if (book && state.bookChapter >= book.chapters.length) state.bookChapter = 0;
      state.studyFull = false;
      state.viewMode = 'default';
      applyLayout();
    },
    async renderNav() { await ensureBookMeta(); renderDrawer(); },
    async renderMain() { await renderBookMain(); },
    renderSide() { renderBookSide(); },
    renderCrumb() {
      const metaVol = state.bookMeta && state.bookMeta.volumes[state.bookVolume - 1];
      const book = metaVol && metaVol.books[state.bookBook];
      $('bookName').textContent = (state.bookMeta && state.bookMeta.name) || '书报';
      // 分隔符「·」留在可省略段里：窄屏标题收缩成「灵修… 第1章」而不是「灵· 第1章」
      setChapterLabel(book ? [{ text: `${book.title} ·` }, { text: `第${state.bookChapter + 1}章`, fixed: true }] : []);
    },
    onMenu() { toggleDrawerDock(); },
    onCrumbClick() { openNavDrawer(); },
    // 切走前解绑 #textCol 滚动高亮监听（右栏纲目 spy，防其他模块残留无效 listener）
    onLeave() {
      if (_lrSpy) { $('textCol').removeEventListener('scroll', _lrSpy); _lrSpy = null; }
    },
  },
  morning: {
    id: 'morning',
    title: '听抄',
    async enter(opts) {
      await ensureMorningIndex();
      const last = load(LS_MORNING_LAST, null) || {};
      state.morningPeriod = (opts && opts.period) || last.period || (state.morningIndex.trainings[0] || {}).id || '';
      state.morningChapterId = (opts && opts.chapterId) || last.chapterId || 1;
      const periodId = state.morningPeriod;
      showMorningMainLoading(periodId);
      const data = await ensureMorningData(periodId);
      if (state.morningPeriod !== periodId) return;
      if (!data) {
        showMorningMainError(periodId);
        showToast('该期数据缺失');
        return;
      }
      if (!data.chapters.some(c => c.number === state.morningChapterId)) state.morningChapterId = (data.chapters[0] || {}).number || 1;
      state.studyFull = false;
      state.viewMode = 'default';
      applyLayout();
    },
    async renderNav() { await ensureMorningData(state.morningPeriod); renderDrawer(); },
    async renderMain() {
      const periodId = state.morningPeriod;
      showMorningMainLoading(periodId);
      const data = await ensureMorningData(periodId);
      if (state.morningPeriod !== periodId) return;
      if (!data) { showMorningMainError(periodId); return; }
      renderMorningMain();
    },
    renderSide() { renderMorningSide(); },
    renderCrumb() {
      const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === state.morningPeriod);
      const data = state.morningData[state.morningPeriod];
      const ch = data && data.chapters.find(c => c.number === state.morningChapterId);
      $('bookName').textContent = (t && (t.title || t.season)) || '听抄';
      setChapterLabel(ch ? [{ text: `第${ch.number}篇`, fixed: true }, { text: ch.title }] : []);
    },
    onMenu() { toggleDrawerDock(); },
    onCrumbClick() { openNavDrawer(); },
  },
  audio: {
    id: 'audio',
    title: '听书',
    // 直接进上次收听位置（LS_AUDIO_LAST）；位置只在「同一讲同一分片」时恢复播放秒数
    async enter(opts) {
      setMobileView('read');   // 移动端研读视图进听书会是白屏（textCol+studyCol 都隐藏且 pill 已隐藏）
      // 数据要下载完才 renderCrumb；先把 crumb 写成模块占位，免得慢网首进时顶栏还留着上一屏的章节名
      $('bookName').textContent = '听书';
      $('chapterLabel').textContent = '';
      await ensureAudioIndex();
      const last = load(LS_AUDIO_LAST, null) || {};
      const colls = (state.audioIndex && state.audioIndex.collections) || [];
      state.audioColl = (opts && opts.collection) || last.collection || (colls[0] || {}).id || null;
      if (!colls.some(c => c.id === state.audioColl)) state.audioColl = (colls[0] || {}).id || null;
      if (!state.audioSpeed) state.audioSpeed = 1;
      const d = await ensureAudioCollection(state.audioColl);
      if (!d) { showToast('听书合集数据缺失'); return; }
      const lecs = d.lectures || [];
      let n = (opts && opts.lecture) || last.lecture;
      if (!lecs.some(l => l.n === n)) n = (lecs[0] || {}).n;
      state.audioLecture = n;
      const lec = lecs.find(l => l.n === n);
      // 断点只在「同一合集 + 同一讲 + 同一分片」时恢复秒数——否则深链到另一合集的同号讲次
      // 会带着上个合集的播放位置去 seek
      const sameTrack = last.collection === state.audioColl && last.lecture === n
        && Number.isInteger(last.track);
      state.audioTrack = sameTrack ? Math.min(last.track, Math.max(0, (lec.tracks || []).length - 1)) : 0;
      state.audioResume = sameTrack ? (last.time || 0) : 0;
      if (last.speed) state.audioSpeed = +last.speed || 1;
      state.studyFull = false;
      state.viewMode = 'default';
      applyLayout();
    },
    async renderNav() { await ensureAudioIndex(); renderDrawer(); },
    renderMain() { renderAudioMain(); },
    renderSide() { /* 单列模块，无右栏 */ },
    renderCrumb() {
      const d = audioCollection(), lec = audioLectureData();
      $('bookName').textContent = (d && d.name) || '听书';
      setChapterLabel(lec ? [{ text: `第${lec.n}讲`, fixed: true }, { text: lec.title }] : []);
    },
    onMenu() { toggleDrawerDock(); },
    onCrumbClick() { openNavDrawer(); },
    // 离开模块：落盘；APK 有系统控制栏时继续播放（迷你播放条/通知栏仍可控制），网页版暂停
    // 只在位置有效时落盘：enter 失败（合集数据缺失）时 state.audioLecture 可能为空，
    // 无条件写会把有效断点覆盖成 {lecture:null}
    onLeave() {
      if (!state.audioEl) return;
      if (state.audioLecture && audioLectureData()) audioSavePos(true);
      if (!audioNative()) state.audioEl.pause();
    },
  },
  notes: {
    id: 'notes',
    title: '笔记管理',
    // 偏好初始化 + 重置会话态；不切移动端单视图（模块正文直接显示在 text-col）
    async enter() {
      const p = state.notesPrefs || {};
      state.notesSource = p.source || 'all';
      state.notesColor = p.color || 'all';
      state.notesSort = p.sort || 'book';
      state.notesQuery = '';
      state.notesSelectMode = false;
      state.notesSelected = new Set();
      state.notesGroup = null;
      state.notesSelectedItem = null;
      state.studyFull = false;
      state.viewMode = 'default';
      applyLayout();
      // 定位文案依赖书报元数据与听抄期索引（懒加载兜底）
      await ensureBookSeriesIndex();
      if (state.bookSeries) await ensureBookMeta();
      await ensureMorningIndex();
    },
    renderNav() { renderNotesTree(); renderDrawer(); },
    renderMain() { renderNotesList(); },
    renderSide() { renderNotesPanel(); },
    renderCrumb() {
      $('bookName').textContent = '笔记管理';
      $('chapterLabel').textContent = '';
    },
    onMenu() { toggleDrawerDock(); },
    onCrumbClick() { openNavDrawer(); },   // 移动端=开统一抽屉（桌面在 openNavDrawer 内对 notes 直接 return）
  },
};

// body-mod-{id} 类控制三列容器归属（bible 容器默认显示，其他模块容器由 CSS 切换）
function applyModuleBodyClass(id) {
  document.body.classList.remove('body-mod-bible', 'body-mod-lifereading', 'body-mod-books', 'body-mod-morning', 'body-mod-audio', 'body-mod-notes');
  if (id) document.body.classList.add('body-mod-' + id);
}

// 进入模块阅读器：状态初始化 + 三列渲染 + crumb（同模块再进入幂等，不重渲染）
async function enterModule(id, opts) {
  const mod = READER_MODULES[id];
  if (!mod) return;
  const firstEnter = state.activeModule !== id;
  if (firstEnter && state.activeModule && READER_MODULES[state.activeModule].onLeave) {
    READER_MODULES[state.activeModule].onLeave();
  }
  state.activeModule = id;
  applyModuleBodyClass(id);
  enterWork();
  audioSyncMini();   // 必须在 enterWork() 之后：门控要求 screen==='work'，之前调会让「从首页进阅读器」这条路条子不出现（CR 2026-11-09）
  // 面板开着时切模块：px 标签按新模块基准刷新（各模块基准字号不同）
  const typoPanel = $('typoModal');
  if (typoPanel && !typoPanel.hidden) syncTypoUI();
  if (firstEnter) {
    await mod.enter(opts);
    await Promise.all([mod.renderNav(), mod.renderMain(), mod.renderSide(), mod.renderCrumb()]);
    applyDrawerDock();   // 模块切换后重估停靠态（notes 隐藏停靠列，其他模块恢复）
  } else {
    // 同模块重入：位置可能没变（不触发 select*），但顶栏可能被别的屏幕（专题记录页）写过，
    // 必须无条件刷一次 crumb——「读原文」跳回本模块当前章时标题残留专题标签的根因
    await mod.renderCrumb();
  }
  // 冷启动 / 从首页进入 / 换模块时的位置恢复：
  // - 换模块：必须落到「该模块记录的位置」或顶部，不能留着上个模块的滚动偏移（那是别的单元的坐标）
  // - 同模块重入：只在仍停在顶部时补一次（init 后台预渲染那一次正文藏在 body.home 下，
  //   clientHeight=0 会早退），避免覆盖用户刚滚到的位置
  if (READ_POS_MODULES.includes(id) && state.screen === 'work') {
    const col = $('textCol');
    if (col && col.clientHeight) {
      if (firstEnter) resetReadingScroll(id);
      else if (col.scrollTop === 0) restoreReadingScroll(id);
    }
  }
  syncRoute();   // 模块进入/切换落定后同步 URL（首页块/搜索/全局笔记跳转共用此入口）
  // initRoute 的异步窗口里用户点了模块（_routeReady 仍 false、且不是 applyRoute 自己在就位）：
  // 用户的点击优先，记下来让 initRoute 别再拿深链把界面改回去（见 initRoute 的 _routeDeferred 分支）
  if (!_routeReady && !_routeApplying) _routeDeferred = true;
  // 阅读器新手导览：首次**主动**进入读经模块（不是 applyRoute 深链就位——那条路 _routeApplying=true）
  // 时自动弹一次（☰ + pill/右栏）。首页导览管选入口，这段管会读会查（Kimi 顾问结论）。
  if (id === 'bible' && !_routeApplying && typeof maybeAutoStartReaderGuide === 'function') {
    try { maybeAutoStartReaderGuide(); } catch (e) {}
  }
}

// 首页合集块点击委托 + 顶部搜索
// 阅读进度条（反馈 #10，晨读 app 同款）：绑定工作区唯一滚动容器 #textCol，
// 滚动时更新顶条宽度指示当前阅读进度；纯 UI 实时计算，不存储
function bindReadingProgress() {
  const bar = $('readingProgress');
  const scroller = visibleScroller();
  if (!bar || !scroller) return;
  scroller.addEventListener('scroll', () => updateReadingProgress(bar, scroller), { passive: true });
  // 专题屏自己的滚动条（换屏时也要刷新，免得进度线停在上一屏的位置）
  const topicCol = $('topicTextCol');
  if (topicCol) topicCol.addEventListener('scroll', () => updateReadingProgress(bar, visibleScroller()), { passive: true });
  const offCol = $('offlineTextCol');
  if (offCol) offCol.addEventListener('scroll', () => updateReadingProgress(bar, visibleScroller()), { passive: true });
  window.addEventListener('resize', () => updateReadingProgress(bar, visibleScroller()));
  updateReadingProgress(bar, scroller);
}

// 当前可见的正文滚动容器：阅读器 #textCol，专题 #topicTextCol
function visibleScroller() {
  if (state.screen === 'topic') return $('topicTextCol') || $('textCol');
  if (state.screen === 'offline') return $('offlineTextCol') || $('textCol');
  return $('textCol');
}

function updateReadingProgress(bar, scroller) {
  if (!bar || !scroller) return;
  const max = scroller.scrollHeight - scroller.clientHeight;
  bar.style.width = (max > 0 ? Math.min(100, (scroller.scrollTop / max) * 100) : 0) + '%';
}

/* ============ 阅读位置记忆（2026-11-09） ============
   重开 App / 刷新后回到上次读到的那一行。语义边界（用户定稿）：
   - 只记「最后读的那一个单元」，翻章仍然滚顶——翻到别的章时单元键不匹配，恢复自然落空；
   - 纯本地偏好，不入云同步（与 `LS_LAST`/`viewMode` 同类）；
   - 只覆盖四个有正文的模块（读经/生命读经/书报/听抄），听书是播放器没有可读正文。
   锚点不用绝对像素、也不用百分比：记「首个还没离开视口的块 + 相对它的滚动偏移」。
   换字号/行距/窗口宽度时锚点会移位，但这个偏移仍表示「从这个块又往下滚了多少」，
   比百分比稳（百分比在行高变化后会整段漂）。块身份复用渲染层已有的锚点：
   读经 `.vtext[data-verse]`，其余模块行 div 的 `data-base`（该行在源 content 的偏移）。 */
const READ_POS_MODULES = ['bible', 'lifereading', 'books', 'morning'];
const READ_MAIN = { bible: 'verseContainer', lifereading: 'lrMain', books: 'bookMain', morning: 'morningMain' };

// 单元键：模块 + 当前定位（与各模块的 LS_*_LAST 同基数，改一处要一起改）
function readingUnitKey(mod) {
  if (mod === 'bible') return state.currentBook ? `${state.currentBook.index}:${state.currentChapter}` : '';
  if (mod === 'lifereading') return (state.lrBookIndex != null && state.lrArticleId != null) ? `${state.lrBookIndex}:${state.lrArticleId}` : '';
  if (mod === 'books') return state.bookSeries ? `${state.bookSeries}:${state.bookVolume}:${state.bookBook}:${state.bookChapter}` : '';
  if (mod === 'morning') return state.morningPeriod ? `${state.morningPeriod}:${state.morningChapterId}` : '';
  return '';
}

// 可作锚点的块：读经用每节的 .vtext，其余用带 data-base 的行；都限定在「当前模块的主区」内
// （#textCol 里同时存在四套主区 DOM，按可见性取会拿到隐藏那套的 0 尺寸矩形）
function readingAnchorNodes(mod) {
  const box = $(READ_MAIN[mod] || '');
  if (!box) return [];
  return mod === 'bible' ? box.querySelectorAll('.vtext[data-verse]') : box.querySelectorAll('[data-base]');
}
function anchorKeyOf(mod, el) {
  return String(mod === 'bible' ? el.dataset.verse : el.dataset.base);
}

// 当前滚动位置对应的锚点：首个「底边还没离开容器顶」的块，加上它顶端在滚动内容里的位置
function readingAnchor(mod, col) {
  const nodes = readingAnchorNodes(mod);
  if (!nodes.length || !col.clientHeight) return null;
  const top = col.getBoundingClientRect().top;
  let node = nodes[0];
  for (const n of nodes) {
    if (n.getBoundingClientRect().bottom > top + 4) { node = n; break; }
  }
  return { key: anchorKeyOf(mod, node), offset: col.scrollTop + (node.getBoundingClientRect().top - top) };
}

// 存一次（force 保留给 pagehide / 离开工作区这类必须落盘的时机）
function saveReadingScroll() {
  if (state.screen !== 'work') return;
  const mod = state.activeModule;
  if (!READ_POS_MODULES.includes(mod)) return;
  const col = $('textCol');
  if (!col) return;
  const unit = readingUnitKey(mod);
  if (!unit) return;
  const a = readingAnchor(mod, col);
  if (!a) return;
  const all = load(LS_READ_POS, {}) || {};
  all[mod] = { u: unit, k: a.key, d: Math.round(col.scrollTop - a.offset), t: Date.now() };
  save(LS_READ_POS, all);
}

// 恢复到该模块记录的单元；单元不符 / 锚点已不存在 / 正文还不可见 → 返回 false，由调用方滚顶
function restoreReadingScroll(mod) {
  const col = $('textCol');
  if (!col || !col.clientHeight) return false;
  const unit = readingUnitKey(mod);
  if (!unit) return false;
  const rec = (load(LS_READ_POS, {}) || {})[mod];
  if (!rec || rec.u !== unit) return false;
  const nodes = readingAnchorNodes(mod);
  let node = null;
  for (const n of nodes) { if (anchorKeyOf(mod, n) === String(rec.k)) { node = n; break; } }
  // 记录指向的块已不存在（数据重导 / 章节内容变了）：按「回到该单元就滚顶」处理，
  // 不能停在上一屏残留的滚动位置（那是别的单元的偏移，读起来会莫名从中间开始）
  if (!node) { col.scrollTop = 0; return true; }
  const top = col.getBoundingClientRect().top;
  const target = Math.max(0, col.scrollTop + (node.getBoundingClientRect().top - top) + (rec.d || 0));
  col.scrollTop = target;
  // 布局尚未定型（字体/宽度未应用，内容高度还是 0）时这次会落空：下一帧按同一目标再对一次。
  // 只在「目标 > 0 但实际仍是 0」时补，避免与紧随其后的 scrollToVerse 平滑滚动打架。
  if (target > 0 && col.scrollTop === 0) {
    requestAnimationFrame(() => { if (col.clientHeight) col.scrollTop = target; });
  }
  return true;
}

// 换单元时的统一动作：能恢复到该单元上次的位置就恢复，否则滚顶（翻章滚顶即由此保证）
function resetReadingScroll(mod) {
  const col = $('textCol');
  if (!col) return;
  if (!restoreReadingScroll(mod)) col.scrollTop = 0;
}

function bindScrollRemember() {
  const col = $('textCol');
  if (!col) return;
  let t = 0;
  col.addEventListener('scroll', () => {
    clearTimeout(t);
    t = setTimeout(() => saveReadingScroll(), 350);   // 滚动停 350ms 落盘，不每帧写 localStorage
  }, { passive: true });
  const flush = () => { clearTimeout(t); saveReadingScroll(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
}


// 首页合集块点击委托 + 顶部搜索
// 磁贴是 role="button" tabindex="0"：键盘必须能激活（2026-11-09 评审 S3——只有 click 委托，
// Enter/Space 全无反应，键盘用户能 Tab 到入口却打不开）。统一走一次 click，行为与鼠标一致。
function bindTileKeys(el) {
  if (!el) return;
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const tile = e.target.closest('.home-block, .home-hist-item, .dw-hist-item');
    if (!tile || e.target !== tile) return;
    e.preventDefault();   // Space 不滚动页面
    tile.click();
  });
}
function bindHomeEvents() {
  $('homeGrid').addEventListener('click', (e) => {
    const tile = e.target.closest('.home-block');
    if (!tile) return;
    const c = COLLECTIONS.find(x => x.id === tile.dataset.entry);
    if (c && c.entry) c.entry();
  });
  bindTileKeys($('homeGrid'));
  // 专题（topics，记录块）：记录行是普通 hash 链接，由 popstate/hashchange → applyRoute 就位
  // 书报合集层：块点击 → series 直进阅读器；搜索 → 跨合集检索（篇目标题，数据来自各系列元数据缓存）
  $('bookHubGrid').addEventListener('click', (e) => {
    const tile = e.target.closest('.home-block');
    if (!tile) return;
    // 同模块重入（activeModule 已是 books）时 enterModule 幂等跳过 enter——
    // 必须走 openBookChapter 显式切系列/辑/章（内部处理 selectBookSeries）
    openBookChapter(1, 0, 0, tile.dataset.series);
  });
  bindTileKeys($('bookHubGrid'));
  const hubInput = $('bookHubSearch');
  const hubResults = $('bookHubSearchResults');
  if (hubInput) {
    let hubSeq = 0;
    let hubHits = [];
    const paint = (q) => {
      hubHits = [];
      if (!q) { hubResults.innerHTML = ''; return; }
      const terms = searchTerms(q);
      const r = searchBookTitles(q, 20);
      hubHits = flattenSearchItems(r.items);
      let html = r.items.map(h => renderSearchResultItem(h, terms)).join('');
      if (!html) html = '<div class="home-sr-item sr-none">无匹配结果</div>';
      else if (r.total > r.items.length) {
        html += `<div class="home-sr-item sr-none">共 ${r.total} 本，仅显示前 ${r.items.length} 本</div>`;
      }
      if (!state.bookSearchIndex) {
        html += '<div class="sr-loading"><span class="loading-spin"></span>书报目录加载中…</div>';
      }
      hubResults.innerHTML = html;
    };
    const run = async (q) => {
      const my = ++hubSeq;
      paint(q);   // 先用已缓存元数据出结果，索引补齐后再刷一次（慢网不空白）
      await ensureBookSearchIndex().catch(() => null);
      if (my === hubSeq && hubInput.value.trim() === q) paint(q);
    };
    hubInput.addEventListener('input', () => run(hubInput.value.trim()));
    hubResults.onclick = (e) => {
      const item = e.target.closest('.home-sr-item');
      if (!item || !item.dataset.k) return;
      const hit = hubHits.find(x => x.key === item.dataset.k);
      if (!hit) return;
      hubResults.innerHTML = '';
      hubInput.value = '';
      hit.go();
    };
  }
  // 其他标签页更新或清空存储时刷新首页；稳定位置键保证刷新前点击旧条目也不会错跳。
  window.addEventListener('storage', (e) => {
    if (e.storageArea === localStorage && (e.key === LS_HISTORY || e.key === null)) {
      renderHomeHistory();
      const drawer = $('navDrawer');
      if (!drawer.hidden && dwState.seg === 'history') renderDrawerHistory();
    }
  });
  $('homeHist').addEventListener('click', (e) => {
    if (e.target.closest('[data-hist-all]')) { openHomeHistoryAll(); return; }
    const item = e.target.closest('.home-hist-item');
    if (item) jumpHistory(findHistoryEntry(item.dataset.histKey));
  });
  bindTileKeys($('homeHist'));   // 历史条目同为 role=button tabindex=0（评审 S3）
  $('homeBtn').addEventListener('click', showHome);
  const input = $('homeSearch');
  const results = $('homeSearchResults');
  const searchBox = $('homeSearchBox');
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (_homeSearchOpen) syncRoute();
    timer = setTimeout(() => {
      if (q) runHomeSearch(q);
      else { results.innerHTML = ''; _homeSearchLast = []; }
    }, 150);
  });
  // 焦点即意图：提前拉全部系列元数据（632KB，br 约 200KB），输入时结果才跟得上
  input.addEventListener('focus', () => { openHomeSearch(); ensureBookSearchIndex().catch(() => null); });
  input.addEventListener('click', openHomeSearch);
  const closeBtn = $('homeSearchClose');
  if (closeBtn) closeBtn.addEventListener('click', () => closeHomeSearch());
  // 点击遮罩关闭搜索态；点击搜索浮层内部保持输入焦点与结果。
  $('homeView').addEventListener('click', (e) => {
    if (!_homeSearchOpen) return;
    if (e.target === $('homeView') || !searchBox.contains(e.target)) closeHomeSearch();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeHomeSearch();
      return;
    }
    if (e.key === 'Enter') {
      const first = results.querySelector('.home-sr-item[data-k]');
      if (first) first.click();
    }
  });
  results.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { openSearchResultsAll(more.dataset.more, input.value.trim()); return; }
    const item = e.target.closest('.home-sr-item');
    if (!item || !item.dataset.k) return;
    const hit = _homeSearchLast.find(x => x.key === item.dataset.k);
    if (!hit) return;
    _homeSearchSeq++;   // 作废在途补渲染，防止跳走后结果层又弹回
    results.innerHTML = '';
    _homeSearchLast = [];
    closeHomeSearchForNavigation();
    Promise.resolve(hit.go()).then(() => syncRoute());
  });
}

/* ============ 统一检索内核（2026-10-20） ============
   数据域：书报标题（32 系列 / 1041 本 / 17054 章，元数据懒加载后建一次索引）、
   经文与注解全文（启动即全量在内存，零额外下载）、我的标注、生命读经篇目、听抄篇目。
   规则：空白分词 AND；ASCII 不区分大小写；纯数字词按「书号」精确匹配（源侧真实编号：
   ezoe 书报号 / 倪文集册内 book_number，见 data/books/numbers.json。灵粮目录序号 sg/th/jd/xyzl
   已于 2026-11-03 移除——外部对不上且四系列互相撞号）。
   每个域返回 {items,total}：total 是裁剪前真实总数，下拉每组只展示前几条。 */
const SR_GROUP_LIMIT = 5;   // 首页下拉每组预览条数
const SR_CAP = 300;         // 单个域的内部上限（防极端查询把内存打满）

let _homeSearchSeq = 0;
let _homeSearchLast = [];   // 当前下拉的扁平结果（点击按 key 找回 go）

function searchTerms(q) {
  return String(q == null ? '' : q).trim().toLowerCase().split(/\s+/).filter(Boolean);
}

// 命中词高亮：先在原文上定位（小写比较），逐段转义后包 <mark>。
// 不能先 escapeHtml 再匹配——实体化后下标会错位，还可能把 &amp; 拆开。
function highlightHtml(text, terms) {
  const raw = String(text == null ? '' : text);
  if (!terms || !terms.length) return escapeHtml(raw);
  const lower = raw.toLowerCase();
  const spans = [];
  terms.forEach((t) => {
    let i = lower.indexOf(t);
    while (i !== -1) {
      spans.push([i, i + t.length]);
      i = lower.indexOf(t, i + t.length);
    }
  });
  if (!spans.length) return escapeHtml(raw);
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const last = merged[merged.length - 1];
    if (spans[i][0] <= last[1]) last[1] = Math.max(last[1], spans[i][1]);
    else merged.push(spans[i]);
  }
  let out = '', pos = 0;
  merged.forEach(([a, b]) => {
    out += escapeHtml(raw.slice(pos, a)) + '<mark class="sr-hit">' + escapeHtml(raw.slice(a, b)) + '</mark>';
    pos = b;
  });
  return out + escapeHtml(raw.slice(pos));
}

function matchAllTerms(hay, terms) {
  for (let i = 0; i < terms.length; i++) if (!hay.includes(terms[i])) return false;
  return true;
}

/* ---- 书号（源侧真实编号）---- */
async function ensureBookNumbers() {
  if (state.bookNumbers) return state.bookNumbers;
  if (state.bookNumbersTries >= 2) return null;   // 离线时别每次按键都重试
  state.bookNumbersTries++;
  try { state.bookNumbers = await fetchJSON('data/books/numbers.json'); }
  catch (e) { state.bookNumbers = null; /* 不缓存失败，下次检索再试（标题检索不受影响） */ }
  return state.bookNumbers;
}

/* ---- 统一书号目录（build-booknums.py 产物；路线 A：书号→多源正文的检索映射）----
   data/books/booknums.json = {version, books:[{num,title,cat,chapters,status,entries,note}]}
   status: mapped=库内有书（entries 为主入口，同号多书多条）/ merged=已并入（entries 指向目标，
   可带 chapter 精确落点）/ missing=库内无 / ambiguous=待核。纯数字检索词命中「任何号」都能
   给出对应结果——即使该号的书挂在无号系列（如 sg 的包罗万有的基督 → 2039）。 */
async function ensureBookCatalog() {
  if (state.bookCatalog) return state.bookCatalog;
  if (state.bookCatalogTries >= 2) return null;
  state.bookCatalogTries++;
  try { state.bookCatalog = await fetchJSON('data/books/booknums.json'); }
  catch (e) { state.bookCatalog = null; }
  return state.bookCatalog;
}
function bookCatalogOf(num) {
  const cat = state.bookCatalog;
  if (!cat || !cat.books) return null;
  return cat.books.find(b => String(b.num) === String(num)) || null;
}

// 编号优先级：元数据 b.num（将来内容重导后自带）→ numbers.json（当前产物）
function bookNumOf(series, volume, book) {
  const meta = seriesMeta(series);
  const mb = meta && meta.volumes[volume - 1] && meta.volumes[volume - 1].books[book];
  if (mb && mb.num) return mb.num;
  const rows = (state.bookNumbers || {})[series] || [];
  const hit = rows.find(r => r[0] === volume && r[1] === book);
  return hit ? hit[2] : 0;
}

/* ---- 书报章级索引（全部系列）；搜索结果阶段再按书聚合 ---- */
async function ensureBookSearchIndex() {
  // 书号表上次没取到时允许重建（否则一次网络抖动会让本次会话永久搜不到书号）
  if (state.bookSearchIndex && !state.bookSearchNeedsNumbers) return state.bookSearchIndex;
  if (state.bookSearchPending) return state.bookSearchPending;
  if (state.bookSearchFailed && state.bookSearchAttempts >= 3) return state.bookSearchIndex;
  state.bookSearchFailed = false;
  state.bookSearchAttempts++;
  state.bookSearchPending = (async () => {
    try {
      await ensureBookSeriesIndex();
      const list = (state.bookSeriesIndex && state.bookSeriesIndex.series) || [];
      // 清单/元数据全挂时必须留下 null（[] 是 truthy，会永久禁用书报检索）
      if (!list.length) { state.bookSearchFailed = true; return null; }
      await Promise.all(list.map(s => prefetchSeriesMeta(s.id)));
      if (!list.some(s => seriesMeta(s.id))) { state.bookSearchFailed = true; return null; }
      await ensureBookNumbers();
      await ensureBookCatalog();
      state.bookSearchNeedsNumbers = (!state.bookNumbers && state.bookNumbersTries < 2) || (!state.bookCatalog && state.bookCatalogTries < 2);
      buildBookSearchIndex();
    } catch (e) {
      state.bookSearchFailed = true;
    } finally {
      state.bookSearchPending = null;
    }
    return state.bookSearchIndex;
  })();
  return state.bookSearchPending;
}

// 索引仍按章保存，避免增大下载量；展示时将同一本书的命中合为一张书卡。
function buildBookSearchIndex() {
  const items = [];
  if (!(state.bookSeriesIndex && (state.bookSeriesIndex.series || []).length)) return null;
  ((state.bookSeriesIndex && state.bookSeriesIndex.series) || []).forEach((s) => {
    const meta = seriesMeta(s.id);
    if (!meta) return;
    (meta.volumes || []).forEach((v, vi) => {
      (v.books || []).forEach((b, bi) => {
        const num = b.num || bookNumOf(s.id, vi + 1, bi);
        const bt = String(b.title || '');
        const head = `${s.name || s.id} ${v.title || ''} ${bt} ${num || ''}`.toLowerCase();
        (b.chapters || []).forEach((ct, ci) => {
          const ctl = String(ct || '').toLowerCase();
          items.push({
            s: s.id, sn: s.name || s.id, vt: v.title || '', bt,
            ct: String(ct || ''), btl: bt.toLowerCase(), ctl,
            v: vi + 1, b: bi, c: ci, num,
            hay: head + ' ' + ctl,
          });
        });
      });
    });
  });
  state.bookSearchIndex = items;
  return items;
}

// 匹配即打分：词都须出现在 haystack（AND）。书号精确 +100、书/章标题 +50；
// 系列名或辑名单独命中不算书报结果，避免「福音」把整套系列的章节都带出来。
function bookEntryScore(e, terms) {
  let score = 0, titleHit = false, numHit = false, contentHit = false;
  for (let i = 0; i < terms.length; i++) {
    const t = terms[i];
    if (!e.hay.includes(t)) return -1;
    if (/^\d+$/.test(t) && e.num && String(e.num) === t) {
      numHit = true;
      contentHit = true;
      continue;
    }
    if (e.btl.includes(t) || e.ctl.includes(t)) {
      titleHit = true;
      contentHit = true;
    }
  }
  if (!contentHit) return -1;
  if (numHit) score += 100;
  if (titleHit) score += 50;
  return score;
}

// 书号目录命中的条目：把统一书号目录（booknums.json）的一条 → 检索结果 item。
// mapped：entries 全是主入口（同号多书折叠成一条结果，label 带「N 部」提示，go 进第一个）；
// merged：已并入（有 chapter 落点就跳该章，否则提示无法直达，不跳母书开头）；
// missing/ambiguous：只给状态提示（无正文入口，不伪造定位）。
function bookCatalogItem(c, terms) {
  const cn = `#${c.num} ${c.title}`;
  if (c.status === 'mapped' && c.entries && c.entries.length) {
    const ents = c.entries;
    const first = ents[0];
    const bkName = (e) => {
      const meta = seriesMeta(e.series);
      const bk = meta && meta.volumes && meta.volumes[e.volume - 1] && meta.volumes[e.volume - 1].books[e.book];
      return (bk && bk.title) || '';
    };
    const multi = ents.length > 1 ? ` · ${ents.length} 部` : '';
    const firstTitle = ents.length > 1 ? `（进入第 1 部：${bkName(first)}）` : '';
    return {
      key: `bn:${c.num}`, loc: `书号目录${multi}`, label: `${cn}${multi}${firstTitle}`,
      go: () => {
        if (ents.length === 1) openBookChapter(first.volume, first.book, first.chapter || 0, first.series);
        else openBookChapter(first.volume, first.book, 0, first.series);
      },
    };
  }
  if (c.status === 'merged' && c.entries && c.entries.length) {
    const t = c.entries[0];
    return {
      key: `bn:${c.num}`, loc: '书号目录 · 已并入', label: `${cn}（已并入）`,
      go: () => {
        if (t.chapter != null) openBookChapter(t.volume, t.book, t.chapter, t.series);
        else if (typeof showToast === 'function') {
          const meta = seriesMeta(t.series);
          const bk = meta && meta.volumes && meta.volumes[t.volume - 1] && meta.volumes[t.volume - 1].books[t.book];
          const name = (bk && bk.title) || '相关书报';
          showToast(`《${c.title}》已并入《${name}》，无单章落点`);
          if (meta) openBookChapter(t.volume, t.book, 0, t.series);
        }
      },
    };
  }
  if (c.status === 'ambiguous') {
    return {
      key: `bn:${c.num}`, loc: '书号目录 · 待核', label: `${cn}（待核 — 多候选，未定主版本）`,
      go: () => { if (typeof showToast === 'function') showToast('该书号多候选待核，暂不自动定位'); },
    };
  }
  return {
    key: `bn:${c.num}`, loc: '书号目录 · 未收录', label: `${cn}（库内暂无此书）`,
    go: () => { if (typeof showToast === 'function') showToast('该书号库内暂无正文'); },
  };
}

// 书号目录用于书号与书名检索；系列名、辑名不混入书名字段，避免放大通用词结果。
function catalogEntryTitles(c) {
  const titles = [String(c.title || '').toLowerCase()];
  ((c.entries) || []).forEach((e) => {
    const meta = seriesMeta(e.series);
    const bk = meta && meta.volumes && meta.volumes[e.volume - 1]
      && meta.volumes[e.volume - 1].books && meta.volumes[e.volume - 1].books[e.book];
    if (bk && bk.title) titles.push(String(bk.title).toLowerCase());
  });
  return [...new Set(titles.filter(Boolean))];
}

function bookSearchKey(series, volume, book) {
  return `${series}:${volume}:${book}`;
}

function bookChapterTotal(e) {
  const meta = seriesMeta(e.s);
  const book = meta && meta.volumes && meta.volumes[e.v - 1]
    && meta.volumes[e.v - 1].books && meta.volumes[e.v - 1].books[e.b];
  return (book && book.chapters && book.chapters.length) || 0;
}

function searchBookTitles(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const queryText = terms.join(' ');
  const groups = new Map();
  (state.bookSearchIndex || []).forEach((e, order) => {
    const score = bookEntryScore(e, terms);
    if (score < 0) return;
    const numHit = terms.some(t => /^\d+$/.test(t) && e.num && String(e.num) === t);
    const textTerms = terms.filter(t => !( /^\d+$/.test(t) && e.num && String(e.num) === t ));
    const titleMatch = textTerms.length > 0 && textTerms.every(t => e.btl.includes(t));
    const exactTitle = titleMatch && e.btl === queryText;
    const chapterTerms = textTerms;
    const chapterHit = chapterTerms.some(t => e.ctl.includes(t));
    const rank = numHit ? 1000 : exactTitle ? 980 : titleMatch ? 900 : chapterHit ? 700 : 600;
    const key = bookSearchKey(e.s, e.v, e.b);
    let group = groups.get(key);
    if (!group) {
      group = {
        e, order, score, rank, titleMatch: false, chapters: new Map(),
      };
      groups.set(key, group);
    }
    if (rank > group.rank) { group.e = e; group.order = order; group.rank = rank; }
    group.score = Math.max(group.score, score);
    group.titleMatch = group.titleMatch || titleMatch;
    if (chapterHit) {
      const item = {
        key: `bk:${e.s}:${e.v}:${e.b}:${e.c}`,
        loc: `${e.sn} · ${e.vt}`,
        label: `第${e.c + 1}章 ${e.ct}`,
        s: e.s, v: e.v, b: e.b, c: e.c,
        go: () => openBookChapter(e.v, e.b, e.c, e.s),
      };
      group.chapters.set(item.key, item);
    }
  });

  const hits = [];
  const suppressed = new Set();
  const cat = state.bookCatalog;
  if (cat && cat.books) {
    cat.books.forEach((c, order) => {
      const titleCandidates = catalogEntryTitles(c);
      const numHit = terms.some(t => /^\d+$/.test(t) && String(c.num) === t);
      const matchedTitle = titleCandidates.find(title => terms.every(t =>
        (/^\d+$/.test(t) && String(c.num) === t) || title.includes(t)));
      if (!matchedTitle) return;
      const item = bookCatalogItem(c, terms);
      const exactTitle = matchedTitle === queryText;
      const rank = numHit ? 1000 : exactTitle ? 980 : 920;
      const chapters = new Map();
      ((c.entries) || []).forEach((entry) => {
        const key = bookSearchKey(entry.series, entry.volume, entry.book);
        const group = groups.get(key);
        if (!group) return;
        suppressed.add(key);
        group.chapters.forEach((chapter) => chapters.set(chapter.key, chapter));
      });
      item.rank = rank;
      item.order = order;
      item.summary = numHit ? '书号命中' : chapters.size ? `书名命中 · 命中 ${chapters.size} 章` : '书名命中';
      item.chapters = [...chapters.values()];
      hits.push({ item, rank, order });
    });
  }

  groups.forEach((group, key) => {
    if (suppressed.has(key)) return;
    const e = group.e;
    const chapters = [...group.chapters.values()];
    const totalChapters = bookChapterTotal(e);
    const item = {
      key: `bk:${e.s}:${e.v}:${e.b}`,
      loc: `${e.sn} · ${e.vt}`,
      label: `${e.num ? '#' + e.num + ' ' : ''}${e.bt}`,
      summary: group.titleMatch ? `书名命中 · 共 ${totalChapters} 章`
        : `命中 ${chapters.length} 章`,
      chapters, s: e.s, v: e.v, b: e.b,
      go: () => openBookChapter(e.v, e.b, group.titleMatch ? 0 : (chapters[0] ? chapters[0].c : e.c), e.s),
    };
    hits.push({ item, rank: group.rank, order: group.order });
  });

  // 完整输入系列名时给一个系列入口；普通词只命中书名/章名，不按系列名扩散成大量结果。
  const seriesList = (state.bookSeriesIndex && state.bookSeriesIndex.series) || [];
  seriesList.forEach((series, i) => {
    const name = String(series.name || '').toLowerCase();
    if (queryText !== name && queryText !== String(series.id || '').toLowerCase()) return;
    const item = {
      key: `bs:${series.id}`, loc: '书报系列', label: series.name || series.id,
      summary: '进入系列目录', go: () => openBookSeries(series.id),
    };
    hits.push({ item, rank: 950, order: Number.MAX_SAFE_INTEGER - seriesList.length + i });
  });

  hits.sort((a, b) => b.rank - a.rank || a.order - b.order);
  const cap = limit || SR_CAP;
  out.total = hits.length;
  out.items = hits.slice(0, cap).map(h => h.item);
  return out;
}


/* ---- 经文 / 注解全文 ---- */
const VERSE_MARK_RE = /\{\d+\}|\[[a-z]+\]/g;   // 注脚 {N} / 串珠 [a-z] 标记
const VERSE_KEY_RE = /^([^\d]+)(\d+):(\d+)([上下]?)$/;

function stripVerseMarks(s) {
  return String(s == null ? '' : s).replace(VERSE_MARK_RE, '');
}

function parseVerseKey(k) {
  const m = VERSE_KEY_RE.exec(k || '');
  if (!m) return null;
  const b = state.books.find(x => x.acronym === m[1]);
  if (!b) return null;
  return { book: b.index, chapter: +m[2], verse: +m[3], half: m[4] || '' };
}

function ensureVerseSearchIndex() {
  if (state.verseSearchIndex) return state.verseSearchIndex;
  if (!state.bibleText) return null;
  const list = [];
  for (const k in state.bibleText) {
    list.push({ k, t: stripVerseMarks(state.bibleText[k]).toLowerCase() });
  }
  state.verseSearchIndex = list;
  return list;
}

function ensureNoteSearchIndex() {
  if (state.noteSearchIndex) return state.noteSearchIndex;
  if (!state.bibleNotes) return null;
  const list = [];
  for (const k in state.bibleNotes) {
    const obj = state.bibleNotes[k] || {};
    for (const seq in obj) {
      if (!obj[seq]) continue;
      list.push({ k, n: +seq, t: stripVerseMarks(obj[seq]).toLowerCase() });
    }
  }
  state.noteSearchIndex = list;
  return list;
}

// 命中片段：以首个命中词为中心前后各取 span 字（中文正文需要上下文才有用）
function snippetAround(text, terms, span) {
  const w = span || 18;
  const lower = text.toLowerCase();
  let at = -1;
  terms.forEach((t) => {
    const i = lower.indexOf(t);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  });
  if (at === -1) return text.slice(0, w * 2);
  const a = Math.max(0, at - w), b = Math.min(text.length, at + w);
  return (a > 0 ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '');
}

function searchScripture(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const idx = ensureVerseSearchIndex();
  if (!idx) return out;
  const hits = [];
  for (let i = 0; i < idx.length; i++) {
    const e = idx[i];
    if (!matchAllTerms(e.t, terms)) continue;
    out.total++;
    if (hits.length < (limit || SR_CAP)) hits.push(e);
  }
  out.items = hits.map((e) => {
    const p = parseVerseKey(e.k);
    if (!p) return null;
    return {
      key: 'vs:' + e.k,
      loc: `${bookName(p.book)} ${p.chapter}:${p.verse}${p.half}`,
      label: snippetAround(e.t, terms),
      go: async () => {
        await enterModule('bible');
        if (state.currentBook.index !== p.book) await selectBook(p.book, p.chapter);
        else if (state.currentChapter !== p.chapter) await selectChapter(p.chapter);
        jumpToVerse(p.chapter, p.verse, p.half);
      },
    };
  }).filter(Boolean);
  return out;
}

function searchFootnotes(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const idx = ensureNoteSearchIndex();
  if (!idx) return out;
  const hits = [];
  for (let i = 0; i < idx.length; i++) {
    const e = idx[i];
    if (!matchAllTerms(e.t, terms)) continue;
    out.total++;
    if (hits.length < (limit || SR_CAP)) hits.push(e);
  }
  out.items = hits.map((e) => {
    const p = parseVerseKey(e.k);
    if (!p) return null;
    return {
      key: `fn:${e.k}:${e.n}`,
      loc: `${bookName(p.book)} ${p.chapter}:${p.verse}${p.half} 注${e.n}`,
      label: snippetAround(e.t, terms),
      go: async () => {
        await enterModule('bible');
        if (state.currentBook.index !== p.book) await selectBook(p.book, p.chapter);
        else if (state.currentChapter !== p.chapter) await selectChapter(p.chapter);
        scrollToVerse(p.verse, p.half);
        showFootnotePopup(e.n, e.k);
      },
    };
  }).filter(Boolean);
  return out;
}

/* ---- 我的标注 / 生命读经篇目 / 听抄篇目 ---- */
function searchAnnotations(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const hits = [];
  state.annotations.forEach((a) => {
    const hay = `${a.text || ''} ${a.note || ''}`.toLowerCase();
    if (!matchAllTerms(hay, terms)) return;
    out.total++;
    if (hits.length < (limit || SR_CAP)) hits.push(a);
  });
  out.items = hits.map(a => ({
    key: 'ann:' + a.id,
    loc: hlLocText(a),
    label: (a.note || a.text || '').slice(0, 40),
    go: async () => {
      await enterModule('bible');
      await navigateToAnnotation(a);
    },
  }));
  return out;
}

function searchLrTitles(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  // 全量索引（1990 条）就绪前退回已缓存卷，保证首帧也有结果
  const pool = [];
  if (state.lrTitleIndex) {
    state.lrTitleIndex.flat.forEach(t => pool.push(t));
  } else {
    Object.values(state.lrVolumes).forEach((v) => {
      (v.articles || []).forEach(a => pool.push({ book: v.bookIndex, id: a.id, title: a.title || '', volName: v.name || '' }));
    });
  }
  const hits = [];
  pool.forEach((t) => {
    if (!matchAllTerms(String(t.title || '').toLowerCase(), terms)) return;
    out.total++;
    if (hits.length < (limit || SR_CAP)) hits.push(t);
  });
  out.items = hits.map(t => ({
    key: `lr:${t.book}:${t.id}`,
    loc: `${t.volName} · 生命读经`,
    label: t.title,
    go: () => openLrArticle(t.book, { id: t.id }),
  }));
  return out;
}

function searchMorningTitles(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const hits = [];
  Object.keys(state.morningData).forEach((pid) => {
    const d = state.morningData[pid] || {};
    (d.chapters || []).forEach((c) => {
      if (!matchAllTerms(String(c.title || '').toLowerCase(), terms)) return;
      out.total++;
      if (hits.length < (limit || SR_CAP)) hits.push({ pid, n: c.number, title: c.title, pname: d.title || pid });
    });
  });
  out.items = hits.map(h => ({
    key: `mr:${h.pid}:${h.n}`,
    loc: `${h.pname} · 听抄`,
    label: h.title,
    go: () => openMorningArticle(h.pid, h.n),
  }));
  return out;
}

// 「创24 / 创世记24」→ 读经跳转项（同步命中，不依赖任何索引；首页首帧就有结果）
function parseBookChapterQuery(q) {
  const m = String(q == null ? '' : q).trim().match(/^([\u4e00-\u9fa5]{1,6})\s*(\d{1,3})$/);
  if (!m) return null;
  const idx = resolveBookAlias(m[1]);
  if (!idx) return null;
  const b = state.books.find(x => x.index === idx);
  const ch = parseInt(m[2], 10);
  if (!b || !(ch >= 1 && ch <= b.chapters)) return null;
  return {
    key: `bible:${idx}:${ch}`, loc: '读经', label: `${b.name} 第${ch}章`,
    book: idx, chapter: ch,
    go: () => { enterModule('bible'); selectBook(idx, ch); setMobileView('read'); },
  };
}

/* ---- 首页检索：分组收集 + 渲染 ---- */
const SR_KIND_LABEL = {
  bible: '读经', books: '书报', lr: '生命读经',
  verse: '经文', fn: '注解', ann: '我的笔记', morning: '听抄', audio: '听书', topic: '专题',
};

function collectHomeHits(q) {
  const groups = [];
  const push = (kind, r) => { if (r && r.items.length) groups.push({ kind, label: SR_KIND_LABEL[kind], items: r.items, total: r.total }); };
  const bc = parseBookChapterQuery(q);
  if (bc) push('bible', { items: [bc], total: 1 });
  // 首页以找书报为主；明确的经文位置查询仍把读经直达放在第一组。
  push('books', searchBookTitles(q, SR_GROUP_LIMIT));
  push('lr', searchLrTitles(q, SR_GROUP_LIMIT));
  push('verse', searchScripture(q, SR_GROUP_LIMIT));
  push('fn', searchFootnotes(q, SR_GROUP_LIMIT));
  push('ann', searchAnnotations(q, SR_GROUP_LIMIT));
  push('morning', searchMorningTitles(q, SR_GROUP_LIMIT));
  push('audio', searchAudioTitles(q, SR_GROUP_LIMIT));
  return groups;
}

function flattenSearchItems(items) {
  const out = [];
  (items || []).forEach((item) => {
    out.push(item);
    (item.chapters || []).forEach(chapter => out.push(chapter));
  });
  return out;
}

function renderSearchResultItem(it, terms) {
  const row = (item, cls) => `<div class="home-sr-item${cls ? ' ' + cls : ''}" data-k="${escapeHtml(item.key)}">` +
    (item.loc ? `<span class="sr-loc">${escapeHtml(item.loc)}</span>` : '') +
    `<span class="sr-label">${highlightHtml(item.label, terms)}</span>` +
    (item.summary ? `<span class="sr-book-summary">${escapeHtml(item.summary)}</span>` : '') + '</div>';
  if (!it.chapters || !it.chapters.length) return row(it, it.s || it.key.startsWith('bn:') || it.key.startsWith('bs:') ? 'sr-book-card' : '');
  const children = it.chapters.slice(0, 5).map(ch => row(ch, 'sr-book-chapter')).join('');
  const remaining = it.chapters.length > 5
    ? `<div class="sr-book-chapter-foot">另有 ${it.chapters.length - 5} 章匹配</div>` : '';
  return `<div class="sr-book-result">${row(it, 'sr-book-card')}` +
    `<details class="sr-book-matches"><summary>查看匹配章节（${it.chapters.length}）</summary>${children}${remaining}</details></div>`;
}

function searchByKind(kind, q, limit) {
  if (kind === 'books') return searchBookTitles(q, limit);
  if (kind === 'lr') return searchLrTitles(q, limit);
  if (kind === 'verse') return searchScripture(q, limit);
  if (kind === 'fn') return searchFootnotes(q, limit);
  if (kind === 'ann') return searchAnnotations(q, limit);
  if (kind === 'morning') return searchMorningTitles(q, limit);
  if (kind === 'audio') return searchAudioTitles(q, limit);
  return { items: [], total: 0 };
}

function renderHomeSearch(q) {
  const results = $('homeSearchResults');
  const terms = searchTerms(q);
  const groups = collectHomeHits(q);
  const flat = [];
  let html = '';
  const bc = parseBookChapterQuery(q);
  const openKind = bc ? 'bible' : (groups.some(g => g.kind === 'books') ? 'books' : (groups[0] && groups[0].kind));
  groups.forEach((g) => {
    const open = g.kind === openKind ? ' open' : '';
    html += `<details class="sr-group" data-g="${g.kind}"${open}>` +
      `<summary class="sr-group-head"><span>${g.label}</span><span class="sr-count">${g.total}</span></summary>` +
      '<div class="sr-group-body">';
    g.items.forEach((it) => {
      flat.push(...flattenSearchItems([it]));
      html += renderSearchResultItem(it, terms);
    });
    if (g.total > g.items.length) {
      html += `<div class="home-sr-item sr-more" data-more="${g.kind}">查看全部 ${g.total} ${g.kind === 'books' ? '本' : '条'} ›</div>`;
    }
    html += '</div></details>';
  });
  if (!groups.length) {
    html = (state.bookSearchIndex || state.bookSearchFailed)
      ? '<div class="home-sr-item sr-none">无匹配结果</div>'
      : '<div class="sr-loading"><span class="loading-spin"></span>检索目录加载中…</div>';
  } else if (!state.bookSearchIndex && !state.bookSearchFailed) {
    html += '<div class="sr-loading"><span class="loading-spin"></span>书报目录加载中…</div>';
  }
  _homeSearchLast = flat;
  results.innerHTML = html;
}


// 首帧同步出结果（已缓存数据 + 经文/注解全文），索引补齐后再刷一次。
// seq 守卫防慢请求回写；输入已变则丢弃本次补渲染。
async function runHomeSearch(q) {
  const my = ++_homeSearchSeq;
  renderHomeSearch(q);
  const pending = [];
  // needsNumbers：上次建索引时书号表没取到，继续输入也再试一次（tries 上限在 ensureBookNumbers 内）
  if (!state.bookSearchIndex || state.bookSearchNeedsNumbers) pending.push(ensureBookSearchIndex().catch(() => null));
  if (!state.lrTitleIndex) pending.push(ensureLrTitleIndex().catch(() => null));
  if (!state.morningAllDone) pending.push(ensureMorningAll().catch(() => null));
  if (!state.audioAllDone) pending.push(ensureAudioAll().catch(() => null));
  if (!pending.length) return;
  await Promise.all(pending);
  if (my !== _homeSearchSeq) return;
  const input = $('homeSearch');
  if (!input || input.value.trim() !== q) return;
  renderHomeSearch(q);
}

// 「查看全部」弹窗：复用 popup 栈，条目点击才跳转（列表只浏览）
function openSearchResultsAll(kind, q) {
  if (!q) return;
  const terms = searchTerms(q);
  const r = searchByKind(kind, q, 200);
  if (!r.items.length) return;
  const allHits = flattenSearchItems(r.items);
  const rows = r.items.map(it => renderSearchResultItem(it, terms)).join('');
  const unit = kind === 'books' ? '本' : '条';
  openPopup(`${SR_KIND_LABEL[kind] || '搜索'} · ${r.total} ${unit}`,
    `<div class="sr-all">${rows}</div>` +
    (r.total > r.items.length ? `<div class="sr-all-foot">仅显示前 ${r.items.length} ${unit}，可细化关键词</div>` : ''));
  $('popupBody').querySelectorAll('.home-sr-item[data-k]').forEach((el) => {
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    const go = () => {
      const hit = allHits.find(x => x.key === el.dataset.k);
      closePopupAll();
      if (!hit) return;
      closeHomeSearchForNavigation();
      Promise.resolve(hit.go()).then(() => syncRoute());
    };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      e.preventDefault();
      go();
    });
  });
}

// 听抄全量（0.7MB）：首页搜索要能搜到所有期的篇目，而不是只搜已加载期
async function ensureMorningAll() {
  const idx = await ensureMorningIndex();
  const list = await Promise.all(((idx && idx.trainings) || []).map(t => ensureMorningData(t.id)));
  state.morningAllDone = list.every(Boolean);   // 有期失败则下次检索重试
  return idx;
}

// 书卷名/缩写 → book index（复用 REF_ALIASES 全名/简称/缩写映射）
function resolveBookAlias(name) {
  for (const alias of _refAliasesSorted) {
    if (name.startsWith(alias)) {
      const acr = REF_ALIASES[alias];
      const b = state.books.find(x => x.acronym === acr);
      if (b) return b.index;
    }
  }
  return null;
}

function bookName(index) {
  const b = state.books.find(x => x.index === index);
  return b ? b.name : `第${index}卷`;
}

// 上一章/下一章（顶栏 crumb 两侧，同卷内翻页，到卷首/卷尾禁用，不跨卷）
function renderChapterNav() {
  const ch = state.currentChapter;
  const total = state.currentBook.chapters;
  const prev = $('prevChBtn');
  const next = $('nextChBtn');
  prev.disabled = ch <= 1;
  prev.onclick = () => { if (ch > 1) selectChapter(ch - 1); };
  next.disabled = ch >= total;
  next.onclick = () => { if (ch < total) selectChapter(ch + 1); };
}

let _selectBookSeq = 0;   // 竞态守卫：按卷离线加载是异步解压，快速连点两卷时旧请求完成后不得覆盖新目标
async function selectBook(index, chapter) {
  const seq = ++_selectBookSeq;
  const book = state.books.find(b => b.index === index);
  if (!book) return;
  state.currentBook = book;
  state.currentChapter = chapter;
  state.lifereading = null; // 重新加载新书卷生命读经
  $('bookName').textContent = book.name;
  setChapterLabel([{ text: `${chapter}章`, fixed: true }]);
  save(LS_LAST, { book: index, chapter });
  await ensureBibleData();
  if (seq !== _selectBookSeq || state.currentBook.index !== index) return;   // 期间已切到别的书卷：丢弃这次
  await selectChapter(chapter);
}

async function selectChapter(chapter) {
  state.currentChapter = chapter;
  setChapterLabel([{ text: `${chapter}章`, fixed: true }]);
  renderChapter();
  renderChapterNav();
  renderStudy();
  renderDrawer();   // 停靠抽屉同步 cur 高亮与旧约/新约 tab（jumpDrawerBrowse 先经 enterWork 用旧书卷渲染过一次，此处以新位置纠正；与书报/听抄/生命读经跳转一致，反馈 #23/#25）
  resetReadingScroll('bible');   // 回到该章上次读到的位置；换章则滚顶（jumpToVerse 随后自行 scrollIntoView 覆盖）
  save(LS_LAST, { book: state.currentBook.index, chapter });
  pushHistory('bible', { book: state.currentBook.index, chapter }, `${state.currentBook.name} ${chapter}章`);
  syncRoute();
  // 生命读经懒加载（结果同时缓存到 lrVolumes，供首页篇目列表/全局笔记复用；init 预填缓存时直接命中）
  if (!state.lifereading) {
    try {
      state.lifereading = state.lrVolumes[state.currentBook.index]
        || await fetchJSONStall(`data/lifereading/${encodeURIComponent(state.currentBook.acronym)}.json`);
    } catch (e) { state.lifereading = { articles: [] }; }
    state.lifereading.bookIndex = state.currentBook.index;
    state.lifereading.name = state.currentBook.name;
    state.lrVolumes[state.currentBook.index] = state.lifereading;
    if (state.currentChapter === chapter) renderStudy();
  }
}

/* 经文四件套的离线加载：装了某卷的「经文包」(bible:<卷>) 时，读的数据来自按卷拆的 4 个 gz 包
   （data/offline/bible/<缩写>.{text,notes,xrefs,outlines}.json.gz），不再拉 9MB 的四个大文件。
   语义与「先拉四件套再渲染」一致：先载当前卷，渲染；其余已下载的卷随后补进，检索/引用跨卷仍可用。 */
const BIBLE_BUNDLE_KINDS = ['text', 'notes', 'xrefs', 'outlines'];
async function ensureBibleBundleBook(acronym) {
  if (!state.offline) return false;
  if (!(await state.offline.hasPath(`offline/bible/${acronym}.text.json.gz`))) return false;
  const [t, n, x, o] = await Promise.all(BIBLE_BUNDLE_KINDS.map(k =>
    fetchJSONStall(`data/offline/bible/${encPath(acronym)}.${k}.json.gz`).catch(() => null)));
  if (!t) return false;
  state.bibleText = state.bibleText || {};
  state.bibleNotes = state.bibleNotes || {};
  state.bibleXrefs = state.bibleXrefs || {};
  state.outlines = state.outlines || {};
  Object.assign(state.bibleText, t);
  if (n) Object.assign(state.bibleNotes, n);
  if (x) Object.assign(state.bibleXrefs, x);
  if (o) Object.assign(state.outlines, o);
  state.verseSearchIndex = null;
  state.noteSearchIndex = null;
  _chapterVersesMap = null;
  state.verseLoaded = state.verseLoaded || {};
  state.verseLoaded[acronym] = true;
  return true;
}
function encPath(s) { return encodeURIComponent(s); }

/* 经文加载：两条路径
   ① 完整四件套（在线 9MB）：只载一次，之后 state.bibleText 非空即视为全部可用；
   ② 按卷离线（bible:<卷> 包，每卷 4 个 gz 小包）：只载当前卷 → 切到另一卷时必须再载那一卷
      （不能因 state.bibleText 已非空就短路——那样切到没载过的卷会空白，切到已下载的卷也不会补）。
   维护 state.verseLoaded{acronym} 记录按卷载过的卷；完整加载后置 verseWholeLoaded。 */
async function ensureBibleData() {
  if (state.verseWholeLoaded && state.bibleText) return;
  if (!state.bibleText) state.verseWholeLoaded = false;
  const cur = state.currentBook;
  // 当前卷已按卷载过 → 直接返回
  if (state.bibleText && cur && state.verseLoaded && state.verseLoaded[cur.acronym]) return;
  showLoadingHint($('verseContainer'), '经文加载中…');
  // ① 离线优先：装了当前卷的经文包 → 用按卷的四个 gz 包（★ 不是四件套；装了离线包就不再回源）
  if (state.offline && cur) {
    try {
      const off = await ensureBibleBundleBook(cur.acronym);
      if (off) {
        // 已下载的其他卷随后补进（不阻塞首屏；补完只影响检索/引用跨卷，不重渲染当前章）
        const others = state.books.map(b => b.acronym).filter(a => a !== cur.acronym && !(state.verseLoaded && state.verseLoaded[a]));
        Promise.all(others.map(a => state.offline.hasPath(`offline/bible/${a}.text.json.gz`).then(yes => yes ? ensureBibleBundleBook(a) : false)))
          .catch(() => null);
        return;
      }
    } catch (e) { /* 离线读取失败 → 退回在线四件套 */ }
  }
  // ② 未装当前卷离线包直接在线：先看别的卷是否已按卷载入（已载入部分时只补当前卷，不能拉全量覆盖）
  if (state.bibleText && cur && state.verseLoaded && Object.keys(state.verseLoaded).length) {
    // 有按卷数据但当前卷没有：在线拉完整四件套（覆盖合并：完整四件套包含全部卷）
  }
  try {
    const [text, notes, xrefs, outlines] = await Promise.all([
      fetchJSONStall('data/bible-text.json'),
      fetchJSONStall('data/bible-notes.json'),
      fetchJSONStall('data/bible-xrefs.json'),
      fetchJSONStall('data/bible-outlines.json'),
    ]);
    state.bibleText = text;
    state.bibleNotes = notes;
    state.bibleXrefs = xrefs;
    state.outlines = outlines;
    state.verseWholeLoaded = true;
    state.verseLoaded = null;
    state.verseSearchIndex = null;
    state.noteSearchIndex = null;
    _chapterVersesMap = null;
  } catch (e) {
    // 失败显示重试（不抛异常：init 后台预渲染失败不应中断事件绑定）；重试走完整 selectBook 链路
    showLoadingError($('verseContainer'), '经文加载失败',
      () => selectBook(state.currentBook.index, state.currentChapter));
  }
}

/* ============ 原文渲染 ============ */
function parseMarkedText(marked) {
  // '{1}[a]起初{2}神' → segments + plain
  const segments = [];
  let plain = '';
  const re = /\{(\d+)\}|\[([a-z]+)\]/g;
  let last = 0, m;
  while ((m = re.exec(marked)) !== null) {
    const text = marked.slice(last, m.index);
    if (text) { segments.push({ type: 'text', text }); plain += text; }
    if (m[1] !== undefined) segments.push({ type: 'fn', n: m[1] });
    else segments.push({ type: 'xref', letter: m[2] });
    last = re.lastIndex;
  }
  const tail = marked.slice(last);
  if (tail) { segments.push({ type: 'text', text: tail }); plain += tail; }
  return { segments, plain };
}

function colorBg(id) {
  const c = COLORS.find(x => x.id === id);
  if (!c) return 'rgba(255,235,59,.4)';
  return `rgba(${parseInt(c.hex.slice(1,3),16)},${parseInt(c.hex.slice(3,5),16)},${parseInt(c.hex.slice(5,7),16)},.4)`;
}

// 浅色背景（用于划线汇总条目整行底色，alpha 默认 8% 让文字仍是深色）
function colorBgSoft(id, alpha) {
  const a = (alpha === undefined) ? .08 : alpha;
  const c = COLORS.find(x => x.id === id);
  if (!c) return `rgba(255,235,59,${a})`;
  return `rgba(${parseInt(c.hex.slice(1,3),16)},${parseInt(c.hex.slice(3,5),16)},${parseInt(c.hex.slice(5,7),16)},${a})`;
}

/* 重渲染前保存、重渲染后恢复滚动位置，避免标注后页面/面板跳到顶部。
   传入 CSS 选择器（用 querySelector 查询，支持 #id 与 .class），重渲染后重新查询——
   因重渲染会新建 DOM 节点；恢复放在 requestAnimationFrame，确保新建节点已完成布局 */
function withScrollPreserved(selectors, fn) {
  const saved = selectors.map(s => { const el = document.querySelector(s); return el ? el.scrollTop : 0; });
  fn();
  requestAnimationFrame(() => {
    selectors.forEach((s, i) => { const el = document.querySelector(s); if (el) el.scrollTop = saved[i]; });
  });
}

function renderChapter() {
  if (!state.bibleText) return; // 数据未加载完成（syncFromRemote 与 ensureBibleData 竞态）
  const container = $('verseContainer');
  container.innerHTML = '';
  const acr = state.currentBook.acronym;
  const ch = state.currentChapter;
  const anns = state.annotations.filter(a => a.book === state.currentBook.index && a.chapter === ch && a.type === 'verse');
  // 纲目：章首 theme + 按 section/flag 锚点穿插到经文卡片之间
  const ol = (state.outlines || {})[`${acr}${ch}`] || { theme: [], items: [] };
  const appendOutline = (o) => {
    const div = document.createElement('div');
    div.className = `outline-item lv${Math.min(o.level, 6)}`;
    div.textContent = o.text;
    container.appendChild(div);
  };
  if (ol.theme && ol.theme.length) {
    const row = document.createElement('div');
    row.className = 'theme-row';
    row.textContent = ol.theme.map(t => t.text).join('　');
    container.appendChild(row);
  }
  const itemsByPos = {};
  for (const it of ol.items) {
    if (it.section === 0) { appendOutline(it); continue; } // 卷级标题（如诗篇「卷一」）放章首
    const pk = `${it.section}-${it.flag}`;
    (itemsByPos[pk] = itemsByPos[pk] || []).push(it);
  }
  // 经文卡片：连续经文聚合为卡片，纲目作为标题穿插在卡片之间（凸显纲目）
  let card = null;
  const ensureCard = () => {
    if (!card) { card = document.createElement('div'); card.className = 'scripture-card'; }
    return card;
  };
  const flushCard = () => { if (card) { container.appendChild(card); card = null; } };
  let healed = false;
  for (let v = 1; v <= 500; v++) {
    for (const half of ['', '上', '下']) {
      const flag = half === '' ? 0 : (half === '上' ? 1 : 2);
      const key = `${acr}${ch}:${v}${half}`;
      const marked = state.bibleText[key];
      if (marked === undefined) continue;
      for (const o of itemsByPos[`${v}-${flag}`] || []) { flushCard(); appendOutline(o); }
      const verseAnns = anns.filter(a => a.verse === v && a.half === half);
      if (healAnnotations(verseAnns, parseMarkedText(marked).plain)) healed = true;
      ensureCard().appendChild(renderVerse(v + half, marked, verseAnns));
    }
  }
  flushCard();
  // 自愈后偏移已修正，写回存储（含云同步）
  if (healed) save(LS_ANNOTATIONS, state.annotations);
}

function renderVerse(vn, marked, annotations) {
  const { segments, plain } = parseMarkedText(marked);
  const el = document.createElement('div');
  el.className = 'verse';
  const num = document.createElement('span');
  num.className = 'vnum';
  num.textContent = vn;
  el.appendChild(num);
  const vtext = document.createElement('span');
  vtext.className = 'vtext';
  vtext.dataset.verse = vn;
  vtext.dataset.plain = plain;
  let cursor = 0;
  for (const seg of segments) {
    if (seg.type === 'fn') {
      const sup = document.createElement('sup');
      sup.className = 'fn-ref';
      sup.textContent = seg.n;
      sup.dataset.fn = seg.n;
      vtext.appendChild(sup);
    } else if (seg.type === 'xref') {
      const sup = document.createElement('sup');
      sup.className = 'xref-ref';
      sup.textContent = seg.letter;
      sup.dataset.xref = seg.letter;
      vtext.appendChild(sup);
    } else {
      const start = cursor, end = cursor + seg.text.length;
      cursor = end;
      const overlapping = annotations.filter(a => a.start < end && a.end > start);
      if (overlapping.length === 0) {
        vtext.appendChild(document.createTextNode(seg.text));
      } else {
        renderTextWithMarks(vtext, seg.text, start, overlapping);
      }
    }
  }
  el.appendChild(vtext);
  return el;
}

function renderTextWithMarks(parent, text, baseOffset, annotations) {
  const points = new Set([0, text.length]);
  for (const a of annotations) {
    // 边界必须夹在 [0, text.length]：标注在本段之前结束时，end 偏移为负，
    // 会让 text.slice(负值) 从尾部截取错误片段并提前追加，导致段落乱序
    points.add(Math.max(Math.min(a.start - baseOffset, text.length), 0));
    points.add(Math.max(Math.min(a.end - baseOffset, text.length), 0));
  }
  const sorted = [...points].sort((x, y) => x - y);
  for (let i = 0; i < sorted.length - 1; i++) {
    const s = sorted[i], e = sorted[i + 1];
    if (s >= e) continue;
    const piece = text.slice(s, e);
    const covering = annotations.filter(a => a.start <= baseOffset + s && a.end >= baseOffset + e);
    if (covering.length === 0) {
      parent.appendChild(document.createTextNode(piece));
    } else {
      const sortedCov = [...covering].sort((a, b) => a.createdAt - b.createdAt);
      let node = document.createTextNode(piece);
      for (let j = sortedCov.length - 1; j >= 0; j--) {
        const mark = document.createElement('mark');
        const a = sortedCov[j];
        // 视觉：颜色→背景高亮；下划线→直线；纯笔记→透明+橙波浪线（晨读语义）
        if (a.underline) mark.className = 'ul';
        else if (a.colorId) { mark.className = a.colorId; mark.style.background = colorBg(a.colorId); }
        else mark.className = 'note';
        if (a.note) mark.classList.add('has-note');
        mark.dataset.annId = a.id;
        mark.appendChild(node);
        node = mark;
      }
      parent.appendChild(node);
    }
  }
}

/* ============ 研读列 ============ */
function renderStudy() {
  $('studyBody').innerHTML = '';
  if (state.activeTab === 'notes') renderFootnotes();
  else if (state.activeTab === 'lifereading') renderLifereading();
  else renderMyNotes();
}

function renderFootnotes() {
  const body = $('studyBody');
  const acr = state.currentBook.acronym, ch = state.currentChapter;
  const items = [];
  for (let v = 1; v < 200; v++) {
    for (const half of ['', '上', '下']) {
      const key = `${acr}${ch}:${v}${half}`;
      const notes = (state.bibleNotes || {})[key];
      if (notes) {
        Object.keys(notes).map(Number).sort((a, b) => a - b).forEach((seq) => {
          items.push({ label: `${ch}:${v}${half} 注${seq}`, text: notes[seq], chapter: ch, verse: v, half });
        });
      }
    }
  }
  if (!items.length) {
    body.innerHTML = '<div class="empty-hint">本章暂无注解</div>';
    return;
  }
  items.forEach(it => {
    const div = document.createElement('div');
    div.className = 'fn-item';
    div.title = '点击定位到经文';
    div.addEventListener('click', () => jumpToVerse(it.chapter, it.verse, it.half));
    const label = document.createElement('div');
    label.className = 'fn-label';
    label.textContent = it.label;
    const text = document.createElement('div');
    text.className = 'lr-content';
    // 注解归属本章书卷：相对引用（如「二一25，33。」）默认落到本书
    text.innerHTML = linkifyRefs(it.text, acr);
    div.appendChild(label);
    div.appendChild(text);
    body.appendChild(div);
  });
}

// 自动匹配当前章的生命读经篇目 id（按 verses 章节号）
function autoMatchLrIds(articles, ch) {
  return articles.filter(a => {
    if (!a.verses || !a.verses.length) return false;
    return a.verses.some(v => {
      const m = String(v).match(/^(\d+)/);
      return m && +m[1] === ch;
    });
  }).map(a => a.id);
}

function renderLifereading() {
  const body = $('studyBody');
  const articles = (state.lifereading && state.lifereading.articles) || [];
  const acr = state.currentBook.acronym, ch = state.currentChapter;
  const key = `${acr}${ch}`;
  const manual = state.lrMap[key];
  const ids = manual !== undefined ? manual : autoMatchLrIds(articles, ch);
  const matched = ids.map(id => articles.find(a => a.id === id)).filter(Boolean);

  body.innerHTML = '';
  // 顶部工具条：手动指定篇目入口
  if (!state.studyFull) {
    const bar = document.createElement('div');
    bar.className = 'lr-map-bar';
    const btn = document.createElement('button');
    btn.className = 'lr-map-btn';
    btn.textContent = manual !== undefined ? '指定篇目（手动）' : '指定篇目';
    btn.addEventListener('click', showLrMapPicker);
    bar.appendChild(btn);
    body.appendChild(bar);
  }

  if (!matched.length) {
    body.classList.remove('lr-full-mode');
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.textContent = '本章暂无相关生命读经';
    body.appendChild(hint);
    return;
  }
  // 自愈：以源 content（含换行）为坐标系校验/修复本篇标注偏移
  let healed = false;
  for (const a of matched) {
    const lrAnns = state.annotations.filter(x =>
      x.type === 'lr' && x.book === state.currentBook.index && x.articleId === a.id);
    if (healAnnotations(lrAnns, a.content || '')) healed = true;
  }
  if (healed) save(LS_ANNOTATIONS, state.annotations);
  if (state.studyFull) {
    renderLrFullscreen(body, matched);
  } else {
    body.classList.remove('lr-full-mode');
    matched.forEach(a => body.appendChild(renderLrArticle(a)));
  }
}

// 手动指定某章的生命读经篇目（弹窗勾选）
function showLrMapPicker() {
  const articles = (state.lifereading && state.lifereading.articles) || [];
  const acr = state.currentBook.acronym, ch = state.currentChapter;
  const key = `${acr}${ch}`;
  const manual = state.lrMap[key];
  const checked = new Set(manual !== undefined ? manual : autoMatchLrIds(articles, ch));
  const rows = articles.map(a => {
    const c = checked.has(a.id) ? ' checked' : '';
    return `<label class="lr-pick-row"><input type="checkbox" value="${a.id}"${c}><span>${escapeHtml(a.title)}</span></label>`;
  }).join('');
  openPopup(`指定 ${acr}${ch} 的生命读经篇目`, `
    <div class="lr-pick-hint">勾选属于本章的篇目，保存后覆盖自动匹配；「恢复自动」清除手动指定。</div>
    <div class="lr-pick-list">${rows}</div>
    <div class="lr-pick-actions">
      <button class="popup-btn" id="lrPickReset">恢复自动</button>
      <button class="popup-btn primary" id="lrPickSave">保存</button>
    </div>
  `);
  // 打开即滚到第一个勾选项（本卷篇目常有几十篇，要手动指定时得先找到当前落在哪几篇）
  const pickList = $('popupBody').querySelector('.lr-pick-list');
  const firstChecked = pickList && pickList.querySelector('.lr-pick-row input:checked');
  if (firstChecked) {
    const row = firstChecked.closest('.lr-pick-row');
    const listRect = pickList.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    pickList.scrollTop += (rowRect.top - listRect.top) - (listRect.height - rowRect.height) / 2;
  }
  $('lrPickSave').addEventListener('click', () => {
    const ids = [...document.querySelectorAll('#popupBody .lr-pick-row input:checked')].map(i => +i.value);
    state.lrMap[key] = ids;
    save(LS_LR_MAP, state.lrMap);
    closePopupAll();
    renderStudy();
  });
  $('lrPickReset').addEventListener('click', () => {
    delete state.lrMap[key];
    save(LS_LR_MAP, state.lrMap);
    closePopupAll();
    renderStudy();
  });
}

// 渲染单篇生命读经（标题 + 经文引用 + 正文），返回 DOM 节点
// bookIndex：该篇所属书卷（默认当前卷；独立阅读器模块传 state.lrBookIndex）
function renderLrArticle(a, bookIndex) {
  const bi = bookIndex !== undefined ? bookIndex : state.currentBook.index;
  const div = document.createElement('div');
  div.className = 'lr-item';
  const title = document.createElement('div');
  title.className = 'lr-title';
  title.textContent = a.title;
  const verses = document.createElement('div');
  verses.className = 'lr-verses';
  verses.textContent = '经文：' + (a.verses || []).join('、');
  div.appendChild(title);
  div.appendChild(verses);
  const content = document.createElement('div');
  content.className = 'lr-content';
  content.dataset.article = a.id;
  content.dataset.book = bi;   // 模块感知标注：选区→偏移换算时定位所属卷
  const lrAnns = state.annotations.filter(x =>
    x.type === 'lr' && x.book === bi && x.articleId === a.id);
  // 相对引用默认书卷：以本篇所属卷为准（如 创的篇目里「二五11」即创25:11）
  // book index 为 1 起始（创=1），books 数组是 0 起始，须 find 按 index 匹配
  const book = (state.books && state.books.find(b => b.index === bi)) || null;
  const acr = (book && book.acronym) || null;
  renderLrContent(content, a.content || '', lrAnns, `lrh-${a.id}`, acr);
  div.appendChild(content);
  return div;
}

// 全屏研读：左侧纲目侧边栏 + 右侧正文
function renderLrFullscreen(body, matched) {
  body.classList.add('lr-full-mode');
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'lr-full-wrap';
  // 纲目侧边栏
  const outline = document.createElement('div');
  outline.className = 'lr-outline';
  matched.forEach(a => {
    const headings = extractLrHeadings(a.content || '');
    if (!headings.length) return;
    const group = document.createElement('div');
    group.className = 'lr-outline-group';
    const gTitle = document.createElement('div');
    gTitle.className = 'lr-outline-group-title';
    gTitle.textContent = a.title.replace(/^\d*第.+?篇\s*/, '');
    gTitle.title = a.title;
    group.appendChild(gTitle);
    headings.forEach((h, i) => {
      const item = document.createElement('div');
      item.className = `lr-toc-item lr-toc-l${h.level}`;
      item.textContent = h.text;
      item.dataset.target = `lrh-${a.id}-${i}`;
      item.addEventListener('click', () => {
        const el = document.getElementById(`lrh-${a.id}-${i}`);
        if (el) {
          // 点击即高亮当前项（滚动到达后由 scroll-spy 校正）
          setLrOutlineActive(outline, item.dataset.target);
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.classList.add('flash');
          setTimeout(() => el.classList.remove('flash'), 1600);
        }
      });
      group.appendChild(item);
    });
    outline.appendChild(group);
  });
  wrap.appendChild(outline);
  // 正文
  const contentArea = document.createElement('div');
  contentArea.className = 'lr-full-content';
  matched.forEach(a => contentArea.appendChild(renderLrArticle(a)));
  wrap.appendChild(contentArea);
  body.appendChild(wrap);
  // 纲目联动：内容滚动时高亮左侧对应条目（scroll-spy）
  bindLrOutlineSpy(contentArea, outline);
}

// 纲目联动（scroll-spy）：内容滚动时，把最接近视口顶部的标题对应的纲目项置为 active
// 绑定纲目滚动高亮，返回监听函数句柄（调用方可 removeEventListener 防堆积）
function bindLrOutlineSpy(contentArea, outline) {
  const listener = () => {
    const items = outline.querySelectorAll('.lr-toc-item');
    if (!items.length) return;
    // 活跃判定线：内容区顶部往下 80px（标题滚入该区域即视为当前小节）
    const limit = contentArea.getBoundingClientRect().top + 80;
    let activeId = '';
    // 标题按文档顺序排列，最后一个越过判定线的即当前项
    for (const item of items) {
      const el = document.getElementById(item.dataset.target);
      if (el && el.getBoundingClientRect().top <= limit) activeId = item.dataset.target;
    }
    setLrOutlineActive(outline, activeId);
    // 让 active 项在左侧栏内保持可见
    const act = outline.querySelector('.lr-toc-item.active');
    if (act) act.scrollIntoView({ block: 'nearest' });
  };
  contentArea.addEventListener('scroll', listener);
  return listener;
}

// 把纲目高亮切到指定 target（清除其他 active）
function setLrOutlineActive(outline, targetId) {
  outline.querySelectorAll('.lr-toc-item').forEach(item => {
    item.classList.toggle('active', item.dataset.target === targetId);
  });
}

function renderMyNotes() {
  const body = $('studyBody');
  const key = `${state.currentBook.index}:${state.currentChapter}`;
  // 章级笔记
  const noteDiv = document.createElement('div');
  noteDiv.className = 'note-item';
  const meta = document.createElement('div');
  meta.className = 'note-meta';
  meta.textContent = `第 ${state.currentChapter} 章 笔记`;
  const ta = document.createElement('textarea');
  ta.placeholder = '写点本章的领受…';
  ta.value = state.chapterNotes[key] || '';
  ta.addEventListener('input', () => {
    state.chapterNotes[key] = ta.value;
    save(LS_CHAPTER_NOTES, state.chapterNotes);
  });
  noteDiv.appendChild(meta);
  noteDiv.appendChild(ta);
  body.appendChild(noteDiv);
  // 划线汇总跟随当前章：本章经文标注 + 当前章对应生命读经篇目的标注（与 renderLifereading 同一套篇目匹配）
  const acr = state.currentBook.acronym, ch = state.currentChapter;
  const manual = state.lrMap[`${acr}${ch}`];
  const lrIds = new Set(manual !== undefined ? manual : autoMatchLrIds((state.lifereading && state.lifereading.articles) || [], ch));
  const highlights = state.annotations.filter(a =>
    a.book === state.currentBook.index &&
    (a.type === 'verse' ? a.chapter === ch : lrIds.has(a.articleId))
  );
  body.appendChild(renderHighlights(highlights, undefined, { reread: true }));
}

// 单条标注的分组标签（与 groupHlGlobal 一致；笔记管理模块的树/过滤/大段笔记挂组共用）
function annGroupLabel(a) {
  if (a.type === 'verse') return `${bookName(a.book)} · 第${a.chapter}章`;
  if (a.type === 'lr') return `${bookName(a.book)} · 生命读经`;
  if (a.type === 'book') {
    const meta = seriesMeta(a.series);
    const metaVol = meta ? meta.volumes[a.volume - 1] : null;
    const metaBook = metaVol && metaVol.books[a.book];
    return metaBook ? bookWorkTitle((meta && meta.name) || a.series, metaVol.title, metaBook.title, ' · ')
      : `${a.series} · 卷${a.volume} · 书${a.book + 1}`;
  }
  if (a.type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === a.period);
    return `${(t && (t.title || t.season)) || a.period} · 听抄`;
  }
  if (a.type === 'topic') {
    const p = topicPageParts(a.page);
    const topic = TOPICS[a.topic] || (p && TOPICS[p.topic]);
    const b = topicBookOf(a.topic || (p && p.topic), a.book || (p && p.book));
    return [topic ? topic.title : '专题', b ? b.name : '', p ? `第${p.screen}屏` : ''].filter(Boolean).join(' · ');
  }
  return '其他';
}

// 全局分组：经文按 书卷→章 两级；生命读经按书卷（label：创世记 · 第24章 / 创世记 · 生命读经）
// 供笔记管理模块使用（研读列「我的笔记」已只留本章聚合）
function groupHlGlobal(list) {
  const groups = [];
  const verseByBook = {};
  const lrByBook = {};
  const bookByKey = {};   // book 标注按 series:volume:book 分组
  const morningByPeriod = {};   // 晨兴按 period 分组
  const topicByScreen = {};     // 专题按 "topic:卷#屏" 分组
  list.forEach(a => {
    if (a.type === 'verse') {
      const m = (verseByBook[a.book] = verseByBook[a.book] || {});
      (m[a.chapter] = m[a.chapter] || []).push(a);
    } else if (a.type === 'lr') {
      (lrByBook[a.book] = lrByBook[a.book] || []).push(a);
    } else if (a.type === 'book') {
      const k = `${a.series}:${a.volume}:${a.book}`;
      (bookByKey[k] = bookByKey[k] || []).push(a);
    } else if (a.type === 'morning') {
      (morningByPeriod[a.period] = morningByPeriod[a.period] || []).push(a);
    } else if (a.type === 'topic') {
      const p = topicPageParts(a.page);
      const k = p ? `${a.topic}:${a.book}#${p.screen}` : `${a.topic}:0#0`;
      (topicByScreen[k] = topicByScreen[k] || []).push(a);
    }
  });
  const books = [...new Set([...Object.keys(verseByBook), ...Object.keys(lrByBook)])].map(Number).sort((a, b) => a - b);
  books.forEach(b => {
    Object.keys(verseByBook[b] || {}).map(Number).sort((x, y) => x - y).forEach(ch => {
      const items = verseByBook[b][ch].sort((x, y) => (x.verse - y.verse) || (x.start - y.start));
      groups.push({ label: annGroupLabel(items[0]), items });
    });
    if ((lrByBook[b] || []).length) {
      const items = lrByBook[b].sort((x, y) => (x.articleId - y.articleId) || (x.start - y.start));
      groups.push({ label: annGroupLabel(items[0]), items });
    }
  });
  // 书报分组：倪柝声文集 · 第{辑}辑 · {书名}
  Object.keys(bookByKey).sort().forEach(k => {
    const items = bookByKey[k].sort((x, y) => (x.chapter - y.chapter) || (x.start - y.start));
    groups.push({ label: annGroupLabel(items[0]), items });
  });
  // 晨兴分组：{期标题} · 第{n}篇
  Object.keys(morningByPeriod).sort().forEach(pid => {
    const items = morningByPeriod[pid].sort((x, y) => (x.chapterId - y.chapterId) || (x.start - y.start));
    groups.push({ label: annGroupLabel(items[0]), items });
  });
  // 专题分组：{专题} · {书卷} · 第{n}屏
  Object.keys(topicByScreen).sort().forEach(k => {
    const items = topicByScreen[k].sort((x, y) => (x.start - y.start));
    groups.push({ label: annGroupLabel(items[0]), items });
  });
  return groups;
}

function groupHl(list) {
  const groups = [];
  const vs = list.filter(a => a.type === 'verse');
  const lr = list.filter(a => a.type === 'lr');
  const books = list.filter(a => a.type === 'book');
  const mornings = list.filter(a => a.type === 'morning');
  const verseByChapter = {};
  vs.forEach(a => { (verseByChapter[a.chapter] = verseByChapter[a.chapter] || []).push(a); });
  Object.keys(verseByChapter).map(Number).sort((a, b) => a - b).forEach(ch => {
    groups.push({ label: `第 ${ch} 章`, items: verseByChapter[ch].sort((x, y) => (x.verse - y.verse) || (x.start - y.start)) });
  });
  if (lr.length) {
    groups.push({ label: '生命读经', items: lr.sort((x, y) => (x.articleId - y.articleId) || (x.start - y.start)) });
  }
  // 书报：右栏已按 chapter 过滤，通常只一个 group；多卷时按 series:volume:book 分组
  if (books.length) {
    const byKey = {};
    books.forEach(a => { const k = `${a.series}:${a.volume}:${a.book}`; (byKey[k] = byKey[k] || []).push(a); });
    Object.keys(byKey).sort().forEach(k => {
      const [series, volume, book] = k.split(':');
      const meta = seriesMeta(series);
      const metaVol = meta ? meta.volumes[+volume - 1] : null;
      const metaBook = metaVol && metaVol.books[+book];
      const label = metaBook ? bookWorkTitle((meta && meta.name) || series, metaVol.title, metaBook.title, ' · ') : `${series} · 卷${volume} · 书${+book + 1}`;
      groups.push({ label, items: byKey[k].sort((x, y) => (x.chapter - y.chapter) || (x.start - y.start)) });
    });
  }
  // 听抄：右栏已按 chapter 过滤，通常只一个 group；多期时按 period:chapterId 分组
  if (mornings.length) {
    const byKey = {};
    mornings.forEach(a => { const k = `${a.period}:${a.chapterId}`; (byKey[k] = byKey[k] || []).push(a); });
    Object.keys(byKey).sort().forEach(k => {
      const [pid, cid] = k.split(':');
      const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === pid);
      const label = `${(t && (t.title || t.season)) || pid} · 第${cid}篇`;
      groups.push({ label, items: byKey[k].sort((x, y) => x.start - y.start) });
    });
  }
  // 专题（右栏按本屏过滤，通常只一个 group）
  const topics = list.filter(a => a.type === 'topic');
  if (topics.length) {
    groups.push({ label: '专题', items: topics.sort((x, y) => x.start - y.start) });
  }
  return groups;
}

/* ============ 笔记管理模块（三列：分类树 / 条目列表 / 编辑面板） ============ */

const NOTES_DICTS = [
  { type: 'verse', dict: 'chapterNotes', lsKey: LS_CHAPTER_NOTES },
  { type: 'lr', dict: 'lrNotes', lsKey: LS_LR_NOTES },
  { type: 'book', dict: 'bookNotes', lsKey: LS_BOOK_NOTES },
  { type: 'morning', dict: 'morningNotes', lsKey: LS_MORNING_NOTES },
  { type: 'topic', dict: 'topicNotes', lsKey: LS_TOPIC_NOTES },
];

function saveNotesPrefs() {
  try {
    localStorage.setItem(LS_NOTES_PREFS, JSON.stringify({
      source: state.notesSource, color: state.notesColor, sort: state.notesSort,
    }));
  } catch (e) {}
}

// 大段笔记条目（只列非空）：{kind:'note', type, dict, key, text, loc}
function collectBigNotes() {
  const out = [];
  NOTES_DICTS.forEach(({ type, dict }) => {
    const store = state[dict] || {};
    Object.keys(store).forEach((key) => {
      const text = (store[key] || '').trim();
      if (!text) return;
      out.push({ kind: 'note', type, dict, key, text, loc: bigNoteLoc(type, key) });
    });
  });
  return out;
}

function bigNoteLoc(type, key) {
  const parts = key.split(':');
  if (type === 'verse') return `${bookName(+parts[0])} · 第${parts[1]}章`;
  if (type === 'lr') return `${bookName(+parts[0])} · 生命读经 第${parts[1]}篇`;
  if (type === 'book') {
    const [v, b, ch] = parts.map(Number);
    const metaVol = (state.bookMeta && state.bookMeta.volumes) ? state.bookMeta.volumes[v - 1] : null;
    const metaBook = metaVol && metaVol.books[b];
    return `${(metaBook && metaBook.title) || `书报 卷${v}书${b + 1}`} · 第${ch + 1}章`;
  }
  if (type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === parts[0]);
    return `${(t && (t.title || t.season)) || parts[0]} · 第${parts[1]}篇`;
  }
  return key;
}

// 大段笔记的挂组标签（与 annGroupLabel 对应，供混排挂组）
function bigNoteGroupLabel(n) {
  const parts = n.key.split(':');
  if (n.type === 'verse' || n.type === 'lr') {
    if (isNaN(+parts[0])) return '其他';  // 键格式异常容错，避免「第NaN卷」
  }
  if (n.type === 'verse') return `${bookName(+parts[0])} · 第${parts[1]}章`;
  if (n.type === 'lr') return `${bookName(+parts[0])} · 生命读经`;
  if (n.type === 'book') {
    const [v, b] = parts.map(Number);
    const metaVol = (state.bookMeta && state.bookMeta.volumes) ? state.bookMeta.volumes[v - 1] : null;
    const metaBook = metaVol && metaVol.books[b];
    return `${(state.bookMeta && state.bookMeta.name) || '书报'} · ${(metaVol && metaVol.title) || `第${v}辑`} · ${(metaBook && metaBook.title) || `书${b + 1}`}`;
  }
  if (n.type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === parts[0]);
    return `${(t && (t.title || t.season)) || parts[0]} · 听抄`;
  }
  if (n.type === 'topic') {
    // 键 = "{topic}:{卷}#{屏}"（屏级笔记）
    const m = String(n.key || '').match(/^([^:]+):(\d+)#(\d+)$/);
    const topic = m && TOPICS[m[1]];
    const b = m && topicBookOf(m[1], +m[2]);
    return [topic ? topic.title : '专题', b ? b.name : '', m ? `第${m[3]}屏` : ''].filter(Boolean).join(' · ');
  }
  return '其他';
}

function deleteBigNote(dict, key) {
  const store = state[dict];
  if (store) delete store[key];
  const entry = NOTES_DICTS.find(x => x.dict === dict);
  if (entry) saveDeleted(entry.lsKey, store, [key]);
  if (state.notesSelectedItem && state.notesSelectedItem.kind === 'note' &&
      state.notesSelectedItem.dict === dict && state.notesSelectedItem.key === key) {
    state.notesSelectedItem = null;
  }
}

function selectNotesItem(item) {
  // 移动端：先把列表滚动位置记下来（renderNotesList 会重建列表并把 scrollTop 归零）
  const tc = $('textCol');
  const scrollSnapshot = (isMobile() && tc) ? tc.scrollTop : 0;
  state.notesSelectedItem = item;
  renderNotesList();
  renderNotesPanel();
  // 移动端：选中条目 = 打开全屏编辑面板（push 语义，取代原顶栏「研读」pill）
  if (isMobile()) {
    state.notesListScroll = scrollSnapshot;
    setMobileView('study');
  }
}

// 移动端「‹ 返回列表」：切回列表视图并恢复滚动位置（桌面不显示该按钮）
function closeNotesEditor() {
  setMobileView('read');
  const tc = $('textCol');
  if (tc) tc.scrollTop = state.notesListScroll || 0;
}

// 删除确认（复用 openPopup，不新建组件）
function confirmDialog(title, msg, onConfirm, okLabel) {
  openPopup(title, `
    <div class="fb-hint">${escapeHtml(msg)}</div>
    <div class="fb-actions">
      <button class="popup-btn" id="cfCancel">取消</button>
      <button class="popup-btn danger" id="cfOk">${escapeHtml(okLabel || '删除')}</button>
    </div>
  `);
  const cancel = $('cfCancel'), ok = $('cfOk');
  if (cancel) cancel.addEventListener('click', () => closePopupAll());
  if (ok) ok.addEventListener('click', () => { closePopupAll(); onConfirm(); });
}

function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function toggleNotesCollapsed(id) {
  if (state.notesCollapsed.has(id)) state.notesCollapsed.delete(id);
  else state.notesCollapsed.add(id);
  renderNotesTree();
}

function mkTreeNode(label, count, active, collapsed, onClick) {
  const node = document.createElement('button');
  node.className = 'notes-tree-node' + (active ? ' active' : '');
  const caret = document.createElement('span');
  caret.className = 'notes-caret';
  caret.textContent = collapsed === undefined ? '' : (collapsed ? '▸' : '▾');
  const lbl = document.createElement('span');
  lbl.textContent = label;
  const cnt = document.createElement('span');
  cnt.className = 'notes-count';
  cnt.textContent = count;
  node.appendChild(caret);
  node.appendChild(lbl);
  node.appendChild(cnt);
  node.addEventListener('click', onClick);
  return node;
}

/* ---- 过滤与排序（来源 tab / 颜色 / 搜索 / 树选中分组 / 排序） ---- */
function notesFiltered() {
  // 同 renderNotesTree：只取带笔记的标注（纯划线不进笔记管理）
  let anns = state.annotations.filter(a => a.note && a.note.trim() && (state.notesSource === 'all' || a.type === state.notesSource));
  let bigNotes = collectBigNotes().filter(n => state.notesSource === 'all' || n.type === state.notesSource);
  const g = state.notesGroup;
  if (g) {
    if (g.source === 'all') {
      anns = anns.filter(a => annGroupLabel(a) === g.label);
      bigNotes = bigNotes.filter(n => bigNoteGroupLabel(n) === g.label);
    } else if (g.type === 'verse') {
      anns = anns.filter(a => a.type === 'verse' && a.book === g.book && (g.chapter === undefined || a.chapter === g.chapter));
      bigNotes = bigNotes.filter(n => n.type === 'verse' && +n.key.split(':')[0] === g.book && (g.chapter === undefined || +n.key.split(':')[1] === g.chapter));
    } else if (g.type === 'lr') {
      anns = anns.filter(a => a.type === 'lr' && a.book === g.book);
      bigNotes = bigNotes.filter(n => n.type === 'lr' && +n.key.split(':')[0] === g.book);
    } else if (g.type === 'book') {
      anns = anns.filter(a => a.type === 'book' && a.series === g.series && a.volume === g.volume && a.book === g.book && (g.chapter === undefined || a.chapter === g.chapter));
      bigNotes = bigNotes.filter(n => n.type === 'book' && +n.key.split(':')[0] === g.volume && +n.key.split(':')[1] === g.book && (g.chapter === undefined || +n.key.split(':')[2] === g.chapter));
    } else if (g.type === 'morning') {
      anns = anns.filter(a => a.type === 'morning' && a.period === g.period && (g.chapterId === undefined || a.chapterId === g.chapterId));
      bigNotes = bigNotes.filter(n => n.type === 'morning' && n.key.split(':')[0] === g.period && (g.chapterId === undefined || +n.key.split(':')[1] === g.chapterId));
    } else if (g.type === 'topic') {
      // 专题分组：topic → 书卷 → 第 N 屏（page = "{topic}:{卷}#{屏}#{条目}"，笔记键 = "{topic}:{卷}#{屏}"）
      anns = anns.filter(a => {
        const p = topicPageParts(a.page);
        if (a.type !== 'topic' || !p || p.topic !== g.topic) return false;
        if (g.book !== undefined && a.book !== g.book) return false;
        if (g.screen !== undefined && p.screen !== g.screen) return false;
        return true;
      });
      bigNotes = bigNotes.filter(n => {
        const m = String(n.key || '').match(/^([^:]+):(\d+)#(\d+)$/);
        if (!m || m[1] !== g.topic) return false;
        if (g.book !== undefined && +m[2] !== g.book) return false;
        if (g.screen !== undefined && +m[3] !== g.screen) return false;
        return true;
      });
    }
  }
  if (state.notesColor !== 'all') anns = anns.filter(a => a.colorId === state.notesColor);
  const q = state.notesQuery.trim().toLowerCase();
  if (q) {
    anns = anns.filter(a => (a.text || '').toLowerCase().includes(q) || (a.note || '').toLowerCase().includes(q));
    bigNotes = bigNotes.filter(n => n.text.toLowerCase().includes(q));
  }
  if (state.notesSort === 'time') {
    anns = [...anns].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  }
  return { anns, bigNotes };
}

/* ---- 分类树 ---- */
/* 渲染目标：桌面用左栏 #notesNav；移动端 notes 用统一导航抽屉 #dwBody（全高单列，
   避免分类树在顶部堆叠挤占列表）。所有既有 renderNotesTree() 调用点自动跟随。 */
function notesTreeTarget() {
  return (isMobile() && state.activeModule === 'notes') ? $('dwBody') : $('notesNav');
}

function renderNotesTree() {
  const nav = notesTreeTarget();
  // 仅 notes 模块内清理另一侧残留（模块/视口切换后不串；不误清其他模块的抽屉内容）
  if (state.activeModule === 'notes' && nav) {
    const other = (nav.id === 'dwBody') ? $('notesNav') : $('dwBody');
    if (other) other.innerHTML = '';
  }
  nav.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'notes-tree';
  // 笔记管理只收纳「自己做的笔记」：带 note 的标注 + 大段笔记；纯划线（无笔记）不在此列
  // （各阅读器右栏「划线汇总」仍展示全部标记）
  const anns = state.annotations.filter(a => a.note && a.note.trim());
  const bigNotes = collectBigNotes();
  const SOURCES = [
    { id: 'all', label: '全部', types: null },
    { id: 'verse', label: '经文', types: ['verse'] },
    { id: 'lr', label: '生命读经', types: ['lr'] },
    { id: 'book', label: '书报', types: ['book'] },
    { id: 'morning', label: '听抄', types: ['morning'] },
    { id: 'topic', label: '专题', types: ['topic'] },
  ];
  const annOf = (types) => types ? anns.filter(a => types.includes(a.type)) : anns;
  const bigOf = (types) => bigNotes.filter(n => !types || types.includes(n.type));

  SOURCES.forEach(src => {
    const total = annOf(src.types).length + bigOf(src.types).length;
    if (src.id !== 'all' && total === 0) return;
    const isAll = src.id === 'all';
    // "全部"是根节点（不可折叠、不展开子节点），避免与"经文/生命读经/书报/听抄"下的子项双索引冗余
    if (isAll) state.notesCollapsed.delete('all');
    const collapsed = isAll ? undefined : state.notesCollapsed.has(src.id);
    const active = state.notesSource === src.id && !state.notesGroup;
    wrap.appendChild(mkTreeNode(src.label, total, active, collapsed, () => {
      if (active && !isAll) { toggleNotesCollapsed(src.id); return; }
      state.notesSource = src.id;
      state.notesGroup = null;
      state.notesSelectedItem = null;
      saveNotesPrefs();
      renderNotesTree();
      renderNotesList();
      renderNotesPanel();
      if (isMobile()) closeNavDrawer();   // 移动端：选完来源收起抽屉
    }));
    if (isAll || collapsed) return;
    const children = buildNotesTreeChildren(src.id, annOf(src.types), bigOf(src.types));
    if (children) wrap.appendChild(children);
  });
  nav.appendChild(wrap);
}

function buildNotesTreeChildren(sourceId, anns, bigNotes) {
  const wrap = document.createElement('div');
  wrap.className = 'notes-tree-children';
  if (!anns.length && !bigNotes.length) return wrap;
  const setGroup = (g) => {
    state.notesGroup = g;
    renderNotesTree();
    renderNotesList();
    if (isMobile()) closeNavDrawer();   // 移动端：选完分组收起抽屉（列表已按该分组过滤）
  };

  if (sourceId === 'all') {
    // 复用 groupHlGlobal 扁平分组做叶子；大段笔记单独按组挂（无标注组时自成节点）
    const bigByGroup = {};
    bigNotes.forEach(n => { (bigByGroup[bigNoteGroupLabel(n)] = bigByGroup[bigNoteGroupLabel(n)] || []).push(n); });
    const groups = groupHlGlobal(anns);
    groups.forEach(g => {
      wrap.appendChild(mkTreeNode(g.label, g.items.length + (bigByGroup[g.label] || []).length,
        isNotesGroupActive({ source: 'all', label: g.label }), undefined,
        () => setGroup({ source: 'all', label: g.label })));
    });
    Object.keys(bigByGroup).forEach(label => {
      if (groups.some(g => g.label === label)) return;
      wrap.appendChild(mkTreeNode(label, bigByGroup[label].length,
        isNotesGroupActive({ source: 'all', label }), undefined,
        () => setGroup({ source: 'all', label })));
    });
    return wrap;
  }

  if (sourceId === 'verse') {
    const byBook = {};
    anns.forEach(a => { (byBook[a.book] = byBook[a.book] || []).push(a); });
    Object.keys(byBook).map(Number).sort((x, y) => x - y).forEach(b => {
      const bAnns = byBook[b];
      const bBig = bigNotes.filter(n => +n.key.split(':')[0] === b);
      const nodeId = `verse:${b}`;
      const collapsed = state.notesCollapsed.has(nodeId);
      wrap.appendChild(mkTreeNode(bookName(b), bAnns.length + bBig.length,
        isNotesGroupActive({ type: 'verse', book: b }), collapsed, () => {
          if (isNotesGroupActive({ type: 'verse', book: b })) { toggleNotesCollapsed(nodeId); return; }
          setGroup({ type: 'verse', book: b });
        }));
      if (collapsed) return;
      const chWrap = document.createElement('div');
      chWrap.className = 'notes-tree-children';
      const byChapter = {};
      bAnns.forEach(a => { (byChapter[a.chapter] = byChapter[a.chapter] || []).push(a); });
      Object.keys(byChapter).map(Number).sort((x, y) => x - y).forEach(ch => {
        const chBig = bBig.filter(n => +n.key.split(':')[1] === ch).length;
        chWrap.appendChild(mkTreeNode(`第${ch}章`, byChapter[ch].length + chBig,
          isNotesGroupActive({ type: 'verse', book: b, chapter: ch }), undefined,
          () => setGroup({ type: 'verse', book: b, chapter: ch })));
      });
      wrap.appendChild(chWrap);
    });
    return wrap;
  }

  if (sourceId === 'lr') {
    const byBook = {};
    anns.forEach(a => { (byBook[a.book] = byBook[a.book] || []).push(a); });
    Object.keys(byBook).map(Number).sort((x, y) => x - y).forEach(b => {
      const bBig = bigNotes.filter(n => +n.key.split(':')[0] === b).length;
      wrap.appendChild(mkTreeNode(`${bookName(b)} · 生命读经`, byBook[b].length + bBig,
        isNotesGroupActive({ type: 'lr', book: b }), undefined,
        () => setGroup({ type: 'lr', book: b })));
    });
    return wrap;
  }

  if (sourceId === 'book') {
    const byKey = {};
    anns.forEach(a => { const k = `${a.series}:${a.volume}:${a.book}`; (byKey[k] = byKey[k] || []).push(a); });
    Object.keys(byKey).sort().forEach(k => {
      const kAnns = byKey[k];
      const [series, volume, book] = k.split(':');
      const meta = seriesMeta(series);
      const metaVol = meta ? meta.volumes[+volume - 1] : null;
      const metaBook = metaVol && metaVol.books[+book];
      const label = metaBook ? metaBook.title : `${series} 卷${volume}书${+book + 1}`;
      const nodeId = `book:${k}`;
      const collapsed = state.notesCollapsed.has(nodeId);
      const bBig = bigNotes.filter(n => +n.key.split(':')[0] === +volume && +n.key.split(':')[1] === +book);
      wrap.appendChild(mkTreeNode(label, kAnns.length + bBig.length,
        isNotesGroupActive({ type: 'book', series, volume: +volume, book: +book }), collapsed, () => {
          if (isNotesGroupActive({ type: 'book', series, volume: +volume, book: +book })) { toggleNotesCollapsed(nodeId); return; }
          setGroup({ type: 'book', series, volume: +volume, book: +book });
        }));
      if (collapsed) return;
      const chWrap = document.createElement('div');
      chWrap.className = 'notes-tree-children';
      const byChapter = {};
      kAnns.forEach(a => { (byChapter[a.chapter] = byChapter[a.chapter] || []).push(a); });
      Object.keys(byChapter).map(Number).sort((x, y) => x - y).forEach(ch => {
        const chBig = bBig.filter(n => +n.key.split(':')[2] === ch).length;
        chWrap.appendChild(mkTreeNode(`第${ch + 1}章`, byChapter[ch].length + chBig,
          isNotesGroupActive({ type: 'book', series, volume: +volume, book: +book, chapter: ch }), undefined,
          () => setGroup({ type: 'book', series, volume: +volume, book: +book, chapter: ch })));
      });
      wrap.appendChild(chWrap);
    });
    return wrap;
  }

  if (sourceId === 'morning') {
    const byPeriod = {};
    anns.forEach(a => { (byPeriod[a.period] = byPeriod[a.period] || []).push(a); });
    Object.keys(byPeriod).sort().forEach(pid => {
      const pAnns = byPeriod[pid];
      const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === pid);
      const pBig = bigNotes.filter(n => n.key.split(':')[0] === pid);
      const nodeId = `morning:${pid}`;
      const collapsed = state.notesCollapsed.has(nodeId);
      wrap.appendChild(mkTreeNode((t && (t.title || t.season)) || pid, pAnns.length + pBig.length,
        isNotesGroupActive({ type: 'morning', period: pid }), collapsed, () => {
          if (isNotesGroupActive({ type: 'morning', period: pid })) { toggleNotesCollapsed(nodeId); return; }
          setGroup({ type: 'morning', period: pid });
        }));
      if (collapsed) return;
      const chWrap = document.createElement('div');
      chWrap.className = 'notes-tree-children';
      const byChapter = {};
      pAnns.forEach(a => { (byChapter[a.chapterId] = byChapter[a.chapterId] || []).push(a); });
      Object.keys(byChapter).map(Number).sort((x, y) => x - y).forEach(cid => {
        const chBig = pBig.filter(n => +n.key.split(':')[1] === cid).length;
        chWrap.appendChild(mkTreeNode(`第${cid}篇`, byChapter[cid].length + chBig,
          isNotesGroupActive({ type: 'morning', period: pid, chapterId: cid }), undefined,
          () => setGroup({ type: 'morning', period: pid, chapterId: cid })));
      });
      wrap.appendChild(chWrap);
    });
    return wrap;
  }

  if (sourceId === 'topic') {
    // 专题 → 书卷 → 第 N 屏（与 verse/book 同构；大段笔记键 = "{topic}:{卷}#{屏}"）
    const byTopic = {};
    anns.forEach(a => { const t = a.topic || (topicPageParts(a.page) || {}).topic || ''; (byTopic[t] = byTopic[t] || []).push(a); });
    const tBigOf = (tid) => bigNotes.filter(n => String(n.key || '').startsWith(`${tid}:`));
    Object.keys(byTopic).forEach(tid => {
      const tAnns = byTopic[tid];
      const tBig = tBigOf(tid);
      const nodeId = `topic:${tid}`;
      const collapsed = state.notesCollapsed.has(nodeId);
      wrap.appendChild(mkTreeNode((TOPICS[tid] && TOPICS[tid].title) || tid, tAnns.length + tBig.length,
        isNotesGroupActive({ type: 'topic', topic: tid }), collapsed, () => {
          if (isNotesGroupActive({ type: 'topic', topic: tid })) { toggleNotesCollapsed(nodeId); return; }
          setGroup({ type: 'topic', topic: tid });
        }));
      if (collapsed) return;
      const byBook = {};
      tAnns.forEach(a => { (byBook[a.book] = byBook[a.book] || []).push(a); });
      Object.keys(byBook).map(Number).sort((x, y) => x - y).forEach(bk => {
        const bAnns = byBook[bk];
        const bBig = tBig.filter(n => +String(n.key).split(':')[1].split('#')[0] === bk);
        const bNodeId = `topic:${tid}:${bk}`;
        const bCollapsed = state.notesCollapsed.has(bNodeId);
        wrap.appendChild(mkTreeNode(bookName(bk), bAnns.length + bBig.length,
          isNotesGroupActive({ type: 'topic', topic: tid, book: bk }), bCollapsed, () => {
            if (isNotesGroupActive({ type: 'topic', topic: tid, book: bk })) { toggleNotesCollapsed(bNodeId); return; }
            setGroup({ type: 'topic', topic: tid, book: bk });
          }));
        if (bCollapsed) return;
        const scWrap = document.createElement('div');
        scWrap.className = 'notes-tree-children';
        const byScreen = {};
        bAnns.forEach(a => { const p = topicPageParts(a.page); const s = p ? p.screen : 0; (byScreen[s] = byScreen[s] || []).push(a); });
        Object.keys(byScreen).map(Number).sort((x, y) => x - y).forEach(s => {
          const sBig = bBig.filter(n => +String(n.key).split(':')[1].split('#')[1] === s).length;
          scWrap.appendChild(mkTreeNode(`第${s}屏`, byScreen[s].length + sBig,
            isNotesGroupActive({ type: 'topic', topic: tid, book: bk, screen: s }), undefined,
            () => setGroup({ type: 'topic', topic: tid, book: bk, screen: s })));
        });
        wrap.appendChild(scWrap);
      });
    });
    return wrap;
  }
  return wrap;
}

function isNotesGroupActive(g) {
  const cur = state.notesGroup;
  if (!cur) return false;
  return Object.keys(g).every(k => cur[k] === g[k]);
}

/* ---- 主区：工具条 + 分组列表 + 批量 ---- */
function renderNotesList() {
  const main = $('notesMain');
  main.innerHTML = '';
  if (state.notesGroup && isMobile()) main.appendChild(buildNotesGroupChip());   // 移动端补一个可清除的分组标签（桌面靠左栏树高亮）
  main.appendChild(buildNotesToolbar());
  const listWrap = document.createElement('div');
  listWrap.className = 'notes-list';
  main.appendChild(listWrap);
  renderNotesListBody(listWrap);
}

/* 分组标签文案（当前分组 chip 用；与分类树分组语义一致） */
function notesGroupLabel(g) {
  if (!g) return '';
  if (g.source === 'all') return g.label;
  if (g.type === 'verse') return bookName(g.book) + (g.chapter != null ? ` · 第${g.chapter}章` : '');
  if (g.type === 'lr') return bookName(g.book) + ' · 生命读经' + (g.articleId != null ? ` 第${g.articleId}篇` : '');
  if (g.type === 'book') {
    const meta = seriesMeta(g.series || state.bookSeries);
    const v = meta && meta.volumes[g.volume - 1];
    const b = v && v.books && v.books[g.book];
    return bookWorkTitle((meta && meta.name) || '书报', v ? v.title : '卷' + g.volume, b ? b.title : '书' + (g.book + 1), ' · ');
  }
  if (g.type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === g.period);
    return `${(t && (t.title || t.season)) || g.period} · 听抄` + (g.chapterId != null ? ` 第${g.chapterId}篇` : '');
  }
  return '';
}

/* 当前分组标签（点了分组后显示，可一键清除 → 回到全部分组） */
function buildNotesGroupChip() {
  const wrap = document.createElement('div');
  wrap.className = 'notes-group-chip';
  const span = document.createElement('span');
  span.textContent = '分组：' + notesGroupLabel(state.notesGroup);
  const x = document.createElement('button');
  x.className = 'notes-group-chip-x';
  x.textContent = '×';
  x.title = '清除分组筛选';
  x.addEventListener('click', () => {
    state.notesGroup = null;
    renderNotesTree();
    renderNotesList();
  });
  wrap.appendChild(span);
  wrap.appendChild(x);
  return wrap;
}

function buildNotesToolbar() {
  const mobile = isMobile();
  const bar = document.createElement('div');
  bar.className = 'notes-toolbar' + (mobile ? ' notes-toolbar-mobile' : '');
  const row = (cls) => { const d = document.createElement('div'); d.className = cls; return d; };
  const btn = (cls, text, onClick) => {
    const b = document.createElement('button');
    b.className = cls; b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };
  const applySource = (v) => {
    state.notesSource = v;
    state.notesGroup = null;
    state.notesSelectedItem = null;
    saveNotesPrefs();
    renderNotesTree();
    renderNotesList();
    renderNotesPanel();
  };
  const applyColor = (v) => { state.notesColor = v; saveNotesPrefs(); renderNotesList(); };
  const applySort = (v) => { state.notesSort = v; saveNotesPrefs(); renderNotesList(); };
  const toggleSel = () => {
    state.notesSelectMode = !state.notesSelectMode;
    state.notesSelected = new Set();
    state.notesSelectedItem = null;
    renderNotesList();
    renderNotesPanel();
    // 移动端：退出多选时若残留在全屏编辑视图（多选期间 push 过），切回列表
    if (isMobile() && !state.notesSelectMode && document.body.classList.contains('mobile-study')) setMobileView('read');
  };

  // 来源（桌面平铺进工具条；移动端放进可横滑的一行，含「多选」）
  const srcWrap = mobile ? row('notes-tabs-row') : bar;
  [['all', '全部'], ['verse', '经文'], ['lr', '生命读经'], ['book', '书报'], ['morning', '听抄'], ['topic', '专题']].forEach(([v, label]) => {
    srcWrap.appendChild(btn('notes-tab' + (state.notesSource === v ? ' active' : ''), label, () => applySource(v)));
  });
  if (mobile) {
    srcWrap.appendChild(btn('notes-sort' + (state.notesSelectMode ? ' active' : ''), '多选', toggleSel));
    bar.appendChild(srcWrap);
  }

  // 颜色：桌面平铺；移动端收进「筛选」弹窗（一层深）
  if (!mobile) {
    const all = btn('notes-color' + (state.notesColor === 'all' ? ' active' : ''), '全', () => applyColor('all'));
    all.title = '全部颜色';
    bar.appendChild(all);
    COLORS.forEach(c => {
      const b = btn('notes-color' + (state.notesColor === c.id ? ' active' : ''), '', () => applyColor(c.id));
      b.style.background = c.hex;
      b.title = c.name + '：' + c.desc;
      bar.appendChild(b);
    });
  }

  // 搜索（移动端常驻一行）
  const search = document.createElement('input');
  search.className = 'notes-search';
  search.placeholder = mobile ? '搜索笔记…' : '搜索划文本 / 笔记…';
  search.value = state.notesQuery;
  // 只刷新列表主体（保留输入框焦点，连续输入不被重建打断）
  search.addEventListener('input', () => {
    state.notesQuery = search.value;
    const listWrap = document.querySelector('#notesMain .notes-list');
    if (listWrap) renderNotesListBody(listWrap);
  });

  if (mobile) {
    const r1 = row('notes-row');
    r1.appendChild(search);
    const fb = btn('notes-filter-btn', '筛选 ▾', openNotesFilter);
    if (state.notesColor !== 'all' || state.notesSort !== 'book') fb.classList.add('active');
    r1.appendChild(fb);
    bar.insertBefore(r1, bar.firstChild);
  } else {
    bar.appendChild(search);
    [['book', '书卷序'], ['time', '时间倒序']].forEach(([v, label]) => {
      bar.appendChild(btn('notes-sort' + (state.notesSort === v ? ' active' : ''), label, () => applySort(v)));
    });
    bar.appendChild(btn('notes-sort' + (state.notesSelectMode ? ' active' : ''), '多选', toggleSel));
  }
  return bar;
}

/* 移动端「筛选」弹窗：颜色 + 排序（复用 openPopup 弹窗栈） */
function openNotesFilter() {
  const colorHtml = [
    `<button class="notes-fp-color${state.notesColor === 'all' ? ' active' : ''}" data-color="all">全</button>`,
    ...COLORS.map(c => `<button class="notes-fp-color${state.notesColor === c.id ? ' active' : ''}" data-color="${c.id}" style="background:${c.hex}" title="${c.name}：${c.desc}"></button>`),
  ].join('');
  openPopup('筛选', `
    <div class="notes-fp-sec">
      <div class="notes-fp-label">颜色</div>
      <div class="notes-fp-colors">${colorHtml}</div>
    </div>
    <div class="notes-fp-sec">
      <div class="notes-fp-label">排序</div>
      <div class="notes-fp-sorts">
        <button class="notes-sort${state.notesSort === 'book' ? ' active' : ''}" data-sort="book">书卷序</button>
        <button class="notes-sort${state.notesSort === 'time' ? ' active' : ''}" data-sort="time">时间倒序</button>
      </div>
    </div>
    <div class="fb-actions"><button class="popup-btn primary" id="notesFpDone">完成</button></div>
  `);
  const body = $('popupBody');
  body.querySelectorAll('.notes-fp-color').forEach(b => b.addEventListener('click', () => {
    state.notesColor = b.dataset.color;
    saveNotesPrefs();
    body.querySelectorAll('.notes-fp-color').forEach(x => x.classList.toggle('active', x === b));
    renderNotesList();
  }));
  body.querySelectorAll('.notes-sort').forEach(b => b.addEventListener('click', () => {
    state.notesSort = b.dataset.sort;
    saveNotesPrefs();
    body.querySelectorAll('.notes-sort').forEach(x => x.classList.toggle('active', x === b));
    renderNotesList();
  }));
  const done = $('notesFpDone');
  if (done) done.addEventListener('click', () => { closePopupAll(); renderNotesList(); });
}

function renderNotesListBody(listWrap) {
  listWrap.innerHTML = '';
  const { anns, bigNotes } = notesFiltered();
  if (state.notesSelectMode && (anns.length || bigNotes.length)) {
    listWrap.appendChild(renderNotesBatchBar());
  }
  if (!anns.length && !bigNotes.length) {
    const empty = document.createElement('div');
    empty.className = 'notes-empty';
    if (state.annotations.length) {
      empty.textContent = '当前筛选下没有笔记';
      listWrap.appendChild(empty);
    } else {
      empty.textContent = '还没有任何标注或笔记';
      const cta = document.createElement('button');   // 评审 P2-4：空态是行动邀请
      cta.type = 'button';
      cta.className = 'empty-cta';
      cta.textContent = '去读经 · 划第一处';
      cta.addEventListener('click', () => enterModule('bible'));
      empty.appendChild(cta);
      listWrap.appendChild(empty);
    }
    return;
  }
  if (state.notesSort === 'time') {
    anns.forEach(a => listWrap.appendChild(renderNotesItem(a)));
    if (bigNotes.length) {
      const gl = document.createElement('div');
      gl.className = 'notes-group';
      gl.textContent = '大段笔记';
      listWrap.appendChild(gl);
      bigNotes.forEach(n => listWrap.appendChild(renderNotesBigItem(n)));
    }
  } else {
    const bigByGroup = {};
    bigNotes.forEach(n => { (bigByGroup[bigNoteGroupLabel(n)] = bigByGroup[bigNoteGroupLabel(n)] || []).push(n); });
    const groups = groupHlGlobal(anns);
    groups.forEach(g => {
      const gl = document.createElement('div');
      gl.className = 'notes-group';
      gl.textContent = g.label;
      if (state.notesSelectMode && g.items.length) {
        const allBtn = document.createElement('span');
        allBtn.className = 'notes-group-check';
        allBtn.textContent = '全选';
        allBtn.addEventListener('click', () => {
          g.items.forEach(a => state.notesSelected.add(a.id));
          renderNotesList();
        });
        gl.appendChild(allBtn);
      }
      listWrap.appendChild(gl);
      (bigByGroup[g.label] || []).forEach(n => listWrap.appendChild(renderNotesBigItem(n)));
      const locs = g.items.map(a => hlLocText(a));
      const locSame = locs.length > 1 && locs.every(l => l === locs[0]);
      g.items.forEach((a, i) => listWrap.appendChild(renderNotesItem(a, locSame && i > 0)));
    });
    Object.keys(bigByGroup).forEach(label => {
      if (groups.some(g => g.label === label)) return;
      const gl = document.createElement('div');
      gl.className = 'notes-group';
      gl.textContent = label;
      listWrap.appendChild(gl);
      bigByGroup[label].forEach(n => listWrap.appendChild(renderNotesBigItem(n)));
    });
  }
}

function renderNotesBatchBar() {
  const bar = document.createElement('div');
  bar.className = 'notes-batch-bar';
  const label = document.createElement('span');
  label.textContent = `已选 ${state.notesSelected.size} 条`;
  const del = document.createElement('button');
  del.className = 'popup-btn danger';
  del.textContent = '删除所选';
  del.addEventListener('click', () => {
    const n = state.notesSelected.size;
    if (!n) return;
    confirmDialog('批量删除', `删除选中的 ${n} 条标注？此操作不可撤销。`, () => {
      const ids = [...state.notesSelected];
      state.annotations = state.annotations.filter(a => !state.notesSelected.has(a.id));
      saveDeleted(LS_ANNOTATIONS, state.annotations, ids);
      state.notesSelected = new Set();
      state.notesSelectMode = false;
      state.notesSelectedItem = null;
      renderNotesTree();
      renderNotesList();
      renderNotesPanel();
    });
  });
  const cancel = document.createElement('button');
  cancel.className = 'popup-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => {
    state.notesSelectMode = false;
    state.notesSelected = new Set();
    renderNotesList();
  });
  bar.appendChild(label);
  bar.appendChild(del);
  bar.appendChild(cancel);
  return bar;
}

function renderNotesItem(a, hideLoc) {
  // 笔记模块条目不显示出处：分组模式组头已有定位（重复），时间排序靠笔记内容自明
  const div = buildHlItemBody(a, 'notes-item', true);
  div.classList.toggle('selected',
    state.notesSelectedItem && state.notesSelectedItem.kind === 'ann' && state.notesSelectedItem.id === a.id);
  if (state.notesSelectMode) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'notes-item-check';
    cb.checked = state.notesSelected.has(a.id);
    cb.addEventListener('click', (e) => {
      e.stopPropagation();
      if (cb.checked) state.notesSelected.add(a.id);
      else state.notesSelected.delete(a.id);
      const bar = document.querySelector('.notes-batch-bar span');
      if (bar) bar.textContent = `已选 ${state.notesSelected.size} 条`;
    });
    div.insertBefore(cb, div.firstChild);
  }
  if (a.createdAt) {
    const time = document.createElement('span');
    time.className = 'notes-item-time';
    time.textContent = fmtTime(a.createdAt);
    // 时间放首行行尾（在笔记块之前），笔记独占一行不被时间挤到第三行
    const noteEl = div.querySelector('.hl-note');
    if (noteEl) div.insertBefore(time, noteEl);
    else div.appendChild(time);
  }
  div.addEventListener('click', () => {
    // 移动端多选态：点条目本体 = 勾选/取消；无复选框（大段笔记）则不动，绝不进全屏编辑面板
    if (state.notesSelectMode && isMobile()) {
      const cb = div.querySelector('.notes-item-check');
      if (cb) cb.click();
      return;
    }
    selectNotesItem({ kind: 'ann', id: a.id });
  });
  return div;
}

function renderNotesBigItem(n) {
  const div = document.createElement('div');
  div.className = 'notes-item' + (
    state.notesSelectedItem && state.notesSelectedItem.kind === 'note' &&
    state.notesSelectedItem.dict === n.dict && state.notesSelectedItem.key === n.key ? ' selected' : '');
  const kind = document.createElement('span');
  kind.className = 'notes-item-kind';
  kind.textContent = '📝';
  const loc = document.createElement('span');
  loc.className = 'hl-loc';
  loc.textContent = n.loc;
  const text = document.createElement('span');
  text.className = 'hl-text';
  text.textContent = n.text;
  div.appendChild(kind);
  div.appendChild(loc);
  div.appendChild(text);
  div.addEventListener('click', () => {
    // 移动端多选态：点条目本体 = 勾选/取消；无复选框（大段笔记）则不动，绝不进全屏编辑面板
    if (state.notesSelectMode && isMobile()) {
      const cb = div.querySelector('.notes-item-check');
      if (cb) cb.click();
      return;
    }
    selectNotesItem({ kind: 'note', dict: n.dict, key: n.key });
  });
  return div;
}

/* ---- 右栏编辑面板 ---- */
function renderNotesPanel() {
  const side = $('notesSide');
  side.innerHTML = '';
  const item = state.notesSelectedItem;
  if (!item) {
    const empty = document.createElement('div');
    empty.className = 'notes-panel-empty';
    empty.innerHTML = `
      <svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="2.4"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M14 6h14l8 8v28H14z"/>
        <path d="M28 6v8h8"/>
        <path d="M18 26h12M18 31h12M18 21h5"/>
      </svg>
      <div class="notes-panel-empty-title">未选中条目</div>
      <div class="notes-panel-empty-desc">点击左侧条目在此查看与编辑<br>编辑笔记 / 改色 / 下划线 / 删除</div>`;
    side.appendChild(empty);
    return;
  }
  if (item.kind === 'ann') {
    const a = state.annotations.find(x => x.id === item.id);
    if (!a) { state.notesSelectedItem = null; renderNotesPanel(); return; }
    const title = document.createElement('div');
    title.className = 'notes-panel-title';
    title.textContent = a.type === 'verse' ? '经文标注' : a.type === 'lr' ? '生命读经标注' : a.type === 'book' ? '书报标注' : '听抄标注';
    side.appendChild(title);
    const meta = document.createElement('div');
    meta.className = 'notes-panel-meta';
    meta.textContent = `${annGroupLabel(a)}${a.createdAt ? ' · ' + fmtTime(a.createdAt) : ''}`;
    side.appendChild(meta);
    const text = document.createElement('div');
    text.className = 'notes-panel-text';
    text.textContent = annotationText(a) || '（内容已失效）';
    side.appendChild(text);
    const ta = document.createElement('textarea');
    ta.className = 'lr-note-ta';
    ta.placeholder = '写点笔记…';
    ta.value = a.note || '';
    ta.addEventListener('input', () => {
      a.note = ta.value;
      save(LS_ANNOTATIONS, state.annotations);
    });
    ta.addEventListener('blur', () => {
      // 笔记清空后：无颜色/无下划线 → 等同删除该条（与 saveNote 行为一致）；
      // 仍有颜色/下划线 → 降级为纯划线，退出笔记管理（阅读器右栏划线汇总仍可见），清空选中
      const hasNote = (a.note || '').trim();
      if (!hasNote && !a.colorId && !a.underline) { deleteAnn(a.id); return; }
      renderNotesList();
      if (!hasNote) { state.notesSelectedItem = null; renderNotesPanel(); }
    });
    side.appendChild(ta);
    const row = document.createElement('div');
    row.className = 'notes-panel-row';
    COLORS.forEach(c => {
      const sw = document.createElement('button');
      sw.className = 'notes-color';
      sw.style.background = c.hex;
      sw.title = c.name + '：' + c.desc;
      sw.classList.toggle('active', a.colorId === c.id && !a.underline);
      sw.addEventListener('click', () => changeAnnColor(a.id, c.id));
      row.appendChild(sw);
    });
    const ul = document.createElement('button');
    ul.className = 'notes-sort' + (a.underline ? ' active' : '');
    ul.textContent = '下划线';
    ul.addEventListener('click', () => toggleAnnUnderline(a.id));
    row.appendChild(ul);
    side.appendChild(row);
    const actions = document.createElement('div');
    actions.className = 'notes-panel-row';
    const del = document.createElement('button');
    del.className = 'popup-btn danger';
    del.textContent = '删除';
    del.addEventListener('click', () => confirmDialog('删除标注', '删除这条标注？此操作不可撤销。', () => deleteAnn(a.id)));
    actions.appendChild(del);
    side.appendChild(actions);
    return;
  }
  if (item.kind === 'note') {
    const entry = NOTES_DICTS.find(x => x.dict === item.dict);
    const store = state[item.dict];
    if (!store || !(item.key in store)) { state.notesSelectedItem = null; renderNotesPanel(); return; }
    const title = document.createElement('div');
    title.className = 'notes-panel-title';
    title.textContent = '大段笔记';
    side.appendChild(title);
    const meta = document.createElement('div');
    meta.className = 'notes-panel-meta';
    meta.textContent = bigNoteLoc(item.type || (entry && entry.type), item.key);
    side.appendChild(meta);
    const ta = document.createElement('textarea');
    ta.className = 'lr-note-ta';
    ta.placeholder = '写点笔记…';
    ta.value = store[item.key] || '';
    ta.addEventListener('input', () => {
      store[item.key] = ta.value;
      save(entry.lsKey, store);
    });
    ta.addEventListener('blur', () => {
      if (!(store[item.key] || '').trim()) { deleteBigNote(item.dict, item.key); renderNotesTree(); renderNotesList(); renderNotesPanel(); }
    });
    side.appendChild(ta);
    const actions = document.createElement('div');
    actions.className = 'notes-panel-row';
    const del = document.createElement('button');
    del.className = 'popup-btn danger';
    del.textContent = '删除';
    del.addEventListener('click', () => confirmDialog('删除笔记', '删除这条笔记？此操作不可撤销。', () => {
      deleteBigNote(item.dict, item.key);
      renderNotesTree();
      renderNotesList();
      renderNotesPanel();
    }));
    actions.appendChild(del);
    side.appendChild(actions);
  }
}

function renderHighlights(anns, groupFn, opts) {
  const section = document.createElement('div');
  section.className = 'hl-section';
  const header = document.createElement('div');
  header.className = 'hl-header';
  // 标题放 span：重读按钮固定在右侧，setHeader 只写文本，切来源 tab 不覆盖按钮
  const headerText = document.createElement('span');
  header.appendChild(headerText);
  // 计数区分「划线」与「笔记」：带 note 的条目单独计数（切来源 tab 时同步刷新）
  const setHeader = (list) => {
    const noted = list.filter(annHasNote).length;
    headerText.textContent = `划线汇总 ${list.length}${noted ? ` · 笔记 ${noted}` : ''}`;
  };
  // 重读：当前阅读单元存在无笔记划线时才显示（四个阅读器共用本函数，范围由 activeModule 决定）
  if (opts && opts.reread) {
    const scope = rereadUnitScope();
    if (scope && scope.anns.some(a => !annHasNote(a))) {
      const rereadBtn = document.createElement('button');
      rereadBtn.className = 'hl-reread-btn';
      rereadBtn.textContent = '重读';
      rereadBtn.title = `移除${scope.label}划线，保留笔记`;
      rereadBtn.addEventListener('click', rereadUnit);
      header.appendChild(rereadBtn);
    }
  }
  section.appendChild(header);
  if (!anns.length) {
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.textContent = '划线的经文或生命读经会汇总在这里，点击可跳回原文';
    section.appendChild(hint);
    return section;
  }
  const verseItems = anns.filter(a => a.type === 'verse');
  const lrItems = anns.filter(a => a.type === 'lr');
  const bookItems = anns.filter(a => a.type === 'book');
  const morningItems = anns.filter(a => a.type === 'morning');
  const doGroup = groupFn || groupHl;
  const hideGroupHeader = !!(opts && opts.hideGroupHeader);
  const hideItemLoc = !!(opts && opts.hideItemLoc);
  const box = document.createElement('div');
  const renderList = (list) => {
    box.innerHTML = '';
    const groups = doGroup(list);
    if (!groups.length) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = '此分类暂无划线';
      box.appendChild(hint);
      return;
    }
    groups.forEach(g => {
      // 右栏（书报/生命读经/听抄）的 anns 已按 chapter/article 过滤，
      // 组标签 = 当前模块元数据、单条 loc = 当前章，都是冗余信息
      if (!hideGroupHeader) {
        const gl = document.createElement('div');
        gl.className = 'hl-group';
        gl.textContent = g.label;
        box.appendChild(gl);
      }
      // 同组多条划线的定位标签全相同时（如书报右栏固定一章）只首条显示
      const locs = g.items.map(a => hlLocText(a));
      const locSame = locs.length > 1 && locs.every(l => l === locs[0]);
      // 带笔记的条目置顶（笔记=自己做的内容，划线=阅读标记）
      const noted = g.items.filter(a => a.note && a.note.trim());
      const plain = g.items.filter(a => !(a.note && a.note.trim()));
      [...noted, ...plain].forEach((a, i) => box.appendChild(renderHlItem(a, hideItemLoc || (locSame && i > 0))));
    });
  };
  // 单一来源（书报/生命读经/听抄右栏天然如此）跳过来源 tab：避免"全部(N)=经文/书报(N)"的冗余
  // 读经研读列（anns 混合 verse+lr）保留 tab 用于切换
  const typeSet = new Set(anns.map(a => a.type));
  const showTabs = typeSet.size > 1;
  if (showTabs) {
    // 来源 tab：全部 / 经文 / 生命读经 / 书报 / 晨兴
    const tabs = document.createElement('div');
    tabs.className = 'hl-tabs';
    const mkTab = (label, list) => {
      const t = document.createElement('button');
      t.className = 'hl-tab';
      t.textContent = `${label}（${list.length}）`;
      t.addEventListener('click', () => {
        tabs.querySelectorAll('.hl-tab').forEach(x => x.classList.toggle('active', x === t));
        setHeader(list);
        renderList(list);
      });
      return t;
    };
    const tabAll = mkTab('全部', anns);
    const tabsArr = [tabAll, mkTab('经文', verseItems), mkTab('生命读经', lrItems)];
    if (bookItems.length) tabsArr.push(mkTab('书报', bookItems));
    if (morningItems.length) tabsArr.push(mkTab('听抄', morningItems));
    const topicItems = anns.filter(a => a.type === 'topic');
    if (topicItems.length) tabsArr.push(mkTab('专题', topicItems));
    tabs.append(...tabsArr);
    tabAll.classList.add('active');
    section.appendChild(tabs);
  }
  section.appendChild(box);
  setHeader(anns);
  renderList(anns);
  return section;
}

function renderHlItem(a, hideLoc) {
  const div = buildHlItemBody(a, undefined, hideLoc);
  div.addEventListener('click', () => { navigateToAnnotation(a); });
  return div;
}

// 条目主体：左侧色条 + 定位 + 划文本 + 笔记摘要（研读列/模块右栏与笔记管理模块共用）
// 视觉：4px 色条 + 整行 8% 同色背景，文字深色；underline 类型保留白底+橙下划线
function buildHlItemBody(a, cls, hideLoc) {
  const div = document.createElement('div');
  div.className = cls || 'hl-item';
  if (a.underline) {
    // 下划线型无颜色分类，用统一橙色底表达"有标注但无分类"，与有色标注底色模式对齐
    div.style.backgroundColor = 'var(--note-soft)';   // 与 --note-wavy 同源的 8% 橙底（token 化 2026-10-16）
  } else {
    div.style.backgroundColor = colorBgSoft(a.colorId);   // 8% 同色背景
  }
  const text = document.createElement('span');
  text.className = 'hl-text';
  // 原文兜底：annotationText 取不到且无快照时给占位文案，避免「只有笔记没有原文」的空条目
  // （反馈 #13：旧标注可能没有 text 快照，正文数据又未加载 → 原文一直显示空白被误以为没有出处）
  text.textContent = annotationText(a) || a.text || '（原文缺失）';
  // 同一组内定位标签全相同时（如书报右栏固定一章）只首条显示，避免视觉上像内容重复
  if (!hideLoc) {
    const loc = document.createElement('span');
    loc.className = 'hl-loc';
    loc.textContent = hlLocText(a);
    div.appendChild(loc);
  }
  div.appendChild(text);
  if (a.note) {
    const noteEl = document.createElement('div');
    noteEl.className = 'hl-note';
    noteEl.textContent = '📝 ' + a.note;
    div.appendChild(noteEl);
  }
  return div;
}

// 定位文案（研读列条目与笔记管理模块共用）
function hlLocText(a) {
  if (a.type === 'verse') return `${a.chapter}:${a.verse}${a.half}`;
  if (a.type === 'lr') {
    const nm = (state.books && state.books.find(b => b.index === a.book)) || {};
    return `${nm.name || '生命读经'} 第${a.articleId}篇`;
  }
  if (a.type === 'book') {
    const meta = seriesMeta(a.series);
    const metaVol = meta ? meta.volumes[a.volume - 1] : null;
    const metaBook = metaVol && metaVol.books[a.book];
    return metaBook ? `${metaBook.title} · 第${a.chapter + 1}章` : `书报 卷${a.volume}书${a.book + 1} 第${a.chapter + 1}章`;
  }
  if (a.type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === a.period);
    return `${(t && (t.title || t.season)) || a.period} · 第${a.chapterId}篇`;
  }
  if (a.type === 'topic') {
    // 专题：<专题> · <书卷> · 第N屏（page 键自带屏号）
    const p = topicPageParts(a.page);
    const topic = TOPICS[a.topic] || (p && TOPICS[p.topic]) || {};
    const book = bookName(a.book || (p && p.book));
    return [topic.title || '专题', book, p ? `第${p.screen}屏` : ''].filter(Boolean).join(' · ');
  }
  return '';
}

function annotationText(a) {
  let slice = '';
  if (a.type === 'verse') {
    // 用标注自己的书卷取缩写（全局模式下当前书卷可能与标注书卷不同）
    const acr = (state.books.find(b => b.index === a.book) || state.currentBook).acronym;
    const key = `${acr}${a.chapter}:${a.verse}${a.half || ''}`;
    const marked = (state.bibleText || {})[key];
    if (!marked) return a.text || '';
    slice = parseMarkedText(marked).plain.slice(a.start, a.end);
  } else if (a.type === 'lr') {
    // 当前卷无该篇（跨书卷）时查 lrVolumes 缓存
    const art = ((state.lifereading && state.lifereading.articles) || []).find(x => x.id === a.articleId)
      || ((state.lrVolumes[a.book] || { articles: [] }).articles || []).find(x => x.id === a.articleId);
    if (!art) return a.text || '';
    slice = (art.content || '').slice(a.start, a.end);
  } else if (a.type === 'book') {
    // 书报：按系列+辑内容缓存
    const vols = state.bookVolumes[a.series] || {};
    const vol = vols[a.volume];
    const book = vol && vol.books[a.book];
    const ch = book && book.chapters[a.chapter];
    if (!ch) return a.text || '';
    slice = (ch.content || '').slice(a.start, a.end);
  } else if (a.type === 'morning') {
    const data = state.morningData[a.period];
    const ch = data && data.chapters.find(c => c.number === a.chapterId);
    if (!ch) return a.text || '';
    slice = (ch.content || '').slice(a.start, a.end);
  }
  // 偏移失效时退回保存的文本快照（自愈前的兜底）
  return (a.text && slice !== a.text) ? a.text : slice;
}

/* ============ 移动端单视图切换（读经 / 研读） ============ */
function isMobile() { return window.innerWidth <= 900; }

// 移动端同一时刻只显示一个视图：读经（经文）或研读（注解/生命读经/我的笔记）
// 模式切换在顶栏 crumb 右侧的「读经|研读」pill；桌面端调用为 no-op（pill 隐藏，body 类无 CSS 效果）
function setMobileView(view) {
  if (!isMobile() || state.screen === 'home') return;   // 首页是第三种态，不切读/研
  document.body.classList.toggle('mobile-study', view === 'study');
  syncModePill();
}

// pill 高亮与实际视图态对齐（showHome 会把 body.mobile-study 重置回读经，但首页不更新
// pill——带着「研读」高亮进下一模块时高亮残留，与实际显示的读经视图脱节，四模块切换对比发现）
function syncModePill() {
  const view = document.body.classList.contains('mobile-study') ? 'study' : 'read';
  document.querySelectorAll('#modePill .mode-pill-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === view));
}

// 当前章匹配的生命读经篇目（与 renderLifereading 同一套匹配：lrMap 手动覆盖 + autoMatch 自动）
function matchedLrArticles() {
  const articles = (state.lifereading && state.lifereading.articles) || [];
  const acr = state.currentBook.acronym, ch = state.currentChapter;
  const manual = state.lrMap[`${acr}${ch}`];
  const ids = manual !== undefined ? manual : autoMatchLrIds(articles, ch);
  return ids.map(id => articles.find(a => a.id === id)).filter(Boolean);
}

// 轻提示（底部弹出，自动消失；供同步状态、空状态等轻量提醒）
function showToast(text, cls, opts) {
  let t = $('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.addEventListener('mouseenter', () => clearTimeout(t._timer));
    // 悬停暂停（评审 F10）。移开后的续走时长必须沿用本次 toast 的秒数——
    // 原实现硬编码 1200ms，把删除标注的 5s 撤销窗口在指针划过之后腰斩成 1.2s
    // （2026-11-10 实测：配置 5000ms，mouseleave 后 1202ms 就消失）。
    t.addEventListener('mouseleave', () => {
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), t._resumeMs || 1200);
    });
    document.body.appendChild(t);
  }
  const ms = (opts && opts.seconds) || 2600;
  const incomingAction = !!(opts && opts.label);
  // 撤销窗保护（2026-11-10）：toast 是单例，后到的一条会 textContent= 把撤销按钮整体抹掉
  // （实测删除标注后 5s 内来一条同步状态提示，撤销入口就没了）。带动作的 toast 仍在展示时，
  // 让无动作的普通提示让位——丢掉一条轻提示，好过丢掉一次可撤销的删除。
  if (!incomingAction && t.classList.contains('show') && t.querySelector('.toast-action')) return;
  t._resumeMs = ms;   // 悬停恢复时按这一档续走
  t.textContent = text;
  if (opts && opts.label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = opts.label;
    btn.addEventListener('click', () => { clearTimeout(t._timer); t.classList.remove('show'); if (opts.onAction) opts.onAction(); });
    t.appendChild(btn);
  }
  t.className = `toast show ${cls || ''}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), ms);
}

// 移动端 crumb 点击 → 章节选择弹窗（章网格 + 顶部书卷横向切换）
// 章节选择弹窗（首页读经块 / 移动端 crumb 共用）：initBook 指定初始书卷，默认当前书卷
// 移动端研读+生命读经 tab 时 ☰ → 篇目 + 纲目导航（点击滚动定位）
function openLrNavSheet() {
  const matched = matchedLrArticles();
  if (!matched.length) {
    showToast('本章暂无相关生命读经');
    return;
  }
  let html = '<div class="lrn-list">';
  matched.forEach(a => {
    const headings = extractLrHeadings(a.content || '');
    html += `<div class="lrn-group" data-article="${a.id}">`;
    html += `<div class="lrn-group-title" data-jump="${a.id}">${escapeHtml(a.title)}</div>`;
    headings.forEach((h, i) => {
      html += `<div class="lr-toc-item lr-toc-l${Math.min(h.level, 10)}" data-target="lrh-${a.id}-${i}">${escapeHtml(h.text)}</div>`;
    });
    html += '</div>';
  });
  html += '</div>';
  openPopup('生命读经导航', html);
  const list = document.querySelector('#popupBody .lrn-list');
  if (!list) return;
  list.addEventListener('click', (e) => {
    const toc = e.target.closest('.lr-toc-item');
    if (toc) {
      const el = document.getElementById(toc.dataset.target);
      if (!el) return;
      closePopupAll();
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1600);
      return;
    }
    const g = e.target.closest('.lrn-group-title');
    if (g) {
      closePopupAll();
      const content = document.querySelector(`.lr-content[data-article="${g.dataset.jump}"]`);
      if (content) content.closest('.lr-item').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

function jumpToVerse(chapter, verse, half) {
  setMobileView('read');
  if (chapter !== state.currentChapter) {
    selectChapter(chapter).then(() => scrollToVerse(verse, half));
  } else {
    scrollToVerse(verse, half);
  }
}

function scrollToVerse(verse, half) {
  const vtext = document.querySelector(`.vtext[data-verse="${verse}${half}"]`);
  if (!vtext) return;
  const verseEl = vtext.closest('.verse');
  verseEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  verseEl.classList.add('flash');
  setTimeout(() => verseEl.classList.remove('flash'), 1600);
}

function jumpToLr(articleId) {
  setMobileView('study');
  state.activeTab = 'lifereading';
  document.querySelectorAll('.study-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'lifereading'));
  renderStudy();
  requestAnimationFrame(() => {
    const content = document.querySelector(`.lr-content[data-article="${articleId}"]`);
    if (!content) return;
    const item = content.closest('.lr-item');
    item.scrollIntoView({ behavior: 'smooth', block: 'center' });
    item.classList.add('flash');
    setTimeout(() => item.classList.remove('flash'), 1600);
  });
}

// 全局笔记点击跳转：跨书卷先选书再定位（同书卷行为与现状一致）
// 模块感知：生命读经/书报模块内点击 → 就地切篇/章并滚动；否则回读经模块走原文定位
async function navigateToAnnotation(a) {
  if (a.type === 'topic') {
    // 旧版专题标注（1.0.59 的阅读屏已下线）：只能回到专题页，原文已不在页面里
    const m = String(a.page || '').match(/^([^:]+):(\d+)#/);
    const topicId = a.topic || (m && m[1]);
    if (topicId && TOPICS[topicId]) await openTopic(topicId);
    return;
  }
  if (a.type === 'lr' && state.activeModule === 'lifereading') {
    if (a.book !== state.lrBookIndex || a.articleId !== state.lrArticleId) {
      await selectLrVolume(a.book);
      await selectLrArticle(a.articleId);
    }
    // 已在本篇：滚动到标注位置
    const mark = document.querySelector(`#lrMain mark[data-ann-id="${a.id}"]`);
    if (mark) mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (a.type === 'book' && state.activeModule === 'books') {
    if (a.volume !== state.bookVolume || a.book !== state.bookBook || a.chapter !== state.bookChapter) {
      await selectBookChapter(a.volume, a.book, a.chapter);
    }
    const mark = document.querySelector(`#bookMain mark[data-ann-id="${a.id}"]`);
    if (mark) mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  await enterModule('bible');
  if (a.type === 'verse') {
    if (a.book !== state.currentBook.index) await selectBook(a.book, a.chapter);
    else if (a.chapter !== state.currentChapter) await selectChapter(a.chapter);
    jumpToVerse(a.chapter, a.verse, a.half);
  } else if (a.type === 'lr') {
    if (a.book !== state.currentBook.index) await selectBook(a.book, 1);
    const art = ((state.lifereading && state.lifereading.articles) || []).find(x => x.id === a.articleId)
      || ((state.lrVolumes[a.book] || { articles: [] }).articles || []).find(x => x.id === a.articleId);
    const ch = art && art.verses && art.verses.length ? (parseInt(String(art.verses[0])) || 1) : 1;
    if (ch !== state.currentChapter) await selectChapter(ch);
    jumpToLr(a.articleId);
  } else if (a.type === 'book') {
    await enterModule('books', { series: a.series, volume: a.volume, book: a.book, chapter: a.chapter });
    const mark = document.querySelector(`#bookMain mark[data-ann-id="${a.id}"]`);
    if (mark) mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (a.type === 'morning') {
    await enterModule('morning', { period: a.period, chapterId: a.chapterId });
    const mark = document.querySelector(`#morningMain mark[data-ann-id="${a.id}"]`);
    if (mark) mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/* ============ 生命读经（篇目弹窗 / 卷缓存） ============ */
// 篇目列表弹窗（crumb 点击 / 全局笔记入口），点击 → 统一入口 openLrArticle
// 篇目选择弹窗（crumb 点击 / 移动端 ☰ 共用）：顶部 66 卷 Tab + 下方当前卷篇目列表，两级快速跨卷切换
// 加载并缓存某卷生命读经（selectBook 懒加载后也写入同一缓存，见 selectBook）
// 在途去重（pending 字典复用同一 Promise）：慢网下大卷下载数十秒，期间重复触发不再二次下载
async function ensureLrVolume(bookIndex) {
  if (state.lrVolumes[bookIndex]) return state.lrVolumes[bookIndex];
  const b = state.books.find(x => x.index === bookIndex);
  if (!b) return null;
  if (state.lrVolPending && state.lrVolPending[bookIndex]) return state.lrVolPending[bookIndex];
  state.lrVolPending = state.lrVolPending || {};
  const p = (async () => {
    // 加载/错误 UI 不写这里：本函数还被抽屉浏览、生命读经全卷预取等后台路径调用，
    // 写 #lrMain 会顶掉正文且无人重绘（#38）。由真正渲染主区的入口（enter/renderMain）负责提示。
    try {
      const data = await fetchJSONStall(`data/lifereading/${encodeURIComponent(b.acronym)}.json`);
      data.bookIndex = bookIndex;
      data.name = b.name;
      state.lrVolumes[bookIndex] = data;
      return data;
    } catch (e) {
      return null;
    } finally {
      delete state.lrVolPending[bookIndex];
    }
  })();
  state.lrVolPending[bookIndex] = p;
  return p;
}

// 生命读经主区进入/切换时调用：未缓存时写 loading 占位；失败写错误+重试
// （#38：提示只由真正更新正文的路径触发，抽屉切卷/预取等后台调用不碰 #lrMain）
function showLrMainLoading(bookIndex) {
  if (state.lrVolumes[bookIndex]) return;
  showLoadingHint($('lrMain'), '生命读经加载中…');
}
function showLrMainError(bookIndex) {
  showLoadingError($('lrMain'), '生命读经加载失败', () => {
    ensureLrVolume(bookIndex).then((vol) => {
      if (vol && state.activeModule === 'lifereading' && state.lrBookIndex === bookIndex) READER_MODULES.lifereading.renderMain();
    });
  });
}

/* ============ 生命读经阅读器模块 ============ */
let _lrSpy = null;   // 模块右栏纲目滚动高亮句柄（切篇/切 tab 前解绑防堆积）

// 生命读经全卷篇目标题索引（data/lr-titles.json，export.py 导出，~200KB）
// 避免模块级搜索拉全量 28MB 正文；按 acronym 关联 books.json 取卷名/bookIndex
async function ensureLrTitleIndex() {
  if (state.lrTitleIndex) return state.lrTitleIndex;
  try {
    const list = await fetchJSON('data/lr-titles.json');
    const bookOf = {};
    state.books.forEach(b => { bookOf[b.acronym] = b; });
    state.lrTitleIndex = {
      flat: (list || []).map(t => {
        const b = bookOf[t.acronym];
        return { book: b ? b.index : -1, volName: b ? b.name : t.acronym, id: t.id, title: t.title || '' };
      }).filter(t => t.book >= 0),
    };
    return state.lrTitleIndex;
  } catch (e) {
    state.lrTitleIndex = null;
    return null;
  }
}

// 右栏：纲目 | 笔记（state.lrSideTab）
function renderLrSide() {
  const side = $('lrSide');
  side.innerHTML = '';
  const tabs = document.createElement('div');
  tabs.className = 'lr-side-tabs';
  [['outline', '纲目'], ['notes', '笔记']].forEach(([v, label]) => {
    const b = document.createElement('button');
    b.className = 'lr-side-tab' + (state.lrSideTab === v ? ' active' : '');
    b.textContent = label;
    b.addEventListener('click', () => { state.lrSideTab = v; renderLrSide(); });
    tabs.appendChild(b);
  });
  const body = document.createElement('div');
  body.className = 'lr-side-body';
  if (state.lrSideTab === 'outline') renderLrOutline(body);
  else renderLrNotes(body);
  side.appendChild(tabs);
  side.appendChild(body);
}

// 右栏纲目：extractLrHeadings 生成 toc，点击滚动定位 + 正文滚动高亮
function renderLrOutline(body) {
  if (_lrSpy) { $('textCol').removeEventListener('scroll', _lrSpy); _lrSpy = null; }
  const vol = state.lrVolumes[state.lrBookIndex];
  const art = vol && vol.articles.find(a => a.id === state.lrArticleId);
  if (!art) { body.innerHTML = '<div class="empty-hint">本篇无纲目</div>'; return; }
  const headings = extractLrHeadings(art.content || '');
  if (!headings.length) { body.innerHTML = '<div class="empty-hint">本篇无纲目</div>'; return; }
  const outline = document.createElement('div');
  outline.className = 'lr-outline';
  const group = document.createElement('div');
  group.className = 'lr-outline-group';
  headings.forEach((h, i) => {
    const item = document.createElement('div');
    item.className = `lr-toc-item lr-toc-l${h.level}`;
    item.dataset.target = `lrh-${art.id}-${i}`;
    item.textContent = h.text;
    item.addEventListener('click', () => {
      const el = document.getElementById(item.dataset.target);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setLrOutlineActive(outline, item.dataset.target);
    });
    group.appendChild(item);
  });
  outline.appendChild(group);
  body.appendChild(outline);
  _lrSpy = bindLrOutlineSpy($('textCol'), outline);
}

// 右栏笔记：篇级笔记 textarea + 本篇标注汇总
function renderLrNotes(body) {
  const key = `${state.lrBookIndex}:${state.lrArticleId}`;
  const ta = document.createElement('textarea');
  ta.className = 'lr-note-ta';
  ta.placeholder = '写点本篇的领受…';
  ta.value = state.lrNotes[key] || '';
  ta.addEventListener('input', () => {
    state.lrNotes[key] = ta.value;
    save(LS_LR_NOTES, state.lrNotes);
  });
  body.appendChild(ta);
  const anns = state.annotations.filter(a =>
    a.type === 'lr' && a.book === state.lrBookIndex && a.articleId === state.lrArticleId);
  body.appendChild(renderHighlights(anns, undefined, { hideGroupHeader: true, hideItemLoc: true, reread: true }));
}

// 同卷切篇：重渲染主区 + 右栏 + crumb + 左栏 active，正文滚顶
async function selectLrArticle(articleId) {
  state.lrArticleId = articleId;
  save(LS_LR_LAST, { book: state.lrBookIndex, articleId });
  const vol = state.lrVolumes[state.lrBookIndex];
  const art = vol && (vol.articles || []).find(a => a.id === articleId);
  if (art) pushHistory('lifereading', { book: state.lrBookIndex, articleId }, `第${articleId}篇 ${dwChapterLabel(dwArtLabel(art.title))}`);
  renderDrawer();   // 停靠抽屉同步 cur 高亮（左栏已删）
  const mod = READER_MODULES.lifereading;
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('lifereading');   // 回到该篇上次读到的位置；换篇则滚顶
  syncRoute();
}

// 切卷 → 该卷第一篇
async function selectLrVolume(bookIndex) {
  state.lrBookIndex = bookIndex;
  showLrMainLoading(bookIndex);
  const vol = await ensureLrVolume(bookIndex);
  if (state.lrBookIndex !== bookIndex) return;
  if (!vol) { showLrMainError(bookIndex); showToast('该卷生命读经数据缺失'); return; }
  state.lrArticleId = (vol.articles[0] || {}).id;
  save(LS_LR_LAST, { book: bookIndex, articleId: state.lrArticleId });
  const firstArt = (vol.articles || []).find(a => a.id === state.lrArticleId);
  if (firstArt) pushHistory('lifereading', { book: bookIndex, articleId: state.lrArticleId }, `第${state.lrArticleId}篇 ${dwChapterLabel(dwArtLabel(firstArt.title))}`);
  const mod = READER_MODULES.lifereading;
  await mod.renderNav();
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('lifereading');   // 回到该篇上次读到的位置；换卷则滚顶
  syncRoute();
}

// 统一入口（首页搜索 / crumb 篇目 / 全局笔记 / 合集块）：模块内切篇，模块外进模块
async function openLrArticle(bookIndex, art) {
  if (state.activeModule === 'lifereading' && state.screen === 'work') {
    if (bookIndex !== state.lrBookIndex) await selectLrVolume(bookIndex);
    if (state.lrArticleId !== art.id) await selectLrArticle(art.id);
  } else {
    // 模块外进入，含「同模块但停在首页」：enterModule 同模块幂等不重渲染，需补切到目标篇目，
    // 否则内容在隐藏层更新、界面停在首页（无可见反应）
    const sameModule = state.activeModule === 'lifereading';
    await enterModule('lifereading', { bookIndex, articleId: art.id });
    if (sameModule) {
      if (bookIndex !== state.lrBookIndex) await selectLrVolume(bookIndex);
      if (state.lrArticleId !== art.id) await selectLrArticle(art.id);
    }
  }
}

/* ============ 书报阅读器模块（多系列：倪柝声文集，后续系列同构扩展） ============ */
async function ensureBookSeriesIndex() {
  if (state.bookSeriesIndex) return state.bookSeriesIndex;
  try { state.bookSeriesIndex = await fetchJSON('data/books/index.json'); } 
  catch (e) { state.bookSeriesIndex = { series: [] }; }
  // 预取全部系列元数据进 seriesMetaCache（标注分组/笔记树按标注 series 取，轻量文件后台并发）
  (state.bookSeriesIndex.series || []).forEach(s => prefetchSeriesMeta(s.id).then(() => {
    // 预取完成时若用户正停在笔记管理视图，兜底文案（卷N书N）重渲染为真名
    if (state.activeModule === 'notes') { renderNotesTree(); renderNotesList(); }
  }));
  return state.bookSeriesIndex;
}
async function ensureBookMeta() {
  if (state.bookMeta && state.bookMetaSeries === state.bookSeries) return state.bookMeta;
  const series = state.bookSeries;   // 调用瞬间的系列：await 期间用户可能已切走
  try {
    const meta = await fetchJSON(`data/books/${series}.json`);
    // 仅当仍停在本系列才写缓存：并发场景（切系列瞬间抽屉刷新/启动链也在拉元数据）
    // 下别系列的数据不得顶替当前系列缓存——否则 crumb/分组标签显示错系列且污染持续
    if (state.bookSeries === series) { state.bookMeta = meta; state.bookMetaSeries = series; }
    return meta;
  } catch (e) { return null; }
}

// 系列元数据缓存（标注分组/笔记树按标注自己的 series 取，与当前浏览系列无关）。
// 同步读缓存——元数据由 prefetchSeriesMeta（异步）在启动与进书报模块时预取；
// 缓存未命中返回 null，调用方走“卷N书N”兜底，下次预取完成后重渲染即恢复。
// 结构约定：{name, volumes: [{title, books: [{title, chapters: [标题]}]}]}——十二篮等
// 无书级系列的 books 每辑一个条目（title=辑名、chapters=篇标题列表），复用同一结构
// 书报出处三段拼接：单卷系列的卷名常与系列名同名（如「教会与事奉类」），相邻去重防「教会与事奉类·教会与事奉类·…」
function bookWorkTitle(metaName, volTitle, bookTitle, sep = '·') {
  const m = metaName || '';
  const v = (volTitle && volTitle !== m) ? volTitle : '';   // 仅省略与系列名同名的单卷卷名
  return [m, v, bookTitle || ''].filter(Boolean).join(sep);
}
function seriesMeta(series) {
  if (!series) return null;
  if (state.bookMeta && state.bookMetaSeries === series) return state.bookMeta;
  return (state.seriesMetaCache && state.seriesMetaCache[series]) || null;
}

// 异步预取系列元数据进缓存（fire-and-forget；完成后由调用方决定是否重渲染）
async function prefetchSeriesMeta(series) {
  if (!series || (state.seriesMetaCache && state.seriesMetaCache[series])) return;
  if (state.bookMeta && state.bookMetaSeries === series) return;
  state.seriesMetaCache = state.seriesMetaCache || {};
  try {
    state.seriesMetaCache[series] = await fetchJSONStall(`data/books/${series}.json`);
  } catch (e) { /* 数据缺失保持无缓存，调用方走兜底 */ }
}

/* ---- 人物词典（原型：十二篮正文人名可点 → 弹人物小传） ----
   数据 data/persons.json 由 scripts/export-persons.py 派生（人物名/别名/生卒/简介/小传摘录 +
   小传出处定位）。scope 收敛启用范围（原型阶段仅 ['slat']），前端按 series 判定，扩范围只改数据。 */
async function ensurePersonsData() {
  if (state.personsData) return state.personsData;
  if (state.personsPending) return state.personsPending;
  state.personsPending = (async () => {
    try {
      state.personsData = await fetchJSON('data/persons.json');
    } catch (e) {
      // 失败置空表（本会话不再重试，页面无人物链接，不影响其它功能）
      state.personsData = { scope: [], blockWords: [], persons: [] };
    } finally {
      state.personsPending = null;
    }
    return state.personsData;
  })();
  return state.personsPending;
}

// 编译匹配表：人物别名 + 复合词保护，按长度降序（最长优先，故「路德马丁」先于「加尔文」类短名命中）
function personMatchEntries() {
  if (state.personEntries) return state.personEntries;
  const d = state.personsData || {};
  const entries = [];
  for (const p of d.persons || []) for (const a of (p.aliases || [])) entries.push({ text: a, pid: p.id });
  for (const b of d.blockWords || []) entries.push({ text: b, pid: null });
  entries.sort((a, b) => b.text.length - a.text.length);
  state.personEntries = entries;
  return entries;
}

// 当前系列是否启用人物链接（scope 为空数组=全模块启用）
function personScopeOn(series) {
  const d = state.personsData;
  if (!d) return false;
  const scope = d.scope || [];
  return !scope.length || scope.indexOf(series) >= 0;
}

// 单行内的人名匹配：[{start, end, pid}]；复合词（加尔文主义等）整体跳过不链接
function detectPersons(text) {
  const entries = personMatchEntries();
  if (!entries.length || !text) return [];
  const out = [];
  let i = 0;
  while (i < text.length) {
    let hit = null;
    for (const e of entries) {
      if (text.startsWith(e.text, i)) { hit = e; break; }
    }
    if (hit) {
      if (hit.pid) out.push({ start: i, end: i + hit.text.length, pid: hit.pid });
      i += hit.text.length;
    } else {
      i++;
    }
  }
  return out;
}

// 书报标注的组标签：按标注 series 取对应系列元数据（ni 硬编码已通用化）
async function bookAnnLabel(series, volume, book, chapterSuffix) {
  const meta = await seriesMeta(series);
  const metaVol = meta ? meta.volumes[+volume - 1] : null;
  const metaBook = metaVol && metaVol.books[+book];
  if (metaBook) {
    const head = bookWorkTitle((meta && meta.name) || series, metaVol.title, metaBook.title, ' · ');
    return chapterSuffix ? `${head}${chapterSuffix}` : head;
  }
  const fallback = `${series} · 卷${volume} · 书${+book + 1}`;
  return chapterSuffix ? `${fallback}${chapterSuffix}` : fallback;
}
// 纲目策展数据懒加载：data/books/outline/{series}-{辑}.json（build-book-outlines.py 产物，
// 契约见 docs/book-outline-playbook.md）。404/失败按「本辑未策展」缓存空表——
// 整辑回退 detectLrHeading 运行时识别，且不重复请求
async function ensureBookOutline(series, volume) {
  const cache = (state.bookOutlines[series] = state.bookOutlines[series] || {});
  if (cache[volume]) return cache[volume];
  const pk = series + ':' + volume;
  if (state.bookOutlinePending[pk]) return state.bookOutlinePending[pk];
  const p = (async () => {
    try {
      const data = await fetchJSON(`data/books/outline/${series}-${volume}.json`);
      cache[volume] = data && data.chapters ? data.chapters : {};
    } catch (e) {
      cache[volume] = {};
    } finally {
      delete state.bookOutlinePending[pk];
    }
    return cache[volume];
  })();
  state.bookOutlinePending[pk] = p;
  return p;
}

// 取某章策展纲目：数组 = 已策展（空数组 = 显式压制，见 playbook §2）；
// null = 未策展，调用方回退 detectLrHeading
function bookOutlineFor(series, volume, book, chapter) {
  const doc = state.bookOutlines[series] && state.bookOutlines[series][volume];
  if (!doc) return null;
  const key = `${book}:${chapter}`;
  return Object.prototype.hasOwnProperty.call(doc, key) ? doc[key] : null;
}

// 源站原生小标题（ezoe cn1，历史 `####` 标记还原）：scripts/build-book-srcheads.py 产物 → data/books/srcheads/{系列}-{辑}.json
// 404/失败缓存空表（不阻塞正文渲染）。仅在「未策展」回退分支使用，不覆盖策展与显式空。
async function ensureBookSrcHeads(series, volume) {
  // 只有启用源站原生标题的系列才有 srcheads 产物：其余系列（如 ni）不请求，
  // 避免本地/APK 环境出现 404（线上 CF SPA fallback 回 HTML 只是被静默当空表）。
  if (!SRCHEAD_SERIES.has(series)) return {};
  const cache = (state.bookSrcHeads[series] = state.bookSrcHeads[series] || {});
  if (cache[volume]) return cache[volume];
  const pk = series + ':' + volume;
  if (state.bookSrcHeadsPending[pk]) return state.bookSrcHeadsPending[pk];
  const p = (async () => {
    try {
      const data = await fetchJSON(`data/books/srcheads/${series}-${volume}.json`);
      cache[volume] = data && data.chapters ? data.chapters : {};
    } catch (e) {
      cache[volume] = {};
    } finally {
      delete state.bookSrcHeadsPending[pk];
    }
    return cache[volume];
  })();
  state.bookSrcHeadsPending[pk] = p;
  return p;
}
function bookSrcHeadsFor(series, volume, book, chapter) {
  const doc = state.bookSrcHeads[series] && state.bookSrcHeads[series][volume];
  if (!doc) return null;
  const key = `${book}:${chapter}`;
  const val = Object.prototype.hasOwnProperty.call(doc, key) ? doc[key] : null;
  if (!val || typeof val !== 'object') return null;
  return (Array.isArray(val.h) && val.h.length) || (Array.isArray(val.n) && val.n.length) ? val : null;
}

// 统一决定本章标题源（主区 renderBookMain 与右栏 renderBookSide 共用）：
// 仅 ezoe 源系列（jh/zj/gospel/reading/periodicals/misc/bio）启用源站标题（srcheads 原生 cn/l 标签还原）；
// ni 等非 ezoe 系列完全按原策展（outline 机器草案或人工策展、null 回退 detectLrHeading）。
// 启用源站原生标题（srcheads）的 21 个系列：7 个 ezoe 系 + 14 个源 <b> 标签清晰的灵粮系；
// ni（前两本人工策展）/ zlkc / zlyd / sjyn / zjgs / hhls / sl / xyzl / tllc / hmgq / xblm 等保留原策展
const SRCHEAD_SERIES = new Set(['jh', 'zj', 'gospel', 'reading', 'periodicals', 'misc', 'bio',
  'slat', 'fuyintiandi', 'sg', 'th', 'jd', 'sjzl', 'smkc', 'jkhy', 'zlzt', 'zlpz', 'kdyf', 'jpl', 'zsxx', 'cqxl']);
function hasBookSrcHeads(srcHeads) {
  return !!(srcHeads && typeof srcHeads === 'object' &&
    ((Array.isArray(srcHeads.h) && srcHeads.h.length > 0) || (Array.isArray(srcHeads.n) && srcHeads.n.length > 0)));
}
function resolveBookHeadingSource(series, volume, bookIdx, chIdx, outline, srcHeads) {
  if (!SRCHEAD_SERIES.has(series) || !hasBookSrcHeads(srcHeads)) return { outline, srcHeads: null };
  // 原策展显式空 []（已审阅确无纲目）继续压制右栏 TOC（防问答/灵修表单栏目标签如「答：/填空：」混入纲目），
  // 但保留 srcHeads 供正文编号大纲行 n 加粗使用（CR 2026-12-31 worker 复核 P2-3）。
  if (Array.isArray(outline) && outline.length === 0) return { outline: [], srcHeads };
  return { outline: null, srcHeads };
}
async function ensureBookVolume(volume) {
  const key = state.bookSeries;
  const vols = (state.bookVolumes[key] = state.bookVolumes[key] || {});
  if (vols[volume]) return vols[volume];
  // 在途去重：慢网下 7MB 辑文件要下载数十秒，期间重复触发（切章/重进模块）不再二次下载（2026-10-10 HAR 实录重复下载）
  const pk = key + ':' + volume;
  if (state.bookVolPending && state.bookVolPending[pk]) return state.bookVolPending[pk];
  state.bookVolPending = state.bookVolPending || {};
  const p = (async () => {
    showLoadingHint($('bookMain'), '书报加载中…');
    try {
      const data = await fetchJSONStall(`data/books/${key}-${volume}.json`);
      vols[volume] = data;
      return data;
    } catch (e) {
      showLoadingError($('bookMain'), '书报加载失败', () => {
        ensureBookVolume(volume).then(() => {
          if (state.activeModule === 'books') READER_MODULES.books.renderMain();
        });
      });
      return null;
    } finally {
      delete state.bookVolPending[pk];
    }
  })();
  state.bookVolPending[pk] = p;
  return p;
}

// 主区：当前章正文（按行 data-base 渲染，标注坐标系 = chapter.content）
// 正文内容渲染：跳过正文头部与 .bk-title 重复的章标题行、与 crumb 重复的书名行
// （源 md 首部常带「书名 + 章名」两行，章名与 ch.title 相同会与 .bk-title 重复渲染；
// 偏移照常累计，标注坐标系不变）
// 章节纲目 = 正文加粗行 + 右栏 TOC 的**唯一来源**（CR 2026-11-02：两侧各算一遍会错位——
// 正文按实际命中计数、TOC 按数组下标，回退路径混进被跳过的开头书名/章名行后整体偏一位）。
// 返回 [{line, level, text}]，line = content 行下标；跳过逻辑与标题判定都在这里。
// outline：策展数据（数组；空数组=显式压制该章识别，见 docs/book-outline-playbook.md）；
//          null=未策展，回退 detectLrHeading；idPrefix 只给正文用（TOC 用数组下标取同一前缀）。
function collectBookHeadings(content, chapterTitle, bookTitle, outline, srcHeads) {
  // 源站原生标题存在时直接走源站（srcHeads.h 进右栏纲目，level 1-4）；
  // 否则 outline 数组按原策展（空数组 [] = 显式空压制），outline 为 null 回退 detectLrHeading（非 ezoe 未策展章）。
  const srcTocActive = srcHeads && Array.isArray(srcHeads.h) && srcHeads.h.length > 0;
  if (srcTocActive && !(Array.isArray(outline) && outline.length === 0)) return collectBookSrcHeadings(content, chapterTitle, bookTitle, srcHeads);
  const lines = (content || '').split('\n');
  const norm = (s) => (s || '').replace(/[\s\u3000]/g, '');
  const skipTitles = new Set([norm(chapterTitle), norm(bookTitle)]);
  if (!outline || srcHeads) {
    if (srcHeads) return [];   // srcHeads 只有 n 无 h（或显式空 []）：TOC 空，n 由 renderBookContent 额外加粗
    const out = [];
    let leading = true;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim() === '') continue;
      if (leading && skipTitles.has(norm(line))) continue;
      leading = false;
      const h = detectLrHeading(line);
      if (h) out.push({ line: i, level: h.level, text: line.trim() });
    }
    return out;
  }
  let leading = true;
  let hi = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    if (leading && skipTitles.has(norm(line))) continue;
    leading = false;
    const t = line.trim();
    let hit = null;
    while (hi < outline.length && !hit) {
      const e = outline[hi];
      if (e.t ? t === e.t : t.startsWith(e.p)) { hit = e; hi++; break; }
      let jump = -1;
      for (let k = hi + 1; k < outline.length; k++) {
        const e2 = outline[k];
        if (e2.t ? t === e2.t : t.startsWith(e2.p)) { jump = k; break; }
      }
      if (jump < 0) break;
      hi = jump;
    }
    if (hit) out.push({ line: i, level: hit.l, text: hit.label || hit.t || hit.p || t });
  }
  return out;
}

// 源站原生标题回退（srcHeads 格式 {h:[{t,l}], n:[{t,l}]}，由 build-book-srcheads.py 按源站 cn*/l* 标签生成）：
// h（cn* 无编号加粗小标题）进右栏纲目（level = l，即 1/2/3/4）；
// n（l1-l4 编号大纲行）不进纲目，只在正文按 level 加粗（collectBookSrcExtraNums）。
function matchBookItemsToLines(lines, items, skipTitles, usedSet) {
  const norm = s => (s || '').replace(/[\s\u3000]/g, '');
  const out = [];
  let ptr = 0;
  for (const e of items) {
    const target = e.t;
    const nt = norm(target);
    let found = -1;
    for (let i = ptr; i < lines.length; i++) {
      if (usedSet.has(i)) continue;
      const t = lines[i].trim();
      if (t && !skipTitles.has(norm(t)) && (t === target || norm(t) === nt)) { found = i; break; }
    }
    if (found < 0) continue;
    out.push({ line: found, level: e.l || 1, text: lines[found].trim() });
    usedSet.add(found);
    ptr = found + 1;
  }
  return out.sort((a, b) => a.line - b.line);
}
function collectBookSrcHeadings(content, chapterTitle, bookTitle, srcHeads) {
  const lines = (content || '').split('\n');
  const norm = s => (s || '').replace(/[\s\u3000]/g, '');
  const skipTitles = new Set([norm(chapterTitle), norm(bookTitle)]);
  return matchBookItemsToLines(lines, srcHeads.h || [], skipTitles, new Set());
}
function collectBookSrcExtraNums(content, chapterTitle, bookTitle, srcHeads, tocLinesSet) {
  const lines = (content || '').split('\n');
  const norm = s => (s || '').replace(/[\s\u3000]/g, '');
  const skipTitles = new Set([norm(chapterTitle), norm(bookTitle)]);
  const used = new Set(tocLinesSet);
  const matched = matchBookItemsToLines(lines, srcHeads.n || [], skipTitles, used);
  return new Map(matched.map(m => [m.line, m.level]));
}

// idPrefix：标题 div 的 id 前缀（纲目 tab 跳转锚点），形如 bkh-{辑}-{书}-{章}
function renderBookContent(parent, content, annotations, chapterTitle, bookTitle, outline, idPrefix, srcHeads) {
  const headings = collectBookHeadings(content, chapterTitle, bookTitle, outline, srcHeads);
  const tocLineSet = new Set(headings.map(h => h.line));
  const extraNumbered = srcHeads ? collectBookSrcExtraNums(content, chapterTitle, bookTitle, srcHeads, tocLineSet) : null;
  const byLine = new Map(headings.map((h, idx) => [h.line, { level: h.level, id: `${idPrefix}-${idx}` }]));
  const lines = (content || '').split('\n');
  const fnNums = bookNoteNumbers(content);
  const noteLine = lines.findIndex(l => /^注[:：]?\s*$/.test(l.trim()));
  const norm = (s) => (s || '').replace(/[\s\u3000]/g, '');
  const skipTitles = new Set([norm(chapterTitle), norm(bookTitle)]);
  let leading = true;
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') { offset += line.length + 1; continue; }
    if (leading && skipTitles.has(norm(line))) { offset += line.length + 1; continue; }
    leading = false;
    const div = document.createElement('div');
    const h = byLine.get(i);
    const extraLv = (!h && extraNumbered) ? extraNumbered.get(i) : undefined;
    div.className = h ? `bk-head lr-h${h.level}` : (extraLv !== undefined ? `bk-head lr-h${extraLv}` : 'bk-para');
    div.dataset.base = offset;
    if (h && idPrefix) div.id = h.id;
    else if (extraLv !== undefined && idPrefix) div.id = `${idPrefix}-n${i}`;
    const persons = personScopeOn(state.bookSeries) ? detectPersons(line) : null;
    renderLrLine(div, line, offset, annotations, null, null, persons,
                 (noteLine < 0 || i < noteLine) ? fnNums : null);
    parent.appendChild(div);
    offset += line.length + 1;
  }
}

// 章末「注：」块的编号集合：书报源把注号当裸数字内嵌正文（「他手里拿着一本书3」），
// 渲染时降级为小号上标。只认块内按 1..N 连续出现的条目号（续行无号，跳过）——
// 编号不连续说明这一块不是注（如引用列表），宁可不包
function bookNoteNumbers(content) {
  const lines = (content || '').split('\n');
  const idx = lines.findIndex(l => /^注[:：]?\s*$/.test(l.trim()));
  if (idx < 0) return null;
  const nums = new Set();
  let prev = 0;
  for (const raw of lines.slice(idx + 1)) {
    const m = raw.trim().match(/^(\d{1,2})(?:[.．、]|(?=[^\d]))/);
    if (!m) continue;
    const n = +m[1];
    if (n === prev + 1) { nums.add(n); prev = n; }
  }
  return nums.size ? nums : null;
}

async function renderBookMain() {
  const vol = await ensureBookVolume(state.bookVolume);
  // 人物词典按需加载（28KB，仅书报模块；scope 判定要数据到手，故先加载再渲染）
  if (!state.personsData) await ensurePersonsData();
  const book = vol && vol.books[state.bookBook];
  const ch = book && book.chapters[state.bookChapter];
  if (!ch) return;
  const anns = state.annotations.filter(a =>
    a.type === 'book' && a.series === state.bookSeries && a.volume === state.bookVolume &&
    a.book === state.bookBook && a.chapter === state.bookChapter);
  if (healAnnotations(anns, ch.content || '')) save(LS_ANNOTATIONS, state.annotations);
  // 纲目策展数据 + 源站原生标题数据（先确保懒加载到位，再取本章；未策展有源标题时 TOC 只列源标题）
  await Promise.all([
    ensureBookOutline(state.bookSeries, state.bookVolume),
    ensureBookSrcHeads(state.bookSeries, state.bookVolume),
  ]);
  const rawOutline = bookOutlineFor(state.bookSeries, state.bookVolume, state.bookBook, state.bookChapter);
  const src = resolveBookHeadingSource(state.bookSeries, state.bookVolume, state.bookBook, state.bookChapter,
    rawOutline, bookSrcHeadsFor(state.bookSeries, state.bookVolume, state.bookBook, state.bookChapter));
  const outline = src.outline, srcHeads = src.srcHeads;
  const main = $('bookMain');
  main.innerHTML = '';
  const h = document.createElement('div');
  h.className = 'bk-title';
  h.textContent = ch.title;
  main.appendChild(h);
  const content = document.createElement('div');
  content.className = 'book-content';
  content.dataset.series = state.bookSeries;
  content.dataset.volume = state.bookVolume;
  content.dataset.book = state.bookBook;
  content.dataset.chapter = state.bookChapter;
  renderBookContent(content, ch.content || '', anns, ch.title, book.title, outline,
                    `bkh-${state.bookVolume}-${state.bookBook}-${state.bookChapter}`, srcHeads);
  main.appendChild(content);
}

// 右栏：纲目 | 笔记（state.bookSideTab）。纲目 = 策展数据（docs/book-outline-playbook.md），
// 未策展章回退 detectLrHeading，与生命读经右栏同构。
// 默认 tab：本章有条目才落「纲目」；没有（未策展且识别不出 / 显式空）落「笔记」——
// 未策展系列大多如此，否则一进阅读器就是空态（CR 2026-11-02）。
// 用户点过任一 tab 即固定（state.bookSideTabPinned），不再自动切换。
async function renderBookSide() {
  const series = state.bookSeries, volume = state.bookVolume, bkIdx = state.bookBook, chIdx = state.bookChapter;
  await Promise.all([ensureBookOutline(series, volume), ensureBookSrcHeads(series, volume)]);
  // await 期间若已切章/切系列，丢弃过期渲染，避免覆盖新章右栏
  if (state.bookSeries !== series || state.bookVolume !== volume ||
      state.bookBook !== bkIdx || state.bookChapter !== chIdx) return;
  const side = $('bookSide');
  side.innerHTML = '';
  const vol = state.bookVolumes[series] && state.bookVolumes[series][volume];
  const book = vol && vol.books[bkIdx];
  const ch = book && book.chapters[chIdx];
  const rawOutline = bookOutlineFor(series, volume, bkIdx, chIdx);
  const src = resolveBookHeadingSource(series, volume, bkIdx, chIdx,
    rawOutline, ch ? bookSrcHeadsFor(series, volume, bkIdx, chIdx) : null);
  const outline = src.outline, srcHeads = src.srcHeads;
  const tocHeadings = ch ? collectBookHeadings(ch.content || '', ch.title, book.title, outline, srcHeads) : [];
  const hasOutline = tocHeadings.length;
  const active = (!state.bookSideTabPinned && state.bookSideTab === 'outline' && !hasOutline)
    ? 'notes' : state.bookSideTab;
  const tabs = document.createElement('div');
  tabs.className = 'lr-side-tabs';
  [['outline', '纲目'], ['notes', '笔记']].forEach(([v, label]) => {
    const b = document.createElement('button');
    b.className = 'lr-side-tab' + (active === v ? ' active' : '');
    b.textContent = label;
    b.addEventListener('click', () => {
      state.bookSideTab = v;
      state.bookSideTabPinned = true;
      renderBookSide();
    });
    tabs.appendChild(b);
  });
  const body = document.createElement('div');
  body.className = 'lr-side-body';
  if (active === 'outline') renderBookOutline(body, tocHeadings);
  else renderBookNotes(body);
  side.appendChild(tabs);
  side.appendChild(body);
}

// 右栏纲目：条目来自 collectBookHeadings（与正文同一份结果，锚点下标天然一致）
function renderBookOutline(body, headings) {
  if (_lrSpy) { $('textCol').removeEventListener('scroll', _lrSpy); _lrSpy = null; }
  if (!headings || !headings.length) { body.innerHTML = '<div class="empty-hint">本章无纲目</div>'; return; }
  const idPrefix = `bkh-${state.bookVolume}-${state.bookBook}-${state.bookChapter}`;
  const outline = document.createElement('div');
  outline.className = 'lr-outline';
  const group = document.createElement('div');
  group.className = 'lr-outline-group';
  headings.forEach((h, i) => {
    const item = document.createElement('div');
    item.className = `lr-toc-item lr-toc-l${h.level}`;
    item.dataset.target = `${idPrefix}-${i}`;
    item.textContent = h.text;
    item.title = h.text;
    item.addEventListener('click', () => {
      const el = document.getElementById(item.dataset.target);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setLrOutlineActive(outline, item.dataset.target);
    });
    group.appendChild(item);
  });
  outline.appendChild(group);
  body.appendChild(outline);
  _lrSpy = bindLrOutlineSpy($('textCol'), outline);
}

// 右栏笔记：章级笔记 + 本章标注汇总
function renderBookNotes(body) {
  if (_lrSpy) { $('textCol').removeEventListener('scroll', _lrSpy); _lrSpy = null; }
  const key = `${state.bookVolume}:${state.bookBook}:${state.bookChapter}`;
  const ta = document.createElement('textarea');
  ta.className = 'lr-note-ta';
  ta.placeholder = '写点本章的领受…';
  ta.value = state.bookNotes[key] || '';
  ta.addEventListener('input', () => {
    state.bookNotes[key] = ta.value;
    save(LS_BOOK_NOTES, state.bookNotes);
  });
  body.appendChild(ta);
  const anns = state.annotations.filter(a =>
    a.type === 'book' && a.series === state.bookSeries && a.volume === state.bookVolume &&
    a.book === state.bookBook && a.chapter === state.bookChapter);
  body.appendChild(renderHighlights(anns, undefined, { hideGroupHeader: true, hideItemLoc: true, reread: true }));
}

// 切系列 → 第 1 辑第 1 本第 1 章（系列条点击）
async function selectBookSeries(series) {
  if (series === state.bookSeries) return;
  state.bookSeries = series;
  state.bookMeta = null;   // 换系列重载元数据
  state.bookVolume = 1;
  state.bookBook = 0;
  state.bookChapter = 0;
  const vol = await ensureBookVolume(1);
  if (!vol) { showToast('该系列数据缺失'); return; }
  save(LS_BOOK_LAST, { series, volume: 1, book: 0, chapter: 0 });
  const mod = READER_MODULES.books;
  await mod.renderNav();
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('books');   // 回到该章上次读到的位置；换系列则滚顶
  syncRoute();
}

// 选辑 → 第 1 本第 1 章
async function selectBookVolume(volume) {
  state.bookVolume = volume;
  state.bookBook = 0;
  state.bookChapter = 0;
  const vol = await ensureBookVolume(volume);
  if (!vol) { showToast('该辑数据缺失'); return; }
  save(LS_BOOK_LAST, { series: state.bookSeries, volume, book: 0, chapter: 0 });
  await ensureBookMeta();
  const metaVol = state.bookMeta && state.bookMeta.volumes[volume - 1];
  const metaBook = metaVol && metaVol.books[0];
  if (metaBook) pushHistory('books', { series: state.bookSeries, volume, book: 0, chapter: 0 },
    `${metaBook.title} · 第1章 ${metaBook.chapters[0] || ''}`);
  const mod = READER_MODULES.books;
  await mod.renderNav();
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('books');   // 回到该章上次读到的位置；换辑则滚顶
  syncRoute();
}

// 选书 → 第 1 章
async function selectBookItem(book) {
  state.bookBook = book;
  state.bookChapter = 0;
  save(LS_BOOK_LAST, { series: state.bookSeries, volume: state.bookVolume, book, chapter: 0 });
  const metaVol = state.bookMeta && state.bookMeta.volumes[state.bookVolume - 1];
  const metaBook = metaVol && metaVol.books[book];
  if (metaBook) pushHistory('books', { series: state.bookSeries, volume: state.bookVolume, book, chapter: 0 },
    `${metaBook.title} · 第1章 ${metaBook.chapters[0] || ''}`);
  const mod = READER_MODULES.books;
  renderDrawer();   // 停靠抽屉同步 cur 高亮（左栏已删）
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('books');   // 回到该章上次读到的位置；换书则滚顶
  syncRoute();
}

// 切章（同书内）
async function selectBookChapter(volume, book, chapter) {
  state.bookVolume = volume; state.bookBook = book; state.bookChapter = chapter;
  save(LS_BOOK_LAST, { series: state.bookSeries, volume, book, chapter });
  const metaVol = state.bookMeta && state.bookMeta.volumes[volume - 1];
  const metaBook = metaVol && metaVol.books[book];
  if (metaBook) pushHistory('books', { series: state.bookSeries, volume, book, chapter },
    `${metaBook.title} · 第${chapter + 1}章 ${metaBook.chapters[chapter] || ''}`);
  renderDrawer();   // 停靠抽屉同步 cur 高亮（左栏已删）
  const mod = READER_MODULES.books;
  await mod.renderMain();
  mod.renderSide();
  mod.renderCrumb();
  resetReadingScroll('books');   // 回到该章上次读到的位置；换章则滚顶
  syncRoute();
}

// 统一入口（首页「倪文集」块）：模块内换系列，模块外进模块
// 反馈 #32：enterModule 对同模块重入是幂等的（只刷 crumb、不跑 enter），而 activeModule 回首页不重置
// ——读过任意书报系列后回首页点「倪文集」，mod.enter({series:'ni'}) 整个被跳过，系列根本不切。
async function openBookSeries(series) {
  if (state.activeModule === 'books' && state.screen === 'work') {
    await selectBookSeries(series);
    return;
  }
  const sameModule = state.activeModule === 'books';
  await enterModule('books', { series });
  if (sameModule && state.bookSeries !== series) await selectBookSeries(series);
}

// 统一入口（首页块 / 搜索 / 全局笔记）：模块内切章，模块外进模块
async function openBookChapter(volume, book, chapter, series) {
  if (state.activeModule === 'books' && state.screen === 'work') {
    if (series && series !== state.bookSeries) await selectBookSeries(series);
    if (volume !== state.bookVolume || book !== state.bookBook || chapter !== state.bookChapter) {
      await selectBookChapter(volume, book, chapter);
    }
  } else {
    // 同「同模块但停在首页」场景：enterModule 幂等不重渲染，补切目标章（见 openLrArticle）
    const sameModule = state.activeModule === 'books';
    await enterModule('books', { series, volume, book, chapter });
    if (sameModule) {
      if (series && series !== state.bookSeries) await selectBookSeries(series);
      if (volume !== state.bookVolume || book !== state.bookBook || chapter !== state.bookChapter) {
        await selectBookChapter(volume, book, chapter);
      }
    }
  }
}

/* ============ 晨兴阅读器模块 ============ */
async function ensureMorningIndex() {
  if (state.morningIndex) return state.morningIndex;
  try { state.morningIndex = await fetchJSON('data/morning/index.json'); return state.morningIndex; }
  catch (e) { state.morningIndex = { trainings: [] }; return state.morningIndex; }
}
// 听抄专属标题扫描（返回与 content 按行对齐的数组：[ {level}|null ]，与生命读经/书报规则各自独立适配）：
// 按源排版分两类适配（用户 2026-12-31 提供 Notion 源排版核对）：
//   1) 编号层级：在 detectLrHeading（全角编号/短行）上补半角数字「1　」/半角字母「a　」/带圈「㈠」
//      （对照源 epub 官方 class：dadian/zhongdian/xiaodian/zimudian/kuohaodian 全中、正文 0 误判）；
//   2) 无编号长短句提纲标题（如 2026-04）：13–75 字、尾无句读无括号、非经文引文句，
//      且下一段正文开头复述本句再展开（公共前缀比例达标），不按「上下长段」盲目放宽字数。
function scanMorningHeadings(content) {
  const lines = (content || '').split('\n');
  const out = lines.map(line => detectLrHeading(line));
  // 听抄专属编号补充（Notion 排版：壹=红大点 / 一=紫中点 / 1=小点 / a=子点 / ㈠=圈点；源 epub 官方标签实证 0 正文误报）：
  // 原 detectLrHeading 只认全角数字０-９与全角字母ａ-ｚ，漏了半角 1　/a　与带圈 ㈠　。
  for (let i = 0; i < lines.length; i++) {
    if (out[i]) continue;
    const t = lines[i].trim();
    if (/^[0-9０-９]+[\u3000 \t]+\S/.test(t)) out[i] = { level: 3 };
    else if (/^[a-zA-Zａ-ｚ][\u3000 \t]+\S/.test(t)) out[i] = { level: 4 };
    else if (/^(?:[㈠㈡㈢㈣㈤㈥㈦㈧㈨㈩]+|（[一二三四五六七八九十百零〇○]+）)[\u3000 \t]*\S/.test(t)) out[i] = { level: 5 };
  }
  const stripPunct = s => (s || '').replace(/[，。；：？！、…—─\-\s“”‘’（）()〔〕《》]/g, '');
  const commonPrefixLen = (a, b) => {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
  };
  // 无编号长短句提纲标题（如 2026-04 六月训练 12 篇）：13–75 字、尾无句读、无出处括号，
  // 且下一行正文开头复述本句再展开（去标点公共前缀 ≥ max(9, 标题净字35%)，或前 8 字紧邻出现在下段开头）
  const nonEmpty = [];
  for (let i = 0; i < lines.length; i++) if (lines[i].trim() !== '') nonEmpty.push(i);
  for (let k = 0; k < nonEmpty.length; k++) {
    const i = nonEmpty[k];
    if (out[i]) continue;
    const t = lines[i].trim();
    if (t.length < 13 || t.length > 75) continue;
    if (/[。，；：？！、」』）】]$/.test(t) || /[（(【[《]/.test(t)) continue;
    // 经文摘句 / 引文句守卫：以引号开头基本是经文摘引；句中带「第N节/章」引文说明或为引文出处说明的也排除。
    // 注：非引号开头、但句末恰为句中引号的真标题（如「众活星是“心中定大志的”，也是“心中设大谋的”」）不排除。
    if (/^[“"「『]/.test(t)) continue;
    if (/第[一二三四五六七八九十百零〇]+[章节][^。]{0,12}说[，,]/.test(t) && /[“"]/.test(t)) continue;
    if (/^[一二三四五六七八九十百零〇]+[章节][：:]/.test(t)) continue;
    const next = k < nonEmpty.length - 1 ? lines[nonEmpty[k + 1]].trim() : '';
    if (next.length < Math.max(45, t.length * 1.25)) continue;
    // 下段以纯经文出处括号/引文开头（说明本行其实是被引用的经文句子）→ 排除
    if (/^[“"（(][\d上下初一二三四五六七八九十百零\s～~、，,\.]{1,24}[）)]/.test(next) && /^[“"]/.test(t)) continue;
    const tc = stripPunct(t), nc = stripPunct(next);
    if (tc.length < 9) continue;
    const cp = commonPrefixLen(tc, nc);
    const pos8 = nc.indexOf(tc.slice(0, 8));
    const repeatExpand = cp >= Math.max(9, Math.floor(tc.length * 0.35)) || (pos8 >= 0 && pos8 <= 4 && cp >= 6);
    if (repeatExpand) out[i] = { level: 0 };
  }
  return out;
}

async function ensureMorningData(periodId) {
  if (state.morningData[periodId]) return state.morningData[periodId];
  // 在途去重：与 ensureBookVolume/ensureLrVolume 同款，慢网大文件下载期间重复触发不二次下载
  if (state.morningPending && state.morningPending[periodId]) return state.morningPending[periodId];
  state.morningPending = state.morningPending || {};
  const p = (async () => {
    // 加载/错误 UI 不写这里（#38）：本函数还被抽屉切期、全期检索预取等后台路径调用，
    // 写 #morningMain 会顶掉正文且无人重绘。提示归正文入口（enter / renderMain）。
    try {
      const data = await fetchJSONStall(`data/morning/${periodId}.json`);
      state.morningData[periodId] = data;
      return data;
    } catch (e) {
      return null;
    } finally {
      delete state.morningPending[periodId];
    }
  })();
  state.morningPending[periodId] = p;
  return p;
}
// 听抄主区加载/错误提示（只由正文入口触发；未缓存才写占位）
function showMorningMainLoading(periodId) {
  if (state.morningData[periodId]) return;
  showLoadingHint($('morningMain'), '听抄加载中…');
}
function showMorningMainError(periodId) {
  showLoadingError($('morningMain'), '听抄加载失败', () => {
    ensureMorningData(periodId).then((data) => {
      if (data && state.activeModule === 'morning' && state.morningPeriod === periodId) READER_MODULES.morning.renderMain();
    });
  });
}

// 主区：当前篇听抄（信息正文层级标题 + 段落），content 逐行 data-base 渲染供标注
function renderMorningMain() {
  const data = state.morningData[state.morningPeriod];
  const ch = data && data.chapters.find(c => c.number === state.morningChapterId);
  if (!ch) return;
  const anns = state.annotations.filter(a =>
    a.type === 'morning' && a.period === state.morningPeriod && a.chapterId === ch.number);
  if (healAnnotations(anns, ch.content || '')) save(LS_ANNOTATIONS, state.annotations);
  const main = $('morningMain');
  main.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'morning-title';
  title.textContent = ch.title;
  main.appendChild(title);
  if (ch.scripture) {
    const sc = document.createElement('div');
    sc.className = 'morning-scripture';
    // 经文串（如「约十11、16，二一15～17，彼前二25，五4」多书卷串珠）包 ref-link 可点击；
    // 串首为全书式引用自建上下文，后续相对引用靠它归属，故 defaultAcronym 传 null
    sc.innerHTML = '经文：' + linkifyRefs(ch.scripture, null);
    main.appendChild(sc);
  }
  const content = document.createElement('div');
  content.className = 'morning-content';
  content.dataset.period = state.morningPeriod;
  content.dataset.chapter = ch.number;
  // 逐行渲染：听抄标题由 scanMorningHeadings 识别（编号式 + 短行 + 听抄专属长句小标题）加粗，段落普通
  // refCtx：跨行书卷上下文（#20）——正文引用常在段首省略书卷（如「（四24，…）」的 四24
  // 实为上文「约一12」的 约），逐行检测会丢失上下文，故在整篇内延续
  const lines = (ch.content || '').split('\n');
  const headings = scanMorningHeadings(ch.content || '');
  let offset = 0;
  const refCtx = {};
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (line.trim() === '') { offset += line.length + 1; continue; }
    const div = document.createElement('div');
    const heading = headings[li];
    if (heading) {
      div.className = `morning-head lr-h${heading.level}`;
    } else {
      div.className = 'morning-para';
    }
    div.dataset.base = offset;
    renderLrLine(div, line, offset, anns, null, refCtx);
    content.appendChild(div);
    offset += line.length + 1;
  }
  main.appendChild(content);
}

// 右栏：篇级笔记 + 标注汇总
function renderMorningSide() {
  const side = $('morningSide');
  side.innerHTML = '';
  const body = document.createElement('div');
  body.className = 'lr-side-body';
  const key = `${state.morningPeriod}:${state.morningChapterId}`;
  const ta = document.createElement('textarea');
  ta.className = 'lr-note-ta';
  ta.placeholder = '写点本篇的领受…';
  ta.value = state.morningNotes[key] || '';
  ta.addEventListener('input', () => {
    state.morningNotes[key] = ta.value;
    save(LS_MORNING_NOTES, state.morningNotes);
  });
  body.appendChild(ta);
  const anns = state.annotations.filter(a =>
    a.type === 'morning' && a.period === state.morningPeriod && a.chapterId === state.morningChapterId);
  body.appendChild(renderHighlights(anns, undefined, { hideGroupHeader: true, hideItemLoc: true, reread: true }));
  side.appendChild(body);
}

// 同期切篇
async function selectMorningChapter(chapterId) {
  state.morningChapterId = chapterId;
  save(LS_MORNING_LAST, { period: state.morningPeriod, chapterId });
  const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === state.morningPeriod);
  const data = state.morningData[state.morningPeriod];
  const ch = data && data.chapters.find(c => c.number === chapterId);
  if (ch) pushHistory('morning', { period: state.morningPeriod, chapterId },
    `${(t && (t.title || t.season)) || state.morningPeriod} · 第${ch.number}篇 ${ch.title}`);
  renderDrawer();   // 停靠抽屉同步 cur 高亮（左栏已删）
  READER_MODULES.morning.renderMain();
  renderMorningSide();
  READER_MODULES.morning.renderCrumb();
  resetReadingScroll('morning');   // 回到该篇上次读到的位置；换篇则滚顶
  syncRoute();
}

// 切期 → 该期第 1 篇
async function selectMorningPeriod(periodId) {
  state.morningPeriod = periodId;
  state.morningChapterId = 1;
  showMorningMainLoading(periodId);
  const data = await ensureMorningData(periodId);
  if (state.morningPeriod !== periodId) return;
  if (!data) { showMorningMainError(periodId); showToast('该期数据缺失'); return; }
  save(LS_MORNING_LAST, { period: periodId, chapterId: 1 });
  const t = state.morningIndex && state.morningIndex.trainings.find(x => x.id === periodId);
  const ch = data.chapters.find(c => c.number === 1);
  if (ch) pushHistory('morning', { period: periodId, chapterId: 1 },
    `${(t && (t.title || t.season)) || periodId} · 第${ch.number}篇 ${ch.title}`);
  const mod = READER_MODULES.morning;
  await mod.renderNav();
  mod.renderMain();
  renderMorningSide();
  mod.renderCrumb();
  resetReadingScroll('morning');   // 回到该篇上次读到的位置；换期则滚顶
  syncRoute();
}

// 统一入口（首页块 / 搜索 / 全局笔记）：模块内切篇，模块外进模块
async function openMorningArticle(periodId, chapterId) {
  if (state.activeModule === 'morning' && state.screen === 'work') {
    if (periodId !== state.morningPeriod) await selectMorningPeriod(periodId);
    if (state.morningChapterId !== chapterId) await selectMorningChapter(chapterId);
  } else {
    // 同「同模块但停在首页」场景：enterModule 幂等不重渲染，补切目标篇（见 openLrArticle）
    const sameModule = state.activeModule === 'morning';
    await enterModule('morning', { period: periodId, chapterId });
    if (sameModule) {
      if (periodId !== state.morningPeriod) await selectMorningPeriod(periodId);
      if (state.morningChapterId !== chapterId) await selectMorningChapter(chapterId);
    }
  }
}

/* ============ 听书（audio，2026-10-26） ============
   音频本体在阿里云 OSS，仓库只放元数据（data/audio/index.json + {合集}.json，由
   scripts/export-audio.py 从源目录导出）。模块形态与书报/听抄同构：抽屉左=合集、右=讲次、
   底部分组切换；主区单列（讲次标题 + 播放器 + 分段列表），**没有正文所以没有标注/笔记**，
   也因此没有右栏——不存在索引稳定性包袱，增删讲次不会坏任何用户数据。
   新增合集 = export-audio.py 的 SOURCES 加一条 + 跑脚本，前端零改动。 */

// 时长文案：「86 小时 12 分」/「145 分钟」；null（ffprobe 缺失）时给占位
function audioDurText(sec) {
  if (!sec) return '时长未知';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} 小时 ${m} 分` : `${m} 分钟`;
}
// 播放器时钟：「1:24:11」/「24:11」
function audioClock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

async function ensureAudioIndex() {
  if (state.audioIndex) return state.audioIndex;
  try { state.audioIndex = await fetchJSON('data/audio/index.json'); }
  catch (e) { state.audioIndex = { collections: [] }; }
  return state.audioIndex;
}

async function ensureAudioCollection(id) {
  if (!id) return null;
  if (state.audioData[id]) return state.audioData[id];
  if (state.audioPending[id]) return state.audioPending[id];   // 在途去重（同 bookVolPending）
  // 加载占位只许写进「用户正在看的那个合集」的主区：本函数还会被首页检索预取、
  // 抽屉搜索、抽屉左栏浏览调用——无条件写会把正在播放的播放器顶成一个 spinner，
  // 且加载完成后没有任何代码重绘主区（第二个合集上线即踩）。
  const onScreen = () => state.activeModule === 'audio' && state.screen === 'work' && state.audioColl === id;
  const p = (async () => {
    if (onScreen()) showLoadingHint($('audioMain'), '听书加载中…');
    try {
      const d = await fetchJSON(`data/audio/${id}.json`);
      state.audioData[id] = d;
      return d;
    } catch (e) {
      if (onScreen()) showLoadingError($('audioMain'), '听书数据加载失败', () => {
        ensureAudioCollection(id).then(() => {
          if (state.activeModule === 'audio') READER_MODULES.audio.renderMain();
        });
      });
      return null;
    } finally {
      delete state.audioPending[id];
    }
  })();
  state.audioPending[id] = p;
  return p;
}

// 全合集约 20KB/个：首页检索要能搜到所有合集讲次
async function ensureAudioAll() {
  const idx = await ensureAudioIndex();
  const list = await Promise.all(((idx && idx.collections) || []).map(c => ensureAudioCollection(c.id)));
  state.audioAllDone = list.every(Boolean);
  return idx;
}

function audioCollection() { return (state.audioData || {})[state.audioColl] || null; }
function audioLectureData() {
  const d = audioCollection();
  return (d && (d.lectures || []).find(l => l.n === state.audioLecture)) || null;
}
function audioTrackUrl(t) {
  const d = audioCollection();
  if (!d || !t) return '';
  // OSS 对象 key 可能含中文（其它合集）：逐段编码，保留路径分隔符
  return d.baseUrl + String(t.path).split('/').map(encodeURIComponent).join('/');
}
// 按分组过滤讲次（groups 为空 = 平铺）
function audioLecturesOf(data, groupId) {
  const lecs = (data && data.lectures) || [];
  const gs = (data && data.groups) || [];
  if (!gs.length) return lecs;
  return lecs.filter(l => (l.group || gs[0].id) === groupId);
}

/* ============ 听书系统级控制（APK 原生 AudioControl 插件，2026-12-21） ============
   把听书同步到 Android 系统媒体层：MediaSession + 通知栏/锁屏控制 + 蓝牙/耳机按键 +
   摘下耳机自动暂停 + 息屏保活（PARTIAL_WAKE_LOCK 前台服务）。
   网页版无此插件（AudioControl 不存在）→ 整块 no-op，仍走 navigator.mediaSession 兜底。
   JS 侧是真源：<audio> 的 play/pause/ended/timeupdate 推送状态给原生；原生动作（通知栏
   按钮、耳机按键、摘下耳机）回传事件，由这里转成 audio 操作。 */
function audioNative() {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AudioControl) || null;
}
// 当前讲次元数据（通知/锁屏显示用）
function audioNativeMeta() {
  const d = audioCollection(), lec = audioLectureData();
  const t = lec && lec.tracks ? lec.tracks[state.audioTrack] : null;
  const seg = lec && lec.tracks && lec.tracks.length > 1 ? ` · 第${state.audioTrack + 1}段` : '';
  return {
    title: lec ? `第${lec.n}讲 ${lec.title}${seg}` : '听书',
    artist: (d && (d.speaker || d.name)) || '',
    album: (d && d.name) || '听书',
    position: Math.round((state.audioEl && state.audioEl.currentTime || 0) * 1000),
    duration: Math.round((audioDuration() || 0) * 1000),
    speed: state.audioSpeed || 1,
  };
}
// 推状态给原生：opts.start=true 启动前台服务；opts.playing 覆盖播放态（默认按 <audio>）
// 服务未启动时（还没播过）不推——避免一进听书页就弹一个「暂停态」通知（也避免后台拉起前台服务）
let _audioNativeActive = false;
function audioNativeSync(opts) {
  const n = audioNative();
  if (!n) return;
  const o = opts || {};
  const a = state.audioEl;
  const meta = audioNativeMeta();
  const playing = o.playing !== undefined ? !!o.playing : !!(a && !a.paused && !state.audioError);
  try {
    let call;
    if (o.start) {
      _audioNativeActive = true;
      call = n.start(Object.assign({}, meta, { playing }));
    } else if (!_audioNativeActive) {
      return;
    } else if (o.playing !== undefined) {
      call = n.setPlaying({ playing });
    } else {
      call = n.update(Object.assign({}, meta, { playing }));
    }
    if (call && typeof call.catch === 'function') call.catch(() => {});
  } catch (e) { /* 原生调用失败不影响网页播放 */ }
}
function audioNativeStop() {
  const n = audioNative();
  if (!n) return;
  _audioNativeActive = false;
  try {
    const call = n.stop();
    if (call && typeof call.catch === 'function') call.catch(() => {});
  } catch (e) { /* 忽略 */ }
}
let _audioNativeBound = false;
function bindAudioNative() {
  const n = audioNative();
  if (!n || _audioNativeBound) return;
  _audioNativeBound = true;
  const on = (name, fn) => { try { n.addListener(name, fn); } catch (e) { /* 旧版插件无此事件 */ } };
  // 耳机按键 / 通知栏 / 锁屏：播放、暂停、上/下一段
  on('play', () => { const a = state.audioEl; if (a && a.paused) audioTogglePlay(); });
  on('pause', () => { const a = state.audioEl; if (a && !a.paused) a.pause(); });
  on('next', () => audioStepTrack(1));
  on('prev', () => audioStepTrack(-1));
  // 摘下耳机（ACTION_AUDIO_BECOMING_NOISY）：自动暂停
  on('noisy', () => { const a = state.audioEl; if (a && !a.paused) a.pause(); });
  // 通知栏「停止」：暂停并清原生通知
  on('stop', () => { const a = state.audioEl; if (a) a.pause(); audioNativeStop(); });
  // 锁屏/通知栏拖动进度
  on('seekTo', (d) => {
    const a = state.audioEl;
    const ms = d && typeof d.position === 'number' ? d.position : null;
    if (a && ms != null) { try { a.currentTime = ms / 1000; } catch (e) { /* 忽略 */ } audioSyncProgress(); }
  });
  on('forward', () => audioSeekBy(15));
  on('rewind', () => audioSeekBy(-15));
  // 首次播放时请求通知权限（Android 13+；拒绝也能播放，只是通知栏不显示）
  try { if (n.requestNotification) n.requestNotification(); } catch (e) { /* 忽略 */ }
}
// 上一段/下一段（同讲内切分片；边界不动。原生耳机按键与锁屏按钮用）
function audioStepTrack(delta) {
  const lec = audioLectureData();
  if (!lec) return;
  const next = state.audioTrack + delta;
  if (next < 0 || next >= lec.tracks.length) return;
  const a = state.audioEl;
  const wasPlaying = !!(a && !a.paused);
  playAudioTrack(next, true);
}

/* 单例 <audio>：自绘控件驱动，重渲染不重建（保留播放位置与播放状态）。
   不用原生 controls：各平台外观不一、跟不了主题，且高度吃版面。 */
function ensureAudioEl() {
  if (state.audioEl) return state.audioEl;
  const a = new Audio();
  a.preload = 'metadata';
  a.addEventListener('loadedmetadata', () => {
    if (a._resumeAt > 0) {
      try { a.currentTime = Math.min(a._resumeAt, (a.duration || a._resumeAt)); } catch (e) { /* 忽略 */ }
      a._resumeAt = 0;
    }
    audioSyncProgress();
    audioSyncMini();
  });
  a.addEventListener('play', () => { audioSyncControls(); audioNativeSync({ start: true }); });
  // 暂停即结束缓冲态：否则「缓冲中 → 用户按暂停」会把 spinner 永久挂在卡片里
  a.addEventListener('pause', () => { state.audioBuffering = false; audioSyncControls(); audioSyncStatus(); audioSyncMini(); audioNativeSync({ playing: false }); });
  a.addEventListener('timeupdate', () => { audioSyncProgress(); audioSavePos(); audioSyncMini(); });
  // 缓冲/失败要落到界面（反馈 #32）：waiting → 「缓冲中…」，error → 卡片内重试 + 按钮回 ▶。
  // 只靠 error 的 toast 不够：toast 2.6s 消失后界面会一直停在「正在播放 0:00」。
  a.addEventListener('waiting', () => { state.audioBuffering = true; audioSyncStatus(); });
  a.addEventListener('playing', () => { state.audioBuffering = false; state.audioRetryCount = 0; state.audioRetryUntil = 0; audioSyncStatus(); audioNativeSync(); });
  a.addEventListener('error', audioSyncMini);
  a.addEventListener('canplay', () => { if (!a.paused) { state.audioBuffering = false; audioSyncStatus(); } });
  a.addEventListener('ended', () => {
    state.audioBuffering = false;
    const lec = audioLectureData();
    if (lec && state.audioTrack + 1 < lec.tracks.length) playAudioTrack(state.audioTrack + 1, true);
    else { audioSyncControls(); audioSyncStatus(); audioNativeSync({ playing: false }); showToast('本讲已听完'); }
  });
  a.addEventListener('error', () => {
    state.audioBuffering = false;
    state.audioError = !!a.dataset.auUrl;
    audioSyncControls();
    audioSyncStatus();
    audioNativeSync({ playing: false });
    if (state.activeModule === 'audio' && a.dataset.auUrl) showToast('音频加载失败（检查网络，或该讲尚未上传）');
  });
  a.addEventListener('timeupdate', () => { audioNativeSyncThrottled(); });
  // 锁屏/耳机按键（网页版尽力而为；APK 走原生 AudioControl 插件，见 bindAudioNative）
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => audioTogglePlay());
      navigator.mediaSession.setActionHandler('pause', () => audioTogglePlay());
      navigator.mediaSession.setActionHandler('seekbackward', () => audioSeekBy(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => audioSeekBy(15));
    } catch (e) { /* 老浏览器不支持 */ }
  }
  state.audioEl = a;
  return a;
}

// 进度推送节流：timeupdate 约 4 次/秒，原生锁屏进度不需要那么快（5 秒一次足够）
let _audioNativeLastPush = 0;
function audioNativeSyncThrottled() {
  const now = Date.now();
  if (now - _audioNativeLastPush < 5000) return;
  _audioNativeLastPush = now;
  audioNativeSync();
}

function audioUpdateMediaSession() {
  if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
  const lec = audioLectureData(), d = audioCollection();
  if (!lec || !d) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `第${lec.n}讲 ${lec.title}`,
      artist: d.speaker || d.name,
      album: d.name,
    });
  } catch (e) { /* 忽略 */ }
}

// 设源（url 未变则不重设，避免打断播放）；autoplay=true 时随即播放
function audioSetSource(autoplay) {
  const lec = audioLectureData();
  if (!lec) return;
  const a = ensureAudioEl();
  const t = lec.tracks[state.audioTrack];
  if (!t) return;
  const url = audioTrackUrl(t);
  if (a.dataset.auUrl !== url) {
    a.dataset.auUrl = url;
    state.audioError = false;   // 换了源 = 上一次的失败态作废
    state.audioBuffering = false;
    a.src = url;
    a._resumeAt = state.audioResume > 0 ? state.audioResume : 0;
    state.audioResume = 0;
  } else if (a.paused) {
    // 同一源重渲染（进模块/切回本讲）时，只有确实停在暂停态才清缓冲态；
    // 仍在等数据的情况保留 spinner，等 playing/canplay 来清
    state.audioBuffering = false;
  }
  a.playbackRate = state.audioSpeed;
  audioUpdateMediaSession();
  if (autoplay) a.play().catch(() => showToast('播放失败（网络或浏览器策略）'));
  audioSyncControls();
  audioSyncProgress();
  audioSyncStatus();
  // 切段/进讲：元数据变了 → 通知/锁屏标题同步（未开始播也更新，播放中由 play 事件再推 start）
  audioNativeSync({ playing: !!(a && !a.paused && !state.audioError) });
}

// 失败后重试：重新拉同一个源（load() 会清掉 error 态）；保留失败时的播放位置，
// 否则长分片被网络抖一下就要从 0:00 重听
function audioRetry() {
  const a = ensureAudioEl();
  const prev = a.currentTime || 0;
  state.audioRetryCount = (state.audioRetryCount || 0) + 1;
  state.audioError = false;
  state.audioBuffering = false;
  state.audioRetryUntil = Date.now() + (state.audioRetryCount > 1 ? Math.min(8000, 2000 * Math.pow(2, state.audioRetryCount - 2)) : 0);   /* 退避 0/2/4/8s */
  a.load();
  a._resumeAt = prev > 0 ? prev : 0;
  audioSetSource(true);
}

function audioTogglePlay() {
  const a = ensureAudioEl();
  if (!a.dataset.auUrl) { audioSetSource(true); return; }
  if (state.audioError) { audioRetry(); return; }
  if (a.paused) a.play().catch(() => showToast('播放失败（网络或浏览器策略）'));
  else a.pause();
}

// 数据缺失/空合集的「重试」：连索引一起重拉。
// ensureAudioIndex 拉取失败会把 {collections: []} 永久缓存，只清合集缓存重试永远不会成功
// （那正是用户最需要重试的「首屏索引拉挂」场景）
async function audioReloadData() {
  const cid = state.audioColl;
  if (cid) { delete state.audioData[cid]; delete state.audioPending[cid]; }
  const known = ((state.audioIndex && state.audioIndex.collections) || []).length > 0;
  if (!cid || !known) {
    state.audioIndex = null;
    await ensureAudioIndex();
    const first = ((state.audioIndex && state.audioIndex.collections) || [])[0];
    if (first) state.audioColl = first.id;
  }
  const d = await ensureAudioCollection(state.audioColl);
  if (!d) { showToast('仍无法加载听书数据，请稍后再试'); return; }
  const lecs = d.lectures || [];
  if (!lecs.some(l => l.n === state.audioLecture)) state.audioLecture = (lecs[0] || {}).n;
  state.audioTrack = 0;
  state.audioError = false;
  state.audioBuffering = false;
  renderAudioMain();
  renderDrawer();
  READER_MODULES.audio.renderCrumb();
  syncRoute();   // 恢复后合集/讲次可能已变（首进时 URL 还停在空 hash），与其他导航函数一致
}

function audioSeekBy(delta) {
  const a = ensureAudioEl();
  if (!a.dataset.auUrl) return;
  const dur = audioDuration() || 0;
  a.currentTime = Math.max(0, Math.min(dur || Infinity, (a.currentTime || 0) + delta));
  audioSyncProgress();
}

function audioCycleSpeed() {
  const steps = [1, 1.25, 1.5, 2, 0.75];
  state.audioSpeed = steps[(steps.indexOf(state.audioSpeed) + 1) % steps.length];
  if (state.audioEl) state.audioEl.playbackRate = state.audioSpeed;
  const b = $('auSpeed');
  if (b) b.textContent = `${String(state.audioSpeed).replace(/0$/, '')}×`;
  audioSavePos(true);
}

// 播放位置落盘（节流 5s；force=true 用于切讲/切段/离开模块）
function audioSavePos(force) {
  const now = Date.now();
  if (!force && now - state.audioLastSave < 5000) return;
  state.audioLastSave = now;
  save(LS_AUDIO_LAST, {
    collection: state.audioColl,
    lecture: state.audioLecture,
    track: state.audioTrack,
    time: state.audioEl ? Math.floor(state.audioEl.currentTime || 0) : 0,
    speed: state.audioSpeed,
  });
}

function audioSyncControls() {
  const b = $('auPlay');
  if (!b) return;
  const a = state.audioEl;
  // 失败时不显示「暂停」：此时并没有在放，按钮必须回到 ▶ 并把语义写成可重试的播放
  const playing = !!a && !a.paused && !state.audioError;
  b.textContent = playing ? '❚❚' : '▶';
  b.setAttribute('aria-label', playing ? '暂停' : (state.audioError ? '重试播放' : '播放'));
}

/* 全局迷你播放条（评审 F7）：已加载音频且不在听书模块时常驻显示。
   更新时机：audio 元素事件（play/pause/timeupdate/metadata/error）+ enterModule 切换。
   不挂 audioSyncControls/Progress——它们在模块外因控件不存在而早退。
   2026-11-09 评审 S5：只在阅读器工作区（screen==='work'）显示。原来只排除听书模块，
   于是「听书 → 点 ⌂ 回首页」条子还在（activeModule 仍是 audio 的判断反了：那一次反而消失），
   「听书 → 读经 → 回首页」条子留着——同一界面两种结果。首页/合集层/专题/笔记管理一律不显示。 */
let _miniBound = false;
function audioSyncMini() {
  const bar = $('miniPlayer');
  if (!bar) return;
  if (!_miniBound) {
    _miniBound = true;
    $('mpPlay').addEventListener('click', audioTogglePlay);
    const go = () => { if (state.activeModule !== 'audio') enterModule('audio'); };
    $('mpTitle').addEventListener('click', go);
    $('mpTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  }
  const a = state.audioEl;
  // 2026-11-10：去掉 activeModule !== 'notes' 的排除。笔记管理是工作区模块（与读经/书报同级），
  // 而 pauseAudioForScreen() 只覆盖首页/合集层/专题——把它排除掉会变成「音频在播但页面上
  // 没有任何控件能暂停」（只剩锁屏卡片），比首页那种「直接暂停」更难用。
  const on = !!(a && a.dataset.auUrl && state.audioData) &&
    state.activeModule !== 'audio' && state.screen === 'work';
  bar.hidden = !on;
  document.body.classList.toggle('mini-audio', on);
  if (!on) return;
  const lec = audioLectureData();
  const playing = !a.paused && !state.audioError;
  $('mpPlay').textContent = playing ? '❚❚' : '▶';
  $('mpPlay').setAttribute('aria-label', playing ? '暂停' : '播放');
  $('mpTitleText').textContent = lec.title || '听书';
  const dur = audioDuration();
  const seg = lec.tracks.length > 1 ? ` · 第${state.audioTrack + 1}段` : '';
  $('mpMeta').textContent = `${audioClock(a.currentTime || 0)} / ${audioClock(dur)}${seg}`;
  $('mpProg').style.width = (dur ? Math.min(100, (a.currentTime || 0) / dur * 100) : 0) + '%';
}
// 卡片内状态行：缓冲中… / 加载失败 · 重试（反馈落在播放器上，不靠 2.6s toast）
function audioSyncStatus() {
  const el = $('auStatus');
  if (!el) return;
  if (state.audioError) {
    el.hidden = false;
    el.className = 'au-status error';
    /* 重试退避（评审）：失败次数越多重试键冷却越长（0/2/4/8s），倒计时期间禁点 */
    const cnt = state.audioRetryCount || 0;
    const left = Math.max(0, Math.ceil(((state.audioRetryUntil || 0) - Date.now()) / 1000));
    const wait = left > 0;
    const key = wait ? String(left) : 'go';
    if (el.dataset.cd !== key) {
      el.dataset.cd = key;
      el.innerHTML = `<span>${cnt >= 2 ? `已连续失败 ${cnt} 次 · ` : ''}音频加载失败，请检查网络</span><button class="au-retry" data-arety${wait ? ' disabled' : ''}>${wait ? `重试（${left}s）` : '重试'}</button>`;
    }
    clearInterval(state.audioRetryCdTimer);
    if (wait) state.audioRetryCdTimer = setInterval(audioSyncStatus, 400);
  } else if (state.audioBuffering) {
    el.hidden = false;
    el.className = 'au-status';
    if (!el.querySelector('.au-spin')) {
      el.innerHTML = `<span class="au-spin" aria-hidden="true"></span><span>缓冲中…</span>`;
    }
  } else {
    clearInterval(state.audioRetryCdTimer);
    // 状态行隐藏会移除正持有焦点的「重试」按钮 → 焦点交回播放键，键盘用户不必重 Tab 整页
    if (el.contains(document.activeElement)) { try { $('auPlay').focus(); } catch (e) { /* 忽略 */ } }
    el.hidden = true;
    el.className = 'au-status';
    el.textContent = '';
  }
}

// 当前分片总时长：<audio> 元数据就绪后用精确值，否则用导出数据里的 durationSec
// （进度条显示的是这个数，定位也必须按同一个数换算，否则刚进页面点进度条会没反应）
function audioDuration() {
  const a = state.audioEl;
  // Infinity 也是 truthy：流式/无长度响应会给出 Infinity，直接拿去算就是 NaN 时钟
  if (a && Number.isFinite(a.duration) && a.duration > 0) return a.duration;
  const lec = audioLectureData();
  const t = lec && lec.tracks[state.audioTrack];
  return (t && t.durationSec) || 0;
}

function audioSyncProgress() {
  const fill = $('auFill'), knob = $('auKnob'), cur = $('auCur'), total = $('auTotal');
  if (!fill) return;
  const lec = audioLectureData();
  const a = state.audioEl;
  const dur = audioDuration();
  const pos = (a && a.dataset.auUrl) ? (a.currentTime || 0) : 0;
  const p = dur ? Math.min(1, pos / dur) : 0;
  fill.style.width = (p * 100) + '%';
  knob.style.left = (p * 100) + '%';
  if (cur) cur.textContent = audioClock(pos);
  if (total) total.textContent = dur ? audioClock(dur) : '—:—';
  // 多段讲次的进度条是「分段进度」：标题区写的是整讲时长，不标段号会同屏出现
  // 「2 小时 25 分」与「24:10」两个数却无解释（UI 评审 F5）
  const multi = !!(lec && lec.tracks && lec.tracks.length > 1);
  const cap = $('auSegCap');
  if (cap) {
    cap.hidden = !multi;
    if (multi) {
      const t = `第${cnNum(state.audioTrack + 1)}段 · 共 ${lec.tracks.length} 段`;
      if (cap.textContent !== t) cap.textContent = t;
    } else if (cap.textContent) cap.textContent = '';
  }
  const segLabel = multi ? `第${cnNum(state.audioTrack + 1)}段 ` : '';
  const pg = $('auPg');
  if (pg) {   // 读屏与键盘可感知进度
    pg.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    pg.setAttribute('aria-valuetext', `${segLabel}${audioClock(pos)} / ${dur ? audioClock(dur) : '—:—'}`);
  }
}

function renderAudioMain() {
  const main = $('audioMain');
  if (!main) return;
  const d = audioCollection(), lec = audioLectureData();
  // 空态给一个可执行的动作（与加载失败的「重试」一致），不留死胡同
  if (!d || !lec) {
    main.innerHTML = `<div class="loading-error"><span>听书数据缺失</span><button class="popup-btn primary" data-areload>重试</button></div>`;
    return;
  }
  const g = (d.groups || []).find(x => x.id === lec.group);
  const multi = lec.tracks.length > 1;
  main.innerHTML = `
    <div class="au-eyebrow">第 ${lec.n} 讲${g ? ` · ${escapeHtml(g.name)}` : ''}</div>
    <h1 class="au-title">${escapeHtml(lec.title)}</h1>
    <div class="au-meta">${audioDurText(lec.durationSec)} · ${lec.tracks.length} 段${d.speaker ? ` · ${escapeHtml(d.speaker)}` : ''}</div>

    <div class="au-player">
      <div class="au-pg-cap" id="auSegCap" hidden></div>
      <div class="au-pg-row">
        <span class="au-time" id="auCur">0:00</span>
        <div class="au-pg" id="auPg" role="slider" tabindex="0" aria-label="播放进度"
             aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0:00">
          <div class="au-pg-fill" id="auFill"></div>
          <div class="au-pg-knob" id="auKnob"></div>
        </div>
        <span class="au-time right" id="auTotal">—:—</span>
      </div>
      <div class="au-ctrl">
        <div class="au-ctrl-main">
          <button class="au-side" data-aseek="-15" aria-label="后退 15 秒"><span class="g">↺</span>15</button>
          <button class="au-play" id="auPlay" data-aplay aria-label="播放">▶</button>
          <button class="au-side" data-aseek="15" aria-label="前进 15 秒"><span class="g">↻</span>15</button>
        </div>
        <button class="au-speed" id="auSpeed" data-aspeed aria-label="播放速度">${String(state.audioSpeed).replace(/0$/, '')}×</button>
      </div>
      <div class="au-status" id="auStatus" role="status" aria-live="polite" hidden></div>
    </div>

    ${multi ? `<div class="au-sec-head">分段</div>
      ${lec.tracks.map((t, i) => `
        <div class="au-track${i === state.audioTrack ? ' cur' : ''}" data-atrack="${i}" role="button" tabindex="0">
          <span class="ic">${i === state.audioTrack ? '▶' : '·'}</span>
          <span class="name">第${cnNum(i + 1)}段</span>
          <span class="dur">${t.durationSec ? audioClock(t.durationSec) : ''}</span>
        </div>`).join('')}`
      : ''}
  `;
  audioSetSource(false);
  audioSyncProgress();
  audioSyncControls();
}

async function selectAudioCollection(id) {
  if (id === state.audioColl && audioCollection()) return;
  const wasPlaying = state.audioEl && !state.audioEl.paused;
  if (state.audioEl) state.audioEl.pause();
  state.audioColl = id;
  const d = await ensureAudioCollection(id);
  if (!d) { showToast('听书合集数据缺失'); return; }
  const first = (d.lectures || [])[0];
  if (!first) return;
  state.audioLecture = first.n;
  state.audioTrack = 0;
  state.audioResume = 0;
  renderAudioMain();
  if (wasPlaying) audioSetSource(true);
  renderDrawer();
  READER_MODULES.audio.renderCrumb();
  $('textCol').scrollTop = 0;
  syncRoute();
}

async function selectAudioLecture(n, opts) {
  const wasPlaying = state.audioEl && !state.audioEl.paused;
  state.audioLecture = n;
  state.audioTrack = (opts && Number.isInteger(opts.track)) ? opts.track : 0;
  state.audioResume = (opts && opts.time) || 0;
  const lec = audioLectureData();
  if (!lec) return;
  if (state.audioTrack >= lec.tracks.length) state.audioTrack = 0;
  renderAudioMain();
  if (wasPlaying) audioSetSource(true);
  audioSavePos(true);
  const d = audioCollection();
  pushHistory('audio', { collection: state.audioColl, lecture: n },
    `${(d && d.name) || '听书'} · 第${n}讲 ${lec.title}`);
  renderDrawer();
  READER_MODULES.audio.renderCrumb();
  $('textCol').scrollTop = 0;
  syncRoute();
}

// 切分片（同一讲内）：点击分段 = 播该段
function playAudioTrack(i, autoplay) {
  const lec = audioLectureData();
  if (!lec) return;
  const idx = Math.max(0, Math.min(i, lec.tracks.length - 1));
  if (idx === state.audioTrack && state.audioEl && state.audioEl.dataset.auUrl) {
    if (autoplay) audioSetSource(true);
    return;
  }
  state.audioTrack = idx;
  state.audioResume = 0;
  audioSetSource(!!autoplay);
  audioSavePos(true);
  const main = $('audioMain');
  if (main) {
    main.querySelectorAll('.au-track').forEach((el) => {
      const on = +el.dataset.atrack === idx;
      el.classList.toggle('cur', on);
      const ic = el.querySelector('.ic');
      if (ic) ic.textContent = on ? '▶' : '·';
    });
  }
}

// 统一入口（首页搜索 / 阅读历史 / 路由深链 / 抽屉）
async function openAudioLecture(collId, lecture) {
  if (state.activeModule === 'audio' && state.screen === 'work') {
    if (collId !== state.audioColl) await selectAudioCollection(collId);
    if (state.audioLecture !== lecture) await selectAudioLecture(lecture);
    return;
  }
  const sameModule = state.activeModule === 'audio';
  await enterModule('audio', { collection: collId, lecture });
  if (sameModule && state.screen === 'work') {
    if (collId !== state.audioColl) await selectAudioCollection(collId);
    if (state.audioLecture !== lecture) await selectAudioLecture(lecture);
  }
}

// 讲次检索（首页统一检索 + 抽屉模块级搜索共用）
function searchAudioTitles(q, limit) {
  const terms = searchTerms(q);
  const out = { items: [], total: 0 };
  if (!terms.length) return out;
  const hits = [];
  Object.keys(state.audioData).forEach((cid) => {
    const d = state.audioData[cid] || {};
    (d.lectures || []).forEach((l) => {
      const hay = `${l.title} 第${l.n}讲 ${l.n} ${d.name || ''}`.toLowerCase();
      if (!matchAllTerms(hay, terms)) return;
      out.total++;
      if (hits.length < (limit || SR_CAP)) hits.push({ cid, n: l.n, title: l.title, cname: d.name || cid });
    });
  });
  out.items = hits.map(h => ({
    key: `au:${h.cid}:${h.n}`,
    c: h.cid,
    n: h.n,
    loc: `${h.cname} · 听书`,
    label: `第${h.n}讲 ${h.title}`,
    go: () => openAudioLecture(h.cid, h.n),
  }));
  return out;
}

// 播放器交互（事件委托绑一次，主区重渲染不丢）
function bindAudioEvents() {
  const main = $('audioMain');
  if (!main) return;
  // 进度条：按下即定位、按住拖动实时跟随（只绑 click 会让拖动期间毫无反应）
  const seekToPointer = (pg, clientX) => {
    const a = ensureAudioEl();
    const dur = audioDuration();
    if (!a.dataset.auUrl || !dur) return;
    const r = pg.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    try { a.currentTime = dur * p; } catch (err) { /* 元数据未就绪时交给默认起播位置 */ }
    audioSyncProgress();
  };
  /* 进度条拖拽状态。触屏不能「按下即 seek」：手指落在进度条行上想上下滑页时，
    浏览器要在 pointerdown 之后才接管滚动，先 seek 会把播放位置无声跳走。
      · 鼠标：按下即定位，移动实时跟随
      · 触屏：轻点 = 抬起时定位；横向拖动超过阈值才接管；纵向滑动 = 交给页面滚动，不改位置 */
  let scrub = null;
  const SCRUB_SLOP = 6;
  main.addEventListener('pointerdown', (e) => {
    const pg = e.target.closest('#auPg');
    if (!pg || e.button !== 0) return;
    const mouse = e.pointerType === 'mouse';
    scrub = { id: e.pointerId, x0: e.clientX, y0: e.clientY, owned: mouse, dead: false };
    try { pg.setPointerCapture(e.pointerId); } catch (err) { /* 老浏览器无指针捕获 */ }
    if (mouse) seekToPointer(pg, e.clientX);
  });
  main.addEventListener('pointermove', (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    if (!scrub.owned) {
      const dx = e.clientX - scrub.x0, dy = e.clientY - scrub.y0;
      if (Math.abs(dy) > SCRUB_SLOP && Math.abs(dy) >= Math.abs(dx)) { scrub.dead = true; return; }   // 纵向 = 滚动
      if (Math.abs(dx) <= SCRUB_SLOP) return;                                                        // 还没过阈值
      scrub.owned = true;
    }
    if (scrub.dead) return;
    const pg = e.target.closest('#auPg') || $('auPg');
    if (pg) seekToPointer(pg, e.clientX);
  });
  const endScrub = (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    const s = scrub;
    scrub = null;
    const pg = $('auPg');
    if (pg) { try { pg.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ } }
    // 触屏轻点（没拖动、没被判为滚动）→ 此时才定位
    if (e.type === 'pointerup' && !s.owned && !s.dead && pg) seekToPointer(pg, e.clientX);
  };
  main.addEventListener('pointerup', endScrub);
  main.addEventListener('pointercancel', endScrub);
  // 捕获丢失（窗口失焦/系统弹窗）也要清状态，否则 scrub 残留会让后续划过进度条就跳位置
  main.addEventListener('lostpointercapture', (e) => {
    if (scrub && e.pointerId === scrub.id) scrub = null;
  });

  main.addEventListener('click', (e) => {
    if (e.target.closest('[data-aplay]')) { audioTogglePlay(); return; }
    if (e.target.closest('[data-arety]')) { audioRetry(); return; }
    if (e.target.closest('[data-areload]')) { audioReloadData(); return; }
    const sk = e.target.closest('[data-aseek]');
    if (sk) { audioSeekBy(+sk.dataset.aseek); return; }
    if (e.target.closest('[data-aspeed]')) { audioCycleSpeed(); return; }
    const tr = e.target.closest('[data-atrack]');
    if (tr) { playAudioTrack(+tr.dataset.atrack, true); return; }
    const pg = e.target.closest('#auPg');
    if (pg && e.pointerType === undefined) seekToPointer(pg, e.clientX);   // 合成 click（脚本触发）兜底
  });
  // 键盘：进度条左右键 ±5 秒、分段行 Enter/Space 播放（div 不会自己产生 click）
  main.addEventListener('keydown', (e) => {
    const pg = e.target.closest('#auPg');
    if (pg) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        audioSeekBy(e.key === 'ArrowLeft' ? -5 : 5);
      }
      return;
    }
    const tr = e.target.closest('[data-atrack]');
    if (tr && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      playAudioTrack(+tr.dataset.atrack, true);
    }
  });
  // 播放中离开模块：暂停并落盘（后台播放不保证，见 AGENTS.md）
  window.addEventListener('pagehide', () => audioSavePos(true));
}

/* ============ 统一导航抽屉（WeBible 模式：双栏主从 + Segment 浏览/历史 + 阅读历史 + 模块级搜索） ============ */
const LS_HISTORY = 'bible-study.history';   // [{module, loc, title, t}] 阅读历史（纯本地，上限 50）
const HISTORY_LABELS = { bible: '读经', lifereading: '生命读经', books: '书报', morning: '听抄', audio: '听书', topic: '专题' };   // 历史条目模块名（首页块与抽屉历史段共用）
const HOME_HIST_MAX = 5;   // 首页「最近阅读」展示条数（反馈 #16）
function historyEntryKey(h) {
  return `${h.module}:${encodeURIComponent(JSON.stringify(h.loc || {}))}`;
}
function findHistoryEntry(key) {
  return load(LS_HISTORY, []).find(h => historyEntryKey(h) === key);
}

// 抽屉内浏览态：left=左栏选中（bible/lr=书卷 index、books=辑内书 0 基、morning 未用）、
// vol=books 辑号（1 基）/morning 期 id；seg='browse'|'history'；testament=bible 左栏旧约/新约过滤；
// query=模块级搜索词（内存态，跨开关保留）。left/vol 由 renderDrawer 按当前模块位置同步
const dwState = { seg: 'browse', testament: 'ot', left: null, vol: null, query: '' };

// 阅读历史：同 module+同位置去重置顶，上限 50 条
function pushHistory(module, loc, title) {
  const list = load(LS_HISTORY, []);
  const key = JSON.stringify(loc);
  const idx = list.findIndex(x => x.module === module && JSON.stringify(x.loc) === key);
  if (idx >= 0) list.splice(idx, 1);
  list.unshift({ module, loc, title, t: Date.now() });
  if (list.length > 50) list.length = 50;
  save(LS_HISTORY, list);
  // 同页写入不会触发 storage 事件，主动重绘以保持首页顺序和时间与存储一致。
  renderHomeHistory();
}

function relTime(t) {
  const diff = Date.now() - (t || 0);
  if (diff < 60e3) return '刚刚';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)}分钟前`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)}小时前`;
  if (diff < 30 * 86400e3) return `${Math.floor(diff / 86400e3)}天前`;
  const d = new Date(t);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

// 中文数字（章列表：第一章…第一百五十）
function cnNum(n) {
  const d = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n < 10) return d[n];
  if (n === 10) return '十';
  if (n < 20) return '十' + d[n % 10];
  if (n < 100) return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '');
  const h = Math.floor(n / 100), r = n % 100;
  if (r === 0) return d[h] + '百';
  if (r < 10) return d[h] + '百零' + d[r];
  return d[h] + '百' + cnNum(r);
}

/* 停靠抽屉的最小视口宽（与 style.css「停靠列」媒体查询同值，改一处必须同步另一处）：
   2026-10-30 由 901 抬到 1200（评审 B1）；2026-11-04 再抬到 1400（评审 F4）——
   340 抽屉 + 480 研读列在 1280px 只给正文留 460px（≈25 字/行）。取 1400：1440 档屏
   的 innerWidth≈1423（扣滚动条）也要停靠。窄于 1400 时抽屉退回浮层。 */
const DRAWER_DOCK_MIN = 1400;
function drawerWide() { return window.innerWidth >= DRAWER_DOCK_MIN; }

// 桌面停靠判定：≥1400px + 用户未收起 + 非笔记管理模块 + 工作区
function isDocked() {
  return drawerWide() && state.drawerDocked &&
    state.activeModule !== 'notes' && state.screen === 'work';
}

// 应用停靠态：展开 → body.drawer-docked（CSS 接管定位/margin）+ 常显渲染；
// 收起/移动端/首页/notes → 移除类，抽屉显隐交给浮层逻辑
function applyDrawerDock() {
  const dw = $('navDrawer'), ov = $('drawerOverlay');
  const docked = isDocked();
  document.body.classList.toggle('drawer-docked', docked);
  clearTimeout(openNavDrawer._t);
  if (docked) {
    ov.hidden = true; ov.classList.remove('on');
    lockScroll(false);
    dw.hidden = false;
    renderDrawer();
    setTimeout(enhanceDrawerA11y, 0);   // 停靠常驻也要键盘可达（评审 S4）
  } else if (!isMobile()) {
    // 桌面收起（或 notes/首页）：彻底隐藏，唤出走 setDocked(true)
    dw.hidden = true; dw.classList.remove('open');
    ov.hidden = true; ov.classList.remove('on');
    lockScroll(false);
  }
}

// 桌面停靠展开/收起（☰ toggle；crumb=收起时展开）
function setDocked(v) {
  state.drawerDocked = v;
  save(LS_DRAWER_DOCKED, v);
  applyDrawerDock();
}

function toggleDrawerDock() {
  if (state.screen !== 'work' || state.activeModule === 'notes') return;   // 首页/合集层/专题页无阅读位置
  setDocked(!state.drawerDocked);
}

function openNavDrawer() {
  if (state.screen === 'home' || state.screen === 'bookhub' || state.screen === 'offline') return;   // 首页/合集层/离线页无阅读位置，不承载导航抽屉
  if (drawerWide() && state.screen === 'work') {
    // 宽屏工作区：notes 用左栏 #navCol 树（不参与停靠抽屉），其余模块停靠展开
    if (state.activeModule === 'notes') return;
    if (!state.drawerDocked) setDocked(true);
    return;
  }
  // 901–1199（及宽屏下的专题页）：抽屉当浮层用（停靠会把正文挤成窄条）；notes 在桌面工作区仍走自身左栏
  if (!isMobile() && state.screen === 'work' && state.activeModule === 'notes') return;
  // 浮层（遮罩 + 平移）
  const ov = $('drawerOverlay'), dw = $('navDrawer');
  clearTimeout(openNavDrawer._t);
  ov.hidden = false; dw.hidden = false;
  requestAnimationFrame(() => { ov.classList.add('on'); dw.classList.add('open'); });
  lockScroll(true);
  renderDrawer();
  setTimeout(enhanceDrawerA11y, 0);   // 浮层打开即补键盘可达（评审 S4）
}

function closeNavDrawer() {
  if (isDocked()) return;   // 停靠常驻：跳转后不收起
  const ov = $('drawerOverlay'), dw = $('navDrawer');
  if (dw.hidden || !dw.classList.contains('open')) return;
  ov.classList.remove('on'); dw.classList.remove('open');
  lockScroll(false);
  openNavDrawer._t = setTimeout(() => { ov.hidden = true; dw.hidden = true; }, 260);
}

function renderDrawer(sync = true) {
  const mod = state.activeModule;
  // 模块切换：浏览态重置回浏览段（历史段不跨模块延续）
  if (dwState._lastMod !== mod) { dwState.seg = 'browse'; dwState._lastMod = mod; }
  // 浏览态同步到当前模块位置（sync=false = 抽屉内辑/期切换，保留浏览态；
  // 抽屉内左栏书卷/篇目浏览直接调 renderDrawerBrowse 不经过此处）
  if (sync) {
    if (mod === 'bible') {
      dwState.left = state.currentBook && state.currentBook.index;
      // 旧约/新约 tab 随当前书卷同步（否则读新约时目录仍停在旧约、高亮被重置为创世记，反馈 #23/#25）
      dwState.testament = state.currentBook && state.currentBook.index > 39 ? 'nt' : 'ot';
    }
    else if (mod === 'lifereading') dwState.left = state.lrBookIndex;
    else if (mod === 'books') { dwState.vol = state.bookVolume; dwState.left = state.bookBook; }
    else if (mod === 'morning') dwState.vol = state.morningPeriod;
    else if (mod === 'audio') {
      dwState.left = state.audioColl;
      // 分组跟随当前讲次（同 bible 的旧约/新约 tab 随当前书卷同步）：否则深链/跳转进新约的讲次时，
      // 右栏仍按旧约过滤，当前讲次既不高亮也不在列表里。用户手点分组走 renderDrawer(false) 不覆盖。
      const d = audioCollection();
      const gs = (d && d.groups) || [];
      const lec = audioLectureData();
      if (lec && lec.group && gs.some(g => g.id === lec.group)) dwState.testament = lec.group;
      else if (gs.length && !gs.some(g => g.id === dwState.testament)) dwState.testament = gs[0].id;
    }
  }
  // 搜索条：placeholder 按模块、回填搜索词、非空渲染结果层
  // 笔记管理：抽屉只承担层级导航（搜索在列表工具条、无阅读历史）→ 隐藏搜索条与 Segment，
  // 直接把分类树渲染进 #dwBody（见 renderDrawerBrowse 的 notes 分支）
  const notesMode = mod === 'notes';
  const searchWrap = $('dwSearchInput').closest('.dw-search');
  if (searchWrap) searchWrap.hidden = notesMode;
  $('dwSeg').hidden = notesMode;
  if (notesMode) {
    dwState.seg = 'browse';
    dwState.query = '';
    $('dwSearchInput').value = '';
    const res = $('dwSearchResults');
    res.hidden = true; res.innerHTML = '';
    $('dwFoot').innerHTML = '';
    renderDrawerBrowse('notes');
    return;
  }
  const inp = $('dwSearchInput');
  inp.placeholder = {
    bible: '搜索书卷 / 章（如 创24）…', lifereading: '搜索全部篇目…',
    books: '搜索全部系列书卷/章节/书号…', morning: '搜索全部篇目…', audio: '搜索讲次…',
  }[mod] || '';
  if (document.activeElement !== inp) inp.value = dwState.query || '';
  renderDrawerSearch(mod);
  const seg = $('dwSeg');
  const browseLabel = mod === 'bible' ? '书卷' : '浏览';
  seg.innerHTML = `
    <div data-seg="browse"${dwState.seg === 'browse' ? ' class="sel"' : ''}>${browseLabel}</div>
    <div data-seg="history"${dwState.seg === 'history' ? ' class="sel"' : ''}>历史</div>`;
  const foot = $('dwFoot');
  if (dwState.seg === 'history') {
    foot.innerHTML = '';
    renderDrawerHistory();
    return;
  }
  // 浏览段底部固定切换：bible=旧约/新约、books=辑切换，其余无
  if (mod === 'bible') {
    foot.innerHTML = `<div class="dw-foot-seg">
      <div data-t="ot"${dwState.testament === 'ot' ? ' class="sel"' : ''}>旧约</div>
      <div data-t="nt"${dwState.testament === 'nt' ? ' class="sel"' : ''}>新约</div>
    </div>`;
  } else if (mod === 'books') {
    const vols = (state.bookMeta && state.bookMeta.volumes) || [];
    // 扁平系列（十二篮等）左栏已就是全套辑列表，底部再放辑切换既冗余、辑多时又挤成一团 → 不渲染
    const flat = vols.length > 1 && vols.every(v => (v.books || []).length === 1);
    foot.innerHTML = (vols.length > 1 && !flat) ? `<div class="dw-foot-seg">
      ${vols.map((v, i) => `<div data-vol="${i + 1}"${dwState.vol === i + 1 ? ' class="sel"' : ''}>${escapeHtml(v.title)}</div>`).join('')}
    </div>` : '';
  } else if (mod === 'audio') {
    // 分组切换由数据驱动（合集 JSON 的 groups）：单组平铺时不渲染。
    // 取「抽屉左栏正在浏览的合集」而非正在播放的合集——否则切到另一个合集时
    // 底部分组条仍是上个合集的（点哪都救不回来）
    const d = state.audioData[dwState.left] || audioCollection();
    const gs = (d && d.groups) || [];
    foot.innerHTML = gs.length > 1 ? `<div class="dw-foot-seg">
      ${gs.map(g => `<div data-t="${escapeHtml(g.id)}"${dwState.testament === g.id ? ' class="sel"' : ''}>${escapeHtml(g.name)}</div>`).join('')}
    </div>` : '';
  } else {
    foot.innerHTML = '';
  }
  renderDrawerBrowse(mod);
}

// 浏览段：按模块渲染双栏主从（左栏=层级一列表，右栏=层级二列表）
async function renderDrawerBrowse(mod) {
  const body = $('dwBody');
  // 笔记管理：复用左栏分类树（渲染目标由 notesTreeTarget() 决定 → 移动端即 #dwBody）
  if (mod === 'notes') { renderNotesTree(); return; }
  if (mod === 'bible') {
    let cur = dwState.left;
    const [a, z] = dwState.testament === 'ot' ? [1, 39] : [40, 66];
    if (!cur || cur < a || cur > z) cur = dwState.left = a;
    const book = state.books.find(b => b.index === cur);
    body.innerHTML = `<div class="dw-cols">
      <div class="dw-col">${state.books.filter(b => b.index >= a && b.index <= z).map(b =>
        `<div class="dw-item${b.index === cur ? ' cur' : ''}" data-l="${b.index}"><span class="t" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</span></div>`).join('')}
      </div>
      <div class="dw-col">${Array.from({ length: (book && book.chapters) || 0 }, (_, k) => {
        const c = k + 1;
        return `<div class="dw-item${cur === state.currentBook.index && c === state.currentChapter ? ' cur' : ''}" data-r="${c}"><span class="t" title="第${cnNum(c)}章">第${cnNum(c)}章</span></div>`;
      }).join('')}
      </div>
    </div>`;
    scrollDrawerCur();
    return;
  }
  if (mod === 'lifereading') {
    const cur = dwState.left;
    body.innerHTML = `<div class="dw-cols">
      <div class="dw-col">${state.books.map(b =>
        `<div class="dw-item${b.index === cur ? ' cur' : ''}" data-l="${b.index}"><span class="t" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</span></div>`).join('')}
      </div>
      <div class="dw-col"><div class="dw-hint">篇目加载中…</div></div>
    </div>`;
    scrollDrawerCur();
    const vol = await ensureLrVolume(cur);
    if (dwState.left !== cur || dwState.seg !== 'browse') return;   // 用户已切换，丢弃过期渲染
    const col = $('dwBody').querySelectorAll('.dw-col')[1];   // await 期间 dwBody 可能被重绘，重新查询
    if (!col) return;
    if (!vol) { col.innerHTML = '<div class="dw-hint">该卷生命读经数据缺失</div>'; return; }
    col.innerHTML = (vol.articles || []).map(a =>
      `<div class="dw-item${cur === state.lrBookIndex && a.id === state.lrArticleId ? ' cur' : ''}" data-r="${a.id}"><span class="t" title="${escapeHtml(a.title)}">${escapeHtml(dwArtLabel(a.title))}</span></div>`).join('')
      || '<div class="dw-hint">无篇目</div>';
    scrollDrawerCur();
    return;
  }
  if (mod === 'books') {
    await ensureBookMeta();
    if (dwState.seg !== 'browse') return;
    const vols = (state.bookMeta && state.bookMeta.volumes) || [];
    if (!dwState.vol || dwState.vol > vols.length) dwState.vol = 1;
    const metaVol = vols[dwState.vol - 1];
    const books = (metaVol && metaVol.books) || [];
    // 扁平系列（十二篮等：每辑 books 只有 1 个条目，辑=书级分组）——左栏列全部辑、右栏列当前辑篇章
    const flat = vols.length > 1 && vols.every(v => (v.books || []).length === 1);
    if (flat) {
      // 只钳制越界值，不回弹到当前阅读辑——否则左栏点辑/底部切换刚设的值会被立刻抹掉
      if (dwState.vol == null || dwState.vol < 1 || dwState.vol > vols.length) dwState.vol = state.bookVolume || 1;
      const fv = vols[dwState.vol - 1];
      const fbook = (fv && fv.books[0]) || { chapters: [] };
      body.innerHTML = `<div class="dw-cols">
        <div class="dw-col">${vols.map((v, i) =>
          `<div class="dw-item${i + 1 === dwState.vol ? ' cur' : ''}" data-vol="${i + 1}"><span class="t" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</span></div>`).join('')}
        </div>
        <div class="dw-col">${fbook.chapters.map((t, ci) =>
          `<div class="dw-item${dwState.vol === state.bookVolume && ci === state.bookChapter ? ' cur' : ''}" data-r="${ci}"><span class="t" title="${escapeHtml(t)}">${escapeHtml(dwChapterLabel(t))}</span></div>`).join('')}
        </div>
      </div>`;
      scrollDrawerCur();
      return;
    }
    let cur = dwState.left;
    if (cur == null || cur >= books.length) cur = dwState.left = 0;
    const book = books[cur];
    body.innerHTML = `<div class="dw-cols">
      <div class="dw-col">${books.map((b, i) =>
        `<div class="dw-item${i === cur ? ' cur' : ''}" data-l="${i}"><span class="t" title="${escapeHtml(b.title)}">${escapeHtml(b.title)}</span></div>`).join('')}
      </div>
      <div class="dw-col">${book ? book.chapters.map((t, ci) =>
        `<div class="dw-item${dwState.vol === state.bookVolume && cur === state.bookBook && ci === state.bookChapter ? ' cur' : ''}" data-r="${ci}"><span class="t" title="${escapeHtml(t)}">${escapeHtml(dwChapterLabel(t))}</span></div>`).join('') : ''}
      </div>
    </div>`;
    scrollDrawerCur();
    return;
  }
  if (mod === 'morning') {
    const trainings = (state.morningIndex && state.morningIndex.trainings) || [];
    let cur = dwState.vol;
    if (!cur || !trainings.some(t => t.id === cur)) cur = dwState.vol = (trainings[0] || {}).id;
    body.innerHTML = `<div class="dw-cols">
      <div class="dw-col">${trainings.map(t =>
        `<div class="dw-item${t.id === cur ? ' cur' : ''}" data-l="${t.id}"><span class="t" title="${escapeHtml(t.title || t.season || t.id)}">${escapeHtml(t.title || t.season || t.id)}</span></div>`).join('')}
      </div>
      <div class="dw-col"><div class="dw-hint">篇目加载中…</div></div>
    </div>`;
    scrollDrawerCur();
    const data = await ensureMorningData(cur);
    if (dwState.vol !== cur || dwState.seg !== 'browse') return;
    const col = $('dwBody').querySelectorAll('.dw-col')[1];   // await 期间 dwBody 可能被重绘，重新查询
    if (!col) return;
    if (!data) { col.innerHTML = '<div class="dw-hint">该期数据缺失</div>'; return; }
    col.innerHTML = data.chapters.map(c =>
      `<div class="dw-item${cur === state.morningPeriod && c.number === state.morningChapterId ? ' cur' : ''}" data-r="${c.number}"><span class="t" title="${escapeHtml(c.title)}">${escapeHtml(c.title)}</span></div>`).join('')
      || '<div class="dw-hint">无篇目</div>';
    scrollDrawerCur();
    return;
  }
  if (mod === 'audio') {
    // 左栏=合集、右栏=该集讲次（点左栏只刷右栏，点右栏才跳）
    await ensureAudioIndex();
    if (dwState.seg !== 'browse') return;
    const colls = (state.audioIndex && state.audioIndex.collections) || [];
    let cur = dwState.left;
    if (!cur || !colls.some(c => c.id === cur)) cur = dwState.left = state.audioColl || (colls[0] || {}).id || null;
    body.innerHTML = `<div class="dw-cols">
      <div class="dw-col">${colls.map(c =>
        `<div class="dw-item${c.id === cur ? ' cur' : ''}" data-ac="${escapeHtml(c.id)}"><span class="t" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span></div>`).join('')
        || '<div class="dw-hint">无合集</div>'}
      </div>
      <div class="dw-col"><div class="dw-hint">讲次加载中…</div></div>
    </div>`;
    scrollDrawerCur();
    const data = await ensureAudioCollection(cur);
    if (dwState.left !== cur || dwState.seg !== 'browse') return;   // 期间已切换，丢弃过期渲染
    const col = $('dwBody').querySelectorAll('.dw-col')[1];          // await 期间 dwBody 可能被重绘
    if (!col) return;
    if (!data) { col.innerHTML = '<div class="dw-hint">该合集数据缺失</div>'; return; }
    const lecs = audioLecturesOf(data, dwState.testament);
    col.innerHTML = lecs.map(l =>
      `<div class="dw-item${cur === state.audioColl && l.n === state.audioLecture ? ' cur' : ''}" data-r="${l.n}"><span class="au-dw-num">${l.n}</span><span class="t" title="${escapeHtml(l.title)}">${escapeHtml(l.title)}</span></div>`).join('')
      || '<div class="dw-hint">无讲次</div>';
    scrollDrawerCur();
  }
}

// 篇目标题展示：剥掉数据源的「002」编号前缀（保留「第二篇 …」语义部分，列表更干净）
function dwArtLabel(title) {
  return (title || '').replace(/^0+\d+\s*/, '');
}

// 书报篇/章标题展示：剥掉与正文标题重复的开头序号——「第N篇/章/段/部」「一/壹…」「（一）」
// 目录右栏窄，序号在正文标题里已有；剥后仍有内容才剥（纯序号标题如「第一篇」原样保留）
// 需带分隔符才剥，防误伤（「一个见证人」「十个童女」不匹配）
function dwChapterLabel(title) {
  const t = String(title == null ? '' : title);
  const m = t.match(/^第[0-9〇零一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾两]+[篇章节段部][、,，.．:：\s]+(\S[\s\S]*)$/)
    || t.match(/^[〇零一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾两]+[、,，.．:：\s]+(\S[\s\S]*)$/)
    || t.match(/^[（(][0-9〇零一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾两]+[)）]\s*(\S[\s\S]*)$/);
  return m ? m[1] : t;
}

/* 顶栏章/篇名（#chapterLabel）写成「固定段 + 可省略段」两个 span。
   纯文本在窄屏会被整体裁掉：390px 实测书报「灵修指微 · 第1章」被省略成「灵修指…」，
   章号（排在末尾）跟着一起丢——而用户瞄顶栏就是为了知道第几章。
   固定段（`fixed: true`）不收缩，可省略段吃剩余宽度；parts 按显示顺序给。 */
function setChapterLabel(parts) {
  const el = $('chapterLabel');
  if (!el) return;
  el.innerHTML = '';
  (parts || []).forEach((p) => {
    if (!p || !p.text) return;
    const s = document.createElement('span');
    s.className = p.fixed ? 'cl-num' : 'cl-main';
    s.textContent = p.text;
    el.appendChild(s);
  });
}

// 当前项滚入可视区居中（左栏+右栏各自就近滚动容器）
function scrollDrawerCur() {
  $('dwBody').querySelectorAll('.dw-item.cur').forEach(el => el.scrollIntoView({ block: 'center' }));
}

// 历史段：列表（title + 模块/时间 sub），空态居中文案
function renderDrawerHistory() {
  const body = $('dwBody');
  const list = load(LS_HISTORY, []).filter(h => h.module === state.activeModule);
  if (!list.length) { body.innerHTML = '<div class="dw-empty">当前模块暂无阅读历史</div>'; return; }
  body.innerHTML = '<div class="dw-hist-wrap"><div class="dw-hist-head"><div class="dw-clear-btn" data-clear="1">清空历史</div></div><div class="dw-hist-list">' +
    list.map((h) =>
      `<div class="dw-hist-item" data-hist-key="${escapeHtml(historyEntryKey(h))}" role="button" tabindex="0"><span class="t">${escapeHtml(h.title || '')}</span><span class="sub">${HISTORY_LABELS[h.module] || ''} · ${relTime(h.t)}</span></div>`).join('') +
    '</div></div>';
}

// 模块级搜索（自三模块左栏迁入）：结果层覆盖抽屉；seq 竞态守卫防慢请求回写
let _dwSearchSeq = 0;
let _dwBookHits = [];   // 抽屉书报搜索结果原文（含 go()，供书号目录命中项跳转）
async function renderDrawerSearch(mod) {
  const res = $('dwSearchResults');
  const q = (dwState.query || '').trim();
  $('dwSearchCancel').hidden = !q;
  if (!q) { res.hidden = true; res.innerHTML = ''; return; }
  const my = ++_dwSearchSeq;
  res.hidden = false;
  res.innerHTML = '<div class="dw-sr-head">搜索中…</div>';
  const terms = searchTerms(q);
  let items = [];   // {label, loc, cur?, attrs}
  let total = 0;
  if (mod === 'lifereading') {
    const idx = await ensureLrTitleIndex();
    if (my !== _dwSearchSeq) return;
    const all = idx ? idx.flat.filter(t => matchAllTerms(String(t.title || '').toLowerCase(), terms)
      || String(t.id).includes(q)) : [];
    total = all.length;
    items = all.slice(0, 50).map(t => ({
      label: t.title, loc: t.volName,
      cur: t.book === state.lrBookIndex && t.id === state.lrArticleId,
      attrs: `data-sr="lr" data-bk="${t.book}" data-id="${t.id}"`,
    }));
  } else if (mod === 'books') {
    // 跨全部系列，结果按书聚合；书卡与展开的命中章共用 go() 定位路径。
    await ensureBookSearchIndex();
    if (my !== _dwSearchSeq) return;
    const r = searchBookTitles(q, 50);
    total = r.total;
    _dwBookHits = [];
    items = r.items.map((x) => {
      const index = _dwBookHits.push(x) - 1;
      const chapters = (x.chapters || []).slice(0, 5).map(ch => ({
        item: ch, index: _dwBookHits.push(ch) - 1,
      }));
      return {
        label: x.label, loc: x.loc, summary: x.summary,
        attrs: `data-sr="books-cat" data-i="${index}"`, chapters,
        chapterTotal: (x.chapters || []).length,
      };
    });

  } else if (mod === 'morning') {
    const trainings = (state.morningIndex && state.morningIndex.trainings) || [];
    for (const t of trainings) {
      const d = await ensureMorningData(t.id);
      if (my !== _dwSearchSeq) return;
      if (d) d.chapters.forEach(c => {
        if (matchAllTerms(String(c.title || '').toLowerCase(), terms) || String(c.number).includes(q)) {
          items.push({ label: c.title, loc: d.title || t.title || t.id, attrs: `data-sr="morning" data-p="${t.id}" data-n="${c.number}"` });
        }
      });
    }
    total = items.length;
    items = items.slice(0, 50);
  } else if (mod === 'audio') {
    await ensureAudioAll();
    if (my !== _dwSearchSeq) return;
    const r = searchAudioTitles(q, 50);
    total = r.total;
    items = r.items.map(x => ({
      label: x.label, loc: x.loc,
      attrs: `data-sr="audio" data-ac="${escapeHtml(x.c)}" data-n="${x.n}"`,
    }));
  } else if (mod === 'bible') {
    const bc = parseBookChapterQuery(q);
    if (bc) {
      total = 1;
      items.push({ label: bc.label, loc: '读经', attrs: `data-sr="bible-ch" data-b="${bc.book}" data-c="${bc.chapter}"` });
    }
    if (state.books.length) {
      const books = state.books.filter(b => b.name.includes(q) || (b.acronym && b.acronym.includes(q)));
      total += books.length;
      items = items.concat(books.slice(0, 30).map(b => ({ label: b.name, loc: '', attrs: `data-sr="bible" data-b="${b.index}"` })));
    }
  }
  const unit = mod === 'books' ? '本' : '条';
  const head = `<div class="dw-sr-head">${total
    ? `「${escapeHtml(q)}」共 ${total} ${unit}结果${total > items.length ? `，显示前 ${items.length} ${unit}` : ''}`
    : `「${escapeHtml(q)}」无结果`}</div>`;
  const rows = items.map((x) => {
    const parent = `<div class="dw-item${x.cur ? ' cur' : ''}" ${x.attrs}>${x.loc ? `<span class="nav-result-loc">${escapeHtml(x.loc)}</span>` : ''}<span class="t">${escapeHtml(x.label)}</span>${x.summary ? `<span class="dw-sr-meta">${escapeHtml(x.summary)}</span>` : ''}</div>`;
    if (!x.chapterTotal) return parent;
    const chapters = x.chapters.map(ch =>
      `<div class="dw-item dw-book-chapter" data-sr="books-cat" data-i="${ch.index}"><span class="nav-result-loc">${escapeHtml(ch.item.loc || '')}</span><span class="t">${escapeHtml(ch.item.label || '')}</span></div>`).join('');
    return `<div class="dw-book-result">${parent}<details class="dw-book-matches"><summary>查看匹配章节（${x.chapterTotal}）</summary>${chapters}${x.chapterTotal > x.chapters.length ? `<div class="dw-book-match-foot">另有 ${x.chapterTotal - x.chapters.length} 章匹配</div>` : ''}</details></div>`;
  }).join('');
  res.innerHTML = head + rows;
}

// 搜索结果点击跳转：清空搜索词，走各模块统一入口（停靠态不关抽屉）
async function jumpDrawerSearchResult(it) {
  const kind = it.dataset.sr;
  dwState.query = '';
  $('dwSearchInput').value = '';
  closeNavDrawer();
  enterWork();
  if (kind === 'lr') await openLrArticle(+it.dataset.bk, { id: +it.dataset.id });
  else if (kind === 'books-cat') {
    const hit = _dwBookHits[+it.dataset.i];
    if (hit && hit.go) hit.go();
  }
  else if (kind === 'books') await openBookChapter(+it.dataset.v, +it.dataset.b, +it.dataset.c, it.dataset.s);
  else if (kind === 'morning') await openMorningArticle(it.dataset.p, +it.dataset.n);
  else if (kind === 'audio') await openAudioLecture(it.dataset.ac, +it.dataset.n);
  else if (kind === 'bible-ch') { await selectBook(+it.dataset.b, +it.dataset.c); setMobileView('read'); }
  else if (kind === 'bible') { await selectBook(+it.dataset.b, 1); setMobileView('read'); }
  renderDrawer();
}

// 历史项跳转：按 module 分发到对应稳定入口
async function jumpHistory(h) {
  closeNavDrawer();
  if (!h) return;
  if (h.module === 'topic') {
    await openTopic(h.loc.topic);
    return;
  }
  enterWork();
  if (h.module === 'bible') {
    if (state.activeModule !== 'bible') await enterModule('bible');
    if (!state.currentBook || h.loc.book !== state.currentBook.index || h.loc.chapter !== state.currentChapter) {
      await selectBook(h.loc.book, h.loc.chapter);
    }
    setMobileView('read');
  } else if (h.module === 'lifereading') {
    await openLrArticle(h.loc.book, { id: h.loc.articleId });
  } else if (h.module === 'books') {
    await openBookChapter(h.loc.volume, h.loc.book, h.loc.chapter, h.loc.series);
    // 纠偏：书级条目记的是 chapter 0（切辑/选书时 pushHistory），而 books enter() 的续接
    // 上次位置只认 truthy opts（0 被 last 顶替），会落到「上次读的那一章」而不是第 1 章。
    // 历史条目的语义必须是精确位置，故与 applyRoute 同样显式补调一次。
    if (state.bookVolume !== h.loc.volume || state.bookBook !== h.loc.book || state.bookChapter !== h.loc.chapter) {
      await selectBookChapter(h.loc.volume, h.loc.book, h.loc.chapter);
    }
  } else if (h.module === 'morning') {
    await openMorningArticle(h.loc.period, h.loc.chapterId);
  } else if (h.module === 'audio') {
    await openAudioLecture(h.loc.collection, h.loc.lecture);
  }
}

// 首页「全部 ›」：弹窗展示全部阅读历史（不离开首页——用户反馈 #27：点「全部」的意图是
// 浏览历史本身，不该被甩进工作区开抽屉）。点条目复用 jumpHistory 跳原文（关弹窗后跳）。
function openHomeHistoryAll() {
  const list = load(LS_HISTORY, []);
  if (!list.length) return;
  const html = list.map((h) => `
    <div class="hist-pop-item" data-hist-key="${escapeHtml(historyEntryKey(h))}" role="button" tabindex="0">
      <div class="t">${escapeHtml(h.title || '')}</div>
      <div class="sub">${HISTORY_LABELS[h.module] || ''} · ${relTime(h.t)}</div>
    </div>`).join('') || '<div class="hist-pop-empty">暂无阅读历史</div>';
  openPopup('阅读历史', `<div class="hist-pop-list">${html}</div>`);
  $('popupBody').querySelectorAll('.hist-pop-item').forEach(el => {
    el.addEventListener('click', () => {
      closePopupAll();
      jumpHistory(findHistoryEntry(el.dataset.histKey));
    });
  });
}

// 右栏项点击（浏览段）：关抽屉 → 走各模块统一入口
async function jumpDrawerBrowse(mod, r) {
  // 先快照浏览态：closeNavDrawer/enterWork → applyDrawerDock → renderDrawer 会把 dwState 同步回当前位置
  const left = dwState.left, vol = dwState.vol;
  closeNavDrawer();
  if (mod === 'bible') {
    enterWork();
    if (!state.currentBook || left !== state.currentBook.index || +r !== state.currentChapter) {
      await selectBook(left, +r);
    }
    setMobileView('read');
  } else if (mod === 'lifereading') {
    const v = state.lrVolumes[left];
    const art = v && (v.articles || []).find(a => a.id === +r);
    if (art) await openLrArticle(left, art);
  } else if (mod === 'books') {
    // 扁平系列（十二篮等：每辑 1 个 books 条目）——vol=辑、r=篇索引，book 恒 0
    const meta = state.bookMeta;
    const flat = meta && meta.volumes.length > 1 && meta.volumes.every(v => (v.books || []).length === 1);
    if (flat) {
      if (vol !== state.bookVolume) await selectBookVolume(vol);
      if (0 !== state.bookBook || +r !== state.bookChapter) {
        await selectBookChapter(vol, 0, +r);
      }
      return;
    }
    // 跨辑时先切辑（selectBookVolume 重渲染停靠列，同 openBookChapter 内部链路），再切章
    if (vol !== state.bookVolume) await selectBookVolume(vol);
    if (left !== state.bookBook || +r !== state.bookChapter) {
      await selectBookChapter(vol, left, +r);
    }
  } else if (mod === 'morning') {
    await openMorningArticle(vol, +r);
  } else if (mod === 'audio') {
    // r = 讲次号；left = 左栏选中的合集（点右栏时左栏=目标合集，见 dwBody 的 data-ac 分支）
    if (left !== state.audioColl) await selectAudioCollection(left);
    if (state.audioLecture !== +r) await selectAudioLecture(+r);
  }
}

/* ── 抽屉键盘可达（2026-11-09 评审 S4）──
   原实现只有 click 委托：书卷/章、篇目、书/章、期/篇共 89 个条目 tabIndex 全为 -1，
   抽屉里唯一能 Tab 到的是搜索框；而 1200–1399 与移动端这一整段只能靠抽屉导航（停靠列已退回浮层）。
   做法 = roving tabindex：每列只留一个可 Tab 项（当前项，无当前项则首项），列内 ↑↓ 移动、
   ←→ 跨栏、Home/End 到首尾，Enter/Space 激活（走一次 click，与鼠标同一路径）。
   条目由 renderDrawerBrowse / renderDrawerHistory / renderDrawerSearch 三处模板拼出、
   且 await 后还会重渲染，故用 MutationObserver 统一补属性，避免每个 return 前各加一次调用。 */
const DW_ITEM_SEL = '.dw-item, .dw-hist-item';
const DW_NAV_SEL = '.dw-item, .dw-hist-item, [data-seg], [data-t], [data-vol]';
function dwNavItems(list) {
  return [...list.children].filter(el => el.matches(DW_NAV_SEL));
}
function enhanceDrawerA11y() {
  const dw = $('navDrawer');
  if (!dw || dw.hidden) return;
  // 双栏列表：每列一个 Tab 站（.cur 优先）
  dw.querySelectorAll('#dwBody .dw-col, #dwBody .dw-hist-list, #dwSearchResults').forEach((list) => {
    const items = dwNavItems(list);
    if (!items.length) return;
    const ci = items.findIndex(el => el.classList.contains('cur'));
    items.forEach((el, i) => {
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', i === (ci >= 0 ? ci : 0) ? '0' : '-1');
    });
  });
  // 分段、底部切换、历史段「清空」：项数少，全部进 Tab 序列
  dw.querySelectorAll('#dwSeg > div, #dwFoot .dw-foot-seg > div, #dwBody .dw-clear-btn').forEach((el) => {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
  });
}
function dwRoveTo(el) {
  const list = el.parentElement;
  if (!list) return;
  dwNavItems(list).forEach((c) => c.setAttribute('tabindex', c === el ? '0' : '-1'));
}
function drawerNavKeydown(e) {
  const el = e.target.closest && e.target.closest(DW_NAV_SEL);
  if (!el || !$('navDrawer').contains(el)) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
    e.preventDefault();
    el.click();
    return;
  }
  const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp';
  const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  const jump = e.key === 'Home' || e.key === 'End';
  if (!vertical && !horizontal && !jump) return;
  e.preventDefault();
  let next = null;
  if (vertical || jump) {
    const items = dwNavItems(el.parentElement);
    if (!items.length) return;
    if (jump) next = e.key === 'Home' ? items[0] : items[items.length - 1];
    else {
      const i = items.indexOf(el);
      next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    }
  } else {
    // ←→ 跨栏：只对双栏主从有意义（单列列表 / 分段条忽略）
    const col = el.closest('.dw-col');
    if (!col) return;
    const sib = e.key === 'ArrowRight' ? col.nextElementSibling : col.previousElementSibling;
    if (!sib || !sib.classList.contains('dw-col')) return;
    next = dwNavItems(sib)[0] || null;
  }
  if (!next) return;
  dwRoveTo(next);
  next.focus();
  if (next.scrollIntoView) next.scrollIntoView({ block: 'nearest' });
}

function bindDrawerEvents() {
  $('drawerOverlay').addEventListener('click', closeNavDrawer);
  // 键盘：↑↓/Home/End 在列内移动，←→ 跨栏，Enter/Space 激活（评审 S4）
  const dwRoot = $('navDrawer');
  dwRoot.addEventListener('keydown', drawerNavKeydown);
  dwRoot.addEventListener('focusin', (e) => {
    const t = e.target.closest && e.target.closest(DW_ITEM_SEL);
    if (t) dwRoveTo(t);
  });
  // 三处模板渲染 + await 后重渲染统一补 role/tabindex（属性写入不触发 childList，不会自激）
  const mo = new MutationObserver(() => enhanceDrawerA11y());
  ['dwBody', 'dwSeg', 'dwFoot', 'dwSearchResults'].forEach((id) => {
    const el = $(id);
    if (el) mo.observe(el, { childList: true, subtree: true });
  });
  // 视口跨界停靠阈值（<1400 ↔ ≥1400）时重估停靠态：跨 900 不再需要重估，
  // 901–1199 与移动端同为浮层（抽屉常显与否只由 DRAWER_DOCK_MIN 决定）
  let lastWide = drawerWide();
  window.addEventListener('resize', () => {
    const wide = drawerWide();
    if (wide === lastWide) return;
    lastWide = wide;
    if (state.screen === 'work') applyDrawerDock();
  });
  // Esc 关闭浮层抽屉（2026-10-30 S5）：停靠态不响应，与点遮罩一致；
  // 弹窗栈在上（清空历史确认框等）时让给弹窗，别关掉抽屉却留个确认框在屏上；
  // 搜索框内先清检索词（业界惯例），再按一次才关抽屉
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (typeof Guide !== 'undefined' && Guide.isActive()) return;   // 引导层自己处理 Esc（capture 阶段已 stopPropagation）
    const dw = $('navDrawer');
    if (dw.hidden || !dw.classList.contains('open') || isDocked()) return;
    if (!$('popup').hidden) return;
    const si = $('dwSearchInput');
    if (document.activeElement === si && si.value) {
      si.value = ''; dwState.query = '';
      renderDrawerSearch(state.activeModule);
      return;
    }
    closeNavDrawer();
  });
  // 模块级搜索：输入即搜（seq 竞态守卫在 renderDrawerSearch），取消清空
  $('dwSearchInput').addEventListener('input', () => {
    dwState.query = $('dwSearchInput').value;
    renderDrawerSearch(state.activeModule);
  });
  $('dwSearchCancel').addEventListener('click', () => {
    dwState.query = '';
    $('dwSearchInput').value = '';
    renderDrawerSearch(state.activeModule);
    $('dwSearchInput').focus();
  });
  $('dwSearchResults').addEventListener('click', (e) => {
    const it = e.target.closest('[data-sr]');
    if (it) jumpDrawerSearchResult(it);
  });
  // Segment：浏览 | 历史
  $('dwSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg]');
    if (!b || b.dataset.seg === dwState.seg) return;
    dwState.seg = b.dataset.seg;
    renderDrawer();
  });
  // 底部固定切换：bible 旧约/新约、books 辑切换
  $('dwFoot').addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]');
    if (t) { dwState.testament = t.dataset.t; renderDrawer(false); return; }   // sync=false：保留抽屉内浏览态（同辑切换）
    const v = e.target.closest('[data-vol]');
    if (v) { dwState.vol = +v.dataset.vol; dwState.left = 0; renderDrawer(false); return; }   // sync=false：保留抽屉内浏览态
  });
  // 双栏主从：左栏项=刷新右栏；右栏项=跳转；历史段清空
  $('dwBody').addEventListener('click', (e) => {
    if (e.target.closest('[data-clear]')) {
      const mod = state.activeModule;
      confirmDialog('清空历史', '确定清空「' + (HISTORY_LABELS[mod] || '当前模块') + '」阅读历史？', () => {
        save(LS_HISTORY, load(LS_HISTORY, []).filter(h => h.module !== mod));
        renderDrawer();
        renderHomeHistory();
      });
      return;
    }
    const h = e.target.closest('.dw-hist-item');
    if (h) { jumpHistory(findHistoryEntry(h.dataset.histKey)); return; }
    const ac = e.target.closest('.dw-item[data-ac]');
    if (ac) {                       // 听书：左栏点合集 = 只刷右栏（与其它模块左栏一致）
      const id = ac.dataset.ac;
      dwState.left = id;
      // 目标合集的分组可能与当前不同（组名/组数都随合集走）：先等它的数据，
      // 当前 testament 不在其 groups 内就回落到首组，再整抽屉重画（含底部条）。
      (async () => {
        const d = await ensureAudioCollection(id);
        const gs = (d && d.groups) || [];
        if (gs.length && !gs.some(g => g.id === dwState.testament)) dwState.testament = gs[0].id;
        renderDrawer(false);        // sync=false：保留左栏选中（不被同步回正在播放的合集）
      })();
      return;
    }
    const fv = e.target.closest('.dw-item[data-vol]');
    if (fv && state.activeModule === 'books') {
      dwState.vol = +fv.dataset.vol;
      renderDrawerBrowse(state.activeModule);
      return;
    }
    const l = e.target.closest('.dw-item[data-l]');
    if (l) {
      if (state.activeModule === 'morning') dwState.vol = l.dataset.l;
      else dwState.left = +l.dataset.l;
      renderDrawerBrowse(state.activeModule);
      return;
    }
    const r = e.target.closest('.dw-item[data-r]');
    if (r) jumpDrawerBrowse(state.activeModule, r.dataset.r);
  });
}

/* ============ 标注 ============ */
let pendingRange = null;
let editingAnnId = null;

function bindEvents() {  // 首页：合集块点击 + 顶部搜索 + ⌂ 回首页
  bindHomeEvents();
  bindOfflinePageEvents();
  bindReadingProgress();
  bindScrollRemember();
  bindDrawerEvents();
  bindAudioEvents();
  bindAudioNative();
  // 隐藏/显示注号
  $('hideMarksBtn').addEventListener('click', () => {
    state.hideMarks = !state.hideMarks;
    applyHideMarks();
    save(LS_HIDE_MARKS, state.hideMarks);
  });
  // 菜单 ☰：宽屏工作区=停靠列收起/展开（全模块统一）；窄屏=浮层导航抽屉
  $('menuBtn').addEventListener('click', () => {
    if (state.screen === 'home' || state.screen === 'bookhub' || state.screen === 'offline') return;   // 首页/合集层/离线页隐藏 ☰（CSS 双保险）
    if (drawerWide() && state.screen === 'work') {
      const mod = READER_MODULES[state.activeModule];
      if (mod && mod.onMenu) mod.onMenu();
      return;
    }
    // 非移动端（含 901–1199、以及宽屏下的专题页）：浮层（notes 桌面工作区用自身左栏，openNavDrawer 内已早退）
    if (!isMobile()) { openNavDrawer(); return; }
    // 移动端：读经研读视图仅生命读经 tab 提供篇目/纲目导航（notes 走统一抽屉，见 openNavDrawer）
    if (state.activeModule === 'bible' && document.body.classList.contains('mobile-study')) {
      if (state.activeTab === 'lifereading') openLrNavSheet();
      return;
    }
    openNavDrawer();
  });
  // crumb 标题点击：桌面=收起时展开停靠列（已展开 no-op），移动端=浮层抽屉
  // 长按标题 = 分享当前位置（反馈 #34）：长按已触发时吞掉这次 click，否则会同时开抽屉
  document.querySelector('.crumb').addEventListener('click', (e) => {
    // 长按触发分享后紧跟的那一次 click 吞掉；超过 900ms 的陈旧标记不算
    if (_sharePressFired && Date.now() - _sharePressAt < 900) { _sharePressFired = false; return; }
    _sharePressFired = false;
    if (state.screen === 'home') return;
    if (e.target.closest('button')) return;   // 不拦截 crumb 内按钮（翻页按钮）
    const mod = READER_MODULES[state.activeModule];
    if (mod && mod.onCrumbClick) mod.onCrumbClick();
  });
  bindCrumbLongPress();
  // 视图模式：双页 → 上下 → 全屏 循环
  $('viewModeBtn').addEventListener('click', () => {
    state.studyFull = false;
    const order = ['default', 'stacked', 'full'];
    const i = order.indexOf(state.viewMode);
    state.viewMode = order[(i + 1) % order.length];
    applyLayout();
    save(LS_VIEW_MODE, state.viewMode);
  });
  // 研读面板全屏
  $('studyFullBtn').addEventListener('click', () => {
    state.studyFull = !state.studyFull;
    applyLayout();
    renderStudy(); // 重新渲染，让纲目索引出现/消失
  });
  // 反馈弹窗（顶栏按钮全模块可见，首页也走顶栏入口）
  $('feedbackBtn').addEventListener('click', () => openFeedbackModal());
  // 移动端模式切换 pill（读经/研读，替代原底部导航按钮）
  document.querySelectorAll('#modePill .mode-pill-btn').forEach(b => {
    b.addEventListener('click', () => setMobileView(b.dataset.view));
  });
  $('settingsBtn').addEventListener('click', openSettingsModal);
  // 排版面板（Aa）：字号 / 行距，滑杆即时生效（style.css 消费 --reading-scale / --reading-lh）
  $('typographyBtn').addEventListener('click', () => {
    if ($('typoModal').hidden) openTypoModal(); else closeTypoModal();
  });
  $('typoClose').addEventListener('click', closeTypoModal);
  $('typoModal').addEventListener('click', (e) => { if (e.target === $('typoModal')) closeTypoModal(); });
  $('fsRange').addEventListener('input', (e) => setTypography({ scale: +e.target.value / 100 }));
  $('lhRange').addEventListener('input', (e) => setTypography({ lh: +e.target.value / 100 }));
  $('fontSans').addEventListener('click', () => setTypography({ font: 'sans' }));
  $('fontSerif').addEventListener('click', () => setTypography({ font: 'serif' }));
  $('fsMinus').addEventListener('click', () => stepTypography('scale', -TYPO_STEP));
  $('fsPlus').addEventListener('click', () => stepTypography('scale', TYPO_STEP));
  $('lhMinus').addEventListener('click', () => stepTypography('lh', -TYPO_STEP));
  $('lhPlus').addEventListener('click', () => stepTypography('lh', TYPO_STEP));
  $('typoReset').addEventListener('click', resetTypography);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('typoModal').hidden) closeTypoModal();
  });
  document.addEventListener('click', onSettingsRow);
  // 调试模式开关：设置弹窗底部版本号 3 秒内连点 5 次
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#setAbout')) return;
    _dbgClicks++;
    clearTimeout(_dbgClickTimer);
    _dbgClickTimer = setTimeout(() => { _dbgClicks = 0; }, 3000);
    if (_dbgClicks >= 5) { _dbgClicks = 0; toggleDebugMode(); }
  });
  // 检查更新弹窗
  $('updateCancel').addEventListener('click', closeUpdateModal);
  $('updateAction').addEventListener('click', startUpdateDownload);
  $('updateHelp').addEventListener('click', () => { closeUpdateModal(); openHelpPopup(); });
  // 研读面板拖拽调宽
  bindResize();
  // 研读 tab（常规点击我的笔记 → 当前章聚合模式）
  document.querySelectorAll('.study-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      state.activeTab = tab.dataset.tab;
      document.querySelectorAll('.study-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderStudy();
    });
  });
  // 选区标注：桌面 mouseup + 移动端 touchend + selectionchange 兜底（防抖）
  document.addEventListener('mouseup', handleSelection);
  document.addEventListener('touchend', handleSelection);
  let _selTimer = null;
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    clearTimeout(_selTimer);
    _selTimer = setTimeout(handleSelection, 180);
  });
  document.addEventListener('mousedown', (e) => {
    const tool = $('floatTool');
    if (!tool.hidden && !tool.contains(e.target)) hideFloatTool();
    const mk = $('markTool');
    if (!mk.hidden && !mk.contains(e.target)) hideMarkTool();
  });
  document.addEventListener('touchstart', (e) => {
    const tool = $('floatTool');
    if (!tool.hidden && !tool.contains(e.target)) hideFloatTool();
    const mk = $('markTool');
    if (!mk.hidden && !mk.contains(e.target)) hideMarkTool();
  }, { passive: true });
  // 滚动/键盘关闭菜单（移植晨读 §9）
  window.addEventListener('scroll', () => { hideFloatTool(); hideMarkTool(); }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (typeof Guide !== 'undefined' && Guide.isActive()) return;   // 引导层自己处理 Esc
      hideFloatTool(); hideMarkTool(); cancelNoteEditor();
    }
  });
  // 笔记编辑器
  $('noteSave').addEventListener('click', saveNoteEditor);
  $('noteCancel').addEventListener('click', cancelNoteEditor);
  // 笔记管理移动端：全屏编辑面板的返回条
  $('notesBackBtn').addEventListener('click', closeNotesEditor);
  $('noteModal').addEventListener('mousedown', (e) => { if (e.target === $('noteModal')) cancelNoteEditor(); });
  // 弹窗关闭
  $('popupBack').addEventListener('click', closePopup);
  $('popupClose').addEventListener('click', closePopup);
  $('overlay').addEventListener('click', closePopupAll);
  $('popup').addEventListener('keydown', (e) => {
    const popup = $('popup');
    if (e.key === 'Escape') {
      e.preventDefault();
      closePopup();
      return;
    }
    const row = e.target.closest && e.target.closest('.settings-row[role="button"]');
    if (row && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
      e.preventDefault();
      row.click();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = popupFocusable();
    if (!items.length) { e.preventDefault(); popup.focus(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });
  // 注脚/串珠点击（事件委托）
  document.addEventListener('click', onContentClick);
  // 路由：浏览器/系统前进后退、手动改 hash（我们自己的写入走 pushState/replaceState，不触发这两个事件）
  window.addEventListener('popstate', onUrlChange);
  window.addEventListener('hashchange', onUrlChange);
  // 移动端滑动翻页（正文横扫切章/篇）
  bindSwipeNav();
  bindKeyNav();   // PC 端 ←/→ 切上下章（反馈 #33）
}

// 从注号上标定位其所在节的 key（经文区域内上标无 data-key，需自行反推）
function verseKeyFromSup(sup) {
  const vtext = sup.closest('.vtext');
  if (!vtext) return null;
  const verseNum = vtext.dataset.verse.replace(/[上中下]/g, '');
  const half = vtext.dataset.verse.match(/[上中下]/)?.[0] || '';
  return `${state.currentBook.acronym}${state.currentChapter}:${verseNum}${half}`;
}

function onContentClick(e) {
  const fn = e.target.closest('sup.fn-ref');
  if (fn) {
    e.stopPropagation();
    showFootnotePopup(fn.dataset.fn, fn.dataset.key || verseKeyFromSup(fn));
    return;
  }
  const xr = e.target.closest('sup.xref-ref');
  if (xr) {
    e.stopPropagation();
    showXrefPopup(xr.dataset.xref, xr.dataset.key || verseKeyFromSup(xr));
    return;
  }
  const ref = e.target.closest('span.ref-link');
  if (ref) {
    e.stopPropagation();
    // 专题里点的引用多一个「打开出处」（去读经模块该节），与生命读经/书报正文里点引用的意图一致
    showRefsPopup('引用经文', ref.dataset.refs, state.screen === 'topic');
    return;
  }
  const per = e.target.closest('span.person-link');
  if (per) {
    e.stopPropagation();
    showPersonPopup(per.dataset.person);
    return;
  }
  const mark = e.target.closest('mark[data-ann-id]');
  if (mark) {
    e.stopPropagation();
    showMarkTool(mark, mark.dataset.annId);
    return;
  }
}

function handleSelection(e) {
  // 点按浮动工具栏按钮引发的 mouseup/touchend 不重建工具栏：按钮在 mousedown/touchstart
  // 里已处理并隐藏工具栏，此时选区仍在，不拦截会把工具栏再次拉起（复制后「关了又弹回」）
  if (e && e.target && e.target.closest && e.target.closest('#floatTool')) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) { hideFloatTool(); return; }
  const range = sel.getRangeAt(0);
  const ctx = findAnnotatable(range.startContainer);
  if (!ctx || !findAnnotatable(range.endContainer) || findAnnotatable(range.endContainer).el !== ctx.el) {
    hideFloatTool(); return;
  }
  const start = plainOffset(ctx.el, range.startContainer, range.startOffset);
  const end = plainOffset(ctx.el, range.endContainer, range.endOffset);
  if (end <= start) { hideFloatTool(); return; }
  // plain 必须与渲染端偏移坐标系一致：
  // 经文用 vtext.dataset.plain（已去除 {N}/[a] 标记），生命读经用源 content（含换行）
  let plain;
  if (ctx.context.type === 'verse') {
    plain = ctx.el.dataset.plain;
  } else if (ctx.context.type === 'lr') {
    // 模块感知：优先按标注所属卷（data-book）查缓存，独立阅读器模块与研读列都能取到源文本
    const bookIdx = ctx.context.book !== undefined ? ctx.context.book : state.currentBook.index;
    const vol = state.lrVolumes[bookIdx] || state.lifereading;
    const art = ((vol || {}).articles || []).find(a => a.id === ctx.context.articleId);
    plain = art ? (art.content || '') : ctx.el.textContent;
  } else if (ctx.context.type === 'book') {
    const vols = state.bookVolumes[ctx.context.series] || {};
    const vol = vols[ctx.context.volume];
    const book = vol && vol.books[ctx.context.book];
    const ch = book && book.chapters[ctx.context.chapter];
    plain = ch ? (ch.content || '') : ctx.el.textContent;
  } else if (ctx.context.type === 'morning') {
    const data = state.morningData[ctx.context.period];
    const ch = data && data.chapters.find(c => c.number === ctx.context.chapterId);
    plain = ch ? (ch.content || '') : ctx.el.textContent;
  } else if (ctx.context.type === 'topic') {
    // 专题：plain = data/topics 里这一篇的源 text（与 renderLrContent 的 data-base 同坐标系，含换行）
    const entry = topicPageEntry(ctx.context);
    plain = entry ? (entry.text || '') : ctx.el.textContent;
  }
  // 文本快照 + 上下文（TextQuoteSelector 自愈锚点）：快照取自 plain 而非 range.toString()，
  // 保证与渲染切片坐标系严格一致（跨注脚上标的选区也不会混入标记字符）
  const ctxText = extractContext(plain, start, end);
  pendingRange = {
    start, end, plain,
    text: plain.slice(start, end),
    prefix: ctxText.prefix,
    suffix: ctxText.suffix,
    ...ctx.context,
  };
  showFloatTool(range.getBoundingClientRect());
}

function findAnnotatable(node) {
  let el = node.nodeType === 1 ? node : node.parentElement;
  while (el) {
    if (el.classList) {
      if (el.classList.contains('vtext')) {
        return {
          el,
          context: {
            type: 'verse',
            verse: +el.dataset.verse.replace(/[上中下]/g, ''),
            half: el.dataset.verse.match(/[上中下]/)?.[0] || '',
          },
        };
      }
      if (el.classList.contains('lr-content')) {
        // data-article 守卫：排除注解容器（renderFootnotes 误用同 class，无 data-article → 不可标注）
        if (el.dataset.article === undefined) {
          // 专题页容器（topics）：同走 lr-content 排版通道，靠 data-topic-page 识别
          if (el.dataset.topicPage !== undefined) {
            return {
              el,
              context: {
                type: 'topic',
                page: el.dataset.topicPage,
                topic: el.dataset.topic || '',
                book: el.dataset.book !== undefined ? +el.dataset.book : undefined,
              },
            };
          }
          el = el.parentElement; continue;
        }
        return {
          el,
          context: {
            type: 'lr',
            articleId: +el.dataset.article,
            book: el.dataset.book !== undefined ? +el.dataset.book : undefined,
          },
        };
      }
      if (el.classList.contains('book-content')) {
        // data-chapter 守卫：无则不可标注（防误识别）
        if (el.dataset.chapter === undefined) { el = el.parentElement; continue; }
        return {
          el,
          context: {
            type: 'book',
            series: el.dataset.series,
            volume: +el.dataset.volume,
            book: +el.dataset.book,
            chapter: +el.dataset.chapter,
          },
        };
      }
      if (el.classList.contains('morning-content')) {
        // data-chapter 守卫：无则不可标注
        if (el.dataset.chapter === undefined) { el = el.parentElement; continue; }
        return {
          el,
          context: { type: 'morning', period: el.dataset.period, chapterId: +el.dataset.chapter },
        };
      }
    }
    el = el.parentElement;
  }
  return null;
}

function plainOffset(root, node, offset) {
  let count = 0, done = false;
  // 行内累加（不含行间换行）
  function walkInner(el) {
    for (const child of el.childNodes) {
      if (done) return;
      if (child === node && child.nodeType === 3) { count += offset; done = true; return; }
      if (child.nodeType === 3) count += child.textContent.length;
      else if (child.nodeType === 1 && child.tagName !== 'SUP') walkInner(child);
    }
  }
  // 生命读经/书报/晨兴：行 div 带 data-base（该行在源 content 的偏移，含空行），
  // 选区偏移 = 行基址 + 行内偏移，与渲染 baseOffset / 自愈 plain 同一坐标系
  if (root.classList.contains('lr-content') || root.classList.contains('book-content') || root.classList.contains('morning-content')) {
    let div = node.nodeType === 3 ? node.parentElement : node;
    while (div && div.parentElement !== root) div = div.parentElement;
    if (div && div.parentElement === root && div.dataset.base !== undefined) {
      const base = +div.dataset.base;
      walkInner(div);
      return done ? base + count : base;
    }
  }
  const isBlock = (el) => el.nodeType === 1 &&
    (el.classList.contains('lr-head') || el.classList.contains('lr-para') ||
     el.classList.contains('bk-para') || el.classList.contains('bk-head') ||
     el.classList.contains('morning-para') || el.classList.contains('morning-head'));
  let first = true;
  for (const child of root.childNodes) {
    if (done) break;
    if (!first && isBlock(child)) count += 1; // 行（div）之间补一个换行，与渲染端 baseOffset 对齐
    first = false;
    if (child === node && child.nodeType === 3) { count += offset; done = true; break; }
    if (child.nodeType === 3) count += child.textContent.length;
    else if (child.nodeType === 1 && child.tagName !== 'SUP') walkInner(child);
  }
  return count;
}

/* ── 标注自愈（TextQuoteSelector，移植自晨读 app highlight.js）──
   保存时记录选中文本快照 + 前后各 25 字上下文；渲染时校验偏移，
   失效则按文本匹配 + 上下文打分重新定位并写回，正文变动后标注不漂移 */
function extractContext(plain, start, end, win) {
  win = win || 25;
  return {
    prefix: plain.slice(Math.max(0, start - win), start),
    suffix: plain.slice(end, Math.min(plain.length, end + win)),
  };
}
// 右对齐比对（prefix：保存的与实际的从右往左比）
function overlapRight(saved, actual) {
  let i = saved.length - 1, j = actual.length - 1, count = 0;
  while (i >= 0 && j >= 0 && saved[i] === actual[j]) { i--; j--; count++; }
  return count;
}
// 左对齐比对（suffix：保存的与实际的从左往右比）
function overlapLeft(saved, actual) {
  let i = 0, count = 0;
  while (i < saved.length && i < actual.length && saved[i] === actual[i]) { i++; count++; }
  return count;
}
// 校验并修复一批标注的偏移（plain 为标注所在内容的纯文本，含换行），返回是否发生修复
function healAnnotations(anns, plain) {
  let changed = false;
  for (const a of anns) {
    if (!a.text) continue; // 旧数据无文本快照，无法自愈
    if (plain.slice(a.start, a.end) === a.text) continue; // 偏移仍正确
    // 偏移失效：收集文本所有出现位置
    const candidates = [];
    let from = 0;
    for (;;) {
      const pos = plain.indexOf(a.text, from);
      if (pos < 0) break;
      candidates.push(pos);
      from = pos + 1;
    }
    if (!candidates.length) continue; // 文本已不存在，放弃
    let bestPos = -1;
    if (a.prefix !== undefined && a.suffix !== undefined) {
      // 优先用 prefix/suffix 打分（TextQuoteSelector）；同分取离原偏移最近
      let bestScore = -1;
      for (const pos of candidates) {
        const ce = pos + a.text.length;
        const actualPrefix = plain.slice(Math.max(0, pos - 25), pos);
        const actualSuffix = plain.slice(ce, Math.min(plain.length, ce + 25));
        const score = overlapRight(a.prefix || '', actualPrefix) + overlapLeft(a.suffix || '', actualSuffix);
        if (score > bestScore ||
            (score === bestScore && Math.abs(pos - a.start) < Math.abs(bestPos - a.start))) {
          bestScore = score; bestPos = pos;
        }
      }
    } else {
      // 无上下文字段：退化为离原偏移最近
      let bestDist = Infinity;
      for (const pos of candidates) {
        const dist = Math.abs(pos - a.start);
        if (dist < bestDist) { bestDist = dist; bestPos = pos; }
      }
    }
    a.start = bestPos;
    a.end = bestPos + a.text.length;
    const ctx = extractContext(plain, a.start, a.end);
    a.prefix = ctx.prefix;
    a.suffix = ctx.suffix;
    changed = true;
  }
  return changed;
}

// 工具栏按钮按下：桌面 mousedown + 移动端 touchstart（都 preventDefault 防选区塌掉）
function bindPress(el, fn) {
  el.addEventListener('mousedown', (e) => { e.preventDefault(); fn(); });
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(); }, { passive: false });
}

/* 菜单定位（移植晨读 §9.2/9.3/9.4）：
   fixed 定位；先移出视口再显示（防 Android 首帧定位到文档末尾导致页面滚到底）；
   用 visualViewport（软键盘弹出时 innerHeight 不准）；优先放选区下方避开系统复制菜单，
   空间不足放上方并跳过系统菜单区域（GAP_BELOW=88 / GAP_ABOVE=78）；边缘 clamp */
function positionMenuByRect(menu, rect) {
  menu.style.position = 'fixed';
  menu.style.transform = 'none';
  menu.style.top = '-9999px';
  menu.style.left = '-9999px';
  menu.style.display = '';   // 显示由 CSS + hidden 属性控制，不写内联 display（否则会压过 [hidden]）
  menu.style.opacity = '0';
  requestAnimationFrame(() => {
    const vvp = window.visualViewport;
    const vpH = vvp ? vvp.height : window.innerHeight;
    const vpW = vvp ? vvp.width : window.innerWidth;
    const GAP_BELOW = 88, GAP_ABOVE = 78;
    const belowAvail = vpH - rect.bottom - GAP_BELOW;
    const aboveAvail = rect.top - GAP_ABOVE;
    let viewTop;
    if (belowAvail >= menu.offsetHeight || belowAvail >= aboveAvail) {
      viewTop = rect.bottom + GAP_BELOW;
    } else {
      viewTop = rect.top - menu.offsetHeight - GAP_ABOVE;
    }
    viewTop = Math.max(GAP_BELOW, Math.min(viewTop, vpH - menu.offsetHeight - 10));
    const left = rect.left + rect.width / 2 - menu.offsetWidth / 2;
    menu.style.left = Math.max(10, Math.min(left, vpW - menu.offsetWidth - 10)) + 'px';
    menu.style.top = viewTop + 'px';
    menu.style.opacity = '1';
  });
}

// 页面滚动锁（弹框/编辑器打开时防穿透），计数式支持嵌套
let _scrollLockCount = 0;
function lockScroll(on) {
  _scrollLockCount = Math.max(0, _scrollLockCount + (on ? 1 : -1));
  document.body.classList.toggle('scroll-locked', _scrollLockCount > 0);
}

function showFloatTool(rect) {
  const tool = $('floatTool');
  tool.hidden = false;
  tool.innerHTML = '';
  // 选中预览（评审 F8）：工具条可能盖住选区，首行回显选中文本
  const selText = (selectedPlainText() || '').trim();
  if (selText) {
    const pv = document.createElement('div');
    pv.className = 'ft-preview';
    pv.textContent = `「${selText.slice(0, 24)}${selText.length > 24 ? '…' : ''}」`;
    tool.appendChild(pv);
  }
  // 5 色（最近使用的颜色排首位并加环，评审 F8）
  const lastMark = localStorage.getItem(LS_LAST_MARK);
  [...COLORS].sort((x, y) => (y.id === lastMark) - (x.id === lastMark)).forEach(c => {
    const sw = document.createElement('div');
    sw.className = `sw ${c.id}${c.id === lastMark ? ' active' : ''}`;
    sw.title = `${c.name}：${c.desc}`;
    bindPress(sw, () => applyColor(c.id));
    tool.appendChild(sw);
  });
  // 动作区（2026-12-23 改版）：图标+文字双通道、等宽触控区；撤掉「引用到笔记」
  // 保留 quoteToNotes() 函数本身（出处契约测试直接调用），仅移除工具栏入口。
  // 反馈为一级红色入口：选中文字直接报内容错误，自动带定位与原文。
  const acts = document.createElement('div');
  acts.className = 'ft-actions';
  const sep = document.createElement('div');
  sep.className = 'tool-sep';
  acts.appendChild(sep);
  const FT_ICONS = {
    underline: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M4 21h16"/></svg>',
    note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z"/><path d="M8 9h8M8 13h5"/></svg>',
    report: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>',
  };
  const addAct = (label, icon, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = 'tool-btn' + (cls ? ' ' + cls : '');
    b.innerHTML = FT_ICONS[icon] + `<span>${label}</span>`;
    bindPress(b, fn);
    acts.appendChild(b);
  };
  addAct('下划线', 'underline', applyUnderline);
  addAct('加笔记', 'note', addNote);
  addAct('反馈', 'report', openSelectionFeedback, 'ft-report');
  // 复制纯文本（自动过滤注号）
  addAct('复制', 'copy', copyPlainText);
  tool.appendChild(acts);
  positionMenuByRect(tool, rect);
}

function selectedPlainText() {
  const r = pendingRange;
  if (!r) return '';
  return (r.plain || '').slice(r.start, r.end);
}

// 选中文本的出处文案（反馈 #21）：跨模块完整出处「<作品> <定位> · <模块>」，
// 「复制」（尾注式）与「引用到笔记」（括号式）共用。
// 注意：不能再把非 verse 一律标成「生命读经 第N篇」——书报/听抄会标错（原 selectedCitation 的 bug）
// withModule：复制到剪贴板时带「· 模块」（脱离 App 上下文后仍可辨识来源）；
// 「引用到笔记」落在本模块笔记内、上下文自明，传 false 免冗余
const CITATION_MODULE = { verse: '读经', lr: '生命读经', book: '书报', morning: '听抄', topic: '专题' };
function selectionCitation(r, withModule = true) {
  if (!r) return '';
  let work = '', loc = '';
  if (r.type === 'verse') {
    work = (state.currentBook && state.currentBook.name) || '';
    loc = `${state.currentChapter}:${r.verse}${r.half || ''}`;
  } else if (r.type === 'lr') {
    const bookIdx = r.book !== undefined ? r.book : state.lrBookIndex;
    const vol = state.lrVolumes[bookIdx] || state.lifereading || {};
    const art = (vol.articles || []).find((a) => a.id === r.articleId);
    work = `${(vol.name || bookName(bookIdx))}·生命读经`;
    loc = art ? dwArtLabel(art.title) : `第${r.articleId}篇`;
  } else if (r.type === 'book') {
    const meta = state.bookMeta || {};
    const vol = (meta.volumes || [])[r.volume - 1] || {};
    const bk = (vol.books || [])[r.book] || {};
    const ct = (bk.chapters || [])[r.chapter];
    work = bookWorkTitle(meta.name, vol.title, bk.title, '·');
    loc = ct ? String(typeof ct === 'string' ? ct : ct.title) : `第${r.chapter + 1}章`;
  } else if (r.type === 'morning') {
    const t = state.morningIndex && state.morningIndex.trainings.find((x) => x.id === r.period);
    const data = state.morningData[r.period];
    const ch = data && (data.chapters || []).find((c) => c.number === r.chapterId);
    work = (t && (t.title || t.season)) || r.period;
    loc = `第${r.chapterId}篇${ch && ch.title ? ' ' + ch.title : ''}`;
  } else if (r.type === 'topic') {
    // 专题：<专题名> · <书卷> <篇名>（带模块后缀时再加 · 专题）
    const topicId = r.topic || state.topicId;
    const topic = TOPICS[topicId];
    const page = String(r.page || '');
    const b = topicBookOf(topicId, r.book);
    work = [topic ? topic.title : topicId, b ? b.name : ''].filter(Boolean).join(' · ');
    const entry = topicPageEntry(r);
    loc = entry ? entry.title : (page.match(/#(\d+)#/) ? `第${page.match(/#(\d+)#/)[1]}屏` : '');
  }
  const mod = withModule ? CITATION_MODULE[r.type] : '';
  return [work, loc].filter(Boolean).join(' ').trim() + (mod ? ` · ${mod}` : '');
}

// 专题辅助（引用出处/笔记归组/$归组）：page 键 = "{topic}:{卷}#{屏}#{条目}"
function topicPageParts(page) {
  const m = String(page || '').match(/^([^:]+):(\d+)#(\d+)#(\d+)$/);
  return m ? { topic: m[1], book: +m[2], screen: +m[3], idx: +m[4] } : null;
}
function topicBookOf(topicId, book) {
  const d = state.topicData[topicId];
  return d ? (d.books || []).find(x => x.book === book) : null;
}
function topicPageEntry(a) {
  const p = topicPageParts(a.page);
  if (!p) return null;
  const b = topicBookOf(a.topic || p.topic, a.book || p.book);
  const ch = b && (b.chapters || []).find(c => c.n === p.screen);
  return ch ? (ch.reads || [])[p.idx] || null : null;
}

function copyPlainText() {
  const text = selectedPlainText();
  if (!text) return;
  const cit = selectionCitation(pendingRange);
  const payload = cit ? `${text}\n—— ${cit}` : text;   // 尾注式：正文 + 出处另起一行
  const done = () => showToast('已复制，含出处');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(payload).then(done, () => { fallbackCopy(payload); done(); });
  } else {
    fallbackCopy(payload);
    done();
  }
  hideFloatTool();
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  ta.remove();
}

function quoteToNotes() {
  const text = selectedPlainText();
  if (!text) return;
  const key = `${state.currentBook.index}:${state.currentChapter}`;
  const citation = selectionCitation(pendingRange, false);
  const line = `「${text}」（${citation}）`;
  const prev = state.chapterNotes[key] || '';
  state.chapterNotes[key] = prev ? prev + '\n' + line : line;
  save(LS_CHAPTER_NOTES, state.chapterNotes);
  // 切到我的笔记并刷新
  state.activeTab = 'mynotes';
  document.querySelectorAll('.study-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'mynotes'));
  renderStudy();
  hideFloatTool();
}

function hideFloatTool() {
  const t = $('floatTool');
  t.hidden = true;
  t.style.removeProperty('display');
  t.style.removeProperty('opacity');
  pendingRange = null; editingAnnId = null;
}

// 从选区构造标注记录（不依赖全局 pendingRange，供编辑器在菜单关闭后创建）
function buildAnnotation(r, partial) {
  let loc = {};
  if (r.type === 'verse') {
    loc = { chapter: state.currentChapter, verse: r.verse, half: r.half };
  } else if (r.type === 'lr') {
    loc = { articleId: r.articleId };
  } else if (r.type === 'book') {
    loc = { series: r.series, volume: r.volume, book: r.book, chapter: r.chapter };
  } else if (r.type === 'morning') {
    loc = { period: r.period, chapterId: r.chapterId };
  } else if (r.type === 'topic') {
    loc = { topic: r.topic, page: r.page };   // 专题：容器键 + 专题 id（书卷存在 book 字段）
  } else if (r.type === 'topic') {
    loc = { topic: r.topic, page: r.page };   // 专题：容器键 + 专题 id（书卷存在 book 字段）
  }
  return {
    id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    // verse：读经模块内书卷恒为当前书卷；lr：必须取选区所属卷（data-book），
    // 生命读经模块浏览的卷 ≠ state.currentBook（读经模块遗留位置），不能用 currentBook.index
    book: r.type === 'verse' ? state.currentBook.index : (r.type === 'lr' || r.type === 'topic' ? r.book : (r.volume || 0)),
    type: r.type,
    start: r.start,
    end: r.end,
    createdAt: Date.now(),
    // TextQuoteSelector 自愈锚点：文本快照 + 前后上下文
    text: r.text || '',
    prefix: r.prefix || '',
    suffix: r.suffix || '',
    ...loc,
    ...partial,
  };
}

function addAnnotation(partial) {
  const r = pendingRange;
  if (!r) return;
  const ann = buildAnnotation(r, partial);
  state.annotations.push(ann);
  save(LS_ANNOTATIONS, state.annotations);
  rerenderAnn(ann);
  hideFloatTool();
}

function applyColor(colorId) {
  try { localStorage.setItem(LS_LAST_MARK, colorId); } catch (e) { /* 忽略 */ } addAnnotation({ colorId, underline: false }); }
function applyUnderline() { addAnnotation({ underline: true, colorId: null }); }

/* 标注变更后的定向重渲染（保留滚动位置） */
function rerenderAnn(ann) {
  // 笔记管理模块内：刷新模块三视图即可（无需渲染经文主区，防止误 renderChapter）
  if (state.activeModule === 'notes') {
    renderNotesTree();
    renderNotesList();
    renderNotesPanel();
    return;
  }
  // 旧版专题标注（1.0.59）：正文已下线，重渲染走通用通道；这里只需避免访问已移除的专题屏
  if (ann.type === 'verse') {
    withScrollPreserved(['#textCol', '#studyBody', '.lr-full-content'], () => {
      renderChapter();
      if (state.activeTab === 'mynotes') renderStudy();
    });
  } else if (ann.type === 'lr') {
    // 生命读经模块内：重渲染 #lrMain + 右栏（笔记 tab 标注汇总同步刷新）；读经模块研读列：重渲染 studyBody
    withScrollPreserved(['#textCol', '#studyBody', '.lr-full-content'], () => {
      if (state.activeModule === 'lifereading') { READER_MODULES.lifereading.renderMain(); READER_MODULES.lifereading.renderSide(); }
      else renderStudy();
    });
  } else if (ann.type === 'book') {
    // 书报模块内标注：重渲染主区保持高亮 + 右栏标注汇总同步刷新。
    // renderMain 是异步（懒加载卷/纲目）：先等主区落定再刷右栏，否则侧栏可能读到旧章数据
    withScrollPreserved(['#textCol'], () => {
      if (state.activeModule === 'books') {
        Promise.resolve(READER_MODULES.books.renderMain()).then(() => READER_MODULES.books.renderSide());
      }
    });
  } else if (ann.type === 'morning') {
    withScrollPreserved(['#textCol'], () => {
      if (state.activeModule === 'morning') { READER_MODULES.morning.renderMain(); READER_MODULES.morning.renderSide(); }
    });
  }
}

/* ============ 笔记编辑器（textarea 模态框，移植晨读 §5.3） ============ */
let noteEditorState = null; // {mode:'create', range} | {mode:'edit', annId}

function openNoteEditor(initial, quote) {
  $('noteTextarea').value = initial || '';
  // 原文引用预览（反馈 #13）：写/改笔记时先展示所标注的原文，再在其下写笔记
  const q = $('noteQuote');
  if (q) {
    if (quote) { q.textContent = quote; q.hidden = false; }
    else q.hidden = true;
  }
  $('noteModal').hidden = false;
  lockScroll(true);
  setTimeout(() => $('noteTextarea').focus(), 100);
}
function closeNoteEditor() {
  $('noteModal').hidden = true;
  lockScroll(false);
}
// 选中文字后点「加笔记」：保存选区引用，打开编辑器（保存时才创建标注）
function addNote() {
  const r = pendingRange;
  if (!r) return;
  noteEditorState = { mode: 'create', range: r };
  hideFloatTool();
  openNoteEditor('', r.text || '');   // 原文引用预览 = 选区文本快照
}
// 编辑已有标注的笔记
function editNote(annId) {
  const ann = state.annotations.find(a => a.id === annId);
  noteEditorState = { mode: 'edit', annId };
  hideMarkTool();
  openNoteEditor(ann ? ann.note || '' : '', ann ? (annotationText(ann) || ann.text || '') : '');
}
function saveNoteEditor() {
  const text = $('noteTextarea').value.trim();
  const st = noteEditorState;
  noteEditorState = null;
  closeNoteEditor();
  if (!st) return;
  if (st.mode === 'create') {
    if (!text) return;
    const ann = buildAnnotation(st.range, { note: text, colorId: null, underline: false });
    state.annotations.push(ann);
    save(LS_ANNOTATIONS, state.annotations);
    rerenderAnn(ann);
  } else {
    saveNote(st.annId, text);
  }
}
function cancelNoteEditor() {
  noteEditorState = null;
  closeNoteEditor();
}

/* ============ 标注编辑（改色/笔记/删除，含晨读的分离操作语义） ============ */
function saveNote(annId, text) {
  const ann = state.annotations.find(a => a.id === annId);
  if (!ann) return;
  ann.note = text || '';
  // 无背景、无下划线、无笔记内容 → 删除整条（不留不可见空记录）
  if (!ann.note && !ann.colorId && !ann.underline) { deleteAnn(annId); return; }
  save(LS_ANNOTATIONS, state.annotations);
  rerenderAnn(ann);
}
function removeNote(annId) { saveNote(annId, ''); }
// 仅删除标记（背景色 + 下划线），保留笔记
function removeMark(annId) {
  const ann = state.annotations.find(a => a.id === annId);
  if (!ann) return;
  ann.colorId = null;
  ann.underline = false;
  if (!ann.note) { deleteAnn(annId); return; }
  save(LS_ANNOTATIONS, state.annotations);
  rerenderAnn(ann);
}
function toggleAnnUnderline(annId) {
  const ann = state.annotations.find(a => a.id === annId);
  if (!ann) return;
  ann.underline = !ann.underline;
  if (ann.underline) ann.colorId = null; // 与颜色互斥（沿用现状语义）
  save(LS_ANNOTATIONS, state.annotations);
  rerenderAnn(ann);
}

/* 标注菜单（点击已有划线，移植晨读 §5.2）：
   笔记预览气泡（4行 clamp + 展开）+ 编辑/删除笔记 + 修改/删除标记 + 颜色面板 */
function showMarkTool(mark, annId) {
  const ann = state.annotations.find(a => a.id === annId);
  if (!ann) return;
  editingAnnId = annId;
  const tool = $('markTool');
  tool.hidden = false;
  tool.innerHTML = '';
  // 笔记预览气泡
  const bubble = document.createElement('div');
  bubble.className = 'mk-bubble';
  const noteText = document.createElement('div');
  noteText.className = 'mk-note-preview';
  noteText.textContent = ann.note || '';
  const expand = document.createElement('button');
  expand.className = 'mk-expand';
  expand.textContent = '展开 ▾';
  expand.hidden = true;
  expand.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ann.note) return;
    hideMarkTool();
    openPopup('笔记', `<div class="fn-body">${escapeHtml(ann.note)}</div>`);
  });
  bubble.appendChild(noteText);
  bubble.appendChild(expand);
  bubble.style.display = ann.note ? 'block' : 'none';
  tool.appendChild(bubble);
  // 操作栏
  const mkBtn = (label, fn, danger) => {
    const b = document.createElement('button');
    b.className = 'mk-tool-btn' + (danger ? ' danger' : '');
    b.textContent = label;
    bindPress(b, fn);
    return b;
  };
  const bar = document.createElement('div');
  bar.className = 'mk-bar';
  const hasMark = !!(ann.colorId || ann.underline);
  const btnEdit = mkBtn('✏️ ' + (ann.note ? '编辑' : '笔记'), () => editNote(annId));
  const btnDelNote = mkBtn('🗑 删除笔记', () => { hideMarkTool(); removeNote(annId); }, true);
  btnDelNote.style.display = ann.note ? '' : 'none';
  const btnMark = mkBtn('🎨 ' + (hasMark ? '修改' : '标记'), () => toggleMarkPanel(panel, ann, annId));
  const btnDelMark = mkBtn('✕ 删除标记', () => { hideMarkTool(); removeMark(annId); }, true);
  btnDelMark.style.display = hasMark ? '' : 'none';
  bar.append(btnEdit, btnDelNote, btnMark, btnDelMark);
  tool.appendChild(bar);
  // 颜色面板（点「标记/修改」展开）
  const panel = document.createElement('div');
  panel.className = 'mk-panel';
  panel.hidden = true;
  COLORS.forEach(c => {
    const sw = document.createElement('div');
    sw.className = `sw ${c.id}` + (ann.colorId === c.id && !ann.underline ? ' active' : '');
    sw.title = `${c.name}：${c.desc}`;
    bindPress(sw, () => changeAnnColor(annId, c.id));
    panel.appendChild(sw);
  });
  const uBtn = document.createElement('button');
  uBtn.className = 'tool-btn' + (ann.underline ? ' active' : '');
  uBtn.textContent = '下划线';
  bindPress(uBtn, () => toggleAnnUnderline(annId));
  panel.appendChild(uBtn);
  tool.appendChild(panel);
  positionMenuByRect(tool, mark.getBoundingClientRect());
  // 溢出检测（rAF 后已布局）：笔记超 4 行才显示「展开」；
  // 长度兜底：超长文本即使 line-clamp 布局检测失效也显示（部分 WebView 行为差异）
  requestAnimationFrame(() => {
    if (ann.note) {
      const overflow = noteText.scrollHeight > noteText.clientHeight;
      expand.hidden = !overflow && ann.note.length <= 60;
    }
  });
}

function toggleMarkPanel(panel, ann, annId) {
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    panel.querySelectorAll('.sw').forEach(sw => {
      sw.classList.toggle('active', sw.classList.contains(ann.colorId) && !ann.underline);
    });
    panel.querySelector('.tool-btn').classList.toggle('active', !!ann.underline);
  }
}

function hideMarkTool() {
  const t = $('markTool');
  t.hidden = true;
  t.style.removeProperty('display');
  t.style.removeProperty('opacity');
  editingAnnId = null;
}

function changeAnnColor(annId, colorId) {
  const ann = state.annotations.find(a => a.id === annId);
  if (!ann) return;
  ann.colorId = colorId;
  ann.underline = false;
  save(LS_ANNOTATIONS, state.annotations);
  rerenderAnn(ann);
  hideMarkTool();
}

function deleteAnn(annId) {
  const i = state.annotations.findIndex(a => a.id === annId);
  if (i === -1) return;
  const ann = state.annotations[i];
  state.annotations.splice(i, 1);
  // 内存态移除 + 存储留墓碑桩（并集合并下不留墓碑会被服务器旧记录复活）
  saveDeleted(LS_ANNOTATIONS, state.annotations, [annId]);
  rerenderAnn(ann);
  hideMarkTool();
  // 评审 P2-1：5s 撤销窗口。恢复走与新增同路径的 save()（outbox 删除在前、恢复在后，
  // 云端并集合并最终态=已恢复）；墓碑桩随内存数组整体写回自动清除
  showToast('已移除划线', '', { label: '撤销', seconds: 5000, onAction: () => {
    if (state.annotations.some(a => a.id === ann.id)) return;
    state.annotations.splice(Math.min(i, state.annotations.length), 0, ann);
    save(LS_ANNOTATIONS, state.annotations);
    rerenderAnn(ann);
  } });
}

/* ============ 重读（批量移除当前阅读单元的无笔记划线，带笔记的标注原样保留） ============ */
// 「带笔记」判据（与笔记模块过滤/汇总计数同口径）：note 非空白
function annHasNote(a) { return !!(a.note && a.note.trim()); }

/* 重读范围：当前阅读单元自己的划线，过滤条件与各模块主区/右栏的一致——
   读经=本章经文（关联生命读经篇目属于别的「篇」，不动）；生命读经=本篇；书报=当前章；听抄=当前篇 */
function rereadUnitScope() {
  if (state.activeModule === 'bible' && state.currentBook) {
    return { label: '本章经文', anns: state.annotations.filter(a =>
      a.type === 'verse' && a.book === state.currentBook.index && a.chapter === state.currentChapter) };
  }
  if (state.activeModule === 'lifereading') {
    return { label: '本篇', anns: state.annotations.filter(a =>
      a.type === 'lr' && a.book === state.lrBookIndex && a.articleId === state.lrArticleId) };
  }
  if (state.activeModule === 'books') {
    return { label: '本章', anns: state.annotations.filter(a =>
      a.type === 'book' && a.series === state.bookSeries && a.volume === state.bookVolume &&
      a.book === state.bookBook && a.chapter === state.bookChapter) };
  }
  if (state.activeModule === 'morning') {
    return { label: '本篇', anns: state.annotations.filter(a =>
      a.type === 'morning' && a.period === state.morningPeriod && a.chapterId === state.morningChapterId) };
  }
  if (state.screen === 'topic') return null;   // 记录页没有正文，无「本屏」可重读
  return null;
}

/* 重读：移除本单元全部无笔记划线，带笔记的标注原样保留；删除走 saveDeleted
   （本地墓碑 + 云同步 del op，与单条/批量删除同通道），不做撤销（云端 30 天备份兜底） */
function rereadUnit() {
  const scope = rereadUnitScope();
  if (!scope) return;
  const targets = scope.anns.filter(a => !annHasNote(a));
  if (!targets.length) return;
  const noted = scope.anns.length - targets.length;
  confirmDialog('重读', `将移除${scope.label}的 ${targets.length} 处划线${noted ? `，保留 ${noted} 处带笔记的标注` : ''}。划线会同步从云端删除，且无法撤销。`, () => {
    const ids = new Set(targets.map(a => a.id));
    state.annotations = state.annotations.filter(a => !ids.has(a.id));
    saveDeleted(LS_ANNOTATIONS, state.annotations, [...ids]);
    rerenderAnn(targets[0]);   // 按被删条目的类型定向重渲染（与 deleteAnn 同模式）
    showToast(`已重读：移除 ${targets.length} 处划线${noted ? `，保留 ${noted} 处笔记` : ''}`);
  }, '移除划线');
}

/* ============ 反馈 ============ */
// 反馈来源：后端为多 app 共用，提交内容统一带 app 与平台标识（服务端零改动）
function feedbackAppTag() {
  const plat = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function'
    && window.Capacitor.isNativePlatform()) ? 'APK' : '网页版';
  return `读经研读 · ${plat}`;
}

// 选区触发的内容错误反馈：带定位与原文进反馈弹窗
function openSelectionFeedback() {
  const text = selectedPlainText();
  if (!text) return;
  const cit = selectionCitation(pendingRange, false);
  hideFloatTool();   // 先清 pendingRange，上下文已经取到
  openFeedbackModal({ text, citation: cit });
}

function openFeedbackModal(ctx = null) {
  if (!ctx || !ctx.text) ctx = null;   // 防御：DOM 事件对象等误传不得当作选区上下文
  const appTag = feedbackAppTag();
  const ctxHtml = ctx ? `
    <div class="fb-ctx">
      <span class="loc">${escapeHtml(ctx.citation || '当前位置')}</span>
      <span class="quote">「${escapeHtml(ctx.text.slice(0, 120))}${ctx.text.length > 120 ? '…' : ''}」</span>
    </div>` : '';
  openPopup('反馈', `
    <div class="fb-app"><span class="dot"></span>来自 <b>${escapeHtml(appTag)}</b></div>
    <div class="fb-hint">${ctx ? '已自动带上位置和原文，请补充错在哪里。' : '遇到问题或有建议？告诉我们。'}</div>
    ${ctxHtml}
    <select id="fbType" class="fb-select">
      <option value="bug"${ctx ? ' selected' : ''}>Bug 问题</option>
      <option value="suggestion"${ctx ? '' : ' selected'}>优化建议</option>
      <option value="other">其他</option>
    </select>
    <textarea id="fbContent" class="fb-textarea" placeholder="${ctx ? '例如：这里应是……，原文误作……' : '描述你遇到的问题或建议…'}" rows="5"></textarea>
    <div class="fb-actions">
      <span id="fbMsg" class="fb-msg"></span>
      <button class="popup-btn primary" id="fbSubmit">提交</button>
    </div>
  `);
  $('fbSubmit').addEventListener('click', () => submitFeedback(ctx, appTag));
}

async function submitFeedback(ctx = null, appTag = feedbackAppTag()) {
  const btn = $('fbSubmit');
  const userText = $('fbContent').value.trim();
  const msg = $('fbMsg');
  if (!userText) { msg.textContent = '请填写内容'; return; }
  const head = [`【${appTag}】`];
  if (ctx) {
    head.push(`【内容错误 · ${ctx.citation || '当前位置'}】`);
    // 服务端 content 上限 2000 字符（server.py _post_feedback）：原文最多占 1000，
    // 余下留给定位与用户说明；兜底截断总长避免整条反馈被 400 invalid_content 拒掉
    const quote = ctx.text.slice(0, 1000);
    head.push(`原文：${quote}${ctx.text.length > 1000 ? '…（已截断）' : ''}`);
  }
  let content = head.join('\n') + (ctx ? '\n' : '') + userText;
  if (content.length > 2000) {
    content = content.slice(0, 2000 - 6) + '…(截断)';
  }
  btn.disabled = true;
  msg.textContent = '提交中…';
  try {
    const res = await fetch(`${FEEDBACK_API}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: $('fbType').value, content }),
    });
    if (res.ok) {
      msg.textContent = '已提交，感谢反馈！';
      $('fbContent').value = '';
    } else {
      const data = await res.json().catch(() => null);
      msg.textContent = data && data.error === 'rate_limited'
        ? '提交太频繁，请稍后再试'
        : '提交失败，请稍后再试';
    }
  } catch {
    msg.textContent = '网络错误，提交失败';
  }
  btn.disabled = false;
}

/* ============ 弹窗 ============ */
const popupStack = [];
let _popupFocusToken = 0;

function popupFocusable() {
  const popup = $('popup');
  if (!popup || popup.hidden) return [];
  return [...popup.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && !el.hidden && el.getClientRects().length);
}

function focusPopupFirst(preferredSelector) {
  const popup = $('popup');
  if (!popup || popup.hidden) return;
  const preferred = preferredSelector ? popup.querySelector(preferredSelector) : null;
  const target = preferred || popupFocusable()[0] || popup;
  const token = ++_popupFocusToken;
  requestAnimationFrame(() => {
    if (token === _popupFocusToken && !popup.hidden && document.activeElement !== target) target.focus();
  });
}

function restorePopupFocus(el, id) {
  const target = el && el.isConnected ? el : (id ? $(id) : null);
  if (!target || target.hidden || (target.getClientRects && !target.getClientRects().length)) return;
  ++_popupFocusToken;
  try { target.focus(); } catch (e) {}
}

function openPopup(title, bodyHtml, opts) {
  const wasOpen = !$('popup').hidden;   // 已在栈内切换时不再重复加锁（否则 closePopup 的返回分支不减计数 → scroll-locked 泄漏）
  if (wasOpen && !(opts && opts.replace)) {
    popupStack.push({
      title: $('popupTitle').textContent,
      body: $('popupBody').innerHTML,
      focus: document.activeElement,
      focusId: document.activeElement && document.activeElement.id || '',   // 重绘后旧节点 detached，按 id 回查
    });
  } else if (!wasOpen) {
    popupStack.length = 0;
    _popupReturnFocus = (opts && opts.returnFocus) || document.activeElement;
    _popupReturnFocusId = _popupReturnFocus && _popupReturnFocus.id || '';
  }
  $('popupTitle').textContent = title;
  $('popup').setAttribute('aria-label', title);
  $('popupBody').innerHTML = bodyHtml;
  $('popup').hidden = false;
  $('overlay').hidden = false;
  $('popupBack').hidden = popupStack.length === 0;
  if (!wasOpen) lockScroll(true);
  focusPopupFirst(opts && opts.firstFocus);
}

// 返回上一层（栈空则完全关闭）
function closePopup() {
  if (popupStack.length) {
    const prev = popupStack.pop();
    $('popupTitle').textContent = prev.title;
    $('popup').setAttribute('aria-label', prev.title);
    $('popupBody').innerHTML = prev.body;
    $('popupBack').hidden = popupStack.length === 0;
    restorePopupFocus(prev.focus, prev.focusId);
    focusPopupFirst();
    return;
  }
  closePopupAll();
}

// 完全关闭
function closePopupAll() {
  const wasOpen = !$('popup').hidden;
  ++_popupFocusToken;
  popupStack.length = 0;
  $('popup').hidden = true;
  $('overlay').hidden = true;
  $('popupBack').hidden = true;
  if (wasOpen) lockScroll(false);   // 仅实际关闭时解锁（已关闭时重复调用不减计数）
  const focus = _popupReturnFocus;
  const focusId = _popupReturnFocusId;
  _popupReturnFocus = null;
  _popupReturnFocusId = '';
  restorePopupFocus(focus, focusId);
}

function showFootnotePopup(n, key) {
  const notes = key ? (state.bibleNotes || {})[key] : null;
  if (!notes || !notes[+n]) { openPopup(`注${n}`, '<div class="empty-hint">未找到注解</div>'); return; }
  const note = notes[+n];
  // key 形如「创26:24」，取前导书卷缩写作相对引用的默认上下文
  const acr = (key || '').match(/^\D+/);
  openPopup(`${key} 注${n}`, `<div class="fn-body">${linkifyRefs(note, acr ? acr[0] : null)}</div>`);
}

function showXrefPopup(letter, key) {
  const xrefs = key ? (state.bibleXrefs || {})[key] : null;
  const raw = xrefs ? xrefs[letter] : null;
  if (!raw) { openPopup(`串珠 ${letter}`, '<div class="empty-hint">未找到串珠</div>'); return; }
  showRefsPopup(`串珠 ${letter}`, raw);
}

// 人物小传弹窗（正文人名点开）：简介 + 生卒 + 小传摘录 + 出处，可跳转完整小传（书报·传记与文集）
function showPersonPopup(pid) {
  const p = ((state.personsData || {}).persons || []).find(x => x.id === pid);
  if (!p) { openPopup('人物', '<div class="empty-hint">未找到该人物小传</div>'); return; }
  const meta = [p.en, p.years].filter(Boolean).join(' · ');
  openPopup(`人物 · ${p.name}`, `
    <div class="person-pop">
      ${p.desc ? `<div class="person-pop-desc">${escapeHtml(p.desc)}</div>` : ''}
      ${meta ? `<div class="person-pop-meta">${escapeHtml(meta)}</div>` : ''}
      <div class="person-pop-excerpt">${escapeHtml(p.excerpt || '')}</div>
      ${p.locLabel ? `<div class="person-pop-loc">${escapeHtml(p.locLabel)}</div>` : ''}
      <div class="fb-actions"><button class="popup-btn primary" id="personGo">查看完整小传 ›</button></div>
    </div>
  `);
  const go = $('personGo');
  if (go) go.addEventListener('click', () => {
    const l = p.loc || {};
    // 定位不全（数据异常/词典扩写失误）时不跳转：openBookChapter 收到 undefined 会被当成
    // 「章不同」而写坏 LS_BOOK_LAST，故四个字段齐全才放行；保留弹窗让用户看到提示
    const ok = l.series && typeof l.volume === 'number' && typeof l.book === 'number' && typeof l.chapter === 'number';
    if (!ok) { showToast('该人物暂无小传出处'); return; }
    closePopupAll();
    openBookChapter(l.volume, l.book, l.chapter, l.series);
  });
}

/* ============ 引用解析（简化版） ============ */
const BOOK_ALIASES = {
  '创世记':'创','出埃及记':'出','利未记':'利','民数记':'民','申命记':'申','约书亚记':'书','士师记':'士','路得记':'得',
  '撒母耳记上':'撒上','撒母耳记下':'撒下','列王纪上':'王上','列王纪下':'王下','历代志上':'代上','历代志下':'代下',
  '以斯拉记':'拉','尼希米记':'尼','以斯帖记':'斯','约伯记':'伯','诗篇':'诗','箴言':'箴','传道书':'传','雅歌':'歌',
  '以赛亚书':'赛','耶利米书':'耶','耶利米哀歌':'哀','以西结书':'结','但以理书':'但','何西阿书':'何','约珥书':'珥','阿摩司书':'摩','俄巴底亚书':'俄','约拿书':'拿','弥迦书':'弥','那鸿书':'鸿','哈巴谷书':'哈','西番雅书':'番','哈该书':'该','撒迦利亚书':'亚','玛拉基书':'玛',
  '马太福音':'太','马可福音':'可','路加福音':'路','约翰福音':'约','使徒行传':'徒','罗马书':'罗','哥林多前书':'林前','哥林多后书':'林后','加拉太书':'加','以弗所书':'弗','腓立比书':'腓','歌罗西书':'西','帖撒罗尼迦前书':'帖前','帖撒罗尼迦后书':'帖后','提摩太前书':'提前','提摩太后书':'提后','提多书':'多','腓利门书':'门','希伯来书':'来','雅各书':'雅','彼得前书':'彼前','彼得后书':'彼后','约翰一书':'约壹','约翰二书':'约贰','约翰三书':'约参','犹大书':'犹','启示录':'启',
  // 简称别名（注：路加/马可不可缺——正文常写「路加十七章二十七节」，
  // 若缺失会退化为把「加/可」当加拉太/马可福音，识别成「加17:27」类越界死链）
  '但以理':'但','以西结':'结','以赛亚':'赛','耶利米':'耶','出埃及':'出','腓立比':'腓','以弗所':'弗','歌罗西':'西','加拉太':'加','马太':'太','马可':'可','路加':'路','约翰':'约','罗马':'罗','哀歌':'哀','行传':'徒','雅各':'雅',
  // 语料实测补漏（按 lifereading/注解/书报/纲目全量扫描出现次数）：全名去「书/记」的写法
  // 未登记时，含缩写字的名字（如「哈巴谷」含「哈」）无法整词命中，会漏链或只链到名字中段
  '希伯来':'来','撒迦利亚':'亚','何西阿':'何','约书亚':'书','玛拉基':'玛','哈巴谷':'哈','尼希米':'尼','约珥':'珥','提多':'多','以斯拉':'拉','阿摩司':'摩','西番雅':'番','以斯帖':'斯','弥迦':'弥','列王记上':'王上','列王记下':'王下','彼得前':'彼前','使徒行':'徒',
  // 注意：本数据源（恢复本串珠/注解）里「约一/约二/约三」= 约翰福音第 1/2/3 章
  // （创1:1 串珠「约一1，2」= 约1:1-2、箴8:35「约三36」= 约3:36），
  // 约翰书信一律写作「约壹/约贰/约参」，故不得把 约一/约二/约三 映射到 约翰一/二/三书
};

// 统一引用别名：全名/简称 → 缩写，加上 books.json 里的缩写 → 缩写
const REF_ALIASES = { ...BOOK_ALIASES };
let _refAliasesSorted = Object.keys(REF_ALIASES).sort((a, b) => b.length - a.length);

const CN_DIGITS = { '零':0,'〇':0,'○':0,'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9 };
function cnToInt(s) {
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '十') return 10;
  if (!/[百十]/.test(s)) {
    let v = 0;
    for (const c of s) {
      if (c in CN_DIGITS) v = v * 10 + CN_DIGITS[c];
      else return null;
    }
    return v;
  }
  let total = 0, rest = s;
  if (rest.includes('百')) { const i = rest.indexOf('百'); total += (CN_DIGITS[rest[i-1]] ?? 1) * 100; rest = rest.slice(i+1); }
  if (rest.includes('十')) { const i = rest.indexOf('十'); total += (i > 0 ? (CN_DIGITS[rest[i-1]] ?? 1) : 1) * 10; rest = rest.slice(i+1); }
  // 余数按位拼接（「一百零七」的 零七 = 7——旧实现只取首位、把 零 当 0 丢掉 7）
  if (rest) {
    let v = 0;
    for (const c of rest) { if (!(c in CN_DIGITS)) return null; v = v * 10 + CN_DIGITS[c]; }
    total += v;
  }
  return total;
}

function resolveRefString(raw) {
  // 全角「：」也是分隔符：串珠常见「2～5：代上一5～7」格式，前半是节范围不是引用
  // （半角「:」不能拆，规范 key 形如 创1:2上）
  const tokens = (raw || '').split(/[，,、;；：\s]+/).filter(Boolean);
  const out = [];
  let curAcronym = null, curChapter = null;
  // 单节 key 入列；整节不存在时兼容上下半节 key（如 创25:9 只有 创25:9上/下）；
  // 引用带 上/下 后缀但该节在数据里未拆分（如 太11:29 整节无半节）→ 剥后缀回退整节，
  // 否则弹窗「未收录」（引用的半节是语意的一半，展示整节可接受）
  const pushKey = (key) => {
    const bt = state.bibleText || {};
    if (bt[key]) out.push(key);
    else if (bt[key + '上']) out.push(key + '上');
    else if (bt[key + '下']) out.push(key + '下');
    else {
      const base = key.replace(/[上下]$/, '');
      if (base !== key && bt[base]) out.push(base);
      else out.push(key); // bibleText 未加载时兜底，弹窗会过滤不存在的节
    }
  };
  for (const rawToken of tokens) {
    // 引导词不影响引用本身（串珠常见「参创三五23～26」「见申十二5注1」的 参/见）
    const token = rawToken.replace(/^(?:参看|参阅|参见|参考|参|见)/, '');
    if (!token) continue;
    // 同一 token 可能有多套别名切分（如「约一14」：约壹 第14章 ✗ 越界 → 约 一章14节 ✓），
    // 逐个尝试前缀别名：优先采纳能解析出「真实存在的节」的切分，否则退回只解出章号的切分
    let chosen = null;
    for (const alias of _refAliasesSorted) {
      if (!token.startsWith(alias)) continue;
      const acronym = REF_ALIASES[alias];
      const rest = token.slice(alias.length);
      if (!rest) continue;
      const r = parseRefTail(acronym, rest, null);
      if (!r) continue;
      const maxCh = bookChapterCount(acronym);
      const chs = r.chunks ? r.chunks.map((c) => c.chapter) : (r.chapter ? [r.chapter] : []);
      if (maxCh && chs.some((c) => c > maxCh)) continue;   // 章号越界 → 该切分不成立
      const probe = r.key || (r.chunks ? `${acronym}${r.chunks[0].chapter}:${r.chunks[0].verses[0]}`
        : (r.range ? `${acronym}${r.chapter}:${r.range[0]}`
        : (r.verses ? `${acronym}${r.chapter}:${r.verses[0]}` : '')));
      if (probe && verseKeyExists(probe)) { chosen = { acronym, r }; break; }
      if (!chosen) chosen = { acronym, r };   // 仅解出章号的切分兜底
    }
    if (chosen) {
      curAcronym = chosen.acronym;
      const r = chosen.r;
      if (r) {
        // 节范围/列举（如 9～10、19～26、二章六至九节、三章一、二节）逐节展开
        if (r.range) for (let v = r.range[0]; v <= r.range[1]; v++) pushKey(`${chosen.acronym}${r.chapter}:${v}`);
        else if (r.chunks) expandRefChunks(chosen.acronym, r.chunks, (ch, v) => pushKey(`${chosen.acronym}${ch}:${v}`));
        else if (r.verses) r.verses.forEach((v) => pushKey(`${chosen.acronym}${r.chapter}:${v}`));
        else if (r.key) pushKey(r.key);
        if (r.chapter) curChapter = r.chapter;
      }
    } else if (curAcronym) {
      // 相对引用：纯数字节（2）或 中文章+阿拉伯节（三9 / 十七5下，半节后缀保留交由 pushKey 归一）
      const m = token.match(/^(\d+)$/);
      if (m && curChapter) { pushKey(`${curAcronym}${curChapter}:${m[1]}`); continue; }
      const m2 = token.match(/^([一二三四五六七八九十百零〇○]+)(\d+)([上下])?$/);
      if (m2) {
        const ch = cnToInt(m2[1]);
        if (ch) { pushKey(`${curAcronym}${ch}:${m2[2]}${m2[3] || ''}`); curChapter = ch; }
        continue;
      }
      // 列举/范围被 、 拆出的残段（如「创三章一、二、三节」的「二」「三节」、
      // 「…、五至七节」的「五至七节」）：同章内相对节序列；含「章」的段属另一章节引用，不接受
      if (curChapter && !/章/.test(token)) {
        const seq = parseVerseSeq(token);
        if (seq) { seq.forEach((v) => pushKey(`${curAcronym}${curChapter}:${v}`)); continue; }
      }
    }
  }
  return out;
}

// 节序列解析（「章」之后的部分）：一至三节 / 一、二节 / 三十七和三十八节 / 一至三节、五至七节。
// 返回展开后的节号数组（如 [1,2,3,5,6,7]），非法返回 null
const PSALM_ACRONYM = '诗';   // 诗篇：章称「篇」（「诗篇第38篇第4节」），全库唯一的篇→章映射
function parseVerseSeq(seq) {
  const cn = '一二三四五六七八九十百零〇○';
  const raw = (seq || '').replace(/节/g, '');
  if (!raw) return null;
  const parts = raw.split(new RegExp('([、和与])')).filter(Boolean);
  const out = [];
  let expectValue = true;
  for (const p of parts) {
    if (/^[、和与]$/.test(p)) {
      if (expectValue) return null;   // 连续连接符
      expectValue = true;
      continue;
    }
    if (!expectValue) return null;    // 缺连接符
    // 节号可带「第」（注脚出处写法：第64章第6节 / 第29、30节）
    const pv = p.replace(/^第/, '');
    const m = pv.match(new RegExp('^([' + cn + '\\d]+)(?:[-~～至到]([' + cn + '\\d]+))?$'));
    if (!m) return null;
    const v1 = cnToInt(m[1]);
    if (!v1) return null;
    if (m[2]) {
      const v2 = cnToInt(m[2]);
      if (!v2 || v2 < v1) return null;
      for (let v = v1; v <= v2; v++) out.push(v);
    } else out.push(v1);
    expectValue = false;
  }
  return expectValue ? null : out;
}

function parseRefTail(acronym, rest, defChapter) {
  rest = (rest || '').trim();
  if (!rest) return null;
  // 上下半节范围（一4下～5上 / 4下～5上）：按整节范围处理，弹窗逐节展开（反馈 #22）
  let m = rest.match(/^([一二三四五六七八九十百零〇○]+)?(\d+)[上下]?[-~～](\d+)[上下]?$/);
  if (m) {
    const ch = m[1] ? cnToInt(m[1]) : defChapter;
    return ch ? { range: [+m[2], +m[3]], chapter: ch } : null;
  }
  // 上下半节后缀（如 二五9上），剥出后拼回 key
  let half = '';
  if (/[上下]$/.test(rest)) { half = rest.slice(-1); rest = rest.slice(0, -1).trim(); }
  // 章:节（阿拉伯）1:2 / 1:2-3（支持全角波浪号 ～）
  m = rest.match(/^(\d+):(\d+)(?:[-~～](\d+))?$/);
  if (m) {
    const ch = m[1];
    if (m[3]) return { range: [+m[2], +m[3]], chapter: +ch };
    return { key: `${acronym}${ch}:${m[2]}${half}`, chapter: +ch };
  }
  // 中文章 + 阿拉伯节（十二1 / 十二1-3，支持全角波浪号 ～）
  m = rest.match(/^([一二三四五六七八九十百零〇○]+)(\d+)(?:[-~～](\d+))?$/);
  if (m) {
    const ch = cnToInt(m[1]);
    if (ch) {
      if (m[3]) return { range: [+m[2], +m[3]], chapter: ch };
      return { key: `${acronym}${ch}:${m[2]}${half}`, chapter: ch };
    }
  }
  // 中文章节式（三章十九节 / 二章六至九节 / 三章一、二节 / 七章三十七和三十八节）
  // 跨章范围（十章二十八节至十二章二十四节）→ chunks（首章起节、末章止节，中间整章）
  // 「篇」只对诗篇成立（诗篇的章称篇）：其他书卷出现「第N篇」多半是篇目编号而非章引用
  const isPian = rest.includes('篇');
  if (isPian && acronym !== PSALM_ACRONYM) return null;
  if (isPian) rest = rest.replace(/篇/g, '章');
  if (/^第?[一二三四五六七八九十百零〇○\d]+章/.test(rest)) {
    const chunks = [];
    let ok = true;
    for (const part of rest.split(/[-~～至到](?=第?[一二三四五六七八九十百零〇○\d]+章)/)) {
      const mm = part.match(/^第?([一二三四五六七八九十百零〇○\d]+)章(.+)$/);
      const ch = mm ? cnToInt(mm[1]) : null;
      const verses = ch ? parseVerseSeq(mm[2]) : null;
      if (!verses || !verses.length) { ok = false; break; }
      chunks.push({ chapter: ch, verses });
    }
    if (ok && chunks.length) {
      if (chunks.length === 1) {
        const c = chunks[0];
        if (c.verses.length === 1) return { key: `${acronym}${c.chapter}:${c.verses[0]}${half}`, chapter: c.chapter };
        return { verses: c.verses, chapter: c.chapter };
      }
      // chapter 保持首章（基线；解析侧与章数上限校验都不受影响）。
      // 跨章范围之后的续节归属由 detectRefs 的 rangeCtx「就近边界」判定：
      // 「一章一节至二章十一节，十八至二十一节」= 撒上2:18（近末章 11），
      // 「八章二十七节至九章一节…（27）（28）」= 可8（近首章 27）
      return { chunks, chapter: chunks[0].chapter,
        span: { firstCh: chunks[0].chapter, firstV: chunks[0].verses[0],
          lastCh: chunks[chunks.length - 1].chapter, lastV: chunks[chunks.length - 1].verses[0] } };
    }
  }
  // 纯章号（约一1 → 约壹 第1章，节由后续 token 提供）
  m = rest.match(/^(\d+)$/);
  if (m) {
    const n = +m[1];
    // 章号越界（如「犹16」，犹大书仅1章）→ 实为第1章第n节，经文存在才采信
    const maxCh = bookChapterCount(acronym);
    if (maxCh && n > maxCh && verseKeyExists(`${acronym}1:${n}`)) return { key: `${acronym}1:${n}`, chapter: 1 };
    return { key: null, chapter: n };
  }
  m = rest.match(/^([一二三四五六七八九十百零〇○]+)$/);
  if (m) { const ch = cnToInt(m[1]); if (ch) return { key: null, chapter: ch }; }
  return null;
}

/* ============ 正文经文引用检测与包裹 ============ */
function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function buildRefRegex() {
  const cn = '一二三四五六七八九十百零〇○';
  const aliasAlt = _refAliasesSorted.map(escapeRegex).join('|');
  // 只识别带节号/范围/「章…节」的引用；不识别裸「书卷+中文数字」（如 利百、雅各一、
  // 创世记十一、创世记二十五），避免人名/描述性章节范围被误判为经文引用
  // 列举式（三章一、二节 / 七章三十七和三十八节 / 十二章一至三节、五至七节）：
  // 延续项用 、和与 连接，且「节」可只出现在末尾（三章一、二、三节）。
  // 延续项前的 (?!cn+章) 防吃进下一个「X章」引用（如「九章九节、十一章七节」）
  // 阿拉伯数字与中文数字混用（五章16节 / 三章5～7节）同样接受
  const cnDigits = '[' + cn + '\\d]+';
  // 节内范围的右值前加 (?!cn+章)：防把跨章范围「十章二十八节至十二章二十四节」的
  // 「至十二」当成节内范围吃掉，导致匹配截断
  const item = cnDigits + '节?(?:[-~～至到](?!' + cnDigits + '章)' + cnDigits + '节?)?';
  // 「第N节」形式（注脚出处写法：《以赛亚书》第64章第6节、第16章第29、30节、第9章第17至21节）：
  // 节号带「第」时**必须**跟「节」——否则「第三章第二段」的「第二」会被当成节号
  // （既有 item 允许省「节」，那是为「创世记三章一」这类写法留的，不能松到 第+数字）
  const sepCn = '(?:[、和与]|[-~～至到](?!' + cnDigits + '章))';
  const itemDi = '第' + cnDigits + '(?:' + sepCn + '第?' + cnDigits + ')*节';
  const vseq = '(?:' + item + '(?:[、和与](?!' + cnDigits + '章)' + item + ')*|' + itemDi + ')';
  // 裸节形式：上下半节可出现在范围的任一端（启一4下～5上 / 一4～5上 / 一4下～5，反馈 #22）
  // 「第N篇第M节」只对诗篇成立（注脚出处写法），且必须两段都带「第」——
  // 只收这一种严格形态，是为了不抢「诗篇一百零七篇二至六节」那条既有链路
  // （它靠「裸章提及 + 相对引用」合成 诗107:2～6，全书式抢先会退化成原文串）
  const tail = '(?:\\d+:\\d+(?:[-~～]\\d+)?|[' + cn + ']+\\d+[上下]?(?:[-~～]\\d+[上下]?)?'
    + '|第?' + cnDigits + '章' + vseq
    + '(?:[-~～至到]第?' + cnDigits + '章' + item + ')?'
    + '|第' + cnDigits + '篇' + itemDi + ')';
  // 引导词（参/见/参看…）可选前缀，不参与捕获（组 1=书卷别名，组 2=章節尾）。
  // 别名后允许一个「》」：《旧约全书·以赛亚书》第64章第6节——书名号包裹的出处写法
  return new RegExp('(?:参看|参阅|参见|参考|[参见])?(' + aliasAlt + ')(?:》)?(' + tail + ')', 'g');
}

// 相对引用（无书卷前缀，靠前文全书引用或 defaultAcronym 提供上下文）：
// 中文章+阿拉伯节（二五11 / 二六15～22 / 三9上）+ 纯阿拉伯节（33，需已有章上下文）。
// 与 resolveRefString 的相对引用规则一致。
function buildRelativeRefRegex() {
  const cn = '一二三四五六七八九十百零〇○';
  // 范围两端均可带上下半节（一4下～5上 / 4下～5上，反馈 #22）
  return new RegExp('(?:[' + cn + ']+\\d+[上下]?(?:[-~～]\\d+[上下]?)?|\\d{1,3}[上下]?(?:[-~～]\\d{1,3}[上下]?)?)', 'g');
}

// 相对章节式（无书卷前缀）：三章十九节 / 三章一、二节 / 三章一至三节、五至七节 /
// 十章二十八节至十二章二十四节（跨章）。与全书式 tail 同构，另配左右边界守卫
function buildRelativeChapterRefRegex() {
  const cn = '一二三四五六七八九十百零〇○';
  const cnDigits = '[' + cn + '\\d]+';
  const item = cnDigits + '节?(?:[-~～至到](?!' + cnDigits + '章)' + cnDigits + '节?)?';
  return new RegExp('第?' + cnDigits + '章' + item
    + '(?:[、和与](?!' + cnDigits + '章)' + item + ')*'
    + '(?:[-~～至到]第?' + cnDigits + '章' + item + ')?', 'g');
}

// 相对节序列（无书卷、无「章」）：五至六节 / 十二至十四节 / 一、二节——承接当前章上下文
// （反馈 #29 「腓立比书一章七至八节，十二至十四节，十六至十七节」的后续项、
//  #31 「马太十三章撒种的比喻里，五至六节说…」）。
// 只认范围/列举（必须带 至～- 或 、和与），**不认单个裸节号**（「二节」）：
// 单个裸「X节」在行文里常指代别处（「但一章一节…二节」的上下文可能是错的），
// 全量实测会多出 2600+ 行改动、其中不少是错链，收益不值这个风险
function buildRelativeVerseSeqRegex() {
  const cn = '一二三四五六七八九十百零〇○';
  const one = '[' + cn + ']+';
  const range = one + '[-~～至到]' + one;
  const body = '(?:' + range + '(?:[、和与]' + range + ')*'
    + '|' + one + '(?:[、和与]' + one + ')+)';
  return new RegExp(body + '节', 'g');
}

// 正文裸书名/裸「书卷+章」提及（「哥林多后书」「罗马八章」——不带节号，故不成引用）：
// 不包成链接，只在本行内作弱上下文，供其后相对引用归属书卷/章号（反馈 #27 #28）。
// 约束：① 本行内被后续全书引用覆盖、不跨行延续（防描述性章节提及污染后续行）；
//      ② 裸书名只收「全名形态」别名（以 书/记/篇/音/传/录 收尾）——先知与使徒的简称
//         （约书亚/撒迦利亚/约翰/雅各/马可/路加…）同时是人名，收进来会把正文里的人名
//         讨论误当成书卷上下文（撒迦利亚书三章满篇「约书亚」→ 全错链到约书亚记）；
//      ③ 「书卷+章」分支必须排在裸书名之前——否则 alternation 先用单词缩写命中
//         「罗马八章」里的「罗」，裸章分支就永远排不上了
// （缓存：别名表只在 books.json 加载时变一次（init 里重建 _refAliasesSorted），
//  大正则编译一次约 40μs、逐行渲染重建会白烧——983 行实测占总耗时近半）
let _bareMentionRe = null;
function buildBareMentionRegex() {
  if (_bareMentionRe) return _bareMentionRe;
  const cn = '一二三四五六七八九十百零〇○';
  const aliasAlt = _refAliasesSorted.map(escapeRegex).join('|');
  const nameAlt = _refAliasesSorted.filter(a => a.length >= 2 && /[书记篇音传录]$/.test(a)).map(escapeRegex).join('|');
  // 「书卷+章」：诗篇的章习惯称「篇」（「诗篇一百零七篇二至六节」）——只给诗篇开「篇」，
  // 其他书卷不认（「但第八篇」的「但」是连词，认了会错当但以理书第八章）
  const bareChap = '(?:诗篇|诗)第?[' + cn + ']+篇(?![0-9])'
    + '|(?:' + aliasAlt + ')第?[' + cn + ']+章(?![0-9' + cn + '])';
  // 裸「N篇」：诗篇目录式列举常省略前缀（「诗篇七十三篇…，七十四篇二至三节」），
  // 由处理端按当前上下文限定为诗篇（其他书卷里「第八篇」是篇目编号，不是章提及）
  const barePian = '第?[' + cn + ']+篇(?![0-9])';
  // 裸书名：后面直接跟中文数字时通常是别的东西（「罗马八章」的八章），
  // 但「约翰二书七节」「犹大书二十节」这类单章书卷的裸节号要认（cn 后紧跟「节」才放行）
  const bareName = '(?:' + nameAlt + ')(?![0-9章:：])(?![' + cn + '](?!节))';
  _bareMentionRe = new RegExp(bareChap + '|' + barePian + '|' + bareName, 'g');
  return _bareMentionRe;
}

// 引文剥离：正文引号用 “”/‘’/「」/『』，中英引号都剥——引文里的句号不是正文句末，
// 不剥会把「说，“…。”」当成本句结束（反馈 #31 的 马太十三章…（21））
const QUOTE_STRIP_RE = /“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"]*"|'[^']*'/g;
function stripQuoteText(s) { return (s || '').replace(QUOTE_STRIP_RE, ''); }

// 提及与引用之间是否隔着正文句子（已剥引号）：
// 。！？ 且其后不跟左括号（「…蒙拣选。（弗一4，）」是句末+括注式引用，仍属该句）。
// 分号本身不断（反馈 #30 的「…所用的辞；乃是祂用了『撒但会堂』这个辞。（二9。）」）；
// 但分号后若还接着成段论述（>20 字），说明已经换了话题，照旧判跨句
// （「马太十章…乃是爱情；这里十六章…（22，旧译本）」应归十六章，不能沿用十章）
function hasSentenceBreak(s) {
  // 分号后紧跟左括号（「…泉源；（14；）」）属分号+括注引用，与句末+括注同理，不拆
  const parts = (s || '').split(/[；;](?![（(])/);
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i].replace(/\s/g, '').length > 20) return true;
    if (/[。！？](?![（(])/.test(parts[i])) return true;
  }
  return /[。！？](?![（(])/.test(parts[parts.length - 1]);
}

// 纯阿拉伯节相对引用要求右边界为分隔符/句末标点，防误匹配词中/日期数字（如 1920年、25章）
const REL_DIGIT_RIGHT = /[\s，,、;；。！？）)」』》…]/;

// 跨章范围（八章二十七节至九章一节）之后的裸节号按「就近边界」归章（同距取首章）：
// 可8:27～9:1 后的（27）（28）→ 可8；撒上1:1～2:11 后的十八至二十一节 → 撒上2
function rangeChapterFor(span, v) {
  if (!span) return 0;
  const dFirst = Math.abs(v - span.firstV);
  const dLast = Math.abs(v - span.lastV);
  return dLast < dFirst ? span.lastCh : span.firstCh;
}

// 书卷缩写 → 章数（books.json），用于过滤书卷推断错误的相对引用（如「弗32:28」弗只有6章）
let _bookChaptersMap = null;
function bookChapterCount(acronym) {
  if (!_bookChaptersMap) {
    _bookChaptersMap = {};
    (state.books || []).forEach(b => { _bookChaptersMap[b.acronym] = b.chapters; });
  }
  return _bookChaptersMap[acronym] || 0;
}

// 书卷缩写 + 章 → 该章最大节号（bible-text 键派生，懒建一次缓存）。
// 跨章范围（十章二十八节至十二章二十四节）展开中间整章时需要；bibleText 未加载时返回 0（调用方退化处理）
let _chapterVersesMap = null;
function chapterVerseCount(acronym, chapter) {
  if (!_chapterVersesMap) {
    _chapterVersesMap = {};
    for (const key of Object.keys(state.bibleText || {})) {
      const m = key.match(/^([^\d]+)(\d+):(\d+)/);
      if (!m) continue;
      const k = m[1] + m[2], v = +m[3];
      if (!(_chapterVersesMap[k] >= v)) _chapterVersesMap[k] = v;
    }
  }
  return _chapterVersesMap[acronym + chapter] || 0;
}

// 跨章范围逐节展开：首章「起节→章末」+ 中间章整章 + 末章「1→止节」（章末节号未知时只给显式节）
function expandRefChunks(acronym, chunks, emit) {
  const first = chunks[0], last = chunks[chunks.length - 1];
  if (chunks.length === 1) { first.verses.forEach((v) => emit(first.chapter, v)); return; }
  first.verses.forEach((v) => emit(first.chapter, v));
  const firstEnd = chapterVerseCount(acronym, first.chapter);
  if (firstEnd) for (let v = first.verses[first.verses.length - 1] + 1; v <= firstEnd; v++) emit(first.chapter, v);
  for (let ch = first.chapter + 1; ch < last.chapter; ch++) {
    const n = chapterVerseCount(acronym, ch);
    for (let v = 1; v <= n; v++) emit(ch, v);   // n=0（bibleText 未加载）时不展开中间章
  }
  for (let v = 1; v <= last.verses[0]; v++) emit(last.chapter, v);
  last.verses.slice(1).forEach((v) => emit(last.chapter, v));
}

// 相对引用解析出的节必须真实存在于经文数据（防书卷/节号推断错误给出错误链接）；
// bibleText 未加载（如 lr/书报/听抄模块直进）时跳过校验，重渲染后生效
function verseKeyExists(key) {
  const bt = state.bibleText;
  if (!bt) return true;
  const base = key.replace(/[上下]$/, '').replace(/～\d+.*$/, '');
  if (bt[base]) return true;
  if (bt[base + '上'] || bt[base + '下']) return true;
  return false;
}

// carry（可选）：跨行/跨段的书卷上下文——听抄正文逐行渲染，引用常出现在段首无书卷前缀
// （如「（四24，约壹一5，四8、16）」的 四24，其书卷 约 来自上一段的「约一12」）。
// 传入时以其为初始上下文，函数结束时把最新上下文写回，供下一行沿用。
function detectRefs(text, defaultAcronym, carry) {
  text = text || '';
  const fullRe = buildRefRegex();
  const relRe = buildRelativeRefRegex();
  const relChapRe = buildRelativeChapterRefRegex();
  const relSeqRe = buildRelativeVerseSeqRegex();
  const bareRe = buildBareMentionRegex();
  const refs = [];
  // 本行内裸书名/裸章弱上下文（供其后相对引用归属；全书引用处理后清除，不写回 carry）。
  // weakChFresh：裸章刚给出章号（此时纯阿拉伯节号归它）；一旦本行又出现带章号的
  // 引用（相对或全书），章号以最新那个为准，防「但以理七章…（二32，39上）」的
  // 39上 被后面那句裸章提及抢成 7:39。weakEnd：弱上下文生效范围的起点（不跨句）
  let weakAcr = null, weakCh = null, weakChFresh = false, weakEnd = -1;
  // 章上下文的建立位置（供相对节序列用）：必须来自本行且同句——
  // 跨行（carry）或跨句的旧章号与当前话题未必同卷（「…加拉太四章十九节。…在十三至二十七节」
  // 里的十三至二十七节其实仍在讲约壹），宁可少链也不给错链
  let chapEnd = -1, chapFromLine = false;
  // 跨章范围（「八章二十七节至九章一节」）之后的裸节号归属：按「就近边界」判定——
  // 续节离首章起节近取首章、离末章止节近取末章（两种真实语料都覆盖：
  // 可8:27～9:1 后续（27）（28）→ 可8；撒上1:1～2:11 后续十八至二十一节 → 撒上2）
  let rangeCtx = null;
  let curAcronym = (carry && carry.acronym) || defaultAcronym || null,
    curChapter = (carry && carry.chapter) || null;
  fullRe.lastIndex = 0;
  let segStart = 0;
  let m;
  for (;;) {
    const nextFull = fullRe.exec(text);
    const segEnd = nextFull ? nextFull.index : text.length;
    // 上一引用之后、下一引用之前：扫描相对引用（无上下文则不识别）
    if (curAcronym && segStart < segEnd) {
      const seg = text.slice(segStart, segEnd);
      // 候选按位置合并：章节式（需相对上下文）与 中文章+阿拉伯节/纯阿拉伯节 两种相对引用
      // 统一从左到右消费，保证 curChapter 上下文推进顺序与文本一致
      const cands = [];
      relChapRe.lastIndex = 0;
      let cm;
      while ((cm = relChapRe.exec(seg)) !== null) cands.push({ i: cm.index, body: cm[0], chap: true });
      relRe.lastIndex = 0;
      let rm;
      while ((rm = relRe.exec(seg)) !== null) cands.push({ i: rm.index, body: rm[0], chap: false });
      relSeqRe.lastIndex = 0;
      let sm;
      while ((sm = relSeqRe.exec(seg)) !== null) cands.push({ i: sm.index, body: sm[0], seq: true });
      bareRe.lastIndex = 0;
      let bm;
      while ((bm = bareRe.exec(seg)) !== null) cands.push({ i: bm.index, body: bm[0], bare: true });
      cands.sort((a, b) => a.i - b.i);
      let coveredUntil = -1;   // 章节式引用已覆盖到的绝对位置（相对式候选不重复包裹）
      for (const cand of cands) {
        const absStart = segStart + cand.i;
        const absEnd = absStart + cand.body.length;
        if (absStart < coveredUntil) continue;
        if (cand.bare) {
          // 裸书名/裸章：只建弱上下文、不包链接；章号越界（「罗马六十章」）不采信
          let hitAlias = null;
          for (const a of _refAliasesSorted) if (cand.body.startsWith(a)) { hitAlias = a; break; }
          // 裸「N篇」（无书卷前缀）只在当前话题是诗篇时认作章提及——诗篇目录式列举
          // 常省略「诗篇」（「诗篇七十三篇…，七十四篇二至三节」）
          const barePianOnly = !hitAlias && /^第?[一二三四五六七八九十百零〇○]+篇$/.test(cand.body);
          if (barePianOnly && weakAcr !== '诗' && curAcronym !== '诗') continue;
          const acr = hitAlias ? REF_ALIASES[hitAlias] : (barePianOnly ? '诗' : null);
          const rest = cand.body.slice(hitAlias ? hitAlias.length : 0);
          const chM = rest.match(/^第?([一二三四五六七八九十百零〇○]+)(?:章|篇)$/);
          const ch = chM ? cnToInt(chM[1]) : null;
          const maxCh = acr ? bookChapterCount(acr) : 0;
          if (!acr || (ch && maxCh && ch > maxCh)) continue;
          weakAcr = acr;
          // 不带章号的裸书名（「哥林多后书」「约翰福音」）说明话题换了卷，此前记录的章号
          // 属于别的书卷，不能再给裸节号用（「诗篇三十六篇…。…约翰福音…一章四节」）
          if (ch) { weakCh = ch; weakChFresh = true; chapEnd = absEnd; chapFromLine = true; rangeCtx = null; }
          else if (bookChapterCount(acr) === 1) {
            // 单章书卷（约贰/约参/犹/门/俄）只有书名时章号唯一：「约翰二书七节，九至十一节」→ 第 1 章
            weakCh = 1; weakChFresh = true; chapEnd = absEnd; chapFromLine = true;
          } else {
            // 只有书名没有章（「约翰二书七节」「哥林多后书」）：话题换了卷且章号未知，
            // 此前的章上下文（多为上一卷）不能再给裸节范围用
            weakCh = null; weakChFresh = false; chapFromLine = false; chapEnd = -1;
          }
          weakEnd = absEnd;
          coveredUntil = absEnd;
          continue;
        }
        // 弱上下文不跨句：提及与引用之间隔着正文句子（先剥掉引号内的引用文），
        // 说明该提及只是行文顺带旁及（「彼前三章二十节追溯创世记中洪水所预表的浸水」
        // ——后面的（十三3）仍属出埃及记），不跨句则旁及的别卷会把本卷引用劫走。
        // 句末标点后紧跟左括号属「句末+括注」引用式（「…蒙拣选。（弗一4，）」「（10，）…；（14；）」），
        // 引用仍属该句，不算跨句。分号不判跨句：分号连接的并列分句仍是同一论述
        // （「…赞同主耶稣在启示录里所用的辞；乃是祂用了『撒但会堂』这个辞。（二9。）」，
        //  反馈 #30——分号处断开会把 二9 掉回上一段的书卷）
        // 正文引号用 “”/‘’/「」/『』，中英引号都剥，否则引文里的句号会被当正文句末
        if (weakAcr && weakEnd >= 0) {
          const between = stripQuoteText(text.slice(weakEnd, absStart));
          if (hasSentenceBreak(between)) { weakAcr = null; weakCh = null; weakChFresh = false; }
        }
        if (cand.seq) {
          // 相对节序列：章上下文取「本行裸章提及（新鲜）」→「最近引用的章」→「裸章」
          const before = text[absStart - 1];
          if (before && /[一二三四五六七八九十百零〇○\d章第]/.test(before)) continue;
          if (!chapFromLine || chapEnd < 0) continue;
          if (hasSentenceBreak(stripQuoteText(text.slice(chapEnd, absStart)))) continue;
          const verses = parseVerseSeq(cand.body);
          if (!verses || !verses.length) continue;
          const ch = weakChFresh ? weakCh : (rangeChapterFor(rangeCtx, verses[0]) || curChapter || weakCh);
          if (!ch) continue;
          // 章号来自本行裸章提及时，书卷也优先用它（马太十三章…五至六节 = 太13:5～6）
          const tryList = [];
          if (weakChFresh && weakAcr) tryList.push(weakAcr);
          for (const t of [curAcronym, defaultAcronym]) if (t && tryList.indexOf(t) < 0) tryList.push(t);
          let acr = null;
          for (const tryAcr of tryList) {
            const maxCh = bookChapterCount(tryAcr);
            if (maxCh && ch > maxCh) continue;
            if (!verseKeyExists(`${tryAcr}${ch}:${verses[0]}`)) continue;
            if (!verseKeyExists(`${tryAcr}${ch}:${verses[verses.length - 1]}`)) continue;
            acr = tryAcr; break;
          }
          if (!acr) continue;
          const consecutive = verses.every((v, i) => i === 0 || v === verses[i - 1] + 1);
          const refText = consecutive && verses.length > 1
            ? `${acr}${ch}:${verses[0]}～${verses[verses.length - 1]}`
            : `${acr}${ch}:${verses.join('、')}`;
          refs.push({ start: absStart, end: absEnd, refText });
          // 只刷新弱上下文，不提升为 curAcronym/curChapter——节序列是「沿用本章」，
          // 升级成强上下文会把后面别的书卷的相对引用劫走（「诗篇三十六篇八至九节…
          // …一章四节」的后者其实是本篇所属的约翰福音）
          weakAcr = acr; weakCh = ch; weakChFresh = true; weakEnd = absEnd;
          chapEnd = absEnd; chapFromLine = true; rangeCtx = null;
          coveredUntil = absEnd;
          continue;
        }
        if (cand.chap) {
          // 左边界：前面不能是数字/章/第（防从「…十二章」中段截出）；
          // 右边界：匹配须以「节/上/下」收尾，或以标点/空白/文末收尾
          //（防「第三章第二段」的「二」被当节号）
          const before = text[absStart - 1];
          if (before && /[一二三四五六七八九十百零〇○\d章第]/.test(before)) continue;
          const after = text[absEnd];
          if (!/[节上下]$/.test(cand.body) && after && !REL_DIGIT_RIGHT.test(after)) continue;
          // 书卷归属：优先「最近上下文书卷」，其章越界/节不存在时回退 defaultAcronym
          // （生命读经正文=篇目所属卷、注解=注解所在书卷）——正文常先提别的卷再回到本卷
          let acr = curAcronym, parsed = null;
          let tryList = defaultAcronym && defaultAcronym !== curAcronym ? [curAcronym, defaultAcronym] : [curAcronym];
          if (weakAcr && tryList.indexOf(weakAcr) < 0) tryList.unshift(weakAcr);
          for (const tryAcr of tryList) {
            const p = parseRefTail(tryAcr, cand.body, null);
            if (!p || !p.chapter) continue;
            const maxCh = bookChapterCount(tryAcr);
            const chs = p.chunks ? p.chunks.map((c) => c.chapter) : [p.chapter];
            if (maxCh && chs.some((c) => c > maxCh)) continue;
            const firstV = p.chunks ? p.chunks[0].verses[0] : (p.verses ? p.verses[0] : null);
            const probe = p.key || (firstV ? `${tryAcr}${chs[0]}:${firstV}` : '');
            if (!probe || !verseKeyExists(probe)) continue;
            acr = tryAcr; parsed = p; break;
          }
          if (!parsed) continue;
          // data-refs 用完整规范引用（补书卷前缀），点击弹窗可直接解析
          refs.push({ start: absStart, end: absEnd, refText: acr + cand.body });
          curAcronym = acr;
          curChapter = parsed.chapter;
          rangeCtx = parsed.span || null;
          chapEnd = absEnd; chapFromLine = true;
          weakChFresh = false;   // 带章号的引用已建立章上下文，优先于此前的裸章提及
          coveredUntil = absEnd;
          continue;
        }
        const body = cand.body;
        // 左边界须为分隔符/标点/文本开头，避免误匹配词中数字；
        // 纯数字形式不接在「:」后（防 25:11 被拆出 11 误判为相对引用）
        const before = text[absStart - 1];
        if (before) {
          const leftOk = /^\d/.test(body)
            ? /[\s，,、;；（(「『"“—–]/.test(before)
            : /[\s，,、;；：:（(「『"“—–]/.test(before);
          if (!leftOk) continue;
        }
        if (/^\d/.test(body) && absEnd < text.length) {
          // 纯阿拉伯节须以分隔符/句末结尾（防 1920年、25章 之类被误判）
          if (!REL_DIGIT_RIGHT.test(text[absEnd])) continue;
        }
        const half = /[上下]$/.test(body) ? body.slice(-1) : '';
        const core = half ? body.slice(0, -1) : body;
        // 上下半节范围（一4下～5上 / 4下～5上）：按整节范围，key 不带半节（verseKeyExists 按首节校验）
        const mr = body.match(/^([一二三四五六七八九十百零〇○]+)?(\d+)[上下]?[-~～](\d+)[上下]?$/);
        const mm = mr ? null : core.match(/^([一二三四五六七八九十百零〇○]+)?(\d+)(?:[-~～](\d+))?$/);
        if (!mr && !mm) continue;
        const ch = (mr ? mr[1] : mm[1]) ? cnToInt(mr ? mr[1] : mm[1])
          : (weakChFresh ? weakCh
            : (rangeChapterFor(rangeCtx, +(mr ? mr[2] : mm[2])) || curChapter || weakCh));
        if (!ch) continue;
        // 章越界 → 书卷推断错误（如 弗 的文章里裸写「一一九66」实为诗篇），不包裹以免给出错误链接；
        // 带显式章号的写法（二五11）在最近上下文不成立时回退 defaultAcronym（同章节式相对引用）
        const cnPrefix = mr ? mr[1] : mm[1];
        let acr = curAcronym, key = '';
        let tryList = cnPrefix && defaultAcronym && defaultAcronym !== curAcronym ? [curAcronym, defaultAcronym] : [curAcronym];
        if (weakAcr && tryList.indexOf(weakAcr) < 0) tryList.unshift(weakAcr);
        for (const tryAcr of tryList) {
          const maxCh = bookChapterCount(tryAcr);
          if (maxCh && ch > maxCh) continue;
          // data-refs 用完整规范引用（书卷前缀），点击弹窗可直接解析
          const k = mr
            ? `${tryAcr}${ch}:${mr[2]}～${mr[3]}`
            : `${tryAcr}${ch}:${mm[2]}${half}` + (mm[3] ? `～${mm[3]}` : '');
          if (!verseKeyExists(k)) continue;
          acr = tryAcr; key = k; break;
        }
        if (!key) continue;
        refs.push({ start: absStart, end: absEnd, refText: key });
        curAcronym = acr;
        if (cnPrefix) { curChapter = ch; weakChFresh = false; chapEnd = absEnd; chapFromLine = true; rangeCtx = null; }
      }
    }
    if (!nextFull) break;
    const start = nextFull.index, end = nextFull.index + nextFull[0].length;
    const alias = nextFull[1];
    const aliasBook = alias ? REF_ALIASES[alias] : null;
    // 章数越界 → 书卷别名是被后缀误匹配的（如「路加十七章」别名缺失时把「加」当加拉太书，
    // 加仅 6 章却有 17 章）→ 死链：不包裹，也不建立引用上下文（防污染后续相对引用）
    let fullChapter = null, fullSpan = null;
    if (aliasBook) {
      const fr = parseRefTail(aliasBook, nextFull[2], null);
      if (fr && fr.chapter) fullChapter = fr.chapter;
      if (fr && fr.span) fullSpan = fr.span;
    }
    const aliasMaxCh = aliasBook ? bookChapterCount(aliasBook) : 0;
    // 「篇」只在诗篇成立（诗篇的章称篇）；其他书卷的「第N篇」是篇目编号，不是章引用——
    // parseRefTail 会拒绝，但不能让它落到下面的 push 变成死链，故在此跳过（同别名越界处理）
    if (aliasBook && aliasBook !== PSALM_ACRONYM && /篇/.test(nextFull[2] || '')) {
      segStart = start + (alias ? alias.length : nextFull[0].length);
      continue;
    }
    if (fullChapter && aliasMaxCh && fullChapter > aliasMaxCh) {
      // 章数越界 → 别名多半是词的一部分（「但二十三章…」的「但=but」）或后缀误匹配：
      // 不按该卷包裹、也不据此建立上下文；只跳过别名本身，让「X章Y节」走相对引用
      // （以最近上下文/defaultAcronym 归属，仍解不出则不包裹）
      segStart = start + (alias ? alias.length : nextFull[0].length);
      continue;
    }
    // refText = 匹配到的原文；书名号「》」只是书名包裹符，不进弹窗标题/出处文案
    refs.push({ start, end, refText: nextFull[0].replace('》', '') });
    // 全书引用建立上下文，供后续相对引用使用
    // 必须用正则实际匹配到的别名（捕获组 1）：正则可能回溯到较短别名
    // （如「约一14」实际是 约 + 一14），用 startsWith 反查会取到最长别名而错判书卷
    if (aliasBook) {
      curAcronym = aliasBook;
      if (fullChapter) {
        curChapter = fullChapter; rangeCtx = fullSpan;
        chapEnd = end; chapFromLine = true;
      }
    }
    segStart = end;
    weakAcr = null; weakCh = null; weakChFresh = false;   // 全书引用是最强上下文，覆盖此前的裸书名弱上下文
  }
  refs.sort((a, b) => a.start - b.start);
  if (carry) { carry.acronym = curAcronym; carry.chapter = curChapter; }
  return refs;
}

// 纯文本 → HTML，把经文引用包成 <span class="ref-link">；defaultAcronym 提供相对引用的默认书卷
function linkifyRefs(text, defaultAcronym) {
  const refs = detectRefs(text || '', defaultAcronym);
  if (!refs.length) return escapeHtml(text || '');
  let html = '', cursor = 0;
  for (const r of refs) {
    if (r.start > cursor) html += escapeHtml(text.slice(cursor, r.start));
    html += `<span class="ref-link" data-refs="${escapeHtml(r.refText)}">${escapeHtml(text.slice(r.start, r.end))}</span>`;
    cursor = r.end;
  }
  html += escapeHtml(text.slice(cursor));
  return html;
}

// 渲染生命读经正文：经文引用包 ref-link，同时叠加标注 mark
// 判断生命读经某行是否为标题，返回层级（null=正文）
// 恢复版生命读经大纲编号共 10 级（编号可多位）：
//   0=短行无编号小节  1=壹 2=一 3=１ 4=ａ（裸格式）
//   5=（一）6=（１）7=（ａ）（括号格式）  8=《一》9=《１》10=《ａ》（书名号格式）
function detectLrHeading(line) {
  const t = line.trim();
  if (!t) return null;
  // 分隔线（---、=== 等纯符号行）不是标题
  if (/^[-—─=*_·●○•]+$/.test(t)) return null;
  // 裸格式：壹/一/１/ａ + 空格（level 1-4，编号支持多位如「十一」「１０」；空格兼容全角/半角）
  if (/^[壹贰叁肆伍陆柒捌玖拾]+[\u3000 ]+/.test(t)) return { level: 1 };
  if (/^[一二三四五六七八九十]+[\u3000 ]+/.test(t)) return { level: 2 };
  if (/^[０-９]+[\u3000 ]+/.test(t)) return { level: 3 };
  if (/^[ａ-ｚ][\u3000 ]+/.test(t)) return { level: 4 };
  // 括号格式：（一）（１）（ａ）（level 5-7）
  if (/^（[一二三四五六七八九十百零〇○]+）[\u3000 ]+/.test(t)) return { level: 5 };
  if (/^（[０-９]+）[\u3000 ]+/.test(t)) return { level: 6 };
  if (/^（[ａ-ｚ]）[\u3000 ]+/.test(t)) return { level: 7 };
  // 书名号格式：《一》《１》《ａ》（level 8-10）
  if (/^《[一二三四五六七八九十]+》[\u3000 ]+/.test(t)) return { level: 8 };
  if (/^《[０-９]+》[\u3000 ]+/.test(t)) return { level: 9 };
  if (/^《[ａ-ｚ]》[\u3000 ]+/.test(t)) return { level: 10 };
  // 短行小标题：2-12 字、无标点结尾、无括号/书名号
  if (t.length >= 2 && t.length <= 12 && !/[。，；：？！、」』）】]$/.test(t) && !/[（(【[《]/.test(t)) {
    return { level: 0 };
  }
  return null;
}

// 生命读经标题扫描（只供生命读经正文/TOC 共用，书报与听抄仍走 detectLrHeading 原规则）：
// 在编号式/短行标题之外，补识别「独立成行的经节短语式小标题」——命根子：
//   无编号、13–30 字、尾部无标点、不含括号书名号，且上下相邻非空行都是 >40 字长段。
// 例：歌罗西书·生命读经第十八篇「丰丰富富的在悟性上有充分的确信」(15字)。
// 上下长段是结构信号（短语可能内嵌在正文段落里，只有独立成行才认），避免放宽字数阈值误伤正文。
function scanLrHeadings(content) {
  const lines = (content || '').split('\n');
  const out = lines.map(line => ({ line, heading: detectLrHeading(line) }));
  // 非空行下标（找上下相邻非空行用）
  const nonEmpty = [];
  for (let i = 0; i < lines.length; i++) if (lines[i].trim() !== '') nonEmpty.push(i);
  for (let k = 0; k < nonEmpty.length; k++) {
    const i = nonEmpty[k];
    if (out[i].heading) continue;   // 已被编号式/短行规则命中
    const t = lines[i].trim();
    if (t.length < 13 || t.length > 30) continue;
    if (/[。，；：？！、」』）】]$/.test(t)) continue;
    if (/[（(【[《]/.test(t)) continue;
    const prev = k > 0 ? lines[nonEmpty[k - 1]].trim() : '';
    const next = k < nonEmpty.length - 1 ? lines[nonEmpty[k + 1]].trim() : '';
    if (prev.length > 40 && next.length > 40) out[i].heading = { level: 0 };
  }
  return out;
}
// persons 可选：人物链接片段 [{start,end,pid}]，与经文引用重叠时以经文引用为准（不套两层链接）
function renderLrLine(parent, text, baseOffset, annotations, defaultAcronym, carry, persons, fnNums) {
  const refs = detectRefs(text || '', defaultAcronym, carry);
  let segs = refs;
  if (persons && persons.length) {
    segs = refs.map(r => ({ start: r.start, end: r.end, refText: r.refText }));
    for (const p of persons) {
      if (segs.some(s => p.start < s.end && s.start < p.end)) continue;
      segs.push(p);
    }
    segs.sort((a, b) => a.start - b.start);
  }
  // 书报的裸注号（「一本书3」的 3）：小号上标降级，不可点。用 span 不用 <sup>——
  // plainOffset 统计行内偏移时会跳过 SUP（那是给经文 {N} 标记用的，标记不占源文本），
  // 而书报的注号本身就是源文本字符，跳过就会让标注坐标整体错位
  if (fnNums && fnNums.size) {
    const adds = [];
    const re = /[\u4e00-\u9fff]([0-9]{1,2})(?![0-9年月日章節节篇％%])/g;
    let fm;
    while ((fm = re.exec(text)) !== null) {
      if (!fnNums.has(+fm[1])) continue;
      const start = fm.index + 1, end = start + fm[1].length;
      if (segs.some(s => start < s.end && s.start < end)) continue;
      adds.push({ start, end, fn: +fm[1] });
    }
    if (adds.length) segs = segs.concat(adds).sort((a, b) => a.start - b.start);
  }
  let cursor = 0;
  const appendText = (t, base) => {
    if (!annotations.length) parent.appendChild(document.createTextNode(t));
    else renderTextWithMarks(parent, t, base, annotations);
  };
  for (const s of segs) {
    if (s.start > cursor) appendText(text.slice(cursor, s.start), baseOffset + cursor);
    const span = document.createElement('span');
    if (s.fn !== undefined) span.className = 'bk-fn';
    else if (s.refText !== undefined) { span.className = 'ref-link'; span.dataset.refs = s.refText; }
    else { span.className = 'person-link'; span.dataset.person = s.pid; }
    span.textContent = text.slice(s.start, s.end);
    parent.appendChild(span);
    cursor = s.end;
  }
  if (cursor < text.length) appendText(text.slice(cursor), baseOffset + cursor);
}

function renderLrContent(parent, content, annotations, idPrefix, defaultAcronym) {
  const lines = (content || '').split('\n');
  const scanned = scanLrHeadings(content);
  let offset = 0;
  let hIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') { offset += line.length + 1; continue; }
    const heading = scanned[i] && scanned[i].heading;
    const div = document.createElement('div');
    div.className = heading ? `lr-head lr-h${heading.level}` : 'lr-para';
    // 记录该行在源 content 中的偏移（含换行），供 plainOffset 做选区偏移换算，
    // 保证选区坐标与渲染 baseOffset / 自愈 plain 同一坐标系（源 content 含空行）
    div.dataset.base = offset;
    if (heading && idPrefix) {
      div.id = `${idPrefix}-${hIdx}`;
      hIdx++;
    }
    renderLrLine(div, line, offset, annotations, defaultAcronym);
    parent.appendChild(div);
    offset += line.length + 1;
  }
}

// 提取生命读经纲目（返回 [{level, text}]）
function extractLrHeadings(content) {
  return scanLrHeadings(content).filter(h => h.heading).map(h => ({ level: h.heading.level, text: h.line.trim() }));
}

// 渲染纲目索引（点击滚动到对应标题）
// 把带标记的经文文本转成 HTML（保留 {N}/[a] 为可点击上标，key 供弹窗查注解/串珠）
function markedToHtml(marked, key) {
  const { segments } = parseMarkedText(marked || '');
  let html = '';
  for (const seg of segments) {
    if (seg.type === 'fn') html += `<sup class="fn-ref" data-fn="${seg.n}" data-key="${escapeHtml(key)}">${seg.n}</sup>`;
    else if (seg.type === 'xref') html += `<sup class="xref-ref" data-xref="${seg.letter}" data-key="${escapeHtml(key)}">${seg.letter}</sup>`;
    else html += escapeHtml(seg.text);
  }
  return html;
}

async function showRefsPopup(title, refString, withOpen) {
  // 生命读经/听抄/书报直进时经文数据未加载（4 文件共 ~8.7MB，慢网首拉可达数十秒）：
  // 先弹「加载中」占位，补载完成后原位替换（replace 不把占位层压入弹窗栈）；
  // 用户在加载期间关掉弹窗则不再重开
  let lazy = false;
  if (!state.bibleText) {
    openPopup(title, '<div class="empty-hint">经文加载中…</div>');
    lazy = true;
    await ensureBibleData();
    if ($('popup').hidden) return;
  }
  const refs = resolveRefString(refString);
  let html = `<div style="color:var(--text-muted);font-size:13px;margin-bottom:8px">${escapeHtml(refString)}</div>`;
  let found = 0;
  for (const ref of refs) {
    const verseText = (state.bibleText || {})[ref];
    if (verseText) {
      html += `<div class="popup-verse"><span class="pv-ref">${escapeHtml(ref)}</span><span class="pv-text">${markedToHtml(verseText, ref)}</span></div>`;
      found++;
    }
  }
  if (!found) html += '<div class="empty-hint">未收录此经文</div>';
  // 阅读器正文（生命读经/书报/听抄/专题）里点引用：补一个「打开出处」——进读经模块该节
  // （弹窗只是预览，想划线得回到读经模块；读经模块自己的引用不传 withOpen，避免原地跳）
  const firstKey = refs.find(k => (state.bibleText || {})[k]);
  if (withOpen && firstKey) {
    html += `<div class="popup-actions"><button class="popup-btn primary" id="refOpenSrc">打开出处 ›</button></div>`;
  }
  // lazy 时 replace：原位替换占位层不入栈；非 lazy（bible 模块弹窗已开，如注脚弹窗内点引用）
  // 保持既有压栈行为——返回键可回注脚弹窗
  openPopup(title, html, lazy ? { replace: true } : undefined);
  const openSrc = $('refOpenSrc');
  if (openSrc) {
    openSrc.addEventListener('click', () => {
      closePopup();
      jumpToRefKey(firstKey);
    });
  }
}

// 规范键（创1:1 / 创1:2上）→ 读经模块该章该节（弹窗「打开出处」用）
function jumpToRefKey(key) {
  const m = String(key || '').match(/^([^\d]+)(\d+):(\d+)([上下]?)$/);
  if (!m) return;
  const book = state.books.find(b => b.acronym === m[1]);
  if (!book) return;
  enterModule('bible').then(async () => {
    if (!state.currentBook || state.currentBook.index !== book.index) await selectBook(book.index, +m[2]);
    else if (state.currentChapter !== +m[2]) await selectChapter(+m[2]);
    jumpToVerse(+m[2], +m[3], m[4] || '');
  });
}

function escapeHtml(s) {
  // 引号必须转义：本函数不仅用于文本上下文，还用于 value="…"/data-refs="…" 等 HTML 属性拼接，
  // 云同步来的数据（a.id/a.title 等）若含引号可属性逃逸 → XSS
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ============ 全局轻提示（版本更新 / 公告） ============ */
let _noticeTimer = null;
let _latestAnnouncements = [];

function noticeState() {
  const raw = load(LS_NOTICE_STATE, {}) || {};
  return {
    skippedUpdateVersion: typeof raw.skippedUpdateVersion === 'string' ? raw.skippedUpdateVersion : '',
    dismissedAnnouncements: Array.isArray(raw.dismissedAnnouncements) ? raw.dismissedAnnouncements.filter(x => typeof x === 'string') : [],
  };
}

function saveNoticeState(next) {
  const cur = noticeState();
  const merged = {
    skippedUpdateVersion: next && 'skippedUpdateVersion' in next ? next.skippedUpdateVersion : cur.skippedUpdateVersion,
    dismissedAnnouncements: next && 'dismissedAnnouncements' in next ? next.dismissedAnnouncements : cur.dismissedAnnouncements,
  };
  save(LS_NOTICE_STATE, merged);
}

function announcementsCache() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_ANNOUNCEMENTS_CACHE) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch (e) { return null; }
}

function announcementActive(a, now) {
  if (!a || typeof a !== 'object' || !a.id || !a.title) return false;
  const t = now || Date.now();
  const pub = Date.parse(a.publishedAt || '');
  const exp = Date.parse(a.expiresAt || '');
  if (Number.isFinite(pub) && pub > t) return false;
  if (Number.isFinite(exp) && exp <= t) return false;
  return true;
}

function latestAnnouncement() {
  const st = noticeState();
  const dismissed = new Set(st.dismissedAnnouncements);
  return (_latestAnnouncements || []).filter(a => announcementActive(a) && !dismissed.has(a.id))
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')))[0] || null;
}

function noticeActionAllowed(action) {
  if (!action || action.kind !== 'route' || typeof action.value !== 'string') return false;
  return /^#\/(?:offline|topic\/vitality8|bible\/\d+\/\d+|lr\/\d+\/\d+|book\/[a-z0-9_-]+\/\d+\/\d+\/\d+|morning\/[^/]+\/\d+|audio\/[a-z0-9_-]+\/\d+)$/i.test(action.value);
}

function openNoticeAction(action) {
  if (!noticeActionAllowed(action)) return;
  location.hash = action.value;
}

function closeGlobalNotice(persist, chainNext) {
  const box = $('globalNotice');
  const current = state.notice;
  clearTimeout(_noticeTimer);
  _noticeTimer = null;
  if (box) { box.hidden = true; box.innerHTML = ''; }
  state.notice = null;
  if (persist && current && current.onDismiss) current.onDismiss();
  if (chainNext && !state.notice) { const nextA = latestAnnouncement(); if (nextA) showAnnouncementNotice(nextA); }
}

function noticeKeyOf(a) { return a && a.id ? 'announcement:' + a.id : ''; }

function renderGlobalNotice() {
  const box = $('globalNotice');
  if (!box) return;
  const cur = state.notice;
  if (!cur) { box.hidden = true; box.innerHTML = ''; return; }
  box.innerHTML = `<span class="global-notice-text">${escapeHtml(cur.text)}</span>` +
    (cur.actionLabel ? '<button type="button" class="global-notice-action" data-notice-action></button>' : '') +
    '<button type="button" class="global-notice-close" data-notice-close aria-label="关闭提示">×</button>';
  const text = box.querySelector('.global-notice-text');
  const action = box.querySelector('[data-notice-action]');
  if (text) text.textContent = cur.text;
  if (action) {
    action.textContent = cur.actionLabel;
    action.addEventListener('click', () => {
      const a = state.notice;
      closeGlobalNotice(false, false);
      if (a && a.onAction) a.onAction();
    });
  }
  const close = box.querySelector('[data-notice-close]');
  if (close) close.addEventListener('click', () => closeGlobalNotice(true, true));
  box.hidden = false;
  armGlobalNoticeTimer();
}

// 自动收起计时只在提示真正可见时启动：splash 未隐藏（慢网首屏 >15s）或首页搜索浮层
// 盖住提示条时都不计时，否则公告会在用户看到之前触发 onDismiss、被永久记为已读。
function armGlobalNoticeTimer() {
  const cur = state.notice;
  clearTimeout(_noticeTimer);
  _noticeTimer = null;
  if (!cur || cur.seconds <= 0) return;
  const splash = $('splash');
  if (splash && !splash.classList.contains('hidden')) return;
  if (document.body.classList.contains('home-search-open')) return;
  _noticeTimer = setTimeout(() => {
    if (state.notice && state.notice.key === cur.key) closeGlobalNotice(true, true);
  }, cur.seconds);
}

function showGlobalNotice(notice, force) {
  const cur = state.notice;
  if (cur && cur.key === notice.key && !force) return;
  state.notice = notice;
  renderGlobalNotice();
}

function showUpdateNotice(info) {
  if (!info || !info.hasUpdate || !info.latest || !info.latest.version) return;
  const v = String(info.latest.version);
  if (noticeState().skippedUpdateVersion === v) return;
  showGlobalNotice({
    kind: 'update', key: 'update:' + v, text: `发现新版本 v${v}`,
    actionLabel: '查看', seconds: 15000,
    onAction: () => { saveNoticeState({ skippedUpdateVersion: v }); openUpdateModal({ info }); },
    onDismiss: () => saveNoticeState({ skippedUpdateVersion: v }),
  });
}

function announcementNoticeRecord(a) {
  return {
    kind: 'announcement', key: noticeKeyOf(a), text: a.title,
    actionLabel: '查看', seconds: 15000,
    onAction: () => {
      const st = noticeState();
      if (!st.dismissedAnnouncements.includes(a.id)) saveNoticeState({ dismissedAnnouncements: [...st.dismissedAnnouncements, a.id] });
      const nextA = latestAnnouncement();
      if (nextA && nextA.id !== a.id) showAnnouncementNotice(nextA);
      openAnnouncementModal(a);
    },
    onDismiss: () => {
      const st = noticeState();
      if (!st.dismissedAnnouncements.includes(a.id)) saveNoticeState({ dismissedAnnouncements: [...st.dismissedAnnouncements, a.id] });
    },
  };
}

function showAnnouncementNotice(a) {
  if (!a) return;
  const cur = state.notice;
  if (cur && cur.kind === 'update') return;   // 更新提示优先，公告等提示条空闲再显示
  showGlobalNotice(announcementNoticeRecord(a), true);
}

function openAnnouncementModal(a) {
  const body = `<div class="announcement-body">${escapeHtml(a.body || '')}</div>` +
    (noticeActionAllowed(a.action) ? `<div class="popup-actions"><button class="popup-btn primary" id="announcementGo">${escapeHtml(a.action.label || '查看')}</button></div>` : '');
  openPopup(a.title || '公告', body);
  const go = $('announcementGo');
  if (go) go.addEventListener('click', () => { closePopupAll(); openNoticeAction(a.action); });
}

async function loadAnnouncements() {
  const cached = announcementsCache();
  if (cached && Array.isArray(cached.announcements)) _latestAnnouncements = cached.announcements;
  showAnnouncementNotice(latestAnnouncement());
  try {
    const data = await fetchJSON('data/announcements.json', 10000);
    const list = data && Array.isArray(data.announcements) ? data.announcements : [];
    if (Array.isArray(data && data.announcements)) {
      _latestAnnouncements = list;
      save(LS_ANNOUNCEMENTS_CACHE, { announcements: list });
    }
  } catch (e) { /* 离线或清单未部署：使用缓存；没有缓存就静默 */ }
  state.notices = _latestAnnouncements;
  const a = latestAnnouncement();
  if (!a) {
    if (state.notice && state.notice.kind === 'announcement') closeGlobalNotice(false, false);
    return;
  }
  showAnnouncementNotice(a);
}

function primeGlobalNotice() {
  const cached = announcementsCache();
  if (cached && Array.isArray(cached.announcements)) _latestAnnouncements = cached.announcements;
  const a = latestAnnouncement();
  if (a) showAnnouncementNotice(a);
}

/* ============ 检查更新（update.js） ============ */
let _updateInfo = null; // 最近一次 check 结果：null=未知/失败，{latest, current, hasUpdate}

function updateSettingsBadge() {
  const has = !!(window.BibleStudyUpdate && _updateInfo && _updateInfo.hasUpdate);
  const btn = $('settingsBtn');
  if (btn) btn.classList.toggle('update-dot', has);
}

function closeUpdateModal() {
  $('updateModal').hidden = true;
  lockScroll(false);
}

function renderUpdateModalResult(res) {
  const status = $('updateStatus');
  const body = $('updateBody');
  const action = $('updateAction');
  _updateInfo = res;
  updateSettingsBadge();
  if (!res) {
    status.textContent = '检查失败';
    body.innerHTML = '无法连接更新服务，请检查网络后重试。';
    return;
  }
  const { latest, current, hasUpdate } = res;
  if (!hasUpdate) {
    status.textContent = `已是最新版本 v${current}`;
    return;
  }
  status.textContent = `发现新版本 v${latest.version}（当前 v${current}）`;
  // 「本次更新」：CHANGELOG 用户语言条目（跨版本累计——本地版本之后的全部条目）；
  // 本地过老（不在记录里）时全量展示；本地已是记录最新时回退原始提交信息（更新记录还没补的窗口期）
  const pending = changelogSince(current);
  if (pending.length) {
    body.innerHTML = '<div class="upd-ch">本次更新</div>' +
      pending.map(e => e.items.map(i => `<div class="upd-ch-item">${escapeHtml(i)}</div>`).join('')).join('');
  } else {
    body.innerHTML = escapeHtml(latest.body ? latest.body.slice(0, 500) : '');
  }
  const helpBtn = $('updateHelp');
  if (helpBtn) helpBtn.hidden = false;
  if (!window.BibleStudyUpdate.isNative()) {
    body.innerHTML += '<div class="upd-note">网页版内容会自动更新，刷新页面即可；如需安装 APK 请点下方按钮前往 Releases 下载。</div>';
    action.textContent = '前往 Releases';
  }
  action.hidden = false;
}

function openUpdateModal(opts) {
  const modal = $('updateModal');
  const status = $('updateStatus');
  const body = $('updateBody');
  const progress = $('updateProgress');
  const fill = $('updateFill');
  const percent = $('updatePercent');
  const action = $('updateAction');
  modal.hidden = false;
  lockScroll(true);
  status.textContent = '检查中…';
  body.innerHTML = '';
  progress.hidden = true;
  fill.style.width = '0%';
  percent.textContent = '0%';
  action.hidden = true;
  action.textContent = '下载并安装';
  action.disabled = false;
  $('updateHelp').hidden = true;

  // 轻提示里点「查看」时复用刚查到的结果，不再重复请求更新接口。
  if (opts && opts.info) { renderUpdateModalResult(opts.info); return; }
  window.BibleStudyUpdate.check().then(renderUpdateModalResult);
}

function startUpdateDownload() {
  const status = $('updateStatus');
  const body = $('updateBody');
  const progress = $('updateProgress');
  const fill = $('updateFill');
  const percent = $('updatePercent');
  const action = $('updateAction');
  const isNative = window.BibleStudyUpdate.isNative();
  const latest = _updateInfo && _updateInfo.latest;

  // PWA：直接跳转 Releases 页
  if (!isNative || !latest) {
    if (latest && latest.html_url) window.open(latest.html_url, '_blank');
    closeUpdateModal();
    return;
  }

  action.disabled = true;
  progress.hidden = false;
  status.textContent = latest.version ? `正在下载 bible-study-v${latest.version}.apk…` : '正在下载 APK…';
  body.innerHTML = '';

  window.BibleStudyUpdate.download(latest, (frac) => {
    const p = Math.round(frac * 100);
    fill.style.width = p + '%';
    percent.textContent = p + '%';
  }).then((r) => {
    progress.hidden = true;
    if (r.ok) {
      status.textContent = '安装程序已打开，请在系统弹窗中点击安装。';
      action.hidden = true;
    } else {
      status.textContent = '下载/安装失败：' + r.msg;
      body.innerHTML = r.filePath ? 'APK 已保存，可手动安装：' + escapeHtml(r.filePath) : '';
      action.disabled = false;
      action.textContent = '重试';
    }
  });
}

/* ============ 启动 ============ */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();

/* 启动后静默检查更新：仅原生 APK 执行，避免网页版消耗 GitHub 配额。
   检查成功后写入设置红点与顶部轻提示；用户跳过同一版本后不再主动弹出。 */
function scheduleUpdateCheck() {
  if (!window.BibleStudyUpdate || !window.BibleStudyUpdate.isNative()) return;
  if (window.BIBLE_SKIP_UPDATE) return;
  setTimeout(() => {
    if (!window.BibleStudyUpdate) return;
    if (window.BIBLE_SKIP_UPDATE) return;
    window.BibleStudyUpdate.check().then((res) => {
      _updateInfo = res;
      updateSettingsBadge();
      const uv = $('setUpdateVal');
      if (uv) uv.textContent = !res ? '检查更新' : (res.hasUpdate ? `新版本 v${res.latest.version}` : '已是最新');
      if (res && res.hasUpdate) showUpdateNotice(res);
    }).catch(() => {});
  }, 3000);
}
