/**
 * Cross-platform entry point for the factory deploy.
 *
 *   npm run deploy:factory
 *   npm run deploy:factory -- --frontend
 *   npm run deploy:factory -- --verify
 *
 * The deploy itself is `deploy-factory.sh`, because it is ssh heredocs and tar
 * from end to end — a shape that has no reasonable expression in cmd.exe or
 * PowerShell. This finds a bash to run it with.
 *
 * On Windows that bash is Git Bash, which ships with Git for Windows but is
 * NOT added to PATH by default: the installer's usual option puts `git.exe` on
 * PATH via `cmd/`, while `bash.exe` lives in `bin/` and is left off. So an npm
 * script that simply said `bash tools/deploy-factory.sh` would fail on a
 * perfectly normal developer machine with "bash is not recognized" — which
 * reads as a missing tool rather than a PATH the installer chose not to touch.
 * Hence the explicit search of the standard install locations.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/*
 * Which deploy to run. The factory's is the default because it was the only
 * one for a long time; `--script=deploy-lab.sh` picks the portal-and-dashboard
 * one. The flag is consumed here rather than passed on — the shell scripts
 * reject a flag they do not know, deliberately, so a typo cannot deploy
 * something other than what was asked for.
 */
const args = process.argv.slice(2);
const chosen = args.find((arg) => arg.startsWith('--script='));
const script = join(here, chosen ? chosen.slice('--script='.length) : 'deploy-factory.sh');
const forwarded = args.filter((arg) => arg !== chosen);

/** Where Git for Windows puts bash, in the order the installers use. */
const WINDOWS_CANDIDATES = [
  join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
  join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
  join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Git', 'bin', 'bash.exe'),
];

function findBash() {
  if (process.platform !== 'win32') return 'bash';

  const found = WINDOWS_CANDIDATES.find((path) => path && existsSync(path));
  // `bash` bare is the last resort: it works if the machine put Git's bin on
  // PATH, and fails with a clear message from the shell if not.
  return found ?? 'bash';
}

const bash = findBash();

if (process.platform === 'win32' && !existsSync(bash)) {
  console.error(
    '\n  Could not find bash.exe.\n' +
      '  Install Git for Windows (it includes Git Bash): https://git-scm.com/download/win\n',
  );
  process.exit(1);
}

const child = spawn(bash, [script, ...forwarded], {
  stdio: 'inherit',
  // Git Bash translates a Windows path argument on its own; passing the script
  // path through unchanged is correct on both platforms.
  windowsHide: true,
});

child.on('error', (error) => {
  console.error(`\n  Could not start ${bash}: ${error.message}\n`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
