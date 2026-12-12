package dev.spacea.lab

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * Every value here was made by the laboratory server's own code
 * (desktop/server/pairing.js and cert.js — the script is in android/README.md):
 * a tablet that computes one of them differently could never pair.
 */
class PairingTest {
    private val certPem = """
        -----BEGIN CERTIFICATE-----
        MIIBrDCCAVOgAwIBAgIQE58HMs/zKb+QzHJcvupZBjAKBggqhkjOPQQDAjAvMRkw
        FwYDVQQDDBBTcGFjZSBMYWIgU2VydmVyMRIwEAYDVQQKDAlTcGFjZSBMYWIwHhcN
        MjYxMjA4MDMwNTM5WhcNMzExMjA4MDMwNTM5WjAvMRkwFwYDVQQDDBBTcGFjZSBM
        YWIgU2VydmVyMRIwEAYDVQQKDAlTcGFjZSBMYWIwWTATBgcqhkjOPQIBBggqhkjO
        PQMBBwNCAAQtsiZZWhq3KBIWZpFEV8tVWKpp444Jxy4UtyBhIM2iEHlfR5NmhpGi
        XuSeyaYOpmMMkYGCZRq0Ze50Y5vdY0/do1EwTzAaBgNVHREEEzARgglsb2NhbGhv
        c3SHBH8AAAEwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4AwEwYDVR0lBAww
        CgYIKwYBBQUHAwEwCgYIKoZIzj0EAwIDRwAwRAIgGxRsnW1GQcWs+1wehDcOJ9Xd
        I7Og4190EMzDFJkQb1wCIExfgzCyjseXIZu1CuchEqKTXej4AavrCn4PDkVbcxeA
        -----END CERTIFICATE-----
    """.trimIndent()

    private val fingerprint = "alSDelR6XqbLaXn6VGwVzOcUBrh0qofryyJRnqyoy6w="
    private val code = "k7qm-4xpa 9rte"
    private val nonce = "n".repeat(32)
    private val deviceId = "a1b2c3d4e5f6a1b2c3d4e5f6"

    private fun certificate(): X509Certificate =
        CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(certPem.toByteArray())) as X509Certificate

    @Test
    fun `the fingerprint is the server's pin`() {
        assertEquals(fingerprint, Pairing.spkiFingerprint(certificate()))
    }

    @Test
    fun `the readable fingerprint is the one on the server's screen`() {
        assertEquals("D9A8-6YJM-F9FA-DJV9-F7X5-8V0N", Pairing.readableFingerprint(fingerprint))
        assertEquals("1CR5-AYMZ-RKMG-WCTR-FPHC-FV0H", Pairing.readableFingerprint("CzBVep/E6Q4zWH2ix+wRNluApcrvFDleg6jN8hc8YYY="))
    }

    @Test
    fun `a code is typed forgivingly`() {
        assertEquals("K7QM4XPA9RTE", Pairing.normalizeCode(code))
        assertEquals("011011", Pairing.normalizeCode(" oIl-ol1 "))
        assertTrue(Pairing.isWholeCode("K7QM4XPA9RTE"))
        assertFalse(Pairing.isWholeCode("K7QM4XPA9RT"))
        assertFalse(Pairing.isWholeCode("K7QM4XPA9RTU"))
    }

    @Test
    fun `the code key, the claim and the host's proof are the server's`() {
        assertEquals("519c569fa727431ed416e34cd4dfff1d2298a00ef9013f254ad5876b0e99c9a0", Pairing.codeKey(code).joinToString("") { "%02x".format(it) })
        assertEquals("kYI89E6BKDjuwMGOTmUutt0U3OpxP33t2bT94vJRbIY", Pairing.claimProof(code, nonce, fingerprint))
        assertEquals("uk1FqsRWxDfvOluqPvoKxomqWTBDUbnK6SgYy4DG55g", Pairing.hostProof(code, nonce, fingerprint, deviceId))
        // The same code typed another way proves the same.
        assertEquals(Pairing.claimProof(code, nonce, fingerprint), Pairing.claimProof("K7QM4XPA9RTE", nonce, fingerprint))
    }

    @Test
    fun `a nonce is one the server accepts`() {
        val nonce = Pairing.newNonce()
        assertTrue(Regex("^[A-Za-z0-9_-]{16,128}$").matches(nonce))
        assertEquals(32, nonce.length)
    }

    @Test
    fun `base64 matches the JDK in both alphabets`() {
        for (size in 0..40) {
            val bytes = ByteArray(size) { (it * 53 + 7).toByte() }
            assertEquals(java.util.Base64.getEncoder().encodeToString(bytes), Codec.base64(bytes))
            assertEquals(java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(bytes), Codec.base64Url(bytes))
            assertTrue(bytes.contentEquals(Codec.decodeBase64(Codec.base64(bytes))))
            assertTrue(bytes.contentEquals(Codec.decodeBase64(Codec.base64Url(bytes))))
        }
    }

    @Test
    fun `an address is read the way people type it`() {
        assertEquals(ServerAddress("192.168.1.10", 8443), ServerAddress.parse(" 192.168.1.10 "))
        assertEquals(ServerAddress("192.168.1.10", 9443), ServerAddress.parse("https://192.168.1.10:9443/"))
        assertEquals(ServerAddress("labserver", 8443), ServerAddress.parse("LabServer"))
        assertNull(ServerAddress.parse("192.168.1.300"))
        assertNull(ServerAddress.parse("192.168.1.10:99999"))
        assertNull(ServerAddress.parse("lab server"))
        assertNull(ServerAddress.parse(""))
        assertEquals("https://10.0.2.2:8443", ServerAddress("10.0.2.2", 8443).origin)
        assertEquals("10.0.2.2", ServerAddress("10.0.2.2", 8443).label)
        assertEquals("10.0.2.2:9000", ServerAddress("10.0.2.2", 9000).label)
    }

    @Test
    fun `the scan covers the 24 around the device, never itself`() {
        val hosts = Discovery.candidates("192.168.1.23", 24)
        assertEquals(253, hosts.size)
        assertEquals("192.168.1.1", hosts.first())
        assertEquals("192.168.1.254", hosts.last())
        assertFalse("192.168.1.23" in hosts)
        // A wide subnet is narrowed to the /24 around the device.
        val wide = Discovery.candidates("10.20.30.40", 16)
        assertEquals("10.20.30.1", wide.first())
        assertEquals(253, wide.size)
        assertTrue(Discovery.inSubnet("192.168.1.99", "192.168.1.23", 24))
        assertFalse(Discovery.inSubnet("192.168.2.99", "192.168.1.23", 24))
    }
}
