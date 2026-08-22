// electron-builder calls this automatically after code-signing, as
// configured by "afterSign" in package.json's "build" section.
//
// It uploads the freshly-signed .app to Apple's notarization service and
// waits for a ticket. That ticket is what makes Gatekeeper trust the app
// on someone else's Mac without any "unidentified developer" or
// "malware" warning — this is the actual, permanent fix for the
// XProtect issues we hit during development, once it flows through to
// an app your Developer ID has signed.

require('dotenv').config();
const { notarize } = require('@electron/notarize');
const path = require('path');

module.exports = async function notarizeHook(context) {
  const { electronPlatformName, appOutDir } = context;

  if (electronPlatformName !== 'darwin') {
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);

  const { APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID } = process.env;

  if (!APPLE_ID || !APPLE_APP_SPECIFIC_PASSWORD || !APPLE_TEAM_ID) {
    console.warn(
      '\n[notarize] Skipping notarization: APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, ' +
        'or APPLE_TEAM_ID is not set (see .env.example). This build will be ' +
        'signed but NOT notarized, so it will still trigger Gatekeeper warnings ' +
        'for anyone you share it with.\n'
    );
    return;
  }

  console.log(`\n[notarize] Submitting ${appName}.app to Apple — this can take a few minutes...`);

  await notarize({
    appPath,
    appleId: APPLE_ID,
    appleIdPassword: APPLE_APP_SPECIFIC_PASSWORD,
    teamId: APPLE_TEAM_ID
  });

  console.log(`[notarize] Done. ${appName}.app is notarized.\n`);
};
