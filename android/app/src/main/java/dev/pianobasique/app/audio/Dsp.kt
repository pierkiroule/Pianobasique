package dev.pianobasique.app.audio

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan
import kotlin.math.pow

/** RBJ biquad, recomputed only when a macro changes. */
class Biquad {
    private var b0 = 1f
    private var b1 = 0f
    private var b2 = 0f
    private var a1 = 0f
    private var a2 = 0f
    private var x1 = 0f
    private var x2 = 0f
    private var y1 = 0f
    private var y2 = 0f

    fun lowPass(sr: Float, freq: Float, q: Float = 0.707f) {
        val w = (2.0 * PI * (freq.coerceIn(20f, sr * 0.45f) / sr)).toFloat()
        val alpha = sin(w) / (2 * q)
        val cs = cos(w)
        val a0 = 1 + alpha
        b0 = (1 - cs) / 2 / a0
        b1 = (1 - cs) / a0
        b2 = b0
        a1 = -2 * cs / a0
        a2 = (1 - alpha) / a0
    }

    fun lowShelf(sr: Float, freq: Float, gainDb: Float, q: Float = 0.707f) {
        val a = 10f.pow(gainDb / 40f)
        val w = (2.0 * PI * (freq / sr)).toFloat()
        val cs = cos(w)
        val sn = sin(w)
        val alpha = sn / (2 * q)
        val beta = 2 * sqrt(a) * alpha
        val a0 = (a + 1) + (a - 1) * cs + beta
        b0 = a * ((a + 1) - (a - 1) * cs + beta) / a0
        b1 = 2 * a * ((a - 1) - (a + 1) * cs) / a0
        b2 = a * ((a + 1) - (a - 1) * cs - beta) / a0
        a1 = -2 * ((a - 1) + (a + 1) * cs) / a0
        a2 = ((a + 1) + (a - 1) * cs - beta) / a0
    }

    fun highShelf(sr: Float, freq: Float, gainDb: Float, q: Float = 0.707f) {
        val a = 10f.pow(gainDb / 40f)
        val w = (2.0 * PI * (freq / sr)).toFloat()
        val cs = cos(w)
        val sn = sin(w)
        val alpha = sn / (2 * q)
        val beta = 2 * sqrt(a) * alpha
        val a0 = (a + 1) - (a - 1) * cs + beta
        b0 = a * ((a + 1) + (a - 1) * cs + beta) / a0
        b1 = -2 * a * ((a - 1) + (a + 1) * cs) / a0
        b2 = a * ((a + 1) + (a - 1) * cs - beta) / a0
        a1 = 2 * ((a - 1) - (a + 1) * cs) / a0
        a2 = ((a + 1) - (a - 1) * cs - beta) / a0
    }

    fun peaking(sr: Float, freq: Float, gainDb: Float, q: Float = 1f) {
        val a = 10f.pow(gainDb / 40f)
        val w = (2.0 * PI * (freq / sr)).toFloat()
        val alpha = sin(w) / (2 * q)
        val cs = cos(w)
        val a0 = 1 + alpha / a
        b0 = (1 + alpha * a) / a0
        b1 = -2 * cs / a0
        b2 = (1 - alpha * a) / a0
        a1 = -2 * cs / a0
        a2 = (1 - alpha / a) / a0
    }

    fun process(input: Float): Float {
        val out = b0 * input + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2 = x1
        x1 = input
        y2 = y1
        y1 = out
        return out
    }

    fun reset() {
        x1 = 0f; x2 = 0f; y1 = 0f; y2 = 0f
    }
}

/** Wet-only stereo widener: mid/side scaling, no detune, no artificial phase rotation. */
class StereoWidth {
    private val haasLeft = DelayLine(2048)
    private val haasRight = DelayLine(2048)
    var width = 1.1f
    var spreadMs = 30f
    var sampleRate = 48_000

    fun process(l: Float, r: Float): FloatArray {
        val delay = (spreadMs * 0.0005f * sampleRate).toInt().coerceIn(0, 512)
        val mid = (l + r) * 0.5f
        val side = (l - r) * 0.5f * width
        val outL = mid + side
        val outR = mid - side
        haasLeft.write(outL)
        haasRight.write(outR)
        val earlyL = haasLeft.read(delay) * 0.18f
        val earlyR = haasRight.read((delay * 0.7f).toInt()) * 0.18f
        return floatArrayOf(outL + earlyR, outR + earlyL)
    }

