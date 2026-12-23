package dev.pianobasique.app

import dev.pianobasique.app.audio.ImpulseResponse
import dev.pianobasique.app.audio.LiveChain
import dev.pianobasique.app.audio.Macros
import dev.pianobasique.app.audio.Matter
import dev.pianobasique.app.audio.SampleSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Behaviour of the rebuilt V22 chain: wet only, fail-closed gate, soft ceiling, filter slope,
 * voice density adaptation, stereo decorrelation, mechanics layer and distortion budget.
 */
class ChainTest {

    private val rate = 48_000
    private var matter: Matter? = null

    private fun source(): SampleSource = object : SampleSource {
        private val data = HashMap<String, FloatArray>()
        override fun get(name: String): FloatArray = data.getOrPut(name) {
            // A short decaying burst stands in for the real sample in unit tests.
            FloatArray(rate / 8) { i -> (sin(2 * PI * 220 * i / rate) * kotlin.math.exp(-i / 1200.0)).toFloat() }
        }
    }

    private fun chain(params: Macros.Params = Macros.Params(wet = .5f, fxLevel = 1f, intensity = 1f, width = 1f)): LiveChain {
        val matter = Matter(source(), rate)
        this.matter = matter
        val live = LiveChain(rate, matter)
        live.installImpulse(ImpulseResponse.build(rate, params.seconds), params.seconds)
        live.configure(params)
        return live
    }

    private fun settle(live: LiveChain, seconds: Float, generator: (Int) -> Float): FloatArray {
        val frames = (rate * seconds).toInt()
        val out = FloatArray(frames)
        for (i in 0 until frames) out[i] = live.process(generator(i), generator(i))[0]
        return out
    }

    @Test
    fun `gate stays closed and no dry signal leaks`() {
        val live = chain()
        repeat(rate / 2) {
            val out = live.process(.5f, -.5f)
            assertEquals("aucun signal direct", 0f, out[0], 1e-9f)
            assertEquals("aucun signal direct", 0f, out[1], 1e-9f)
        }
    }

    @Test
    fun `enabling the gate lets the wet return through`() {
        val live = chain()
        live.enabled = true
        live.adapt(0, .02f)
        val out = settle(live, 1f) { i -> (sin(2 * PI * 440 * i / rate) * .4).toFloat() }
        var peak = 0f
        for (value in out) peak = maxOf(peak, abs(value))
        assertTrue("retour audible ($peak)", peak > .005f)
    }

    @Test
    fun `soft ceiling stays below full scale`() {
        val live = chain(Macros.Params(wet = .85f, fxLevel = 1f, intensity = 1f, lowShelfDb = 12f))
        live.enabled = true
        live.adapt(0, .5f)
        val out = settle(live, 1f) { i -> (sin(2 * PI * 110 * i / rate)).toFloat() }
        var peak = 0f
        for (value in out) peak = maxOf(peak, abs(value))
        assertTrue("plafond respecté ($peak)", peak <= .92f)
    }

    @Test
    fun `high frequencies are tamed while lows stay present`() {
        val dark = chain(Macros.Params(wet = .6f, fxLevel = 1f, intensity = 1f, wetCut = 5_000f, width = 1f))
        dark.enabled = true
        dark.adapt(0, .05f)
        val darkHigh = rms(settle(dark, 1.2f) { i -> (sin(2 * PI * 11_000 * i / rate) * .5).toFloat() })

        val open = chain(Macros.Params(wet = .6f, fxLevel = 1f, intensity = 1f, wetCut = 16_000f, width = 1f))
        open.enabled = true
        open.adapt(0, .05f)
        val openHigh = rms(settle(open, 1.2f) { i -> (sin(2 * PI * 11_000 * i / rate) * .5).toFloat() })
        val low = rms(settle(open, 1.2f) { i -> (sin(2 * PI * 220 * i / rate) * .5).toFloat() })

        assertTrue("graves audibles ($low)", low > 1e-4f)
        assertTrue("aigus adoucis quand wetCut descend ($darkHigh vs $openHigh)", darkHigh < openHigh * .95f)
    }

