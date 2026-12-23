package dev.pianobasique.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.webkit.WebViewAssetLoader
import dev.pianobasique.app.audio.Engine
import dev.pianobasique.app.midi.MidiHub
import org.json.JSONObject
import java.io.File

/**
 * One view, the shared PWA assets, and native MIDI + audio behind a small bridge.
 * The engine is Kotlin: the WebView only renders the interface.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var engine: Engine
    private lateinit var midi: MidiHub
    private lateinit var assets: WebViewAssetLoader

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        configureWebView()
        engine = Engine(applicationContext) { payload -> emit(payload) }
        midi = MidiHub(applicationContext) { payload -> emit(payload) }
        assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/native/", WebViewAssetLoader.InternalStoragePathHandler(this, audioDirectory()))
            .build()
        webView.addJavascriptInterface(PianoBridge(applicationContext, engine, midi, webView), "PianoNative")
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html")
        if (!Permission.hasAudio(this)) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), AUDIO_REQUEST)
        }
    }

    private fun audioDirectory(): File = File(filesDir, "audio").apply { mkdirs() }

    private fun configureWebView() {
        webView.setBackgroundColor(0xFF0E0F0C.toInt())
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        webView.webViewClient = object : WebViewClient() {
            private fun trusted(request: WebResourceRequest): Boolean =
                request.url.scheme == "https" && request.url.host == "appassets.androidplatform.net"

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !trusted(request)

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (trusted(request)) assets.shouldInterceptRequest(request.url)
                else WebResourceResponse("text/plain", "UTF-8", java.io.ByteArrayInputStream(ByteArray(0)))
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                android.util.Log.d("PianoBasique", "${message.message()} @${message.lineNumber()}")
                return true
            }

            override fun onJsAlert(view: WebView, url: String, text: String, result: JsResult): Boolean {
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(text)
                    .setPositiveButton("OK") { _, _ -> result.confirm() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsConfirm(view: WebView, url: String, text: String, result: JsResult): Boolean {
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(text)
                    .setPositiveButton("Oui") { _, _ -> result.confirm() }
                    .setNegativeButton("Non") { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsPrompt(
                view: WebView,
                url: String,
                text: String,
                defaultValue: String,
                result: JsPromptResult
            ): Boolean {
                result.cancel()
                return true
            }
        }
    }

    private fun emit(payload: String) {
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__pianoNativeEvent&&window.__pianoNativeEvent(${JSONObject.quote(payload)})",
                null
            )
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == AUDIO_REQUEST) {
            val granted = grantResults.firstOrNull() == android.content.pm.PackageManager.PERMISSION_GRANTED
            emit("""{"type":"permission","audio":$granted}""")
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        runCatching { engine.close() }
        runCatching { midi.close() }
        runCatching { webView.destroy() }
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    private companion object {
        const val AUDIO_REQUEST = 1201
    }
}