    fun reset() {
        haasLeft.reset(); haasRight.reset()
    }
}

class DelayLine(maxSamples: Int) {
    private val buffer = FloatArray(Integer.highestOneBit(maxSamples * 2 - 1))
    private var index = 0

    fun write(value: Float) {
        buffer[index] = value
        index = (index + 1) and (buffer.size - 1)
    }

    fun read(delay: Int): Float {
        val d = delay.coerceIn(1, buffer.size - 2)
        return buffer[(index - d) and (buffer.size - 1)]
    }

    fun reset() = buffer.fill(0f)
}

/** Four-line feedback delay network: cheap, stable, and long enough for a hall. */
class Reverb(sampleRate: Int) {
    private val rate = sampleRate.toFloat()
    private val left = List(2) { DelayLine(8192) }
    private val right = List(2) { DelayLine(8192) }
    private val lengths = intArrayOf(
        (0.0297f * sampleRate).toInt(),
        (0.0371f * sampleRate).toInt(),
        (0.0411f * sampleRate).toInt(),
        (0.0437f * sampleRate).toInt()
    )
    private val dampL = FloatArray(4)
    private val dampR = FloatArray(4)
    private val preLeft = DelayLine(4096)
    private val preRight = DelayLine(4096)

    var seconds = 1.8f
    var damping = 0.45f
    var room = 0.7f

    fun process(l: Float, r: Float): FloatArray {
        val preDelay = (8 + 22 * room) * 0.001f * rate
        preLeft.write(l)
        preRight.write(r)
        val inL = preLeft.read(preDelay.toInt())
        val inR = preRight.read(preDelay.toInt())
        val decay = (-3f * 0.04f / (seconds.coerceIn(0.4f, 6f)))
        val gain = 10f.pow(decay)
        val d = damping.coerceIn(0f, 0.95f)
        val y = FloatArray(4)
        for (i in 0..1) {
            y[i] = left[i].read(lengths[i]).let { dampL[i] = it * (1 - d) + dampL[i] * d; dampL[i] * gain }
        }
        for (i in 0..1) {
            y[2 + i] = right[i].read(lengths[2 + i]).let { dampR[2 + i] = it * (1 - d) + dampR[2 + i] * d; dampR[2 + i] * gain }
        }
        // Householder feedback keeps the network lossless apart from the decay factor.
        val sum = (y.sum()) * 0.5f
        left[0].write(inL + (y[0] - sum) * 0.7f + y[2] * 0.2f)
        left[1].write(inL + (y[1] - sum) * 0.7f + y[3] * 0.2f)
        right[0].write(inR + (y[2] - sum) * 0.7f + y[0] * 0.2f)
        right[1].write(inR + (y[3] - sum) * 0.7f + y[1] * 0.2f)
        return floatArrayOf((y[0] + y[3]) * 0.5f, (y[1] + y[2]) * 0.5f)
    }

    fun reset() {
        left.forEach { it.reset() }
        right.forEach { it.reset() }
        preLeft.reset()
        preRight.reset()
        dampL.fill(0f)
        dampR.fill(0f)
    }
}

/**
 * Transparent safety limiter: it only moves above -3 dBFS, so ordinary musical peaks and
 * transients pass untouched; the ceiling stays 0.7 dB below full scale.
 */
class OutputLimiter(sampleRate: Int) {
    private val release = exp(-1f / (0.12f * sampleRate))
    private val ceiling = 10f.pow(-0.7f / 20f)
    private val knee = 10f.pow(-3f / 20f)
    private var envelope = 0f
    private var gain = 1f

    fun process(l: Float, r: Float): FloatArray {
        val peak = maxOf(abs(l), abs(r))
        // Instant attack, smooth release: a single loud sample is caught, music is untouched.
        envelope = maxOf(peak, envelope * release)
        val wanted = if (envelope <= knee) 1f else (knee + (envelope - knee) * 0.30f) / envelope
        gain = minOf(wanted, gain + 0.05f)
        return floatArrayOf(softClip(l * gain), softClip(r * gain))
    }

