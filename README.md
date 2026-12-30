# litra-desktop

A KDE Plasma 6 widget for Logitech Litra lights, for the panel or system tray.

It shells out to the `litra` CLI from
[`timrogers/litra-rs`](https://github.com/timrogers/litra-rs). This repository
contains no copy of that project and patches nothing in it.

## Features

- Reads the device on a timer, so the icon and tooltip follow the light even
  when something else changes it: a shell, a keybinding, the MCP server, or the
  button on the light itself. The sliders take the light's values when the popup
  opens.
- Brightness and temperature sliders, throttled to roughly 12 Hz, live whether
  the light is on or off (the device stores both while it is off).
- Lightbulb icon that changes on click and is corrected by the next read if the
  light did not follow.
- Middle-click the tray icon to toggle power without opening the popup.

## Install on Arch

```bash
makepkg -si
```

That builds the `litra-plasmoid` package, which depends on `litra` from the AUR
for the CLI. Then add the widget: right-click the panel or system tray,
**Add or Manage Widgets**, search **Litra Glow Control**.

## Install elsewhere

Requires `kpackagetool6` (Plasma 6) and the `litra` CLI on `PATH`.

```bash
cd tray-plasmoid && ./install.sh
kquitapp6 plasmashell && (setsid plasmashell &) >/dev/null 2>&1
```

## Device access

The `litra` package installs the udev rule that grants non-root access. If the
CLI reports no devices, confirm your user is in the `video` group.

## Development

```bash
bash tray-plasmoid/tests/run-unit-tests.sh
npx --yes prettier@3.10.3 --check 'tray-plasmoid/**/*.mjs'
bash tray-plasmoid/tests/run-qml-checks.sh
bash tray-plasmoid/tests/check-packaging.sh
node tray-plasmoid/tests/widget/run.mjs
shellcheck tray-plasmoid/install.sh tray-plasmoid/tests/*.sh tray-plasmoid/tests/widget/bin/*
shellcheck --shell=bash --exclude=SC2034,SC2154,SC2164 PKGBUILD
```

The plasmoid's parsing and unit-conversion logic lives in
[`tray-plasmoid/package/contents/code/litra.mjs`](tray-plasmoid/package/contents/code/litra.mjs),
an ECMAScript module that QML and Node both load unchanged, so it is tested
without Qt, Plasma or a connected light. `tests/widget/run.mjs` runs the widget
itself off screen against a fake light; it needs Plasma installed, so it does not
run in CI.

## License

MIT. The upstream `litra` CLI is MIT, copyright Tim Rogers.
