package dev.spacea.lab

import android.annotation.SuppressLint
import android.graphics.Color
import android.content.Context
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * This app's own screens — finding the server, the code, connecting, "cannot
 * reach the server", settings — drawn by a local page (`assets/setup/`) served
 * at `https://appassets.androidplatform.net` (a secure origin, so its fonts and
 * storage behave), which may go nowhere else. It talks to the app through
 * `SpaceLabNative.post(json)`; the app answers by calling `spaceLab.receive()`.
 */
@SuppressLint("SetJavaScriptEnabled")
class SetupScreen(private val activity: MainActivity) {
    val view = WebView(activity)
    private var ready = false
    private val queue = mutableListOf<String>()

    var visible = true
        private set

    /** The last screen asked for. */
    var screen = ""
        private set

    init {
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(activity))
            .build()
        view.setBackgroundColor(Color.parseColor("#FAFAFA"))
        with(view.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            // Taking the view's focus must not put the page's on its first button (and draw a ring on it).
            setNeedInitialFocus(false)
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.host == HOST) assets.shouldInterceptRequest(request.url) else WebResourceResponse("text/plain", "utf-8", null)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.host != HOST
        }
        view.addJavascriptInterface(Bridge(), "SpaceLabNative")
        view.loadUrl(PAGE)
    }

    private inner class Bridge {
        @JavascriptInterface
        fun post(json: String) {
            view.post run@{
                if (view.url?.startsWith("https://$HOST/") != true) return@run
                val message = try {
                    JSONObject(json)
                } catch (_: Exception) {
                    return@run
                }
                activity.onSetupMessage(message)
            }
        }
    }

    /** The page has loaded: what was asked for meanwhile goes now. */
    fun onReady() {
        ready = true
        queue.forEach { view.evaluateJavascript(it, null) }
        queue.clear()
    }

    fun send(message: JSONObject) {
        val script = "window.spaceLab && window.spaceLab.receive($message)"
        if (ready) view.evaluateJavascript(script, null) else queue.add(script)
    }

    /** Shows a screen over the laboratory, with the app's state to draw it from. */
    fun show(name: String, extra: JSONObject = JSONObject()) {
        screen = name
        reveal()
        send(extra.put("type", "screen").put("screen", name).put("state", activity.stateJson()))
    }

    fun hide() {
        if (!visible) return
        visible = false
        screen = ""
        view.animate().alpha(0f).setDuration(260).withEndAction { if (!visible) view.visibility = View.GONE }.start()
    }

    private fun reveal() {
        if (visible && view.visibility == View.VISIBLE) return
        visible = true
        view.animate().cancel()
        view.alpha = 0f
        view.visibility = View.VISIBLE
        view.animate().alpha(1f).setDuration(200).start()
        // The view's focus now, before the page puts its own on a field: taken later,
        // the WebView would move the page's focus to its first button.
        view.requestFocus()
    }

    /** The system's back: the page steps back if it can; `done(false)` when it is at its first step. */
    fun back(done: (Boolean) -> Unit) {
        if (!ready) return done(false)
        view.evaluateJavascript("window.spaceLab ? window.spaceLab.back() : false") { result -> done(result == "true") }
    }

    /**
     * Opens the keyboard on the field the page has just focused: a WebView's `focus()`
     * selects the field but leaves the keyboard closed until it is tapped.
     */
    fun showKeyboard() {
        if (!visible) return
        if (!view.hasFocus()) {
            // Taking the view's focus puts the page's on its first button: the page
            // focuses its field again and asks once more, with the view focused.
            if (view.requestFocus()) send(JSONObject().put("type", "refocus"))
            return
        }
        val keyboard = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        keyboard.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
    }

    fun destroy() {
        (view.parent as? android.view.ViewGroup)?.removeView(view)
        view.destroy()
    }

    private companion object {
        const val HOST = WebViewAssetLoader.DEFAULT_DOMAIN
        const val PAGE = "https://$HOST/assets/setup/index.html"
    }
}
