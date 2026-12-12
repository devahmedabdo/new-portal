package dev.spacea.lab

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** What this device keeps of its pairing — the desktop app's `deployment.host`, for a tablet. */
data class SavedPairing(
    val address: ServerAddress,
    /** The pinned key: SHA-256 of the server certificate's SPKI, base64. */
    val fingerprint: String,
    val deviceId: String,
    val token: String,
    val deviceName: String,
    val serverVersion: String,
    val pairedAt: Long,
) {
    /** The gateway's device credential: the `space_device` cookie, as the desktop app sets it. */
    val credential: String get() = "$deviceId.$token"
}

/**
 * The pairing in the app's private preferences, its token encrypted with a key
 * that never leaves the Android Keystore. The app is excluded from backups
 * (`allowBackup="false"`): a token restored onto another tablet would make it
 * this one.
 */
class PairingStore(context: Context) {
    private val prefs = context.getSharedPreferences("pairing", Context.MODE_PRIVATE)

    fun load(): SavedPairing? {
        val address = ServerAddress.fromOrigin(prefs.getString("origin", null) ?: return null) ?: return null
        val token = readToken() ?: return null
        return SavedPairing(
            address = address,
            fingerprint = prefs.getString("fingerprint", null) ?: return null,
            deviceId = prefs.getString("deviceId", null) ?: return null,
            token = token,
            deviceName = prefs.getString("deviceName", "") ?: "",
            serverVersion = prefs.getString("serverVersion", "") ?: "",
            pairedAt = prefs.getLong("pairedAt", 0L),
        )
    }

    fun save(pairing: SavedPairing) {
        val editor = prefs.edit()
            .putString("origin", pairing.address.origin)
            .putString("fingerprint", pairing.fingerprint)
            .putString("deviceId", pairing.deviceId)
            .putString("deviceName", pairing.deviceName)
            .putString("serverVersion", pairing.serverVersion)
            .putLong("pairedAt", pairing.pairedAt)
            .remove("token")
            .remove("tokenSealed")
        val sealed = seal(pairing.token)
        if (sealed != null) editor.putString("tokenSealed", sealed) else editor.putString("token", pairing.token)
        editor.apply()
    }

    /** The server answered at a new address with the pinned key (its PC took another IP). */
    fun moveTo(address: ServerAddress, version: String) {
        prefs.edit().putString("origin", address.origin).putString("serverVersion", version).apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private fun readToken(): String? {
        prefs.getString("tokenSealed", null)?.let { return open(it) }
        return prefs.getString("token", null)
    }

    // ── the Keystore ────────────────────────────────────────────────────────

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    /** iv + ciphertext, base64 — or null where the Keystore fails (some devices' does), and the token is kept as is. */
    private fun seal(text: String): String? = try {
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        Codec.base64(cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8)))
    } catch (_: Exception) {
        null
    }

    private fun open(sealed: String): String? = try {
        val bytes = Codec.decodeBase64(sealed)
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_LENGTH))
        String(cipher.doFinal(bytes, IV_LENGTH, bytes.size - IV_LENGTH), Charsets.UTF_8)
    } catch (_: Exception) {
        null
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "space-lab-pairing"
        const val CIPHER = "AES/GCM/NoPadding"
        const val IV_LENGTH = 12
    }
}
