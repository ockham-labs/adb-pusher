# ADB Pusher

A small macOS app for moving files to and from an Android device over
USB — drag and drop, or pick files/folders with a native dialog, and
they get pushed straight to the device via `adb push`. Pull files or
whole folders back the other way too, with a device-side folder
browser (with delete), live transfer progress and speed, and a
persistent transfer log.

<!-- Optional: drop a screenshot here, e.g. ![screenshot](docs/screenshot.png) -->

## For users: installing and using it

### 1. Install Android platform-tools (`adb`)

This app is a friendly wrapper around Google's `adb` command-line tool —
you need `adb` installed and on your PATH for it to work. The easiest
way on macOS is via [Homebrew](https://brew.sh):

```bash
brew install android-platform-tools
```

Check it worked:

```bash
adb version
```

### 2. Enable USB debugging on your Android device

1. Go to **Settings → About phone**, and tap **Build number** 7 times
   until it says "You are now a developer"
2. Go to **Settings → Developer options** (now unlocked) and enable
   **USB debugging**
3. Connect the device to your Mac with a USB **data** cable (not a
   charge-only cable)
4. A prompt appears on the device the first time — tap **Allow** to
   authorize this Mac

You can confirm it's working from Terminal:

```bash
adb devices
```

You should see your device listed as `device` (not `unauthorized` — if
it says that, check the phone screen for the authorization prompt).

### 3. Install ADB Pusher

Download the latest `.dmg` from this repo's
[Releases](../../releases) page, open it, and drag **ADB Pusher.app**
into your **Applications** folder. It's signed and notarized by Apple,
so it opens normally — no security warnings, no right-click-to-open
workarounds needed.

### 4. Use it

- Connect your device — it should appear in the **device** dropdown
  within a few seconds
- **To push:** click the **destination** field to browse folders on
  the device (or create new ones), then drag files/folders from Finder
  onto the window, or click **browse files or folders…** to pick them
  with a native dialog
- **To pull:** click **pull files from device…**, browse to what you
  want, and click the download icon next to any file or folder (or
  "pull this whole folder" to grab everything in the current one) —
  you'll be asked where to save it on your Mac
- Watch progress, speed, and a per-batch summary in the transfer log

## For developers: building from source

### Prerequisites

- Node.js 18+ (`brew install node`)
- `adb` on your PATH (see above)
- Xcode, if you want to build a signed/notarized release yourself
  (not required just to run it in dev mode)

### Setup and run

```bash
git clone <this-repo-url>
cd adb-pusher
npm install
npm run dev
```

This starts the Vite dev server and launches the Electron window with
hot reload. DevTools opens automatically alongside it.

> **First-time macOS quirk:** `npm install` runs a postinstall step
> (`scripts/unquarantine-electron.cjs`) that strips the quarantine flag
> from the downloaded `Electron.app` binary and code-signs it with
> whatever local signing identity is in your keychain. This works around
> a current macOS/XProtect issue that can otherwise flag unsigned
> Electron dev binaries as malware. It's automatic — nothing to
> configure — but if you ever see a "malware blocked" dialog anyway,
> re-run `npm install` after the binary's been restored.

### Building a signed, notarized release yourself

Since this app shells out to `adb`, it can't run inside the Mac App
Store's sandbox — it's built for **direct distribution** instead (a
downloadable, notarized DMG, same as most dev-tool Mac apps ship).

You'll need your own paid Apple Developer Program membership for this
part (Apple's notarization service is tied to a real developer account,
not something that can be shared or faked).

**One-time setup:**

1. Get a **Developer ID Application** certificate in your keychain:
   Xcode → Settings → Accounts → select your Apple ID → **Manage
   Certificates…** → `+` → **Developer ID Application**
2. Generate an **app-specific password** at
   [appleid.apple.com](https://appleid.apple.com) under "Sign-In and
   Security" → "App-Specific Passwords" (separate from your normal
   Apple ID password, used only for notarization)
3. Find your **Team ID** at
   [developer.apple.com/account](https://developer.apple.com/account)
   under "Membership"
4. Copy `.env.example` to `.env` and fill in those three values:
   ```bash
   cp .env.example .env
   ```
   `.env` is gitignored — never commit it.

**Build:**

```bash
npm run build
```

This builds the frontend, packages it into `ADB Pusher.app`, code-signs
it with your Developer ID, submits it to Apple for notarization
(`scripts/notarize.cjs`, a few minutes), staples the ticket, and
produces a `.dmg` in `release/`.

Verify it's genuinely notarized:

```bash
xcrun stapler validate "release/mac-arm64/ADB Pusher.app"
spctl -a -vv "release/mac-arm64/ADB Pusher.app"
```

The second command should print `accepted` and `source=Notarized
Developer ID`.

## How it works

- **`electron/main.cjs`** — the Node-side process. Polls `adb devices
  -l` every 3s over IPC; runs `adb -s <device> push <file> <dest>` per
  file via `child_process.spawn`, parsing adb's own `[ NN%]` progress
  output and final speed summary to stream live progress back to the
  UI; browses/deletes/creates folders on-device via `adb shell find` /
  `rm` / `mkdir`; persists the last-used destination folder to a small
  `settings.json` in the app's userData folder.
- **`electron/preload.cjs`** — a locked-down bridge
  (`contextIsolation: true`) exposing only specific, narrow methods to
  the renderer (`listDevices`, `pushFiles`, `cancelPush`, `listDir`,
  `mkdir`, `deleteEntry`, `selectFiles`, settings get/set) — no direct
  Node access from React.
- **`src/App.jsx`** — the UI: device picker, a destination folder
  browser modal, drag-and-drop plus native file picker, live transfer
  log with per-file progress/speed and a batch-level reconciliation
  summary.

## License

MIT — see [LICENSE](LICENSE).
