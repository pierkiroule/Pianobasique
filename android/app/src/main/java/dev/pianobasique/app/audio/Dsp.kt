package dev.pianobasique.app.audio

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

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


    fun highPass(sr: Float, freq: Float, q: Float = 0.707f) {
        val w = (2.0 * PI * (freq.coerceIn(20f, sr * 0.45f) / sr)).toFloat()
        val alpha = sin(w) / (2 * q)
        val cs = cos(w)
        val a0 = 1 + alpha
        b0 = (1 + cs) / 2 / a0
        b1 = -(1 + cs) / a0
        b2 = b0
        a1 = -2 * cs / a0
        a2 = (1 - alpha) / a0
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

    fun readLinear(delay: Float): Float {
        val d = delay.coerceIn(1f, buffer.size - 2f)
        val whole = d.toInt()
        val fraction = d - whole
        val mask = buffer.size - 1
        val a = buffer[(index - whole) and mask]
        val b = buffer[(index - whole - 1) and mask]
        return a * (1f - fraction) + b * fraction
    }

    fun reset() = buffer.fill(0f)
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

/** One-pole parameter ramp; `next()` is allocation free and called per block. */
class Smoothed(value: Float, private val rate: Int, seconds: Float) {
    private var coefficient = 1f - exp(-1f / (seconds * rate)).toFloat()
    var current = value
    var target = value

    fun timeConstant(seconds: Float) {
        coefficient = 1f - exp(-1f / (seconds * rate)).toFloat()
    }

    fun next(): Float {
        current += (target - current) * coefficient
        return current
    }

    fun reset(value: Float) {
        current = value
        target = value
    }
}

fun qFromDb(db: Float): Float = 10f.pow(db / 20f)

/**
 * V22 output stage: a DynamicsCompressor follow-up (threshold -9 dB, ratio 8, knee 6 dB,
 * 3 ms attack, 150 ms release) then the soft ceiling curve the PWA applies (linear to .78,
 * tanh knee, clamped at .908 for full-scale input).
 */
class V22Limiter(sampleRate: Int) {
    private val attack = 1f - exp(-1f / (.003f * sampleRate)).toFloat()
    private val release = 1f - exp(-1f / (.15f * sampleRate)).toFloat()
    private var envelope = 0f
    private var gain = 1f

    private val threshold = 10f.pow(-9f / 20f)
    private val knee = 6f
    private val ratio = 8f

    fun process(l: Float, r: Float): FloatArray {
        val peak = max(abs(l), abs(r))
        val coefficient = if (peak > envelope) attack else release
        envelope += (peak - envelope) * coefficient
        gain = if (envelope <= 1e-6f) 1f else staticGainDb(envelope)
        OUT[0] = ceiling(l * gain)
        OUT[1] = ceiling(r * gain)
        return OUT
    }

    /** Linear gain that the V22 compressor applies to a given input peak. */
    fun staticGainDb(peak: Float): Float {
        val db = 20f * log10(peak.coerceAtLeast(1e-9f))
        val over = db - 20f * log10(threshold)
        val reduction = when {
            over <= -knee / 2f -> 0f
            over >= knee / 2f -> over * (1f - 1f / ratio)
            else -> {
                val x = over + knee / 2f
                x * x / (2f * knee) * (1f - 1f / ratio)
            }
        }
        return 10f.pow(-reduction / 20f)
    }

    private fun ceiling(value: Float): Float {
        val magnitude = abs(value)
        val shaped = if (magnitude <= .78f) magnitude else .78f + .14f * tanh((magnitude - .78f) / .14f)
        return if (value < 0f) -shaped else shaped
    }

    fun reset() {
        envelope = 0f
        gain = 1f
    }

    private companion object {
        val OUT = FloatArray(2)
    }
}

/**
 * Ambience bed with the V22 rules: generated noise shaped like `makeAmbiencePreset`, normalised
 * to the same RMS target, then the hp 115 / lp 6800 bus and the ducking gain.
 */
class Ambience(sampleRate: Int) {
    private val rate = sampleRate
    private val size = sampleRate * 4
    private val rainLeft = FloatArray(size)
    private val rainRight = FloatArray(size)
    private val vinylLeft = FloatArray(size)
    private val vinylRight = FloatArray(size)
    private var position = 0
    var kind = "off"
        private set
    var level = 0f
        private set
    private var gain = 0f
    private val busLeft = Biquad().apply { highPass(rate.toFloat(), Dynamics.AMBIENCE_HP, qFromDb(1f)) }
    private val busRight = Biquad().apply { highPass(rate.toFloat(), Dynamics.AMBIENCE_HP, qFromDb(1f)) }
    private val lowLeft = Biquad().apply { lowPass(rate.toFloat(), Dynamics.AMBIENCE_LP, qFromDb(1f)) }
    private val lowRight = Biquad().apply { lowPass(rate.toFloat(), Dynamics.AMBIENCE_LP, qFromDb(1f)) }

    init {
        generate(rainLeft, 10571, .12f, vinyl = false)
        generate(rainRight, 18433, .12f, vinyl = false)
        generate(vinylLeft, 44381, .065f, vinyl = true)
        generate(vinylRight, 52711, .065f, vinyl = true)
    }

    private fun generate(buffer: FloatArray, seed0: Int, targetRms: Float, vinyl: Boolean) {
        var seed = seed0
        var slow = 0f
        var mid = 0f
        var previous = 0f
        var peak = 0f
        for (i in buffer.indices) {
            seed = seed * 1664525 + 1013904223
            val white = seed / 2147483648f
            slow = .992f * slow + .008f * white
            mid = .77f * mid + .23f * white
            val wash = mid - slow
            val motion = .9f + .1f * sin(2.0 * PI * i / (rate * 7.1)).toFloat()
            buffer[i] = if (!vinyl) (wash * .50f + (white - mid) * .045f) * motion else wash * .16f + (white - previous) * .015f
            previous = white
            peak = max(peak, abs(buffer[i]))
        }
        if (vinyl) {
            var t = 1.2
            val length = (.018f * rate).toInt()
            while (t < buffer.size.toFloat() / rate - .5f) {
                val at = (t * rate).toInt()
                for (i in 0 until length) {
                    if (at + i >= buffer.size) break
                    val envelope = sin(Math.PI * i / length).toFloat()
                    seed = seed * 1664525 + 1013904223
                    buffer[at + i] += seed / 2147483648f * envelope * envelope * .13f
                    peak = max(peak, abs(buffer[at + i]))
                }
                seed = seed * 1664525 + 1013904223
                t += 2.5f + abs(seed / 2147483648f) * 3f
            }
        }
        // makeLoop: remove DC, seam the loop, then normalise to the same RMS target.
        var mean = 0.0
        for (value in buffer) mean += value
        mean /= buffer.size
        for (i in buffer.indices) buffer[i] -= mean.toFloat()
        val fade = minOf((.25f * rate).toInt(), buffer.size / 4)
        for (i in 0 until fade) {
            val mix = i.toFloat() / fade
            buffer[i] = buffer[buffer.size - fade + i] * (1 - mix) + buffer[i] * mix
        }
        var energy = 0.0
        for (i in 0 until buffer.size - fade) energy += buffer[i].toDouble() * buffer[i]
        val rms = kotlin.math.sqrt(energy / (buffer.size - fade)).toFloat()
        val scale = minOf(8f, .58f / peak.coerceAtLeast(1e-6f), targetRms / rms.coerceAtLeast(1e-9f))
        for (i in buffer.indices) buffer[i] *= scale
    }

    fun set(kind: String, level: Float) {
        this.kind = kind
        this.level = level.coerceIn(0f, 1f)
    }

    fun adapt(density: Int, rms: Float) {
        gain = if (kind == "off" || kind == "none" || kind.isEmpty()) 0f else Dynamics.ambienceGain(level, density, rms)
    }

    /** Ambience never enters the anti-feedback gate: output only, exactly like the PWA. */
    fun process(): FloatArray {
        if (gain <= 1e-5f) return SILENCE
        val vinyl = kind == "vinyl"
        val sourceL = if (vinyl) vinylLeft else rainLeft
        val sourceR = if (vinyl) vinylRight else rainRight
        OUT[0] = busLeft.process(lowLeft.process(sourceL[position]) * gain)
        OUT[1] = busRight.process(lowRight.process(sourceR[position]) * gain)
        position++
        if (position >= size) position = 0
        return OUT
    }

    fun reset() {
        position = 0
        busLeft.reset(); busRight.reset(); lowLeft.reset(); lowRight.reset()
    }

    private companion object {
        val SILENCE = FloatArray(2)
        val OUT = FloatArray(2)
    }
}
