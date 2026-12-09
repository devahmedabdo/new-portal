# Space Lab — operations runbook

For the people who set laboratories up and keep them running: the platform's operators (the
portal) and support staff on site. How each edition is installed, licensed, updated, backed up,
restored and moved online — step by step, with who does what. The *why* behind each step is in
[ARCHITECTURE.md](ARCHITECTURE.md); building releases is in [../README.md](../README.md).

Commands are for `cmd.exe`, run **as administrator** where it says so.

**The server's data folder** is `D:\SpaceLab\server` (or another drive's) on a PC that has a
second drive, else `C:\ProgramData\SpaceLab\server` — the setup chooses it at installation (D39),
and `C:\ProgramData\SpaceLab\data-location.json` says which. Where this runbook writes
`C:\ProgramData\SpaceLab\server`, read that folder.

## The four editions

| A laboratory that… | Its PCs run | Where its records live |
|---|---|---|
| works online | the desktop app, **Online** | the cloud |
| has one PC, no internet | the desktop app, **This PC is the laboratory's server** | that PC |
| has several PCs, no internet | the server PC as above **serving the network**; every other PC **Connect to the laboratory's server** | the server PC |

Analysers connect to whichever PC runs the connector for them, in every edition.

## An online laboratory

1. **Portal** → Customers → *Add* (the laboratory and its first administrator).
2. On each PC: install `Space Lab Setup x.y.z.exe` → *The laboratory works online* → the
   laboratory's address.

### Working without internet: a copy on one PC of each branch (D37)

