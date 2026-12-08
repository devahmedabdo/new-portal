// @ts-check
'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');

const { dataDirOnDrive, laboratoryIn } = require('../../server/data-location');

/**
 * WHERE the laboratory's data goes, chosen at installation (D39) — this PC's
 * drives as the setup screen offers them, and the one it picks by itself.
 *
 * The data folder is everything a laboratory is (server/data-location.js), so
 * it goes on a drive a Windows reinstall does not format: another local disk
 * or partition when the PC has one (`D:\SpaceLab\server`). Never a USB disk,
 * which is unplugged with the laboratory on it, and never a drive without
 * NTFS permissions (FAT32, exFAT). Windows' own drive is always offered: some
 * PCs have nothing else.
 *
 * Each drive also says whether it already HOLDS a laboratory — Windows was
 * reinstalled over a PC whose data sat on D:, or the server was removed and
 * is installed again — and that drive is the one picked: the setup then
 * continues with it instead of making a new one.
 */

/** Free space a drive needs for the installer to pick it by itself: a laboratory's years of results, uploads and 14 backups. */
const SUGGEST_FREE_BYTES = 20 * 1024 ** 3;

/**
 * @typedef {{
 *   letter: string,
 *   label: string,
 *   fileSystem: string,
 *   freeBytes: number | null,
 *   sizeBytes: number | null,
 *   system: boolean,
 *   external: boolean,
 * }} Drive
 *
 * @typedef {Drive & { folder: string, found: import('../../server/data-location').FoundLaboratory | null }} DataPlace
 */

/**
 * This PC's local disks (`DriveType = 3`) with the disk each sits on: USB is
 * the bus of an external disk, and of a stick Windows calls "fixed". Read with
 * CIM, which needs no administrator.
 */
function drivesScript() {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$out = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
  $ld = $_
  $bus = ''
  $media = ''
  foreach ($p in @(Get-CimAssociatedInstance -InputObject $ld -ResultClassName Win32_DiskPartition)) {
    $d = Get-CimAssociatedInstance -InputObject $p -ResultClassName Win32_DiskDrive | Select-Object -First 1
    if ($d) { $bus = [string]$d.InterfaceType; $media = [string]$d.MediaType; break }
  }
  [pscustomobject]@{ letter = [string]$ld.DeviceID; label = [string]$ld.VolumeName; fs = [string]$ld.FileSystem; free = [double]$ld.FreeSpace; size = [double]$ld.Size; bus = $bus; media = $media }
})
ConvertTo-Json -InputObject $out -Compress -Depth 3
`;
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * The drives as the script reports them. Pure.
 *
 * @param {string} text the script's JSON
 * @param {string} [systemDrive] Windows' drive, `C:`
 * @returns {Drive[]}
 */
function parseDrives(text, systemDrive = process.env.SystemDrive ?? 'C:') {
  const parsed = JSON.parse(text.trim() || '[]');
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const system = systemDrive.trim().slice(0, 2).toUpperCase();
  const bytes = (/** @type {unknown} */ value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
  return list
    .map((item) => {
      const letter = String(item?.letter ?? '').trim().toUpperCase();
      return {
        letter,
        label: String(item?.label ?? '').trim(),
        fileSystem: String(item?.fs ?? '').trim().toUpperCase(),
        freeBytes: bytes(item?.free),
        sizeBytes: bytes(item?.size),
        system: letter === system,
        external: /usb|1394/i.test(String(item?.bus ?? '')) || /external|removable/i.test(String(item?.media ?? '')),
      };
    })
    .filter((drive) => /^[A-Z]:$/.test(drive.letter))
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

/** A drive the data may go on: a local disk with NTFS permissions — or Windows' own, always. */
function usable(/** @type {Drive} */ drive) {
  return drive.system || (!drive.external && /^(NTFS|REFS)$/.test(drive.fileSystem));
}

/**
 * Where the data would go on each usable drive, and what is there already.
 * Windows' drive is always in the list — read by itself when the listing
 * failed — so an installation never has nowhere to go.
 *
 * @param {Drive[]} drives
 * @param {{ systemDrive?: string, find?: (dataDir: string) => import('../../server/data-location').FoundLaboratory | null, free?: (drive: string) => number | null }} [options]
 * @returns {DataPlace[]}
 */
function dataPlaces(drives, { systemDrive = process.env.SystemDrive ?? 'C:', find = laboratoryIn, free = freeOn } = {}) {
  const system = systemDrive.trim().slice(0, 2).toUpperCase();
  const list = drives.filter(usable);
  if (!list.some((drive) => drive.letter === system)) {
    list.unshift({ letter: system, label: '', fileSystem: 'NTFS', freeBytes: free(system), sizeBytes: null, system: true, external: false });
  }
  return list.map((drive) => {
    const folder = dataDirOnDrive(drive.letter, system);
    return { ...drive, folder, found: find(folder) };
  });
}

/**
 * The drive the installer picks: the one holding a laboratory (the most
 * recently seen, if two do); else the other local drive with the most room,
 * when it has enough; else Windows' own.
 *
 * @param {DataPlace[]} places
 * @returns {string | null} its letter
 */
function suggestedDrive(places) {
  const found = places.filter((place) => place.found).sort((a, b) => String(b.found?.lastSeen ?? '').localeCompare(String(a.found?.lastSeen ?? '')));
  if (found.length) return found[0].letter;
  const roomy = places.filter((place) => !place.system && (place.freeBytes ?? 0) >= SUGGEST_FREE_BYTES).sort((a, b) => (b.freeBytes ?? 0) - (a.freeBytes ?? 0));
  if (roomy.length) return roomy[0].letter;
  return places.find((place) => place.system)?.letter ?? places[0]?.letter ?? null;
}

/** Free space on a drive, from Node itself: Windows' drive when the listing failed. */
function freeOn(/** @type {string} */ drive) {
  try {
    const stats = fs.statfsSync(`${drive}\\`);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

/**
 * This PC's drives (`drivesScript`), unelevated. An empty list when they
 * cannot be read: `dataPlaces` then offers Windows' drive alone, as before D39.
 *
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<Drive[]>}
 */
function readDrives({ timeoutMs = 20_000 } = {}) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', drivesScript()], { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', () => {
      clearTimeout(timer);
      resolve([]);
    });
    child.on('exit', () => {
      clearTimeout(timer);
      try {
        resolve(parseDrives(out));
      } catch {
        resolve([]);
      }
    });
  });
}

module.exports = { SUGGEST_FREE_BYTES, dataPlaces, drivesScript, parseDrives, readDrives, suggestedDrive, usable };
