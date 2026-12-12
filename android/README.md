# Space Lab for Android

A tablet (or phone) on the laboratory's network opens the laboratory the way a
**paired PC** does: it finds the offline server, is paired with a one-time code
from *This PC → Paired PCs*, and from then on opens the lab app straight from
the server's gateway. It is a client of the server's gateway (D21), nothing more:
no server, no connector, no data of its own. Nothing on the server or in the lab
app had to change for it.

| | |
|---|---|
| Package | `dev.spacea.lab` |
| Android | 7.0+ (minSdk 24), built for 14 (targetSdk 34) |
| Language | Kotlin, no AndroidX AppCompat — one `Activity`, two WebViews |
| Libraries | `androidx.webkit` (origin-bound bridge, document-start script), `androidx.core` (FileProvider) |

## How it works

One window, two layers:

- **The laboratory** (`LabScreen.kt`) — a WebView on `https://<server>:8443/`.
  - It trusts exactly ONE certificate key: the one pinned at pairing. Its SPKI
    fingerprint is checked in `onReceivedSslError`, the same check `main.js`
    `pinDecision` makes on a PC.
  - It sends the device's credential as the `space_device` cookie.
  - The page gets one bridge, `SpaceLabAndroid`, answered only for the paired
    origin's main frame. It covers three things a browser tab would do by
    itself:
    - **print** — Android's print service, A4 first. `window.print()` does
      nothing in a WebView. The lab app's print service puts the job in
      `#print-root` and takes it away at `afterprint`, so the bridge makes
      `print()` behave as a browser's, which blocks the page until its dialog
      closes:
      - WebView's OWN `afterprint` (sent each time it draws the job for the
        dialog, again on every change of paper or printer) is held back; the
        app sends one when the dialog closes.
      - A page timer that comes due while the dialog is open is held and run
        after that `afterprint` — or the print service's 60-second safety net
        would take the job away while the person is still choosing a printer,
        and the screen would print instead of the report.
      `tools/page-bridge.test.mjs` holds both to it.
    - **save a file** the page made — Downloads, in `Space Lab/`.
    - **open a file** in another app.
- **The app's own screens** (`SetupScreen.kt` + `assets/setup/`) — local pages
  served at `https://appassets.androidplatform.net/assets/setup/`.
  - Screens: find the server, the code, paired, connecting, can't reach,
    removed, fingerprint changed, settings.
  - Arabic and English.
  - Plain ES2015 under a CSP with no inline script.
  - They talk to the activity through `SpaceLabNative.post(json)`, and the
    activity answers through `spaceLab.receive(msg)`.

### Pairing: what is typed, what is checked

Pairing is the desktop's protocol (`desktop/server/pairing.js`), in Kotlin in
`Pairing.kt`. The vectors in `PairingTest` are made by the server's own code.

1. **Finding the server.** Every address of the device's /24 is asked
   `GET /host/hello` on port 8443 (64 at a time, about 3 s), on the Wi-Fi or
   Ethernet network itself. A tablet whose Wi-Fi has no internet keeps mobile
   data as its default network, so the app binds the process to the LAN
   (`bindProcessToNetwork`).
   - One server found → the code screen opens by itself.
   - Several → the person chooses.
   - None → a list of what to check, and "type the address yourself".
2. **The code.** 12 characters in three groups of four, as the server PC shows
   it. Look-alikes are folded (O→0, I/L→1). The code is sent the moment the
   12th character is typed.
3. **The claim.** `POST /host/pairing/claim` sends a proof made from the code,
   a fresh nonce and the certificate fingerprint the TLS connection presented —
   the code itself never travels. The server answers with its own proof,
   checked before anything is saved: a machine that does not know the code
   cannot pose as the server.
4. **Saved.** Address, fingerprint, device id and token are kept in the app's
   preferences. The token is sealed with an AndroidKeyStore AES-GCM key, and
   `allowBackup` is off.

### Opening the laboratory every day

`MainActivity.connect()`:

