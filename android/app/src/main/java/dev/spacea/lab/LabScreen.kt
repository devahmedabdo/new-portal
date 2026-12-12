package dev.spacea.lab

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Message
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * The laboratory: the lab app as the server's gateway serves it, in a WebView
 * that trusts exactly one certificate key — the one pinned at pairing — and
 * carries the device's credential as the `space_device` cookie, as the
 * desktop app's window does (`main.js` `syncDeviceCookie`, `pinDecision`).
 *
 * The page gets ONE bridge, `SpaceLabAndroid`, answered only for the paired
 * origin's main frame, and only for three things a browser tab would have done
 * by itself: print (Android's print service — `window.print()` does nothing in
 * a WebView), save a file the page made, and open one in another app.
 */
@SuppressLint("SetJavaScriptEnabled")
class LabScreen(private val activity: MainActivity) {
    val view = FrameLayout(activity)
    val webView = WebView(activity)
    private val progress = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)

    /** The origin the page was opened at, and whether its main document arrived. */
    private var openedOrigin: String? = null
    private var failed = false
    var loaded = false
        private set
    private var bridgeOrigin: String? = null
    private var startScript: ScriptHandler? = null

    init {
        webView.setBackgroundColor(Color.parseColor("#FAFAFA"))
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            // The sign-in page plays a muted video, as it does in the desktop window.
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
            // Taking the view's focus must not put the page's on its first button (and draw a ring on it).
            setNeedInitialFocus(false)
            userAgentString = "$userAgentString SpaceLabAndroid/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)
        webView.webViewClient = Client()
        webView.webChromeClient = Chrome()

        progress.max = 100
        progress.visibility = View.GONE
        progress.progressTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#00BC71"))
        progress.progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)
        view.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        view.addView(progress, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)).apply { topMargin = -dp(1) })
    }

    /** Opens the laboratory of this pairing — or only uncovers it, when it is already showing. */
    fun open(pairing: SavedPairing) {
        val origin = pairing.address.origin
        setCookie(pairing)
        registerBridge(origin)
        if (openedOrigin == origin && loaded && !failed) {
            activity.onLabLoaded()
            return
        }
        openedOrigin = origin
        loaded = false
        failed = false
        webView.loadUrl("$origin/")
    }

    /** Forgets the laboratory: another server is being paired, or none. */
    fun reset() {
        openedOrigin = null
        loaded = false
        failed = false
        webView.stopLoading()
        webView.loadUrl("about:blank")
        webView.clearHistory()
        webView.clearSslPreferences()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
    }

    fun destroy() {
        webView.stopLoading()
        view.removeView(webView)
        webView.destroy()
    }

    private fun setCookie(pairing: SavedPairing) {
        val cookies = CookieManager.getInstance()
        val maxAge = 10L * 365 * 24 * 3600
        cookies.setCookie(pairing.address.origin, "space_device=${pairing.credential}; Path=/; Max-Age=$maxAge; Secure; HttpOnly; SameSite=Strict")
        cookies.flush()
    }

    private fun sameOrigin(uri: Uri?): Boolean {
        val pairing = activity.pairing ?: return false
        if (uri == null || uri.scheme != "https") return false
        val port = if (uri.port == -1) 443 else uri.port
        return uri.host.equals(pairing.address.host, ignoreCase = true) && port == pairing.address.port
    }

    // ── the bridge ──────────────────────────────────────────────────────────

    private fun registerBridge(origin: String) {
        if (bridgeOrigin == origin) return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            if (bridgeOrigin != null) WebViewCompat.removeWebMessageListener(webView, BRIDGE)
            WebViewCompat.addWebMessageListener(webView, BRIDGE, setOf(origin)) { _, message, sourceOrigin, isMainFrame, _ ->
                val data = message.data ?: return@addWebMessageListener
                if (isMainFrame && sameOrigin(sourceOrigin)) activity.onLabMessage(data)
            }
        } else if (bridgeOrigin == null) {
            webView.addJavascriptInterface(LegacyBridge(), BRIDGE)
        }
        // Before the page's own scripts, where the WebView can: nothing the page makes is missed.
        // Elsewhere it is run when the page has loaded (onPageFinished) — the same script, once.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            startScript?.remove()
            startScript = WebViewCompat.addDocumentStartJavaScript(webView, PAGE_BRIDGE, setOf(origin))
        }
        bridgeOrigin = origin
    }

    /** Where the WebView is too old for origin-bound listeners: the page's own address is checked instead. */
    private inner class LegacyBridge {
        @JavascriptInterface
        fun postMessage(text: String) {
            webView.post { if (sameOrigin(Uri.parse(webView.url ?: ""))) activity.onLabMessage(text) }
        }
    }

    // ── printing ────────────────────────────────────────────────────────────

    /**
     * Prints what the page shows NOW: the print service has put the job in
     * `#print-root` and turned `body.printing` on, and waits for `afterprint`
     * before taking it away — which this sends when Android's print dialog is
     * done.
     */
    fun print(title: String) {
        val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val name = title.ifBlank { "Space Lab" }.take(80)
        val inner = webView.createPrintDocumentAdapter(name)
        val adapter = object : PrintDocumentAdapter() {
            override fun onStart() = inner.onStart()
            override fun onLayout(oldAttributes: PrintAttributes?, newAttributes: PrintAttributes?, cancellationSignal: CancellationSignal?, callback: LayoutResultCallback?, extras: Bundle?) =
                inner.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)
            override fun onWrite(pages: Array<out PageRange>?, destination: ParcelFileDescriptor?, cancellationSignal: CancellationSignal?, callback: WriteResultCallback?) =
                inner.onWrite(pages, destination, cancellationSignal, callback)
            override fun onFinish() {
                inner.onFinish()
                afterPrint()
            }
        }
        try {
            // A4 first, as laboratories print; the dialog still offers every size the printer has.
            manager.print(name, adapter, PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build())
        } catch (_: Exception) {
            afterPrint()
        }
    }

    private fun afterPrint() = webView.evaluateJavascript(
        "window.__spaceLabPrinted ? window.__spaceLabPrinted() : window.dispatchEvent(new Event('afterprint'))",
        null,
    )

    // ── the WebView's clients ───────────────────────────────────────────────

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (sameOrigin(request.url)) return false
            if (request.url.scheme == "about" || request.url.scheme == "blob" || request.url.scheme == "data") return !request.isForMainFrame
            if (!request.isForMainFrame) return false
            activity.openOutside(request.url)
            return true
        }

        // No onPageStarted that clears `failed`: the WebView reports a main frame's error
        // (a 401 from the gateway, a dead address) BEFORE it starts that page, so a clear
        // there would count the gateway's own error page as the laboratory, loaded. Only
        // open() starts afresh.

        override fun onPageFinished(view: WebView, url: String?) {
            if (!sameOrigin(Uri.parse(url ?: ""))) return
            view.evaluateJavascript(PAGE_BRIDGE, null)
            if (!failed && !loaded) {
                loaded = true
                // A moment for the app's first paint, so the fade shows the laboratory and not a blank page.
                view.postDelayed({ if (loaded) activity.onLabLoaded() }, 350)
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame || !sameOrigin(request.url)) return
            failed = true
            loaded = false
            activity.onLabUnreachable()
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (!request.isForMainFrame || !sameOrigin(request.url)) return
            if (response.statusCode == 401) {
                failed = true
                loaded = false
                activity.onLabRemoved()
            }
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            val pairing = activity.pairing
            if (pairing == null || !sameOrigin(Uri.parse(error.url ?: ""))) return handler.cancel()
            val presented = x509Of(error.certificate)?.let(Pairing::spkiFingerprint)
            if (presented != null && Pairing.same(presented, pairing.fingerprint)) {
                handler.proceed()
            } else {
                handler.cancel()
                failed = true
                loaded = false
                if (presented != null) activity.onCertificateChanged(presented) else activity.onLabUnreachable()
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
            activity.recreate()
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        /** No grey play button over a video that has not started yet: the page draws its own. */
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)

        override fun onProgressChanged(view: WebView, newProgress: Int) {
            progress.progress = newProgress
            progress.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
        }

        override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean =
            activity.chooseFiles(filePathCallback, fileChooserParams)

        /** `target="_blank"` and `window.open`: the laboratory's own pages here, everything else in its own app. */
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            val catcher = WebView(activity)
            catcher.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (sameOrigin(request.url)) webView.loadUrl(request.url.toString()) else activity.openOutside(request.url)
                    view.destroy()
                    return true
                }
            }
            (resultMsg.obj as WebView.WebViewTransport).webView = catcher
            resultMsg.sendToTarget()
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) = request.deny()

        override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback) = callback.invoke(origin, false, false)
    }

    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).toInt()

    companion object {
        private const val BRIDGE = "SpaceLabAndroid"

        /** The certificate a WebView error carries, as X.509 — directly from API 29, from its saved state before. */
        fun x509Of(certificate: SslCertificate?): X509Certificate? {
            if (certificate == null) return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) certificate.x509Certificate?.let { return it }
            val bytes = SslCertificate.saveState(certificate)?.getByteArray("x509-certificate") ?: return null
            return try {
                CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) as X509Certificate
            } catch (_: Exception) {
                null
            }
        }

        /**
         * Run in the laboratory's page once it has loaded. The page makes a file
         * as a `blob:` address, clicks a link to it and REVOKES it at once — so
         * every blob is remembered as it is made, and a click on a link to one is
         * answered with the file itself, read here. `window.print()` asks Android.
         */
        private val PAGE_BRIDGE = """
            (function () {
              if (window.__spaceLabAndroid || !window.SpaceLabAndroid) return;
              window.__spaceLabAndroid = true;
              var bridge = window.SpaceLabAndroid;
              function post(message) { try { bridge.postMessage(JSON.stringify(message)); } catch (e) {} }
              var blobs = new Map();
              var create = URL.createObjectURL.bind(URL);
              URL.createObjectURL = function (object) {
                var url = create(object);
                if (object instanceof Blob) {
                  blobs.set(url, object);
                  setTimeout(function () { blobs.delete(url); }, 10 * 60 * 1000);
                }
                return url;
              };
              function send(kind, blob, name) {
                var reader = new FileReader();
                reader.onload = function () {
                  var text = String(reader.result);
                  post({ type: kind, name: name || '', mime: blob.type || '', data: text.slice(text.indexOf(',') + 1) });
                };
                reader.readAsDataURL(blob);
              }
              function handle(anchor) {
                var href = anchor.getAttribute('href') || '';
                if (!/^(blob|data):/i.test(href)) return false;
                var kind = anchor.hasAttribute('download') ? 'save' : anchor.target === '_blank' ? 'open' : null;
                if (!kind) return false;
                var name = anchor.getAttribute('download') || '';
                var blob = blobs.get(anchor.href);
                if (blob) { send(kind, blob, name); return true; }
                if (/^data:/i.test(href)) {
                  fetch(href).then(function (r) { return r.blob(); }).then(function (b) { send(kind, b, name); });
                  return true;
                }
                return false;
              }
              var click = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function () {
                if (handle(this)) return;
                return click.apply(this, arguments);
              };
              document.addEventListener('click', function (event) {
                var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
                if (anchor && handle(anchor)) { event.preventDefault(); event.stopPropagation(); }
              }, true);
              var open = window.open;
              window.open = function (url) {
                var blob = typeof url === 'string' ? blobs.get(url) : null;
                if (blob) { send('open', blob, ''); return null; }
                return open.apply(window, arguments);
              };
              // WebView sends its own afterprint each time it draws the job for the
              // dialog — before anything is printed, and again on every change of
              // paper or printer. The print service would take the job away at the
              // first one, so while the dialog is open only the app's afterprint,
              // sent when it closes, reaches the page.
              var printing = false;
              window.addEventListener('afterprint', function (event) {
                if (printing && event.isTrusted) event.stopImmediatePropagation();
              }, true);
              // A browser's print() BLOCKS the page until its dialog closes; Android's
              // dialog does not. So a timer coming due while it is open is held and run
              // when it closes, after afterprint, as a browser would have — the print
              // service's 60-second safety net took the job away while the user was
              // still choosing a printer, and the page printed instead of the report.
              var held = new Map();
              var setTimer = window.setTimeout;
              var clearTimer = window.clearTimeout;
              window.setTimeout = function (handler, delay) {
                if (typeof handler !== 'function') return setTimer.apply(window, arguments);
                var args = Array.prototype.slice.call(arguments, 2);
                var id = setTimer.call(window, function () {
                  if (printing) { held.set(id, function () { handler.apply(window, args); }); return; }
                  handler.apply(window, args);
                }, delay);
                return id;
              };
              window.clearTimeout = function (id) {
                held.delete(id);
                return clearTimer.call(window, id);
              };
              window.__spaceLabPrinted = function () {
                printing = false;
                window.dispatchEvent(new Event('afterprint'));
                var due = Array.from(held.values());
                held.clear();
                due.forEach(function (run) {
                  try { run(); } catch (error) { setTimer.call(window, function () { throw error; }); }
                });
              };
              window.print = function () { printing = true; post({ type: 'print', title: document.title || 'Space Lab' }); };
            })();
        """.trimIndent()
    }
}
