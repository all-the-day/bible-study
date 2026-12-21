package com.allday.biblestudy;

import android.content.Intent;
import android.os.Build;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 听书系统级控制插件（2026-12-21）：把 WebView 里的听书播放同步到 Android 系统媒体层
 * （MediaSession + 通知栏/锁屏控制 + 蓝牙/耳机按键 + 摘下耳机自动暂停）。
 *
 * 前端 JS 驱动：
 *   AudioControl.start({title, artist, album, playing, position, duration, speed})
 *       启动/更新 MediaPlaybackService（前台服务 + MediaSession + 通知 + wakeLock）
 *   AudioControl.setPlaying({playing})   仅更新播放/暂停（暂停即释放 wakeLock）
 *   AudioControl.update({position, duration, ...})  更新进度/元数据（锁屏/通知进度）
 *   AudioControl.stop()                 停止服务、清通知、释放 wakeLock/MediaSession
 *   AudioControl.requestNotification()  请求 Android 13+ 通知权限（可选，拒绝也能播放）
 *
 * 原生 → JS 事件（AudioControl.addListener(事件名, handler)）：
 *   play / pause / next / prev / stop / noisy（摘下耳机）/ seekTo（data.position）/ forward / rewind
 */
@CapacitorPlugin(name = "AudioControl")
public class AudioControlPlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        MediaPlaybackService.JS_BRIDGE.setListener((event, seekTo) -> {
            JSObject data = new JSObject();
            if ("seekTo".equals(event)) data.put("position", seekTo);
            notifyListeners(event, data);
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        Intent i = new Intent(getContext(), MediaPlaybackService.class);
        putCommon(i, call);
        startFgService(i);
        resolveOk(call);
    }

    @PluginMethod
    public void setPlaying(PluginCall call) {
        Boolean playing = call.getBoolean("playing");
        Intent i = new Intent(getContext(), MediaPlaybackService.class);
        if (playing != null) i.putExtra("playing", playing);
        startFgService(i);
        resolveOk(call);
    }

    @PluginMethod
    public void update(PluginCall call) {
        Intent i = new Intent(getContext(), MediaPlaybackService.class);
        putCommon(i, call);
        startFgService(i);
        resolveOk(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        // 用广播通知正在运行的服务自停：避开后台 startService 限制（锁屏/后台点停止时也可能触发）。
        // 服务不在跑时广播没人收，正好不需要停（不走 startService：避免服务不存在时被 `stopSelf` 前
        // 拉起一个前台实例、闪一下通知）。
        try {
            Intent i = new Intent(MediaPlaybackService.ACTION_STOP_SERVICE);
            i.setPackage(getContext().getPackageName());
            getContext().sendBroadcast(i);
        } catch (Exception e) {
            Log.w("BibleStudyAudio", "stop failed: " + e.getMessage());
        }
        resolveOk(call);
    }

    /** Android 13+ 通知权限：请求一次；拒绝不影响播放（只是通知栏不显示，锁屏卡片也靠通知） */
    @PluginMethod
    public void requestNotification(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                String perm = "android.permission.POST_NOTIFICATIONS";
                if (getContext().checkSelfPermission(perm) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    getActivity().requestPermissions(new String[]{perm}, 4001);
                }
            }
        } catch (Exception e) {
            Log.w("BibleStudyAudio", "requestNotification failed: " + e.getMessage());
        }
        resolveOk(call);
    }

    private void putCommon(Intent i, PluginCall call) {
        String title = call.getString("title");
        if (title != null) i.putExtra("title", title);
        String artist = call.getString("artist");
        if (artist != null) i.putExtra("artist", artist);
        String album = call.getString("album");
        if (album != null) i.putExtra("album", album);
        Double pos = call.getDouble("position");
        if (pos != null) i.putExtra("position", pos.longValue());
        Double dur = call.getDouble("duration");
        if (dur != null) i.putExtra("duration", dur.longValue());
        Double speed = call.getDouble("speed");
        if (speed != null) i.putExtra("speed", speed.floatValue());
        Boolean playing = call.getBoolean("playing");
        if (playing != null) i.putExtra("playing", playing);
    }

    private void startFgService(Intent i) {
        try {
            // 服务已在前台运行时用普通 startService（后台限制允许）；首次用 startForegroundService 拉起
            if (MediaPlaybackService.foregroundRunning) {
                getContext().startService(i);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(i);
            } else {
                getContext().startService(i);
            }
        } catch (Exception e) {
            // 失败不卡死播放：JS 不用等 ok 也继续播放
            Log.w("BibleStudyAudio", "startService failed: " + e.getMessage());
        }
    }

    private void resolveOk(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }
}
