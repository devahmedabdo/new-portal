'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const net = require('../src/main/analyser-network');

/** The Finecare as it is cabled in the laboratory that asked for this. */
const FINECARE = { role: 'server', port: 8004, deviceIp: '192.168.8.50', mask: '255.255.255.0', gateway: '192.168.8.60', lisIp: '192.168.8.60' };
const APP = 'C:\\Users\\lab\\AppData\\Local\\Programs\\space-lab-desktop\\Space Lab.exe';

/** A PC as `readScript` reports it: one wired adapter on DHCP, a virtual one, the firewall on. */
function pc({ addresses = [{ ip: '192.168.1.10', prefix: 24 }], category = 'Public', rules = [], on = { domain: true, private: true, public: true } } = {}) {
  return net.parseState(
    JSON.stringify({
      adapters: [
        { alias: 'Ethernet', description: 'Realtek PCIe GbE', status: 'Up', virtual: false, dhcp: 'Enabled', category, addresses },
        { alias: 'PdaNet', description: 'PdaNet Broadband Adapter', status: 'Disconnected', virtual: true, dhcp: 'Enabled', category: '', addresses: { ip: '169.254.111.93', prefix: 16 } },
      ],
      firewall: { ...on, rules },
    }),
  );
}

/** A firewall rule as the COM interface reads it. */
const rule = (over) => ({ name: 'x', allow: true, ports: '8004', remote: '*', profiles: 2147483647, app: '', ...over });

const valid = (input = FINECARE) => {
  const result = net.validateInput(input);
  assert.equal(result.ok, true, JSON.stringify(result));
  return /** @type {any} */ (result).value;
};

test('the analyser’s settings are checked before anything reads the PC', () => {
  assert.deepEqual(valid(), { role: 'server', port: 8004, deviceIp: '192.168.8.50', lisIp: '192.168.8.60', prefix: 24, gateway: '192.168.8.60' });
  const problems = (input) => /** @type {any} */ (net.validateInput(input)).problems;
  assert.deepEqual(problems({ ...FINECARE, port: 80 }), { port: 'port' }, 'a port under 1024 is never opened');
  assert.deepEqual(problems({ ...FINECARE, deviceIp: '8.8.8.8' }), { deviceIp: 'not-private' }, 'an analyser is on a LAN');
  assert.deepEqual(problems({ ...FINECARE, lisIp: '192.168.9.60' }), { lisIp: 'other-network' }, 'the PC must be on the analyser’s network');
  assert.deepEqual(problems({ ...FINECARE, lisIp: '192.168.8.50' }), { lisIp: 'same-as-device' });
  assert.deepEqual(problems({ ...FINECARE, mask: '255.0.255.0' }), { mask: 'mask' });
  assert.deepEqual(problems({ ...FINECARE, deviceIp: '' }), { deviceIp: 'required' });
  assert.deepEqual(problems({ ...FINECARE, gateway: 'router' }), { gateway: 'ip' });
  assert.equal(valid({ ...FINECARE, mask: undefined }).prefix, 24, 'no mask is the usual 255.255.255.0');
});

test('masks, networks, and what a rule’s ports and addresses cover', () => {
  assert.equal(net.maskToPrefix('255.255.255.0'), 24);
  assert.equal(net.maskToPrefix('255.255.255.252'), 30);
  assert.equal(net.maskToPrefix('255.0.255.0'), null);
  assert.equal(net.sameNetwork('192.168.8.50', '192.168.8.60', 24), true);
  assert.equal(net.isPrivate('172.32.1.1'), false);
  assert.equal(net.coversPort('*', 8004), true);
  assert.equal(net.coversPort('80,8000-8010', 8004), true);
  assert.equal(net.coversPort('8005', 8004), false);
  assert.equal(net.coversAddress('192.168.8.50/255.255.255.255', '192.168.8.50'), true);
  assert.equal(net.coversAddress('192.168.8.0/255.255.255.0', '192.168.8.50'), true);
  assert.equal(net.coversAddress('192.168.8.51/255.255.255.255', '192.168.8.50'), false);
  assert.equal(net.coversAddress('LocalSubnet', '192.168.8.50'), true);
  assert.equal(net.coversAddress('192.168.8.40-192.168.8.60', '192.168.8.50'), true);
});

