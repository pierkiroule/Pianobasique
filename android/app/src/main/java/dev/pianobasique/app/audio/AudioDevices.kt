package dev.pianobasique.app.audio

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper

data class AudioDevice(
    val id: Int,
    val label: String,
    val type: Int,
    val usb: Boolean,
    val yamaha: Boolean,
    val microphone: Boolean,
    val channels: Int,
    val sampleRate: Int
) {
    val playable: Boolean get() = usb && !microphone
}

object AudioDevices {

    private val YAMAHA = Regex("yamaha|clavinova|\\bclp\\b|digital piano|\\bp-?[0-9]{2,3}\\b", RegexOption.IGNORE_CASE)

    fun classify(type: Int, productName: String?, isSource: Boolean): Triple<Boolean, Boolean, Boolean> {
        val usb = type == AudioDeviceInfo.TYPE_USB_DEVICE ||
            type == AudioDeviceInfo.TYPE_USB_HEADSET ||
            type == AudioDeviceInfo.TYPE_USB_ACCESSORY
        val microphone = type == AudioDeviceInfo.TYPE_USB_HEADSET ||
            type == AudioDeviceInfo.TYPE_BUILTIN_MIC ||
            type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
            type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
            type == AudioDeviceInfo.TYPE_TELEPHONY
        val name = productName.orEmpty()
        return Triple(usb, YAMAHA.containsMatchIn(name), if (isSource) microphone else false)
    }

    /** The only accepted capture sources: an identified Yamaha USB input, never a microphone. */
    fun isPianoCapture(device: AudioDevice): Boolean = device.usb && !device.microphone

    fun inputs(context: Context): List<AudioDevice> = list(context, true)

    fun outputs(context: Context): List<AudioDevice> = list(context, false)

    private fun list(context: Context, source: Boolean): List<AudioDevice> {
        val manager = context.getSystemService(AudioManager::class.java) ?: return emptyList()
        return manager.getDevices(if (source) AudioManager.GET_DEVICES_INPUTS else AudioManager.GET_DEVICES_OUTPUTS)
            .map { toDevice(it, source) }
            .sortedWith(compareByDescending<AudioDevice> { it.playable }.thenBy { it.label })
    }

    fun toDevice(info: AudioDeviceInfo, source: Boolean): AudioDevice {
        val (usb, yamaha, microphone) = classify(info.type, info.productName?.toString(), source)
        val label = buildString {
            append(info.productName?.toString()?.takeIf { it.isNotBlank() } ?: typeName(info.type, source))
            if (yamaha) append(" · Yamaha")
            if (usb) append(" · USB")
        }
        return AudioDevice(
            id = info.id,
            label = label.trim(),
            type = info.type,
            usb = usb,
            yamaha = yamaha,
            microphone = microphone,
            channels = info.channelCounts.maxOrNull() ?: 0,
            sampleRate = info.sampleRates.maxOrNull() ?: 0
        )
    }

    fun typeName(type: Int, source: Boolean): String = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Microphone interne"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "Haut-parleur"
        AudioDeviceInfo.TYPE_USB_DEVICE -> if (source) "Entrée USB" else "Sortie USB"
        AudioDeviceInfo.TYPE_USB_HEADSET -> "Casque USB"
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "Casque filaire"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Casque filaire"
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "Bluetooth"
        else -> "Audio"
    }

    fun watch(context: Context, onChange: () -> Unit): AudioDeviceCallback {
        val manager = context.getSystemService(AudioManager::class.java)
        val callback = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = onChange()
            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = onChange()
        }
        manager?.registerAudioDeviceCallback(callback, Handler(Looper.getMainLooper()))
        return callback
    }
}
