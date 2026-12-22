package com.allday.biblestudy;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;


/**
 * 听书系统级控制服务（2026-12-21）：
 * - MediaSession：锁屏/通知栏/蓝牙耳机按键（播放、暂停、上/下一段、±15 秒、停止）
 * - PARTIAL_WAKE_LOCK：息屏后 CPU 不休眠，降低网络流被系统掐断的概率
 * - 监听 ACTION_AUDIO_BECOMING_NOISY：耳机/蓝牙耳机摘下 → 自动暂停（发事件给 JS 执行 pause）
 * - 通知（MediaStyle）：上一段 / 播放·暂停 / 下一段 / 停止，点击通知回到 App
 *
 * 音频本体仍由 WebView 的 <audio> 播放（本服务不碰音频，也不申请 AudioFocus——WebView 已持有，
 * 重复申请会自抢导致暂停）。事件经 AudioControlPlugin 的静态桥发给 JS；JS 是真源。
 * 由 CI 的 scripts/patch-android.mjs 注入 android/ 工程（config/android/ 为源）。
 */
public class MediaPlaybackService extends Service {

    private static final String TAG = "BibleStudyAudio";
    public static final String CHANNEL_ID = "bible_study_audio";
    public static final int NOTIFICATION_ID = 4101;

    // 通知按钮/MediaSession → JS 的事件（JS 用 AudioControl.addListener(事件名, handler) 接收）
    public static final String ACTION_PLAY = "com.allday.biblestudy.AUDIO_PLAY";
    public static final String ACTION_PAUSE = "com.allday.biblestudy.AUDIO_PAUSE";
    public static final String ACTION_NEXT = "com.allday.biblestudy.AUDIO_NEXT";
    public static final String ACTION_PREV = "com.allday.biblestudy.AUDIO_PREV";
    public static final String ACTION_STOP = "com.allday.biblestudy.AUDIO_STOP";
    public static final String ACTION_NOISY = "com.allday.biblestudy.AUDIO_BECOMING_NOISY";
    public static final String ACTION_FORWARD = "com.allday.biblestudy.AUDIO_FORWARD";
    public static final String ACTION_REWIND = "com.allday.biblestudy.AUDIO_REWIND";
    /** JS 侧 AudioControl.stop() 发的广播动作（停止服务本身，不回调 JS） */
    public static final String ACTION_STOP_SERVICE = "com.allday.biblestudy.AUDIO_STOP_SERVICE";

    public static final String EV_PLAY = "play";
    public static final String EV_PAUSE = "pause";
    public static final String EV_NEXT = "next";
    public static final String EV_PREV = "prev";
    public static final String EV_STOP = "stop";
    public static final String EV_NOISY = "noisy";
    public static final String EV_SEEK_TO = "seekTo";
    public static final String EV_FORWARD = "forward";
    public static final String EV_REWIND = "rewind";

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private boolean playing = false;
    private boolean started = false;
    /** 进程内可见：服务是否已进入前台（插件据此决定用 startService 还是 startForegroundService） */
    static volatile boolean foregroundRunning = false;
    private boolean noisyRegistered = false;
    private boolean controlRegistered = false;
    private String title = "听书";
    private String artist = "";
    private String album = "";
    private long positionMs = 0;
    private long durationMs = 0;
    private float speed = 1f;

    /** 插件 load() 时注册进来的 JS 事件桥 */
    static class JS_BRIDGE {
        interface Listener {
            void onAudioEvent(String event, long seekTo);
        }
        private static Listener listener;
        static synchronized void setListener(Listener l) { listener = l; }
        static synchronized void emit(String event, long seekTo) {
            Listener l = listener;
            if (l == null) {
                Log.w(TAG, "JS bridge not ready, drop event: " + event);
                return;
            }
            l.onAudioEvent(event, seekTo);
        }
    }

    private void emit(String event) { JS_BRIDGE.emit(event, -1L); }
    private void emit(String event, long seekTo) { JS_BRIDGE.emit(event, seekTo); }

