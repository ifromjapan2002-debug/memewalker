package com.memewalker.astra;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.*;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.util.Linkify;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import com.google.ar.core.ArCoreApk;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class MainActivity extends Activity implements ARCamera.Output {
    // Only APK assets resolve under this origin. The app has no INTERNET permission.
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final int CAMERA = 10, OPEN = 11, EXPORT = 12;
    private WebView web;
    private ARCamera ar;
    private LocalCapture capture;
    private boolean resumed, consent, installAsked, installed, permissionAsked, paused;
    private boolean goggles, ready, previewRequested, asking;
    private boolean selfie, switching, poseEnabled, recording;
    private long lastCameraFrame;
    private int photos;
    private volatile boolean destroyed;
    private String pendingMessage;
    private byte[] exportData;
    private ValueCallback<Uri[]> files;
    private final AtomicBoolean evaluating = new AtomicBoolean();
    private final AtomicBoolean evaluatingPose = new AtomicBoolean();
    private final android.os.Handler padHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private int padId = -1;
    private float padX, padY;
    private final Runnable padHeartbeat = new Runnable() {
        @Override public void run() {
            if (!resumed || destroyed) return;
            if (padId >= 0 && InputDevice.getDevice(padId) == null) resetPad();
            if (padId >= 0) sendPad(null);
            padHandler.postDelayed(this, 100);
        }
    };

    private void sendPad(String button) {
        if (!ready || destroyed || web == null) return;
        String json = "{\"connected\":" + (padId >= 0) + ",\"x\":" + padX +
                ",\"y\":" + padY + (button == null ? "" : ",\"button\":" + JSONObject.quote(button)) + "}";
        web.evaluateJavascript("window.MW && window.MW.controller(" + json + ")", null);
    }

    private void resetPad() {
        padId = -1; padX = padY = 0;
        sendPad(null);
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (event.isFromSource(InputDevice.SOURCE_JOYSTICK) && event.getActionMasked() == MotionEvent.ACTION_MOVE) {
            padId = event.getDeviceId();
            float x = event.getAxisValue(MotionEvent.AXIS_X), y = event.getAxisValue(MotionEvent.AXIS_Y);
            padX = Math.abs(x) > .12f ? x : event.getAxisValue(MotionEvent.AXIS_HAT_X);
            padY = Math.abs(y) > .12f ? y : event.getAxisValue(MotionEvent.AXIS_HAT_Y);
            if (!Float.isFinite(padX) || !Float.isFinite(padY)) padX = padY = 0;
            sendPad(null);
            return true;
        }
        return super.dispatchGenericMotionEvent(event);
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.isFromSource(InputDevice.SOURCE_GAMEPAD) || event.isFromSource(InputDevice.SOURCE_JOYSTICK)) {
            String button = switch(event.getKeyCode()) {
                case KeyEvent.KEYCODE_BUTTON_A -> "south";
                case KeyEvent.KEYCODE_BUTTON_B -> "east";
                case KeyEvent.KEYCODE_BUTTON_X -> "west";
                case KeyEvent.KEYCODE_BUTTON_Y -> "north";
                case KeyEvent.KEYCODE_BUTTON_L1 -> "left";
                case KeyEvent.KEYCODE_BUTTON_R1 -> "right";
                case KeyEvent.KEYCODE_BUTTON_START, KeyEvent.KEYCODE_BUTTON_SELECT -> "menu";
                default -> null;
            };
            if (button != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    if (padId != event.getDeviceId()) { padX = padY = 0; }
                    padId = event.getDeviceId();
                    sendPad(button);
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        TextureView video = new TextureView(this);
        ar = new ARCamera(video, getWindowManager().getDefaultDisplay(), this);
        root.addView(video);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);
        capture = new LocalCapture(getWindow(), (message, videoState) ->
                runOnUiThread(() -> {
                    if (videoState != null) recording = videoState;
                    else photos--;
                    event(message, videoState, null);
                }));
        configureWebView();
        web.loadUrl(ORIGIN + "index.html");
        disclosure();
    }

    private void disclosure() {
        if (asking) return;
        asking = true;
        TextView explanation = new TextView(this);
        int gap = (int) (20 * getResources().getDisplayMetrics().density);
        explanation.setPadding(gap, gap, gap, 0);
        explanation.setAutoLinkMask(Linkify.WEB_URLS);
        explanation.setText(R.string.ar_disclosure);
        ScrollView scroller = new ScrollView(this);
        scroller.addView(explanation);
        new AlertDialog.Builder(this).setTitle("Meme Walker ・ AR の利用")
                .setView(scroller).setCancelable(false)
                .setPositiveButton("ARを使う", (d, i) -> {
                    asking = false;
                    consent = true;
                    syncAR();
                })
                .setNegativeButton("試写のみ", (d, i) -> previewOnly())
                .show();
    }

    private void previewOnly() {
        asking = false;
        if (!ready) {
            previewRequested = true;
            return;
        }
        previewRequested = false;
        web.evaluateJavascript("window.MW.event({preview:true,message:'ARを使うには設定の追跡リセットを押してください。'})", null);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                return true; // Never navigate away with a JavascriptInterface attached.
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith(ORIGIN)) {
                    String path = url.substring(ORIGIN.length());
                    if (path.matches("(studio/)?[A-Za-z0-9_.-]+\\.(js|html|css)")) {
                        String mime = path.endsWith(".html") ? "text/html" :
                                (path.endsWith(".css") ? "text/css" : "application/javascript");
                        try {
                            return new WebResourceResponse(mime, "UTF-8", getAssets().open(path));
                        } catch (IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail detail) {
                ((ViewGroup) w.getParent()).removeView(w);
                Toast.makeText(MainActivity.this, "描画を再起動します。軽い素材でお試しください。",
                        Toast.LENGTH_LONG).show();
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback,
                                                       FileChooserParams options) {
                if (files != null) files.onReceiveValue(null);
                files = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                                options.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(intent, OPEN);
                } catch (ActivityNotFoundException error) {
                    files = null;
                    callback.onReceiveValue(null);
                    notifyUser("ファイル選択を開けませんでした。");
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
    }

    private final class Bridge {
        @JavascriptInterface public void postMessage(String json) {
            if (destroyed || json == null || json.length() > 8 * 1024 * 1024) return;
            try {
                JSONObject object = new JSONObject(json);
                runOnUiThread(() -> { if (!destroyed) handle(object); });
            } catch (JSONException ignored) {}
        }
    }

    private void handle(JSONObject message) {
        boolean enabled = message.optBoolean("enabled");
        switch (message.optString("type")) {
            case "ready" -> {
                ready = true;
                if (previewRequested) previewOnly();
                syncAR();
                if (pendingMessage != null) event(pendingMessage, null, null);
                pendingMessage = null;
            }
            case "place" -> {
                if (switching || selfie || goggles) return;
                float x = (float) message.optDouble("x", 0.5);
                float y = (float) message.optDouble("y", 0.5);
                if (x >= 0 && x <= 1 && y >= 0 && y <= 1)
                    ar.place(x, y, message.optBoolean("estimated"));
            }
            case "pause" -> {
                if (goggles) toggleGoggles(false);
                paused = true;
                pauseCapture();
                syncAR();
            }
            case "resume" -> {
                if (paused && !consent && ready) {
                    disclosure();
                }
                paused = false;
                syncAR();
            }
            case "reset" -> {
                if (!consent) { disclosure(); return; }
                if (switching || goggles || recording || photos > 0) return;
                if (selfie) { notifyUser("外カメラに切り替えてください。"); return; }
                lastCameraFrame = 0;
                permissionAsked = false;
                ar.reset();
                syncAR();
            }
            case "depth" -> ar.setDepth(enabled);
            case "selfie" -> {
                if (!ready || !resumed || paused || !consent || !installed || goggles ||
                        switching || recording || photos > 0) {
                    event("撮影や左右表示を終了し、カメラを起動してから切り替えてください。",
                            null, null, selfie);
                    return;
                }
                if (enabled == selfie) {
                    event(selfie ? "内カメラ" : "外カメラ", null, null, selfie);
                    return;
                }
                switching = true;
                poseEnabled = false;
                ar.setPose(false);
                ar.setSelfie(enabled);
            }
            case "pose" -> {
                poseEnabled = enabled && selfie && !switching && resumed && !paused && consent;
                ar.setPose(poseEnabled);
            }
            case "goggles" -> toggleGoggles(enabled);
            case "photo" -> {
                if (!canCapture()) { notifyUser("カメラの起動を確認してください。"); return; }
                photos++;
                capture.photo(bounds());
            }
            case "video" -> {
                if (enabled && recording) return;
                if (enabled && !canCapture()) {
                    event("カメラの起動を確認してください。", false, null);
                } else if (enabled) {
                    recording = true;
                    capture.start(bounds());
                } else capture.stop();
            }
            case "export" -> export(message);
        }
    }

    private boolean canCapture() {
        return ready && resumed && consent && installed && !paused && !switching && !goggles &&
                !recording && photos == 0 && lastCameraFrame > 0 &&
                SystemClock.elapsedRealtime() - lastCameraFrame < 1000 &&
                checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private void pauseCapture() {
        lastCameraFrame = 0;
        poseEnabled = false;
        ar.setPose(false);
        capture.stop();
    }

    private Rect bounds() {
        int[] offset = new int[2];
        web.getLocationInWindow(offset);
        return new Rect(offset[0], offset[1], offset[0] + web.getWidth(), offset[1] + web.getHeight());
    }

    private void toggleGoggles(boolean enabled) {
        if (enabled && (selfie || switching)) {
            event("外カメラでのみ使用できます。", null, false);
            return;
        }
        goggles = enabled && (goggles || canCapture()) && web.getWidth() > web.getHeight();
        ar.setGoggles(goggles);
        event(goggles ? "左右同一映像。座ったまま使用してください。" :
                (enabled ? "端末を横向きにしてください。" : "通常表示"), null, goggles);
    }

    private void export(JSONObject message) {
        if (exportData != null) return;
        String name = message.optString("name");
        byte[] bytes;
        if (message.has("base64")) {
            name = "avatar.vrm".equals(name) ? "avatar.vrm" : "motion.vrma";
            try {
                bytes = Base64.getDecoder().decode(message.getString("base64"));
                if (bytes.length < 20 || bytes[0] != 'g' || bytes[1] != 'l' ||
                        bytes[2] != 'T' || bytes[3] != 'F') throw new IllegalArgumentException();
            } catch (JSONException | IllegalArgumentException error) {
                notifyUser("VRM・VRMAデータが不正です。");
                return;
            }
        } else {
            if (!name.matches("[a-zA-Z0-9._-]{1,80}\\.mwpose(\\.json)?")) name = "motion.mwpose";
            bytes = message.optString("data").getBytes(StandardCharsets.UTF_8);
        }
        if (bytes.length == 0) { notifyUser("保存対象がありません。"); return; }
        exportData = bytes;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream")
                    .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                    .putExtra(Intent.EXTRA_TITLE, name), EXPORT);
        } catch (ActivityNotFoundException error) {
            exportData = null;
            notifyUser("保存先を選択できませんでした。");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        boolean selected = result == RESULT_OK && data != null;
        if (code == OPEN && files != null) {
            ArrayList<Uri> list = new ArrayList<>();
            if (selected && data.getClipData() != null) {
                ClipData clip = data.getClipData();
                for (int i = 0; i < clip.getItemCount(); i++) list.add(clip.getItemAt(i).getUri());
            } else if (selected) list.add(data.getData());
            list.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
            files.onReceiveValue(list.isEmpty() ? null : list.toArray(new Uri[0]));
            files = null;
        } else if (code == EXPORT && exportData != null) {
            byte[] bytes = exportData;
            exportData = null;
            if (!selected || data.getData() == null || !"content".equals(data.getData().getScheme())) return;
            Uri destination = data.getData();
            new Thread(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(destination, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(bytes);
                } catch (IOException | RuntimeException error) {
                    notifyUser("ファイルを書き出せませんでした。");
                    return;
                }
                notifyUser("ファイルを書き出しました。");
            }, "MemeWalker-Export").start();
        }
    }

    private void syncAR() {
        if (!resumed || paused || !consent || !ready) {
            ar.setRunning(false);
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ar.setRunning(false);
            if (!permissionAsked) {
                permissionAsked = true;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
            }
            return;
        }
        try {
            if (!installed) {
                if (ArCoreApk.getInstance().requestInstall(this, !installAsked) ==
                        ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    installAsked = true;
                    return;
                }
                installed = true;
            }
            ar.setRunning(true);
        } catch (Exception e) {
            installAsked = false;
            notifyUser("Google Play 開発者サービス（AR）の対応と更新を確認してください。");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != CAMERA) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) syncAR();
        else notifyUser("ARにはカメラ権限が必要です。設定で許可して追跡をリセットしてください。");
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        resumed = true;
        padHandler.removeCallbacks(padHeartbeat);
        padHandler.post(padHeartbeat);
        syncAR();
    }

    @Override protected void onPause() {
        resumed = false;
        padHandler.removeCallbacks(padHeartbeat);
        resetPad();
        if (goggles) toggleGoggles(false);
        pauseCapture();
        syncAR();
        web.onPause();
        super.onPause();
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        lastCameraFrame = 0;
        capture.stop();
        if (config.orientation != Configuration.ORIENTATION_LANDSCAPE && goggles) toggleGoggles(false);
    }

    @Override protected void onDestroy() {
        destroyed = true;
        padHandler.removeCallbacks(padHeartbeat);
        capture.close();
        ar.destroy();
        if (files != null) files.onReceiveValue(null);
        if (web.getParent() instanceof ViewGroup parent) parent.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    // Never enqueue unbounded frames if the renderer is importing or GPU-bound.
    @Override public boolean acceptsFrame() {
        return !destroyed && !evaluating.get();
    }

    @Override public void frame(String json) {
        if (destroyed || !evaluating.compareAndSet(false, true)) return;
        long acquired = SystemClock.elapsedRealtime();
        runOnUiThread(() -> {
            if (destroyed || !ready || paused || !resumed || switching || !consent ||
                    SystemClock.elapsedRealtime() - acquired > 250) {
                evaluating.set(false);
                return;
            }
            lastCameraFrame = acquired;
            web.evaluateJavascript("window.MW && window.MW.frame(" + json + ")",
                    ignored -> evaluating.set(false));
        });
    }

    @Override public void cameraStopped(boolean front, String message) {
        runOnUiThread(() -> {
            if (destroyed) return;
            pauseCapture();
            if (goggles) toggleGoggles(false);
            cameraChanged(front, message);
        });
    }

    @Override public void cameraChanged(boolean front, String message) {
        runOnUiThread(() -> {
            if (destroyed) return;
            switching = false;
            lastCameraFrame = 0;
            selfie = front;
            poseEnabled = false;
            event(message, null, null, selfie);
        });
    }

    @Override public void pose(String base64) {
        if (destroyed || !evaluatingPose.compareAndSet(false, true)) return;
        runOnUiThread(() -> {
            if (destroyed || !ready || !resumed || paused || !selfie || switching || !poseEnabled) {
                evaluatingPose.set(false);
                return;
            }
            web.evaluateJavascript("window.MW?.pose?.('" + base64 + "')",
                    ignored -> evaluatingPose.set(false));
        });
    }

    @Override public void notifyUser(String message) {
        runOnUiThread(() -> event(message, null, null));
    }

    private void event(String message, Boolean recording, Boolean gogglesOn) {
        event(message, recording, gogglesOn, null);
    }

    private void event(String message, Boolean recording, Boolean gogglesOn, Boolean front) {
        if (destroyed) return;
        if (!ready) { pendingMessage = message; return; }
        String json = "{\"message\":" + JSONObject.quote(message)
                + (recording == null ? "" : ",\"recording\":" + recording)
                + (gogglesOn == null ? "" : ",\"goggles\":" + gogglesOn)
                + (front == null ? "" : ",\"selfie\":" + front) + "}";
        web.evaluateJavascript("window.MW && window.MW.event(" + json + ")", null);
    }
}
