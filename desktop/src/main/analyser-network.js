// @ts-check
'use strict';

const { spawn } = require('node:child_process');

/**
 * An analyser on the laboratory's network, and what THIS PC needs for it (D33).
 *
 * Connecting an analyser by TCP takes three things on the PC that holds it,
 * and each fails silently: an address on the analyser's network (the "LIS IP"
 * typed into the analyser), the port let in by Windows Firewall, and the
 * connector listening on it. The firewall is the one that costs an afternoon:
 * an analyser's network has no internet, so Windows calls it "unidentified"
 * and PUBLIC — and the rule Windows' own "allow this app" prompt makes is for
 * the networks ticked there, with a BLOCK rule for the others, which beats any
 * allow rule.
 *
 * So this module READS the PC with no rights — adapters, their addresses and
 * network type, and the firewall through its COM interface
 * (`HNetCfg.FwPolicy2`): language-neutral, unlike netsh's text, and readable
 * unelevated, unlike `Get-NetFirewallRule`, which answers a standard user with
 * no rules at all — and says what is missing. Asked to, it builds the one
 * elevated script that adds it:
 *
 *   - the port, inbound, from the ANALYSER'S ADDRESS ONLY, on any network type:
 *     one rule per port, `Space Lab Analyser (TCP <port>)`, replaced whole;
 *   - this app's own BLOCK rules switched off (never deleted, never another
 *     program's — those are named for the person to decide);
 *   - the LIS IP ADDED to the adapter the person picked: no address removed,
 *     no gateway, no change to DHCP (Windows keeps a manual address beside a
 *     DHCP one — the PC this was written on runs that way).
 *
 * Whatever an allow rule is called counts — the laboratory that asked for this
 * had let its Finecare in by hand ("Finecare LIS 8004").
 *
 * Everything the script contains is validated here first: addresses as
 * private IPv4 (an analyser's network is a LAN), the port 1024–65535, the
 * adapter one the PC reported a moment ago, and the program this process's own
 * — all quoted for PowerShell.
 */

const OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`^${OCTET}(\\.${OCTET}){3}$`);

/** @param {unknown} value */
const isIpv4 = (value) => typeof value === 'string' && IPV4.test(value);

/** @param {string} ip */
const toNumber = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/**
 * A LAN's address: 10/8, 172.16/12, 192.168/16, or link-local 169.254/16 (an
 * analyser cabled straight to the PC with no address set ends up there).
 *
 * @param {string} ip
 */
function isPrivate(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/**
 * `255.255.255.0` → 24; null for anything that is not a contiguous mask.
 *
 * @param {unknown} mask
 * @returns {number | null}
 */
function maskToPrefix(mask) {
  if (!isIpv4(mask)) return null;
  const bits = toNumber(/** @type {string} */ (mask)).toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bits)) return null;
  const zero = bits.indexOf('0');
  return zero === -1 ? 32 : zero;
}

/**
 * @param {string} a
 * @param {string} b
 * @param {number} prefix
 */
function sameNetwork(a, b, prefix) {
  const size = 2 ** (32 - prefix);
  return Math.floor(toNumber(a) / size) === Math.floor(toNumber(b) / size);
}

/** The firewall rule for one port. One per port: a second analyser on another port keeps its own. */
const ruleName = (/** @type {number} */ port) => `Space Lab Analyser (TCP ${port})`;

/**
 * @typedef {{ role: 'server' | 'client', port: number, deviceIp: string, lisIp: string, prefix: number, gateway: string | null }} NetworkInput
 */

/**
 * What the lab page sent, checked: the analyser's address, its mask and
 * gateway, the LIS IP and the port. Problems are by field, as codes the page
 * words.
 *
 * @param {unknown} raw
 * @returns {{ ok: true, value: NetworkInput } | { ok: false, problems: Record<string, string> }}
 */
