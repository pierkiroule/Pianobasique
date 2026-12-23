package dev.pianobasique.app.audio

import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Port of PianoMatter: real Salamander samples, velocity memory per pressed key, pedal dedupe,
 * the same density ceiling as the web render, and the same filter/pan treatment.
 * Commands arrive from the MIDI thread and are consumed by the audio thread.
 */
class Matter(private val bank: SampleSource, private val sampleRate: Int) {

    private class Voice(
        val data: FloatArray,
        val amplitude: Float,
        val panLeft: Float,
        val panRight: Float
    ) {
        var position = 0
        val highPass = Biquad()
        val presence = Biquad()
        val lowPass = Biquad()
    }

    private val commands = ConcurrentLinkedQueue<IntArray>()
    private val pressed = HashMap<Int, Int>()
    private val pedals = HashMap<Int, Boolean>()
    private val voices = ArrayList<Voice>(12)
    private val recent = ArrayList<Long>(4)
    private var releaseGain = 0f
    private var pedalGain = 0f
    private var frames = 0L
    private val edge = min((.022f * sampleRate).toInt(), 2048).coerceAtLeast(1)

    /** Release and pedal samples are real recordings; loaded once at start-up. */
    fun preload(): Int {
        val names = listOf("rel28", "rel52", "rel76", "pedalD1", "pedalU1")
        bank.preload(names)
        return names.count { bank.get(it) != null }
    }

    fun setGains(release: Float, pedal: Float) {
        releaseGain = release.coerceIn(0f, .12f)
        pedalGain = pedal.coerceIn(0f, .09f)
    }

    /** Called from the MIDI thread; never blocks and never touches the render state. */
    fun note(event: IntArray) {
        commands.add(event.copyOf())
    }

    fun reset() {
        commands.clear()
        voices.clear()
        pressed.clear()
        pedals.clear()
        recent.clear()
        frames = 0
    }

    /** Consumes pending events on the audio thread, before rendering. */
    fun drain() {
        var budget = 64
        while (budget-- > 0) {
            val event = commands.poll() ?: return
            if (event.size >= 3) handle(event)
        }
    }

    private fun handle(event: IntArray) {
        if ((event[0] and 0x0F) != 0) return
        val status = event[0] and 0xF0
        when {
            status == 0x90 && event[2] > 0 -> pressed[event[1]] = event[2]
            status == 0x80 || (status == 0x90 && event[2] == 0) -> {
                val velocity = pressed.remove(event[1]) ?: return
                if (releaseGain <= 0f) return
                val amplitude = Dynamics.matterAmplitude(releaseGain, velocity)
                trigger(Dynamics.releaseSample(event[1]), amplitude, event[1], release = true)
            }
            status == 0xB0 && event[1] == 64 -> {
                val down = event[2] >= 64
                if ((pedals[64] ?: false) == down) return
                pedals[64] = down
                if (pedalGain <= 0f) return
                trigger(if (down) "pedalD1" else "pedalU1", pedalGain, 60, release = false)
            }
        }
    }

    private fun trigger(name: String, amplitude: Float, note: Int, release: Boolean) {
        if (amplitude <= 0f) return
        val data = bank.get(name) ?: return
        val window = (.08f * sampleRate).toLong()
        recent.removeAll { frames - it >= window }
        if (recent.size >= 3 || voices.size >= 12) return
        val shaped = amplitude / sqrt(1f + recent.size)
        recent.add(frames)
        val pan = ((note - 60) / 120f).coerceIn(-.3f, .3f)
        val gains = Dynamics.panGains(pan)
        val voice = Voice(data, shaped, gains[0], gains[1])
        val rate = sampleRate.toFloat()
        voice.highPass.highPass(rate, if (release) Dynamics.MATTER_HP_RELEASE else Dynamics.MATTER_HP_PEDAL, .707f)
        voice.presence.peaking(rate, Dynamics.MATTER_PEAK_FREQ, Dynamics.MATTER_PEAK_GAIN, .85f)
        voice.lowPass.lowPass(rate, Dynamics.MATTER_LP, .707f)
        voices.add(voice)
    }

    /** Adds the mechanics layer to the mix; per sample, allocation free. */
    fun render(stereo: FloatArray) {
        frames++
        var i = 0
        while (i < voices.size) {
            val voice = voices[i]
            val size = voice.data.size
            val position = voice.position
            if (position >= size) {
                voices.removeAt(i)
                continue
            }
            val envelope = when {
                position < edge -> position.toFloat() / edge
                position >= size - edge -> (size - position).toFloat() / edge
                else -> 1f
            }
            var value = voice.data[position]
            value = voice.highPass.process(value)
            value = voice.presence.process(value)
            value = voice.lowPass.process(value)
            value *= voice.amplitude * envelope
            stereo[0] += value * voice.panLeft
            stereo[1] += value * voice.panRight
            voice.position = position + 1
            i++
        }
    }
}
