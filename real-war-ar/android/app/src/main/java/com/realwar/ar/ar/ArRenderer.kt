package com.realwar.ar.ar

import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import android.util.Log
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import com.realwar.ar.core.ArenaFrame
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.cos
import kotlin.math.sin

/**
 * Renders the AR camera feed and the procedural arena markers.
 *
 * Everything is drawn from code: there is not a single imported model,
 * texture or icon in the project. The arena marker is a ring with spokes and
 * spawn beacons, all generated when the frame is calibrated.
 */
class ArRenderer(private val controller: ArController) : GLSurfaceView.Renderer {

    private var cameraProgram = 0
    private var colorProgram = 0

    private var cameraTextureId = 0
    private var cameraPositionAttrib = 0
    private var cameraTexCoordAttrib = 0
    private var cameraTextureUniform = 0

    private var colorPositionAttrib = 0
    private var colorAttrib = 0
    private var colorMvpUniform = 0

    private val quadCoords: FloatBuffer = toFloatBuffer(
        floatArrayOf(-1f, -1f, +1f, -1f, -1f, +1f, +1f, +1f),
    )
    private val quadTexCoords: FloatBuffer = toFloatBuffer(
        floatArrayOf(-1f, -1f, +1f, -1f, -1f, +1f, +1f, +1f),
    )

    private val viewMatrix = FloatArray(16)
    private val projectionMatrix = FloatArray(16)
    private val modelMatrix = FloatArray(16)
    private val mvpMatrix = FloatArray(16)
    private val scratch = FloatArray(16)

    private var markerBuffer: FloatBuffer? = null
    private var markerVertexCount = 0

    /** Arena frame of the current match, updated on calibration. */
    @Volatile
    var arenaFrame: ArenaFrame = ArenaFrame.IDENTITY

