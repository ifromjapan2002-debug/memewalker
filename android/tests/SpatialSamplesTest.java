package com.memewalker.astra;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

/** Host tests, no Android SDK, ARCore device or JUnit required.
 * From repository root:
 * javac -d build/host android/app/src/main/java/com/memewalker/astra/SpatialSamples.java android/tests/SpatialSamplesTest.java
 * java -cp build/host com.memewalker.astra.SpatialSamplesTest
 */
public final class SpatialSamplesTest {
    private static final ByteBuffer plane = ByteBuffer.allocate(26).order(ByteOrder.LITTLE_ENDIAN);
    private static final FloatBuffer original = FloatBuffer.wrap(new float[]{0,1, 1,1, 0,0, 1,0});

    private static void check(boolean success, String message) {
        if (!success) throw new AssertionError(message);
    }

    private static void expect(FloatBuffer uv, int columns, int... expected) {
        byte[] result = SpatialSamples.grid(plane, 3, 2, 13, 4, uv, columns, expected.length / columns);
        ByteBuffer values = ByteBuffer.wrap(result).order(ByteOrder.LITTLE_ENDIAN);
        for (int e : expected) check(Short.toUnsignedInt(values.getShort()) == e, "Incorrect depth / orientation");
        check(uv.position() == 0 && plane.position() == 3, "Changed source buffer position");
    }

    private static void floor(float expected, float... points) {
        check(Math.abs(SpatialSamples.floorScale(FloatBuffer.wrap(points), 4, 2) - expected) < .0001,
                "Unsafe floor bounds");
    }

    public static void main(String[] args) {
        // Deliberately include a buffer offset, padded rows and pixel stride > 2.
        int[] source = {1000, 0, 65535, 12345, 50, 256};
        for (int i = 0; i < source.length; i++)
            plane.putShort(3 + i / 3 * 13 + i % 3 * 4, (short) source[i]);
        plane.position(3);
        expect(original, 3, source);
        expect(FloatBuffer.wrap(new float[]{1,1, 1,0, 0,1, 0,0}), 2, 12345,1000, 50,0, 256,65535);
        expect(FloatBuffer.wrap(new float[]{1,0, 0,0, 1,1, 0,1}), 3, 256,50,12345, 65535,0,1000);
        expect(FloatBuffer.wrap(new float[]{0,0, 0,1, 1,0, 1,1}), 2, 65535,256, 0,50, 1000,12345);
        expect(FloatBuffer.wrap(new float[]{0,1, .5f,1, 0,0, .5f,0}), 2, 1000,0, 12345,50);
        expect(FloatBuffer.wrap(new float[]{-1,1, 1,1, -1,0, 1,0}), 2, 0,0, 0,50);
        try {
            SpatialSamples.grid(plane, 3, 2, 14, 4, original, 96, 72);
            throw new AssertionError("Accepted truncated depth plane");
        } catch (IllegalArgumentException expected) { /* fail closed */ }
        floor(1, -2,-1, 2,-1, 2,1, -2,1);
        floor(.5f, -2,0, 0,-1, 2,0, 0,1);
        floor(.5f, 0,1, 2,0, 0,-1, -2,0);
        floor(0, 1,-1, 2,0, 1,1);
        floor(0, 1,-1, 2,0);
        System.out.println("Passed depth grid rotation, cropping, strides, unsigned mm and floor safety tests");
    }
}
