package dev.pianobasique.app.audio

import kotlin.math.abs
import kotlin.math.min

/**
 * The V22 live chain, rebuilt natively in the same order as master-live.js:
 *
 *   hp 100 -> lp wetCut -> lowshelf 180 -> highshelf 6500 -> convolution (V22 IR)
 *   -> virtualMics 2x2 -> wet gain -> limiter -> software ceiling -> return gate
 *
 * The finite three-tap delay is fed by the raw USB input (hp 180 / lp 4200) and joins the same
 * limiter. Sampled mechanics join it too. Ambience stays outside the gate, as in the PWA.
 */
class LiveChain(private val sampleRate: Int, private val matter: Matter) {
    private val rate = sampleRate.toFloat()

    private val hpL = Biquad().apply { highPass(rate, Dynamics.WET_HP, qFromDb(1f)) }
    private val hpR = Biquad().apply { highPass(rate, Dynamics.WET_HP, qFromDb(1f)) }
    private val lpL = Biquad().apply { lowPass(rate, 9_000f, qFromDb(1f)) }
    private val lpR = Biquad().apply { lowPass(rate, 9_000f, qFromDb(1f)) }
    private val bassL = Biquad().apply { lowShelf(rate, Dynamics.BASS_FREQ, 1.4f) }
    private val bassR = Biquad().apply { lowShelf(rate, Dynamics.BASS_FREQ, 1.4f) }
    private val airL = Biquad().apply { highShelf(rate, Dynamics.AIR_FREQ, 0f) }
    private val airR = Biquad().apply { highShelf(rate, Dynamics.AIR_FREQ, 0f) }

    @Volatile private var convolver: StereoConvolver? = null
    @Volatile private var irSeconds = -1f
    @Volatile private var ready = false

    private val width = Smoothed(1.1f, sampleRate, .025f)
    private val wetGain = Smoothed(0f, sampleRate, .25f)
    private val delayGain = Smoothed(0f, sampleRate, .08f)
    private val matterGain = Smoothed(0f, sampleRate, .03f)
    private val wetCut = Smoothed(9_000f, sampleRate, .3f)

    private val delayHpL = Biquad().apply { highPass(rate, Dynamics.DELAY_HP, qFromDb(1f)) }
    private val delayHpR = Biquad().apply { highPass(rate, Dynamics.DELAY_HP, qFromDb(1f)) }
    private val delayLpL = Biquad().apply { lowPass(rate, Dynamics.DELAY_LP, qFromDb(1f)) }
    private val delayLpR = Biquad().apply { lowPass(rate, Dynamics.DELAY_LP, qFromDb(1f)) }
    private val delayL = DelayLine(sampleRate * 6)
    private val delayR = DelayLine(sampleRate * 6)
    private val delayTime = Smoothed(.375f * sampleRate, sampleRate, .05f)

    private var filterTick = 0

    private val limiter = V22Limiter(sampleRate)
    val guard = FeedbackGuard(sampleRate)
    val ambience = Ambience(sampleRate)

    @Volatile private var params = Macros.Params()
    @Volatile var enabled = false
    @Volatile var probing = false
    @Volatile var measuring = false

    fun configure(next: Macros.Params) {
        val previous = params
        params = next
        if (next.lowShelfDb != previous.lowShelfDb) {
            val gain = next.lowShelfDb * Dynamics.BASS_SCALE
            bassL.lowShelf(rate, Dynamics.BASS_FREQ, gain)
            bassR.lowShelf(rate, Dynamics.BASS_FREQ, gain)
        }
        if (next.airDb != previous.airDb) {
            val gain = next.airDb * Dynamics.AIR_SCALE
            airL.highShelf(rate, Dynamics.AIR_FREQ, gain)
            airR.highShelf(rate, Dynamics.AIR_FREQ, gain)
        }
        if (next.wetCut != previous.wetCut) wetCut.target = next.wetCut
        width.target = Dynamics.widthOf(next.width)
        delayTime.target = next.delayTime * sampleRate
        val gains = Dynamics.matterGains(next)
        matter.setGains(gains[0], gains[1])
    }

    /** Installs a freshly built impulse response. Called off the audio thread. */
    fun installImpulse(channels: Array<FloatArray>, seconds: Float) {
        convolver = StereoConvolver(channels[0], channels[1])
        irSeconds = seconds
        ready = true
    }

