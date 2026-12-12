<div align="center">

<img src="rust/src-tauri/icons/icon.png" alt="Serica logo" width="96" height="96">

# Serica

**A fast, native browser for Windows and macOS.** [serica.live](https://www.serica.live)

[![Latest release](https://img.shields.io/github/v/release/icesucksatguitar/Serica?label=release)](https://github.com/icesucksatguitar/Serica/releases/latest)
[![License: All Rights Reserved](https://img.shields.io/badge/license-All%20Rights%20Reserved-red.svg)](LICENSE)

<img src="docs/screenshots/new-tab-dark.png" alt="Serica's new tab with widgets, the clock and the website dock" width="900">

### Download: [Windows (.msi)](https://github.com/icesucksatguitar/Serica/releases/latest/download/Serica-Setup-x64.msi) · [macOS (.dmg)](https://github.com/icesucksatguitar/Serica/releases/latest/download/Serica-macOS-universal.dmg)

</div>

> **Windows SmartScreen:** Serica isn't code-signed yet. If Windows warns you, click **More info → Run anyway**.

## Features

- **Spaces and a vertical sidebar**, with pinned tabs, folders, and Today tabs that archive themselves. Top tabs are available too.
- **Shields:** ad and tracker blocking built on Brave's [`adblock-rust`](https://github.com/brave/adblock-rust).
- **Focus Mode:** block sites for a set time or on a schedule, with locked lists and local statistics.
- **Command palette** (<kbd>Ctrl</kbd>+<kbd>K</kbd>) for URLs, search, open tabs and commands.
- **Theme Studio:** a theme for each space, light or dark.
- **Tab hibernation** to free memory from idle tabs.
- **Import** of bookmarks, history and passwords from other browsers.
- **Chrome Web Store extensions**, a download manager, a privacy tunnel and automatic updates.
- **Local MCP server** that lets AI agents control your tabs. It is off by default; see [docs/mcp.md](docs/mcp.md).

<img src="docs/screenshots/spaces-sidebar.png" alt="The sidebar over a GitHub page, with pinned and Today tabs" width="820">

## Building from source

**Windows** needs Windows 10/11 with WebView2, [Rust](https://rustup.rs) 1.80+, Node.js 20+ and the Visual Studio C++ Build Tools.

```bash
git clone https://github.com/icesucksatguitar/Serica.git
cd Serica/rust && npm install && cd ..
python build.py --test    # build and open a test copy with its own profile
python build.py --dev     # hot reload
python build.py --help    # local builds, releases and UI patches
```

**macOS:** see [macos/README.md](macos/README.md). Windows architecture notes are in [rust/README.md](rust/README.md).

Run the tests with `cargo test` in `rust/src-tauri`, and `npx tsc --noEmit && npm test` in `rust`.

## License

[All Rights Reserved](LICENSE)
