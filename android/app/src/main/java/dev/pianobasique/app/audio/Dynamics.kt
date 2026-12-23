package dev.pianobasique.app.audio

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * Exact ports of the V22 gain-staging rules from spatial.js and matter.js. Keeping them as pure
 * functions is what lets the Android build be compared numerically with the published PWA.
 */
object Dynamics {

    fun widthOf(width: Float?): Float = max(1f, min(1.25f, width ?: 1f))

    fun adaptiveWet(amount: Float, density: Int, level: Float, live: Boolean): Float {
        val a = amount.coerceIn(0f, 1f)
        val d = max(0, density)
        return a * (if (live) 1.15f else 1f) / (1f + d * .032f + max(0f, level) * 2f)
    }

    data class FxLevels(val wet: Float, val delay: Float)

    fun fxLevels(p: Macros.Params, density: Int = 0, level: Float = 0f, live: Boolean = false): FxLevels {
        val mix = (p.fxLevel).coerceIn(0f, 1f)
        val intensity = p.intensity.coerceIn(0f, 1f)
        val wet = if (intensity == 0f) 0f else min(.85f, adaptiveWet(p.wet, density, level, live) * mix * 1.65f)
        val delay = min(.8f, p.delayMix.coerceIn(0f, 1f) * intensity * mix * .95f / (1f + density * .02f + level * 2f))
        return FxLevels(wet, delay)
    }

    fun ambienceGain(level: Float, density: Int, rms: Float): Float {
        val amount = level.coerceIn(0f, 1f)
        val duck = max(.5f, 1f / (1f + .07f * max(0, density) + 3f * max(0f, rms)))
        return .72f * amount.pow(1.15f) * duck
    }

    /** virtualMics: a=e=(1+w)/2, b=d=(1-w)/2 on the stereo convolver output. */
    fun micDirect(width: Float): Float = (1f + width) / 2f

    fun micCross(width: Float): Float = (1f - width) / 2f

    /** StereoPanner equal-power law used by the sampled mechanics. */
    fun panGains(pan: Float): FloatArray {
        val value = pan.coerceIn(-1f, 1f)
        val angle = (value + 1f) * (Math.PI.toFloat() / 4f)
        return floatArrayOf(kotlin.math.cos(angle), kotlin.math.sin(angle))
    }

    val DELAY_TAP_LEVELS = floatArrayOf(.62f, .29f, .13f)
    const val DELAY_HP = 180f
    const val DELAY_LP = 4200f
    const val AMBIENCE_HP = 115f
    const val AMBIENCE_LP = 6800f
    const val WET_HP = 100f
    const val BASS_FREQ = 180f
    const val BASS_SCALE = .7f
    const val AIR_FREQ = 6500f
    const val AIR_SCALE = .6f
    const val MATTER_PEAK_FREQ = 240f
    const val MATTER_PEAK_GAIN = -2.5f
    const val MATTER_LP = 3800f
    const val MATTER_HP_RELEASE = 130f
    const val MATTER_HP_PEDAL = 105f

    fun matterGains(p: Macros.Params): FloatArray =
        floatArrayOf(p.releaseGain.coerceIn(0f, .12f), p.pedalGain.coerceIn(0f, .09f))

    fun releaseSample(note: Int): String = if (note < 40) "rel28" else if (note < 64) "rel52" else "rel76"

    fun matterAmplitude(gain: Float, velocity: Int): Float = gain * (.35f + .65f * velocity / 127f)
}
