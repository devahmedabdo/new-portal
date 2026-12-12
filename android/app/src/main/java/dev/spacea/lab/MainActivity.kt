package dev.spacea.lab

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import javax.net.SocketFactory

/**
 * One window, two layers: the LABORATORY (the lab app, served by the server's
 * gateway — `LabScreen`) and above it this app's own screens (pairing,
 * connecting, "cannot reach the server", settings — `SetupScreen`, local
 * pages). The setup layer fades away once the laboratory has loaded.
 *
 * Opening the laboratory always goes through `connect()`: ask the paired
 * address for `/host/hello` and check the key it presents against the pin;
 * when the server is not there (its PC took another IP), look for the pinned
 * key on the network and move to where it answers — so a server whose address
 * changed is found again without anybody typing anything.
 */
class MainActivity : Activity() {
    lateinit var store: PairingStore
        private set
    private lateinit var discovery: Discovery
    private lateinit var lab: LabScreen
    private lateinit var setup: SetupScreen
    private lateinit var notice: Notice
    private val work: ExecutorService = Executors.newCachedThreadPool()
    private val ui = Handler(Looper.getMainLooper())

    var pairing: SavedPairing? = null
        private set
    private var connectRun = 0
    private var scanning = false

    private var filesCallback: ValueCallback<Array<Uri>>? = null
    private var captureFile: File? = null
    private var captureUri: Uri? = null
    private var pendingSave: Triple<ByteArray, String, String>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        store = PairingStore(this)
        discovery = Discovery(this)
        pairing = store.load()

        val root = FrameLayout(this)
        lab = LabScreen(this)
        setup = SetupScreen(this)
        notice = Notice(this)
        root.addView(lab.view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root.addView(setup.view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root.addView(notice.view, notice.layoutParams())
        setContentView(root)
        // Recreated (a configuration change, the process brought back): open the laboratory, never a
        // pairing link again — its code was used the first time.
        handle(if (savedInstanceState == null) intent else null, fresh = true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent, fresh = false)
    }

    /** The launcher, the "pairing settings" shortcut, or a `spacelab://pair?host=…&code=…` link. */
    private fun handle(intent: Intent?, fresh: Boolean) {
        val link = intent?.data?.takeIf { it.scheme == "spacelab" && it.host == "pair" }
        if (link != null) setIntent(Intent(this, MainActivity::class.java))
        when {
            link != null -> setup.show(
                "search",
                JSONObject()
                    .put("prefillAddress", link.getQueryParameter("host") ?: "")
                    .put("prefillCode", link.getQueryParameter("code") ?: ""),
            )
            intent?.action == ACTION_SETTINGS && pairing != null -> setup.show("settings")
            fresh && pairing != null -> connect()
            fresh -> setup.show("search")
        }
    }

    // ── the state the setup screens draw ────────────────────────────────────

    fun stateJson(): JSONObject {
        val state = JSONObject()
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("deviceName", defaultDeviceName())
            .put("labLoaded", lab.loaded)
        pairing?.let {
            state.put(
                "paired",
                JSONObject()
                    .put("address", it.address.label)
                    .put("origin", it.address.origin)
                    .put("fingerprint", Pairing.readableFingerprint(it.fingerprint))
                    .put("deviceName", it.deviceName)
                    .put("version", it.serverVersion)
                    .put("pairedAt", it.pairedAt),
            )
        }
        return state
    }

    private fun defaultDeviceName(): String {
        val maker = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.titlecase() }
        val model = Build.MODEL.orEmpty()
        return (if (model.startsWith(Build.MANUFACTURER.orEmpty(), ignoreCase = true)) model else "$maker $model").trim().ifEmpty { "Android" }.take(80)
    }

    // ── messages from the setup screens ─────────────────────────────────────

    fun onSetupMessage(message: JSONObject) {
        when (message.optString("cmd")) {
            "init" -> setup.onReady()
            "scan" -> scan()
            "stopScan" -> discovery.cancel()
            "probe" -> probe(message.optString("address"))
            "pair" -> pair(message.optString("origin"), message.optString("code"), message.optString("deviceName"), message.optString("version"))
            "open", "retry" -> connect()
            "settings" -> setup.show("settings")
            "close" -> if (lab.loaded) setup.hide() else connect()
            "repair" -> repair()
            "forget" -> forget()
            "exit" -> moveTaskToBack(true)
            "keyboard" -> setup.showKeyboard()
        }
    }

