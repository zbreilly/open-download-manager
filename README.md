<p align="center">
  <img src="docs/images/banner.jpg" alt="ODM - Open Download Manager" width="100%">
</p>

<h1 align="center">ODM - Open Download Manager</h1>

<p align="center">
  A free, open-source download manager for Windows, macOS and Linux.<br>
  It fetches a file over several connections at once, carries on after a break, and can be restyled from top to bottom.
</p>

<p align="center">
  <a href="https://github.com/zbreilly/open-download-manager/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/zbreilly/open-download-manager?label=release&color=5B9DFF"></a>
  <img alt="Windows, macOS and Linux" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-A98BFF">
  <a href="LICENSE"><img alt="License: AGPL-3.0-only" src="https://img.shields.io/badge/license-AGPL--3.0--only-3DD68C"></a>
</p>

<p align="center">
  <a href="#download"><b>Download</b></a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#themes">Themes</a> ·
  <a href="#install-the-browser-extension">Browser extension</a> ·
  <a href="#features">All features</a> ·
  <a href="#build-the-app">Build it</a>
</p>

<p align="center">
  <img src="docs/images/main-dark.png" alt="The main window with four downloads running, a paused one and finished ones" width="92%">
</p>

## What it does

- **Downloads over several connections.** A file is split across up to 32 connections, and a connection that finishes early takes over part of the largest piece that is left.
- **Picks up where it stopped.** A paused or interrupted download continues from the bytes it already has, also after the app has been closed and opened again.
- **Takes downloads from your browser.** The extension for Firefox and Chromium browsers hands over the file types you choose, with your cookies, so downloads behind a login still work.
- **Saves video and audio.** It lists the media a page loads, HLS and DASH streams included, and lets you pick a stream's quality.
- **Queues and a scheduler.** Run a queue at set times, a few files at once, and shut down or sleep when it finishes.
- **Looks the way you want.** The Theme studio restyles every window: colors, outlines, fonts, pictures behind the panels and your own button icons.

