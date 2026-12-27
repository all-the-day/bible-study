/* ============ 新手引导引擎（2026-12-27，无依赖、Web 与 APK WebView 同一份代码） ============
   为什么不引第三方库：driver.js / Shepherd 都能做，但都要 CDN/npm 依赖与自带 z-index 层级，
   和本应用「无构建、离线 APK 内置、弹窗栈 + 抽屉 + 顶栏各有 z-index 分层」的约束打架；
   这里按 driver.js 的交互模型写了本地小引擎（高亮 + 遮罩 + 气泡 + 上一步/下一步/跳过）：
   行为与观感完全可控，不新增任何网络请求。

   形态（业界共识：不打断式分层，不做「15 步强制全屏导览」）——两段导览、各自只导一次：
   - 首页（选入口）：搜索框 / 合集块 2 步，首次进首页自动弹；
   - 阅读器（会读会查）：☰ 菜单 / 移动端「读经|研读」pill 或桌面右栏 tab 2 步，
     首次主动进入**读经**模块（正文/顶栏渲染完）后自动弹；启动后台预渲染、首次深链不弹。
   - 常驻入口：设置 → 使用帮助 →「新手引导」（首页）/「阅读器导览」（阅读器）可重看（重看后关闭不改变已记状态）。

   状态存 localStorage `bible-study.guideState` = `{version:1, home:1, reader:1}`（纯本地不入云）：
   - 首次自动引导：完成 / 跳过 / Esc / Android 返回 都记该段为 1（「不再打扰」）；
   - 帮助里主动重看：关闭只回到原处，不改写状态。
   - 老键 `bible-study.guideSeen === '1'` 迁移为 home:1, reader:1（老用户升级后不再被弹阅读器导览）。

   交互约定：
   - 四块半透明遮罩拼出缺口（兼容旧 WebView，不用 mask / 巨型 box-shadow）：缺口内目标可读可点；
   - 点击 = 判定落在哪：高亮目标内 → 完成本步（并按步骤做 onTarget），遮罩空白 → 下一步
     （waitTarget 步骤不误跳）；真实元素本身不会被触发（遮罩层在它上面），点「缺口」= 推进；
   - 气泡在目标下方/上方自动选位，窄屏（≤900px）用底部/顶部固定卡片，不压高亮框；
   - 键盘：→/Enter 下一步（焦点在按钮上时 Enter 交给按钮本身），← 上一步，Esc 退出
     （APK 返回键也接这里，见 app.js handleNativeBack）；气泡内 Tab 循环（焦点不出气泡）；
   - 打开时锁页面滚动（body + 首页滚动容器 #homeView），并监听滚动/resize 重定位缺口；
   - 开始前关掉弹窗/抽屉/浮层避免叠层；从工作区重看时临时进首页，关闭后回到原工作区。 */
const LS_GUIDE_STATE = 'bible-study.guideState';   // {version:1, home:1, reader:1}
const LS_GUIDE_SEEN_OLD = 'bible-study.guideSeen';    // 旧键（'1'=首页看过），读时迁移

