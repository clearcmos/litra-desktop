# litra-desktop

Desktop front-ends for Logitech Litra lights: a KDE Plasma 6 plasmoid and a
macOS menubar app. Both sit on top of
[`timrogers/litra-rs`](https://github.com/timrogers/litra-rs).

**This is not a fork.** It contains no copy of upstream's Rust. The plasmoid
shells out to the `litra` binary; the menubar app depends on the `litra` crate
from crates.io. There is nothing to merge and no upstream branch to track.

## Project structure

- `Cargo.toml` - `litra-menubar` binary. Depends on `litra` from crates.io with
  `default-features = false`; see the comment in the file for why that matters.
- `src/main.rs` - the macOS menubar app (egui + `tray-icon`). Uses only
  `litra::{Device, DeviceHandle, Litra}`, all public API.
- `tray-plasmoid/` - the Plasma 6 plasmoid. Links nothing; shells out to `litra`.
  - `package/metadata.json` - plasmoid manifest. **The plugin id
    `io.github.clearcmos.litra` is load-bearing**: Plasma stores it in the
    panel's applet config, so changing it makes the widget vanish from an
    existing panel rather than upgrade in place.
  - `package/contents/ui/main.qml` - the widget. Compact and full
    representations, device polled on a timer, slider commands throttled.
  - `package/contents/code/litra.mjs` - pure parsing and unit-conversion
    helpers. An ES module so QML (`import "../code/litra.mjs" as Litra`, Qt 6
    treats `.mjs` as ECMAScript) and `node --test` load the identical file.
    Keep it free of Qt and Plasma references; it is the only part of the widget
    that is unit-testable.
  - `tests/litra.test.mjs` - unit tests for those helpers. No Qt, no device.
  - `tests/run-qml-checks.sh` - resolves the Qt 6 tools and runs either the full
    qmllint (default, needs Plasma installed) or a `qmlformat` parse check
    (`--parse-only`, used by CI).
  - `tests/check-packaging.sh` - runs the real `package()` from `PKGBUILD` and
    asserts every file under `tray-plasmoid/package/` reaches the installed
    widget.
  - `install.sh` - dev installer via `kpackagetool6` into
    `~/.local/share/plasma/plasmoids/`.
- `PKGBUILD` - the `litra-plasmoid` Arch package. Ships the widget only and
  `depends=('litra')` for the CLI. **Builds no Rust at all.**

## Checks

Every one of these runs in `.github/workflows/ci.yml`. One line each:

```bash
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo build --locked
node --test tray-plasmoid/tests/*.test.mjs
bash tray-plasmoid/tests/run-qml-checks.sh
shellcheck tray-plasmoid/install.sh tray-plasmoid/tests/*.sh
shellcheck --shell=bash --exclude=SC2034,SC2154,SC2164 PKGBUILD
bash tray-plasmoid/tests/check-packaging.sh
```

Notes:

- Do not call `qmllint` or `qmlformat` directly, and do not add category flags
  to the parse-only mode. There is no portable name for the Qt 6 tools (Arch
  keeps them in `/usr/lib/qt6/bin` and the Qt 5 `qmllint` at
  `/usr/bin/qmllint`, where it exits 0 on Plasma 6 QML without reading it), and
  category flags are not portable across Qt versions: 6.11 has
  `--unresolved-type` and `--missing-property`, 6.4 on ubuntu-latest rejects
  both as unknown options. `run-qml-checks.sh` resolves the binaries and asserts
  Qt 6. Override with `QMLLINT=` or `QMLFORMAT=`.
- **The full QML lint only runs locally, not in CI.** A GitHub runner has the Qt
  tools but none of the QtQuick or Plasma QML modules, so `PlasmoidItem` and
  every Plasma property are unknown names there and no type checking is possible
  at all. CI runs `--parse-only`, which uses `qmlformat` (no warning categories,
  so nothing to drift) purely to confirm `main.qml` parses. Do not read a green
  CI as "the QML is lint-clean".
- `src/main.rs` has no tests by choice. It is a macOS-oriented egui/`tray-icon`
  event loop; CI compiles, formats and clippy-lints it so it cannot rot.

## Code style

- Plasmoid QML keeps imports versionless (Plasma 6 / Qt 6 style) and uses
  `Plasma5Support.DataSource` with the `executable` engine for shell calls.
- `main.qml` carries `pragma ComponentBehavior: Bound` so `root` resolves inside
  the representation Components. Without it qmllint reports every such access as
  unqualified, which buries real findings.
- New plasmoid logic that can be written as a pure function belongs in
  `contents/code/litra.mjs` with a test, not inline in `main.qml`. QML in a
  Plasma widget is only testable by installing it and looking at the panel.
- No em dashes or double dashes in prose (project rule).

## Decision log

### 2026-09-14 - split out of the litra-rs fork

This code previously lived in `clearcmos/litra-rs`, a fork of upstream. The fork
changed **zero lines** of upstream Rust (`src/lib.rs`, `src/main.rs`,
`src/mcp.rs` were byte-identical), so it existed purely to carry two GUIs and a
PKGBUILD. The cost was real: a 30-commit upstream backlog, a Rust 1.92 to 1.95
toolchain gap pinned in four places, a 5,959-line `Cargo.lock` diff on every
merge, and `cargo audit` triage for crates only the unused macOS binary pulled.

Neither GUI needed the fork. The plasmoid shells out and uses only upstream CLI
commands. The menubar app imports only `litra::{DeviceHandle, Litra}`, both
public API, verified by compiling it against the crates.io release before
committing to this layout. So both moved here and the fork was retired.

`default-features = false` on the `litra` dependency drops 86 transitive crates
(the CLI and MCP stacks: clap, tabled, ureq, rmcp, tokio) and every advisory
that came with them, rustls included.

### 2026-09-14 - the tray icon lied about the light

Inherited from the fork, kept here because the design still depends on it. The
widget used to hold `lightOn` as a local boolean flipped only by its own toggle;
nothing read the hardware. Any out-of-band change left the icon stale forever,
and a plasmashell restart reset it to "off" regardless of the light.

`main.qml` now polls `litra devices --json` (1.5 s expanded, 5 s collapsed, plus
an immediate read at load) and drives every property from the reply. Things that
fix depends on:

- **Per-field settle windows, not a global one.** A poll issued just before a
  command lands reports the pre-command state and undoes the user's click. Power,
  brightness and temperature each hold their own 900 ms window, so an
  out-of-band power change still lands while a slider is being dragged.
- **Drag state lives on `root`.** The sliders are inside `fullRepresentation`,
  which Plasma destroys when the popup closes, so the poll handler cannot reach
  `brightnessSlider.pressed`.
- **One chained shell command, not three sources.** `Plasma5Support.DataSource`
  runs separate sources concurrently, so `litra on` plus brightness plus
  temperature raced three processes for the same HID handle.
- **Sliders stay live while the light is off.** Verified against the hardware:
  the device stores brightness and temperature while off and stays off.
- **`LITRA_DISABLE_UPDATE_CHECK=1` on the poll.** The CLI otherwise makes a
  daily network call, from inside plasmashell.

### 2026-09-14 - the plasmoid shipped without a file it imports

`package()` used to name each plasmoid file individually, so a new file shipped
only if someone remembered to add a line, and a plasmoid missing an imported
module fails to load outright rather than degrading. It now copies the package
tree wholesale, with `check-packaging.sh` running the real `package()` as a
regression gate. The gate was confirmed to fail against the old version.
