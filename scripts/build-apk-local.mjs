#!/usr/bin/env node
/* ============================================================
 * build-apk-local.mjs — 本地构建 APK（不用等 GitHub Actions）
 *
 * 作用：复现 .github/workflows/build-apk.yml 的步骤，产出 android/app/build/outputs/apk/debug/app-debug.apk
 *  1. 准备 www/：拷贝运行时文件（index.html/app.js/style.css/manifest.json/sw.js/sync.js/update.js/offline.js
 *     + icons/ + vendor/）+ 从本地 data/ 拷贝 CI 会打进 APK 的数据（与 workflow 下载清单同集合：
 *     根 7 个大 JSON + offline.json + topics + lifereading + books 元数据/卷/纲要 + morning + audio；
 *     **不拷 data/offline/**（gz 包运行时按需下载，APK 不带）、不拷 cleanup-map 等 CI 不会下载的文件）
 *  2. 重写 www/manifest.json 版本号 = package.json 版本（与 CI 相同）
 *  3. 首次（无 android/ 目录）：npx cap add android；然后 npx cap sync android
 *  4. npx capacitor-assets generate --android（resources/icon.png → mipmap 图标；可用 --skip-assets 跳过）
 *  5. node scripts/patch-android.mjs（注入原生插件 + Manifest 权限/service + 固定签名 + 版本号）
 *  6. 拷贝 config/android/debug.keystore（固定签名）
 *  7. ./gradlew assembleDebug
 *
 * 用法：
 *   node scripts/build-apk-local.mjs           # 完整构建
 *   node scripts/build-apk-local.mjs --www-only  # 只准备 www/（调试前端时用）
 *   node scripts/build-apk-local.mjs --skip-assets  # 跳过 capacitor-assets（图标没改时快很多）
 *   node scripts/build-apk-local.mjs --install  # 构建完 adb install -r 到已连接的手机
 *
 * 环境变量：JAVA_HOME（默认探测 D:/AIWorkSpace/anelyze/tools/jdk-21）、ANDROID_HOME
 * （默认探测 D:/AIWorkSpace/anelyze/tools/android-sdk）。也可直接用 Android Studio 自带的 JDK。
 * 依赖：npm install 已跑、Android SDK 有 platform-34 + build-tools 34.0.0。
 * ============================================================ */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ANDROID = join(ROOT, "android");
const WWW = join(ROOT, "www");
const DATA = join(ROOT, "data");
const args = process.argv.slice(2);
const arg = (name) => args.includes(name);