    // 耳机拔出（有线耳机/部分蓝牙）→ 自动暂停；蓝牙连接状态变化靠系统发 becoming-noisy
    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                Log.i(TAG, "ACTION_AUDIO_BECOMING_NOISY → auto pause");
                applyPausedLocally();
                emit(EV_NOISY);
            }
        }
    };

    // 通知栏按钮：PendingIntent.getBroadcast 的 intent 到这里（不会重新调 onStartCommand）
    private final BroadcastReceiver controlReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent == null ? null : intent.getAction();
            if (ACTION_PLAY.equals(action)) {
                Log.i(TAG, "notification: PLAY");
                emit(EV_PLAY);
            } else if (ACTION_PAUSE.equals(action)) {
                Log.i(TAG, "notification: PAUSE");
                applyPausedLocally();
                emit(EV_PAUSE);
            } else if (ACTION_NEXT.equals(action)) {
                emit(EV_NEXT);
            } else if (ACTION_PREV.equals(action)) {
                emit(EV_PREV);
            } else if (ACTION_STOP.equals(action)) {
                emit(EV_STOP);
            } else if (ACTION_STOP_SERVICE.equals(action)) {
                // JS 侧 stop()（AudioControl.stop）走广播：避开后台 startService 限制
                Log.i(TAG, "stop service requested");
                playing = false;
                releaseWakeLock();
                stopForegroundCompat();
                foregroundRunning = false;
                stopSelf();
            }
        }
    };

    /** Android 13+ 动态注册非系统广播必须显式传 RECEIVER_NOT_EXPORTED（targetSdk 34 否则 SecurityException） */
    private void registerReceiverCompat(BroadcastReceiver r, IntentFilter f) {
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(r, f);
        }
    }

    private void applyPausedLocally() {
        playing = false;
        releaseWakeLock();
        updateSessionPlaybackState();
        updateNotification();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        mediaSession = new MediaSession(this, "BibleStudyAudio");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                Log.i(TAG, "MediaSession onPlay");
                emit(EV_PLAY);
            }

            @Override
            public void onPause() {
                Log.i(TAG, "MediaSession onPause");
                applyPausedLocally();
                emit(EV_PAUSE);
            }

            @Override
            public void onStop() {
                Log.i(TAG, "MediaSession onStop");
                emit(EV_STOP);
            }

            @Override
            public void onSkipToNext() {
                Log.i(TAG, "MediaSession onSkipToNext");
                emit(EV_NEXT);
            }

            @Override
            public void onSkipToPrevious() {
                Log.i(TAG, "MediaSession onSkipToPrevious");
                emit(EV_PREV);
            }

            @Override
            public void onSeekTo(long pos) {
                Log.i(TAG, "MediaSession onSeekTo " + pos);
                emit(EV_SEEK_TO, pos);
            }

            @Override
            public void onFastForward() {
                emit(EV_FORWARD);
            }

            @Override
            public void onRewind() {
                emit(EV_REWIND);
            }
        });
        mediaSession.setActive(true);
        try {
            registerReceiverCompat(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
            noisyRegistered = true;
        } catch (Exception e) {
            Log.w(TAG, "register noisy receiver failed", e);
        }
        try {
            IntentFilter f = new IntentFilter();
            f.addAction(ACTION_PLAY);
            f.addAction(ACTION_PAUSE);
            f.addAction(ACTION_NEXT);
            f.addAction(ACTION_PREV);
            f.addAction(ACTION_STOP);
            f.addAction(ACTION_STOP_SERVICE);
            registerReceiverCompat(controlReceiver, f);
            controlRegistered = true;
        } catch (Exception e) {
            Log.w(TAG, "register control receiver failed", e);
        }
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BibleStudy:Audio");
            wakeLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            if (intent.hasExtra("title")) title = intent.getStringExtra("title");
            if (intent.hasExtra("artist")) artist = intent.getStringExtra("artist");
            if (intent.hasExtra("album")) album = intent.getStringExtra("album");
            if (intent.hasExtra("playing")) playing = intent.getBooleanExtra("playing", playing);
            if (intent.hasExtra("position")) positionMs = intent.getLongExtra("position", positionMs);
            if (intent.hasExtra("duration")) durationMs = intent.getLongExtra("duration", durationMs);
            if (intent.hasExtra("speed")) speed = intent.getFloatExtra("speed", speed);
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) {
                // JS 主动停止（兜底路径；正常走 ACTION_STOP_SERVICE 广播）：清通知、退出前台
                playing = false;
                releaseWakeLock();
                // 若是经 startForegroundService 拉起，必须先 startForeground 再停，否则系统报 ANR 异常
                if (!started) { startForegroundCompat(); started = true; }
                stopForegroundCompat();
                foregroundRunning = false;
                stopSelf();
                return START_NOT_STICKY;
            }
        }
        if (playing) acquireWakeLock(); else releaseWakeLock();
        if (!started) {
            startForegroundCompat();
            started = true;
            foregroundRunning = true;
        }
        updateSessionPlaybackState();
        updateNotification();
        // 被系统杀后不自动重启（重启时 WebView 已不在，Service 只剩空壳通知）
        return START_NOT_STICKY;
    }

    /** Android 14（API 34）要求声明前台服务类型；API 29+ 用三参 startForeground 显式传类型 */
    private void startForegroundCompat() {
        Notification n = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, n);
            }
        } catch (Exception e) {
            Log.e(TAG, "startForeground failed: " + e.getMessage(), e);
            try {
                startForeground(NOTIFICATION_ID, n);
            } catch (Exception e2) {
                Log.e(TAG, "fallback startForeground failed", e2);
            }
        }
    }

    private void stopForegroundCompat() {
        try {
            stopForeground(true);
        } catch (Exception e) { /* 忽略 */ }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "听书播放",
                        NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("听书正在播放时的系统控制栏");
                ch.setShowBadge(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private PendingIntent contentIntent() {
        Intent i = new Intent(this, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(this, 0, i, flags);
    }

    private PendingIntent broadcastPi(String action, int code) {
        Intent i = new Intent(action);
        i.setPackage(getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(this, code, i, flags);
    }

    private Notification buildNotification() {
        PendingIntent playPi = broadcastPi(ACTION_PLAY, 1);
        PendingIntent pausePi = broadcastPi(ACTION_PAUSE, 2);
        PendingIntent nextPi = broadcastPi(ACTION_NEXT, 3);
        PendingIntent prevPi = broadcastPi(ACTION_PREV, 4);
        PendingIntent stopPi = broadcastPi(ACTION_STOP, 5);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, CHANNEL_ID);
        } else {
            b = new Notification.Builder(this);
        }
        b.setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title)
                .setContentText(artist)
                .setSubText(album)
                .setContentIntent(contentIntent())
                // 暂停也保持 ongoing：通知可恢复服务，用户只能点「停止」才退出；
                // 否则划掉暂停通知会让 Service 被系统回收，耳机/锁屏控制随之失效。
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(new Notification.Action(android.R.drawable.ic_media_previous, "上一段", prevPi))
                .addAction(new Notification.Action(
                        playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        playing ? "暂停" : "播放", playing ? pausePi : playPi))
                .addAction(new Notification.Action(android.R.drawable.ic_media_next, "下一段", nextPi))
                .addAction(new Notification.Action(android.R.drawable.ic_menu_close_clear_cancel, "停止", stopPi));
        Bitmap big = largeIconBitmap();
        if (big != null) b.setLargeIcon(big);
        try {
            // 平台 MediaStyle（API 21+）：无需 androidx.media 依赖
            Notification.MediaStyle ms = new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2);
            b.setStyle(ms);
        } catch (Throwable t) {
            Log.w(TAG, "MediaStyle unavailable: " + t.getMessage());
        }
        return b.build();
    }

    private Bitmap largeIconBitmap() {
        try {
            int id = getResources().getIdentifier("ic_launcher", "mipmap", getPackageName());
            if (id != 0) return BitmapFactory.decodeResource(getResources(), id);
            id = getResources().getIdentifier("ic_launcher", "drawable", getPackageName());
            if (id != 0) return BitmapFactory.decodeResource(getResources(), id);
        } catch (Exception e) { /* 忽略 */ }
        return null;
    }

    private void updateNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            try { nm.notify(NOTIFICATION_ID, buildNotification()); } catch (Exception e) { Log.w(TAG, "notify failed", e); }
        }
    }

    private void updateSessionPlaybackState() {
        if (mediaSession == null) return;
        MediaMetadata md = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
                .build();
        mediaSession.setMetadata(md);
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND;
        PlaybackState.Builder pb = new PlaybackState.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, positionMs, speed);
        mediaSession.setPlaybackState(pb.build());
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
        } catch (Exception e) { Log.w(TAG, "wakeLock acquire failed", e); }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception e) { Log.w(TAG, "wakeLock release failed", e); }
    }

    @Override
    public void onDestroy() {
        Log.i(TAG, "onDestroy");
        releaseWakeLock();
        if (noisyRegistered) {
            try { unregisterReceiver(noisyReceiver); } catch (Exception e) { /* 忽略 */ }
            noisyRegistered = false;
        }
        if (controlRegistered) {
            try { unregisterReceiver(controlReceiver); } catch (Exception e) { /* 忽略 */ }
            controlRegistered = false;
        }
        if (mediaSession != null) {
            try { mediaSession.setActive(false); mediaSession.release(); } catch (Exception e) { /* 忽略 */ }
            mediaSession = null;
        }
        started = false;
        foregroundRunning = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
