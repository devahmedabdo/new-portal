package dev.spacea.lab

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.SocketFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

/** Where a laboratory server's gateway listens: `https://<host>:<port>`. */
data class ServerAddress(val host: String, val port: Int) {
    val origin: String get() = "https://$host:$port"
    /** As people read it: the port only when it is not the gateway's usual one. */
    val label: String get() = if (port == DEFAULT_PORT) host else "$host:$port"

    companion object {
        const val DEFAULT_PORT = 8443
        private val IPV4 = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$")
        private val NAME = Regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$")

        /** `192.168.1.10`, `192.168.1.10:8443`, `https://labserver:8443/` — or null when it names no host. */
        fun parse(text: String): ServerAddress? {
            var rest = text.trim()
            rest = rest.removePrefix("https://").removePrefix("http://").substringBefore('/')
            if (rest.isEmpty()) return null
            val host: String
            val port: Int
            val colon = rest.lastIndexOf(':')
            if (colon > 0) {
                host = rest.substring(0, colon)
                port = rest.substring(colon + 1).toIntOrNull() ?: return null
                if (port !in 1..65535) return null
            } else {
                host = rest
                port = DEFAULT_PORT
            }
            val ipv4 = IPV4.matchEntire(host)
            if (ipv4 != null) {
                if (ipv4.groupValues.drop(1).any { it.toInt() > 255 }) return null
            } else if (!NAME.matches(host)) {
                return null
            }
            return ServerAddress(host.lowercase(), port)
        }

        fun fromOrigin(origin: String): ServerAddress? = parse(origin)
    }
}

/** A laboratory server that answered `/host/hello`, with the key it presented. */
data class FoundServer(val address: ServerAddress, val version: String, val fingerprint: String)

sealed class PairOutcome {
    data class Paired(val address: ServerAddress, val fingerprint: String, val deviceId: String, val token: String) : PairOutcome()
    /** `reason` is the server's (`wrong-code`, `no-code`, `device-limit`, `too-many-attempts`, `bad-request`) or ours (`host-not-proved`, `unreachable`, `not-a-server`). */
    data class Refused(val reason: String, val why: String = "") : PairOutcome()
}

/**
 * The two requests a device makes BEFORE it is paired — `/host/hello` and
 * `/host/pairing/claim` — over a raw TLS socket and HTTP/1.0.
 *
 * Raw, because the claim's body must carry a proof over the certificate THIS
 * connection received, so the handshake has to finish before a byte of the
 * request is written; and HTTP/1.0, because then the server closes the
 * connection after its answer and never chunks it. The certificate is not
 * trusted here — the proofs (`Pairing`) decide, and only then is its
 * fingerprint returned to be pinned. Nothing secret is ever sent: the code
 * itself never leaves the device.
 */
class ServerClient(private val sockets: SocketFactory = SocketFactory.getDefault()) {

    /** Says what server, if any, answers at an address. Null when nothing does, or something that is not a Space Lab server. */
    fun hello(address: ServerAddress, connectMs: Int = 800, readMs: Int = 2500): FoundServer? = try {
        val response = exchange(address, "GET", "/host/hello", null, connectMs, readMs)
        val body = JSONObject(response.body)
        if (response.status == 200 && body.optString("server") == SERVER_NAME) FoundServer(address, body.optString("version"), response.fingerprint) else null
    } catch (_: Exception) {
        null
    }

    /** Pairs this device with the server at `address`, with the one-time code shown on the server. */
    fun claim(address: ServerAddress, code: String, deviceName: String): PairOutcome {
        val nonce = Pairing.newNonce(random)
        val response = try {
            exchange(address, "POST", "/host/pairing/claim", { fingerprint ->
                JSONObject()
                    .put("clientNonce", nonce)
                    .put("deviceName", deviceName.take(80))
                    .put("proof", Pairing.claimProof(code, nonce, fingerprint))
                    .toString()
            }, connectMs = 4000, readMs = 15000)
        } catch (error: Exception) {
            return PairOutcome.Refused("unreachable", describe(error))
        }
        val body = try {
            JSONObject(response.body)
        } catch (_: Exception) {
            return PairOutcome.Refused("not-a-server", "HTTP ${response.status}")
        }
        if (response.status != 200) {
            return PairOutcome.Refused(body.optString("reason").ifEmpty { "status-${response.status}" })
        }
        val deviceId = body.optString("deviceId")
        val token = body.optString("token")
        val hostProof = body.optString("hostProof")
        // The server must prove the code for the certificate THIS device sees; only then is it kept.
        if (deviceId.isEmpty() || token.isEmpty() || !Pairing.same(hostProof, Pairing.hostProof(code, nonce, response.fingerprint, deviceId))) {
            return PairOutcome.Refused("host-not-proved")
        }
        return PairOutcome.Paired(address, response.fingerprint, deviceId, token)
    }