test('the laboratory that asked: its address there, its port let in by a rule it made by hand', () => {
  // The PC this was written on, as read on 2026-11-24: 192.168.8.60 beside a DHCP address, "Finecare LIS 8004".
  const state = pc({ addresses: [{ ip: '192.168.8.60', prefix: 24 }, { ip: '192.168.1.10', prefix: 24 }], category: 'Private', rules: [rule({ name: 'Finecare LIS 8004' })] });
  const now = net.check(valid(), state, { program: APP });
  assert.deepEqual(now.address, { ok: true, adapter: 'Ethernet', otherOnNetwork: null });
  assert.deepEqual(now.firewall, { ok: true, how: 'rule', network: 'private', rule: 'Finecare LIS 8004', blockedByApp: [], blockedByOther: [] });
  assert.deepEqual(net.actionsFor(valid(), state, { program: APP, adapter: 'Ethernet' }), { ok: false, reason: 'nothing-to-do' });
});

test('a PC with neither needs both — the address on the one wired adapter that is up', () => {
  const now = net.check(valid(), pc(), { program: APP });
  assert.equal(now.address.ok, false);
  assert.equal(now.firewall.how, 'missing');
  assert.equal(now.firewall.network, 'public', 'an analyser’s network is usually “unidentified”, so Public');
  assert.deepEqual(now.adapters.filter((a) => a.suggested).map((a) => a.alias), ['Ethernet'], 'never the virtual one');
  assert.deepEqual(net.actionsFor(valid(), pc(), { program: APP, adapter: 'Ethernet' }), {
    ok: true,
    actions: [
      { type: 'firewall', port: 8004, deviceIp: '192.168.8.50' },
      { type: 'address', adapter: 'Ethernet', ip: '192.168.8.60', prefix: 24 },
    ],
  });
});

test('a rule counts only on the network type the analyser arrives on, for its address, and for this app or none', () => {
  const onlyPrivate = rule({ profiles: 2 });
  assert.equal(net.check(valid(), pc({ rules: [onlyPrivate] }), { program: APP }).firewall.how, 'missing', 'a Private rule does nothing on a Public network');
  assert.equal(net.check(valid(), pc({ category: 'Private', rules: [onlyPrivate] }), { program: APP }).firewall.how, 'rule');
  assert.equal(net.check(valid(), pc({ rules: [rule({ remote: '192.168.8.51/255.255.255.255' })] }), { program: APP }).firewall.how, 'missing');
  assert.equal(net.check(valid(), pc({ rules: [rule({ app: 'C:\\Other\\other.exe' })] }), { program: APP }).firewall.how, 'missing', 'another program’s allow is not ours');
  assert.equal(net.check(valid(), pc({ rules: [rule({ ports: '*', app: APP.toUpperCase() })] }), { program: APP }).firewall.how, 'rule', 'this app allowed on any port');
});

test('Windows’ own block rule for this app beats every allow — and is the one thing switched off', () => {
  const state = pc({ rules: [rule({ name: 'Finecare LIS 8004' }), rule({ name: 'Space Lab', allow: false, ports: '*', profiles: 4, app: APP })] });
  const now = net.check(valid(), state, { program: APP });
  assert.deepEqual([now.firewall.how, now.firewall.blockedByApp], ['blocked', ['Space Lab']]);
  const plan = net.actionsFor(valid(), state, { program: APP, adapter: 'Ethernet' });
  assert.deepEqual(plan.ok && plan.actions.map((a) => a.type), ['unblock', 'firewall', 'address']);
});

