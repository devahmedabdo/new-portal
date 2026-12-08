<#
  Unblocks a laboratory's restore (the lab app's Restore page), on its offline server.

  Two things stop it, and each has its switch:

  -Renumber  The page says "this laboratory already uses some of the old numbers"
             and the start button is off. A visit the laboratory made itself was
             numbered INSIDE the old file's numbers (the numbering fell back into
             them when "Delete restored data" kept a visit). This moves ONLY those
             visits and their invoices to numbers after the file's, updates their
             tubes' sample IDs, puts the numbering after the file so it does not
             happen again, and frees the read waiting on the page. Nothing is deleted.
             Al-Andalus files only (their visits keep the old serial as the number).

  -Apply     "Delete restored data" keeps a restored visit the laboratory took money
             on after the restore. This cancels those payments (kept, marked
             cancelled, the invoice recounted) - also on a closed day, which the
             app refuses - so the delete takes everything the file brought.

  Without a switch it only shows what it found, and changes nothing.

  On the laboratory's server PC, in PowerShell as Administrator:
    powershell -ExecutionPolicy Bypass -File .\unblock-restore.ps1              # look only
    powershell -ExecutionPolicy Bypass -File .\unblock-restore.ps1 -Renumber    # number clash
    powershell -ExecutionPolicy Bypass -File .\unblock-restore.ps1 -Apply       # payments holding visits
#>
param(
  [switch]$Apply,
  [switch]$Renumber,
  # The data folder install.js recorded (D39: another drive than Windows', when the PC has one), else the classic one.
  [string]$DataDir = $(
    $recorded = Join-Path $env:ProgramData 'SpaceLab\data-location.json'
    $dir = if (Test-Path $recorded) { try { [string](Get-Content -Raw -Encoding UTF8 $recorded | ConvertFrom-Json).dataDir } catch { '' } } else { '' }
    if ($dir) { $dir } else { Join-Path $env:ProgramData 'SpaceLab\server' }
  )
)
$ErrorActionPreference = 'Stop'

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Run PowerShell as Administrator (right-click > Run as administrator).' -ForegroundColor Red
  exit 1
}

$configFile = Join-Path $DataDir 'server.json'
if (-not (Test-Path $configFile)) { Write-Host "No server here: $configFile" -ForegroundColor Red; exit 1 }
$config = Get-Content -Raw -Encoding UTF8 $configFile | ConvertFrom-Json
$node = $config.node
if (-not $node -or -not (Test-Path $node)) { $node = 'C:\Program Files\SpaceLab\Server\current\node\node.exe' }
$serverRoot = $config.serverRoot
if (-not $serverRoot) { $serverRoot = 'C:\Program Files\SpaceLab\Server\current\api' }

$js = @'
'use strict';
const fs = require('fs');
const path = require('path');
const [serverRoot, dataDir, ...modes] = process.argv.slice(2);
const apply = modes.includes('apply');
const renumber = modes.includes('renumber');
const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
const secrets = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets', 'secrets.json'), 'utf8'));
const { MongoClient } = require(path.join(serverRoot, 'node_modules', 'mongodb'));
const mongod = { port: 27117, replSet: 'spacelab', ...(config.mongod || {}) };
const uri = process.env.UNBLOCK_TEST_URI || `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${mongod.port}/${config.database || 'spacelab'}?replicaSet=${mongod.replSet}&authSource=admin`;

const money = (n) => Math.round(n * 100) / 100;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const when = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const codeOf = (prefix, n) => `${prefix}-${String(n).padStart(5, '0')}`;
const top = (values) => { let m = 0; for (const v of values) if (v > m) m = v; return m; };
const bottom = (values) => { let m = Infinity; for (const v of values) if (v < m) m = v; return m; };
const numberOf = (code) => (/^[A-Z]+-\d+$/.test(String(code)) ? Number(String(code).split('-')[1]) : null);
const REASON = 'Cancelled by the administration, to delete the restored data and restore again';
const AGENT = 'Space Lab Server (administration)';

/** Every number an Al-Andalus file can give a visit: its serials, and after them one per sample without one. */
function andalusNumbers(file) {
  const loaded = require(path.join(serverRoot, 'node_modules', 'mdb-reader'));
  const Reader = loaded.default || loaded;
  const rows = new Reader(fs.readFileSync(file)).getTable('samples_tbl').getData({ columns: ['int_serial'] });
  const numbers = new Set();
  let without = 0;
  for (const row of rows) {
    const n = Number(row.int_serial);
    if (Number.isInteger(n) && n > 0 && !numbers.has(n)) numbers.add(n);
    else without++;
  }
  let next = top(numbers) + 1;
  for (let i = 0; i < without; i++) numbers.add(next++);
  return numbers;
}

