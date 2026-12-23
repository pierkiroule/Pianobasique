package dev.pianobasique.app

import dev.pianobasique.app.audio.Biquad
import dev.pianobasique.app.audio.FeedbackGuard
import dev.pianobasique.app.audio.V22Limiter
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
    fun `limiter is transparent below the v22 threshold`() {
        val limiter = V22Limiter(48_000)
        val quiet = 0.3f // -10.5 dBFS, under the -9 dB threshold
        val output = limiter.process(quiet, -quiet)
        assertEquals(quiet, output[0], 0.002f)
        assertEquals(-quiet, output[1], 0.002f)
    }

    @Test
    fun `limiter compresses loud material like the v22 stage`() {
        val limiter = V22Limiter(48_000)
        val loud = 1f
        var output = 0f
        repeat(4_000) { output = limiter.process(loud, loud)[0] }
        assertTrue("réduction appliquée", output < .95f)
        assertTrue("retour conservé", output > .1f)
    }

    @Test
    fun `limiter never clips the ceiling`() {
        val limiter = V22Limiter(48_000)
        var peak = 0f
        repeat(4_000) {
            val value = if (it % 2 == 0) 1.6f else -1.6f
            val output = limiter.process(value, value)
            peak = maxOf(peak, abs(output[0]))
        }
        assertTrue("plafond respecté", peak <= 0.93f)
    }

    @Test
    fun `high pass removes rumble without touching the midrange`() {
        val rumbleFilter = Biquad().apply { highPass(rate, 100f) }
        val midFilter = Biquad().apply { highPass(rate, 100f) }
        val rumble = run(rumbleFilter, 30f)
        val mid = run(midFilter, 1_000f)
        assertTrue("infra filtré ($rumble)", rumble < 0.08f)
        assertTrue("médium conservé ($mid)", mid > 0.45f)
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