    private fun scan() {
        if (scanning) return
        scanning = true
        work.execute {
            val count = discovery.scan { server, _ -> ui.post { setup.send(JSONObject().put("type", "found").put("server", serverJson(server))) } }
            val addresses = JSONArray(discovery.localNetworks().map { it.address })
            ui.post {
                scanning = false
                setup.send(JSONObject().put("type", "scanDone").put("count", count).put("addresses", addresses))
            }
        }
    }

    private fun probe(text: String) {
        val address = ServerAddress.parse(text)
        if (address == null) {
            setup.send(JSONObject().put("type", "probe").put("ok", false).put("reason", "invalid"))
            return
        }
        work.execute {
            val local = discovery.networkFor(address.host)
            val server = ServerClient(socketsOf(local?.network)).hello(address, connectMs = 3000, readMs = 5000)
            ui.post {
                val reply = JSONObject().put("type", "probe").put("ok", server != null)
                if (server != null) reply.put("server", serverJson(server)) else reply.put("reason", "none")
                setup.send(reply)
            }
        }
    }

    private fun pair(origin: String, code: String, deviceName: String, version: String) {
        val address = ServerAddress.fromOrigin(origin)
        if (address == null) {
            setup.send(JSONObject().put("type", "pairFailed").put("reason", "unreachable"))
            return
        }
        val name = deviceName.trim().ifEmpty { defaultDeviceName() }.take(80)
        work.execute {
            val local = discovery.networkFor(address.host)
            bindTo(local?.network)
            val outcome = ServerClient(socketsOf(local?.network)).claim(address, code, name)
            ui.post {
                when (outcome) {
                    is PairOutcome.Paired -> {
                        lab.reset()
                        val saved = SavedPairing(address, outcome.fingerprint, outcome.deviceId, outcome.token, name, version, System.currentTimeMillis())
                        store.save(saved)
                        pairing = saved
                        setup.send(
                            JSONObject().put("type", "paired")
                                .put("fingerprint", Pairing.readableFingerprint(outcome.fingerprint))
                                .put("state", stateJson()),
                        )
                    }
                    is PairOutcome.Refused -> setup.send(JSONObject().put("type", "pairFailed").put("reason", outcome.reason).put("why", outcome.why))
                }
            }
        }
    }

    /**
     * "Pair it again" — the server removed this device, or was reinstalled (another key):
     * the code screen for the server at the laboratory's address, with no search and no
     * other laboratory's server on the same network offered instead. Its key need not be
     * the saved one: the code proves the server (`hostProof`), and the success screen shows
     * the new fingerprint. A search when nothing answers there. The old pairing stays
     * until the new one replaces it.
     */
    private fun repair() {
        val saved = pairing ?: return setup.show("search")
        connectRun++
        work.execute {
            val local = discovery.networkFor(saved.address.host)
            bindTo(local?.network)
            val there = ServerClient(socketsOf(local?.network)).hello(saved.address, connectMs = 2500, readMs = 5000)
            ui.post {
                val extra = JSONObject()
                if (there != null) extra.put("server", serverJson(there))
                setup.show("search", extra)
            }
        }
    }

    private fun forget() {
        connectRun++
        store.clear()
        pairing = null
        lab.reset()
        setup.show("search")
    }

    // ── opening the laboratory ──────────────────────────────────────────────

