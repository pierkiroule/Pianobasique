package dev.pianobasique.app

import dev.pianobasique.app.audio.AudioDevice
import dev.pianobasique.app.audio.AudioDevices
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RoutingTest {

    // AudioDeviceInfo : TYPE_USB_DEVICE = 11, TYPE_BUILTIN_MIC = 15, TYPE_WIRED_HEADSET = 4.
    @Test
    fun `usb piano is accepted`() {
        val (usb, yamaha, mic) = AudioDevices.classify(11, "Yamaha CLP-825", true)
        assertTrue(usb)
        assertTrue(yamaha)
        assertFalse(mic)
        assertTrue(AudioDevices.isPianoCapture(AudioDevice(1, "Yamaha CLP-825", 11, usb, yamaha, mic, 2, 48_000)))
    }

    @Test
    fun `built-in microphone is never a capture source`() {
        val (usb, yamaha, mic) = AudioDevices.classify(15, "Microphone interne", true)
        assertFalse(usb)
        assertFalse(yamaha)
        assertTrue(mic)
        assertFalse(AudioDevices.isPianoCapture(AudioDevice(2, "Microphone interne", 15, usb, yamaha, mic, 1, 48_000)))
    }

    @Test
    fun `generic usb interface stays ambiguous`() {
        val (usb, yamaha, mic) = AudioDevices.classify(11, "USB Audio Device", true)
        assertTrue(usb)
        assertFalse(yamaha)
        assertFalse(mic)
        assertTrue("une entrée USB générique reste utilisable", AudioDevices.isPianoCapture(
            AudioDevice(3, "USB Audio Device", 11, usb, yamaha, mic, 2, 48_000)
        ))
    }
}