function validateInput(raw) {
  const input = /** @type {Record<string, unknown>} */ (raw && typeof raw === 'object' ? raw : {});
  /** @type {Record<string, string>} */
  const problems = {};
  const role = input['role'] === 'client' ? 'client' : input['role'] === 'server' ? 'server' : null;
  if (!role) problems['role'] = 'invalid';
  const port = Number(input['port']);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) problems['port'] = 'port';
  for (const field of ['deviceIp', 'lisIp']) {
    const value = input[field];
    if (!isIpv4(value)) problems[field] = value ? 'ip' : 'required';
    else if (!isPrivate(/** @type {string} */ (value))) problems[field] = 'not-private';
  }
  const prefix = maskToPrefix(input['mask'] || '255.255.255.0');
  if (prefix === null || prefix < 8 || prefix > 30) problems['mask'] = 'mask';
  const gateway = input['gateway'] ? String(input['gateway']) : null;
  if (gateway !== null && !isIpv4(gateway)) problems['gateway'] = 'ip';
  if (!problems['deviceIp'] && !problems['lisIp']) {
    if (input['deviceIp'] === input['lisIp']) problems['lisIp'] = 'same-as-device';
    else if (prefix !== null && !problems['mask'] && !sameNetwork(String(input['deviceIp']), String(input['lisIp']), prefix)) problems['lisIp'] = 'other-network';
  }
  if (Object.keys(problems).length) return { ok: false, problems };
  return {
    ok: true,
    value: { role: /** @type {'server' | 'client'} */ (role), port, deviceIp: String(input['deviceIp']), lisIp: String(input['lisIp']), prefix: /** @type {number} */ (prefix), gateway },
  };
}

// ── reading the PC ────────────────────────────────────────────────────────────

/**
 * The PowerShell that reads the network, as an `-EncodedCommand`. No input
 * reaches it, and it needs no rights. Only the firewall rules that could
 * matter leave it: inbound, switched on, TCP or any protocol.
 */