The full list is under [Features](#features).

## Themes

The app ships with a dark and a light theme and six presets. The Theme studio (More menu, or Settings → Appearance) goes further: it builds color profiles that change every window of the app, and shows each change in all open windows while you edit.

<p align="center">
  <img src="docs/images/theme-before-after.jpg" alt="The main window with the default dark theme, and the same window with the Synthwave profile" width="100%">
</p>

A profile sets a color for each window layer, the text, the accent and each status; outlines with an optional neon glow; how see-through the panels are; the fonts; a picture behind any panel; and your own pictures for the toolbar buttons.

<p align="center">
  <img src="docs/images/theme-studio.jpg" alt="The Theme studio: the color list with the color picker, and the panel art page with a picture behind the window" width="100%">
</p>

### Ready-made themes

Six profiles are in the [`themes`](themes) folder. Sakura, Yuki, Matrix Terminal and LCARS (TNG) are also built into the app: pick one under **Built in** in the Theme studio and press **Save & use**. For Synthwave and Aurora, download the file, open the Theme studio, press **Import…** and pick it, then press **Save & use**.

| Theme | | File |
|---|---|---|
| **Synthwave** | Purple and magenta with neon outlines, over a sunset and a grid | [synthwave.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/synthwave.odmtheme) |
| **Aurora** | Deep teal with green accents, over northern lights | [aurora.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/aurora.odmtheme) |
| **Sakura** | Twilight plum glass with rose outlines over a cherry blossom evening, with drifting petals | [sakura.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/sakura.odmtheme) |
| **Yuki** | Midnight-navy panes with glacier-blue outlines over a winter twilight, with gently falling snow | [yuki.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/yuki.odmtheme) |
| **Matrix Terminal** | A green-phosphor CRT: square wireframe boxes, scanlines, a blinking cursor and falling code | [terminal.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/terminal.odmtheme) |
| **LCARS (TNG)** | A starship console: colour-blocked pill buttons, curved elbow bars and condensed capitals on black | [lcars.odmtheme](https://github.com/zbreilly/open-download-manager/raw/main/themes/lcars.odmtheme) |

<p align="center">
  <img src="docs/images/theme-gallery.jpg" alt="Eight looks of the main window: default dark, default light, black with neon outlines, high contrast dark, Synthwave, Aurora, Sakura and Terminal" width="100%">
</p>

The Theme studio is part of the app. The native-toolkit apps have the dark and light themes only.

## More of the app

<p align="center">
  <img src="docs/images/windows.jpg" alt="The Settings window, the Queues and scheduler window and the Add download window" width="100%">
</p>

## Download

Installers for every platform are on the [Releases](https://github.com/zbreilly/open-download-manager/releases) page.

| Platform | The app | Native-toolkit app (`-native` in the file name) |
|---|---|---|
| Windows 10/11 | setup `.exe` or `.msi` (x64) | setup `.exe` (x64, ARM64) |
| macOS | universal `.dmg` (macOS 11+) | universal `.dmg` (macOS 13+) |
| Debian / Ubuntu | `.deb` (amd64, arm64) | `.deb` (amd64, arm64; Debian 13 / Ubuntu 25.04 or later) |
| Fedora | `.rpm` (x86_64, aarch64) | `.rpm` (x86_64, aarch64) |

The installers aren't code-signed, so Windows SmartScreen and macOS Gatekeeper warn the first time you open one. On macOS, right-click the app and choose Open (or run `xattr -dr com.apple.quarantine "Open Download Manager.app"`). Each release has a `SHA256SUMS.txt` and build provenance attestations to check a download against; see [CI and releases](#ci-and-releases).

After installing, add the browser extension and pair it with the app. For Chrome and other Chromium browsers it is on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-download-manager/gljdhgkcfehamjcgnlcgpjhahfglkfja); for Firefox it is on [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/odm-open-download-manager/).

## How it is built

A cross-platform download manager modeled on Internet Download Manager. One Rust engine drives the app on Windows, macOS and Linux. The app is Tauri 2 with a Svelte 5 interface, and includes the Theme studio (color profiles, fonts, panel art, button skins) and an app-drawn title bar. Native-toolkit apps without theming are also built for each platform.

### Platforms

The app (`src-tauri`, `ui`):

| Platform | Build |
|---|---|
| Windows 10/11 (x64) | `desktop` workflow (NSIS `.exe` and `.msi`) |
| macOS 11+ (Apple silicon, Intel) | `scripts/build-macos-tauri.sh --install`, or the `desktop` workflow (universal DMG) |
| Debian / Ubuntu (x64, ARM64) | `desktop` workflow (`.deb`) |
| Fedora (x64, ARM64) | `desktop` workflow (`.rpm`) |

The native-toolkit apps, written in Rust on each platform's own toolkit. They have the same downloads, queues, scheduler, grabber and browser integration, but not the Theme studio or the custom title bar; they offer the dark and light themes only:

| Platform | Interface | Build |
|---|---|---|
| macOS 13+ (Apple silicon, Intel) | AppKit through [objc2](https://github.com/madsmtm/objc2) (`apps/macos`) | `scripts/build-macos.sh --install`, or the `macos-native` workflow (DMG) |
| Windows 10/11 (x64, ARM64) | WinUI 3 through [windows-reactor](https://github.com/microsoft/windows-rs) (`apps/windows`) | `apps\windows\build.ps1 -Installer`, or the `windows-native` workflow (setup `.exe`) |
| GNOME and other Linux desktops (x64, ARM64) | GTK 4 + libadwaita (`apps/gnome`) | `packaging/linux/build-packages.sh`, or the `linux-native` workflow (`.deb`, `.rpm`) |
| KDE Plasma 6 (x64, ARM64) | Kirigami / Qt 6, logic in Rust through cxx-qt (`apps/plasma`) | same package as the GNOME interface |

All of them use the same Rust engine (`crates/odm-core`). The native-toolkit apps call it through one small interface (`crates/odm-ffi`), and share what no toolkit owns (the download list fed by engine events, filtering and sorting, the Add form's rules, settings merging, formatting) in `crates/odm-ui`. The Plasma app's windows are described in QML, because Kirigami has no Rust API; they only draw what their Rust view-models hand them.

Only one of the two can be installed at a time. They share the app's name, data folder and browser-bridge port, so the download list and settings carry over, and installing one replaces the other: the Linux packages have the same package name (`open-download-manager`), and the native Windows installer removes an installed copy of the app first. In a release, the native-toolkit files have `-native` in their names.

## Build the app

On macOS:

```bash
git clone https://github.com/zbreilly/open-download-manager
cd open-download-manager
scripts/build-macos-tauri.sh --install
```

This builds **Open Download Manager.app** and a DMG in `dist/macos/`, and installs the app in /Applications. You need the Xcode Command Line Tools and Rust; Node is optional, because the built interface in `ui/dist` is committed. The app is signed with your Developer ID if one is in your keychain, and ad-hoc signed otherwise. `--universal` builds one binary for Apple silicon and Intel, `--no-dmg` skips the DMG.

On Windows and Linux (Linux needs `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf`, Debian/Ubuntu names):

```bash
bash extension/build.sh
npm --prefix ui ci
npm --prefix ui run build
cd src-tauri && ../ui/node_modules/.bin/tauri build
```

Builds from GitHub aren't signed. On macOS, the first time you open one, right-click it and choose Open (or run `xattr -dr com.apple.quarantine "Open Download Manager.app"`).

## Build the native-toolkit apps

### macOS

```bash
scripts/build-macos.sh --install
```

This builds the AppKit app in `dist/macos-native/` and installs it in /Applications, replacing the app above. You need the Xcode Command Line Tools and Rust. `--dmg` also builds a DMG and `--universal` builds one binary for Apple silicon and Intel.

### Windows

```powershell
apps\windows\build.ps1 -Installer
```

You need Rust with the MSVC toolchain, and Inno Setup 6 for `-Installer`. The result is a self-contained folder (`dist\windows-native\<arch>\app`): the executable, the Windows App SDK runtime it needs, icons and the browser extension. Nothing else has to be installed on the target PC. The first build downloads that runtime from NuGet.

The installer sets the app up per user (no administrator prompt) and registers `odm://` links.

`windows-reactor` is a preview library. The version in use is pinned to a commit in `apps/windows/Cargo.toml`.

### Linux

```bash
# Debian 13 / Ubuntu 25.04 or later
sudo apt-get install build-essential pkg-config zip libgtk-4-dev libadwaita-1-dev qt6-base-dev qt6-declarative-dev qt6-declarative-dev-tools
# Fedora
sudo dnf install gcc gcc-c++ zip rpm-build gtk4-devel libadwaita-devel qt6-qtbase-devel qt6-qtdeclarative-devel

packaging/linux/build-packages.sh
```

This builds one package for your distribution family and CPU in `dist/linux-native/`. Installing it pulls in what the interfaces need at run time (GTK 4 and libadwaita; Qt 6, Kirigami and the Plasma desktop style). It holds both interfaces and a launcher, `open-download-manager`, that starts the Kirigami one on Plasma and the GTK one everywhere else. `--ui=gnome|plasma` or `ODM_UI=gnome|plasma` overrides the choice.

The tray icon is a StatusNotifierItem: built into Plasma; on GNOME it needs the AppIndicator extension (Ubuntu ships it). Without a tray, closing the window quits the app instead of hiding it.

## Install the browser extension

**Chrome, Edge, Brave, Opera and Vivaldi:** install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/open-download-manager/gljdhgkcfehamjcgnlcgpjhahfglkfja). Edge asks you to allow extensions from other stores first. Then [pair it with the app](#pair-the-extension-with-the-app).

**Firefox:** install it from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/odm-open-download-manager/). Then [pair it with the app](#pair-the-extension-with-the-app).

### Load it from a build

To run your own build: `bash extension/build.sh` builds the extensions into `extension/dist/`, and the installers and packages ship a copy. In the app, **Settings → Browser integration → Show extension folder** opens it (**Settings → Browser** in the native-toolkit apps).

- **Chrome / Edge / Brave / Opera / Vivaldi**: open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked* and pick `extension/dist/chromium`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on* and pick `extension/dist/firefox/manifest.json`. Firefox removes a temporary add-on when it closes.

The build also packs each extension into one file in `extension/dist/`:

- `odm-chromium.crx`: a packed extension. With *Developer mode* on, drag it onto `chrome://extensions`. Chrome on Windows and macOS turns off extensions that don't come from the Chrome Web Store, so use *Load unpacked* there.
- `odm-chromium.zip`: the same files unsigned, the form the Chrome Web Store and Edge Add-ons take as an upload.
- `odm-firefox.xpi`: an unsigned package. Firefox Developer Edition, Nightly and ESR install it from `about:addons` → *Install Add-on From File* once `xpinstall.signatures.required` is off in `about:config`. Release Firefox only installs add-ons that Mozilla has signed, so use the one on [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/odm-open-download-manager/) there.

The Firefox manifest declares what the extension passes to the app (`data_collection_permissions`: the cookies that go with a download, as authentication information); Firefox 140 and later show that when the extension is installed.

### Pair the extension with the app

After installing it, pair the extension with the app, once per browser: in the app open **Settings → Browser integration** (**Settings → Browser** in the native-toolkit apps) and press **Copy key**; click the extension's toolbar button, open **Connection**, paste the key under **Pairing key** and save.

The extension talks to the app on `127.0.0.1:8901`. Everything it sends (links and the cookies that go with them) is encrypted with the pairing key, and the app's answers are too. Another program that listens on that port learns nothing and is not believed, and nothing that lacks the key — a web page, another extension, a local script — can make the app start a download. **New key** in the same settings page unpairs every browser.

## Features

**Engine**
- HTTP(S) and FTP downloads with up to 32 connections per file, with IDM-style dynamic segmentation: when a connection finishes its range, it takes over the back half of the largest remaining segment, so every connection stays busy until the end
- Resume across pauses, crashes and restarts. Progress is checkpointed per segment, and `If-Range` with ETag/Last-Modified detects files that changed on the server
- Falls back to one connection, and restarts on failure, when a server doesn't support byte ranges
- Retries with backoff per connection. Clear errors for 403/404/410 and expired links
- **Refresh link**: point an expired download at a new URL and keep the progress already made
- Global speed limit (combined) and per-download limits, both adjustable while downloading
- A limit on how many downloads run at once (4 by default); each queue has its own
- FTP and FTPS: `ftp://`, `ftpes://` (explicit TLS) and `ftps://` (implicit TLS), passive mode, resume and split downloads through `REST`, size through `SIZE`. A user name and password can be in the link or in the Add dialog's Authentication fields; either way they are stored like the app's other passwords, not in the link. The proxy setting doesn't apply to FTP
- HLS and DASH streams (`.m3u8`, `.mpd`): the Add dialog lists the qualities and audio tracks a stream offers, with estimated sizes. The segments download over several connections and are joined into one file: MPEG-TS or MP4 for HLS, MP4 or WebM for DASH. A separate MP4 audio track is muxed into the video; any other separate audio track is saved beside the video, and the download says so. HLS AES-128 encryption is supported. Paused and interrupted stream downloads continue from the segments already fetched. DRM-protected streams (Widevine, PlayReady, FairPlay) and live streams can't be downloaded; the Add dialog says so
- Proxy settings: system, none, HTTP or SOCKS5, with authentication
- Basic auth, cookies, referrer, custom user agent and custom headers
- Checksum verification (SHA-256, SHA-1, MD5)
- Uses the system trust store for TLS (rustls with the platform verifier)
- A redirect from https to plain http fails unless you allow it in Settings → Advanced. The same rule covers a stream: playlists, segments and decryption keys that an https manifest lists at http addresses are refused
- Stored cookies, passwords, custom header values, the proxy password and the extension's pairing key are encrypted: with DPAPI on Windows, and on macOS and Linux with a key held by the login Keychain or the Secret Service (GNOME Keyring, KWallet). If the keystore doesn't answer (a declined prompt, a locked keyring), what was encrypted earlier is left untouched until it does; where there is no keystore, the database is readable only by your account. A finished download forgets its cookies, password and custom headers

**App**
- Main window with a library (all, active, unfinished and finished downloads), categories and queues, a search field that matches names, links and folders, a sortable list with multi-select, context menus and keyboard shortcuts, a details panel with the segment map and a 60-second speed graph, and a status bar
- Categories (Video, Music, Documents, Compressed, Programs, General) that sort downloads by file type, each into its own folder; their file types and folders can be changed
- Add dialog: probes the link (size, resumability, protocol), fills the name in from `Content-Disposition`, picks the category automatically, offers recent folders, a connections selector, checksum, and auth/cookies/headers. For an HLS or DASH stream it offers the qualities and audio tracks. Asks to overwrite, rename or resume when the file already exists
- Redownload a file from the start, and delete finished downloads from the list in one step
- Batch downloads: several links, or patterns such as `img[001-120].jpg` and `[a-z]`
- Per-download progress window with a live segment map, a per-connection table, a speed graph, a speed limit for that download and a "when finished" action
- Queues and scheduler: start and stop times, weekdays, files at a time, retrying failed downloads, a reorderable queue, and sleep, shut down or quit when the queue finishes (after a 60-second countdown you can cancel)
- Site grabber: lists the files linked from a page, optionally following links one or two levels deep, filtered by type
- Hugging Face repositories (More menu, the tray, or paste a repository's address into Add URL): give `owner/name` or any huggingface.co address of a model, dataset or Space (a branch, tag, commit or folder included), pick files by pattern such as `*.safetensors` or `*Q4_K_M*`, and pull them over several connections each, pinned to one commit, in the repository's own folder layout and checked against their SHA-256. Each file gets the same download record `hf download --local-dir` keeps (`.cache/huggingface/download/`), so ODM and the `hf` tool each know which of the other's files are up to date; files already saved are left out. Private and gated repositories take an access token, which the app can remember encrypted by the system (Windows data protection, or the Keychain / keyring), or the token of your `hf auth login`. A token is only sent to huggingface.co: for any other address (a mirror) the window says where the files come from, sends neither the remembered token nor your login's, and sends a token you typed only if you tick the box that names that host, and only over https. A file already in the folder is only replaced by one that passes its SHA-256 check. In the app only; the native-toolkit apps don't have it yet
- Clipboard monitor, drag links onto the window, import and export link lists, and the `odm://add?url=…` deep link
- Menu-bar / system-tray icon showing activity state, with a menu to add a link, start the main queue, pause everything, set the speed limit and open the grabber, scheduler and settings
- Notifications for finished and failed downloads and finished queues, launch at login (started in the tray), dark and light themes, a compact list density, and toolbar buttons that show their labels always, on hover or never

**Browser extension**
- Takes over matching downloads (by file type and optional minimum size), passing along cookies, referrer and user agent so links that need a login still work
- Hold Option/Alt (configurable) while clicking to let the browser handle a download, or pause capture for 10 minutes from the toolbar popup
- Context menus: download a link, media, an image, the links in a selection, or every link on the page
- Detects audio and video files and HLS/DASH streams a page loads and lists them in the popup (a stream under the page's title), and shows a "Download" button over videos; for a streamed video it hands the stream to the app, which offers its qualities
- The toolbar popup also takes a link to send to the app, and shows whether the app is connected
- Paired with the app by a key: everything between them is encrypted, and nothing without the key can start a download (see [Install the browser extension](#install-the-browser-extension))

**Theme studio**

The Theme studio (More menu, or Settings → Appearance) builds color profiles that restyle every window of the app. Changes preview live in all open windows while you edit.

- Colors: one for each window layer (window, header and sidebar, panels, cards, fields, menus), for text and secondary text, the accent, and each status color. An HSV picker with a hue ring, a saturation/brightness triangle, and hex and H/S/V fields
- Interface style: standard glass panels, a starship deck (colour-blocked pill buttons and curved elbow bars), a CRT terminal (square wireframe boxes, scanlines, inverted highlights) or soft frosted glass. Each style draws from the profile's own colors
- Outlines: separate color and width for the window, layers and controls, an optional neon glow, and corner roundness
- Glass: panel and header opacity, background blur, background glows, and a flat mode with no highlights or shadows
- Effects: falling code behind the panels, and cherry blossom petals or snow drifting over the windows, each with its own strength. They pause while a window is hidden and hold still when the system asks for reduced motion
- Fonts: the interface font and the number font, picked from the fonts installed on your computer or from an imported font file, with a size scale
- Panel art: a `.png`, `.jpg`, `.webp` or `.svg` picture behind the window, header, sidebar, download list, details panel, status bar and dialogs. Each can cover, fit, stretch, tile or take a custom size, be dragged into position, and be tinted with the panel's color
- Buttons: your own pictures for 16 toolbar and menu buttons, and background skins for ordinary and primary buttons
- Presets to start from: all black, all white, high contrast dark and light, and black or white with neon outlines
- Four complete themes built in: LCARS (TNG), Sakura, Yuki and Matrix Terminal, each with its own interface style, fonts and pictures. Change one and it becomes your own copy
- Profiles export to a single `.odmtheme` file that carries its pictures and fonts, and import from one (Claude Prism's `.prismtheme` files import too). An imported profile is checked field by field before it is used, and can't replace status icons or make one action look like another
- Every picture a profile uses, picked or imported, is decoded and saved again as a plain PNG, so only its pixels are stored and shared (no metadata or hidden data, and an SVG, JPEG or WebP is kept only as the picture it draws)
- Text and status colors that can't be read against one of the profile's backgrounds are shown in black or white instead, and the studio tells you
- A title bar drawn by the app, so the profile reaches the window frame too (Settings → Appearance; macOS keeps its own title bar)

If a profile ever makes the windows hard to use, choose **Use the default theme** from the tray menu, or start the app with `--reset-theme`. The profile stays in the Theme studio's list.

The native-toolkit apps have everything under Engine, App and Browser extension except the list density and the toolbar button styles; they don't have the Theme studio or the custom title bar. The Plasma app follows the desktop's color scheme.

## Not supported yet

- DRM-protected streams (Widevine, PlayReady, FairPlay) and live streams
- FTP through a proxy

## Development

Run the app from the source tree (on Linux, install the libraries listed under "Build the app" first):

```bash
bash extension/build.sh                 # the app bundles extension/dist
npm --prefix ui ci
# terminal 1: UI with hot reload
npm --prefix ui run dev
# terminal 2: app pointing at the dev server
cargo run -p open-download-manager
```

`ui/dist` is committed so the macOS script works without Node. After changing the UI, run `npm --prefix ui run build` and commit `ui/dist` too; CI fails if it is stale.

Run a native-toolkit app:

```bash
cargo run -p odm-gnome                  # GTK/libadwaita
cargo run -p odm-plasma                 # Kirigami (needs Plasma's QML modules to run)
cargo run -p odm-windows                # on Windows
```

Tests and lints (the `checks` workflow runs the first group on every pull request; the Linux apps are linted in the `linux-native` workflow, where their toolkits are installed):

```bash
cargo test -p odm-core                       # engine, against local HTTP and FTP servers that can simulate failures
cargo test -p odm-ffi --features test-hooks  # the engine's interface
cargo test -p odm-ui -p odm-linux            # shared front-end logic, Linux services
cargo clippy -p odm-core -p odm-ffi -p odm-ui -p odm-linux --all-targets -- -D warnings
cargo clippy -p odm-gnome -p odm-plasma --all-targets -- -D warnings
cargo clippy -p odm-macos --all-targets -- -D warnings    # on a Mac
npm --prefix ui run check
```

A debug build of the native macOS app (`cargo run -p odm-macos`) reads a few variables for trying it without touching the installed copy: `ODM_DATA_DIR=<folder>` keeps its list and settings there, `ODM_PORT=<port>` moves the browser bridge off the port the extension uses, `ODM_OPEN=add,batch,web,grabber,scheduler,settings,progress` opens those windows at startup (`ODM_ADD_URL=<link>` sets the link the Add window starts with), and `ODM_SHOTS=<folder>` keeps the app in the background and saves a PNG of each of its windows there every two seconds.

The native Windows app can be type-checked from macOS or Linux without the engine, whose C dependencies don't cross-compile:

```bash
rustup target add x86_64-pc-windows-msvc
cargo check -p odm-windows --target x86_64-pc-windows-msvc --no-default-features
```

### CI and releases

- **`desktop`** (every push to `main` outside the native-toolkit apps): builds the app's Windows installers and Linux `.deb`/`.rpm` packages for x64 and ARM64. Each is installed (in clean Debian and Fedora containers for Linux), launched, and used for a real download through the browser bridge, which is checked byte for byte. For tags and manual runs it also builds the universal macOS DMG and runs the same check. The Tauri CLI version is pinned in `ui/package.json`.
- **`windows-native`**: builds the native Windows app for x64 and ARM64, packs the installer, installs it silently, launches it, opens an `odm://` link through the running instance, and runs the download check.
- **`linux-native`**: builds and lints both Linux interfaces in Debian 13 and Fedora containers (x64 and ARM64), then installs each package in a clean container, starts it once as KDE and once as GNOME, opens an `odm://` link, and runs the download check.
- **`macos-native`**: lints and builds the native macOS app and DMG, launches it, opens an `odm://` link, and runs the download check.
- **Releases**: push a tag such as `v0.2.0`. The version must match `Cargo.toml`, `tauri.conf.json`, `ui/package.json` and the extension manifests. The `desktop` workflow builds the app for every platform and the native-toolkit apps, and creates a draft release with all of the installers attached.

Builds made by CI are unsigned. Windows SmartScreen and macOS Gatekeeper will warn the first time you open one. To check a release download, compare it with `SHA256SUMS.txt` from the same release: `sha256sum -c --ignore-missing SHA256SUMS.txt` in the folder with the download (`shasum -a 256 -c --ignore-missing SHA256SUMS.txt` on macOS), or `Get-FileHash` on Windows. Each release file also carries a build provenance attestation: `gh attestation verify <file> --repo zbreilly/open-download-manager` confirms it was built by this repository's workflow.

## Layout

```
src-tauri/, ui/      the app (Tauri 2 shell and commands; Svelte 5 interface, Theme studio)
apps/macos/          native macOS app (Rust, AppKit through objc2), build.sh, Info.plist
apps/windows/        native Windows app (Rust, WinUI 3 through windows-reactor), build.ps1, installer/
apps/gnome/          GTK 4 + libadwaita app (Rust)
apps/plasma/         Kirigami app: Rust backend, list model and view-models (src/), QML views (qml/)
crates/odm-core/     engine: task.rs (segmented downloader), manager.rs (list, queues, scheduler, limits, events),
                     client.rs (HTTP, probe), ftp.rs (FTP/FTPS), stream.rs (HLS/DASH downloads; hls.rs and
                     dash.rs parse manifests, mp4.rs muxes audio into video), store.rs (SQLite), secret.rs (stored
                     secrets, system keystore), pairing.rs (extension pairing), limiter.rs (speed limits),
                     grabber.rs, util.rs
crates/odm-ffi/      the engine's interface: C functions (include/odm.h) and the same contract for Rust (api)
crates/odm-ui/       front-end logic shared by the native-toolkit apps: store, filtering and sorting, Add form, formatting
crates/odm-linux/    Linux desktop services (single instance, tray, notifications, keep-awake, power, autostart)
                     and the open-download-manager launcher
packaging/linux/     desktop file, AppStream metadata, build-packages.sh (.deb / .rpm)
extension/           browser extension source (src/), manifests, build.sh -> extension/dist, store/ (icon and
                     screenshots for the add-on stores)
themes/              ready-made color profiles (.odmtheme) to import in the Theme studio
docs/images/         the pictures on this page
scripts/             build-macos-tauri.sh (the app), build-macos.sh (native), ci/ (test server and checks used by CI)
download-manager-ui/ design spec (HANDOFF.md), tokens, reference screens, brand assets
legacy/              the earlier prototype (std-only engine, Swift shell, v1 extension), kept for reference
```

App data (the download list, queues and settings) is stored in SQLite under `~/Library/Application Support/app.opendm.desktop/` on macOS, `%APPDATA%\app.opendm.desktop\` on Windows and `~/.local/share/app.opendm.desktop/` on Linux. While a download is in progress it is written to `name.odmpart` next to the final file, which is renamed when the download finishes. A stream download keeps its segments in a `name.odmpart.d` folder beside it until they are joined.

## License

Open Download Manager is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You may use, study, modify and share it. Any version you distribute, or run as a network service, must be released under the same license with its complete source code.

Third-party components keep their own licenses: the Rust and npm dependencies (MIT, Apache-2.0, BSD, ISC, MPL-2.0 and similar), the toolkits the apps link at run time (GTK and libadwaita, Qt and KDE Frameworks, the Windows App SDK), and IBM Plex Sans and JetBrains Mono under the SIL Open Font License (`ui/src/assets/fonts/`).

### Name and logo

The AGPL covers the code, not the brand. "Open Download Manager", "ODM" and the ODM logo identify the official project. Forks are welcome but must use a different name and logo, and must not suggest they are the official release.

## Privacy

The app and the extension collect nothing and send nothing to the project or anyone else. The details are in [PRIVACY.md](PRIVACY.md).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Opening a pull request means you agree to its contributor terms.