    private fun softClip(value: Float): Float =
        if (abs(value) <= ceiling) value else ceiling * (value / abs(value))

    fun reset() {
        envelope = 0f
        gain = 1f
    }
}

/** Procedural ambience beds, same noise shaping as `makeAmbiencePreset()` in spatial.js. */
class Ambience(sampleRate: Int) {
    private val rate = sampleRate
    var kind = "off"
    var level = 0f
    private var seed = 10571
    private var slow = FloatArray(2)
    private var mid = FloatArray(2)
    private var prev = FloatArray(2)
    private var frames = 0L

    fun set(kind: String, level: Float) {
        if (this.kind != kind) {
            this.kind = kind
            slow.fill(0f); mid.fill(0f); prev.fill(0f); seed = 10571; frames = 0
        }
        this.level = level.coerceIn(0f, 1f)
    }

    fun process(): FloatArray {
        if (kind == "off" || level <= 0.001f) return SILENCE
        val out = FloatArray(2)
        for (ch in 0..1) {
            seed = seed * 1664525 + 1013904223
            val white = (seed / 2147483648.0).toFloat()
            slow[ch] = 0.992f * slow[ch] + 0.008f * white
            mid[ch] = 0.77f * mid[ch] + 0.23f * white
            val wash = mid[ch] - slow[ch]
            val motion = 0.9f + 0.1f * sin(2.0 * PI * frames / (rate * (7.1 + ch * 0.8))).toFloat()
            out[ch] = if (kind == "rain") {
                (wash * 0.5f + (white - mid[ch]) * 0.045f) * motion
            } else {
                wash * 0.16f + (white - prev[ch]) * 0.015f
            }
            prev[ch] = white
        }
        frames++
        val gain = level * if (kind == "vinyl") 0.065f else 0.12f
        out[0] *= gain
        out[1] *= gain
        return out
    }

    companion object {
        private val SILENCE = FloatArray(2)
    }
}

/**
 * Anti-larsen guard: a short 997 Hz probe is played, then the return is measured with a
 * Goertzel filter. Only a sustained return (three consecutive windows) is treated as
 * feedback, so a single musical peak never cuts the audio.
 */
class FeedbackGuard(sampleRate: Int) {
    private val window = sampleRate / 20
    private var phase = 0.0
    private var probePhase = 0.0
    private val step = 2.0 * PI * PROBE_HZ / sampleRate
    private var samples = 0
    private var accRe = 0.0
    private var accIm = 0.0
    private var consecutive = 0
    private var floor = -90f

    var returnDb = -90f
        private set
    var sustained = false
        private set
    var done = false
        private set

    fun reset() {
        phase = 0.0; probePhase = 0.0; samples = 0; accRe = 0.0; accIm = 0.0; consecutive = 0
        returnDb = -90f; sustained = false; done = false
    }

    /** Probe tone, low level so the player hears a brief blip, not a note. */
    fun probe(): Float {
        val value = (sin(probePhase) * 0.025).toFloat()
        probePhase += step
        if (probePhase > 2 * PI) probePhase -= 2 * PI
        return value
    }

    fun feed(left: Float, right: Float) {
        if (done) return
        val mono = (left + right) * 0.5f
        accRe += mono * cos(phase)
        accIm += mono * sin(phase)
        phase += step
        if (phase > 2 * PI) phase -= 2 * PI
        samples++
        if (samples < window) return
        val magnitude = sqrt(accRe * accRe + accIm * accIm) / samples * 2.0
        val db = if (magnitude <= 1e-9) -90f else (20 * kotlin.math.log10(magnitude)).toFloat()
        returnDb = maxOf(returnDb, db)
        val threshold = maxOf(floor + 10f, -52f)
        consecutive = if (db > threshold) consecutive + 1 else 0
        sustained = sustained || consecutive >= 3
        accRe = 0.0; accIm = 0.0; samples = 0
    }

    fun finish(noiseFloorDb: Float) {
        floor = noiseFloorDb.coerceIn(-90f, -20f)
        done = true
    }

    companion object {
        const val PROBE_HZ = 997.0
    }
}
