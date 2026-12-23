package dev.pianobasique.app.audio

import org.json.JSONObject

/**
 * Mirror of `acousticParams()` in macros.js. The web UI sends the same JSON object it
 * feeds to WebAudio, so both editions share one acoustic definition.
 */
object Macros {

    data class Params(
        val intensity: Float = 1f,
        val cutoff: Float = 15_000f,
        val wetCut: Float = 9_000f,
        val lowShelfDb: Float = 2f,
        val presenceDb: Float = 0f,
        val airDb: Float = 0f,
        val wet: Float = 0.2f,
        val seconds: Float = 1.8f,
        val room: Float = 0.7f,
        val width: Float = 1.1f,
        val releaseGain: Float = 0f,
        val pedalGain: Float = 0f,
        val felt: Float = 0f,
        val fxLevel: Float = 1f,
        val delayMix: Float = 0f,
        val delayTime: Float = 0.5f
    ) {
        /** Wet bus level; the dry signal is never re-injected, exactly like the PWA. */
        val wetGain: Float get() = (wet * fxLevel).coerceIn(0f, 1f)

        companion object {
            fun fromJson(raw: String?): Params {
                if (raw.isNullOrBlank()) return Params()
                return try {
                    fromJson(JSONObject(raw))
                } catch (_: Exception) {
                    Params()
                }
            }

            fun fromJson(json: JSONObject): Params {
                val matter = json.optJSONObject("matter")
                val macros = json.optJSONObject("macros")
                return Params(
                    intensity = json.num("intensity", 1f).coerceIn(0f, 1f),
                    cutoff = json.num("cutoff", 15_000f).coerceIn(500f, 20_000f),
                    wetCut = json.num("wetCut", 9_000f).coerceIn(500f, 20_000f),
                    lowShelfDb = json.num("lowShelf", 2f).coerceIn(-12f, 12f),
                    presenceDb = json.num("presence", 0f).coerceIn(-12f, 12f),
                    airDb = json.num("air", 0f).coerceIn(-12f, 12f),
                    wet = json.num("wet", 0.2f).coerceIn(0f, 0.85f),
                    seconds = json.num("seconds", 1.8f).coerceIn(0.4f, 6f),
                    room = json.num("room", 0.7f).coerceIn(0f, 1f),
                    width = json.num("width", 1.1f).coerceIn(0.5f, 1.6f),
                    releaseGain = matter?.num("release", 0f)?.coerceIn(0f, 0.5f) ?: 0f,
                    pedalGain = matter?.num("pedal", 0f)?.coerceIn(0f, 0.5f) ?: 0f,
                    felt = macros?.num("felt", 0f)?.coerceIn(0f, 1f)
                        ?: json.num("feltShape", 0f).coerceIn(0f, 1f),
                    fxLevel = json.num("fxLevel", 1f).coerceIn(0f, 1f),
                    delayMix = json.num("delayMix", 0f).coerceIn(0f, 0.6f),
                    delayTime = json.num("delayTime", 0.5f).coerceIn(0.05f, 2f)
                )
            }

            private fun JSONObject.num(key: String, fallback: Float): Float {
                val value = optDouble(key, fallback.toDouble()).toFloat()
                return if (value.isFinite()) value else fallback
            }
        }
    }
}
