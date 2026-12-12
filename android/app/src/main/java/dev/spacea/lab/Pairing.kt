package dev.spacea.lab

import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * The pairing protocol of the laboratory server's gateway, word for word as the
 * desktop app speaks it (`desktop/server/pairing.js`, `pairing-client.js`,
 * `cert.js`). Pure functions only, so the JVM tests can hold every one of them
 * to vectors made by the server's own code (`PairingTest`).
 *
 *   client → host   claimProof = HMAC(codeKey, "claim|<nonce>|<fingerprint the client sees>")
 *   host → client   hostProof  = HMAC(codeKey, "host|<nonce>|<fingerprint the host has>|<deviceId>")
 *
 * A server in the middle with a certificate of its own makes the two
 * fingerprints differ: the host refuses the claim, and could not forge its own
 * proof. So the certificate is never trusted while pairing — the proofs decide,
 * and only then is the fingerprint kept (pinned).
 */
object Pairing {
    /** Crockford base32: no I, L, O, U. */
    const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    const val CODE_LENGTH = 12

    private val SPACES_AND_DASHES = Regex("[\\s-]")
    private val ONE_LOOKALIKES = Regex("[IL]")

    /** A code as typed: upper case, without dashes or spaces, with the look-alikes read as digits. */
    fun normalizeCode(text: String): String =
        text.uppercase(Locale.ROOT)
            .replace(SPACES_AND_DASHES, "")
            .replace('O', '0')
            .replace(ONE_LOOKALIKES, "1")

    /** Whether a normalized code can be one the server issued. */
    fun isWholeCode(normalized: String): Boolean =
        normalized.length == CODE_LENGTH && normalized.all { it in ALPHABET }

    /** The HMAC key a code stands for: SHA-256 of `space-lab-pairing|<code>`. */
    fun codeKey(code: String): ByteArray = sha256("space-lab-pairing|${normalizeCode(code)}".toByteArray(Charsets.UTF_8))

    fun claimProof(code: String, clientNonce: String, fingerprint: String): String =
        hmac(codeKey(code), "claim", clientNonce, fingerprint)

    fun hostProof(code: String, clientNonce: String, fingerprint: String, deviceId: String): String =
        hmac(codeKey(code), "host", clientNonce, fingerprint, deviceId)

    /** The pin: SHA-256 of the certificate's public key (SPKI, DER), in standard base64. */
    fun spkiFingerprint(certificate: X509Certificate): String = Codec.base64(sha256(certificate.publicKey.encoded))

    /** The fingerprint as people compare it on the server's screen: groups of four, base32 of the first 15 bytes. */
    fun readableFingerprint(fingerprint: String): String {
        val bytes = Codec.decodeBase64(fingerprint).copyOf(15)
        var buffer = 0
        var count = 0
        val out = StringBuilder()
        for (byte in bytes) {
            buffer = (buffer shl 8) or (byte.toInt() and 0xff)
            count += 8
            while (count >= 5) {
                out.append(ALPHABET[(buffer shr (count - 5)) and 31])
                count -= 5
            }
            buffer = buffer and 0xff // only the bits not yet written matter
        }
        return out.chunked(4).joinToString("-")
    }

    /** 24 random bytes in base64url: what the server accepts as a nonce (16–128 of [A-Za-z0-9_-]). */
    fun newNonce(random: SecureRandom = SecureRandom()): String = Codec.base64Url(ByteArray(24).also(random::nextBytes))

    /** Compares two proofs without leaking where they differ. */
    fun same(a: String, b: String): Boolean = MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))

    private fun hmac(key: ByteArray, vararg parts: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return Codec.base64Url(mac.doFinal(parts.joinToString("|").toByteArray(Charsets.UTF_8)))
    }

    private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)
}

/** Base64 without android.util or java.util.Base64 (API 26), so the JVM tests run the same code. */
object Codec {
    private const val STANDARD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    private const val URL_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    fun base64(bytes: ByteArray): String = encode(bytes, STANDARD, pad = true)

    /** Base64url without padding — Node's `toString('base64url')`. */
    fun base64Url(bytes: ByteArray): String = encode(bytes, URL_SAFE, pad = false)

    /** Standard or URL-safe base64, padding optional. */
    fun decodeBase64(text: String): ByteArray {
        val out = java.io.ByteArrayOutputStream(text.length * 3 / 4)
        var buffer = 0
        var bits = 0
        for (c in text) {
            val value = when (c) {
                in 'A'..'Z' -> c - 'A'
                in 'a'..'z' -> c - 'a' + 26
                in '0'..'9' -> c - '0' + 52
                '+', '-' -> 62
                '/', '_' -> 63
                else -> continue // padding, line breaks
            }
            buffer = (buffer shl 6) or value
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.write((buffer shr bits) and 0xff)
            }
        }
        return out.toByteArray()
    }

    private fun encode(bytes: ByteArray, alphabet: String, pad: Boolean): String {
        val out = StringBuilder((bytes.size + 2) / 3 * 4)
        var i = 0
        while (i + 3 <= bytes.size) {
            val n = ((bytes[i].toInt() and 0xff) shl 16) or ((bytes[i + 1].toInt() and 0xff) shl 8) or (bytes[i + 2].toInt() and 0xff)
            out.append(alphabet[n shr 18 and 63]).append(alphabet[n shr 12 and 63]).append(alphabet[n shr 6 and 63]).append(alphabet[n and 63])
            i += 3
        }
        when (bytes.size - i) {
            1 -> {
                val n = (bytes[i].toInt() and 0xff) shl 16
                out.append(alphabet[n shr 18 and 63]).append(alphabet[n shr 12 and 63])
                if (pad) out.append("==")
            }
            2 -> {
                val n = ((bytes[i].toInt() and 0xff) shl 16) or ((bytes[i + 1].toInt() and 0xff) shl 8)
                out.append(alphabet[n shr 18 and 63]).append(alphabet[n shr 12 and 63]).append(alphabet[n shr 6 and 63])
                if (pad) out.append('=')
            }
        }
        return out.toString()
    }
}