    /** Finds the paired server — where it was, or wherever its key answers now — and opens the laboratory. */
    fun connect(quiet: Boolean = false) {
        val saved = pairing ?: return setup.show("search")
        val run = ++connectRun
        if (!quiet) setup.show("connecting")
        work.execute {
            val local = discovery.networkFor(saved.address.host)
            bindTo(local?.network)
            val there = ServerClient(socketsOf(local?.network)).hello(saved.address, connectMs = 2500, readMs = 5000)
            if (there != null && there.fingerprint == saved.fingerprint) {
                ui.post {
                    if (run != connectRun) return@post
                    if (there.version.isNotEmpty() && there.version != saved.serverVersion) store.moveTo(saved.address, there.version)
                    pairing = store.load() ?: saved
                    lab.open(pairing!!)
                }
                return@execute
            }
            ui.post { if (run == connectRun) setup.send(JSONObject().put("type", "searching")) }
            val moved = AtomicReference<FoundServer?>(null)
            discovery.scan(port = saved.address.port, pinned = saved.fingerprint) { server, _ ->
                if (server.fingerprint == saved.fingerprint) moved.compareAndSet(null, server)
            }
            val found = moved.get()
            ui.post {
                if (run != connectRun) return@post
                when {
                    found != null -> {
                        store.moveTo(found.address, found.version)
                        pairing = store.load()
                        bindTo(discovery.networkFor(found.address.host)?.network)
                        pairing?.let(lab::open) ?: setup.show("search")
                    }
                    // Something answers at the paired address, with another key: reinstalled — or not the laboratory.
                    there != null -> setup.show("changed", JSONObject().put("fingerprint", Pairing.readableFingerprint(there.fingerprint)))
                    else -> setup.show("offline", JSONObject().put("addresses", JSONArray(discovery.localNetworks().map { it.address })))
                }
            }
        }
    }

    fun onLabLoaded() = setup.hide()

    /** The laboratory's page itself failed to load: the server went away mid-way, or the network did. */
    fun onLabUnreachable() = connect(quiet = !setup.visible)

    /** The gateway answered "not paired": this device was removed on the server. */
    fun onLabRemoved() {
        connectRun++
        setup.show("removed")
    }

    /** The paired address presented another key. */
    fun onCertificateChanged(fingerprint: String) {
        connectRun++
        setup.show("changed", JSONObject().put("fingerprint", Pairing.readableFingerprint(fingerprint)))
    }

    /**
     * Sockets — the WebView's included — go out on the laboratory's network. A tablet
     * whose Wi-Fi has no internet keeps mobile data as its default network otherwise,
     * and 192.168.x.x would be looked for there.
     */
    private fun bindTo(network: Network?) {
        val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        try {
            manager.bindProcessToNetwork(network)
        } catch (_: Exception) {
        }
    }

    private fun socketsOf(network: Network?): SocketFactory = network?.socketFactory ?: SocketFactory.getDefault()

    private fun serverJson(server: FoundServer) = JSONObject()
        .put("origin", server.address.origin)
        .put("address", server.address.label)
        .put("version", server.version)

    // ── messages from the laboratory's page (print, save a file, open a file) ──

    fun onLabMessage(text: String) {
        val message = try {
            JSONObject(text)
        } catch (_: Exception) {
            return
        }
        when (message.optString("type")) {
            "print" -> lab.print(message.optString("title"))
            "save" -> saveFile(message.optString("name"), message.optString("mime"), message.optString("data"))
            "open" -> openFile(message.optString("name"), message.optString("mime"), message.optString("data"))
        }
    }

    private fun saveFile(name: String, mime: String, base64: String) {
        val bytes = try {
            android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
        } catch (_: Exception) {
            return
        }
        val fileName = safeFileName(name, mime)
        val type = mimeOf(fileName, mime)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            work.execute {
                val uri = Files.saveToDownloads(this, fileName, type, bytes)
                ui.post {
                    if (uri != null) notice.show(getString(R.string.saved_to_downloads, fileName), getString(R.string.open)) { view(uri, type) }
                    else Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show()
                }
            }
        } else {
            pendingSave = Triple(bytes, type, fileName)
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, fileName)
            try {
                startActivityForResult(intent, REQUEST_SAVE)
            } catch (_: ActivityNotFoundException) {
                pendingSave = null
                Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun openFile(name: String, mime: String, base64: String) {
        val bytes = try {
            android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
        } catch (_: Exception) {
            return
        }
        val fileName = safeFileName(name, mime)
        val type = mimeOf(fileName, mime)
        work.execute {
            val dir = File(cacheDir, "shared").apply { mkdirs() }
            dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24 * 3600_000L }?.forEach { it.delete() }
            val file = File(dir, fileName)
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
            ui.post { view(uri, type) }
        }
    }

