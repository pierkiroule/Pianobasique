package dev.pianobasique.app.audio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Decodes the very same mechanics samples the PWA ships, once, at startup. */
class SampleBank(private val context: Context) {
    private val samples = HashMap<String, FloatArray>()

    fun preload(names: List<String>) {
        for (name in names) {
            if (samples.containsKey(name)) continue
            decode("mechanics/$name.ogg")?.let { samples[name] = it }
        }
    }

    fun get(name: String): FloatArray? = samples[name]

    private fun decode(asset: String): FloatArray? {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        return try {
            context.assets.openFd(asset).use { fd ->
                extractor.setDataSource(fd.fileDescriptor, fd.startOffset, fd.length)
                val track = (0 until extractor.trackCount).firstOrNull {
                    extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
                } ?: return null
                val format = extractor.getTrackFormat(track)
                extractor.selectTrack(track)
                val mime = format.getString(MediaFormat.KEY_MIME) ?: return null
                codec = MediaCodec.createDecoderByType(mime)
                codec.configure(format, null, null, 0)
                codec.start()
                val out = ArrayList<Float>(1 shl 16)
                val info = MediaCodec.BufferInfo()
                var inputDone = false
                var outputDone = false
                while (!outputDone) {
                    if (!inputDone) {
                        val index = codec.dequeueInputBuffer(5_000)
                        if (index >= 0) {
                            val buffer = codec.getInputBuffer(index) ?: ByteBuffer.allocate(0)
                            val size = extractor.readSampleData(buffer, 0)
                            if (size < 0) {
                                codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                inputDone = true
                            } else {
                                codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                    when (val outIndex = codec.dequeueOutputBuffer(info, 5_000)) {
                        MediaCodec.INFO_TRY_AGAIN_LATER -> Unit
                        MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> Unit
                        else -> if (outIndex >= 0) {
                            codec.getOutputBuffer(outIndex)?.let { buffer ->
                                buffer.position(info.offset)
                                buffer.limit(info.offset + info.size)
                                val shorts = buffer.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                                while (shorts.hasRemaining()) out.add(shorts.get() / 32768f)
                            }
                            codec.releaseOutputBuffer(outIndex, false)
                            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                        }
                    }
                }
                out.toFloatArray().takeIf { it.isNotEmpty() }
            }
        } catch (_: Exception) {
            null
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { extractor.release() }
        }
    }
}

/** Eight-voice noise-layer player: releases and pedals, never pitched material. */
class Mechanics(private val bank: SampleBank) {
    private class Voice(val data: FloatArray, var gain: Float, val step: Float) {
        var position = 0f
        var active = true
    }

    private val voices = ArrayList<Voice>(8)
    var releaseGain = 0f
    var pedalGain = 0f

    fun trigger(name: String, gain: Float) {
        if (gain <= 0.0005f) return
        val data = bank.get(name) ?: return
        if (voices.size >= 8) voices.removeAt(0)
        val step = 0.98f + (Math.random().toFloat() * 0.04f)
        voices.add(Voice(data, gain, step))
    }

    fun note(d: IntArray) {
        if (d.size < 3) return
        val status = d[0] and 0xF0
        if (status == 0x90 && d[2] > 0 && releaseGain > 0f) {
            val name = when {
                d[2] < 45 -> "rel28"
                d[2] < 90 -> "rel52"
                else -> "rel76"
            }
            trigger(name, releaseGain * (0.4f + d[2] / 190f))
        } else if (status == 0xB0 && pedalGain > 0f) {
            when (d[1]) {
                64, 66, 67 -> trigger(if (d[2] >= 64) "pedalD1" else "pedalU1", pedalGain)
                else -> Unit
            }
        }
    }

    fun render(into: FloatArray) {
        var i = 0
        while (i < voices.size) {
            val voice = voices[i]
            val index = voice.position.toInt()
            if (!voice.active || index >= voice.data.size - 1) {
                voices.removeAt(i)
                continue
            }
            val fraction = voice.position - index
            val value = (voice.data[index] * (1 - fraction) + voice.data[index + 1] * fraction) * voice.gain
            into[0] += value
            into[1] += value
            voice.position += voice.step
            if (voice.position >= voice.data.size - 1) voice.active = false
            i++
        }
    }

    fun reset() = voices.clear()
}
