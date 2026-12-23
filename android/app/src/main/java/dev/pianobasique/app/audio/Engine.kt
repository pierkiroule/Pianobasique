package dev.pianobasique.app.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Process
import android.os.SystemClock
import java.io.File
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sqrt

class EngineException(message: String) : Exception(message)

data class StartInfo(
    val input: AudioDevice,
    val output: AudioDevice?,
    val sampleRate: Int,
    val bufferFrames: Int,
    val latencyMs: Float
)

/** Interleaved single-producer / single-consumer ring, sized for a few hundred ms. */
class FloatRing(capacity: Int) {
    private val buffer = FloatArray(Integer.highestOneBit(max(capacity, 1024) * 2 - 1))
    private val mask = buffer.size - 1
    @Volatile private var writeIndex = 0
    @Volatile private var readIndex = 0

    fun write(source: FloatArray, count: Int) {
        val index = writeIndex
        if (index - readIndex + count > mask) return
        for (i in 0 until count) buffer[(index + i) and mask] = source[i]
        writeIndex = index + count
    }

    fun read(target: FloatArray, count: Int): Int {
        val available = writeIndex - readIndex
        val take = minOf(count, available)
        for (i in 0 until take) target[i] = buffer[(readIndex + i) and mask]
        readIndex += take
        for (i in take until count) target[i] = 0f
        return take
    }

    fun clear() {
        readIndex = writeIndex
    }
}

class Engine(private val context: Context, private val emit: (String) -> Unit) {

    private val bank = SampleBank(context)
    @Volatile private var matter: Matter? = null
    private var chain: LiveChain? = null
    private var adaptThread: Thread? = null
    @Volatile private var noteTimes = LongArray(64)
    @Volatile private var noteCount = 0
    @Volatile private var lastStatsAt = 0L
    private val irLock = Any()
    private var record: AudioRecord? = null
    private var track: AudioTrack? = null
    private var captureThread: Thread? = null
    private var renderThread: Thread? = null
    private val ring = FloatRing(4096)

    @Volatile private var running = false
    @Volatile private var desiredInput: AudioDevice? = null
    @Volatile private var desiredOutput: AudioDevice? = null
    @Volatile private var recorder: WavWriter? = null
    @Volatile private var captureFile: File? = null
    @Volatile private var captureTimer: Thread? = null
    @Volatile private var pendingParams: Macros.Params? = null
    @Volatile private var scanRunning = false

    @Volatile var sampleRate = 48_000
        private set
    @Volatile var inputLabel = ""
        private set
    @Volatile var outputLabel = ""
        private set
    @Volatile var rmsDb = -90f
        private set
    @Volatile var peakDb = -90f
        private set
    @Volatile var outRmsDb = -90f
        private set
    @Volatile var scanDone = false
        private set
    @Volatile var scanSustained = false
        private set
    @Volatile var scanReturnDb = -90f
        private set
    @Volatile var freshSignal = false
        private set

    val isRunning: Boolean get() = running
    val isEnabled: Boolean get() = chain?.enabled == true

    init {
        AudioDevices.watch(context) { onDevicesChanged() }
    }

    fun inputs(): List<AudioDevice> = AudioDevices.inputs(context)
    fun outputs(): List<AudioDevice> = AudioDevices.outputs(context)

