package com.memewalker.astra;

import android.media.Image;
import android.os.SystemClock;
import com.google.ar.core.*;
import com.google.ar.core.exceptions.NotYetAvailableException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.nio.FloatBuffer;
import java.util.Base64;

/** Depth and plane metadata use the same frame, world and per-eye projection as
 * the camera background. These samples never create or reposition anchors. */
final class WorldGeometry {
    private static final int COLS = 96, ROWS = 72, MAX_BOXES = 32;
    private long nextBoxes;
    private boolean active, supported, tracking;
    private String mode = "深度オフ";

    void configure(Session session, boolean enabled) {
        Config config = new Config(session)
                .setPlaneFindingMode(enabled ? Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL :
                        Config.PlaneFindingMode.HORIZONTAL)
                .setFocusMode(Config.FocusMode.AUTO);
        supported = enabled && session.isDepthModeSupported(Config.DepthMode.AUTOMATIC);
        if (supported) config.setDepthMode(Config.DepthMode.AUTOMATIC);
        try {
            session.configure(config);
        } catch (RuntimeException failure) {
            if (!supported) throw failure;
            // A particular camera configuration may still reject automatic depth.
            supported = false;
            session.configure(config.setDepthMode(Config.DepthMode.DISABLED));
        }
        active = enabled;
        tracking = false;
        nextBoxes = 0;
        mode = !active ? "深度オフ" : supported ? "深度準備中" : "深度非対応・平面のみ";
    }

    String fields(Session session, Frame frame, FloatBuffer uv, boolean tracked, Float floorY) {
        StringBuilder result = new StringBuilder();
        if (active) {
            if (supported) {
                mode = tracked ? "深度準備中" : "追跡待ち";
                if (tracked) {
                    try (Image image = frame.acquireDepthImage16Bits()) {
                        Image.Plane plane = image.getPlanes()[0];
                        byte[] grid = SpatialSamples.grid(plane.getBuffer(), image.getWidth(), image.getHeight(),
                                plane.getRowStride(), plane.getPixelStride(), uv, COLS, ROWS);
                        result.append(",\"depth\":{\"w\":").append(COLS).append(",\"h\":").append(ROWS)
                                .append(",\"mm\":\"").append(Base64.getEncoder().encodeToString(grid)).append("\"}");
                        mode = "ARCore 深度";
                    } catch (NotYetAvailableException waiting) {
                        // ARCore needs parallax. Never substitute a previous camera's frame.
                    } catch (RuntimeException failure) {
                        mode = "深度取得不可・平面のみ";
                    }
                }
            }
            long now = SystemClock.elapsedRealtime();
            if (tracked && floorY != null && (!tracking || now >= nextBoxes)) {
                nextBoxes = now + 333;
                result.append(",\"boxes\":");
                try {
                    result.append(boxes(session, floorY));
                } catch (RuntimeException | JSONException failure) {
                    result.append("[]");
                }
            } else if (!tracked || floorY == null) result.append(",\"boxes\":[]");
            tracking = tracked && floorY != null;
        } else {
            // Explicitly clear the renderer's last planes when depth is disabled.
            result.append(",\"boxes\":[]");
        }
        return result.append(",\"depthMode\":\"").append(mode).append("\"").toString();
    }

    private static JSONArray boxes(Session session, float floorY) throws JSONException {
        JSONArray out = new JSONArray();
        JSONArray floors = new JSONArray();
        for (Plane plane : session.getAllTrackables(Plane.class)) {
            if (plane.getTrackingState() != TrackingState.TRACKING || plane.getSubsumedBy() != null) continue;
            Pose pose = plane.getCenterPose();
            float w = plane.getExtentX(), d = plane.getExtentZ();
            float y = floorY, h = 0;
            String kind;
            float[] axis;
            if (plane.getType() == Plane.Type.VERTICAL) {
                kind = "wall";
                axis = pose.getYAxis();
                float[] x = pose.getXAxis(), z = pose.getZAxis();
                h = w * Math.abs(x[1]) + d * Math.abs(z[1]);
                y = pose.ty() - h / 2;
                w = w * (float) Math.hypot(x[0], x[2]) + d * (float) Math.hypot(z[0], z[2]);
                d = .06f;
            } else if (plane.getType() == Plane.Type.HORIZONTAL_UPWARD_FACING) {
                axis = pose.getZAxis();
                float above = pose.ty() - floorY;
                if (Math.abs(above) <= .08f) {
                    kind = "floor";
                    float scale = SpatialSamples.floorScale(plane.getPolygon(), w, d);
                    w *= scale;
                    d *= scale;
                    if (Math.min(w, d) < .3f) continue;
                    h = .02f;
                    y -= h;
                } else if (above > .08f && above < 2.6f) {
                    // No semantic furniture labels on ARCore planes. Keep the
                    // space below a raised surface blocked, never auto-seat.
                    kind = "obstacle";
                    h = above;
                } else continue;
            } else continue;
            if (!(h > 0 && w > 0 && d > 0)) continue;
            // Prioritise all known solids. A full bridge must never turn a
            // dropped obstacle into a walkable part of an earlier floor.
            JSONArray dest = kind.equals("floor") ? floors : out;
            if (dest.length() >= MAX_BOXES) continue;
            dest.put(new JSONObject().put("kind", kind).put("x", pose.tx()).put("y", y)
                    .put("z", pose.tz()).put("w", w).put("h", h).put("d", d)
                    .put("yaw", Math.atan2(axis[0], axis[2])));
            if (out.length() == MAX_BOXES) return out;
        }
        for (int i = 0; i < floors.length() && out.length() < MAX_BOXES; i++) out.put(floors.get(i));
        return out;
    }
}
