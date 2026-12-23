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
import kotlin.math.sqrt

class EngineException(message: String) : Exception(message)

data class StartInfo(
    val input: AudioDevice,
    val output: AudioDevice?,
    val sampleRate: Int,
    val bufferFrames: Int,
    val latencyMs: Float
)

class LiveChain(sampleRate: Int, private val mechanics: Mechanics) {
    private val rate = sampleRate.toFloat()
    private val reverb = Reverb(sampleRate)
    private val width = StereoWidth().apply { this.sampleRate = sampleRate }
    private val lowCutL = Biquad().apply { lowPass(rate, 9_000f) }
    private val lowCutR = Biquad().apply { lowPass(rate, 9_000f) }
    private val shelfL = Biquad().apply { lowShelf(rate, 220f, 2f) }
    private val shelfR = Biquad().apply { lowShelf(rate, 220f, 2f) }
    private val presenceL = Biquad().apply { peaking(rate, 2_600f, 0f) }
    private val presenceR = Biquad().apply { peaking(rate, 2_600f, 0f) }
    private val airL = Biquad().apply { highShelf(rate, 7_500f, 0f) }
    private val airR = Biquad().apply { highShelf(rate, 7_500f, 0f) }
    private val limiter = OutputLimiter(sampleRate)
    val guard = FeedbackGuard(sampleRate)
    val ambience = Ambience(sampleRate)

    @Volatile private var params = Macros.Params()
    @Volatile var enabled = false
    @Volatile var probing = false
    @Volatile var measuring = false
    private val probeStereo = FloatArray(2)
    private val extra = FloatArray(2)

    fun configure(next: Macros.Params) {
        val previous = params
        params = next
        if (next.wetCut != previous.wetCut) {
            lowCutL.lowPass(rate, next.wetCut)
            lowCutR.lowPass(rate, next.wetCut)
        }
        if (next.lowShelfDb != previous.lowShelfDb) {
            shelfL.lowShelf(rate, 220f, next.lowShelfDb)
            shelfR.lowShelf(rate, 220f, next.lowShelfDb)
        }
        if (next.presenceDb != previous.presenceDb) {
            presenceL.peaking(rate, 2_600f, next.presenceDb)
            presenceR.peaking(rate, 2_600f, next.presenceDb)
        }
        if (next.airDb != previous.airDb) {
            airL.highShelf(rate, 7_500f, next.airDb)
            airR.highShelf(rate, 7_500f, next.airDb)
        }
        width.width = next.width
        width.spreadMs = 12f + next.felt * 26f
        reverb.seconds = next.seconds
        reverb.room = next.room
        reverb.damping = 0.25f + next.felt * 0.5f
        mechanics.releaseGain = next.releaseGain
        mechanics.pedalGain = next.pedalGain
    }

    /** Wet-only, exactly like the PWA: the direct sound stays acoustic, never re-injected. */
    fun process(left: Float, right: Float): FloatArray {
        if (measuring) guard.feed(left, right)
        if (probing) {
            val tone = guard.probe()
            probeStereo[0] = tone; probeStereo[1] = tone
            return probeStereo
        }
        if (!enabled) return SILENCE
        val wet = reverb.process(left, right)
        val gain = params.wetGain
        var l = wet[0] * gain
        var r = wet[1] * gain
        val wide = width.process(l, r)
        l = lowCutL.process(wide[0])
        r = lowCutR.process(wide[1])
        l = shelfL.process(l)
        r = shelfR.process(r)
        l = presenceL.process(l)
        r = presenceR.process(r)
        l = airL.process(l)
        r = airR.process(r)
        extra.fill(0f)
        mechanics.render(extra)
        val bed = ambience.process()
        l += extra[0] + bed[0]
        r += extra[1] + bed[1]
        val limited = limiter.process(l, r)
        return limited
    }

    fun reset() {
        reverb.reset()
        width.reset()
        lowCutL.reset(); lowCutR.reset()
        shelfL.reset(); shelfR.reset()
        presenceL.reset(); presenceR.reset()
        airL.reset(); airR.reset()
        limiter.reset()
        mechanics.reset()
    }

    private companion object {
        val SILENCE = FloatArray(2)
    }
}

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
    private val mechanics = Mechanics(bank)
    private var chain: LiveChain? = null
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
        bank.preload(listOf("rel28", "rel52", "rel76", "pedalD1", "pedalU1"))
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
        val live = LiveChain(sampleRate, mechanics)
        chain = live
        pendingParams?.let { live.configure(it) }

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
            var sum = 0.0
            val live = chain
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
        captureThread = null
        renderThread = null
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
        runCatching { mechanics.reset() }
    }

    fun setParams(json: String) {
        val next = Macros.Params.fromJson(json)
        pendingParams = next
        chain?.configure(next)
    }

    fun setAmbience(kind: String, level: Float) {
        chain?.ambience?.set(kind, level)
    }

    fun note(d: IntArray) {
        mechanics.note(d)
    }

    fun mute() {
        chain?.let {
            it.enabled = false
            it.reset()
        }
    }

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