const Guide = (() => {
  let root = null;          // 全屏层（遮罩 + 挖孔 + 气泡），按需创建
  let hole = null;          // 高亮框（pointer-events:none，纯视觉；点击判定走 root 的 click 监听）
  let bubble = null;        // 气泡
  let fadeAnd = null;       // 无目标时的整屏遮罩
  let fadeT = null, fadeB = null, fadeL = null, fadeR = null;   // 四块遮罩（拼出缺口）
  let steps = [];           // 当前导览步骤
  let idx = 0;              // 当前步骤下标
  let active = false;
  let locked = false;       // 本次是否由引导加了滚动锁（防重入重复计数）
  let lockEl = null;        // 被锁滚动的首页容器（#homeView），关闭时还原
  let lockElOverflow = '';  // 还原用
  let onFinish = null;      // 完成/跳过后回调
  let onStep = null;        // 进入某步时回调（用于按需切屏/渲染）
  let targetEl = null;      // 当前高亮元素（用于 resize/scroll 重新定位）
  let ro = null;            // 页面尺寸变化监听（ResizeObserver，老环境可缺）
  let _raf = 0;
  let _prevFocus = null;    // 打开前的焦点，关闭后还原
  let _prevRoute = null;    // 从工作区重看时的原位置（关闭后回去）

  function isActive() { return active; }

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'guideLayer';
    root.className = 'guide-layer';
    root.hidden = true;
    root.innerHTML = `
      <div class="guide-shade"></div>
      <div class="guide-shade-t"></div>
      <div class="guide-shade-b"></div>
      <div class="guide-shade-l"></div>
      <div class="guide-shade-r"></div>
      <div class="guide-hole"></div>
      <div class="guide-bubble" role="dialog" aria-modal="true" aria-label="新手引导" tabindex="-1">
        <div class="guide-step"></div>
        <div class="guide-title"></div>
        <div class="guide-desc"></div>
        <div class="guide-actions">
          <button class="guide-skip" type="button">跳过</button>
          <span class="guide-spacer"></span>
          <button class="guide-prev" type="button">上一步</button>
          <button class="guide-next" type="button">下一步</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    hole = root.querySelector('.guide-hole');
    bubble = root.querySelector('.guide-bubble');
    fadeAnd = root.querySelector('.guide-shade');
    fadeT = root.querySelector('.guide-shade-t');
    fadeB = root.querySelector('.guide-shade-b');
    fadeL = root.querySelector('.guide-shade-l');
    fadeR = root.querySelector('.guide-shade-r');
    root.querySelector('.guide-skip').addEventListener('click', () => finish(false));
    root.querySelector('.guide-prev').addEventListener('click', () => go(idx - 1));
    root.querySelector('.guide-next').addEventListener('click', () => go(idx + 1));
    // 统一判定点击落在哪：高亮目标内 → 完成本步；遮罩空白 → 下一步（waitTarget 步骤不误跳）。
    // 遮罩层在真实元素之上（保证可读的挖孔是视觉的），所以真实元素收不到这次点击；
    // 产品语义 = 点「缺口」推进，不是点中真实控件（真实控件在引导结束后再用）。
    root.addEventListener('click', (e) => {
      if (!active) return;
      const st = steps[idx];
      const t = e.target;
      if (bubble.contains(t)) return;                 // 气泡自身按钮走各自的监听
      const el = targetEl && targetEl.isConnected ? targetEl : null;
      let inHole = false;
      if (el) {
        const r = el.getBoundingClientRect();
        inHole = e.clientX >= r.left - 6 && e.clientX <= r.right + 6
          && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6;
      }
      e.preventDefault(); e.stopPropagation();
      if (inHole) {
        if (st && st.onTarget) { try { st.onTarget(); } catch (err) {} }
        go(idx + 1);
        return;
      }
      if (st && !st.waitTarget) go(idx + 1);
    });
    ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => position()) : null;
  }

  function resolve(st) {
    if (!st || !st.target) return null;
    const sel = typeof st.target === 'function' ? st.target() : st.target;
    if (!sel) return null;
    try {
      const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
      if (!el || !el.getClientRects().length) return null;
      return el;
    } catch (e) { return null; }
  }

  // 四块遮罩拼缺口：上（0..y）/ 下（y+h..vh）/ 左（y..y+h, 0..x）/ 右（y..y+h, x+w..vw）
  function setFades(x, y, w, h) {
    if (!fadeT) return;
    if (x == null) {
      fadeAnd.style.display = ''; fadeT.style.display = 'none'; fadeB.style.display = 'none';
      fadeL.style.display = 'none'; fadeR.style.display = 'none';
      return;
    }
    const vw = window.innerWidth, vh = window.innerHeight;
    fadeAnd.style.display = 'none';
    fadeT.style.display = ''; fadeB.style.display = ''; fadeL.style.display = ''; fadeR.style.display = '';
    fadeT.style.left = '0'; fadeT.style.right = '0';
    fadeT.style.top = '0'; fadeT.style.height = Math.max(0, y) + 'px';
    fadeB.style.left = '0'; fadeB.style.right = '0';
    fadeB.style.top = (y + h) + 'px'; fadeB.style.bottom = '0';
    fadeL.style.left = '0'; fadeL.style.top = y + 'px'; fadeL.style.width = Math.max(0, x) + 'px';
    fadeL.style.height = Math.max(0, Math.min(h, vh - y)) + 'px';
    fadeR.style.left = (x + w) + 'px'; fadeR.style.right = '0'; fadeR.style.top = y + 'px';
    fadeR.style.height = Math.max(0, Math.min(h, vh - y)) + 'px';
  }

  // 计算高亮框与气泡位置（目标可能滚动后变位，resize/orientation 也重算）
  function position() {
    if (!active) return;
    const el = targetEl && targetEl.isConnected ? targetEl : null;
    // 目标被滚出视口（或滚出被裁的容器）：裁到可见区域，缺口不画在屏幕外
    let rect = el ? el.getBoundingClientRect() : null;
    if (rect && el) {
      const vis = {
        left: Math.max(rect.left, 0), top: Math.max(rect.top, 0),
        right: Math.min(rect.right, window.innerWidth), bottom: Math.min(rect.bottom, window.innerHeight),
      };
      if (vis.right <= vis.left || vis.bottom <= vis.top) rect = null;   // 目标不可见 → 按无目标
      else rect = { left: vis.left, top: vis.top, right: vis.right, bottom: vis.bottom, width: vis.right - vis.left, height: vis.bottom - vis.top };
    }
    const vw = window.innerWidth, vh = window.innerHeight;
    if (rect && rect.width > 0 && rect.height > 0) {
      const pad = 6;
      const x = Math.max(0, rect.left - pad);
      const y = Math.max(0, rect.top - pad);
      const w = Math.min(vw, rect.right + pad) - x;
      const h = Math.min(vh, rect.bottom + pad) - y;
      hole.style.display = '';
      hole.style.transform = `translate(${x}px, ${y}px)`;
      hole.style.width = w + 'px';
      hole.style.height = h + 'px';
      setFades(x, y, w, h);
      bubble.classList.remove('guide-center');
      // 窄屏（≤900px）：底部/顶部固定卡片，不压高亮框
      if (window.matchMedia('(max-width: 900px)').matches) {
        const bottomSpace = vh - (rect.bottom + pad);
        const cardH = Math.min(240, bubble.offsetHeight || 180);
        bubble.classList.add('guide-bottom');
        if (bottomSpace >= cardH) {
          bubble.style.top = ''; bubble.style.bottom = '0';
        } else {
          bubble.style.bottom = ''; bubble.style.top = '0';
        }
      } else {
        bubble.classList.remove('guide-bottom');
        const bw = bubble.offsetWidth || 320;
        const bh = bubble.offsetHeight || 150;
        const below = vh - rect.bottom;
        const top = below > bh + 28 ? rect.bottom + 14
          : (rect.top > bh + 28 ? rect.top - bh - 14 : Math.max(8, (vh - bh) / 2));
        let left = rect.left + rect.width / 2 - bw / 2;
        left = Math.max(12, Math.min(vw - bw - 12, left));
        bubble.style.top = top + 'px';
        bubble.style.left = left + 'px';
        bubble.style.right = '';
        bubble.style.bottom = '';
      }
    } else {
      // 无目标（居中介绍步）：不挖孔，整屏遮罩，气泡居中
      hole.style.display = 'none';
      setFades(null);
      bubble.classList.add('guide-center');
      bubble.classList.remove('guide-bottom');
      bubble.style.top = ''; bubble.style.left = ''; bubble.style.right = ''; bubble.style.bottom = '';
    }
  }

  function render() {
    const st = steps[idx];
    if (!st) return;
    // 先尝试定位目标；目标还没在 DOM 里（需要切屏/渲染）则先触发 onStep 再试
    targetEl = resolve(st);
    if (!targetEl && st.prepare) {
      try { st.prepare(); } catch (e) {}
      targetEl = resolve(st);
    }
    bubble.querySelector('.guide-step').textContent = steps.length > 1 ? `${idx + 1} / ${steps.length}` : '';
    bubble.querySelector('.guide-title').textContent = st.title || '';
    bubble.querySelector('.guide-desc').textContent = st.desc || '';
    const prev = bubble.querySelector('.guide-prev');
    const next = bubble.querySelector('.guide-next');
    prev.hidden = idx === 0;
    next.textContent = idx === steps.length - 1 ? '知道了' : '下一步';
    next.hidden = !!st.waitTarget;   // 等用户点目标时隐藏「下一步」，用高亮元素完成
    // 目标可能已在视口外：滚进来（移动端阅读区常有长内容）
    if (targetEl && targetEl.scrollIntoView) {
      const r = targetEl.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) {
        try { targetEl.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { targetEl.scrollIntoView(); }
      }
    }
    position();   // 先定位（会强制一次布局），再聚焦气泡
    try { bubble.focus({ preventScroll: true }); } catch (e) {}
  }

  function go(n) {
    if (!active) return;
    if (n < 0) return;
    if (n >= steps.length) { finish(true); return; }
    idx = n;
    if (onStep) { try { onStep(idx, steps[idx]); } catch (e) {} }
    render();
  }

  function finish(completed) {
    if (!active) return;
    active = false;
    if (root) root.hidden = true;
    document.body.classList.remove('guide-open');
    if (targetEl) { targetEl.classList.remove('guide-target'); targetEl = null; }
    if (ro) { try { ro.disconnect(); } catch (e) {} }
    if (locked) {
      locked = false;
      lockScroll(false);
      if (lockEl) { lockEl.style.overflow = lockElOverflow; lockEl = null; lockElOverflow = ''; }
    }
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    const pf = _prevFocus; _prevFocus = null;
    if (pf && pf.isConnected && pf.focus) { try { pf.focus({ preventScroll: true }); } catch (e) {} }
    const cb = onFinish;
    onFinish = null;
    // 引擎不写存储：哪一段（home/reader）、是不是首次自动引导，都由调用方在回调里决定。
    if (cb) { try { cb(completed); } catch (e) {} }
  }

  function onKey(e) {
    if (!active) return;
    const ae = document.activeElement;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
    if (e.key === 'Tab') {
      // 焦点圈在气泡里（只有一个 modal，背景不可交互）
      const fs = [...bubble.querySelectorAll('button')].filter(b => !b.hidden && b.getClientRects().length);
      if (!fs.length) { e.preventDefault(); return; }
      const cur = fs.indexOf(ae);
      let nextIdx = cur < 0 ? (e.shiftKey ? fs.length - 1 : 0) : (cur + (e.shiftKey ? -1 : 1) + fs.length) % fs.length;
      e.preventDefault(); e.stopPropagation();
      try { fs[nextIdx].focus({ preventScroll: true }); } catch (err) { fs[nextIdx].focus(); }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'Enter') {
      // 焦点在按钮上按 Enter：交给按钮自己的动作（「跳过」不能被当成「下一步」）
      if (e.key === 'Enter' && ae && ae.tagName === 'BUTTON' && bubble.contains(ae)) return;
      const st = steps[idx];
      if (st && st.waitTarget) return;
      e.preventDefault(); e.stopPropagation();
      go(idx + 1);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault(); e.stopPropagation();
      go(idx - 1);
    }
  }
  function onResize() {
    if (_raf) cancelAnimationFrame(_raf);
    _raf = requestAnimationFrame(() => {
      _raf = 0;
      // 导览中跨越断点（桌面↔移动）时目标可能换成另一个元素（如右栏 tab ↔ pill）：
      // 让步骤按当前视口重算目标/文案（步骤自带 step.dynamic 的才重取）。
      if (active && steps[idx] && steps[idx].dynamic) {
        const next = steps[idx].get ? steps[idx].get(idx) : null;
        if (next) {
          steps[idx] = next;
          targetEl = resolve(next);
          if (targetEl) { bubble.querySelector('.guide-title').textContent = next.title || ''; bubble.querySelector('.guide-desc').textContent = next.desc || ''; }
        }
      }
      position();
    });
  }

  // 开始一段导览。opts: {steps, onFinish, startAt, doneNote}
  function start(opts) {
    if (active) return;
    if (!opts || !Array.isArray(opts.steps) || !opts.steps.length) return;
    build();
    steps = opts.steps;
    idx = Math.max(0, Math.min(opts.startAt || 0, steps.length - 1));
    onFinish = opts.onFinish || null;
    onStep = opts.onStep || null;
    _prevFocus = document.activeElement;
    active = true;
    root.hidden = false;
    document.body.classList.add('guide-open');
    if (!locked) {
      locked = true;
      lockScroll(true);
      // 首页是独立滚动容器（#homeView overflow-y:auto），单靠 body 锁不住它
      lockEl = document.getElementById('homeView');
      if (lockEl) { lockElOverflow = lockEl.style.overflow; lockEl.style.overflow = 'hidden'; }
    }
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    if (onStep) { try { onStep(idx, steps[idx]); } catch (e) {} }
    render();
    if (ro) { try { ro.disconnect(); } catch (e) {} ro.observe(document.body); }
    if (lockEl) lockEl.addEventListener('scroll', onResize, { passive: true });   // 拖动被锁的容器不发生，但窗口缩放/内容变高仍可能滚动
  }

  return {
    start, finish, isActive, go,
    next: () => go(idx + 1), prev: () => go(idx - 1),
    get index() { return idx; }, get steps() { return steps; },
    _position: position,
  };
})();

/* 引导状态（分段）：{version:1, home:1, reader:1}。读时做一次旧键迁移：
   旧版只有 `guideSeen === '1'`（首页看过）→ 视为 home+reader 都已看过，
   避免老用户升级后突然再被弹阅读器导览。 */
function guideStateRaw() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_GUIDE_STATE) || 'null');
    if (v && typeof v === 'object') {
      const out = { version: 1, home: v.home ? 1 : 0, reader: v.reader ? 1 : 0 };
      // 旧键迁移：老用户已看过首页导览 → 两段都算看过
      try {
        if (!out.home && !out.reader && localStorage.getItem(LS_GUIDE_SEEN_OLD) === '1') {
          out.home = 1; out.reader = 1;
          localStorage.setItem(LS_GUIDE_STATE, JSON.stringify(out));
        }
      } catch (e) {}
      return out;
    }
  } catch (e) {}
  try {
    if (localStorage.getItem(LS_GUIDE_SEEN_OLD) === '1') {
      // 迁移落盘：写回新键（读时判定已经生效，顺手把老用户的状态固化下来）
      const out = { version: 1, home: 1, reader: 1 };
      try { localStorage.setItem(LS_GUIDE_STATE, JSON.stringify(out)); } catch (e2) {}
      return out;
    }
    return { version: 1, home: 0, reader: 0 };
  } catch (e) {
    // localStorage 不可读（受限 WebView/隐私模式）：按「已看过」处理，fail-closed 不反复打扰
    return { version: 1, home: 1, reader: 1 };
  }
}
function guideSeen(seg) {
  const st = guideStateRaw();
  return seg === 'reader' ? !!st.reader : !!st.home;
}
function markGuideSeen(seg) {
  const key = seg === 'reader' ? 'reader' : 'home';
  try {
    const cur = guideStateRaw();
    cur[key] = 1; cur.version = 1;
    localStorage.setItem(LS_GUIDE_STATE, JSON.stringify(cur));
  } catch (e) {}
}

// 回首页但不压路由历史（帮助重看用）：showHome 尾部 syncRoute 会按「新容器 ≠ 上次容器」
// push 一条首页历史，后退就会多一步；这里给它一个「别 push」的门（见 app.js syncRoute 的 _guideKeepRoute）。
// 用 window 属性传：syncRoute 在 app.js 作用域里读不到 guide.js 的顶层词法变量。
function showHomeNoPush() {
  if (typeof showHome !== 'function') return;
  // showHome → syncRoute 是 queueMicrotask（异步），同步 finally 清门闩会被它落下；
  // 门闩放 :root dataset（同步可读、微任务里还在），用后自己清（syncRoute 里 replace 后删掉）。
  document.documentElement.dataset.guideKeepRoute = '1';
  try { showHome(); } finally { /* 门闩由 syncRoute 消费并删除 */ }
}

/* 首页新手引导（首次进首页自动导一次；设置 → 使用帮助 → 新手引导 可重看）。
   只导 2 步：搜索框 / 合集块。其余功能（划线、抽屉、听书…）留给「使用帮助」里的文字说明，
   不一次性灌给用户（业界共识：首次引导 ≤ 3 步）。 */
function homeGuideSteps() {
  return [
    {
      title: '在这里搜任何东西',
      desc: '输入「创24」直达创世记 24 章，也能搜篇目、经文全文和你自己的笔记。',
      target: '#homeSearchBox',
    },
    {
      title: '点方块直接开始',
      desc: '读经、生命读经、我的笔记、听抄、听书、倪文集、书报——第一次用先点「读经」看看。',
      target: '#homeGrid',
    },
  ];
}

/* 开始首页导览。opts: {replay: true} 表示从「使用帮助」主动重看：
   - 允许从阅读器/专题页临时回首页（不压历史），关闭后回到原位置（回原路由）；
   - 关闭只回原处，不把「已看过」写死（已经记过的保持，没记过的留待下次首启）。
   首次自动引导（无 opts）：不切屏（由 maybeAutoStartGuide 保证只从首页触发），
   关闭时无论完成/跳过都记「已看过」——用户明确说了「不再打扰」。 */
function startHomeGuide(opts) {
  const replay = !!(opts && opts.replay);
  if (typeof Guide !== 'undefined' && Guide.isActive()) Guide.finish(false);
  let backRoute = null;
  if (state.screen !== 'home') {
    if (!replay) return;                                   // 自动版不在别处开（调用方已保证在首页）
    backRoute = formatRoute();                             // 原位置（#/bible/1/24 之类）
    showHomeNoPush();
  }
  // 关掉可能开着的弹窗/抽屉/搜索浮层，避免叠层
  closePopupAll();
  closeHomeSearch(false, true);
  closeNavDrawer();
  if (typeof hideFloatTool === 'function') hideFloatTool();
  if (typeof hideMarkTool === 'function') hideMarkTool();
  Guide.start({
    steps: homeGuideSteps(),
    onFinish: (completed) => {
      if (completed) markGuideSeen('home');
      else if (!replay) markGuideSeen('home');             // 首次引导中途放弃：也别再每次弹
      if (replay && backRoute) {
        // 回到原工作区（深链路由：同步状态 → hash 变更 → 路由就位）
        try { location.hash = backRoute; } catch (e) {}
        if (typeof onUrlChange === 'function') onUrlChange();
      }
      // 兜底：极端情况下门闩若没被 syncRoute 消费（例如 _routeReady 还没好），别留着影响下次 syncRoute
      delete document.documentElement.dataset.guideKeepRoute;
    },
  });
}

// 首次进首页自动导（只一次；等首页渲染与 splash 退场后延迟启动）
function maybeAutoStartGuide() {
  if (guideSeen()) return;
  if (Guide.isActive()) return;
  // 测试/自动化不走新手引导（会把所有既有 e2e 的首次点击盖掉）。
  // 显式 opt-in 用 window.BIBLE_FORCE_GUIDE=true（guide-test 用，且它走真 localStorage 计时器）。
  if (window.BIBLE_SKIP_GUIDE || (navigator.webdriver && !window.BIBLE_FORCE_GUIDE)) return;
  // 深链进入（带着 hash 直接落到某章）不打扰，等用户回到首页再说
  if (location.hash && location.hash !== '#' && location.hash !== '#/') return;
  setTimeout(() => {
    if (!guideSeen() && !Guide.isActive() && state.screen === 'home') startHomeGuide();
  }, 600);
}


/* ============ 阅读器导览（首次主动进入「读经」模块后自动弹一次） ============
   按 Kimi 顾问建议：首页导览管「选入口」，阅读器导览管「会读会查」，两段分开、各导一次。
   只 2 步：
     1) ☰（#menuBtn）——书卷/篇章/模块搜索/阅读历史都在这里，点顶部标题也能开；
     2) 按视口二选一：手机（≤900px）高亮「读经|研读」pill（#modePill），
        桌面高亮右栏 tab（#studyTabs）——注解 / 生命读经 / 我的笔记。
   页面与 DOM 都已就位才会调用（app.js 在 enterModule 完成渲染后、且是用户主动进入时）。
   不弹的情况：启动后台预渲染、首次深链（带 hash 直接落到某章）、其它阅读模块、
   自动化环境（navigator.webdriver）、已经导过（guideState.reader===1）。 */
function readerGuideStep2() {
  const isM = window.matchMedia('(max-width: 900px)').matches;
  return isM
    ? {
        title: '读经与研读，一键切换',
        desc: '点「研读」查看本章注解、相关生命读经和你自己的笔记。',
        target: '#modePill',
      }
    : {
        title: '一边读，一边查',
        desc: '在这里切换注解、生命读经和你的笔记，不用离开当前经文。',
        target: '#studyTabs',
      };
}
function readerGuideSteps() {
  // 第 2 步随视口二选一（手机 pill / 桌面右栏 tab），并标 dynamic：导览中跨 900px 断点时按当前视口重算
  const step2 = readerGuideStep2();
  step2.dynamic = true;
  step2.get = () => { const n = readerGuideStep2(); n.dynamic = true; n.get = step2.get; return n; };
  return [
    {
      title: '目录都在这里',
      desc: '书卷、篇章、搜索和阅读历史都收在这里；也可以点顶部的标题打开。',
      target: '#menuBtn',
    },
    step2,
  ];
}

// 当前视口下阅读器导览的两个目标是否都真实可见（隐藏的按钮不高亮）
function readerGuideTargetsReady() {
  const isM = window.matchMedia('(max-width: 900px)').matches;
  const sel = isM ? '#modePill' : '#studyTabs';
  for (const s of ['#menuBtn', sel]) {
    const el = document.querySelector(s);
    if (!el || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  }
  return true;
}

/* 开始阅读器导览。opts.replay=true 表示从「使用帮助」重看（允许任意模块下打开：
   若是读经之外的地方，按当前模块的顶栏目标走——☰ 各模块都有，pill/右栏只在读经有意义）。
   首次自动（无 opts）：只在读经模块、用户主动进入后调用；关闭时无论完成/跳过都记 reader。 */
function startReaderGuide(opts) {
  const replay = !!(opts && opts.replay);
  if (typeof Guide !== 'undefined' && Guide.isActive()) Guide.finish(false);
  _readerAutoToken++;                                     // 开播即作废尚未到期的自动启动
  if (!readerGuideTargetsReady()) return false;           // 目标不在（非阅读器/隐藏）不硬开
  closePopupAll();
  closeNavDrawer();
  if (typeof hideFloatTool === 'function') hideFloatTool();
  if (typeof hideMarkTool === 'function') hideMarkTool();
  Guide.start({
    steps: readerGuideSteps(),
    onFinish: (completed) => {
      if (completed) markGuideSeen('reader');
      else if (!replay) markGuideSeen('reader');           // 首次中途放弃：也别再每次进都弹
    },
  });
  return true;
}

// 是否有用户自己打开的浮层（弹窗/抽屉/注脚/搜索）——有的话不要抢着弹自动导览
function anyOverlayOpen() {
  const popup = document.getElementById('popup');
  if (popup && !popup.hidden) return true;
  const dw = document.getElementById('navDrawer');
  if (dw && !dw.hidden && dw.classList.contains('open') && !(typeof isDocked === 'function' && isDocked())) return true;
  const typo = document.getElementById('typoModal');
  if (typo && !typo.hidden) return true;
  const upd = document.getElementById('updateModal');
  if (upd && !upd.hidden) return true;
  const note = document.getElementById('noteModal');
  if (note && !note.hidden) return true;
  return false;
}

// 自动导览的延迟启动 token：每次触发/取消都递增，过期回调自行作废（防 500ms 内用户切屏/开弹窗被覆盖）
let _readerAutoToken = 0;
function cancelReaderAutoGuide() { _readerAutoToken++; }

/* 从「使用帮助 → 阅读器导览」重看：不在读经模块就先进读经再开（延迟 400ms 等布局落定）。
   与自动导览共用失效 token：期间用户又切走/开了浮层/又点了一次，只让最新的那一次生效。 */
function startReaderGuideSoon(opts) {
  if (typeof enterModule !== 'function') return;
  const replay = !!(opts && opts.replay);
  if (state.screen === 'work' && state.activeModule === 'bible') { startReaderGuide({ replay: true }); return; }
  const token = ++_readerAutoToken;
  enterModule('bible').then(() => {
    setTimeout(() => {
      if (token !== _readerAutoToken) return;
      if (state.screen !== 'work' || state.activeModule !== 'bible') return;
      if (anyOverlayOpen()) return;
      startReaderGuide({ replay: replay || true });
    }, 400);
  }, () => {});
}

// 首次主动进入读经模块后自动弹（由 app.js enterModule 在渲染完成、非深链、用户主动时调用）
function maybeAutoStartReaderGuide() {
  if (guideSeen('reader')) return;
  if (Guide.isActive()) return;
  if (state.screen !== 'work' || state.activeModule !== 'bible') return;
  if (window.BIBLE_SKIP_GUIDE || (navigator.webdriver && !window.BIBLE_FORCE_GUIDE)) return;
  // 深链不弹：那条路由 app.js 里用 `!_routeApplying` 排除了（applyRoute 的整个 await 期间都为 true）。
  // 这里**不能**再判 location.hash：enterModule 尾部的 syncRoute 是微任务异步写 URL，
  // 从笔记/其他模块/专题/搜索等带 hash 的页面主动进读经时，此刻读到的还是旧 hash，会被误拦（CR should-fix 1）。
  const token = ++_readerAutoToken;
  // 等布局落定，再确认：没换屏/没换模块/没被用户打开浮层/没被取消
  setTimeout(() => {
    if (token !== _readerAutoToken) return;                 // 期间又触发了别的 / 被取消
    if (guideSeen('reader') || Guide.isActive()) return;
    if (state.screen !== 'work' || state.activeModule !== 'bible') return;
    if (anyOverlayOpen()) return;                           // 用户已经打开弹窗/抽屉/注脚 → 不抢
    if (!readerGuideTargetsReady()) return;                 // 目标不可见（如刚切屏）
    startReaderGuide();
  }, 500);
}