    class Response(val status: Int, val body: String, val fingerprint: String)

    /** One request on its own connection; `body` is written only once the certificate is known. */
    fun exchange(address: ServerAddress, method: String, path: String, body: ((fingerprint: String) -> String)?, connectMs: Int, readMs: Int): Response {
        val plain = sockets.createSocket()
        try {
            plain.connect(InetSocketAddress(address.host, address.port), connectMs)
            plain.soTimeout = readMs
            val tls = tlsFactory.createSocket(plain, address.host, address.port, true) as SSLSocket
            tls.use { socket ->
                socket.startHandshake()
                val certificate = socket.session.peerCertificates.firstOrNull() as? X509Certificate
                    ?: throw SSLException("The server presented no certificate.")
                val fingerprint = Pairing.spkiFingerprint(certificate)
                val payload = body?.invoke(fingerprint)?.toByteArray(Charsets.UTF_8)
                val head = StringBuilder()
                    .append("$method $path HTTP/1.0\r\n")
                    .append("Host: ${address.host}:${address.port}\r\n")
                    .append("Accept: application/json\r\n")
                    .append("User-Agent: SpaceLabAndroid/${BuildConfig.VERSION_NAME}\r\n")
                if (payload != null) head.append("Content-Type: application/json\r\nContent-Length: ${payload.size}\r\n")
                head.append("\r\n")
                val output = socket.outputStream
                output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
                if (payload != null) output.write(payload)
                output.flush()
                val raw = readAll(socket, MAX_RESPONSE)
                return parse(raw, fingerprint)
            }
        } finally {
            try {
                plain.close()
            } catch (_: IOException) {
            }
        }
    }

    private fun readAll(socket: Socket, limit: Int): ByteArray {
        val input = socket.inputStream
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
            if (out.size() > limit) throw IOException("The answer is too long.")
        }
        return out.toByteArray()
    }

    private fun parse(raw: ByteArray, fingerprint: String): Response {
        val text = String(raw, Charsets.ISO_8859_1)
        val split = text.indexOf("\r\n\r\n")
        if (split < 0) throw IOException("No HTTP answer.")
        val head = text.substring(0, split).split("\r\n")
        val status = head.first().split(' ').getOrNull(1)?.toIntOrNull() ?: throw IOException("No HTTP status.")
        val chunked = head.drop(1).any { it.lowercase().startsWith("transfer-encoding:") && it.lowercase().contains("chunked") }
        var bytes = raw.copyOfRange(split + 4, raw.size)
        if (chunked) bytes = dechunk(bytes)
        return Response(status, String(bytes, Charsets.UTF_8), fingerprint)
    }

    private fun dechunk(bytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        var i = 0
        while (i < bytes.size) {
            val lineEnd = indexOfCrLf(bytes, i)
            if (lineEnd < 0) break
            val size = String(bytes, i, lineEnd - i, Charsets.ISO_8859_1).substringBefore(';').trim().toIntOrNull(16) ?: break
            if (size == 0) break
            val start = lineEnd + 2
            out.write(bytes, start, minOf(size, bytes.size - start))
            i = start + size + 2
        }
        return out.toByteArray()
    }

    private fun indexOfCrLf(bytes: ByteArray, from: Int): Int {
        for (i in from until bytes.size - 1) if (bytes[i] == '\r'.code.toByte() && bytes[i + 1] == '\n'.code.toByte()) return i
        return -1
    }

    companion object {
        const val SERVER_NAME = "Space Lab Server"
        private const val MAX_RESPONSE = 64 * 1024
        private val random = SecureRandom()

        /** Accepts any certificate: the proofs and the pin decide, never a certificate authority (none knows the server's). */
        private val tlsFactory: SSLSocketFactory by lazy {
            val acceptAll = object : X509TrustManager {
                override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
                override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            }
            SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(acceptAll), SecureRandom()) }.socketFactory
        }

        fun describe(error: Throwable): String = when (error) {
            is SocketTimeoutException -> "timeout"
            is UnknownHostException -> "unknown-host"
            is java.net.ConnectException -> "refused"
            is java.net.NoRouteToHostException -> "no-route"
            is SSLException -> "tls"
            else -> error.javaClass.simpleName.ifEmpty { "error" }
        }
    }
}
