package dev.pianobasique.app.audio

import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Port of `makeImpulse()` from master-live.js, the V22 reference reverb:
 * a low-passed noise tail with exponential decay, explicit energy normalisation, then four
 * early reflections per channel. Deterministic, so the Android and web engines can be compared
 * sample by sample.
 */
object ImpulseResponse {

    private val EARLY = floatArrayOf(
        35f, .26f,
        57f, .18f,
        89f, .13f,
        127f, .09f
    )

    fun build(sampleRate: Int, seconds: Float): Array<FloatArray> {
        val n = floor(sampleRate.toDouble() * seconds).toInt().coerceAtLeast(64)
        val channels = Array(2) { FloatArray(n) }
        val onset = floor(sampleRate * .025).toInt()
        for (ch in 0..1) {
            val data = channels[ch]
            var seed = 1234567 + ch * 937
            var lp = 0f
            for (i in onset until n) {
                // Math.imul + |0 in JavaScript is 32-bit wrapping multiplication.
                seed = seed * 1664525 + 1013904223
                lp = .58f * lp + .42f * (seed / 2147483648f)
                data[i] = lp * exp(-6.9 * i / n).toFloat()
            }
            var energy = 0.0
            for (value in data) energy += value.toDouble() * value
            val gain = .72 / sqrt(maxOf(energy, 1e-12))
            for (i in 0 until n) data[i] = (data[i] * gain).toFloat()
            var k = 0
            while (k < EARLY.size) {
                val ms = EARLY[k]
                val amp = EARLY[k + 1]
                val index = (sampleRate * (ms + ch * 11f) / 1000f).roundToInt()
                if (index < n) data[index] += amp * (if (ch == 0) 1f else .85f)
                k += 2
            }
        }
        return channels
    }
}