function readScript() {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ifs = @(Get-NetIPInterface -AddressFamily IPv4)
$addresses = @(Get-NetIPAddress -AddressFamily IPv4)
$categories = @(Get-NetConnectionProfile)
$adapters = @(Get-NetAdapter | ForEach-Object {
  $a = $_
  [pscustomobject]@{
    alias = [string]$a.Name
    description = [string]$a.InterfaceDescription
    status = [string]$a.Status
    virtual = [bool]$a.Virtual
    dhcp = [string](@($ifs | Where-Object { $_.InterfaceIndex -eq $a.ifIndex })[0].Dhcp)
    category = [string](@($categories | Where-Object { $_.InterfaceIndex -eq $a.ifIndex })[0].NetworkCategory)
    addresses = @($addresses | Where-Object { $_.InterfaceIndex -eq $a.ifIndex } | ForEach-Object { [pscustomobject]@{ ip = [string]$_.IPAddress; prefix = [int]$_.PrefixLength } })
  }
})
$firewall = $null
try {
  $fw = New-Object -ComObject HNetCfg.FwPolicy2
  $firewall = [pscustomobject]@{
    domain = [bool]$fw.FirewallEnabled(1)
    private = [bool]$fw.FirewallEnabled(2)
    public = [bool]$fw.FirewallEnabled(4)
    rules = @($fw.Rules | Where-Object { $_.Direction -eq 1 -and $_.Enabled -and ($_.Protocol -eq 6 -or $_.Protocol -eq 256) } | ForEach-Object {
      [pscustomobject]@{ name = [string]$_.Name; allow = ($_.Action -eq 1); ports = [string]$_.LocalPorts; remote = [string]$_.RemoteAddresses; profiles = [int]$_.Profiles; app = [string]$_.ApplicationName }
    })
  }
} catch { }
[pscustomobject]@{ adapters = $adapters; firewall = $firewall } | ConvertTo-Json -Depth 6 -Compress
`;
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * @typedef {{ alias: string, description: string, status: string, virtual: boolean, dhcp: boolean, category: string, addresses: { ip: string, prefix: number }[] }} Adapter
 * @typedef {{ name: string, allow: boolean, ports: string, remote: string, profiles: number, app: string }} Rule
 * @typedef {{ adapters: Adapter[], firewall: { domain: boolean, private: boolean, public: boolean, rules: Rule[] } | null }} NetworkState
 */

/** @param {unknown} value */
const list = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);

/**
 * What `readScript` printed, as plain data — every field a string, number or
 * boolean of its own, whatever PowerShell made of a one-element list.
 *
 * @param {string} text
 * @returns {NetworkState}
 */
function parseState(text) {
  const raw = JSON.parse(text);
  const fw = raw.firewall;
  return {
    adapters: list(raw.adapters).map((a) => ({
      alias: String(a.alias ?? ''),
      description: String(a.description ?? ''),
      status: String(a.status ?? ''),
      virtual: !!a.virtual,
      dhcp: String(a.dhcp) === 'Enabled',
      category: String(a.category ?? ''),
      addresses: list(a.addresses).map((x) => ({ ip: String(x.ip ?? ''), prefix: Number(x.prefix) })).filter((x) => isIpv4(x.ip)),
    })),
    firewall: fw
      ? {
          domain: !!fw.domain,
          private: !!fw.private,
          public: !!fw.public,
          rules: list(fw.rules).map((r) => ({
            name: String(r.name ?? ''),
            allow: !!r.allow,
            ports: String(r.ports ?? ''),
            remote: String(r.remote ?? ''),
            profiles: Number(r.profiles) || 0,
            app: String(r.app ?? ''),
          })),
        }
      : null,
  };
}

/**
 * Reads this PC's network (`readScript`), unelevated.
 *
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<NetworkState>}
 */
function readState({ timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', readScript()], { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', () => {
      clearTimeout(timer);
      try {
        resolve(parseState(out.trim()));
      } catch (error) {
        reject(new Error(`reading the network: ${error instanceof Error ? error.message : error}`));
      }
    });
  });
}

// ── what a firewall rule covers ──────────────────────────────────────────────

/** `LocalPorts` as the firewall writes it: `*`, `8004`, `8000-8010`, `80,443`, or a keyword (never ours). */
function coversPort(/** @type {string} */ ports, /** @type {number} */ port) {
  return ports.split(',').some((token) => {
    const part = token.trim();
    if (part === '*') return true;
    const range = /^(\d+)-(\d+)$/.exec(part);
    return range ? port >= Number(range[1]) && port <= Number(range[2]) : part === String(port);
  });
}

/**
 * `RemoteAddresses`: `*`, `LocalSubnet`, `a.b.c.d/255.255.255.255`,
 * `a.b.c.d/24`, or `a-b` — the analyser's address in any of them.
 */
function coversAddress(/** @type {string} */ remote, /** @type {string} */ ip) {
  return remote.split(',').some((token) => {
    const part = token.trim();
    if (part === '*' || /^localsubnet$/i.test(part)) return true;
    const range = /^([\d.]+)-([\d.]+)$/.exec(part);
    if (range && isIpv4(range[1]) && isIpv4(range[2])) return toNumber(ip) >= toNumber(range[1]) && toNumber(ip) <= toNumber(range[2]);
    const [address, mask] = part.split('/');
    if (!isIpv4(address)) return false;
    const prefix = mask === undefined ? 32 : /^\d+$/.test(mask) ? Number(mask) : maskToPrefix(mask);
    return prefix !== null && sameNetwork(address, ip, prefix);
  });
}

/** The firewall's bit for a network type as Windows names it: Public 4, Private 2, Domain 1. Unknown counts as Public — an analyser's network usually is. */
function profileBit(/** @type {string} */ category) {
  return /^private$/i.test(category) ? 2 : /^domain/i.test(category) ? 1 : 4;
}

/** The same program path, however it is cased. */
const sameProgram = (/** @type {string} */ a, /** @type {string} */ b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

// ── what is missing ──────────────────────────────────────────────────────────

/**
 * @typedef {{
 *   address: { ok: boolean, adapter: string | null, otherOnNetwork: { adapter: string, ip: string } | null },
 *   firewall: { ok: boolean, how: 'rule' | 'off' | 'not-needed' | 'unknown' | 'missing' | 'blocked', network: 'public' | 'private' | 'domain', rule: string | null, blockedByApp: string[], blockedByOther: string[] },
 *   adapters: { alias: string, description: string, status: string, dhcp: boolean, category: string, addresses: string[], suggested: boolean }[],
 *   ruleName: string,
 * }} NetworkCheck
 */

/**
 * The PC against the analyser: is the LIS IP one of its addresses, and does
 * the firewall let the analyser in on that network's type. Read only —
 * `actionsFor` turns it into work.
 *
 * `otherOnNetwork`: the PC already has ANOTHER address on the analyser's
 * network — then the analyser was most likely given the wrong LIS IP, and the
 * page says so rather than adding a second address.
 *
 * @param {NetworkInput} input
 * @param {NetworkState} state
 * @param {{ program?: string, adapter?: string | null }} [context] this app's own executable; the adapter the person picked
 * @returns {NetworkCheck}
 */
function check(input, state, { program = '', adapter = null } = {}) {
  const holder = state.adapters.find((a) => a.addresses.some((x) => x.ip === input.lisIp)) ?? null;
  /** @type {{ adapter: string, ip: string } | null} */
  let otherOnNetwork = null;
  if (!holder) {
    for (const each of state.adapters) {
      const near = each.addresses.find((x) => sameNetwork(x.ip, input.deviceIp, input.prefix));
      if (near) {
        otherOnNetwork = { adapter: each.alias, ip: near.ip };
        break;
      }
    }
  }

  // Where an added address would go: the adapter already on the analyser's
  // network, else the one wired adapter that is up — a guess the person sees.
  const physicalUp = state.adapters.filter((a) => a.status === 'Up' && !a.virtual);
  const suggested = otherOnNetwork?.adapter ?? (physicalUp.length === 1 ? physicalUp[0].alias : null);

  // The network type the analyser arrives on: its adapter's, or the one it will be on.
  const on = holder ?? state.adapters.find((a) => a.alias === (adapter || suggested)) ?? null;
  const bit = profileBit(on?.category ?? '');
  const network = bit === 2 ? 'private' : bit === 1 ? 'domain' : 'public';

  /** @type {NetworkCheck['firewall']} */
  const firewall = { ok: false, how: 'missing', network, rule: null, blockedByApp: [], blockedByOther: [] };
  const fw = state.firewall;
  if (input.role === 'client') firewall.how = 'not-needed';
  else if (!fw) firewall.how = 'unknown';
  else if (!fw[network]) firewall.how = 'off';
  else {
    const applies = (/** @type {Rule} */ r) =>
      (r.profiles & bit) !== 0 && coversPort(r.ports, input.port) && coversAddress(r.remote, input.deviceIp) && (!r.app || sameProgram(r.app, program));
    for (const r of fw.rules.filter((rule) => !rule.allow && applies(rule))) (sameProgram(r.app, program) ? firewall.blockedByApp : firewall.blockedByOther).push(r.name);
    const allow = fw.rules.find((r) => r.allow && applies(r));
    if (firewall.blockedByApp.length || firewall.blockedByOther.length) firewall.how = 'blocked';
    else if (allow) {
      firewall.how = 'rule';
      firewall.rule = allow.name;
    }
  }
  firewall.ok = firewall.how === 'rule' || firewall.how === 'off' || firewall.how === 'not-needed';

  return {
    address: { ok: !!holder, adapter: holder?.alias ?? null, otherOnNetwork },
    firewall,
    adapters: state.adapters
      .filter((a) => !/loopback/i.test(a.description))
      .map((a) => ({
        alias: a.alias,
        description: a.description,
        status: a.status,
        dhcp: a.dhcp,
        category: a.category,
        addresses: a.addresses.map((x) => `${x.ip}/${x.prefix}`),
        suggested: a.alias === suggested,
      })),
    ruleName: ruleName(input.port),
  };
}

/**
 * @typedef {{ type: 'firewall', port: number, deviceIp: string } | { type: 'unblock', program: string } | { type: 'address', adapter: string, ip: string, prefix: number }} NetworkAction
 */

/**
 * What applying would do — nothing that is already so. Refused here, with the
 * reason, before anything asks: no adapter picked or one the PC does not have;
 * another program's block rule in the way (the person decides about those);
 * the PC already on the analyser's network under another address.
 *
 * @param {NetworkInput} input
 * @param {NetworkState} state
 * @param {{ program?: string, adapter?: string | null }} [context]
 * @returns {{ ok: true, actions: NetworkAction[] } | { ok: false, reason: 'pick-adapter' | 'unknown-adapter' | 'blocked-by-other' | 'other-address' | 'nothing-to-do', rules?: string[] }}
 */
function actionsFor(input, state, { program = '', adapter = null } = {}) {
  const now = check(input, state, { program, adapter });
  if (now.firewall.blockedByOther.length) return { ok: false, reason: 'blocked-by-other', rules: now.firewall.blockedByOther };
  /** @type {NetworkAction[]} */
  const actions = [];
  if (now.firewall.blockedByApp.length) actions.push({ type: 'unblock', program });
  if (!now.firewall.ok) actions.push({ type: 'firewall', port: input.port, deviceIp: input.deviceIp });
  if (!now.address.ok) {
    if (now.address.otherOnNetwork) return { ok: false, reason: 'other-address' };
    if (!adapter) return { ok: false, reason: 'pick-adapter' };
    const chosen = state.adapters.find((a) => a.alias === adapter);
    if (!chosen) return { ok: false, reason: 'unknown-adapter' };
    actions.push({ type: 'address', adapter: chosen.alias, ip: input.lisIp, prefix: input.prefix });
  }
  return actions.length ? { ok: true, actions } : { ok: false, reason: 'nothing-to-do' };
}

/** A PowerShell single-quoted literal. */
const quote = (/** @type {string} */ text) => `'${String(text).replace(/'/g, "''")}'`;

