// Runs automatically after `npm install` (see package.json "postinstall").
// On macOS, the Electron binary npm just downloaded carries the
// com.apple.quarantine flag. That flag is what makes Gatekeeper run a
// full on-access malware scan the next time anything touches the app
// (launching it, or even a tool like AppCleaner inspecting it) — and a
// currently overbroad XProtect signature has been mis-flagging unsigned
// Electron/npm binaries as malware and deleting them.
//
// This script removes the quarantine flag immediately after install, on
// macOS only, so nothing gets a chance to trigger that scan.

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

if (process.platform !== 'darwin') {
  process.exit(0);
}

const electronAppPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'electron',
  'dist',
  'Electron.app'
);

if (!fs.existsSync(electronAppPath)) {
  console.warn('[postinstall] Electron.app not found yet, skipping unquarantine step.');
  process.exit(0);
}

try {
  execSync(`xattr -rd com.apple.quarantine "${electronAppPath}"`, { stdio: 'inherit' });
  console.log('[postinstall] Cleared quarantine flag on Electron.app');
} catch (err) {
  console.warn('[postinstall] Could not clear quarantine flag:', err.message);
}

// Also code-sign the raw Electron dev binary with whatever valid Apple
// signing identity is available in the keychain (Apple Development or
// Developer ID Application both work here). An anonymously-unsigned
// Electron.app is exactly what a current, overly-broad XProtect
// signature is mis-flagging as malware on launch. A real signature
// (even a local "Apple Development" one, not the distribution-grade
// "Developer ID Application" cert) gives it a traceable identity and
// avoids that block during development.
try {
  const identityOutput = execSync('security find-identity -v -p codesigning', {
    encoding: 'utf8'
  });
  const match = identityOutput.match(/([0-9A-F]{40})\s+"([^"]+)"/);

  if (match) {
    const [, hash, name] = match;
    execSync(`codesign --force --deep --sign "${hash}" "${electronAppPath}"`, {
      stdio: 'inherit'
    });
    console.log(`[postinstall] Signed Electron.app with identity: ${name}`);
  } else {
    console.warn(
      '[postinstall] No valid codesigning identity found in keychain — Electron.app ' +
        'remains unsigned. If macOS blocks it as malware, see README for options.'
    );
  }
} catch (err) {
  console.warn('[postinstall] Could not sign Electron.app:', err.message);
}
