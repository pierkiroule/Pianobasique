package dev.pianobasique.app.midi

import android.content.Context
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiInputPort
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Handler
import android.os.HandlerThread
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Android MIDI access. The web UI keeps its Yamaha logic (voice, channel, CC 74/67, Local
 * Control); only the transport changes, so no voice decision is made on this side.
 */
class MidiHub(context: Context, private val emit: (String) -> Unit) {

    private val manager: MidiManager? = context.getSystemService(MidiManager::class.java)
    private val worker = HandlerThread("piano-midi").apply { start() }
    private val handler = Handler(worker.looper)
    private var inputDevice: MidiDevice? = null
    private var outputDevice: MidiDevice? = null
    private var incoming: MidiOutputPort? = null
    private var outgoing: MidiInputPort? = null
    private var wantedInput = ""
    private var wantedOutput = ""

    val available: Boolean get() = manager != null

    init {
        manager?.registerDeviceCallback(
            object : MidiManager.DeviceCallback() {
                override fun onDeviceAdded(info: MidiDeviceInfo) = notifyDevices()
                override fun onDeviceRemoved(info: MidiDeviceInfo) = notifyDevices()
            },
            handler
        )
    }

    fun devicesJson(): String {
        val inputs = JSONArray()
        val outputs = JSONArray()
        for (info in manager?.devices.orEmpty()) {
            val name = label(info)
            if (info.inputPortCount > 0) {
                inputs.put(JSONObject().put("id", info.id.toString()).put("name", "$name · entrée"))
            }
            if (info.outputPortCount > 0) {
                outputs.put(JSONObject().put("id", info.id.toString()).put("name", "$name · sortie"))
            }
        }
        return JSONObject().put("inputs", inputs).put("outputs", outputs).toString()
    }

    fun open(inputId: String, outputId: String): String {
        val midiManager = manager ?: throw IllegalStateException("MIDI non disponible sur cet appareil.")
        closePorts()
        val inputInfo = midiManager.devices.firstOrNull { it.id.toString() == inputId && it.inputPortCount > 0 }
            ?: throw IllegalStateException("Entrée MIDI introuvable. Rebranche le câble USB.")
        val outputInfo = midiManager.devices.firstOrNull { it.id.toString() == outputId && it.outputPortCount > 0 }
        wantedInput = label(inputInfo)
        wantedOutput = outputInfo?.let { label(it) } ?: ""

        inputDevice = openDevice(midiManager, inputInfo)
        val receiver = object : MidiReceiver() {
            override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
                val data = IntArray(count) { msg[offset + it].toInt() and 0xFF }
                emit(
                    JSONObject()
                        .put("type", "midi")
                        .put("direction", "in")
                        .put("data", JSONArray(data.toList()))
                        .toString()
                )
            }
        }
        incoming = inputDevice?.openOutputPort(0)?.also { it.connect(receiver) }

        if (outputInfo != null) {
            outputDevice = openDevice(midiManager, outputInfo)
            outgoing = outputDevice?.openInputPort(0)
        }
        return JSONObject()
            .put("input", JSONObject().put("id", inputId).put("name", wantedInput))
            .put("output", JSONObject().put("id", outputId).put("name", wantedOutput))
            .toString()
    }

    private fun label(info: MidiDeviceInfo): String =
        info.properties.getString(MidiDeviceInfo.PROPERTY_NAME)
            ?: info.properties.getString(MidiDeviceInfo.PROPERTY_MANUFACTURER)
            ?: "Périphérique MIDI"

    private fun openDevice(midiManager: MidiManager, info: MidiDeviceInfo): MidiDevice? {
        val latch = CountDownLatch(1)
        var device: MidiDevice? = null
        var failure: String? = null
        midiManager.openDevice(info, { opened ->
            device = opened
            if (opened == null) failure = "Ouverture MIDI refusée par le système."
            latch.countDown()
        }, handler)
        if (!latch.await(2, TimeUnit.SECONDS)) failure = "Le piano n'a pas répondu à l'ouverture MIDI."
        failure?.let { throw IllegalStateException(it) }
        return device
    }

    /** `csv` is a raw message; `relativeMs` delays it (0 = immediately). */
    fun send(csv: String, relativeMs: Long) {
        val port = outgoing ?: throw IllegalStateException("Sortie MIDI du piano non ouverte.")
        val bytes = csv.split(',').mapNotNull { it.trim().toIntOrNull()?.toByte() }.toByteArray()
        if (bytes.isEmpty()) return
        val timestamp = if (relativeMs <= 0) 0L else System.nanoTime() + relativeMs * 1_000_000L
        port.send(bytes, 0, bytes.size, timestamp)
    }

    fun panic() {
        val port = outgoing ?: return
        for (channel in 0..15) {
            for (controller in intArrayOf(64, 66, 67, 123, 120)) {
                runCatching { port.send(byteArrayOf((176 + channel).toByte(), controller.toByte(), 0), 0, 3, 0L) }
            }
        }
    }

    fun closePorts() {
        runCatching { incoming?.close() }
        runCatching { outgoing?.close() }
        runCatching { inputDevice?.close() }
        runCatching { outputDevice?.close() }
        incoming = null
        outgoing = null
        inputDevice = null
        outputDevice = null
    }

    fun close() {
        panic()
        closePorts()
        worker.quitSafely()
    }

    private fun notifyDevices() {
        emit(JSONObject().put("type", "devices").put("midi", devicesJson()).toString())
        if (wantedInput.isNotEmpty() && incoming == null) {
            Thread({
                val input = manager?.devices?.firstOrNull { label(it) == wantedInput && it.inputPortCount > 0 }
                val output = manager?.devices?.firstOrNull { label(it) == wantedOutput && it.outputPortCount > 0 }
                if (input != null) {
                    runCatching { open(input.id.toString(), output?.id?.toString() ?: "") }
                }
                runCatching { emit(JSONObject().put("type", "devices").put("midi", devicesJson()).toString()) }
            }, "piano-midi-reopen").start()
        }
    }
}