/**
 * The elevated script, as an `-EncodedCommand`: each action in its own `try`,
 * so one that fails does not hide one that worked, and the answer written to
 * `out` as UTF-8 without a byte-order mark (what `readOut` parses).
 *
 * @param {NetworkAction[]} actions validated by `actionsFor`
 * @param {string} out
 */
function applyScript(actions, out) {
  const lines = ["$ErrorActionPreference = 'Stop'", '$result = [ordered]@{}'];
  for (const action of actions) {
    if (action.type === 'unblock') {
      if (!/^[A-Za-z]:\\[^'"]+\.exe$/i.test(action.program)) throw new Error('invalid program');
      // Switched off, not deleted: what Windows' prompt made can be put back.
      lines.push(
        `try { $fw = New-Object -ComObject HNetCfg.FwPolicy2; $n = 0; ` +
          `foreach ($r in @($fw.Rules)) { if ($r.Direction -eq 1 -and $r.Action -eq 0 -and $r.Enabled -and ([string]$r.ApplicationName -ieq ${quote(action.program)})) { $r.Enabled = $false; $n++ } } ` +
          `$result.unblock = $n } catch { $result.unblock = 'failed'; $result.unblockError = $_.Exception.Message }`,
      );
    } else if (action.type === 'firewall') {
      if (!Number.isInteger(action.port) || !isIpv4(action.deviceIp)) throw new Error('invalid firewall action');
      const name = quote(ruleName(action.port));
      lines.push(
        `try { Get-NetFirewallRule -DisplayName ${name} -ErrorAction SilentlyContinue | Remove-NetFirewallRule; ` +
          `New-NetFirewallRule -DisplayName ${name} -Description ${quote('Space Lab: an analyser sends its results to this port.')} ` +
          `-Direction Inbound -Action Allow -Protocol TCP -LocalPort ${action.port} -RemoteAddress ${quote(action.deviceIp)} -Profile Any | Out-Null; ` +
          `$result.firewall = 'added' } catch { $result.firewall = 'failed'; $result.firewallError = $_.Exception.Message }`,
      );
    } else {
      if (!isIpv4(action.ip) || !Number.isInteger(action.prefix)) throw new Error('invalid address action');
      lines.push(
        `try { New-NetIPAddress -InterfaceAlias ${quote(action.adapter)} -IPAddress ${quote(action.ip)} -PrefixLength ${action.prefix} -AddressFamily IPv4 | Out-Null; ` +
          `$result.address = 'added' } catch { $result.address = 'failed'; $result.addressError = $_.Exception.Message }`,
      );
    }
  }
  lines.push(`[System.IO.File]::WriteAllText(${quote(out)}, ($result | ConvertTo-Json -Compress))`, 'exit 0');
  return Buffer.from(lines.join('\n'), 'utf16le').toString('base64');
}

module.exports = { validateInput, maskToPrefix, sameNetwork, isPrivate, coversPort, coversAddress, ruleName, readScript, parseState, readState, check, actionsFor, applyScript };
