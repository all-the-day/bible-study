package com.allday.biblestudy;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.zip.GZIPInputStream;

/**
 * OfflineStore 插件（2026-12-20 离线数据包）：原生侧文件存储 + gzip 解压。
 *
 * 数据目录：getContext().getFilesDir()/offline/（应用私有目录，卸载即清，不随 App 升级丢失）。
 * - list(path)  列出相对 path 下的文件（相对路径、正斜杠）
 * - read(path)  读文本（UTF-8）
 * - write(path, text)  写文本（自动建父目录）
 * - remove(path)  删文件或目录（path 以 / 结尾表示目录，整个目录递归删）
 * - gunzip(data)  解压 base64 的 gzip 数据，返回文本（WebView 的 DecompressionStream
 *                 视内核版本，原生兜底）
 *
 * 由 CI 的 scripts/patch-android.mjs 注入 android/ 工程（config/android/ 为源）。
 * 前端（offline.js）的 apk 后端直接调用这些方法；没有此插件时（旧 APK/网页）offline.js
 * 退回 web 后端（WebView Cache Storage），功能仍可用。
 */
@CapacitorPlugin(name = "OfflineStore")
public class OfflineStorePlugin extends Plugin {

    private static final String ROOT = "offline";

    private File rootDir() {
        File dir = new File(getContext().getFilesDir(), ROOT);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** 相对路径 → 安全文件（拒绝 .. 穿越） */
    private File resolve(String rel) throws IOException {
        String r = rel == null ? "" : rel.replace('\\', '/');
        while (r.startsWith("/")) r = r.substring(1);
        File base = rootDir();
        File f = new File(base, r);
        String canonicalBase = base.getCanonicalPath();
        String canonicalFile = f.getCanonicalPath();
        if (!canonicalFile.equals(canonicalBase) && !canonicalFile.startsWith(canonicalBase + File.separator)) {
            throw new IOException("非法路径: " + rel);
        }
        return f;
    }

    @PluginMethod
    public void list(PluginCall call) {
        String rel = call.getString("path");
        try {
            File f = resolve(rel == null ? "" : rel);
            ArrayList<String> out = new ArrayList<>();
            collect(f, out);
            JSObject ret = new JSObject();
            ret.put("files", toJsArray(out));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "列出失败" : e.getMessage());
        }
    }

    private void collect(File f, ArrayList<String> out) {
        if (f == null || !f.exists()) return;
        if (f.isFile()) {
            out.add(relativeOf(f));
            return;
        }
        File[] kids = f.listFiles();
        if (kids == null) return;
        for (File k : kids) {
            if (k.isDirectory()) collect(k, out);
            else out.add(relativeOf(k));
        }
    }

    private String relativeOf(File f) {
        String base = rootDir().getAbsolutePath();
        String p = f.getAbsolutePath();
        if (p.startsWith(base)) {
            p = p.substring(base.length());
            if (p.startsWith(File.separator)) p = p.substring(1);
        }
        return p.replace('\\', '/');
    }

    private com.getcapacitor.JSArray toJsArray(ArrayList<String> list) {
        com.getcapacitor.JSArray arr = new com.getcapacitor.JSArray();
        for (String s : list) arr.put(s);
        return arr;
    }

    @PluginMethod
    public void read(PluginCall call) {
        String rel = call.getString("path");
        try {
            File f = resolve(rel);
            if (!f.exists() || !f.isFile()) {
                // 返回 {text:null} 而非 null 本体：Capacitor 6 的 call.resolve 不接受裸 null 字符串的调用形态
                JSObject miss = new JSObject();
                miss.put("text", null);
                call.resolve(miss);
                return;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            InputStream in = new FileInputStream(f);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
            } finally { in.close(); }
            JSObject ret = new JSObject();
            ret.put("text", new String(bos.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "读取失败" : e.getMessage());
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String rel = call.getString("path");
        String text = call.getString("text");
        if (rel == null || rel.isEmpty()) { call.reject("路径不能为空"); return; }
        try {
            File f = resolve(rel);
            File parent = f.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("建目录失败");
            FileOutputStream out = new FileOutputStream(f);
            try { out.write((text == null ? "" : text).getBytes(StandardCharsets.UTF_8)); out.flush(); }
            finally { out.close(); }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "写入失败" : e.getMessage());
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String rel = call.getString("path");
        try {
            if (rel == null || rel.isEmpty() || rel.equals("/")) { call.reject("路径不能为空"); return; }
            File f = resolve(rel);
            deleteRecursive(f);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "删除失败" : e.getMessage());
        }
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        f.delete();
    }

    @PluginMethod
    public void gunzip(PluginCall call) {
        String data = call.getString("data");
        if (data == null) { call.reject("缺少数据"); return; }
        new Thread(() -> {
            try {
                byte[] bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT);
                GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(bytes));
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                try {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
                } finally { in.close(); }
                JSObject ret = new JSObject();
                ret.put("text", new String(bos.toByteArray(), StandardCharsets.UTF_8));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "解压失败" : e.getMessage());
            }
        }).start();
    }
}