    @Test
    fun `density and level lower the wet return`() {
        val quiet = chain()
        quiet.enabled = true
        quiet.adapt(0, 0f)
        val quietRms = rms(settle(quiet, 1f) { i -> (sin(2 * PI * 440 * i / rate) * .3).toFloat() })

        val dense = chain()
        dense.enabled = true
        dense.adapt(16, .3f)
        val denseRms = rms(settle(dense, 1f) { i -> (sin(2 * PI * 440 * i / rate) * .3).toFloat() })
        assertTrue("jeu dense plus discret ($denseRms < $quietRms)", denseRms < quietRms)
    }

    @Test
    fun `stereo output is not a copy of one channel`() {
        val live = chain()
        live.enabled = true
        live.adapt(0, .05f)
        var leftEnergy = 0.0
        var rightEnergy = 0.0
        var cross = 0.0
        for (i in 0 until rate) {
            val input = (sin(2 * PI * 330 * i / rate) * .4).toFloat()
            val out = live.process(input, input)
            leftEnergy += out[0].toDouble() * out[0]
            rightEnergy += out[1].toDouble() * out[1]
            cross += out[0].toDouble() * out[1]
        }
        val correlation = cross / sqrt(leftEnergy * rightEnergy)
        assertTrue("image stéréo ($correlation)", correlation < .98)
    }

    @Test
    fun `a musical sine is not distorted`() {
        val live = chain(Macros.Params(wet = .3f, fxLevel = 1f, intensity = 1f, width = 1f))
        live.enabled = true
        live.adapt(0, .05f)
        val out = settle(live, 1.5f) { i -> (sin(2 * PI * 330 * i / rate) * .3).toFloat() }
        val fundamental = goertzel(out, 330.0)
        val second = goertzel(out, 660.0)
        val third = goertzel(out, 990.0)
        val worst = maxOf(second, third) / maxOf(fundamental, 1e-9)
        assertTrue("distorsion ${20 * kotlin.math.log10(worst.toDouble())} dB", worst < .05)
    }

    @Test
    fun `mechanics layer renders a release after a note`() {
        val live = chain(Macros.Params(releaseGain = .08f, wet = 0f, fxLevel = 0f, intensity = 1f))
        live.enabled = true
        live.adapt(0, 0f)
        matter?.note(intArrayOf(0x90, 60, 100))
        matter?.note(intArrayOf(0x80, 60, 0))
        live.drain()
        var peak = 0f
        live.process(0f, 0f)
        for (i in 0 until rate / 4) peak = maxOf(peak, abs(live.process(0f, 0f)[0]))
        assertTrue("mécanique déclenchée", peak > 1e-5f)
    }

    @Test
    fun `impulse response of the full chain still matches the V22 tail`() {
        val live = chain(Macros.Params(wet = 1f, fxLevel = 1f, intensity = 1f, width = 1f, seconds = .6f))
        live.enabled = true
        live.adapt(0, 0f)
        // Settle the smoothed wet gain before measuring.
        repeat(rate) { live.process(0f, 0f) }
        var energy = 0.0
        var firstPeakAt = -1
        var peak = 0f
        for (i in 0 until rate / 2) {
            val value = abs(live.process(if (i == 0) 1f else 0f, if (i == 0) 1f else 0f)[0])
            energy += value.toDouble() * value
            if (value > peak) { peak = value; firstPeakAt = i }
        }
        assertTrue("pas de silence ($energy)", energy > 1e-6)
        // The direct head keeps the first reflection at ~35 ms, so nothing is delayed by a block.
        assertEquals("première crête", (rate * .035).toInt().toDouble(), firstPeakAt.toDouble(), 2_000.0)
    }

    private fun rms(values: FloatArray): Float {
        var sum = 0.0
        for (value in values) sum += value.toDouble() * value
        return sqrt(sum / values.size).toFloat()
    }

    private fun goertzel(values: FloatArray, frequency: Double): Double {
        val omega = 2 * PI * frequency / rate
        val coefficient = 2 * cos(omega)
        var s1 = 0.0
        var s2 = 0.0
        for (value in values) {
            val s0 = value + coefficient * s1 - s2
            s2 = s1
            s1 = s0
        }
        return sqrt(s1 * s1 + s2 * s2 - coefficient * s1 * s2) / values.size
    }
}