    /** Digital zoom: 1 = hip fire, > 1 = aimed down sights. */
    @Volatile
    var zoom: Float = 1f

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES20.glClearColor(0.04f, 0.05f, 0.07f, 1f)
        GLES20.glEnable(GLES20.GL_BLEND)
        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA)

        cameraProgram = buildProgram(CAMERA_VERTEX_SHADER, CAMERA_FRAGMENT_SHADER)
        colorProgram = buildProgram(COLOR_VERTEX_SHADER, COLOR_FRAGMENT_SHADER)

        if (cameraProgram != 0) {
            cameraPositionAttrib = GLES20.glGetAttribLocation(cameraProgram, "a_Position")
            cameraTexCoordAttrib = GLES20.glGetAttribLocation(cameraProgram, "a_TexCoord")
            cameraTextureUniform = GLES20.glGetUniformLocation(cameraProgram, "sTexture")
        }
        if (colorProgram != 0) {
            colorPositionAttrib = GLES20.glGetAttribLocation(colorProgram, "a_Position")
            colorAttrib = GLES20.glGetAttribLocation(colorProgram, "a_Color")
            colorMvpUniform = GLES20.glGetUniformLocation(colorProgram, "u_MVP")
        }

        createCameraTexture()
        rebuildMarkers()
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        GLES20.glViewport(0, 0, width, height)
    }

    override fun onDrawFrame(gl: GL10?) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT or GLES20.GL_DEPTH_BUFFER_BIT)

        val frame = controller.updateFrame()
        if (frame == null) {
            return
        }

        drawCameraBackground(frame)
        drawMarkers(frame)
    }

    // ------------------------------------------------------------- camera feed

    private fun createCameraTexture() {
        val textures = IntArray(1)
        GLES20.glGenTextures(1, textures, 0)
        cameraTextureId = textures[0]
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId)
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MIN_FILTER,
            GLES20.GL_LINEAR,
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MAG_FILTER,
            GLES20.GL_LINEAR,
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_S,
            GLES20.GL_CLAMP_TO_EDGE,
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_T,
            GLES20.GL_CLAMP_TO_EDGE,
        )
        controller.attachCameraTexture(cameraTextureId)
    }

    private fun drawCameraBackground(frame: Frame) {
        if (cameraProgram == 0) return
        // The digital zoom crops the camera image: the quad grows beyond the
        // viewport so the visible area shows a smaller part of the feed.
        val z = if (zoom > 1f) zoom else 1f
        quadCoords.position(0)
        quadCoords.put(floatArrayOf(-z, -z, z, -z, -z, z, z, z))
        quadCoords.position(0)

        val texCoords = FloatArray(8)
        try {
            frame.transformCoordinates2d(
                Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
                quadCoords,
                Coordinates2d.TEXTURE_NORMALIZED,
                quadTexCoords,
            )
        } catch (t: Throwable) {
            Log.w(TAG, "could not transform the camera coordinates: ${t.message}")
            return
        }
        quadTexCoords.position(0)

        GLES20.glDisable(GLES20.GL_DEPTH_TEST)
        GLES20.glDepthMask(false)
        GLES20.glUseProgram(cameraProgram)

        quadCoords.position(0)
        GLES20.glVertexAttribPointer(
            cameraPositionAttrib,
            2,
            GLES20.GL_FLOAT,
            false,
            0,
            quadCoords,
        )
        GLES20.glEnableVertexAttribArray(cameraPositionAttrib)

        quadTexCoords.position(0)
        GLES20.glVertexAttribPointer(
            cameraTexCoordAttrib,
            2,
            GLES20.GL_FLOAT,
            false,
            0,
            quadTexCoords,
        )
        GLES20.glEnableVertexAttribArray(cameraTexCoordAttrib)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId)
        GLES20.glUniform1i(cameraTextureUniform, 0)

        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        GLES20.glDisableVertexAttribArray(cameraPositionAttrib)
        GLES20.glDisableVertexAttribArray(cameraTexCoordAttrib)
        GLES20.glDepthMask(true)
        GLES20.glEnable(GLES20.GL_DEPTH_TEST)
    }

    // ------------------------------------------------------------------ markers

    /**
     * Rebuilds the procedural arena marker: a ring around the calibration
     * point, radial spokes and vertical beacons on the spawn ring.
     */
    fun rebuildMarkers() {
        val vertices = ArrayList<Float>()
        fun line(
            ax: Float, ay: Float, az: Float,
            bx: Float, by: Float, bz: Float,
            r: Float, g: Float, b: Float, a: Float,
        ) {
            vertices += ax; vertices += ay; vertices += az
            vertices += r; vertices += g; vertices += b; vertices += a
            vertices += bx; vertices += by; vertices += bz
            vertices += r; vertices += g; vertices += b; vertices += a
        }

        // Calibration ring.
        val ringRadius = 1.2f
        val segments = 48
        for (i in 0 until segments) {
            val a0 = (i.toDouble() / segments) * Math.PI * 2
            val a1 = ((i + 1).toDouble() / segments) * Math.PI * 2
            val x0 = (cos(a0) * ringRadius).toFloat()
            val z0 = (sin(a0) * ringRadius).toFloat()
            val x1 = (cos(a1) * ringRadius).toFloat()
            val z1 = (sin(a1) * ringRadius).toFloat()
            line(x0, 0f, z0, x1, 0f, z1, 0.25f, 0.95f, 0.85f, 0.85f)
        }

        // Spokes towards the spawn ring.
        for (i in 0 until 10) {
            val angle = (i.toDouble() / 10) * Math.PI * 2
            val dx = cos(angle).toFloat()
            val dz = sin(angle).toFloat()
            line(
                dx * ringRadius, 0f, dz * ringRadius,
                dx * 6f, 0f, dz * 6f,
                0.20f, 0.80f, 0.95f, 0.55f,
            )
            // Vertical beacon.
            line(dx * 6f, 0f, dz * 6f, dx * 6f, 1.8f, dz * 6f, 0.35f, 0.90f, 1f, 0.75f)
        }

        // Centre cross.
        line(-0.4f, 0f, 0f, 0.4f, 0f, 0f, 1f, 0.85f, 0.25f, 0.9f)
        line(0f, 0f, -0.4f, 0f, 0f, 0.4f, 1f, 0.85f, 0.25f, 0.9f)

        val array = FloatArray(vertices.size) { vertices[it] }
        markerVertexCount = array.size / 7
        val buffer = ByteBuffer.allocateDirect(array.size * 4).order(ByteOrder.nativeOrder())
        buffer.asFloatBuffer().put(array)
        buffer.asFloatBuffer().position(0)
        markerBuffer = buffer
    }

    private fun drawMarkers(frame: Frame) {
        val buffer = markerBuffer ?: return
        if (markerVertexCount == 0 || colorProgram == 0) return

        frame.camera.getViewMatrix(viewMatrix, 0)
        frame.camera.getProjectionMatrix(projectionMatrix, 0, 0.1f, 200f)
        if (zoom > 1f) {
            // Digital zoom: scale the projection on both axes.
            projectionMatrix[0] *= zoom
            projectionMatrix[5] *= zoom
        }

        val frame3 = arenaFrame
        Matrix.setIdentityM(modelMatrix, 0)
        Matrix.translateM(modelMatrix, 0, frame3.origin.x, frame3.origin.y, frame3.origin.z)
        Matrix.rotateM(modelMatrix, 0, frame3.yawDeg, 0f, 1f, 0f)

        Matrix.multiplyMM(scratch, 0, projectionMatrix, 0, viewMatrix, 0)
        Matrix.multiplyMM(mvpMatrix, 0, scratch, 0, modelMatrix, 0)

        GLES20.glUseProgram(colorProgram)
        GLES20.glUniformMatrix4fv(colorMvpUniform, 1, false, mvpMatrix, 0)

        buffer.position(0)
        val stride = 7 * 4
        GLES20.glVertexAttribPointer(
            colorPositionAttrib,
            3,
            GLES20.GL_FLOAT,
            false,
            stride,
            buffer,
        )
        GLES20.glEnableVertexAttribArray(colorPositionAttrib)

        buffer.position(3)
        GLES20.glVertexAttribPointer(colorAttrib, 4, GLES20.GL_FLOAT, false, stride, buffer)
        GLES20.glEnableVertexAttribArray(colorAttrib)

        GLES20.glLineWidth(4f)
        GLES20.glDrawArrays(GLES20.GL_LINES, 0, markerVertexCount)
        GLES20.glDisableVertexAttribArray(colorPositionAttrib)
        GLES20.glDisableVertexAttribArray(colorAttrib)
    }

    // ------------------------------------------------------------------ helpers

    private fun buildProgram(vertexSource: String, fragmentSource: String): Int {
        val vertexShader = compileShader(GLES20.GL_VERTEX_SHADER, vertexSource)
        val fragmentShader = compileShader(GLES20.GL_FRAGMENT_SHADER, fragmentSource)
        if (vertexShader == 0 || fragmentShader == 0) return 0
        val program = GLES20.glCreateProgram()
        if (program == 0) return 0
        GLES20.glAttachShader(program, vertexShader)
        GLES20.glAttachShader(program, fragmentShader)
        GLES20.glLinkProgram(program)
        val status = IntArray(1)
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, status, 0)
        if (status[0] == 0) {
            Log.e(TAG, "program link failed: ${GLES20.glGetProgramInfoLog(program)}")
            GLES20.glDeleteProgram(program)
            return 0
        }
        GLES20.glDeleteShader(vertexShader)
        GLES20.glDeleteShader(fragmentShader)
        return program
    }

    private fun compileShader(type: Int, source: String): Int {
        val shader = GLES20.glCreateShader(type)
        if (shader == 0) return 0
        GLES20.glShaderSource(shader, source)
        GLES20.glCompileShader(shader)
        val status = IntArray(1)
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0)
        if (status[0] == 0) {
            Log.e(TAG, "shader compile failed: ${GLES20.glGetShaderInfoLog(shader)}")
            GLES20.glDeleteShader(shader)
            return 0
        }
        return shader
    }

    private fun toFloatBuffer(values: FloatArray): FloatBuffer {
        val buffer = ByteBuffer.allocateDirect(values.size * 4).order(ByteOrder.nativeOrder())
        val fb = buffer.asFloatBuffer()
        fb.put(values)
        fb.position(0)
        return fb
    }

    companion object {
        private const val TAG = "ArRenderer"

        private const val CAMERA_VERTEX_SHADER = """
            attribute vec4 a_Position;
            attribute vec2 a_TexCoord;
            varying vec2 vTexCoord;
            void main() {
              gl_Position = a_Position;
              vTexCoord = a_TexCoord;
            }
        """

        private const val CAMERA_FRAGMENT_SHADER = """
            #extension GL_OES_EGL_image_external : require
            precision mediump float;
            varying vec2 vTexCoord;
            uniform samplerExternalOES sTexture;
            void main() {
              gl_FragColor = texture2D(sTexture, vTexCoord);
            }
        """

        private const val COLOR_VERTEX_SHADER = """
            uniform mat4 u_MVP;
            attribute vec4 a_Position;
            attribute vec4 a_Color;
            varying vec4 v_Color;
            void main() {
              gl_Position = u_MVP * a_Position;
              v_Color = a_Color;
            }
        """

        private const val COLOR_FRAGMENT_SHADER = """
            precision mediump float;
            varying vec4 v_Color;
            void main() {
              gl_FragColor = v_Color;
            }
        """
    }
}
