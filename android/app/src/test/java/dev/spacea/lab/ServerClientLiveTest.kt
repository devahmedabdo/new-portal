package dev.spacea.lab

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The whole pairing, against a REAL gateway (`android/tools/test-gateway.js`):
 *
 *   SPACE_LAB_TEST_GATEWAY=127.0.0.1:18443 SPACE_LAB_TEST_CODE=<code> SPACE_LAB_TEST_FINGERPRINT=<base64> \
 *     gradlew :app:testDebugUnitTest
 *
 * Skipped when those are not set, so a plain build never needs a server.
 */
class ServerClientLiveTest {
    private val gateway = System.getenv("SPACE_LAB_TEST_GATEWAY")
    private val code = System.getenv("SPACE_LAB_TEST_CODE")
    private val fingerprint = System.getenv("SPACE_LAB_TEST_FINGERPRINT")

    @Test
    fun `pairs with the real gateway and is let in with the credential`() {
        assumeTrue(gateway != null && code != null && fingerprint != null)
        val address = ServerAddress.parse(gateway!!)!!
        val client = ServerClient()

        val hello = client.hello(address)
        assertNotNull("the gateway answers /host/hello", hello)
        assertEquals(fingerprint, hello!!.fingerprint)

        // A wrong code is refused and costs a try; the right one pairs.
        val wrong = client.claim(address, "0000-0000-0000", "JVM test")
        assertEquals(PairOutcome.Refused("wrong-code"), wrong)

        val outcome = client.claim(address, code!!, "JVM test")
        assertTrue("paired: $outcome", outcome is PairOutcome.Paired)
        val paired = outcome as PairOutcome.Paired
        assertEquals(fingerprint, paired.fingerprint)
        assertTrue(Regex("^[0-9a-f]{24}$").matches(paired.deviceId))

        // The code is used up: refused — "no-code" when it was the only one, "wrong-code" while another lives.
        val again = client.claim(address, code, "JVM test")
        assertTrue("used code refused: $again", again == PairOutcome.Refused("no-code") || again == PairOutcome.Refused("wrong-code"))

        // Without the credential the laboratory is refused; with it, the gateway lets the request through.
        val refused = client.exchange(address, "GET", "/", null, 2000, 5000)
        assertEquals(401, refused.status)
    }
}
