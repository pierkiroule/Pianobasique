package dev.pianobasique.app

import dev.pianobasique.app.audio.Dynamics
import dev.pianobasique.app.audio.Fft
import dev.pianobasique.app.audio.ImpulseResponse
import dev.pianobasique.app.audio.Macros
import dev.pianobasique.app.audio.V22Limiter
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Compares the Android acoustic engine with the V22 reference measured directly from
 * master-live.js / spatial.js / matter.js (see tests/v22-reference.mjs).
 */
class V22ReferenceTest {

    private val reference: JSONObject by lazy {
        val stream = javaClass.getResourceAsStream("/v22-reference.json")
            ?: error("Référence V22 absente : exécuter node tests/v22-reference.mjs")
        JSONObject(stream.bufferedReader().readText())
    }

    @Test
    fun `impulse response matches the V22 shape sample by sample`() {
        val rate = reference.getInt("sampleRate")
        val seconds = reference.getDouble("seconds").toFloat()
        val channels = ImpulseResponse.build(rate, seconds)
        val expected = reference.getJSONObject("impulse")
        val excerpt = expected.getJSONArray("excerpt")
        val step = expected.getInt("excerptStep")
        assertEquals("longueur", expected.getInt("length"), channels[0].size)
        var worst = 0f
        for (i in 0 until excerpt.length()) {
            val delta = abs(channels[0][i * step] - excerpt.getDouble(i).toFloat())
            if (delta > worst) worst = delta
        }
        assertTrue("écart max $worst sur l'extrait", worst < 2e-4f)
    }

    @Test
    fun `impulse response measures match the V22 reference`() {
        val rate = reference.getInt("sampleRate")
        val seconds = reference.getDouble("seconds").toFloat()
        val channels = ImpulseResponse.build(rate, seconds)
        val expected = reference.getJSONObject("impulse")
        val left = channels[0]
        val right = channels[1]
        var energy = 0.0
        var leftEnergy = 0.0
        var rightEnergy = 0.0
        var cross = 0.0
        var peak = 0f
        for (i in left.indices) {
            energy += left[i].toDouble() * left[i] + right[i].toDouble() * right[i]
            leftEnergy += left[i].toDouble() * left[i]
            rightEnergy += right[i].toDouble() * right[i]
            cross += left[i].toDouble() * right[i]
            peak = max(peak, max(abs(left[i]), abs(right[i])))
        }
        val rms = sqrt(energy / (2 * left.size)).toFloat()
        assertEquals("rms", expected.getDouble("rms"), rms.toDouble(), 2e-4)
        assertEquals("crête", expected.getDouble("peak"), peak.toDouble(), 2e-4)
        val correlation = cross / sqrt(max(1e-12, leftEnergy * rightEnergy))
        assertEquals("corrélation stéréo", expected.getDouble("correlation"), correlation, .02)

        val bands = bandEnergy(left, rate)
        val expectedBands = expected.getJSONObject("bands")
        for (key in expectedBands.keySet()) {
            val measured = bands[key.toInt()] ?: 0f
            assertEquals("bande $key Hz", expectedBands.getDouble(key), measured.toDouble(), .02)
        }

        val reflections = reflections(left, rate)
        val expectedReflections = expected.getJSONArray("reflections")
        assertEquals("nombre de réflexions", expectedReflections.length(), reflections.size)
        for (i in 0 until expectedReflections.length()) {
            val item = expectedReflections.getJSONObject(i)
            assertEquals("position réflexion $i", item.getDouble("ms"), reflections[i].first, 6.0)
            assertEquals("amplitude réflexion $i", item.getDouble("amp"), reflections[i].second.toDouble(), 3e-3)
        }

        val decay = decaySeconds(left, rate)
        assertEquals("décroissance", expected.getDouble("decaySeconds"), decay, .15)
    }

    @Test
    fun `fx levels reproduce the V22 gain staging`() {
        val cases = reference.getJSONArray("fx")
        for (i in 0 until cases.length()) {
            val item = cases.getJSONObject(i)
            val params = Macros.Params(
                wet = item.getDouble("wetIn").toFloat(),
                fxLevel = item.getDouble("fxLevel").toFloat(),
                intensity = item.getDouble("intensity").toFloat(),
                delayMix = item.getDouble("delayMix").toFloat()
            )
            val levels = Dynamics.fxLevels(params, item.getInt("density"), item.getDouble("level").toFloat(), live = true)
            assertEquals("wet cas $i", item.getDouble("wetOut").toFloat(), levels.wet, 2e-4f)
            assertEquals("delay cas $i", item.getDouble("delayOut").toFloat(), levels.delay, 2e-4f)
        }
    }

    @Test
    fun `ambience gain reproduces the V22 ducking`() {
        val cases = reference.getJSONArray("ambience")
        for (i in 0 until cases.length()) {
            val item = cases.getJSONObject(i)
            val gain = Dynamics.ambienceGain(
                item.getDouble("level").toFloat(),
                item.getInt("density"),
                item.getDouble("rms").toFloat()
            )
            assertEquals("ambiance cas $i", item.getDouble("gain").toFloat(), gain, 1e-4f)
        }
    }

