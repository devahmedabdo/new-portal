<#
  Empties a laboratory's PATIENT side on its offline server - every patient, visit,
  test, result, invoice and payment, restored or entered by hand - so an old
  system's data can be restored into it again from clean.

  For a laboratory that holds nothing of its own yet (a test patient or two):
  what it deletes cannot be brought back except from a backup.

  KEPT: the laboratory's settings, users and roles, its catalogue and price list,
  doctors, expenses, daily closings, analysers and licence. What a restore added
  to the catalogue (tests, doctors, expenses, prices) is taken away afterwards by
  the Restore page's own "Delete restored data".

  On the laboratory's server PC, in PowerShell as Administrator:
    powershell -ExecutionPolicy Bypass -File .\wipe-lab-patients.ps1          # counts only
    powershell -ExecutionPolicy Bypass -File .\wipe-lab-patients.ps1 -Wipe    # asks, then deletes
#>
param(
  [switch]$Wipe,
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
const [serverRoot, dataDir, mode] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
const secrets = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets', 'secrets.json'), 'utf8'));
const { MongoClient } = require(path.join(serverRoot, 'node_modules', 'mongodb'));
const mongod = { port: 27117, replSet: 'spacelab', ...(config.mongod || {}) };
const uri = process.env.WIPE_TEST_URI || `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${mongod.port}/${config.database || 'spacelab'}?replicaSet=${mongod.replSet}&authSource=admin`;

const linked = { $or: [{ visit: { $exists: true, $ne: null } }, { patient: { $exists: true, $ne: null } }] };
/** Children first, so a run cut off half way leaves nothing pointing at a deleted record - and simply runs again. */
const STEPS = [
  ['critical_value_alerts', {}],
  ['results', {}],
  ['visit_items', {}],
  ['payments', { invoice: { $exists: true } }],
  ['insurance_claims', {}],
  ['invoices', {}],
  ['lab_whatsapp_messages', linked],
  ['instrument_messages', { visit: { $exists: true, $ne: null } }],
  ['patient_result_links', {}],
  ['patient_access_codes', {}],
  ['record_merges', {}],
  ['record_merge_jobs', {}],
  ['visits', {}],
  ['patients', {}],
];

(async () => {
  const client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 8000 });
  const db = client.db();
  try {
    const tenants = await db.collection('tenants').find({}, { projection: { _id: 1 } }).toArray();
    for (const { _id: tenantId } of tenants) {
      const patients = db.collection('patients');
      const visits = db.collection('visits');
      console.log(`Patients: ${await patients.countDocuments({ tenantId })}  (restored ${await patients.countDocuments({ tenantId, 'restoredFrom.system': { $exists: true } })}, entered here ${await patients.countDocuments({ tenantId, 'restoredFrom.system': { $exists: false } })})`);
      console.log(`Visits:   ${await visits.countDocuments({ tenantId })}  (restored ${await visits.countDocuments({ tenantId, 'restoredFrom.system': { $exists: true } })}, entered here ${await visits.countDocuments({ tenantId, 'restoredFrom.system': { $exists: false } })})`);
      for (const [name, filter] of STEPS) {
        const count = await db.collection(name).countDocuments({ tenantId, ...filter });
        if (count) console.log(`  ${name.padEnd(24)} ${count}`);
      }
      if (mode !== 'wipe') continue;

      console.log('');
      for (const [name, filter] of STEPS) {
        const { deletedCount } = await db.collection(name).deleteMany({ tenantId, ...filter });
        if (deletedCount) console.log(`Deleted ${String(deletedCount).padStart(7)}  ${name}`);
      }
      // Numbering from the start again: the next restore puts it after its own numbers.
      for (const [collection, prefix] of [['visits', 'V'], ['invoices', 'INV'], ['patients', 'P']]) {
        await db.collection('code_counters').updateOne({ _id: `${collection}:tenantId=${tenantId}:${prefix}` }, { $set: { seq: 0 } }, { upsert: true });
      }
      const now = new Date();
      await db.collection('audit_logs').insertOne({
        action: 'delete',
        module: 'patients',
        tenantId,
        newData: { wiped: 'every patient, visit, result, invoice and payment', by: process.env.USERNAME || '' },
        userAgent: 'Space Lab Server (administration)',
        createdAt: now,
        updatedAt: now,
      }).catch(() => undefined);
      console.log('');
      console.log('Done. Now in the lab app: Restore page > "Delete restored data" (if the card is there),');
      console.log('then delete the old read from the list, upload the file again and start the restore.');
    }
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error('Failed: ' + (error && error.message ? error.message : error));
  process.exit(1);
});
'@

function Invoke-Wipe([string]$mode) {
  $file = Join-Path $env:TEMP ('wipe-lab-patients-' + [guid]::NewGuid().ToString('N') + '.js')
  [IO.File]::WriteAllText($file, $js, (New-Object Text.UTF8Encoding($false)))
  try {
    # To the screen: a function returns whatever it does not show, and the counts would become its answer.
    & $node $file $serverRoot $DataDir $mode | Out-Host
    return [int]$LASTEXITCODE
  } finally {
    Remove-Item $file -ErrorAction SilentlyContinue
  }
}

$code = Invoke-Wipe 'count'
if ($code -ne 0 -or -not $Wipe) {
  if (-not $Wipe) { Write-Host ''; Write-Host 'Nothing was changed. Run again with -Wipe to delete all of the above.' }
  exit $code
}
Write-Host ''
Write-Host 'This deletes ALL of the above. Only a backup can bring it back.' -ForegroundColor Yellow
$answer = Read-Host 'Type WIPE to go on'
if ($answer -cne 'WIPE') { Write-Host 'Stopped. Nothing was changed.'; exit 1 }
exit (Invoke-Wipe 'wipe')