test('another program’s block rule is named, never touched', () => {
  const state = pc({ rules: [rule({ name: 'Corporate lockdown', allow: false, ports: '*', remote: '*' })] });
  assert.deepEqual(net.check(valid(), state, { program: APP }).firewall.blockedByOther, ['Corporate lockdown']);
  assert.deepEqual(net.actionsFor(valid(), state, { program: APP, adapter: 'Ethernet' }), { ok: false, reason: 'blocked-by-other', rules: ['Corporate lockdown'] });
});

test('a firewall off for that network needs nothing, a PC that dials out needs no rule, an unreadable one is “unknown”', () => {
  assert.equal(net.check(valid(), pc({ on: { domain: true, private: true, public: false } }), { program: APP }).firewall.how, 'off');
  assert.equal(net.check(valid({ ...FINECARE, role: 'client' }), pc(), { program: APP }).firewall.how, 'not-needed');
  const unread = { ...pc(), firewall: null };
  assert.deepEqual([net.check(valid(), unread).firewall.how, net.check(valid(), unread).firewall.ok], ['unknown', false]);
});

test('already on the analyser’s network under another address: said, and nothing added', () => {
  const state = pc({ addresses: [{ ip: '192.168.8.61', prefix: 24 }] });
  assert.deepEqual(net.check(valid(), state, { program: APP }).address, { ok: false, adapter: null, otherOnNetwork: { adapter: 'Ethernet', ip: '192.168.8.61' } });
  assert.deepEqual(net.actionsFor(valid(), state, { program: APP, adapter: 'Ethernet' }), { ok: false, reason: 'other-address' });
});

test('the address goes only onto an adapter the person picked and the PC has', () => {
  const missing = pc({ rules: [rule({})] });
  assert.deepEqual(net.actionsFor(valid(), missing, { program: APP }), { ok: false, reason: 'pick-adapter' });
  assert.deepEqual(net.actionsFor(valid(), missing, { program: APP, adapter: 'Wi-Fi' }), { ok: false, reason: 'unknown-adapter' });
});

const decode = (encoded) => Buffer.from(encoded, 'base64').toString('utf16le');

test('the elevated script: from the analyser only, the adapter quoted, nothing removed, no route changed', () => {
  const script = decode(
    net.applyScript(
      [
        { type: 'unblock', program: APP },
        { type: 'firewall', port: 8004, deviceIp: '192.168.8.50' },
        { type: 'address', adapter: "Bob's LAN", ip: '192.168.8.60', prefix: 24 },
      ],
      'C:\\Temp\\out.json',
    ),
  );
  assert.match(script, /-ieq 'C:\\Users\\lab\\AppData\\Local\\Programs\\space-lab-desktop\\Space Lab\.exe'\)\) \{ \$r\.Enabled = \$false/);
  assert.match(script, /New-NetFirewallRule -DisplayName 'Space Lab Analyser \(TCP 8004\)'/);
  assert.match(script, /-Direction Inbound -Action Allow -Protocol TCP -LocalPort 8004 -RemoteAddress '192\.168\.8\.50' -Profile Any/);
  assert.match(script, /New-NetIPAddress -InterfaceAlias 'Bob''s LAN' -IPAddress '192\.168\.8\.60' -PrefixLength 24 -AddressFamily IPv4/);
  assert.doesNotMatch(script, /DefaultGateway|Remove-NetIPAddress|Set-NetIPInterface|\.Delete\(|Rules\.Remove/, 'nothing removed but our own rule, no route or DHCP change');
  assert.match(script, /WriteAllText\('C:\\Temp\\out\.json'/);
  assert.throws(() => net.applyScript([{ type: 'firewall', port: 8004, deviceIp: '1.2.3.4; Remove-Item C:\\' }], 'x'));
  assert.throws(() => net.applyScript([{ type: 'unblock', program: "C:\\x'; Remove-Item C:\\ #.exe" }], 'x'));
});

test('the reading script takes no input, and reads the firewall through its COM interface', () => {
  const script = decode(net.readScript());
  assert.match(script, /HNetCfg\.FwPolicy2/);
  assert.doesNotMatch(script, /Get-NetFirewallRule/, 'it answers a standard user with no rules at all');
});
