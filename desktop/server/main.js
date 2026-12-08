// @ts-check
'use strict';

const path = require('node:path');

const { loadServerConfig, validateServerConfig } = require('./config');
const { Supervisor } = require('./supervisor');
const { defaultDataDir } = require('./data-location');

/**
 * The offline laboratory server's entry point — what the Windows service
 * (`winsw/SpaceLabServer.xml`) runs:
 *
 *   node main.js --data-dir=<the data folder: D:\SpaceLab\server, or C:\ProgramData\SpaceLab\server>
 *
 * Stops cleanly on Ctrl+C (how the service manager asks), on SIGTERM, or on a
 * `shutdown` message when started by another Node process (the tests).
 */

function dataDirFromArgs(argv) {
  const flag = argv.find((arg) => arg.startsWith('--data-dir='));
  return flag ? flag.slice('--data-dir='.length) : defaultDataDir();
}

async function main() {
  const dataDir = dataDirFromArgs(process.argv.slice(2));
  const config = loadServerConfig(dataDir);
  const problems = validateServerConfig(config);
  if (problems.length) {
    console.error(`The server's configuration (${dataDir}\\server.json) cannot be used:\n - ${problems.join('\n - ')}`);
    process.exit(2);
  }
  // The MongoDB driver ships inside the server bundle, beside the API it serves.
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const supervisor = new Supervisor({ dataDir, config, driver });

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await supervisor.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
  process.on('SIGBREAK', () => void stop());
  process.on('message', (message) => {
    if (message === 'shutdown') void stop();
    if (message === 'backup') void supervisor.backup().then((result) => process.send?.({ backup: result }));
  });

  try {
    await supervisor.start();
    process.send?.({ started: true });
  } catch (error) {
    console.error(`The server could not start: ${/** @type {Error} */ (error).message}`);
    await supervisor.stop().catch(() => undefined);
    process.exit(1);
  }
}

void main();
