package com.memewalker.astra;

import java.nio.ByteBuffer;
import java.nio.FloatBuffer;

/** Geometry independent of Android: exercised on the host with padded buffers
 * and all four rotations. CameraSurface UV order is BL, BR, TL, TR. */
final class SpatialSamples {
    private SpatialSamples() {}

    static byte[] grid(ByteBuffer plane, int width, int height, int rowStride, int pixelStride,
                       FloatBuffer uv, int cols, int rows) {
        if (width <= 0 || height <= 0 || pixelStride < 2 ||
                rowStride < (long) (width - 1) * pixelStride + 2 ||
                (long) (height - 1) * rowStride + (long) (width - 1) * pixelStride + 2 > plane.remaining()) {
            throw new IllegalArgumentException("Invalid depth plane");
        }
        byte[] mm = new byte[cols * rows * 2];
        float u0 = uv.get(4), v0 = uv.get(5);
        float du = uv.get(6) - u0, dv = uv.get(7) - v0;
        float ou = uv.get(0) - u0, ov = uv.get(1) - v0;
        int offset = 0;
        for (int row = 0; row < rows; row++) {
            float y = (row + .5f) / rows;
            for (int col = 0; col < cols; col++, offset += 2) {
                float x = (col + .5f) / cols;
                float u = u0 + x * du + y * ou, v = v0 + x * dv + y * ov;
                if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) continue;
                int start = plane.position() + (int) (v * height) * rowStride + (int) (u * width) * pixelStride;
                // ARCore's 16-bit depth already contains little-endian mm along -Z.
                mm[offset] = plane.get(start);
                mm[offset + 1] = plane.get(start + 1);
            }
        }
        return mm;
    }

    /** A tracked plane's AABB can include unknown space. Shrink a centered
     * rectangle until all four corners satisfy every convex boundary edge. */
    static float floorScale(FloatBuffer polygon, float width, float depth) {
        if (polygon.remaining() < 6 || polygon.remaining() % 2 != 0 || !(width > 0 && depth > 0)) return 0;
        float scale = 1, sign = 0;
        float x = polygon.get(polygon.limit() - 2), z = polygon.get(polygon.limit() - 1);
        for (int i = polygon.position(); i < polygon.limit(); i += 2) {
            float nx = polygon.get(i), nz = polygon.get(i + 1);
            float a = nz - z, b = x - nx;
            float support = (Math.abs(a) * width + Math.abs(b) * depth) * .5f;
            if (support > 0) {
                float distance = a * x + b * z;
                if (distance == 0 || distance * sign < 0) return 0; // center outside
                sign = distance;
                scale = Math.min(scale, Math.abs(distance) / support);
            }
            x = nx;
            z = nz;
        }
        return sign == 0 || !Float.isFinite(scale) ? 0 : scale;
    }
}
