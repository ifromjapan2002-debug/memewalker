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
        boolean acceptsFrame();
        void frame(String json);
        void notifyUser(String message);
        void cameraChanged(boolean selfie, String message);
        void cameraStopped(boolean selfie, String message);
        void pose(String base64);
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
    private final WorldGeometry world = new WorldGeometry();
    private boolean running, requested, goggles;
    private boolean depth, selfie, switching, pose;
    private long nextPose, switchStart;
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
            if (goggles != enabled && !(enabled && (selfie || switching))) {
                goggles = enabled;
                rotation = -1; // refresh ARCore's projection AND camera UVs together
                tap = null;
            }
        });
    }

    void setDepth(boolean enabled) {
        queue.post(() -> {
            if (depth == enabled) return;
            depth = enabled;
            if (session == null || selfie) return;
            // Reconfiguring an existing rear session preserves its anchor and world origin.
            try {
                world.configure(session, enabled);
            } catch (RuntimeException error) {
                depth = false;
                try {
                    world.configure(session, false);
                    output.notifyUser("深度を変更できません。通常の追跡を続けます。");
                } catch (RuntimeException failed) {
                    closeSession();
                    startIfPossible();
                    output.notifyUser("追跡を再開しました。再配置してください。");
                }
            }
        });
    }

    void setPose(boolean enabled) {
        queue.post(() -> {
            pose = enabled && selfie && !switching;
            if (!pose && background != null) background.clearPose();
        });
    }

    private CameraConfig frontConfig() {
        CameraConfigFilter filter = new CameraConfigFilter(session)
                .setFacingDirection(CameraConfig.FacingDirection.FRONT);
        var configs = session.getSupportedCameraConfigs(filter);
        return configs.isEmpty() ? null : configs.get(0);
    }

    void setSelfie(boolean enabled) {
        queue.post(() -> {
            if (!requested || background == null || (!running && enabled) ||
                    switching || goggles || enabled == selfie) {
                output.cameraChanged(selfie, "カメラを変更できません。通常表示でお試しください。");
                return;
            }
            // Probe before touching anchors. Unsupported devices stay in the current world.
            try {
                if (enabled && frontConfig() == null) {
                    output.cameraChanged(false, "この端末のARCoreは内カメラに非対応です。");
                    return;
                }
            } catch (RuntimeException error) {
                output.cameraChanged(selfie, "カメラの対応状況を確認できませんでした。");
                return;
            }
            closeSession();
            switching = true;
            selfie = enabled;
            pose = false;
            startIfPossible();
        });
    }

    void place(float u, float v, boolean allowEstimate) {
        queue.post(() -> {
            if (selfie || switching || goggles) return;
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
                if (selfie) {
                    CameraConfig camera = frontConfig();
                    if (camera == null) throw new IllegalStateException("No front camera");
                    session.setCameraConfig(camera);
                    session.configure(new Config(session)
                            .setPlaneFindingMode(Config.PlaneFindingMode.DISABLED)
                            .setLightEstimationMode(Config.LightEstimationMode.DISABLED));
                } else {
                    world.configure(session, depth);
                }
            }
            session.setCameraTextureName(background.texture);
            session.resume();
            running = true;
            frames = 0;
            rotation = -1;
            last = SystemClock.elapsedRealtime();
            switchStart = last;
            queue.post(draw);
        } catch (Exception e) {
            cameraFailed(e);
        }
    }

    private void cameraFailed(Exception e) {
        closeSession();
        pose = false;
        if (selfie && switching) {
            // Only roll back an unconfirmed switch. After confirmation a recording
            // may be in progress: never change cameras automatically in that case.
            selfie = false;
            output.notifyUser("内カメラを開始できません。外カメラに戻します。");
            startIfPossible();
        } else {
            switching = false;
            String recovery = selfie ? "設定から外カメラに戻してください" : "追跡をリセットしてください";
            output.cameraStopped(selfie, "カメラ停止。" + recovery + "（" + e.getClass().getSimpleName() + "）。");
        }
    }

    private void pauseSession() {
        queue.removeCallbacks(draw);
        if (background != null) background.clearPose();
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
            if (frame.getTimestamp() == 0) {
                if (switching && SystemClock.elapsedRealtime() - switchStart > 4000)
                    throw new IllegalStateException("No camera image");
                queue.postDelayed(draw, 16);
                return;
            }
            long now = SystemClock.elapsedRealtime();
            boolean sample = selfie && pose && now >= nextPose;
            String jpeg = background.render(frame, width, height, goggles, sample);
            if (switching) {
                switching = false;
                output.cameraChanged(selfie, selfie ? "内カメラ・鏡像表示。空間追跡はオフです。" :
                        "外カメラに戻りました。再配置してください。");
            }
            if (selfie) {
                if (sample) {
                    nextPose = now + 140;
                    if (jpeg != null) output.pose(jpeg);
                }
                // A FRONT ARCore session always reports PAUSED. Never expose
                // its identity pose or run hit tests, anchors or depth reads.
                output.frame("{\"selfie\":true,\"tracking\":\"selfie\",\"info\":\"内カメラ・鏡像\"," +
                        "\"depthMode\":\"内カメラ・深度なし\"}");
                queue.post(draw);
                return;
            }
            Camera camera = frame.getCamera();
            boolean tracking = camera.getTrackingState() == TrackingState.TRACKING;
            if (tap != null) {
                if (tracking) placeAt(frame);
                else output.notifyUser("追跡中にもう一度タップしてください。");
                tap = null;
            }
            camera.getViewMatrix(view, 0);
            camera.getProjectionMatrix(projection, 0, 0.02f, 150f);
            String location = "null";
            Float floorY = null;
            String status = tracking ? "normal" : trackingReason(camera.getTrackingFailureReason());
            if (anchor != null) {
                if (anchor.getTrackingState() == TrackingState.STOPPED) {
                    anchor.detach();
                    anchor = null;
                    output.notifyUser("位置を見失いました。再配置してください。");
                } else if (tracking && anchor.getTrackingState() == TrackingState.TRACKING) {
                    Pose.makeTranslation(anchor.getPose().getTranslation()).toMatrix(origin, 0);
                    location = Arrays.toString(origin);
                    floorY = origin[13];
                } else if (tracking) {
                    status = "配置位置の再認識中";
                }
            }
            updateInfo();
            // Skip depth readback and encoding while a prior WebView frame is in flight.
            if (output.acceptsFrame()) output.frame("{\"view\":" + Arrays.toString(view) +
                    ",\"projection\":" + Arrays.toString(projection) +
                    ",\"goggles\":" + goggles +
                    ",\"anchor\":" + location + ",\"placement\":" + placement + ",\"tracking\":\"" + status +
                    "\",\"info\":\"" + info + "\"" +
                    world.fields(session, frame, background.displayUV(), tracking, floorY) + "}");
            queue.post(draw);
        } catch (Exception e) {
            cameraFailed(e);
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