1. Asks the saved address for `/host/hello` and compares the key it presents
   with the pin. If they match, the lab opens.
2. If the server is not there (the PC took another IP from the router), the
   app looks for the **pinned key** on the network and moves to wherever it
   answers. Nobody types anything.
3. If another key answers at the address, the app shows *the fingerprint
   changed* (a reinstalled server, or not the laboratory). Nothing is opened.
4. A `401` from the gateway means the device was removed on the server. The
   app shows *removed* and offers to pair again.

*Pair it again* (removed, or fingerprint changed) goes straight to the code
screen of the server at the laboratory's address — no search, so another
laboratory's server on the same network is never offered instead. Its key need
not be the saved one: the code proves the server, and the success screen shows
the new fingerprint. The old pairing stays until the new one replaces it.
5. If nothing answers, the app shows *can't reach the server*, with a retry
   every 15 s.

Deep link: `spacelab://pair?host=192.168.1.10&code=K7QM4XPA9RTE` probes the
host and fills in the code. A QR could carry it. The launcher's long-press
offers *Pairing settings*.

## Building

Android Studio's JDK and the Android SDK; nothing else.

```bat
cd android
set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
gradlew assembleDebug testDebugUnitTest
node tools/page-bridge.test.mjs
```

`local.properties` (not committed) names the SDK: `sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`.

### A signed release

The release key lives **outside this repository** (it is public on GitHub), in
`C:\SpaceLab-release\android-signing\`. That folder holds:

- the keystore,
- `signing.properties` with `storeFile`, `storePassword`, `keyAlias`,
  `keyPassword`.

Point the build at it in `local.properties`:

```properties
spaceLab.signing=C\:\\SpaceLab-release\\android-signing\\signing.properties
```

or with `SPACE_LAB_ANDROID_SIGNING`. Then run `gradlew assembleRelease`. The
APK is `app/build/outputs/apk/release/app-release.apk`.

**Never lose that key.** An update must be signed with the same key, or Android
refuses to install it over the old app, and every tablet would have to be
uninstalled and paired again. Keep a copy of the folder somewhere else (the
owner's Drive).

Raise `versionCode` (and `versionName`) in `app/build.gradle.kts` for every
release.

## Trying it against a real gateway

`tools/test-gateway.js` runs the desktop server's OWN gateway, pairing store and
certificate code in front of `dist/lab/browser` and a lab API, without installing
a server:

```bat
node android/tools/test-gateway.js --port=18443 --api=5010 --control=18444
```

- It prints the fingerprint and a pairing code.
- `curl 127.0.0.1:18444/code` makes another code; `/devices` and
  `/revoke/<id>` do what they say.
- The emulator reaches the gateway at `10.0.2.2`. The scan asks port 8443
  only, so type `10.0.2.2:18443` (*Change* → *type the address*). On a PC
  with a laboratory server installed, the scan finds THAT one on 8443 and opens
  its code screen by itself — type no code there.
- `--new-key` makes it look like a reinstalled server.

The emulator image (android-34 google_apis x86_64) carries WebView 113; real
tablets update theirs from Play. On this PC it runs best at 1280x800, density
160, 3 cores. It has died (exit 139) a minute or two after the sign-in page's
video played, with either GPU mode — the emulator's media path, not the app:
nothing in the app's log. Right after a cold boot, Android may also kill any
WebView app while Play services restarts (`depends on provider … FontsProvider
in dying proc`); open it again.

The live pairing test runs against it:

```bat
set SPACE_LAB_TEST_GATEWAY=127.0.0.1:18443
set SPACE_LAB_TEST_CODE=<code>
set SPACE_LAB_TEST_FINGERPRINT=<fingerprint>
gradlew testDebugUnitTest
```

Without those variables it is skipped.

## Selling it

Each tablet is one more paired device, so it counts against the licence's
`maxDevices`: no subscription of its own. An unlimited licence (empty
`maxDevices`) takes as many as the laboratory wants.

Outside the laboratory's network (a phone at home, a branch), the way in is
Space Link (D38), not this app.