    @Test
    fun `virtual mics matrix reproduces the V22 width law`() {
        val cases = reference.getJSONArray("mics")
        for (i in 0 until cases.length()) {
            val item = cases.getJSONObject(i)
            val width = Dynamics.widthOf(item.getDouble("width").toFloat())
            assertEquals("largeur cas $i", item.getDouble("clamped").toFloat(), width, 1e-6f)
            assertEquals("direct cas $i", item.getDouble("direct").toFloat(), Dynamics.micDirect(width), 1e-6f)
            assertEquals("cross cas $i", item.getDouble("cross").toFloat(), Dynamics.micCross(width), 1e-6f)
        }
    }

    @Test
    fun `limiter static curve reproduces the V22 compressor follow-up`() {
        val limiter = V22Limiter(48_000)
        val cases = reference.getJSONArray("limiter")
        for (i in 0 until cases.length()) {
            val item = cases.getJSONObject(i)
            val gain = limiter.staticGainDb(item.getDouble("input").toFloat())
            assertEquals("gain cas $i", item.getDouble("gain").toFloat(), gain, 2e-3f)
        }
    }

    @Test
    fun `mechanics follow the V22 sample, velocity and pan rules`() {
        val cases = reference.getJSONArray("matter")
        for (i in 0 until cases.length()) {
            val item = cases.getJSONObject(i)
            val note = item.getInt("note")
            val velocity = item.getInt("velocity")
            assertEquals("échantillon $note", item.getString("sample"), Dynamics.releaseSample(note))
            assertEquals(
                "amplitude $note/$velocity",
                item.getDouble("amplitude").toFloat(),
                Dynamics.matterAmplitude(.08f, velocity),
                1e-3f
            )
            val pan = ((note - 60) / 120f).coerceIn(-.3f, .3f)
            assertEquals("panoramique $note", item.getDouble("pan").toFloat(), pan, 1e-6f)
        }
    }

    @Test
    fun `delay taps keep the V22 levels`() {
        val expected = reference.getJSONArray("delayTapLevels")
        for (i in 0 until expected.length()) {
            assertEquals("tap $i", expected.getDouble(i).toFloat(), Dynamics.DELAY_TAP_LEVELS[i], 1e-6f)
        }
    }

    // -- measurements shared with tests/v22-reference.mjs ----------------------
    private fun bandEnergy(data: FloatArray, rate: Int): Map<Int, Float> {
        val size = 8192
        val re = FloatArray(size)
        val im = FloatArray(size)
        for (i in 0 until size) {
            val window = 0.5 - 0.5 * cos(2 * Math.PI * i / (size - 1))
            re[i] = (data.getOrElse(i) { 0f }) * window.toFloat()
        }
        Fft(size).forward(re, im)
        val edges = intArrayOf(44, 88, 177, 354, 707, 1414, 2828, 5657, 11314)
        val centres = intArrayOf(63, 125, 250, 500, 1000, 2000, 4000, 8000)
        val values = DoubleArray(centres.size)
        for (bin in 0 until size / 2) {
            val freq = bin.toDouble() * rate / size
            val power = re[bin].toDouble() * re[bin] + im[bin].toDouble() * im[bin]
            for (b in centres.indices) {
                if (freq >= edges[b] && freq < edges[b + 1]) {
                    values[b] += power
                    break
                }
            }
        }
        val total = values.sum().coerceAtLeast(1e-12)
        return centres.indices.associate { centres[it] to (values[it] / total).toFloat() }
    }

    private fun decaySeconds(data: FloatArray, rate: Int): Double {
        val step = (rate * .02).roundToInt()
        val energy = ArrayList<Double>()
        var i = 0
        while (i + step < data.size) {
            var sum = 0.0
            for (k in 0 until step) sum += data[i + k].toDouble() * data[i + k]
            energy.add(10 * log10(sum / step + 1e-12))
            i += step
        }
        val peak = energy.indices.maxByOrNull { energy[it] } ?: return 0.0
        val from = peak + 1
        val target = energy[peak] - 20
        var to = energy.size - 1
        for (index in from until energy.size) if (energy[index] <= target) { to = index; break }
        return (to - from) * .02 * 3
    }

    private fun reflections(data: FloatArray, rate: Int): List<Pair<Double, Float>> {
        val start = (rate * .02).roundToInt()
        val window = (rate * .004).roundToInt()
        val peaks = ArrayList<Pair<Double, Float>>()
        var i = start
        while (i < data.size - window) {
            var best = 0f
            for (k in 0 until window) best = max(best, abs(data[i + k]))
            peaks.add((i.toDouble() / rate * 1000) to best)
            i += window
        }
        return peaks.sortedByDescending { it.second }.take(4).sortedBy { it.first }
    }
}
