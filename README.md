# litra-desktop

Desktop front-ends for Logitech Litra lights:

- **KDE Plasma 6 plasmoid** - a system tray widget for Linux.
- **macOS menubar app** - a menu bar icon with the same controls.

Both sit on top of [`timrogers/litra-rs`](https://github.com/timrogers/litra-rs),
which provides the `litra` CLI and Rust library. This repository contains no
copy of it: the plasmoid shells out to the `litra` binary, and the menubar app
depends on the `litra` crate from crates.io. Nothing here patches upstream, so
there is no fork to keep in sync.

## KDE Plasma plasmoid

A Plasma 6 widget for the panel or system tray.

- Reads the device on a timer, so the icon, sliders and tooltip follow the
  light even when something else changes it: a shell, a keybinding, the MCP
  server, or the button on the light itself.
- Brightness and temperature sliders, throttled to roughly 12 Hz, live whether
  the light is on or off (the device stores both while it is off).
- Lightbulb icon, lit only when the hardware reports the light as on.
- Middle-click the tray icon to toggle power without opening the popup.

### Install on Arch

```bash
makepkg -si
```

That builds the `litra-plasmoid` package, which depends on `litra` from the AUR
for the CLI. Then add the widget: right-click the panel or system tray,
**Add or Manage Widgets**, search **Litra Glow Control**.

### Install elsewhere

Requires `kpackagetool6` (Plasma 6) and the `litra` CLI on `PATH`.

```bash
cd tray-plasmoid && ./install.sh
kquitapp6 plasmashell && (setsid plasmashell &) >/dev/null 2>&1
```

## macOS menubar app

```bash
cargo build --release
./target/release/litra-menubar
```

It links the `litra` crate directly rather than shelling out, so it needs no
separate CLI install. It is not built by the Arch package.

## Device access on Linux

The `litra` package installs the udev rule that grants non-root access. If the
CLI reports no devices, confirm your user is in the `video` group.

## Development

```bash
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo build --locked
node --test tray-plasmoid/tests/*.test.mjs
bash tray-plasmoid/tests/run-qml-checks.sh
bash tray-plasmoid/tests/check-packaging.sh
shellcheck tray-plasmoid/install.sh tray-plasmoid/tests/*.sh
shellcheck --shell=bash --exclude=SC2034,SC2154,SC2164 PKGBUILD
```

The plasmoid's parsing and unit-conversion logic lives in
[`tray-plasmoid/package/contents/code/litra.mjs`](tray-plasmoid/package/contents/code/litra.mjs),
an ECMAScript module that QML and Node both load unchanged, so it is tested
without Qt, Plasma or a connected light.

## License

MIT. The upstream `litra` library and CLI are MIT, copyright Tim Rogers.