(async () => {
  const client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 8000 });
  const db = client.db();
  const notes = [];
  try {
    for (const { _id: tenantId } of await db.collection('tenants').find({}, { projection: { _id: 1 } }).toArray()) {
      // -- the Restore page -------------------------------------------------------
      console.log('== Restore jobs (newest first)');
      const jobs = await db.collection('restore_jobs').find({ tenantId }).sort({ createdAt: -1 }).limit(6).toArray();
      for (const job of jobs) {
        const c = (job.summary && job.summary.clashes) || {};
        console.log(`  ${when(new Date(job.createdAt))}  ${job.system}  ${job.status}  clashes: patients ${c.patients || 0}, visits ${c.visits || 0}, invoices ${c.invoices || 0}${job.fileKey ? '' : '  (file gone)'}${job.error ? '  error: ' + job.error : ''}`);
      }
      const counterIds = { V: `visits:tenantId=${tenantId}:V`, INV: `invoices:tenantId=${tenantId}:INV` };
      console.log('== Code counters');
      for (const row of await db.collection('code_counters').find({ _id: { $regex: `tenantId=${tenantId}:(V|INV|P)$` } }).toArray()) {
        console.log(`  ${String(row._id).replace(/:.*:/, ' ')}  next after ${row.seq}`);
      }

      // -- the number clash -------------------------------------------------------
      const waiting = jobs.find((job) => ['ready', 'failed'].includes(job.status) && job.fileKey);
      if (waiting && waiting.system === 'andalus') {
        const file = path.join(dataDir, 'uploads', ...String(waiting.fileKey).split('/'));
        const numbers = andalusNumbers(file);
        const highestOld = top(numbers);
        const restoredIds = (await db.collection('visits').find({ tenantId, 'restoredFrom.system': waiting.system }, { projection: { _id: 1 } }).toArray()).map((v) => v._id);
        const visitCodes = [...numbers].map((n) => codeOf('V', n));
        const invoiceCodes = [...numbers].map((n) => codeOf('INV', n));
        const clashVisits = await db.collection('visits')
          .find({ tenantId, 'restoredFrom.system': { $ne: waiting.system }, code: { $in: visitCodes } }, { projection: { code: 1, createdAt: 1, status: 1, cancelledAt: 1 } })
          .sort({ createdAt: 1 }).toArray();
        const clashInvoices = await db.collection('invoices')
          .find({ tenantId, visit: { $nin: restoredIds }, code: { $in: invoiceCodes } }, { projection: { code: 1, visit: 1, status: 1, paidAmount: 1 } })
          .toArray();
        console.log(`== The file waiting on the page: ${numbers.size} visit numbers, ${bottom(numbers)} .. ${highestOld}`);
        console.log(`   The laboratory's own records using those numbers: visits ${clashVisits.length}, invoices ${clashInvoices.length}`);
        const invoiceOfVisit = new Map(clashInvoices.filter((i) => i.visit).map((i) => [String(i.visit), i]));
        for (const v of clashVisits) {
          const inv = invoiceOfVisit.get(String(v._id));
          console.log(`  ${v.code}  ${when(new Date(v.createdAt))}  ${v.cancelledAt ? 'cancelled' : v.status}${inv ? `  ${inv.code} ${inv.status} paid ${inv.paidAmount || 0}` : ''}`);
        }
        const loneInvoices = clashInvoices.filter((i) => !i.visit || !clashVisits.some((v) => String(v._id) === String(i.visit)));
        for (const i of loneInvoices) console.log(`  ${i.code} (its visit keeps its number)  ${i.status} paid ${i.paidAmount || 0}`);

        if (renumber && (clashVisits.length || clashInvoices.length)) {
          const highestCode = async (collection, prefix) => {
            const [row] = await db.collection(collection).aggregate([
              { $match: { tenantId, code: { $regex: `^${prefix}-\\d+$` } } },
              { $group: { _id: null, top: { $max: { $toLong: { $substrCP: ['$code', prefix.length + 1, 30] } } } } },
            ]).toArray();
            return Number((row && row.top) || 0);
          };
          const counters = await db.collection('code_counters').find({ _id: { $in: Object.values(counterIds) } }).toArray();
          let next = Math.max(highestOld, await highestCode('visits', 'V'), await highestCode('invoices', 'INV'), ...counters.map((c) => Number(c.seq) || 0));
          const moved = [];
          const now = new Date();
          const session = client.startSession();
          try {
            await session.withTransaction(async () => {
              moved.length = 0;
              let n = next;
              for (const v of clashVisits) {
                const to = codeOf('V', ++n);
                await db.collection('visits').updateOne({ _id: v._id }, { $set: { code: to } }, { session });
                // Its tubes' sample IDs are `<visit code>-<n>` (or the visit's code, before 2026-12-02).
                for (const item of await db.collection('visit_items').find({ tenantId, visit: v._id, 'sample.barcode': { $exists: true } }, { projection: { 'sample.barcode': 1 }, session }).toArray()) {
                  const barcode = String(item.sample.barcode);
                  if (barcode === v.code || barcode.startsWith(v.code + '-')) {
                    await db.collection('visit_items').updateOne({ _id: item._id }, { $set: { 'sample.barcode': to + barcode.slice(v.code.length) } }, { session });
                  }
                }
                moved.push({ from: v.code, to, id: v._id });
                const inv = invoiceOfVisit.get(String(v._id));
                if (inv) {
                  const invTo = codeOf('INV', n);
                  await db.collection('invoices').updateOne({ _id: inv._id }, { $set: { code: invTo } }, { session });
                  moved.push({ from: inv.code, to: invTo, id: inv._id });
                }
              }
              for (const i of loneInvoices) {
                const invTo = codeOf('INV', ++n);
                await db.collection('invoices').updateOne({ _id: i._id }, { $set: { code: invTo } }, { session });
                moved.push({ from: i.code, to: invTo, id: i._id });
              }
              // New visits and invoices come after the old file from now on.
              for (const id of Object.values(counterIds)) {
                await db.collection('code_counters').updateOne({ _id: id }, { $max: { seq: n } }, { upsert: true, session });
              }
              // The read waiting on the page counted these clashes when it was made; there are none now.
              await db.collection('restore_jobs').updateOne(
                { _id: waiting._id },
                { $set: { 'summary.clashes.visits': 0, 'summary.clashes.invoices': 0 } },
                { session },
              );
            });
          } finally {
            await session.endSession();
          }
          await db.collection('audit_logs').insertMany(moved.map((m) => ({
            action: 'update',
            module: m.from.startsWith('V-') ? 'visits' : 'invoices',
            entityId: m.id,
            tenantId,
            oldData: { code: m.from },
            newData: { code: m.to, reason: 'Renumbered by the administration: the old file restores this number', by: process.env.USERNAME || '' },
            userAgent: AGENT,
            createdAt: now,
            updatedAt: now,
          }))).catch(() => undefined);
          console.log('   Renumbered:');
          for (const m of moved) console.log(`     ${m.from}  ->  ${m.to}`);
          notes.push(`Renumbered ${clashVisits.length} visit(s) and ${clashInvoices.length} invoice(s). Reprint the labels of any of those visits whose tubes are still waiting for results.`);
          notes.push('Now: refresh the Restore page - the start button is on.');
        } else if (clashVisits.length || clashInvoices.length) {
          notes.push('The start button is off because of the records above. Run again with -Renumber to move them after the old numbers.');
        }
      } else if (waiting) {
        console.log(`== The read waiting on the page is a "${waiting.system}" file: this script checks the numbers of Al-Andalus files only.`);
      } else {
        console.log('== No read is waiting on the page (upload the file on the Restore page first, to check its numbers).');
      }

      // -- restored visits the laboratory took money on since ---------------------
      const systems = await db.collection('visits').distinct('restoredFrom.system', { tenantId, 'restoredFrom.system': { $exists: true } });
      const own = await db.collection('visits').countDocuments({ tenantId, 'restoredFrom.system': { $exists: false } });
      console.log(`== Visits the laboratory made itself: ${own}`);
      const closed = new Set(
        (await db.collection('daily_closings').find({ tenantId, status: 'closed' }, { projection: { date: 1 } }).toArray())
          .filter((row) => row.date instanceof Date)
          .map((row) => dayKey(row.date)),
      );
      for (const system of systems) {
        const visits = await db.collection('visits').find({ tenantId, 'restoredFrom.system': system }, { projection: { _id: 1, code: 1 } }).toArray();
        const visitCode = new Map(visits.map((v) => [String(v._id), v.code]));
        const invoices = await db.collection('invoices').find({ tenantId, visit: { $in: visits.map((v) => v._id) } }, { projection: { _id: 1, code: 1, visit: 1 } }).toArray();
        const invoiceOf = new Map(invoices.map((i) => [String(i._id), i]));
        // The laboratory's own payments: saved the moment they were taken, so their
        // createdAt is within a minute of their id's time. A restored one carries its OLD date.
        const since = await db.collection('payments').aggregate([
          { $match: { tenantId, invoice: { $in: invoices.map((i) => i._id) }, cancelledAt: null } },
          { $match: { $expr: { $lt: [{ $abs: { $subtract: ['$createdAt', { $toDate: '$_id' }] } }, 60000] } } },
          { $sort: { createdAt: 1 } },
        ]).toArray();
        const claims = await db.collection('insurance_claims').countDocuments({
          tenantId,
          $or: [{ visit: { $in: visits.map((v) => v._id) } }, { invoice: { $in: invoices.map((i) => i._id) } }],
        });
        const numbers = visits.map((v) => numberOf(v.code)).filter((n) => n !== null);
        console.log(`== Restored from "${system}": ${visits.length} visits${numbers.length ? ` (${bottom(numbers)} .. ${top(numbers)})` : ''}, ${invoices.length} invoices.`);
        console.log(`   Payments taken on them AFTER the restore (they keep their visits when restored data is deleted): ${since.length}`);
        for (const p of since) {
          const inv = invoiceOf.get(String(p.invoice));
          const at = new Date(p.createdAt);
          console.log(`  visit ${visitCode.get(String(inv && inv.visit)) || '?'}  invoice ${(inv && inv.code) || '?'}  ${p.amount} (${p.method})  ${when(at)}${closed.has(dayKey(at)) ? '  [day CLOSED]' : ''}`);
        }
        if (claims) console.log(`   Insurance claims on them: ${claims} - not touched here; they keep their visits.`);

        if (!since.length) continue;
        if (!apply) {
          notes.push(`"Delete restored data" would keep ${since.length} "${system}" visit(s) for the payments above; -Apply cancels those payments.`);
          continue;
        }
        const now = new Date();
        const session = client.startSession();
        try {
          await session.withTransaction(async () => {
            for (const p of since) {
              await db.collection('payments').updateOne({ _id: p._id, cancelledAt: null }, { $set: { cancelledAt: now, cancelReason: REASON } }, { session });
            }
            for (const invoiceId of new Set(since.map((p) => String(p.invoice)))) {
              const id = invoiceOf.get(invoiceId)._id;
              const [row] = await db.collection('payments').aggregate([
                { $match: { tenantId, invoice: id, cancelledAt: null } },
                { $group: { _id: null, total: { $sum: '$amount' } } },
              ], { session }).toArray();
              const invoice = await db.collection('invoices').findOne({ _id: id }, { session });
              const paid = money((row && row.total) || 0);
              const remaining = money(Math.max(0, (invoice.patientShare || 0) - paid));
              const set = { paidAmount: paid, remainingAmount: remaining };
              if (invoice.status !== 'cancelled' && invoice.status !== 'draft') {
                set.status = paid > 0 ? (remaining <= 0 ? 'paid' : 'partially_paid') : 'issued';
              }
              await db.collection('invoices').updateOne({ _id: id }, { $set: set }, { session });
            }
          });
        } finally {
          await session.endSession();
        }
        await db.collection('audit_logs').insertMany(since.map((p) => ({
          action: 'update',
          module: 'payments',
          entityId: p._id,
          tenantId,
          newData: { cancelledAt: now, cancelReason: REASON, by: process.env.USERNAME || '' },
          userAgent: AGENT,
          createdAt: now,
          updatedAt: now,
        }))).catch(() => undefined);
        notes.push(`Cancelled ${since.length} payment(s). Now: Restore page > "Delete restored data" takes everything "${system}" brought.`);
      }
    }
  } finally {
    await client.close();
  }

  console.log('');
  if (!notes.length) console.log('Nothing holds the restore back.');
  for (const note of notes) console.log(note);
  if (!apply && !renumber) console.log('(Nothing was changed.)');
})().catch((error) => {
  console.error('Failed: ' + (error && error.message ? error.message : error));
  process.exit(1);
});
'@

$file = Join-Path $env:TEMP ('unblock-restore-' + [guid]::NewGuid().ToString('N') + '.js')
[IO.File]::WriteAllText($file, $js, (New-Object Text.UTF8Encoding($false)))
try {
  $modes = @()
  if ($Apply) { $modes += 'apply' }
  if ($Renumber) { $modes += 'renumber' }
  & $node $file $serverRoot $DataDir @modes
  $code = $LASTEXITCODE
} finally {
  Remove-Item $file -ErrorAction SilentlyContinue
}
exit $code
