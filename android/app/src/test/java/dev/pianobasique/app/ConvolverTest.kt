package dev.pianobasique.app

import dev.pianobasique.app.audio.ImpulseResponse
import dev.pianobasique.app.audio.PartitionedConvolver
import dev.pianobasique.app.audio.StereoConvolver
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * The partitioned convolver must be sample-exact against a direct FIR convolution, introduce no
 * latency, and stay far below real time on the reference impulse response.
 */
class ConvolverTest {

    private val rate = 48_000

    @Test
    fun `partitioned convolution equals direct convolution`() {
        val ir = ImpulseResponse.build(rate, .5f)[0]
        val convolver = PartitionedConvolver(ir)
        val random = Random(1234)
        val input = FloatArray(6_000) { random.nextFloat() * 2 - 1 }
        val direct = directConvolve(input, ir)
        var worst = 0f
        var energy = 0.0
        for (i in input.indices) {
            val value = convolver.process(input[i])
            worst = maxOf(worst, abs(value - direct[i]))
            energy += (value - direct[i]).toDouble() * (value - direct[i])
        }
        val error = sqrt(energy / input.size)
        assertTrue("écart max $worst", worst < 1e-3f)
        assertTrue("erreur rms $error", error < 1e-4)
    }

    @Test
    fun `impulse response comes out unchanged`() {
        val ir = ImpulseResponse.build(rate, .5f)[0]
        val convolver = PartitionedConvolver(ir)
        val applied = convolver.impulseResponse(ir.size)
        var worst = 0f
        for (i in ir.indices) worst = maxOf(worst, abs(applied[i] - ir[i]))
        assertTrue("réponse impulsionnelle restituée (écart $worst)", worst < 1e-3f)
    }

    @Test
    fun `no added latency on the first reflection`() {
        val ir = ImpulseResponse.build(rate, .5f)[0]
        val convolver = PartitionedConvolver(ir)
        val start = IntArray(1)
        var found = -1
        var best = 0f
        for (i in 0 until (rate * .2).toInt()) {
            val value = abs(convolver.process(if (i == 0) 1f else 0f))
            if (value > best) {
                best = value
                found = i
            }
        }
        // The first strong peak is the 35 ms early reflection, not a block boundary artefact.
        val expected = (rate * .035).toInt()
        assertEquals("première réflexion sans latence", expected.toDouble(), found.toDouble(), 64.0)
        assertTrue(best > .1f)
    }

    @Test
    fun `stereo convolution stays decorrelated but coherent`() {
        val channels = ImpulseResponse.build(rate, 1.2f)
        val convolver = StereoConvolver(channels[0], channels[1])
        var leftEnergy = 0.0
        var rightEnergy = 0.0
        var cross = 0.0
        for (i in 0 until rate) {
            val value = convolver.process(if (i == 0) 1f else 0f, if (i == 0) 1f else 0f)
            leftEnergy += value[0].toDouble() * value[0]
            rightEnergy += value[1].toDouble() * value[1]
            cross += value[0].toDouble() * value[1]
        }
        val correlation = cross / sqrt(leftEnergy * rightEnergy)
        assertTrue("canaux non identiques", correlation < .9)
        assertTrue("canaux corrélés positivement", correlation > -.2)
    }

    @Test
    fun `silence in stays silent out`() {
        val channels = ImpulseResponse.build(rate, .4f)
        val convolver = StereoConvolver(channels[0], channels[1])
        var peak = 0f
        repeat(rate) {
            val value = convolver.process(0f, 0f)
            peak = maxOf(peak, abs(value[0]), abs(value[1]))
        }
        assertEquals("aucune fuite", 0f, peak, 1e-9f)
    }

    @Test
    fun `convolution runs well below real time`() {
        val channels = ImpulseResponse.build(rate, 2.2f)
        val convolver = StereoConvolver(channels[0], channels[1])
        val frames = rate * 5
        val started = System.nanoTime()
        var accumulator = 0f
        for (i in 0 until frames) {
            val input = ((i * 7919) % 1000) / 1000f - .5f
            val value = convolver.process(input, input)
            accumulator += value[0] + value[1]
        }
        val elapsed = (System.nanoTime() - started) / 1e9
        val realTimeFactor = (frames.toDouble() / rate) / elapsed
        assertTrue("facteur temps réel $realTimeFactor", realTimeFactor > 4.0)
        assertTrue("pas de NaN", accumulator.isFinite())
    }

    private fun directConvolve(input: FloatArray, ir: FloatArray): FloatArray {
        val out = FloatArray(input.size)
        for (n in input.indices) {
            var sum = 0f
            val limit = minOf(n, ir.size - 1)
            for (k in 0..limit) sum += input[n - k] * ir[k]
            out[n] = sum
        }
        return out
    }
}
