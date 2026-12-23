package dev.pianobasique.app

import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import dev.pianobasique.app.audio.Engine
import dev.pianobasique.app.midi.MidiHub
import org.json.JSONArray
import org.json.JSONObject

/**
 * The only surface the shared web UI talks to. Everything audio-critical (capture, DSP,
 * monitoring, routing) happens in Kotlin; the UI merely asks for state and shows it.
 */
class PianoBridge(
    private val context: Context,
    private val engine: Engine,
    private val midi: MidiHub,
    private val webView: WebView
) {

    @JavascriptInterface
    fun capabilities(): String = JSONObject()
        .put("native", true)
        .put("engine", "audiotrack-low-latency")
        .put("sampleRate", engine.sampleRate)
        .put("midi", midi.available)
        .put("version", BuildConfig.VERSION_NAME)
        .toString()

    @JavascriptInterface
    fun audioInputs(): String = devices(engine.inputs())

    @JavascriptInterface
    fun audioOutputs(): String = devices(engine.outputs())

    private fun devices(list: List<dev.pianobasique.app.audio.AudioDevice>): String {
        val array = JSONArray()
        for (device in list) {
            array.put(
                JSONObject()
                    .put("id", device.id.toString())
                    .put("label", device.label)
                    .put("usb", device.usb)
                    .put("yamaha", device.yamaha)
                    .put("microphone", device.microphone)
                    .put("channels", device.channels)
                    .put("sampleRate", device.sampleRate)
            )
        }
        return array.toString()
    }

    @JavascriptInterface
    fun midiDevices(): String = midi.devicesJson()

    @JavascriptInterface
    fun midiOpen(inputId: String, outputId: String): String = midi.open(inputId, outputId)

    @JavascriptInterface
    fun midiSend(csv: String, relativeMs: Double) = midi.send(csv, relativeMs.toLong())

    @JavascriptInterface
    fun midiPanic() = midi.panic()

    @JavascriptInterface
    fun midiClear() = midi.clear()

    @JavascriptInterface
    fun start(inputId: String, outputId: String): String {
        val info = engine.start(inputId.toIntOrNull() ?: -1, outputId.toIntOrNull() ?: -1)
        return JSONObject()
            .put("input", info.input.label)
            .put("output", info.output?.label ?: "")
            .put("rate", info.sampleRate)
            .put("frames", info.bufferFrames)
            .put("latency", info.latencyMs.toDouble())
            .toString()
    }

    @JavascriptInterface
    fun stop() = engine.stop()

    @JavascriptInterface
    fun close() = engine.close()

    @JavascriptInterface
    fun setParams(json: String) = engine.setParams(json)

    @JavascriptInterface
    fun setAmbience(kind: String, level: Double) = engine.setAmbience(kind, level.toFloat())

    @JavascriptInterface
    fun note(csv: String) {
        val data = csv.split(',').mapNotNull { it.trim().toIntOrNull() }.toIntArray()
        if (data.isNotEmpty()) engine.note(data)
    }

    @JavascriptInterface
    fun mute() = engine.mute()

    @JavascriptInterface
    fun scan(): Boolean = engine.scan()

    @JavascriptInterface
    fun scanState(): String = JSONObject()
        .put("done", engine.scanDone)
        .put("sustained", engine.scanSustained)
        .put("returnDb", engine.scanReturnDb.toDouble())
        .put("rate", engine.sampleRate)
        .toString()

    @JavascriptInterface
    fun freshSignal(timeoutMs: Int): Boolean = engine.awaitFreshSignal(timeoutMs.toLong())

    @JavascriptInterface
    fun enable(): Boolean = engine.enable()

    @JavascriptInterface
    fun meter(): String = engine.meterJson()

    @JavascriptInterface
    fun startRecording(): Boolean = engine.startRecording()

    @JavascriptInterface
    fun stopRecording(): String = engine.stopRecording().orEmpty()

    @JavascriptInterface
    fun startCapture(maxMillis: Int): Boolean = engine.startCapture(maxMillis.toLong())

    @JavascriptInterface
    fun stopCapture(): String = engine.stopRecording().orEmpty()

    @JavascriptInterface
    fun state(): String = JSONObject()
        .put("running", engine.isRunning)
        .put("enabled", engine.isEnabled)
        .put("input", engine.inputLabel)
        .put("output", engine.outputLabel)
        .put("rate", engine.sampleRate)
        .toString()

    @JavascriptInterface
    fun permission(): Boolean = Permission.hasAudio(context)
}
