package dev.pianobasique.app.midi

/**
 * Android MIDI receivers deliver arbitrary byte chunks, not necessarily whole messages.
 * Keep channel running status across chunks and ignore system/SysEx bytes without
 * consuming the neighbouring notes. Real-time bytes may occur anywhere.
 */
class MidiFramer(private val emit: (IntArray) -> Unit) {
    private var runningStatus = 0
    private var status = 0
    private var required = 0
    private var count = 0
    private var inSysex = false
    private val payload = IntArray(2)

    fun reset() {
        runningStatus = 0; status = 0; required = 0; count = 0; inSysex = false
    }

    private fun begin(value: Int, length: Int) {
        status = value; required = length; count = 0
    }

    fun feed(bytes: ByteArray, offset: Int, length: Int) {
        for (index in offset until offset + length) {
            val value = bytes[index].toInt() and 0xFF
            if (value >= 0xF8) continue // realtime: never interrupts another message
            if (value >= 0x80) {
                if (value < 0xF0) {
                    inSysex = false
                    runningStatus = value
                    begin(value, if ((value and 0xF0) in 0xC0..0xD0) 1 else 2)
                } else {
                    runningStatus = 0
                    inSysex = value == 0xF0
                    begin(value, when (value) { 0xF1, 0xF3 -> 1; 0xF2 -> 2; else -> 0 })
                }
                continue
            }
            if (inSysex || required == 0) continue
            payload[count++] = value
            if (count != required) continue
            if (status in 0x80..0xEF) {
                val message = if (required == 1) intArrayOf(status, payload[0])
                    else intArrayOf(status, payload[0], payload[1])
                emit(message)
            }
            if (runningStatus != 0) {
                begin(runningStatus, if ((runningStatus and 0xF0) in 0xC0..0xD0) 1 else 2)
            } else {
                begin(0, 0)
            }
        }
    }
}
