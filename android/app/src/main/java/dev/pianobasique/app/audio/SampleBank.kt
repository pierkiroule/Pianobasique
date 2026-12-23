package dev.pianobasique.app.audio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Anything that can hand a decoded mechanics sample to the matter layer. */
interface SampleSource {
    fun get(name: String): FloatArray?

    /** Decoding happens once, at start-up; test sources have nothing to do. */
    fun preload(names: List<String>) = Unit
}

/** Decodes the very same mechanics samples the PWA ships, once, at startup. */
class SampleBank(private val context: Context) : SampleSource {
    private val samples = HashMap<String, FloatArray>()

    override fun preload(names: List<String>) {
        for (name in names) {
            if (samples.containsKey(name)) continue
            decode("mechanics/$name.ogg")?.let { samples[name] = it }
        }
    }

    override fun get(name: String): FloatArray? = samples[name]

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
                        MediaCodec.INFO_TRY_AGAIN_LATER, MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> Unit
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
