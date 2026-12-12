package dev.spacea.lab

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.net.Inet4Address
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** A network the laboratory server can be on (Wi-Fi or Ethernet), and this device's IPv4 address on it. */
data class LocalNetwork(val network: Network?, val address: String, val prefixLength: Int)

/**
 * Finds the laboratory server on the local network: every address of this
 * device's /24 (a wider subnet is narrowed to the /24 around it — 65,000
 * probes would take minutes), asked `/host/hello` on the gateway's port.
 * The server has no announcement of its own (ARCHITECTURE.md: "host discovery
 * not built"), and a lab network is small, so a scan of ~3 seconds is the
 * smooth way: nothing to type but the code.
 *
 * Every socket is made on the LAN network itself: a tablet whose Wi-Fi has no
 * internet keeps mobile data as its default network, and a plain socket to
 * 192.168.x.x would go out on that.
 */
class Discovery(private val context: Context) {
    private val cancelled = AtomicBoolean(false)

    /** Wi-Fi and Ethernet networks with an IPv4 address — never mobile data. */
    fun localNetworks(): List<LocalNetwork> {
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        @Suppress("DEPRECATION")
        val networks = manager.allNetworks
        return networks.flatMap { network ->
            val caps = manager.getNetworkCapabilities(network) ?: return@flatMap emptyList()
            val lan = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            if (!lan) return@flatMap emptyList()
            val links = manager.getLinkProperties(network)?.linkAddresses ?: return@flatMap emptyList()
            links.mapNotNull { link ->
                val ip = link.address
                if (ip is Inet4Address && !ip.isLoopbackAddress && !ip.isLinkLocalAddress) LocalNetwork(network, ip.hostAddress ?: return@mapNotNull null, link.prefixLength) else null
            }
        }.distinctBy { it.address }
    }

    /** The LAN network an address belongs to — or the first LAN network, when it is on none (a routed subnet). */
    fun networkFor(host: String): LocalNetwork? {
        val all = localNetworks()
        return all.firstOrNull { inSubnet(host, it.address, it.prefixLength) } ?: all.firstOrNull()
    }

    fun cancel() = cancelled.set(true)

    /**
     * Asks every address of the local /24s, `parallel` at a time, and reports each
     * server as it answers. Returns how many were found, or -1 when the device is
     * on no LAN at all. `pinned`: stop at the first server with this fingerprint.
     */
    fun scan(port: Int = ServerAddress.DEFAULT_PORT, pinned: String? = null, parallel: Int = 64, onFound: (FoundServer, LocalNetwork) -> Unit): Int {
        cancelled.set(false)
        val networks = localNetworks()
        if (networks.isEmpty()) return -1
        val pool = Executors.newFixedThreadPool(parallel)
        val found = java.util.concurrent.ConcurrentHashMap<String, FoundServer>()
        try {
            for (local in networks) {
                val client = ServerClient(local.network?.socketFactory ?: javax.net.SocketFactory.getDefault())
                for (host in candidates(local.address, local.prefixLength)) {
                    pool.execute {
                        if (cancelled.get()) return@execute
                        val server = client.hello(ServerAddress(host, port)) ?: return@execute
                        if (found.putIfAbsent(server.address.origin, server) == null) {
                            onFound(server, local)
                            if (pinned != null && server.fingerprint == pinned) cancelled.set(true)
                        }
                    }
                }
            }
        } finally {
            pool.shutdown()
            pool.awaitTermination(30, TimeUnit.SECONDS)
            pool.shutdownNow()
        }
        return found.size
    }

    companion object {
        /** Every other host of the /24 around `address` (or of the subnet, when it is narrower). */
        fun candidates(address: String, prefixLength: Int): List<String> {
            val own = toInt(address) ?: return emptyList()
            val prefix = prefixLength.coerceIn(24, 30)
            val mask = if (prefix == 0) 0 else (-1 shl (32 - prefix))
            val network = own and mask
            val size = 1 shl (32 - prefix)
            return (1 until size - 1).map { network + it }.filter { it != own }.map(::fromInt)
        }

        fun inSubnet(host: String, address: String, prefixLength: Int): Boolean {
            val a = toInt(host) ?: return false
            val b = toInt(address) ?: return false
            val mask = if (prefixLength <= 0) 0 else (-1 shl (32 - prefixLength.coerceAtMost(32)))
            return (a and mask) == (b and mask)
        }

        private fun toInt(ip: String): Int? {
            val parts = ip.split('.')
            if (parts.size != 4) return null
            var n = 0
            for (part in parts) {
                val v = part.toIntOrNull() ?: return null
                if (v !in 0..255) return null
                n = (n shl 8) or v
            }
            return n
        }

        private fun fromInt(n: Int): String = "${n ushr 24 and 255}.${n ushr 16 and 255}.${n ushr 8 and 255}.${n and 255}"
    }
}
