'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { grantAndStartScript, parseQuery, startService, withInteractiveStart } = require('../server/service-control');

// What `sc sdshow` prints for a service Windows created with its defaults.
const DEFAULT_SDDL =
  'D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)S:(AU;FA;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;WD)';

test('reads the service state as sc query prints it — and a service that is not there', () => {
  const query = (state) => ({ status: 0, stdout: `SERVICE_NAME: SpaceLabServer\r\n        TYPE               : 10  WIN32_OWN_PROCESS\r\n        STATE              : ${state}\r\n` });
  assert.equal(parseQuery(query('4  RUNNING')), 'running');
  assert.equal(parseQuery(query('1  STOPPED')), 'stopped');
  assert.equal(parseQuery(query('2  START_PENDING')), 'starting');
  assert.equal(parseQuery(query('3  STOP_PENDING')), 'stopping');
  assert.equal(parseQuery({ status: 1060, stdout: '[SC] EnumQueryServicesStatus:OpenService FAILED 1060' }), 'missing');
  assert.equal(parseQuery({ status: null, error: new Error('ENOENT') }), 'unknown');
});

test('starting it: done, already running, or not allowed for this user', () => {
  assert.equal(startService(() => ({ status: 0 })), 'started');
  assert.equal(startService(() => ({ status: 1056 })), 'started');
  assert.equal(startService(() => ({ status: 5 })), 'denied');
  assert.equal(startService(() => ({ status: 1053 })), 'failed');
});

test('PC users may START the server — and nothing more', () => {
  const granted = withInteractiveStart(DEFAULT_SDDL);
  assert.match(granted, /\(A;;CCLCSWLOCRRCRP;;;IU\)/);
  // Not stop (WP), and every other entry as it was.
  assert.doesNotMatch(granted.match(/\(A;;[A-Z]*;;;IU\)/)[0], /WP/);
  assert.equal(granted.replace('RP;;;IU', ';;;IU'), DEFAULT_SDDL);
  // Twice is the same as once.
  assert.equal(withInteractiveStart(granted), granted);
  // No entry for them: one is added before the audit part.
  assert.equal(withInteractiveStart('D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)S:(AU;FA;CC;;;WD)'), 'D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;LCRP;;;IU)S:(AU;FA;CC;;;WD)');
});

test('an older install is granted and started by one elevated script, with nothing to quote', () => {
  const encoded = grantAndStartScript(DEFAULT_SDDL);
  assert.match(encoded, /^[A-Za-z0-9+/=]+$/);
  const script = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.equal(script, `sc.exe sdset SpaceLabServer '${withInteractiveStart(DEFAULT_SDDL)}' | Out-Null; sc.exe start SpaceLabServer | Out-Null; exit 0`);
});