    private fun view(uri: Uri, mime: String) {
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            startActivity(Intent.createChooser(intent, null))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app_to_open, Toast.LENGTH_LONG).show()
        }
    }

    private fun safeFileName(name: String, mime: String): String {
        val cleaned = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().trim('.').take(120)
        if (cleaned.isNotEmpty()) return cleaned
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "bin"
        return "space-lab-${System.currentTimeMillis()}.$extension"
    }

    private fun mimeOf(fileName: String, mime: String): String {
        if (mime.isNotBlank() && mime != "application/octet-stream") return mime
        val extension = fileName.substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
    }

    // ── choosing files for the page (and taking a photo) ─────────────────────

    fun chooseFiles(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        filesCallback?.onReceiveValue(null)
        filesCallback = callback
        val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        val mimes = types.mapNotNull { if (it.startsWith('.')) MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.drop(1)) else it }.distinct()
        val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
        when {
            mimes.isEmpty() -> pick.type = "*/*"
            mimes.size == 1 -> pick.type = mimes[0]
            else -> {
                pick.type = "*/*"
                pick.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
            }
        }
        if (params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        val extra = mutableListOf<Intent>()
        captureFile = null
        captureUri = null
        if (mimes.isEmpty() || mimes.any { it.startsWith("image/") || it == "*/*" }) cameraIntent()?.let(extra::add)
        val chooser = Intent.createChooser(pick, getString(R.string.choose_file)).putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toTypedArray())
        return try {
            startActivityForResult(chooser, REQUEST_FILES)
            true
        } catch (_: ActivityNotFoundException) {
            filesCallback = null
            false
        }
    }

    private fun cameraIntent(): Intent? {
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
        if (intent.resolveActivity(packageManager) == null) return null
        val dir = File(cacheDir, "captures").apply { mkdirs() }
        dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24 * 3600_000L }?.forEach { it.delete() }
        val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
        val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
        captureFile = file
        captureUri = uri
        intent.putExtra(MediaStore.EXTRA_OUTPUT, uri)
        intent.clipData = ClipData.newRawUri("", uri)
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return intent
    }

    @Deprecated("Activity results without androidx")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        when (requestCode) {
            REQUEST_FILES -> {
                val callback = filesCallback ?: return
                filesCallback = null
                if (resultCode != RESULT_OK) {
                    callback.onReceiveValue(null)
                    return
                }
                val uris = mutableListOf<Uri>()
                data?.clipData?.let { clip -> for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let(uris::add) }
                data?.data?.let { if (it !in uris) uris.add(it) }
                if (uris.isEmpty() && (captureFile?.length() ?: 0L) > 0L) captureUri?.let(uris::add)
                callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
            }
            REQUEST_SAVE -> {
                val (bytes, type, fileName) = pendingSave ?: return
                pendingSave = null
                val uri = data?.data
                if (resultCode != RESULT_OK || uri == null) return
                work.execute {
                    val ok = try {
                        contentResolver.openOutputStream(uri)?.use { it.write(bytes) } != null
                    } catch (_: Exception) {
                        false
                    }
                    ui.post {
                        if (ok) notice.show(getString(R.string.saved_file, fileName), getString(R.string.open)) { view(uri, type) }
                        else Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show()
                    }
                }
            }
        }
    }

    // ── links that leave the laboratory ─────────────────────────────────────

    fun openOutside(uri: Uri) {
        val intent = when (uri.scheme?.lowercase()) {
            "http", "https", "tel", "mailto", "sms", "smsto", "whatsapp", "geo" -> Intent(Intent.ACTION_VIEW, uri)
            "intent" -> try {
                Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    component = null
                    selector = null
                }
            } catch (_: Exception) {
                null
            }
            else -> null
        } ?: return
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app_to_open, Toast.LENGTH_LONG).show()
        }
    }

    // ── back, lifecycle ─────────────────────────────────────────────────────

    @Deprecated("Back without androidx")
    override fun onBackPressed() {
        if (setup.visible) {
            setup.back { handled ->
                if (handled) return@back
                if (setup.screen == "settings" && lab.loaded) setup.hide() else moveTaskToBack(true)
            }
            return
        }
        if (lab.webView.canGoBack()) lab.webView.goBack() else moveTaskToBack(true)
    }

    override fun onPause() {
        super.onPause()
        android.webkit.CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        discovery.cancel()
        work.shutdownNow()
        lab.destroy()
        setup.destroy()
        super.onDestroy()
    }

    companion object {
        const val ACTION_SETTINGS = "dev.spacea.lab.SETTINGS"
        private const val REQUEST_FILES = 1
        private const val REQUEST_SAVE = 2
    }
}