1. On the branch PC that is always on (the reception's, usually): the lab app → *This PC* →
   *Working without internet* → choose **the branch this PC is in** → *Keep a copy on this PC*. The
   shell installs the server as a copy (Windows asks once) and registers it.
2. On the branch's other PCs, the analysers' PC included: *Pair with the branch's copy*, with the
   address and a code the copy's PC shows. Nothing changes on the analysers.
3. **One copy per branch.** Keeping a copy on another PC of the same branch REPLACES the first — the
   way to move it to a new PC. The old one sends what it still holds, then stops.
4. **A week at most without internet.** Past a week from the last time the copy reached the
   laboratory online, the branch can still look and print but not register or enter results; the
   week starts over as soon as the internet is back. The analysers' results wait on their PC.

**Once, on the platform, before the first release that carries this (2026-12-03):** the cloud lab
API needs the lease key, or no copy can work without the internet at all.

1. `bash tools/setup-copy-lease-key.sh` (Git Bash): makes `~/.space-lab/copy-lease/copy-lease-1.pem`
   on the server, names it in `~/lab/.env`, and prints a line.
2. Paste that line into `COPY_LEASE_PUBLIC_KEYS` (`space-sass/libs/common/src/license/license-keys.ts`).
3. `bash tools/deploy-lab.sh --backend`, then build the server bundle and the app.

## An offline laboratory — first installation, with an activation key

For a laboratory whose server PC can reach the internet **while it is being installed** (it may
work offline for ever after). One download, one key, no USB stick and no licence file.

**The platform:**

1. **Portal** → Customers → *Reserve for an offline server*: the code and the name.
2. On the customer's page, *Licences* → **Create an activation key**: the licence it will give —
   *One PC* or *Server for the laboratory's PCs* (and how many), the last day, features, users,
   branches. The key (`SLK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`) is shown **once**: copy it and send it to
   the laboratory with the link to `Space Lab Setup x.y.z.exe` (an installer that carries the
   server — see the README, *Releasing*).

**The laboratory, on its server PC** — download, install, activate (D24):

1. Run `Space Lab Setup x.y.z.exe`. It installs with no questions and opens on **Activate this
   laboratory**.
   **Where the laboratory's data is kept** is first on that card: the PC's drives, with another
   one than Windows' already chosen when it has room (`D:` → `D:\SpaceLab\server`). Leave it
   there unless the drive is wrong — on Windows' drive the data is lost the day Windows is
   reinstalled over a format. A USB disk is never offered.
2. Paste the **activation key**. The laboratory's name appears under it (looked up online); a key
   that is wrong, cancelled or already used says so. Then the owner's **username and password**.
3. **Activate** → Windows asks for administrator rights → a few minutes. The server is installed
   and **licensed online** by itself — for one PC or serving the network, as the key's licence
   says.

Activation also takes the **platform library** (D30): the analyses and report designs the portal
curates. The new laboratory starts on the platform's catalogue rather than the seed the installer
carries. Designs or analyses added in the portal later arrive by **Update the library from the
platform** — in the catalogue import and in the report designs' *Import from the library*.

Then the **recovery sheet**, shown once: the **backup administrator** (a second way in when the
owner's password is lost) and the **recovery passphrase** (it opens the backups — without it none
can be restored, and nobody, not the supplier, can recover it). The installation makes both; nobody
chooses them. *Print / save as PDF*, keep it away from the PC, then **Open the laboratory** — it
stays shut until the sheet is printed or the owner ticks that it was kept.

If the internet drops before activation finishes, the server is installed but read-only: the same
screen says why and offers **Activate** again (the owner's password once more). Failing that,
install the licence by hand (*Licence* below), or the portal operator issues one from the
activation request.

A key licenses **one** server PC. A replaced PC: the operator presses **Reset** on the key, and
it activates once more. **Revoke** stops a key at once; a licence it already gave runs to its
end date (an offline server cannot be reached to take it back).

**The licence is bound to the PC** (D36, server 1.1.12): the same server copied to another PC —
data folder, key and licence file whole — is read-only there, and the portal's *Licence alerts*
shows the copy. A new motherboard or a reinstalled Windows makes another PC: Reset the key.

**Windows reinstalled on the server PC** (it broke, it was formatted) — with the data on another
drive (D39), the laboratory is still there:

1. **On the PC:** install Space Lab. The setup finds the drive that holds the laboratory
   (*This drive holds the laboratory alnoor's data*, with the day it last ran) and offers
   **Continue with this laboratory** — no key and no password: Windows asks, the program is
   installed over the folder as it is. Patients, users and passwords, backups, paired PCs,
   WhatsApp: all as they were. **No new recovery sheet** — the one printed at the first
   installation still opens the backups.
2. The setup then reads the licence. A new Windows is a new PC to it (D36): *Its licence belongs
   to the previous Windows* — the laboratory opens read-only until:
3. **Portal → Licence alerts:** the PC is listed there (a sighting) → **Reset the key**.
4. **Back on the PC:** type the key, the owner's username and password → **Activate**.
   Without internet: the Licence page's activation request, then a licence file.
5. What was Windows' and not the laboratory's is set again on that PC: the analyser connector's
   key (*This PC → Connector*), the printers, an analyser's network (*This PC*).

With the data on `C:` (a PC with one drive, or installed before D39), the folder went with
Windows: install afresh and restore the last backup (*Backups and restoring one*).

**Moving a laboratory to another PC:**

1. **On the old PC, online:** *Licence* → **Cancel the licence on this PC** (type the laboratory's
   code). It is read-only from then on, for good; nothing is deleted. Take a backup first.
2. **Portal → Licence alerts:** the cancellation is there → **Reset the key**. (A Reset without a
   cancellation is a judgement call: the old PC still works until its licence's end date.)
3. **On the new PC:** install, activate with the same key, then bring the backup back
   (*This PC → Backups*).

## An offline laboratory — first installation, with no internet

**Before the visit (the platform):**

1. **Portal** → Customers → *Reserve for an offline server*: the code and the name. The
   laboratory is created inactive, with no users — a reservation of its id and code.
2. On the customer's page, *Own server and moving online* → **copy the server setup key**. It
   names the laboratory (id, code, name) and holds no secret.
3. Bring the **installation media** (a USB stick built with `npm run media`). MongoDB is on it,
   inside the server bundle — its README says which version. (Media built from a bundle without
   `--mongodb` says *install MongoDB 8.0 first*; then bring its installer too.)

**On the server PC (support staff, with the laboratory's owner present):**

1. Nothing to install first. The laboratory server runs the MongoDB its bundle carries, on port
   27117 with its own data folder; it does not install or use a MongoDB service. MongoDB needs
   Microsoft's Visual C++ runtime, which Windows does not include: on a PC without it the
   installation installs it from the media by itself (the progress says so). (Older media only:
   install MongoDB 8.0 with the defaults first; the app then asks which one to use.)
2. Run `Space Lab Setup x.y.z.exe` from the media.
3. The app opens on **Activate this laboratory** → *Choose the installation media folder* (the
   media's root) — an installer that carries the server asks nothing about media. It says the
   version and that it is signed — **stop if it says anything else**. Every file is checked again
   when you press Install, before anything runs; a refusal there means the media is damaged or
   altered.
4. Paste the **setup key**; then the owner's **username and password**.
5. *Serve the laboratory's other PCs on the network* — for a laboratory with several PCs (a setup
   key does not say; an activation key's licence does, and asks nothing).
6. **Install** → Windows asks for administrator rights → a few minutes.
7. The **recovery sheet**, as above: the backup administrator and the recovery passphrase the
   installation made. Print it or save it as a PDF, kept away from the PC; then **Open the
   laboratory**.

**Licence** (until then the laboratory is read-only — everyone can sign in and look, nothing new
is saved):

1. In the lab app: **Licence** → *Download the activation request* → send the file to the
   platform.
2. **Portal** → Customers → the laboratory → **Licences** → *Issue a licence* (needs the
   *Offline licences — create* permission): choose the request file, then the terms — *One PC*
   or *Server for the laboratory's PCs* (and how many PCs it may serve), the last day or *no end
   date*, every feature or the customer's package, users, branches, grace days, a note. The
   terms start from the customer's package. *Issue* saves `<code>-licence-<date>.slic`; the
   portal refuses a request from another laboratory's server, or one altered after it was made.
   Every licence issued stays listed there and can be saved again.
3. Send the `.slic` back; in the lab app: **Licence** → *Install a licence file*.

If the portal says licences cannot be issued, the admin API holds no signing key (below, *Who
keeps which secret*). The issuing machine's tool still works and follows the same rule:

```cmd
cd D:\Back-End\space-sass
npx ts-node -r tsconfig-paths/register tools/license/license-tool.ts issue --private=D:\keys\licence.pem --kid=2026-1 --request=activation-request-alnoor.json --edition=offline-host --expires=2027-12-31 --max-devices=5 --out=alnoor.slic
```

**The other PCs** (a laboratory with several):

0. **A server installed for one PC** (the laboratory adds a PC later): first the licence —
   **Portal** → the customer → *Licences* → **تعديل الترخيص** (*Change the terms*) → *Server for the
   laboratory's PCs* and how many → on the server PC, *Licence* → **Check for an update**. Then
   *This PC* → *Laboratory server* (or *Paired PCs*) → **Serve the laboratory's other PCs** → Windows
   asks → the server opens its port (8443) to private networks and restarts, about a minute. No data
   or password changes. (A server older than 1.1.3 is updated first, from the app.) The server PC's
   Windows network must be **Private**: the firewall rule is for private networks only.
1. On the server PC: in the lab app, *This PC* → *Paired PCs* → **Pair a new PC** (Windows asks
   for administrator rights) → the app's own window shows a code, valid ten minutes, and the
   server's fingerprint; the addresses to use are on the same tab.
2. On each PC: install the app → **Connect to the laboratory's server** → the address and the
   code → *Pair*. Each PC is shown in *Paired PCs*; *Remove* stops it at once.

**Analysers:** in the lab app, *Analysers → Connectors → Add connector* → the key goes into
*This PC → Analyser connector* on the PC the analyser is cabled to (see the README, *Setting up
a lab PC*).

## Renewing a licence

The same three licence steps, before the licence ends — the tray and *This PC* warn from two
weeks before. After the end date there are `graceDays` (14 by default) of full use, then
the laboratory is read-only until a licence is installed. A licence is refused if it names
another laboratory or another server; a server whose clock has been wound back is read-only
until the date is corrected.

Once the server holds a licence from the platform, there is a shorter way — the next section.

## Changing a licence: a feature added (WhatsApp), a later end date

Nothing travels by hand (ARCHITECTURE.md D28):

1. **Portal** → the customer → *Licence* → **Change the terms**. The form starts from the current
   licence; for one feature, choose *Features chosen here* and tick it (WhatsApp is under
   *Integrations*). Save. No activation request is asked for: it is the same server.
2. **The laboratory** gets it by itself within 12 hours whenever its server PC is online — or at
   once: lab app → **Licence** → **Check for an update** (an administrator; *lab profile: update*).
   The menu shows the new feature straight away; nobody signs in again.

Without internet at the laboratory: the portal's licence list has the new file
(*Download*) — install it from the same Licence page, as before.

**WhatsApp itself** then needs nothing installed: the server runs it as soon as its licence
includes it (*Settings → WhatsApp → Link number*, and scan the QR on the laboratory's phone). It
needs the internet only to send; without it, results wait and go when the PC is back online.
Removing the feature stops it. Its log is `logs\whatsapp.log`. Its data (the linked phone, its
outbox) is its own and is **not** in the laboratory's backups: after a restore on another PC, link
the number again — the laboratory's own record of what was sent is kept.

## Space Link: the laboratory from phones and branches (D38)

**Once, on the platform** (nothing in any laboratory changes):

1. At Porkbun, DNS records `A link <server>` and `A *.link <server>`.
2. `npm run link:cert` — one certificate for `link.spacea.dev` and `*.link.spacea.dev` (the
   Porkbun keys saved by `site:wildcard`).
3. `npm run link:install` — builds the relay, installs `space-link` and its nginx file, and
   checks it. `npm run link:verify` any time after: `/health` counts the laboratories connected.

**At a laboratory** (server 1.1.19 or later; the licence has Space Link — since 2026-12-04 a yearly
subscription of its own: the portal's licence form ticks *Space Link subscription* with its last day,
and the relay closes it after that day; *After the Space Link subscription ended* re-issues without it,
WhatsApp kept):

1. On the server PC: *This PC → Space Link → Switch Space Link on* (the app asks, then Windows).
   Within seconds it says **Connected**, with the laboratory's address
   (`https://<code>.link.spacea.dev`).
2. For each phone or computer: *Link a device* — the app shows a QR and a code, good for ten
   minutes. Scan the QR with the phone's camera (the link page opens with the code filled in —
   press *Link this device*), or open the address and type the code; then sign in with the
   person's own account.
3. A lost phone: *Remove* beside it. It stops at its next request.

**When it says…** *Cannot reach the platform* — the server PC's internet. *This PC's clock is
wrong* — set the date and time automatically. *The licence does not include Space Link* —
*Change the terms* in the portal, then the laboratory's *Licence → Check for an update*. A phone
shows *the laboratory's server is not connected* — the server PC is off, offline, or Space Link
is switched off there. The server's log (`logs\server.log`) has every line beginning `space link:`.

**Moving the relay to its own server:** install Node 18+ there, run
`SERVER_HOST=<new IP> bash tools/deploy-link.sh --cert` and `--install`, then point the `link` and
`*.link` records at it. Laboratories reconnect by themselves within a minute.

## Backups and restoring one

The server backs itself up, encrypted, into `C:\ProgramData\SpaceLab\server\backups` — every
day at 02:30 and keeping 14, unless the laboratory chose otherwise. A backup missed because the
PC was off is made when it is next on (server 1.1.11 on, D34; before that, a PC switched off at
night had none).

**On the server PC, *This PC → Backups*** (server 1.1.11 and an app that has the tab):

- **When**: every 6 or 12 hours, every day or every week, from a time; how many to keep here.
  *Back up now* takes one within a minute.
- **Where else** — do this for every laboratory, since a backup on the same disk does not
  survive the disk: *Add a USB stick, a disk or a folder* (the app's own folder dialog; the
  backups go into a `Space Lab backups` folder there), or *Link Google Drive* (the person signs in
  to the laboratory's Google account in the browser). Each place keeps its own number of copies
  and shows how its last copy went: *not connected* means the stick is out — plugged back in, the
  copy goes by itself, even under another drive letter. Save: Windows asks.
- **Restore a backup**: from this PC, a stick or disk, the Drive, or *Choose a backup file* (a
  stick brought from elsewhere). Pick one, type the recovery passphrase, *Restore*: the app asks,
  Windows asks, the backup is opened and checked while the laboratory runs, then the server stops
  for about a minute and comes back on it — every paired PC with it. The previous data is kept
  beside it, never deleted.

Google Drive needs, once, the platform's Google client: see the admin API's
`desktop-releases/FRONTEND.md` (*Link Google Drive* says "not available yet" until then).

By hand, without the app (**as administrator**, with the owner and the recovery passphrase):

```cmd
cd /d "C:\Program Files\SpaceLab\Server\current"
node\node.exe server\restore.js list
set OFFLINE_BACKUP_PASSPHRASE=<the recovery passphrase>
node\node.exe server\restore.js restore --file="C:\ProgramData\SpaceLab\server\backups\space-lab-2026-10-14T02-30-00-000Z.slbackup"
set OFFLINE_BACKUP_PASSPHRASE=
sc stop SpaceLabServer
node\node.exe server\restore.js use --restored=r20261015093000
sc start SpaceLabServer
```

`restore` puts the backup into a **new** database and checks it, with the server running and the
laboratory untouched; `use` (service stopped) switches to it and sets the current files aside as
`uploads.before-<name>`. The previous database is kept — nothing is deleted.

## Updating a laboratory

**The server, by the app (D29)** — the usual way. Every installer carries the laboratory server,
so once the app on the server PC has updated itself (below), the server it carries is newer than
the one installed. At its next start the app asks *Update the laboratory server to version x?* →
**Update now** → Windows asks for administrator rights → the window shows *Updating the laboratory
server…* for a few minutes and opens the laboratory again on its new screens, and a message says
how it went. *Later* leaves it in the tray (*Update the laboratory server to x…*) and in *This PC →
Updates*, and the app asks again at its next start. Choose a quiet moment: the laboratory stops
for about a minute — on a LAN host, for every paired PC too. Exactly the steps below run (the
backup, the health check, the way back by itself); the program that runs them is the server
already installed, never the copy that came with the app. The other PCs of a LAN laboratory have
no server and nothing to do. (A server on 1.1.0 or older updates the same way; its updater cannot
report back, so the app judges by the version installed afterwards.)

**The server, by hand** — from new media or a downloaded bundle, **as administrator**:

```cmd
cd /d "C:\Program Files\SpaceLab\Server\current"
node\node.exe server\update.js apply --bundle=E:\server
```

It installs the new version beside the running one (the laboratory keeps working), backs the
laboratory up into `backups\before-update`, switches, and keeps the new version only if it
comes up healthy within three minutes — otherwise it switches back by itself and prints
`"rolledBack": true`. `update.js status` shows the history; `update.js rollback` goes back by
hand. Every PC — the server PC's own window included — gets the new screens on its next reload:
they come from the server, and a screen that finds the server on another version says so and
offers to reload.

**MongoDB moves with the server.** A bundle carries its MongoDB, and the update brings it. The
data's *compatibility version* (FCV) is never raised by an update, so a rollback can always
reopen the data with the MongoDB before. A bundle more than one MongoDB release ahead of the
data (8.0 on data still at 6.0) is refused before anything stops: install the release in
between first. Once a new MongoDB release has run well for a while, raise the data to it
*(admin, the service running)* — after this, `update.js rollback` to the older MongoDB is
refused, because it could no longer open the data:

```cmd
cd /d "C:\Program Files\SpaceLab\Server\current"
node\node.exe server\mongodb.js status
node\node.exe server\mongodb.js raise-fcv
```

A server installed with a separately installed MongoDB (`--mongod`) keeps it: updates never
change it.

**The desktop app** updates itself (D27). Each PC looks for a newer release 30 seconds after the
app starts and every six hours, and says so — a Windows notification, the tray (*Update to version
x.y.z…*), and the lab app's **This PC → Updates**. Whoever is at the PC chooses *Download*, then
*Install*: the app closes, the installer shows its progress, and the app opens again in about a
minute. Results already received stay queued on the PC; the analysers are not listened to during
that minute. A PC with no internet keeps working on its version; it can still take the new
`Space Lab Setup x.y.z.exe` by hand, which is also how a PC on 1.0.0 (from before updates) moves.

Releasing one — **developer**, with the release key's media plugged in:

1. Build the release — **one command**, in `desktop/`:
   `npm run release:build -- --server=1.1.20 --app=1.0.23` (each defaults to the next patch;
   `--dry-run` shows the plan and the checks). It builds the libraries, the lab API and its
   WhatsApp gateway, the lab app (production only), the signed server bundle
   (`<day>\server-x`, its symbols beside it), puts both into the app, raises `version` in
   `package.json` (only a NEWER version is offered) and builds the installer
   (`<day>\installer-x`) under `C:\SpaceLab-release\<day>`; then it verifies the server inside
   the installer and both lab copies. One line per step; each step's output goes to
   `<day>\logs-<app>\`, and `<day>\release-<app>.txt` records versions, sizes, the three repos'
   commits and the publish commands. Before the two heavy steps it refuses to start with less
   than 6 GB of commit memory free (naming any `ng serve` or test run to close), and it runs at
   below-normal priority, every program it starts with it, so the PC stays usable while it builds.
   A failed step prints the end of its log and the `--from=<step>` that resumes there (with
   `--date=` once the day has changed). It publishes nothing.
2. `npm run release:publish -- --installer="release\Space Lab Setup x.y.z.exe" --key=E:\space-lab-update-2026-1.pem --kid=2026-1 --notes-ar="…" --notes-en="…" --upload`
   — signs it, uploads it to the platform host (`~/desktop-releases`), and reads it back as an
   installed app would. From now on every PC that looks finds it.
3. **Portal** → *Desktop app*: check the version, size and that it is signed and the installer is
   there → **Notify all customers**. Every active user of every laboratory working online gets a
   notification in the app's bell; clicking it opens *This PC → Updates* in the desktop app, or
   downloads the installer anywhere else. Once per version (sending again asks first).

The permanent download link — for a new laboratory, a website, a message — is
`https://portal.spacea.dev/api/desktop/download/latest`. It is ALWAYS the full installer.

**The update link — a light installer** (D35, 2026-11-29): `https://portal.spacea.dev/api/desktop/download/update`.
For a laboratory whose server is already on the base release: about half the download (the app
whole, and only the server files that changed). Publish one AFTER the full release of the same
version, from the build folders as electron-builder left them:

1. `node tools/light-bundle.js --full=<server-x.y.z> --base=<server of the release most laboratories run> --out=<server-x.y.z-light>`,
   then the installer built with that light bundle (as for 1.0.13-light).
2. `npm run release:publish -- --installer="<…light…\Space Lab Setup x.y.z.exe>" --channel=update --base=<the base's FULL server bundle> --key=… --kid=2026-1 --upload`

The tool refuses a light installer on the download channel, a full one on the update channel, and
a light one whose left-out files the base does not have as signed. Apps from 1.0.15 find the light
one by themselves where their server is the base (else the full one); an older app (1.0.14) only
sees the full one — send its laboratory the update link instead. On a PC with no laboratory server
installed, the light installer installs the app and says the full one is needed to install a
laboratory. Check a channel with `GET …/api/desktop/update` (portal → *Desktop app* shows both).

The app updating does not update an offline laboratory's server by itself: it **offers** the
server it carries at its next start (*The server, by the app*, above), and only applies it when
someone at the server PC says yes and Windows agrees.

**Removing the server** — on the server PC: Space Lab's settings → *Remove the server program
from this PC* (it asks, then Windows asks for administrator rights). Or *(admin)*:

```cmd
cd /d "C:\Program Files\SpaceLab\Server\current"
node\node.exe server\uninstall.js
```

It takes a last backup into `backups\before-uninstall` (and removes nothing if that fails —
`--no-backup` to go on without one), stops and unregisters the service, removes the network
rule, and deletes `C:\Program Files\SpaceLab\Server`. **The data folder
`C:\ProgramData\SpaceLab\server` is kept whole** — database, pictures, backups, licence,
secrets. Installing again over it brings the same laboratory back, with the owner's password and
the recovery passphrase it had (the ones typed in the new installation are not used). Delete the
data folder by hand only once its backups are safe elsewhere.

## Moving a laboratory online

**The platform:**

1. Customer → *Own server and moving online* → **Issue a migration key** (valid 7 days by
   default) → copy it, give it to the laboratory securely. It is shown once.

**The laboratory's administrator**, in the lab app → **Move online**, one step at a time:

1. *Connect* — paste the key.
2. *Run the checks* — everything listed must be green; each problem says what to do.
3. *Back up now* — with the recovery passphrase, so the backup is checked too.
4. *Rehearse* — the online service checks every record and saves nothing.
5. *Start copying* — type the laboratory's code. **From here the laboratory is read-only** (it
   can still be read and printed). If the copy stops, *Carry on copying*.
6. *Verify* — both sides compared; anything that changed meanwhile is copied again.
7. *Switch to online* — type the code. The laboratory is live online with the same records,
   users and passwords; this server stays, read-only, and nothing is deleted from it.

Then on **each PC**: Space Lab's settings → **Open the online laboratory on this PC** (the
analyser connector follows, with the same key; results that arrived meanwhile were kept in its
queue).

**If a move is abandoned** after copying started (*Cancel the move*, or the key expired): in the
portal, *Delete all customer data* on that customer (it holds only the partial copy), then issue a
new key and start again.

## When something is wrong

| What the PC says | What it means | What to do |
|---|---|---|
| *The laboratory cannot be reached* (a connected PC) | the server PC is off, asleep, or the network is down | wake the server PC; check both are on the laboratory's network |
| *The laboratory's server no longer knows this PC* | it was removed from *Paired PCs* | pair it again |
| *The laboratory's server has a problem* | the database or the disk | on the server PC: `C:\ProgramData\SpaceLab\server\logs` — `server.log`, `api.log`, `mongod.log` (and `whatsapp.log`) |
| *The server's program files were changed or damaged* | a file of the installed server no longer matches its release — edited, changed by an antivirus, or a disk fault — so the server will not run it (`server.log` names the file) | *Repairing the server* below; the data is not touched |
| *The licence is not valid: the laboratory is read-only* | expired, or for another laboratory or server | the licence steps above |
| A PC pairing says *The server did not answer* | the server PC's firewall drops the connection: its Windows network is **Public**, or its rule was made before 1.1.4 (bound to `current\node\node.exe`, a path Windows never matches) | on the server PC: Settings → Network → the connection → **Private**; then, **as administrator**, `"C:\Program Files\SpaceLab\Server\current\node\node.exe" "C:\Program Files\SpaceLab\Server\current\server\admin.js" lan` lays the rule down again, by port. On the PC: `Test-NetConnection <server> -Port 8443` must say `TcpTestSucceeded : True` |
| *Check for an update* says the platform could not be reached | the server PC has no internet | connect it and check again — or install the licence file from the portal |
| WhatsApp says *not available* although the licence includes it | the gateway is starting (seconds), or will not start | wait a minute; then `logs\whatsapp.log` and `server.log` (`whatsapp:` lines) |
| *The last backup failed* | usually the disk is full | free space; the next night's backup retries |
| A port in use (the app says so) | another program holds 4310 or 5000 (or 5103, WhatsApp's) | close it, or restart the PC |
| No administrator can sign in | the passwords are lost; nobody outside the laboratory can reset them | the backup administrator; failing that, *Administrator accounts* below |

**Administrator accounts** (the server PC, the service running): on the lab app's sign-in screen,
**This PC** (no sign-in needed) → *Laboratory server* → *Administrator accounts*. Windows asks for
administrator rights — holding them on the PC that holds the laboratory is the proof. *Temporary
password* gives one account a new password, shown once in the app's own window (with *Copy*),
never in the page; the old password stops at once and the account's open sessions end within 15
minutes (their next token renewal). Change it after signing in (Users → the account).
*Add an administrator* makes a new one with a temporary password; *Show administrators* lists
them. Each change is in the laboratory's audit log. From a console, elevated:

```cmd
"C:\Program Files\SpaceLab\Server\current\node\node.exe" "C:\Program Files\SpaceLab\Server\current\server\accounts.js" reset-password --username=owner
```

Services: `services.msc` → **Space Lab Server** (it starts by itself with Windows and restarts
itself after a failure).

**Repairing the server.** The server runs its program files only as they were released
(ARCHITECTURE.md D26): one changed, added or missing, and it starts nothing and says *damaged*.
Lay the same release down again, from its media — or from the copy the desktop app carries, in
its own folder under `resources\server-media`, when that is the same version. Run the MEDIA'S
copy, not `current\`'s: the damaged installation may refuse to run its own tools *(admin)*:

```cmd
E:\server\node\node.exe E:\server\server\update.js repair --bundle=E:\server
```

It refuses another version (that is `apply`) or another build of the same one, stops the service,
swaps the program folder for a verified copy, starts it, and prints `"ok": true` once it is
healthy. The data folder is not touched.

**An error in `api.log`** reads `…\main.jsc:1:620` rather than a file and a line: the server's
code is bytecode. Whoever builds releases decodes it with that release's symbols folder:
`node tools\decode-stack.js --symbols=<the release's symbols> api.log`.

**The platform sees a laboratory's errors without anyone asking for `api.log`.** The server keeps
what failed on it — its API's 500s and its screens' errors — and ships them every 15 minutes, signed
with its installation's key, to the portal's *Error reports*; the desktop app sends its own (a
crash, a window that died) the same way. To have those stacks read as files and lines there, put
each release's symbols on the platform once, when the release is built:

```cmd
npm run symbols:upload -- --symbols=C:\SpaceLab-release\<date>\server-<version>-symbols
```

It names the release from the bundle beside the folder, and refuses a release the platform already
holds (another build under the same version would decode every stack wrongly, without a sign) —
a rebuild takes a new version.

## Who keeps which secret

| Secret | Kept by | Never |
|---|---|---|
| The licence signing key | the admin API host, as a read-only mounted file (`LICENSE_SIGNING_KEY_FILE`, `LICENSE_SIGNING_KID`) so the portal can issue; a backup offline | in a repository, an image, an environment variable, an e-mail |
| The update signing key | the machine that builds releases | as above |
| The branch-copy lease key (D37) | the platform host, the lab API user's `~/.space-lab/copy-lease/<kid>.pem`, readable by the lab API's user only (`tools/setup-copy-lease-key.sh`) | as above; losing it costs a new key and a release |
| A release's symbols folder (`<bundle>-symbols`: the source maps of its bytecode) | the machine that builds releases, one per release, beside its bundle; and the platform's host, `~/error-symbols/<version>` (`npm run symbols:upload`), outside every folder the API serves | on media, in an installer, sent to a laboratory: it maps the bytecode back to the source |
| The recovery passphrase | the laboratory's owner, on paper | on the server PC; it cannot be recovered |
| A migration key | given once, from the platform to the laboratory | reused: it dies when the move completes or is cancelled |
| The owner's password | the laboratory | — online, the platform can reset it in the portal. **Offline it cannot**: the users live on the laboratory's own server — the backup administrator made at installation, then *Administrator accounts* on the server PC |
