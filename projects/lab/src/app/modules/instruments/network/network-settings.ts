/**
 * An analyser's network as the form holds it, checked on the page (D33).
 *
 * The same rules the desktop app applies before it reads or changes the PC
 * (`desktop/src/main/analyser-network.js` `validateInput`) — mirrored here so a
 * mistake shows while it is typed, in a browser too, where there is no PC to
 * ask. The shell's check stays the truth: it refuses what this lets through.
 */

export interface NetworkSettings {
  /** The PC's side: `server` waits for the analyser, `client` dials it. */
  role: 'server' | 'client';
  port: number | null;
  protocol: string;
  deviceIp: string;
  mask: string;
  gateway: string;
  lisIp: string;
}

/** A field's problem, as a key under `lis.instruments.network.problems`. */
export type NetworkProblem = 'required' | 'ip' | 'not-private' | 'mask' | 'port' | 'same-as-device' | 'other-network' | 'gateway-outside';

const OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`^${OCTET}(\\.${OCTET}){3}$`);

export const isIpv4 = (value: string | null | undefined): value is string => !!value && IPV4.test(value);

const toNumber = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** 10/8, 172.16/12, 192.168/16 or link-local 169.254/16 — an analyser's network is a LAN. */
export function isPrivate(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** `255.255.255.0` → 24; null for anything that is not a contiguous mask. */
export function maskToPrefix(mask: string | null | undefined): number | null {
  if (!isIpv4(mask)) return null;
  const bits = toNumber(mask).toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bits)) return null;
  const zero = bits.indexOf('0');
  return zero === -1 ? 32 : zero;
}

export function sameNetwork(a: string, b: string, prefix: number): boolean {
  const size = 2 ** (32 - prefix);
  return Math.floor(toNumber(a) / size) === Math.floor(toNumber(b) / size);
}

/**
 * What is wrong with the settings, by field — nothing while a field is still
 * empty and optional. `gateway-outside` is a warning: an analyser keeps
 * working with a gateway it never uses, but one off its own network is almost
 * always a typing mistake.
 */
export function networkProblems(s: NetworkSettings): Partial<Record<'deviceIp' | 'lisIp' | 'mask' | 'gateway' | 'port', NetworkProblem>> {
  const problems: Partial<Record<'deviceIp' | 'lisIp' | 'mask' | 'gateway' | 'port', NetworkProblem>> = {};
  if (s.port !== null && (!Number.isInteger(s.port) || s.port < 1024 || s.port > 65535)) problems.port = 'port';
  for (const field of ['deviceIp', 'lisIp'] as const) {
    const value = s[field];
    if (value && !isIpv4(value)) problems[field] = 'ip';
    else if (value && !isPrivate(value)) problems[field] = 'not-private';
  }
  const prefix = maskToPrefix(s.mask || '255.255.255.0');
  if (prefix === null || prefix < 8 || prefix > 30) problems.mask = 'mask';
  if (s.gateway && !isIpv4(s.gateway)) problems.gateway = 'ip';
  if (isIpv4(s.deviceIp) && isIpv4(s.lisIp) && !problems.deviceIp && !problems.lisIp) {
    if (s.deviceIp === s.lisIp) problems.lisIp = 'same-as-device';
    else if (prefix !== null && !problems.mask && !sameNetwork(s.deviceIp, s.lisIp, prefix)) problems.lisIp = 'other-network';
  }
  if (isIpv4(s.gateway) && isIpv4(s.deviceIp) && prefix !== null && !problems.mask && !problems.gateway && !sameNetwork(s.gateway, s.deviceIp, prefix)) {
    problems.gateway = 'gateway-outside';
  }
  return problems;
}

/** Whether the PC can be checked: both addresses and the port present, nothing wrong but a warning. */
export function checkable(s: NetworkSettings): boolean {
  const problems = networkProblems(s);
  return isIpv4(s.deviceIp) && isIpv4(s.lisIp) && s.port !== null && Object.entries(problems).every(([, p]) => p === 'gateway-outside');
}