/* 环境：JAVA_HOME / ANDROID_HOME 未设置时尝试本机默认位置 */
function pickEnv() {
  const env = { ...process.env };
  if (!env.JAVA_HOME || !existsSync(join(env.JAVA_HOME, "bin", "java.exe")) && !existsSync(join(env.JAVA_HOME, "bin", "java"))) {
    const cands = [
      join(process.env.ProgramFiles || "C:/Program Files", "Android", "Android Studio", "jbr"),
      "D:/AIWorkSpace/anelyze/tools/jdk-21",
      "D:/AIWorkSpace/anelyze/tools/android-studio/android-studio/jbr",
    ];
    for (const c of cands) if (existsSync(join(c, "bin"))) { env.JAVA_HOME = c; break; }
  }
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
    const cands = [
      join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
      "D:/AIWorkSpace/anelyze/tools/android-sdk",
    ];
    for (const c of cands) if (existsSync(c)) { env.ANDROID_HOME = c; env.ANDROID_SDK_ROOT = c; break; }
  }
  env.PATH = [join(env.JAVA_HOME || "", "bin"), join(env.ANDROID_HOME || "", "platform-tools"), env.PATH].join(process.platform === "win32" ? ";" : ":");
  return env;
}
const ENV = pickEnv();
const run = (cmd, opts) => {
  const r = spawnSync(cmd, { stdio: "inherit", shell: true, cwd: ROOT, env: ENV, ...opts });
  if (r.status !== 0) { console.error(`\n✗ 失败：${cmd}`); process.exit(r.status || 1); }
};
// gradle 阶段清掉代理：实测走 HTTPS_PROXY 时 dl.google.com 的 TLS 会 bad_record_mac（直连正常）
const envNoProxy = () => {
  const e = { ...ENV };
  for (const k of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"]) delete e[k];
  return e;
};

/* ---- 1. 准备 www/ ---- */
function prepareWww() {
  console.log("→ 准备 www/");
  rmSync(WWW, { recursive: true, force: true });
  mkdirSync(WWW, { recursive: true });
  for (const f of ["index.html", "app.js", "style.css", "manifest.json", "sw.js", "sync.js", "update.js", "offline.js", "guide.js"]) {
    cpSync(join(ROOT, f), join(WWW, f));
  }
  cpSync(join(ROOT, "icons"), join(WWW, "icons"), { recursive: true });
  cpSync(join(ROOT, "vendor"), join(WWW, "vendor"), { recursive: true });
  // 数据：与 build-apk.yml 的下载清单同集合（从本地 data/ 拷）
  const wd = join(WWW, "data");
  mkdirSync(wd, { recursive: true });
  for (const f of ["books.json", "bible-text.json", "bible-notes.json", "bible-xrefs.json", "bible-outlines.json", "lr-titles.json", "persons.json", "offline.json", "announcements.json"]) {
    if (!existsSync(join(DATA, f))) { console.error(`✗ data/${f} 缺失（先跑导出脚本）`); process.exit(1); }
    cpSync(join(DATA, f), join(wd, f));
  }
  if (!existsSync(join(DATA, "offline.json"))) console.warn("⚠ data/offline.json 缺失（先跑 python scripts/build-offline.py）");
  // 专题
  cpSync(join(DATA, "topics"), join(wd, "topics"), { recursive: true });
  // 生命读经：全部（缺失卷跳过即无文件，CI 同样宽容）
  mkdirSync(join(wd, "lifereading"), { recursive: true });
  for (const f of readdirSync(join(DATA, "lifereading"))) {
    if (f.endsWith(".json")) cpSync(join(DATA, "lifereading", f), join(wd, "lifereading", f));
  }
  // 书报：index + numbers + booknums + 各 sid 元数据与各卷 + outline
  mkdirSync(join(wd, "books", "outline"), { recursive: true });
  for (const f of ["index.json", "numbers.json", "booknums.json"]) cpSync(join(DATA, "books", f), join(wd, "books", f));
  const series = JSON.parse(readFileSync(join(DATA, "books", "index.json"), "utf8")).series || [];
  for (const s of series) {
    const sid = s.id;
    const metaPath = join(DATA, "books", `${sid}.json`);
    if (!existsSync(metaPath)) continue;
    cpSync(metaPath, join(wd, "books", `${sid}.json`));
    const vols = (JSON.parse(readFileSync(metaPath, "utf8")).volumes || []).length;
    for (let v = 1; v <= vols; v++) {
      const vf = join(DATA, "books", `${sid}-${v}.json`);
      if (existsSync(vf)) cpSync(vf, join(wd, "books", `${sid}-${v}.json`));
    }
  }
  if (existsSync(join(DATA, "books", "outline"))) {
    for (const f of readdirSync(join(DATA, "books", "outline"))) {
      if (f.endsWith(".json")) cpSync(join(DATA, "books", "outline", f), join(wd, "books", "outline", f));
    }
  }
  // 书报未策展章源站原生小标题（srcheads）
  if (existsSync(join(DATA, "books", "srcheads"))) {
    mkdirSync(join(wd, "books", "srcheads"), { recursive: true });
    for (const f of readdirSync(join(DATA, "books", "srcheads"))) {
      if (f.endsWith(".json")) cpSync(join(DATA, "books", "srcheads", f), join(wd, "books", "srcheads", f));
    }
  }
  // 听抄：index + 各期
  mkdirSync(join(wd, "morning"), { recursive: true });
  cpSync(join(DATA, "morning", "index.json"), join(wd, "morning", "index.json"));
  for (const t of (JSON.parse(readFileSync(join(DATA, "morning", "index.json"), "utf8")).trainings || [])) {
    const f = join(DATA, "morning", `${t.id}.json`);
    if (existsSync(f)) cpSync(f, join(wd, "morning", `${t.id}.json`));
  }
  // 听书：index + 各合集
  mkdirSync(join(wd, "audio"), { recursive: true });
  cpSync(join(DATA, "audio", "index.json"), join(wd, "audio", "index.json"));
  for (const c of (JSON.parse(readFileSync(join(DATA, "audio", "index.json"), "utf8")).collections || [])) {
    const f = join(DATA, "audio", `${c.id}.json`);
    if (existsSync(f)) cpSync(f, join(wd, "audio", `${c.id}.json`));
  }
  // 重写 manifest 版本（与 CI 相同）
  const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
  const mf = join(WWW, "manifest.json");
  const m = JSON.parse(readFileSync(mf, "utf8"));
  m.version = version;
  writeFileSync(mf, JSON.stringify(m, null, 2));
  console.log(`✓ www/ 就绪（manifest version=${version}）`);
}

function wwwSize() {
  const dirs = ["data/books", "data/lifereading", "data/morning", "data/audio", "data/topics"];
  const walk = (p) => {
    if (!existsSync(p)) return 0;
    const st = statSync(p);
    if (!st.isDirectory()) return st.size;
    return readdirSync(p).reduce((a, f) => a + walk(join(p, f)), 0);
  };
  console.log(`  www/ 体积 ≈ ${(walk(WWW) / 1048576).toFixed(1)} MB`);
}

/* ---- 2. android 工程 ---- */
function ensureAndroid() {
  if (!existsSync(join(ANDROID, "app"))) {
    console.log("→ 首次：npx cap add android");
    run("npx cap add android");
  }
  console.log("→ npx cap sync android");
  run("npx cap sync android");
}

function build() {
  prepareWww();
  wwwSize();
  if (arg("--www-only")) { console.log("✓ --www-only：只准备了 www/"); return; }
  ensureAndroid();
  if (!arg("--skip-assets")) {
    console.log("→ npx capacitor-assets generate --android");
    run("npx capacitor-assets generate --android");
  }
  console.log("→ node scripts/patch-android.mjs");
  run("node scripts/patch-android.mjs", { cwd: ROOT });
  // 固定签名 keystore（与 CI 相同）
  const ksHome = join(ENV.USERPROFILE || ENV.HOME || process.env.USERPROFILE || "", ".android");
  try {
    mkdirSync(ksHome, { recursive: true });
    cpSync(join(ROOT, "config", "android", "debug.keystore"), join(ksHome, "debug.keystore"), { force: true });
  } catch (e) { /* 忽略：gradle 内已用项目内 keystore 绝对路径 */ }
  cpSync(join(ROOT, "config", "android", "debug.keystore"), join(ANDROID, "app", "debug.keystore"), { force: true });
  console.log("→ ./gradlew assembleDebug");
  const gradle = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
  run(`${gradle} assembleDebug --no-daemon`, { cwd: ANDROID, env: envNoProxy() });
  const apk = join(ANDROID, "app", "build", "outputs", "apk", "debug", "app-debug.apk");
  if (!existsSync(apk)) { console.error("✗ 未找到 APK：" + apk); process.exit(1); }
  const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
  const out = join(ROOT, "builds", `bible-study-local-v${version}.apk`);
  mkdirSync(join(ROOT, "builds"), { recursive: true });
  cpSync(apk, out, { force: true });
  console.log(`✓ 本地 APK：${out}（${(statSync(out).size / 1048576).toFixed(1)} MB）`);
  if (arg("--install")) {
    const adb = join(ENV.ANDROID_HOME || "", "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
    console.log("→ adb install -r");
    run(`"${adb}" install -r "${out}"`);
    console.log("✓ 已安装到设备");
  }
}

build();
