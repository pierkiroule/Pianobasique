package dev.pianobasique.app.audio

import kotlin.math.ceil
import kotlin.math.min

/**
 * Non-uniform partitioned convolution (Gardner style) matched to the V22 impulse response.
 *
 * A direct FIR head covers the first `base` samples with no added latency. Every later segment
 * owns a block size S and an impulse-response offset o >= S, so the whole overlap-save window
 * lies in the past when its output block starts: the tail costs FFTs, not latency.
 */
class PartitionedConvolver(private val ir: FloatArray, private val base: Int = 256) {

    private class Segment(val block: Int, val offset: Int, val count: Int) {
        val fftSize = block * 2
        val fft = Fft(fftSize)
        val irRe = Array(count) { FloatArray(fftSize) }
        val irIm = Array(count) { FloatArray(fftSize) }
        val fdlRe = Array(count) { FloatArray(fftSize) }
        val fdlIm = Array(count) { FloatArray(fftSize) }
        val accRe = FloatArray(fftSize)
        val accIm = FloatArray(fftSize)
        val winRe = FloatArray(fftSize)
        val winIm = FloatArray(fftSize)
        val out = FloatArray(block)
        var write = 0
        var pos = block
    }

    private val headTaps: FloatArray = ir.copyOfRange(0, min(base, ir.size))
    private val segments: List<Segment>
    private val ring: FloatArray
    private val mask: Int
    private var written = 0
    private var index = 0

    init {
        val list = ArrayList<Segment>(3)
        var offset = headTaps.size
        val small = min(8, ceil((ir.size - offset).toDouble() / base).toInt().coerceAtLeast(0))
        if (small > 0) list += Segment(base, offset, small)
        offset += small * base
        val medium = if (ir.size - offset > 0) min(6, ceil((ir.size - offset).toDouble() / 1024).toInt()) else 0
        if (medium > 0) list += Segment(1024, offset, medium)
        offset += medium * 1024
        var block = 8192
        while (offset < ir.size && block >= base) {
            if (offset < block) {
                block /= 2
                continue
            }
            val count = ceil((ir.size - offset).toDouble() / block).toInt()
            list += Segment(block, offset, count)
            offset += count * block
        }
        segments = list
        var span = headTaps.size
        for (segment in segments) span = maxOf(span, segment.offset + segment.fftSize + base)
        val size = Integer.highestOneBit(span * 2 - 1)
        ring = FloatArray(size)
        mask = size - 1
        for (segment in segments) precompute(segment)
    }

    private fun precompute(segment: Segment) {
        for (p in 0 until segment.count) {
            val start = segment.offset + p * segment.block
            segment.winRe.fill(0f)
            segment.winIm.fill(0f)
            val length = min(segment.block, ir.size - start).coerceAtLeast(0)
            for (k in 0 until length) segment.winRe[k] = ir[start + k]
            segment.fft.forward(segment.winRe, segment.winIm)
            segment.winRe.copyInto(segment.irRe[p])
            segment.winIm.copyInto(segment.irIm[p])
        }
    }

    fun process(input: Float): Float {
        val n = index
        ring[written and mask] = input
        written++
        index++

        var sum = 0f
        val newest = written - 1
        for (k in headTaps.indices) sum += headTaps[k] * ring[(newest - k) and mask]

        for (segment in segments) {
            if (n % segment.block == 0) compute(segment, n)
            if (segment.pos < segment.block) {
                sum += segment.out[segment.pos]
                segment.pos++
            }
        }
        return sum
    }

    /**
     * Output block [n, n+block). With j = n - offset this is convolution block [j, j+block),
     * whose overlap-save window [j-block, j+block) ends before n because offset >= block.
     */
    private fun compute(segment: Segment, n: Int) {
        val block = segment.block
        val start = n - segment.offset - block
        val winRe = segment.winRe
        val winIm = segment.winIm
        for (k in 0 until segment.fftSize) winRe[k] = ring[(start + k) and mask]
        winIm.fill(0f)
        segment.fft.forward(winRe, winIm)

        val slot = segment.write
        winRe.copyInto(segment.fdlRe[slot])
        winIm.copyInto(segment.fdlIm[slot])
        segment.write = (slot + 1) % segment.count

        val accRe = segment.accRe
        val accIm = segment.accIm
        accRe.fill(0f)
        accIm.fill(0f)
        for (p in 0 until segment.count) {
            val fdlIndex = ((slot - p) + segment.count * 2) % segment.count
            val xr = segment.fdlRe[fdlIndex]
            val xi = segment.fdlIm[fdlIndex]
            val hr = segment.irRe[p]
            val hi = segment.irIm[p]
            for (k in 0 until segment.fftSize) {
                accRe[k] += xr[k] * hr[k] - xi[k] * hi[k]
                accIm[k] += xr[k] * hi[k] + xi[k] * hr[k]
            }
        }
        segment.fft.inverse(accRe, accIm)
        for (k in 0 until block) segment.out[k] = accRe[block + k]
        segment.pos = 0
    }

    fun reset() {
        ring.fill(0f)
        written = 0
        index = 0
        for (segment in segments) {
            segment.pos = segment.block
            segment.write = 0
            segment.fdlRe.forEach { it.fill(0f) }
            segment.fdlIm.forEach { it.fill(0f) }
        }
    }

    /** Impulse response really applied by this convolver, for the comparative tests. */
    fun impulseResponse(length: Int): FloatArray {
        val savedRing = ring.copyOf()
        val savedWritten = written
        val savedIndex = index
        val savedPos = IntArray(segments.size)
        val savedWrite = IntArray(segments.size)
        segments.forEachIndexed { i, segment ->
            savedPos[i] = segment.pos
            savedWrite[i] = segment.write
        }
        reset()
        val out = FloatArray(length)
        for (i in 0 until length) out[i] = process(if (i == 0) 1f else 0f)
        reset()
        savedRing.copyInto(ring)
        written = savedWritten
        index = savedIndex
        segments.forEachIndexed { i, segment ->
            segment.pos = savedPos[i]
            segment.write = savedWrite[i]
        }
        return out
    }
}

/** True stereo: the V22 WebAudio convolver is channel-wise, then virtualMics widens the result. */
class StereoConvolver(irLeft: FloatArray, irRight: FloatArray) {
    private val left = PartitionedConvolver(irLeft)
    private val right = PartitionedConvolver(irRight)

    fun process(leftIn: Float, rightIn: Float): FloatArray {
        OUT[0] = left.process(leftIn)
        OUT[1] = right.process(rightIn)
        return OUT
    }

    fun reset() {
        left.reset()
        right.reset()
    }

    private companion object {
        val OUT = FloatArray(2)
    }
}
