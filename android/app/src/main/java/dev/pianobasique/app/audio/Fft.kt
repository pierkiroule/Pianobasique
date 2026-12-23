package dev.pianobasique.app.audio

/**
 * In-place iterative radix-2 FFT with precomputed twiddles and bit-reversal table.
 * Every buffer is allocated once: the convolution never allocates while audio is running.
 */
class Fft(val size: Int) {
    private val levels = Integer.numberOfTrailingZeros(size)
    private val cosTable = FloatArray(size / 2)
    private val sinTable = FloatArray(size / 2)
    private val reversed = IntArray(size)

    init {
        require(size > 1 && Integer.bitCount(size) == 1) { "Taille FFT non puissance de deux : $size" }
        for (i in 0 until size / 2) {
            cosTable[i] = kotlin.math.cos(2.0 * Math.PI * i / size).toFloat()
            sinTable[i] = kotlin.math.sin(2.0 * Math.PI * i / size).toFloat()
        }
        for (i in 0 until size) reversed[i] = Integer.reverse(i) ushr (32 - levels)
    }

    fun forward(re: FloatArray, im: FloatArray) = transform(re, im, inverse = false)

    /** Inverse transform, scaled by 1/N so that forward then inverse is identity. */
    fun inverse(re: FloatArray, im: FloatArray) = transform(re, im, inverse = true)

    private fun transform(re: FloatArray, im: FloatArray, inverse: Boolean) {
        for (i in 0 until size) {
            val j = reversed[i]
            if (j > i) {
                val tr = re[i]; re[i] = re[j]; re[j] = tr
                val ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }
        var span = 2
        while (span <= size) {
            val half = span / 2
            val step = size / span
            var start = 0
            while (start < size) {
                var k = 0
                var i = start
                while (i < start + half) {
                    val wr = cosTable[k]
                    val wi = if (inverse) sinTable[k] else -sinTable[k]
                    val j = i + half
                    val xr = re[j] * wr - im[j] * wi
                    val xi = re[j] * wi + im[j] * wr
                    re[j] = re[i] - xr
                    im[j] = im[i] - xi
                    re[i] += xr
                    im[i] += xi
                    k += step
                    i++
                }
                start += span
            }
            span *= 2
        }
        if (inverse) {
            val scale = 1f / size
            for (i in 0 until size) {
                re[i] *= scale
                im[i] *= scale
            }
        }
    }
}