    @Synchronized fun start(inputId: Int, outputId: Int): StartInfo {
        val input = inputs().firstOrNull { it.id == inputId }
            ?: throw EngineException("Entrée audio choisie introuvable. Rebranche le câble USB du piano.")
        if (!AudioDevices.isPianoCapture(input)) {
            throw EngineException("Cette entrée n'est pas une entrée USB de piano. Le microphone interne reste exclu.")
        }
        val availableOutputs = outputs()
        val output = if (outputId >= 0) availableOutputs.firstOrNull { it.id == outputId }
            else availableOutputs.filter { it.usb && it.yamaha }.singleOrNull()
                ?: availableOutputs.filter { it.usb }.singleOrNull()
        if (output == null) throw EngineException("Choisis explicitement une sortie audio USB du piano.")
        stopInternal(keepDesired = true)
        desiredInput = input
        desiredOutput = output
        inputLabel = input.label

        val minRecord = AudioRecord.getMinBufferSize(
            48_000, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_FLOAT
        )
        if (minRecord <= 0) throw EngineException("Ce téléphone refuse la capture stéréo 48 kHz.")
        val bufferBytes = max(minRecord * 2, 4_096)
        var audioRecord: AudioRecord? = null
        for (source in intArrayOf(MediaRecorder.AudioSource.UNPROCESSED, MediaRecorder.AudioSource.DEFAULT)) {
            val candidate = buildRecord(source, bufferBytes)
            if (candidate.state == AudioRecord.STATE_INITIALIZED) {
                audioRecord = candidate
                break
            }
            candidate.release()
        }
        val capture = audioRecord ?: throw EngineException("Capture audio impossible : le piano est-il allumé ?")

        record = capture
        try {
        capture.startRecording()
        if (capture.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            throw EngineException("La capture USB n'a pas démarré. Vérifie le câble USB et le volume du piano.")
        }
        repeat(30) { if (capture.routedDevice == null) SystemClock.sleep(20) }
        val routed = capture.routedDevice
        if (routed?.id != inputId) {
            throw EngineException("Routage audio différent de l'entrée demandée : aucun basculement silencieux.")
        }
        record = capture
        sampleRate = capture.sampleRate
        val frames = max(capture.bufferSizeInFrames / 2, 128)
        val layer = Matter(bank, sampleRate).also { it.preload() }
        matter = layer
        val live = LiveChain(sampleRate, layer)
        chain = live
        val initial = pendingParams ?: Macros.Params()
        live.configure(initial)
        rebuildImpulse(live, initial.seconds)

        val minTrack = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_FLOAT)
        if (minTrack <= 0) throw EngineException("Sortie PCM stéréo indisponible.")
        val audioTrack = buildTrack(output, max(minTrack, 4096))
        track = audioTrack
        if (audioTrack.state != AudioTrack.STATE_INITIALIZED) throw EngineException("Sortie audio non initialisée.")
        audioTrack.play()
        audioTrack.write(FloatArray(512), 0, 512, AudioTrack.WRITE_NON_BLOCKING)
        repeat(30) { if (audioTrack.routedDevice == null) SystemClock.sleep(20) }
        if (audioTrack.routedDevice?.id != output.id) throw EngineException("Sortie audio demandée non confirmée par Android.")
        val outInfo = output
        outputLabel = output.label
        rmsDb = -90f; peakDb = -90f; outRmsDb = -90f
        scanDone = false; scanSustained = false; scanReturnDb = -90f; freshSignal = false
        running = true

        captureThread = Thread({ captureLoop(capture) }, "piano-capture").apply {
            priority = Thread.MAX_PRIORITY
            start()
        }
        renderThread = Thread({ renderLoop() }, "piano-render").apply {
            priority = Thread.MAX_PRIORITY
            start()
        }
        adaptThread = Thread({ adaptLoop(live) }, "piano-adapt").apply { start() }
        return StartInfo(input, outInfo, sampleRate, frames, (capture.bufferSizeInFrames + audioTrack.bufferSizeInFrames) * 1000f / sampleRate)
        } catch (error: Exception) {
            stopInternal()
            throw error
        }
    }

    private fun buildRecord(source: Int, bufferBytes: Int): AudioRecord {
        val format = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
            .setSampleRate(48_000)
            .setChannelMask(AudioFormat.CHANNEL_IN_STEREO)
            .build()
        val capture = AudioRecord.Builder()
            .setAudioSource(source)
            .setAudioFormat(format)
            .setBufferSizeInBytes(bufferBytes)
            .build()
        val wanted = desiredInput
        val manager = context.getSystemService(AudioManager::class.java)
        val info = wanted?.let { device ->
            manager?.getDevices(AudioManager.GET_DEVICES_INPUTS)?.firstOrNull { it.id == device.id }
        }
        info?.let { capture.setPreferredDevice(it) }
        return capture
    }

    private fun buildTrack(output: AudioDevice?, bufferBytes: Int): AudioTrack {
        val format = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
            .setSampleRate(48_000)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build()
        val audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            .setAudioFormat(format)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(bufferBytes)
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
            .build()
        if (output != null && audioTrack.state == AudioTrack.STATE_INITIALIZED) {
            val manager = context.getSystemService(AudioManager::class.java)
            val info = manager?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)?.firstOrNull { it.id == output.id }
            info?.let { audioTrack.setPreferredDevice(it) }
        }
        return audioTrack
    }

    private fun captureLoop(capture: AudioRecord) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val block = FloatArray(512)
        while (running) {
            val read = capture.read(block, 0, block.size, AudioRecord.READ_BLOCKING)
            if (read <= 0) {
                if (read == AudioRecord.ERROR_DEAD_OBJECT) {
                    emit("""{"type":"device","state":"lost","message":"Entrée USB interrompue."}""")
                    break
                }
                continue
            }
            if (!running || capture.routedDevice?.id != desiredInput?.id) { routeLost(); break }
            var sum = 0.0
            var peak = 0f
            for (i in 0 until read) {
                val value = block[i]
                sum += value * value
                if (abs(value) > peak) peak = abs(value)
            }
            val rms = sqrt(sum / read).toFloat()
            val db = if (rms <= 1e-7f) -90f else (20 * log10(rms.toDouble())).toFloat()
            rmsDb = rmsDb * 0.6f + db * 0.4f
            peakDb = if (peak <= 1e-7f) -90f else (20 * log10(peak.toDouble())).toFloat()
            if (scanDone) freshSignal = true
            recorder?.write(block, read)
            ring.write(block, read)
        }
        running = false
    }

    private fun renderLoop() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val input = FloatArray(512)
        val output = FloatArray(512)
        while (running) {
            if (record?.routedDevice?.id != desiredInput?.id || track?.routedDevice?.id != desiredOutput?.id) { routeLost(); break }
            val frames = ring.read(input, input.size) / 2
            if (frames <= 0) {
                Thread.sleep(2)
                continue
            }
            val live = chain
            live?.drain()
            lastStatsAt = SystemClock.elapsedRealtime()
            var sum = 0.0
            for (frame in 0 until frames) {
                val processed = live?.process(input[frame * 2], input[frame * 2 + 1]) ?: ZERO
                output[frame * 2] = processed[0]
                output[frame * 2 + 1] = processed[1]
                sum += processed[0] * processed[0] + processed[1] * processed[1]
            }
            val rms = sqrt(sum / (frames * 2)).toFloat()
            outRmsDb = if (rms <= 1e-7f) -90f else (20 * log10(rms.toDouble())).toFloat()
            if (!running) break
            val written = track?.write(output, 0, frames * 2, AudioTrack.WRITE_BLOCKING) ?: -1
            if (written < 0) { routeLost(); break }
        }
    }

    private fun routeLost() {
        if (!running) return
        running = false
        chain?.enabled = false
        runCatching { track?.pause(); track?.flush() }
        emit("""{"type":"device","state":"lost","message":"Routage USB interrompu. Reconnecte le piano puis relance la capture."}""")
    }

    @Synchronized fun stopInternal(keepDesired: Boolean = false) {
        running = false
        chain?.enabled = false
        runCatching { record?.stop() }
        runCatching { track?.pause(); track?.flush() }
        captureThread?.let { runCatching { it.join(400) } }
        renderThread?.let { runCatching { it.join(400) } }
        adaptThread?.let { runCatching { it.join(400) } }
        captureThread = null
        renderThread = null
        adaptThread = null
        runCatching { record?.stop() }
        runCatching { record?.release() }
        runCatching { track?.stop() }
        runCatching { track?.release() }
        record = null
        track = null
        ring.clear()
        chain?.let {
            it.enabled = false
            it.reset()
        }
        chain = null
        finishRecordingInternal()
        if (!keepDesired) {
            desiredInput = null
            desiredOutput = null
            inputLabel = ""
            outputLabel = ""
        }
        rmsDb = -90f; peakDb = -90f; outRmsDb = -90f
    }

    fun stop() = stopInternal(keepDesired = false)

    fun close() {
        stopInternal(keepDesired = false)
        captureTimer?.interrupt()
        captureTimer = null
        runCatching { matter?.reset() }
    }

    fun setParams(json: String) {
        val next = Macros.Params.fromJson(json)
        pendingParams = next
        val live = chain ?: return
        live.configure(next)
        if (live.needsImpulse(next.seconds)) rebuildImpulse(live, next.seconds)
    }

    /** The impulse response is built off the audio thread, then swapped in. */
    private fun rebuildImpulse(live: LiveChain, seconds: Float) {
        Thread({
            synchronized(irLock) {
                if (!live.needsImpulse(seconds)) return@synchronized
                val channels = ImpulseResponse.build(sampleRate, seconds)
                live.installImpulse(channels, seconds)
            }
        }, "piano-ir").start()
    }

    /** 200 ms adaptation loop: note density and input level drive the V22 gain staging. */
    private fun adaptLoop(live: LiveChain) {
        while (running) {
            try {
                Thread.sleep(200)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return
            }
            if (!running) return
            val now = SystemClock.elapsedRealtime()
            val level = if (rmsDb <= -89f) 0f else 10.0.pow(rmsDb / 20.0).toFloat()
            live.adapt(recentNotes(now), level)
            if (live.enabled && now - lastStatsAt > 500) {
                live.mute()
                emit("{\"type\":\"audio\",\"state\":\"stale\",\"message\":\"Analyse audio interrompue. Retour coupe.\"}")
            }
        }
    }

    private fun recentNotes(now: Long): Int {
        var count = 0
        val times = noteTimes
        val size = minOf(noteCount, times.size)
        for (i in 0 until size) if (now - times[i] < 1_800) count++
        return count
    }

    fun setAmbience(kind: String, level: Float) {
        chain?.ambience?.set(kind, level)
    }

    fun note(d: IntArray) {
        if (d.size >= 3 && (d[0] and 0xF0) == 0x90 && d[2] > 0) {
            noteTimes[noteCount % noteTimes.size] = SystemClock.elapsedRealtime()
            noteCount = (noteCount + 1) and Int.MAX_VALUE
        }
        matter?.note(d)
    }

    fun mute() = chain?.mute()

    fun scan(): Boolean {
        val live = chain ?: throw EngineException("Capture USB non démarrée.")
        if (!running || scanRunning) return false
        live.enabled = false
        scanRunning = true
        scanDone = false
        scanSustained = false
        scanReturnDb = -90f
        freshSignal = false
        live.guard.reset()
        live.measuring = true
        Thread({
            try {
                Thread.sleep(150)
                live.probing = true
                Thread.sleep(260)
                live.probing = false
                Thread.sleep(240)
                live.measuring = false
                if (chain !== live || !running) return@Thread
                live.guard.finish(rmsDb)
                scanReturnDb = live.guard.returnDb
                scanSustained = live.guard.sustained
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            } finally {
                scanRunning = false
                scanDone = chain === live && running
            }
        }, "piano-scan").start()
        return true
    }

    fun awaitFreshSignal(timeoutMs: Long = 4_000): Boolean {
        val deadline = SystemClock.elapsedRealtime() + timeoutMs
        while (SystemClock.elapsedRealtime() < deadline) {
            if (!running) return false
            if (freshSignal) return true
            try {
                Thread.sleep(60)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        }
        return false
    }

    fun enable(): Boolean {
        val live = chain ?: return false
        if (!running || !scanDone || scanSustained || !freshSignal) return false
        live.enabled = true
        return true
    }

    fun startRecording(): Boolean {
        if (!running) return false
        finishRecordingInternal()
        val directory = File(context.filesDir, "audio")
        directory.mkdirs()
        val file = File(directory, "prise-${System.currentTimeMillis()}.wav")
        return try {
            captureFile = file
            recorder = WavWriter(file, sampleRate)
            true
        } catch (_: Exception) {
            recorder = null
            captureFile = null
            false
        }
    }

    fun stopRecording(): String? = finishRecordingInternal()?.absolutePath

    fun startCapture(maxMillis: Long): Boolean {
        captureTimer?.interrupt()
        if (!startRecording()) return false
        val owner = recorder
        captureTimer = Thread({
            try {
                Thread.sleep(maxMillis.coerceIn(1_000, 320_000))
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return@Thread
            }
            if (recorder === owner) finishRecordingInternal()
        }, "piano-capture-timer").apply { start() }
        return true
    }

    private fun finishRecordingInternal(): File? {
        val writer = recorder
        val file = captureFile
        if (writer != null) {
            recorder = null
            runCatching { writer.close() }
        }
        return file
    }

    private fun onDevicesChanged() {
        if (!running) return
        val input = desiredInput
        val output = desiredOutput
        if (input == null || output == null || inputs().none { it.id == input.id } || outputs().none { it.id == output.id }) routeLost()
        // Explicit reconnection required; never announce "restored" without a new scan.
    }

    fun meterJson(): String =
        """{"rms":${fmt(rmsDb)},"peak":${fmt(peakDb)},"out":${fmt(outRmsDb)},"rate":$sampleRate,"running":$running,"enabled":$isEnabled}"""

    private fun fmt(value: Float): String = String.format(java.util.Locale.US, "%.1f", value)

    private companion object {
        val ZERO = FloatArray(2)
    }
}
