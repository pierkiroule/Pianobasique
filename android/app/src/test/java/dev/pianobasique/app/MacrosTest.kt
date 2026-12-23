package dev.pianobasique.app

import dev.pianobasique.app.audio.Macros
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MacrosTest {

    @Test
    fun `neutral macros stay silent on the wet bus`() {
        val params = Macros.Params.fromJson("""{"wet":0.0,"fxLevel":1}""")
        assertEquals(0f, params.wetGain, 0.0001f)
    }

    @Test
    fun `intensity scales the wet bus`() {
        val full = Macros.Params.fromJson("""{"wet":0.4,"fxLevel":1}""")
        val half = Macros.Params.fromJson("""{"wet":0.4,"fxLevel":0.5}""")
        assertTrue(full.wetGain > half.wetGain)
        assertEquals(0.2f, half.wetGain, 0.0001f)
    }

    @Test
    fun `out of range values are clamped`() {
        val params = Macros.Params.fromJson("""{"wet":9,"seconds":99,"width":9,"fxLevel":4,"cutoff":1}""")
        assertEquals(0.85f, params.wet, 0.0001f)
        assertEquals(6f, params.seconds, 0.0001f)
        assertEquals(1.6f, params.width, 0.0001f)
        assertEquals(0.85f, params.wetGain, 0.0001f)
        assertEquals(500f, params.cutoff, 0.0001f)
    }

    @Test
    fun `mechanics gains come from the matter object`() {
        val params = Macros.Params.fromJson("""{"matter":{"release":0.12,"pedal":0.09},"intensity":1}""")
        assertEquals(0.12f, params.releaseGain, 0.0001f)
        assertEquals(0.09f, params.pedalGain, 0.0001f)
    }

    @Test
    fun `broken payload never throws`() {
        val params = Macros.Params.fromJson("{pas du json")
        assertEquals(1f, params.intensity, 0.0001f)
        assertEquals(15_000f, params.cutoff, 0.0001f)
    }
}
