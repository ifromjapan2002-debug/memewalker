package com.memewalker.astra;

import android.graphics.SurfaceTexture;
import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import android.opengl.*;
import com.google.ar.core.*;
import java.nio.*;
import static android.opengl.EGL14.*;
import static android.opengl.GLES20.*;

/** Full-screen ARCore camera texture. A TextureView keeps the camera in the
 * activity's window, so PixelCopy can capture it together with the avatar. */
final class CameraSurface {
    private final EGLDisplay display;
    private EGLContext context = EGL_NO_CONTEXT;
    private EGLSurface surface = EGL_NO_SURFACE;
    private final FloatBuffer quad = buffer(-1,-1, 1,-1, -1,1, 1,1);
    private final FloatBuffer flipped = buffer(-1,1, 1,1, -1,-1, 1,-1);
    private Bitmap poseImage;
    private ByteBuffer pixels;
    private ByteArrayOutputStream jpeg;
    private final FloatBuffer uv = buffer(0,0, 0,0, 0,0, 0,0);
    final int texture;
    private final int program, position, texcoord;

    CameraSurface(SurfaceTexture target) {
        display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
        try {
            checked(eglInitialize(display, null, 0, null, 0));
            int[] attributes = {
                EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8,
                EGL_SURFACE_TYPE, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
                EGL_NONE
            };
            EGLConfig[] config = new EGLConfig[1];
            int[] count = new int[1];
            checked(eglChooseConfig(display, attributes, 0, config, 0, 1, count, 0) && count[0] > 0);
            context = eglCreateContext(display, config[0], EGL_NO_CONTEXT,
                new int[] { EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE }, 0);
            surface = eglCreateWindowSurface(display, config[0], target, new int[]{EGL_NONE}, 0);
            checked(context != EGL_NO_CONTEXT && surface != EGL_NO_SURFACE &&
                    eglMakeCurrent(display, surface, surface, context));
            program = glCreateProgram();
            attach(GL_VERTEX_SHADER,
                "attribute vec2 xy,uv; varying vec2 v; void main(){v=uv;gl_Position=vec4(xy,0.,1.);}");
            attach(GL_FRAGMENT_SHADER,
                "#extension GL_OES_EGL_image_external : require\n" +
                "precision mediump float; varying vec2 v; uniform samplerExternalOES cam;" +
                "void main(){gl_FragColor=texture2D(cam,v);}");
            glLinkProgram(program);
            int[] status = new int[1];
            glGetProgramiv(program, GL_LINK_STATUS, status, 0);
            if (status[0] == 0) throw new IllegalStateException(glGetProgramInfoLog(program));
            glUseProgram(program);
            position = glGetAttribLocation(program, "xy");
            texcoord = glGetAttribLocation(program, "uv");
            glEnableVertexAttribArray(position);
            glEnableVertexAttribArray(texcoord);
            glUniform1i(glGetUniformLocation(program, "cam"), 0);
            int[] names = new int[1];
            glGenTextures(1, names, 0);
            texture = names[0];
            int targetType = GLES11Ext.GL_TEXTURE_EXTERNAL_OES;
            glBindTexture(targetType, texture);
            glTexParameteri(targetType, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
            glTexParameteri(targetType, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
            glTexParameteri(targetType, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
            glTexParameteri(targetType, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
            checked(texture != 0 && glGetError() == GL_NO_ERROR);
        } catch (RuntimeException failure) {
            release();
            throw failure;
        }
    }

    FloatBuffer displayUV() { return uv; }

    String render(Frame frame, int width, int height, boolean goggles, boolean samplePose) {
        quad.rewind();
        uv.rewind();
        frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
                quad, Coordinates2d.TEXTURE_NORMALIZED, uv);
        quad.rewind();
        uv.rewind();
        glUseProgram(program);
        glActiveTexture(GL_TEXTURE0);
        glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture);
        glVertexAttribPointer(texcoord, 2, GL_FLOAT, false, 0, uv);
        String sample = null;
        // Read only the opt-in camera texture, before the WebView composites the avatar.
        if (samplePose) {
            try { sample = sampleCamera(width, height); }
            catch (RuntimeException unavailable) { clearPose(); }
        }
        glVertexAttribPointer(position, 2, GL_FLOAT, false, 0, quad);
        int midpoint = goggles ? width / 2 : width;
        glViewport(0, 0, midpoint, height);
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        if (goggles) {
            glViewport(midpoint, 0, width - midpoint, height);
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        }
        checked(eglSwapBuffers(display, surface));
        return sample;
    }

    private String sampleCamera(int width, int height) {
        float scale = Math.min(1f, 480f / Math.max(width, height));
        int w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
        if (poseImage == null || poseImage.getWidth() != w || poseImage.getHeight() != h) {
            clearPose();
            jpeg = new ByteArrayOutputStream();
            pixels = ByteBuffer.allocateDirect(4 * w * h).order(ByteOrder.nativeOrder());
            poseImage = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        }
        // ARCore transformCoordinates2d already mirrors FRONT. Flip only the Y
        // direction because glReadPixels reads from the bottom row upwards.
        glVertexAttribPointer(position, 2, GL_FLOAT, false, 0, flipped);
        glViewport(0, 0, w, h);
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        pixels.rewind();
        glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
        if (glGetError() != GL_NO_ERROR) return null;
        pixels.rewind();
        poseImage.copyPixelsFromBuffer(pixels);
        jpeg.reset();
        if (!poseImage.compress(Bitmap.CompressFormat.JPEG, 72, jpeg)) return null;
        return Base64.getEncoder().encodeToString(jpeg.toByteArray());
    }

    void clearPose() {
        if (poseImage != null) poseImage.recycle();
        poseImage = null;
        pixels = null;
        jpeg = null;
    }

    private static void checked(boolean ok) {
        if (!ok) throw new IllegalStateException("EGL error " + eglGetError());
    }

    private void attach(int type, String source) {
        int shader = glCreateShader(type);
        glShaderSource(shader, source);
        glCompileShader(shader);
        int[] status = new int[1];
        glGetShaderiv(shader, GL_COMPILE_STATUS, status, 0);
        if (status[0] == 0) throw new IllegalStateException(glGetShaderInfoLog(shader));
        glAttachShader(program, shader);
        glDeleteShader(shader);
    }

    private static FloatBuffer buffer(float... values) {
        FloatBuffer out = ByteBuffer.allocateDirect(values.length * 4)
                .order(ByteOrder.nativeOrder()).asFloatBuffer();
        out.put(values).rewind();
        return out;
    }

    void release() {
        clearPose();
        if (display == EGL_NO_DISPLAY) return;
        eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        if (surface != EGL_NO_SURFACE) eglDestroySurface(display, surface);
        if (context != EGL_NO_CONTEXT) eglDestroyContext(display, context);
        eglReleaseThread();
        eglTerminate(display);
    }
}