    fun needsImpulse(seconds: Float): Boolean = !ready || abs(irSeconds - seconds) > .12f

    fun currentSeconds(): Float = irSeconds

    /** 200 ms adaptation loop, identical to MasterLive.adapt(). */
    fun adapt(density: Int, level: Float) {
        val p = params
        val fx = Dynamics.fxLevels(p, density, level, live = true)
        wetGain.target = fx.wet
        delayGain.target = fx.delay
        matterGain.target = if (p.intensity > 0f) 1f else 0f
        wetCut.target = p.wetCut - min(p.wetCut * .35f, density * 120f)
        ambience.adapt(density, level)
    }

    fun process(left: Float, right: Float): FloatArray {
        if (measuring) guard.feed(left, right)
        if (probing) {
            val tone = guard.probe()
            OUT[0] = tone
            OUT[1] = tone
            return OUT
        }

        var l = hpL.process(left)
        var r = hpR.process(right)
        val cutoff = wetCut.next()
        // Coefficients are refreshed every 32 samples, never per sample.
        if (++filterTick >= 32) {
            filterTick = 0
            lpL.lowPass(rate, cutoff, qFromDb(1f))
            lpR.lowPass(rate, cutoff, qFromDb(1f))
        }
        l = lpL.process(l)
        r = lpR.process(r)
        l = bassL.process(l)
        r = bassR.process(r)
        l = airL.process(l)
        r = airR.process(r)

        val conv = convolver
        if (conv != null) {
            val wet = conv.process(l, r)
            l = wet[0]
            r = wet[1]
        } else {
            l = 0f
            r = 0f
        }

        val w = width.next()
        val direct = Dynamics.micDirect(w)
        val cross = Dynamics.micCross(w)
        val gain = wetGain.next()
        var outL = (l * direct + r * cross) * gain
        var outR = (r * direct + l * cross) * gain

        var tapL = delayHpL.process(left)
        var tapR = delayHpR.process(right)
        tapL = delayLpL.process(tapL)
        tapR = delayLpR.process(tapR)
        delayL.write(tapL)
        delayR.write(tapR)
        val seconds = delayTime.next()
        val delayOut = delayGain.next()
        if (delayOut > 1e-5f) {
            var echoL = 0f
            var echoR = 0f
            for (i in Dynamics.DELAY_TAP_LEVELS.indices) {
                val samples = seconds * (i + 1)
                echoL += delayL.readLinear(samples) * Dynamics.DELAY_TAP_LEVELS[i]
                echoR += delayR.readLinear(samples) * Dynamics.DELAY_TAP_LEVELS[i]
            }
            outL += echoL * delayOut
            outR += echoR * delayOut
        }

        MATTER[0] = 0f
        MATTER[1] = 0f
        matter.render(MATTER)
        val mechanics = matterGain.next()
        outL += MATTER[0] * mechanics
        outR += MATTER[1] * mechanics

        val bed = ambience.process()
        if (!enabled) {
            OUT[0] = bed[0]
            OUT[1] = bed[1]
            return OUT
        }
        val limited = limiter.process(outL, outR)
        OUT[0] = limited[0] + bed[0]
        OUT[1] = limited[1] + bed[1]
        return OUT
    }

    fun drain() = matter.drain()

    /** V22 mute(): the gate closes, the wet and delay faders drop, mechanics stop. */
    fun mute() {
        enabled = false
        wetGain.reset(0f)
        delayGain.reset(0f)
        matterGain.reset(0f)
        matter.reset()
    }

    fun reset() {
        hpL.reset(); hpR.reset(); lpL.reset(); lpR.reset()
        bassL.reset(); bassR.reset(); airL.reset(); airR.reset()
        delayHpL.reset(); delayHpR.reset(); delayLpL.reset(); delayLpR.reset()
        delayL.reset(); delayR.reset()
        limiter.reset()
        matter.reset()
        ambience.reset()
        convolver?.reset()
        wetGain.reset(0f); delayGain.reset(0f); matterGain.reset(0f)
    }

    private companion object {
        val OUT = FloatArray(2)
        val MATTER = FloatArray(2)
    }
}
