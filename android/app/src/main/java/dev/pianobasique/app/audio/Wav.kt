package dev.pianobasique.app.audio

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Stereo 32-bit float WAV: no quantification, the shared web renderer decodes it as-is. */
class WavWriter(private val file: File, private val sampleRate: Int, private val channels: Int = 2) : AutoCloseable {
    private val out = RandomAccessFile(file, "rw")
    private val buffer = ByteBuffer.allocate(16_384).order(ByteOrder.LITTLE_ENDIAN)
    private var frames = 0L
    private var closed = false

    init {
        out.setLength(0)
        writeHeader(0)
    }

    @Synchronized fun write(interleaved: FloatArray, samples: Int) {
        if (closed) return
        var index = 0
        while (index < samples) {
            if (buffer.remaining() < 4) flush()
            buffer.putFloat(interleaved[index])
            index++
        }
        frames += samples / channels
    }

    private fun flush() {
        buffer.flip()
        if (buffer.remaining() > 0) {
            val chunk = ByteArray(buffer.remaining())
            buffer.get(chunk)
            out.write(chunk)
        }
        buffer.clear()
    }

    private fun writeHeader(dataBytes: Long) {
        out.seek(0)
        buffer.clear()
        buffer.put("RIFF".toByteArray())
        buffer.putInt((36 + dataBytes).toInt())
        buffer.put("WAVE".toByteArray())
        buffer.put("fmt ".toByteArray())
        buffer.putInt(16)
        buffer.putShort(3)
        buffer.putShort(channels.toShort())
        buffer.putInt(sampleRate)
        buffer.putInt(sampleRate * channels * 4)
        buffer.putShort((channels * 4).toShort())
        buffer.putShort(32)
        buffer.put("data".toByteArray())
        buffer.putInt(dataBytes.toInt())
        flush()
    }

    @Synchronized override fun close() {
        if (closed) return
        closed = true
        flush()
        writeHeader(frames * channels * 4)
        out.close()
    }
}
