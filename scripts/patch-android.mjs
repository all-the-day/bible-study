#!/usr/bin/env node
/* ============================================================
 * patch-android.mjs — CI 帮手：把 config/android/ 的原生插件注入
 * 刚 `cap add android` 生成的 android/ 工程（幂等，可重复执行）
 * 1. 拷贝 ApkInstallerPlugin.java / OfflineStorePlugin.java / AudioControlPlugin.java /
 *    MediaPlaybackService.java / MainActivity.java
 * 2. 拷贝 file_paths.xml（FileProvider 路径）
 * 3. AndroidManifest.xml 幂等插入 REQUEST_INSTALL_PACKAGES + 听书前台服务权限 + queries + provider + service
 * ============================================================ */
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "config", "android");
const ANDROID = join(ROOT, "android");

if (!existsSync(join(ANDROID, "app"))) {
  console.error("android/ 工程不存在（先运行 npx cap add android）");
  process.exit(1);
}

/* 1. Java 源码 → app/src/main/java/com/allday/biblestudy/ */
const javaDir = join(ANDROID, "app", "src", "main", "java", "com", "allday", "biblestudy");
mkdirSync(javaDir, { recursive: true });
cpSync(join(SRC, "ApkInstallerPlugin.java"), join(javaDir, "ApkInstallerPlugin.java"));
cpSync(join(SRC, "OfflineStorePlugin.java"), join(javaDir, "OfflineStorePlugin.java"));
cpSync(join(SRC, "AudioControlPlugin.java"), join(javaDir, "AudioControlPlugin.java"));
cpSync(join(SRC, "MediaPlaybackService.java"), join(javaDir, "MediaPlaybackService.java"));
cpSync(join(SRC, "MainActivity.java"), join(javaDir, "MainActivity.java"));
console.log("✓ ApkInstallerPlugin.java / OfflineStorePlugin.java / AudioControlPlugin.java / MediaPlaybackService.java / MainActivity.java");

/* 2. file_paths.xml → app/src/main/res/xml/ */
const xmlDir = join(ANDROID, "app", "src", "main", "res", "xml");
mkdirSync(xmlDir, { recursive: true });
cpSync(join(SRC, "file_paths.xml"), join(xmlDir, "file_paths.xml"));
console.log("✓ file_paths.xml");

/* 3. AndroidManifest.xml：权限 + queries + FileProvider（幂等） */
const manifestPath = join(ANDROID, "app", "src", "main", "AndroidManifest.xml");
let manifest = readFileSync(manifestPath, "utf8");const PERMISSION = '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />';
// 听书系统级播放（2026-12-21）：前台服务 + 唤醒锁 + 通知（Android 13+）
const AUDIO_PERMISSIONS = `    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`;
const AUDIO_SERVICE = `    <service
        android:name="com.allday.biblestudy.MediaPlaybackService"
        android:exported="false"
        android:foregroundServiceType="mediaPlayback" />`;
const QUERIES = `    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/vnd.android.package-archive" />
        </intent>
    </queries>`;
const PROVIDER = `    <provider
        android:name="androidx.core.content.FileProvider"
        android:exported="false"
        android:authorities="com.allday.biblestudy.fileprovider"
        android:grantUriPermissions="true">
        <meta-data
            android:name="android.support.FILE_PROVIDER_PATHS"
            android:resource="@xml/file_paths" />
    </provider>`;

const insertBefore = (text, anchor, block) => {
  if (text.includes(block)) return text;   // 幂等：block 已存在则跳过
  return text.replace(anchor, block + "\n" + anchor);
};

if (!manifest.includes("REQUEST_INSTALL_PACKAGES")) {
  manifest = manifest.replace("</manifest>", PERMISSION + "\n</manifest>");
}
if (!manifest.includes("FOREGROUND_SERVICE_MEDIA_PLAYBACK")) {
  manifest = manifest.replace("</manifest>", AUDIO_PERMISSIONS + "\n</manifest>");
}
if (!manifest.includes("MediaPlaybackService")) {
  manifest = manifest.replace("</application>", AUDIO_SERVICE + "\n    </application>");
}
if (!manifest.includes("<queries>")) {
  manifest = insertBefore(manifest, "<application", QUERIES + "\n");
}
// 模板自带 FileProvider（${applicationId}.fileprovider + @xml/file_paths）时不再插入，
// 避免同 manifest 重复 provider（当前靠 merger 恰好合并，属侥幸）；file_paths.xml 由
// 第 2 步无条件覆盖，模板 provider 引用的 @xml/file_paths 即我们注入的版本
const HAS_PROVIDER = manifest.includes("androidx.core.content.FileProvider") && manifest.includes("FILE_PROVIDER_PATHS");
if (!HAS_PROVIDER && !manifest.includes("com.allday.biblestudy.fileprovider")) {
  manifest = manifest.replace("</application>", PROVIDER + "\n    </application>");
}
writeFileSync(manifestPath, manifest);
console.log("✓ AndroidManifest.xml（权限/queries/provider/听书前台服务）");

