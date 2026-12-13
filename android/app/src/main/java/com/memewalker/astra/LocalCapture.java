package com.memewalker.astra;

import android.content.*;
import android.graphics.*;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.*;
import java.io.*;

/** Capture only this app's camera + renderer window. No microphone, screen
 * projection grants or broad media permissions are required on Android 10+. */
final class LocalCapture {
    interface Callback { void result(String message, Boolean recording); }
    private final ContentResolver resolver;
    private final Window window;
    private final Callback callback;
    private final HandlerThread encoder = new HandlerThread("MemeWalker-Capture");
    private final Handler io;
    private Recording active;

    LocalCapture(Window window, Callback callback) {
        this.window = window;
        this.callback = callback;
        resolver = window.getContext().getContentResolver();
        encoder.start();
        io = new Handler(encoder.getLooper());
    }

    private Uri pending(boolean video) throws IOException {
        ContentValues row = new ContentValues();
        row.put(MediaStore.MediaColumns.DISPLAY_NAME,
                "MemeWalker-" + System.currentTimeMillis() + (video ? ".mp4" : ".jpg"));
        row.put(MediaStore.MediaColumns.MIME_TYPE, video ? "video/mp4" : "image/jpeg");
        row.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES :
                Environment.DIRECTORY_PICTURES) + "/MemeWalker");
        row.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI :
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, row);
        if (uri == null) throw new IOException("Cannot create media");
        return uri;
    }

    private void publish(Uri uri) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        if (resolver.update(uri, values, null, null) <= 0) throw new IOException("Publish failed");
    }

    private void discard(Uri uri) {
        if (uri == null) return;
        try { resolver.delete(uri, null, null); } catch (RuntimeException ignored) {}
    }

    void photo(Rect bounds) {
        io.postDelayed(() -> {
            try {
                Bitmap image = Bitmap.createBitmap(bounds.width(), bounds.height(), Bitmap.Config.ARGB_8888);
                PixelCopy.request(window, new Rect(bounds), image, copyResult -> {
                    Uri uri = null;
                    try {
                        if (copyResult != PixelCopy.SUCCESS) throw new IOException("Capture failed");
                        uri = pending(false);
                        try (OutputStream out = resolver.openOutputStream(uri)) {
                            if (out == null || !image.compress(Bitmap.CompressFormat.JPEG, 95, out))
                                throw new IOException("JPEG write failed");
                        }
                        publish(uri);
                        callback.result("写真を保存しました。", null);
                    } catch (IOException | RuntimeException error) {
                        discard(uri);
                        callback.result("写真を保存できません。空き容量を確認してください。", null);
                    } finally {
                        image.recycle();
                    }
                }, io);
            } catch (RuntimeException error) {
                callback.result("撮影できませんでした。", null);
            }
        }, 100);
    }

    void start(Rect bounds) {
        io.post(() -> {
            if (active != null) return;
            active = new Recording(bounds);
            try {
                active.open();
                callback.result("", true);
                io.postDelayed(active, 150);
            } catch (IOException | RuntimeException error) {
                active.finish(false);
            }
        });
    }

    void stop() {
        io.post(() -> {
            if (active != null) active.finish(true);
        });
    }

    void close() {
        stop();
        encoder.quitSafely();
    }

    private final class Recording implements Runnable {
        private final Rect bounds;
        private Uri uri;
        private MediaRecorder recorder;
        private Surface surface;
        private Bitmap pixels;
        private int frameCount;
        private boolean started;

        Recording(Rect bounds) { this.bounds = new Rect(bounds); }

        @SuppressWarnings("deprecation")
        void open() throws IOException {
            float factor = Math.min(1f, 1280f / Math.max(bounds.width(), bounds.height()));
            int width = ((int) (factor * bounds.width())) & ~15;
            int height = ((int) (factor * bounds.height())) & ~15;
            pixels = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            uri = pending(true);
            recorder = new MediaRecorder();
            recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            recorder.setVideoSize(width, height);
            recorder.setVideoFrameRate(20);
            recorder.setVideoEncodingBitRate(4_500_000);
            recorder.setOnErrorListener((r, what, extra) -> io.post(() -> finish(false)));
            try (ParcelFileDescriptor fd = resolver.openFileDescriptor(uri, "rw")) {
                if (fd == null) throw new IOException("Video write failed");
                recorder.setOutputFile(fd.getFileDescriptor());
                recorder.prepare();
            }
            surface = recorder.getSurface();
            recorder.start();
            started = true;
        }

        @Override public void run() {
            if (active != this) return;
            try {
                long startMs = SystemClock.uptimeMillis();
                PixelCopy.request(window, new Rect(bounds), pixels, result -> {
                    if (active != this) return;
                    if (result != PixelCopy.SUCCESS) { finish(false); return; }
                    try {
                        Canvas canvas = surface.lockHardwareCanvas();
                        try {
                            canvas.drawBitmap(pixels, null,
                                    new Rect(0, 0, canvas.getWidth(), canvas.getHeight()), null);
                        } finally {
                            surface.unlockCanvasAndPost(canvas);
                        }
                        frameCount++;
                        io.postAtTime(this, startMs + 50);
                    } catch (RuntimeException error) {
                        finish(false);
                    }
                }, io);
            } catch (RuntimeException error) {
                finish(false);
            }
        }

        void finish(boolean save) {
            if (active != this) return;
            active = null;
            io.removeCallbacks(this);
            try {
                if (started) recorder.stop();
                if (!save || frameCount == 0) throw new IOException("No valid recording");
                publish(uri);
                callback.result("動画を保存しました。", false);
            } catch (IOException | RuntimeException error) {
                discard(uri);
                callback.result("録画を保存できませんでした。空き容量と録画時間を確認してください。", false);
            } finally {
                if (recorder != null) recorder.release();
                if (surface != null) surface.release();
                // PixelCopy may still own the destination. Let it go out of
                // scope when its callback returns instead of recycling early.
                pixels = null;
            }
        }
    }
}
