// Links the OWNER's Google Drive to the cloud's nightly backup (tools/cloud-backup/cloud-backup.js).
// Run on the owner's PC: a browser opens on Google's sign-in, and the link goes straight to the
// server's ~/cloud-backup/secret/drive.json over ssh — never printed, never kept here.
//
//   node tools/cloud-backup/link-drive.cjs        (or: npm run cloud-backup:link)
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

const { driveClient, linkGoogleDrive } = require(path.join(__dirname, '..', '..', 'desktop', 'src', 'main', 'google-drive-link.js'));

const PLATFORM = process.env.SPACE_LAB_PLATFORM_API || 'https://portal.spacea.dev/api';
const REMOTE = `${process.env.SERVER_USER || 'aabdo'}@${process.env.SERVER_HOST || '45.240.11.86'}`;

(async () => {
  const client = await driveClient(PLATFORM);
  if (!client) throw new Error('The platform offers no Google client (GOOGLE_DRIVE_CLIENT_ID / _SECRET on the admin API).');
  console.log('A browser is opening on Google’s sign-in: choose the account the backups go to, and allow.');
  const link = await linkGoogleDrive({
    client,
    openExternal: async (url) => {
      spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${url.replace(/'/g, "''")}'`], { stdio: 'ignore', windowsHide: true });
    },
  });
  await new Promise((resolve, reject) => {
    const ssh = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', REMOTE, 'umask 077; mkdir -p ~/cloud-backup/secret && cat > ~/cloud-backup/secret/drive.json && chmod 600 ~/cloud-backup/secret/drive.json'], { stdio: ['pipe', 'inherit', 'inherit'] });
    ssh.on('error', reject);
    ssh.on('exit', (code) => (code === 0 ? resolve(undefined) : reject(new Error(`ssh exited ${code}`))));
    ssh.stdin.end(JSON.stringify(link));
  });
  console.log(`✓ Linked ${link.account || 'the Google account'}: the server uploads its nightly backups there from now on.`);
})().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exit(1);
});