/* 4. 固定 debug 签名：改写 app/build.gradle 的 signingConfigs.debug，
     指向仓库内 keystore（绝对路径 + 显式密码，幂等）——CI 每次全新 runner，
     不固定签名会导致每次构建 keystore 不同、覆盖安装必须卸载重装 */
const gradlePath = join(ANDROID, "app", "build.gradle");
const ksPath = join(ROOT, "config", "android", "debug.keystore").replace(/\\/g, "/");
let gradle = readFileSync(gradlePath, "utf8");
const debugSignBlock = `debug {
            storeFile file("${ksPath}")
            storePassword "android"
            keyAlias "androiddebugkey"
            keyPassword "android"
        }`;
if (/storeFile\s+file\(/.test(gradle)) {
  // 已有 storeFile：替换路径 + 补全密码/别名
  gradle = gradle.replace(/storeFile\s+file\([^)]*\)/, `storeFile file("${ksPath}")`);
  if (!/storePassword/.test(gradle)) {
    gradle = gradle.replace(
      /storeFile\s+file\([^)]*\)/,
      `storeFile file("${ksPath}")\n            storePassword "android"\n            keyAlias "androiddebugkey"\n            keyPassword "android"`
    );
  }
} else if (gradle.includes("signingConfigs")) {
  // 有 signingConfigs 但无 storeFile：插入 debug 条目
  gradle = gradle.replace(/signingConfigs\s*\{/, `signingConfigs {\n        ${debugSignBlock}`);
} else {
  // 无 signingConfigs：在 android 块内插入
  gradle = gradle.replace(/android\s*\{/, `android {\n    signingConfigs {\n        ${debugSignBlock}\n    }`);
}
writeFileSync(gradlePath, gradle);
const shown = gradle.match(/signingConfigs\s*\{[\s\S]*?\n\s*\}/)?.[0] || "";
console.log("✓ build.gradle 固定签名配置：\n" + shown);

/* 5. 版本号：versionName = package.json 版本、versionCode = 语义版本转整数
     （cap add 模板默认 versionCode=1/versionName='1.0'，不改写则系统「应用信息」
      永远显示 1.0，且系统层无法区分新旧包；幂等） */
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const [maj, min, pat] = (pkg.version || "1.0.0").split(".").map((x) => parseInt(x, 10) || 0);
const versionCode = maj * 10000 + min * 100 + pat;
const versionName = pkg.version;

// 5a. variables.gradle（Capacitor 模板：defaultConfig 引用 rootProject.ext.versionCode/versionName）
const varsPath = join(ANDROID, "variables.gradle");
if (existsSync(varsPath)) {
  let vars = readFileSync(varsPath, "utf8");
  vars = vars.replace(/versionCode\s*=\s*\d+/, `versionCode = ${versionCode}`);
  vars = vars.replace(/versionName\s*=\s*'[^']*'/, `versionName = '${versionName}'`);
  writeFileSync(varsPath, vars);
  console.log(`✓ variables.gradle 版本号：versionCode=${versionCode} versionName=${versionName}`);
}

// 5b. app/build.gradle defaultConfig 内联 versionCode/versionName（非 ext 引用时兜底）
let gradleV = readFileSync(gradlePath, "utf8");
if (/versionCode\s+rootProject\.ext/.test(gradleV) || /versionName\s+rootProject\.ext/.test(gradleV)) {
  console.log("✓ app/build.gradle 版本号：引用 variables.gradle（无需改写）");
} else {
  gradleV = gradleV.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradleV = gradleV.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
  if (gradleV !== readFileSync(gradlePath, "utf8")) {
    writeFileSync(gradlePath, gradleV);
    console.log(`✓ app/build.gradle 版本号：versionCode=${versionCode} versionName=${versionName}`);
  }
}
console.log("patch-android 完成");
