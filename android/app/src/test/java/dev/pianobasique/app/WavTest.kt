package dev.pianobasique.app

import dev.pianobasique.app.audio.WavWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

class WavTest {

    @Test
    fun `float wav keeps its header and sample count`() {
        val file = File.createTempFile("prise", ".wav")
        file.deleteOnExit()
        WavWriter(file, 48_000, 2).use { writer ->
            val block = FloatArray(512) { index -> if (index % 2 == 0) 0.5f else -0.5f }
            repeat(4) { writer.write(block, block.size) }
        }
        val bytes = file.readBytes()
        val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals("RIFF", String(bytes, 0, 4))
        assertEquals("WAVE", String(bytes, 8, 4))
        assertEquals(48_000, buffer.getInt(24))
        assertEquals(2, buffer.getShort(22).toInt())
        assertEquals(3, buffer.getShort(20).toInt(), )
        assertEquals(4 * 512 * 4, buffer.getInt(40))
        assertTrue("données présentes", bytes.size > 44)
    }
}
