package dev.pianobasique.app

import dev.pianobasique.app.midi.MidiFramer
import org.junit.Assert.assertEquals
import org.junit.Test

class MidiFramerTest {
    private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }
    @Test fun chordsAndRunningStatus() {
        val notes = mutableListOf<List<Int>>()
        val framer = MidiFramer { notes.add(it.toList()) }
        val input = bytes(0x90, 60, 90, 64, 80, 67, 70, 0x80, 60, 0, 64, 0, 67, 0)
        framer.feed(input, 0, input.size)
        assertEquals(listOf(listOf(144,60,90),listOf(144,64,80),listOf(144,67,70),
            listOf(128,60,0),listOf(128,64,0),listOf(128,67,0)), notes)
    }
    @Test fun chunksWithActiveSensing() {
        val notes = mutableListOf<List<Int>>()
        val framer = MidiFramer { notes.add(it.toList()) }
        val a = bytes(0, 0x90, 21, 0xFE)
        val b = bytes(75, 108, 0xF8, 91, 0xB0, 64, 127)
        framer.feed(a, 1, 3)
        framer.feed(b, 0, b.size)
        assertEquals(listOf(listOf(144,21,75),listOf(144,108,91),listOf(176,64,127)), notes)
    }
    @Test fun systemMessagesAndProgramChange() {
        val notes = mutableListOf<List<Int>>()
        val framer = MidiFramer { notes.add(it.toList()) }
        val input = bytes(0xF0, 0x43, 0xFE, 1, 0xF7, 0xC0, 7, 8, 0xF2, 1, 2, 0x90, 60, 90)
        framer.feed(input, 0, input.size)
        assertEquals(listOf(listOf(192,7),listOf(192,8),listOf(144,60,90)), notes)
    }
    @Test fun all88KeysInOneChunk() {
        val notes = mutableListOf<List<Int>>()
        val framer = MidiFramer { notes.add(it.toList()) }
        val input = (listOf(0x90) + (21..108).flatMap { listOf(it, 80) }).map { it.toByte() }.toByteArray()
        framer.feed(input, 0, input.size)
        assertEquals((21..108).toList(), notes.map { it[1] })
    }
}
