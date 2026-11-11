# Space Lab — operations runbook

For the people who set laboratories up and keep them running: the platform's operators (the
portal) and support staff on site. How each edition is installed, licensed, updated, backed up,
restored and moved online — step by step, with who does what. The *why* behind each step is in
[ARCHITECTURE.md](ARCHITECTURE.md); building releases is in [../README.md](../README.md).

Commands are for `cmd.exe`, run **as administrator** where it says so.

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
2. Paste the **activation key**. The laboratory's name appears under it (looked up online); a key
   that is wrong, cancelled or already used says so. Then the owner's **username and password**.
3. **Activate** → Windows asks for administrator rights → a few minutes. The server is installed
   and **licensed online** by itself — for one PC or serving the network, as the key's licence
   says.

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

## Backups and restoring one

Every night at 02:30 the server backs itself up, encrypted, into
`C:\ProgramData\SpaceLab\server\backups`, keeping 14. Copy that folder elsewhere regularly: a
backup on the same disk does not survive the disk. *This PC → Laboratory server* shows the last
backup; the tray warns when one fails.

To bring a backup back (**as administrator**, with the owner and the recovery passphrase):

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

**The server** — from new media or a downloaded bundle, **as administrator**:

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

1. Raise `version` in `desktop/package.json` (only a NEWER version is offered) and build the
   installer (`npm run dist`, see the README).
2. `npm run release:publish -- --installer="release\Space Lab Setup x.y.z.exe" --key=E:\space-lab-update-2026-1.pem --kid=2026-1 --notes-ar="…" --notes-en="…" --upload`
   — signs it, uploads it to the platform host (`~/desktop-releases`), and reads it back as an
   installed app would. From now on every PC that looks finds it.
3. **Portal** → *Desktop app*: check the version, size and that it is signed and the installer is
   there → **Notify all customers**. Every active user of every laboratory working online gets a
   notification in the app's bell; clicking it opens *This PC → Updates* in the desktop app, or
   downloads the installer anywhere else. Once per version (sending again asks first).

The permanent download link — for a new laboratory, a website, a message — is
`https://portal.spacea.dev/api/desktop/download/latest`.

The app updating does **not** update an offline laboratory's server: that is still
`update.js apply`, above.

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

## Who keeps which secret

| Secret | Kept by | Never |
|---|---|---|
| The licence signing key | the admin API host, as a read-only mounted file (`LICENSE_SIGNING_KEY_FILE`, `LICENSE_SIGNING_KID`) so the portal can issue; a backup offline | in a repository, an image, an environment variable, an e-mail |
| The update signing key | the machine that builds releases | as above |
| A release's symbols folder (`<bundle>-symbols`: the source maps of its bytecode) | the machine that builds releases, one per release, beside its bundle | on media, in an installer, sent to a laboratory: it maps the bytecode back to the source |
| The recovery passphrase | the laboratory's owner, on paper | on the server PC; it cannot be recovered |
| A migration key | given once, from the platform to the laboratory | reused: it dies when the move completes or is cancelled |
| The owner's password | the laboratory | — online, the platform can reset it in the portal. **Offline it cannot**: the users live on the laboratory's own server — the backup administrator made at installation, then *Administrator accounts* on the server PC |
