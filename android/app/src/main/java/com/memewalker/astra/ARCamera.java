package com.memewalker.astra;

import android.content.Context;
import android.graphics.SurfaceTexture;
import android.os.*;
import android.view.*;
import com.google.ar.core.*;
import java.util.Arrays;

/** Owns ARCore and EGL exclusively on one thread. Placement is a single raycast,
 * never a per-frame smoothing pass or a continuously recomputed hit. */
final class ARCamera implements TextureView.SurfaceTextureListener {
    interface Output {
        void frame(String json);
        void notifyUser(String message);
    }
    private final HandlerThread thread = new HandlerThread("MemeWalker-AR");
    private final Handler queue;
    private final Context app;
    private final Display display;
    private final Output output;
    private final Runnable draw = this::drawFrame;
    private CameraSurface background;
    private int width, height, rotation = -1;
    private Session session;
    private Anchor anchor;
    private boolean running, requested, goggles;
    private float[] tap;
    private boolean estimated;
    private final float[] view = new float[16], projection = new float[16], origin = new float[16];
    private int frames, placement;
    private long last;
    private String info = "ARCore";

    ARCamera(TextureView texture, Display display, Output output) {
        this.app = texture.getContext().getApplicationContext();
        this.display = display;
        this.output = output;
        thread.start();
        queue = new Handler(thread.getLooper());
        texture.setSurfaceTextureListener(this);
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture surface, int w, int h) {
        queue.post(() -> {
            try {
                background = new CameraSurface(surface);
                width = w;
                height = h;
                rotation = -1;
                startIfPossible();
            } catch (RuntimeException e) {
                output.notifyUser("カメラ描画の初期化に失敗しました。");
            }
        });
    }

    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int w, int h) {
        queue.post(() -> { width = w; height = h; rotation = -1; });
    }

    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
        return !queue.post(() -> {
            try {
                pauseSession();
                releaseTexture();
            } finally {
                surface.release();
            }
        });
    }

    @Override public void onSurfaceTextureUpdated(SurfaceTexture surface) {}

    void setRunning(boolean active) {
        queue.post(() -> {
            requested = active;
            if (active) startIfPossible();
            else pauseSession();
        });
    }

    void setGoggles(boolean enabled) {
        queue.post(() -> {
            if (goggles != enabled) {
                goggles = enabled;
                rotation = -1; // refresh ARCore's projection AND camera UVs together
                tap = null;
            }
        });
    }

    void place(float u, float v, boolean allowEstimate) {
        queue.post(() -> {
            if (!running) { output.notifyUser("ARの開始後に配置してください。"); return; }
            tap = new float[] {u * width, v * height};
            estimated = allowEstimate;
        });
    }

    void reset() {
        queue.post(() -> {
            closeSession();
            startIfPossible();
        });
    }

    void destroy() {
        queue.post(() -> {
            closeSession();
            releaseTexture();
            thread.quitSafely();
        });
    }

    private void startIfPossible() {
        if (!requested || background == null || running) return;
        try {
            if (session == null) {
                session = new Session(app);
                Config config = new Config(session)
                    .setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL)
                    .setFocusMode(Config.FocusMode.AUTO);
                session.configure(config);
            }
            session.setCameraTextureName(background.texture);
            session.resume();
            running = true;
            frames = 0;
            rotation = -1;
            last = SystemClock.elapsedRealtime();
            queue.post(draw);
        } catch (Exception e) {
            closeSession();
            output.notifyUser("ARCoreを開始できません。リセットしてください（" +
                    e.getClass().getSimpleName() + "）。");
        }
    }

    private void pauseSession() {
        queue.removeCallbacks(draw);
        tap = null;
        if (running) {
            session.pause();
            running = false;
        }
    }

    private void releaseTexture() {
        if (background != null) background.release();
        background = null;
    }

    private void closeSession() {
        pauseSession();
        if (anchor != null) anchor.detach();
        anchor = null;
        if (session != null) session.close();
        session = null;
    }

    private void drawFrame() {
        if (!running) return;
        try {
            int current = display.getRotation();
            if (current != rotation) {
                session.setDisplayGeometry(current, goggles ? Math.max(1, width / 2) : width, height);
                rotation = current;
            }
            Frame frame = session.update();
            Camera camera = frame.getCamera();
            boolean tracking = camera.getTrackingState() == TrackingState.TRACKING;
            if (tap != null) {
                if (tracking) placeAt(frame);
                else output.notifyUser("追跡中にもう一度タップしてください。");
                tap = null;
            }
            if (frame.getTimestamp() != 0) background.render(frame, width, height, goggles);
            camera.getViewMatrix(view, 0);
            camera.getProjectionMatrix(projection, 0, 0.02f, 150f);
            String location = "null";
            String status = tracking ? "normal" : trackingReason(camera.getTrackingFailureReason());
            if (anchor != null) {
                if (anchor.getTrackingState() == TrackingState.STOPPED) {
                    anchor.detach();
                    anchor = null;
                    output.notifyUser("位置を見失いました。再配置してください。");
                } else if (tracking && anchor.getTrackingState() == TrackingState.TRACKING) {
                    Pose.makeTranslation(anchor.getPose().getTranslation()).toMatrix(origin, 0);
                    location = Arrays.toString(origin);
                } else if (tracking) {
                    status = "配置位置の再認識中";
                }
            }
            updateInfo();
            output.frame("{\"view\":" + Arrays.toString(view) +
                    ",\"projection\":" + Arrays.toString(projection) +
                    ",\"goggles\":" + goggles +
                    ",\"anchor\":" + location + ",\"placement\":" + placement + ",\"tracking\":\"" + status +
                    "\",\"info\":\"" + info + "\"}");
            queue.post(draw);
        } catch (Exception e) {
            closeSession();
            output.notifyUser("AR追跡停止。リセットで再試行（" + e.getClass().getSimpleName() + "）。");
        }
    }

    private void placeAt(Frame frame) {
        for (HitResult hit : frame.hitTest(tap[0], tap[1])) {
            Trackable object = hit.getTrackable();
            if (object.getTrackingState() != TrackingState.TRACKING) continue;
            Pose pose = hit.getHitPose();
            if (object instanceof Plane plane) {
                if (plane.getType() != Plane.Type.HORIZONTAL_UPWARD_FACING ||
                        (!estimated && !plane.isPoseInPolygon(pose))) continue;
            } else if (!(estimated && object instanceof Point point &&
                    point.getOrientationMode() == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL &&
                    pose.getYAxis()[1] > 0.8f)) {
                continue;
            }
            try {
                Anchor next = session.createAnchor(Pose.makeTranslation(pose.getTranslation()));
                if (anchor != null) anchor.detach();
                anchor = next;
                placement++;
                output.notifyUser("位置を固定しました。");
            } catch (RuntimeException e) {
                output.notifyUser("固定できませんでした。再試行してください。");
            }
            return;
        }
        output.notifyUser("水平面が見つかりません。床や座面をゆっくり映してください。");
    }

    private void updateInfo() {
        frames++;
        long now = SystemClock.elapsedRealtime();
        if (now - last < 1000) return;
        int planes = 0;
        for (Plane plane : session.getAllTrackables(Plane.class)) {
            if (plane.getTrackingState() == TrackingState.TRACKING) planes++;
        }
        int heat = app.getSystemService(PowerManager.class).getCurrentThermalStatus();
        info = "AR " + (frames * 1000 / (now - last)) + " Hz ・ 平面 " + planes +
                " ・ 熱 " + heat + (heat >= PowerManager.THERMAL_STATUS_SEVERE ? "（休止推奨）" : "");
        frames = 0;
        last = now;
    }

    private static String trackingReason(TrackingFailureReason reason) {
        return switch (reason) {
            case EXCESSIVE_MOTION -> "ゆっくり動かしてください";
            case INSUFFICIENT_FEATURES -> "模様のある場所を映してください";
            case INSUFFICIENT_LIGHT -> "照明を明るくしてください";
            case CAMERA_UNAVAILABLE -> "カメラ使用不可";
            case BAD_STATE -> "追跡をリセットしてください";
            default -> "空間を認識中";
        };
    }
}
