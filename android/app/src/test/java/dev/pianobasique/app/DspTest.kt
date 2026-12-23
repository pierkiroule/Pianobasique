package dev.pianobasique.app

import dev.pianobasique.app.audio.Biquad
import dev.pianobasique.app.audio.FeedbackGuard
import dev.pianobasique.app.audio.OutputLimiter
import dev.pianobasique.app.audio.Reverb
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sin

class DspTest {

    private val rate = 48_000f

    @Test
    fun `low pass keeps lows and removes highs`() {
        val filter = Biquad()
        filter.lowPass(rate, 1_000f)
        val low = run(filter, 200f)
        val high = run(filter, 12_000f)
        assertTrue("graves conservés", low > 0.4f)
        assertTrue("aigus filtrés", high < 0.2f)
    }

    @Test
    fun `limiter is transparent below minus three dbfs`() {
        val limiter = OutputLimiter(48_000)
        val quiet = 0.5f
        val output = limiter.process(quiet, -quiet)
        assertEquals(quiet, output[0], 0.0001f)
        assertEquals(-quiet, output[1], 0.0001f)
    }

    @Test
    fun `limiter never clips the ceiling`() {
        val limiter = OutputLimiter(48_000)
        var peak = 0f
        repeat(4_000) {
            val value = if (it % 2 == 0) 1.6f else -1.6f
            val output = limiter.process(value, value)
            peak = maxOf(peak, abs(output[0]))
        }
        assertTrue("plafond respecté", peak <= 0.93f)
    }

    @Test
    fun `reverb decays instead of exploding`() {
        val reverb = Reverb(48_000)
        reverb.seconds = 2f
        var energy = 0.0
        repeat(48_000 * 6) { frame ->
            val input = if (frame < 480) (sin(frame * 0.05) * 0.5).toFloat() else 0f
            val out = reverb.process(input, input)
            if (frame > 48_000 * 5) energy += out[0] * out[0] + out[1] * out[1]
        }
        assertTrue("queue disparue après 5 s", energy < 1.0)
    }

    @Test
    fun `guard treats a single peak as music, a sustained return as feedback`() {
        val peakGuard = FeedbackGuard(48_000)
        peakGuard.reset()
        feedTone(peakGuard, amplitude = 0.4f, windows = 1)
        peakGuard.finish(-80f)
        assertTrue("un pic musical n'est pas un larsen", !peakGuard.sustained)

        val feedbackGuard = FeedbackGuard(48_000)
        feedbackGuard.reset()
        feedTone(feedbackGuard, amplitude = 0.2f, windows = 6)
        feedbackGuard.finish(-80f)
        assertTrue("retour soutenu détecté", feedbackGuard.sustained)
        assertTrue("niveau mesuré", feedbackGuard.returnDb > -40f)
    }

    @Test
    fun `probe phase is independent and feedback remains latched after silence`() {
        val guard = FeedbackGuard(48_000)
        repeat(48_000 / 4) {
            val probe = guard.probe()
            guard.feed(probe, probe)
        }
        repeat(48_000 / 4) { guard.feed(0f, 0f) }
        guard.finish(-90f)
        assertTrue(guard.sustained)
    }

    private fun feedTone(guard: FeedbackGuard, amplitude: Float, windows: Int) {
        val frames = 48_000 / 20 * windows
        for (frame in 0 until frames) {
            val value = (sin(2.0 * Math.PI * 997.0 * frame / 48_000) * amplitude).toFloat()
            guard.feed(value, value)
        }
    }

    private fun run(filter: Biquad, frequency: Float): Float {
        var peak = 0f
        for (frame in 0 until 48_000) {
            val value = (sin(2.0 * Math.PI * frequency * frame / rate) * 0.5f).toFloat()
            val out = filter.process(value)
            if (frame > 24_000) peak = maxOf(peak, abs(out))
        }
        return peak
    }
}
