# litra-desktop

A KDE Plasma 6 plasmoid for Logitech Litra lights. It shells out to the `litra`
binary from [`timrogers/litra-rs`](https://github.com/timrogers/litra-rs).

**This is not a fork.** It contains no copy of upstream's code, so there is
nothing to merge and no upstream branch to track.

## Project structure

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
  - `tests/run-unit-tests.sh` - runs them and fails under 95% coverage.
  - `tests/widget/run.mjs` - behaviour tests for `main.qml`: the real file under
    plain `qml6`, off screen, with the fake `litra` and `systemctl` in
    `tests/widget/bin/`. Never touches the real light or systemd. Needs Plasma.
  - `tests/run-qml-checks.sh` - resolves the Qt 6 tools and runs either the full
    qmllint (default, needs Plasma installed) or a `qmlformat` parse check
    (`--parse-only`, used by CI).
  - `tests/check-packaging.sh` - runs the real `package()` from `PKGBUILD` and
    asserts every file under `tray-plasmoid/package/` reaches the installed
    widget.
  - `install.sh` - dev installer via `kpackagetool6` into
    `~/.local/share/plasma/plasmoids/`.
- `PKGBUILD` - the `litra-plasmoid` Arch package. Ships the widget only and
  `depends=('litra')` for the CLI.

## Checks

These run in `.github/workflows/ci.yml`, except for the two that need Plasma: CI
runs `run-qml-checks.sh` with `--parse-only` and leaves out `widget/run.mjs`. Run
both here before pushing a change to `main.qml`. One line each:

```bash
bash tray-plasmoid/tests/run-unit-tests.sh
npx --yes prettier@3.10.3 --check 'tray-plasmoid/**/*.mjs'
bash tray-plasmoid/tests/run-qml-checks.sh
node tray-plasmoid/tests/widget/run.mjs
shellcheck tray-plasmoid/install.sh tray-plasmoid/tests/*.sh tray-plasmoid/tests/widget/bin/*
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
- `widget/run.mjs` proves what the widget does with the light, not how it looks
  or how clicks behave in the panel. The fake light answers the way the CLI does,
  so a change in the CLI's own behaviour needs a look at the real one.
- Dependabot updates the pinned GitHub Actions monthly. The Prettier version is
  written in `ci.yml`, `README.md` and here, and is bumped by hand.
- There is no changelog and there are no releases: git history is the record,
  and `pkgver` in `PKGBUILD` comes from the commit count and hash.

## Code style

- Plasmoid QML keeps imports versionless (Plasma 6 / Qt 6 style) and uses
  `Plasma5Support.DataSource` with the `executable` engine for shell calls.
- `main.qml` carries `pragma ComponentBehavior: Bound` so `root` resolves inside
  the representation Components. Without it qmllint reports every such access as
  unqualified, which buries real findings.
- New plasmoid logic that can be written as a pure function belongs in
  `contents/code/litra.mjs` with a test, not inline in `main.qml`. Behaviour that
  needs QML gets a scenario in `tests/widget/run.mjs`.
- No em dashes or double dashes in prose (project rule).

## Decision log

### 2026-12-29 - defects found by an audit

Each has a scenario in `tests/widget/run.mjs` that failed before the fix.

- **Turn On wrote old values back.** It sent `on`, then the popup's brightness
  and temperature. Those are read once when the popup opens, so after
  agent-light restored the user's 250 lm, Turn On put its 40 lm back. It now
  sends only `on`, since the device keeps both values while off.
- **The 10 s guards did not work.** A command that never returned kept every
  later read from being used, and a stuck read was "retried" by connecting a
  source that was still connected, which does nothing. Both are now dropped after
  `stuckMs`. The CLI waits for the light's answer with no limit of its own.
- **Garbled reads were clamped.** Two processes reading the light at once can get
  each other's answers. A value outside the device's range now discards the whole
  read. One that is wrong but inside the range still cannot be told apart, so the
  icon can be wrong until the next read.
- **Writes overlapped.** Only reads were kept apart from writes. Commands now run
  one at a time, and a newer slider value replaces one still waiting.
- **Every command left a source name in plasmashell for good**, because each had
  a serial number. The suffix now alternates between two values.
- `qmllint` exits 0 on warnings by default, so the full lint could not fail. It
  now runs with `--max-warnings 0`.

### 2026-09-14 - split out of the litra-rs fork

This code previously lived in `clearcmos/litra-rs`, a fork of upstream that
changed none of upstream's own code. It existed only to carry the widget and a
PKGBUILD, at the cost of a merge backlog and toolchain pins. The plasmoid uses
only upstream CLI commands, so it moved here and the fork was retired.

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

### 2026-12-28 - a switch for the agent-light service

The popup has a switch for `agent-light.service`, a user unit from outside this
repository that lights the Litra when a coding agent finishes. The widget only
runs `systemctl --user enable --now` or `disable --now` on it, so the choice
outlives a logout, and it hides the switch where the unit is not installed.
The command goes through `shell.run()` although it is not a `litra` call: a
stopping service switches its own light off first, and `systemctl` returns only
after that, so no device read overlaps it. The unit's state is read when the
widget loads, when the popup opens and after a command, not on the poll timer.

### 2026-09-15 - concurrent CLI calls corrupt the power reading

The clearest finding here, and not a UI bug at all. `litra devices --json` and
`litra brightness` open the same hidraw device, and **a read taken while a write
is in flight returns the wrong power state**. Measured: 9 of 21 reads reported
the light as off while it was physically on, with writes issued at the rate a
slider drag produces. Sequential access is reliable at every delay tested; only
overlap corrupts. Symptom was the tray icon and the ON/OFF line flipping while
adjusting sliders, and again when reopening the popup, because opening fires an
immediate read that landed on top of commands still finishing.

Reads are therefore kept apart from this widget's own commands:

- `statusSource.poll()` refuses to start while `shell.busy`.
- A read that gets overlapped mid-flight is discarded, detected by `shell.busy`
  on return or by `shell.serial` having advanced during it.
- A command or read that takes longer than `stuckMs` is dropped, so it cannot
  suppress reads for the rest of the session (see 2026-12-29).

**Anything added here that shells out to `litra` must go through `shell.run()`
and respect these guards.** A bare `connectSource` will reintroduce this, and it
presents as a flickering icon rather than as an obvious error.

### 2026-09-15 - polls fought the sliders

Three separate mechanisms, all introduced with the polling work, all presenting
as values resetting themselves while being adjusted:

- **A poll after every command.** `shell.onNewData` re-read the device each
  time, so a drag at roughly 12 Hz queued a read per command, each reporting the
  state from when it started, landing out of order on the values being dragged.
  Replaced with `settleRead`, one re-read once command activity stops.
- **Silently dropped commands.** The executable engine keys sources by command
  string and `connectSource` on an already-connected source is a no-op, so
  dragging back over a value just sent (70, 71, 70) dropped the repeat. The
  device stayed on the older value while the UI showed the newer one, and the
  next poll "corrected" the UI backwards. Every invocation carries a trailing
  shell comment that differs from the one before it (two values since
  2026-12-29).
- **Polls overwriting bound properties.** The guard was 900 ms while polling
  every 1500 ms, so it always expired before the next poll and every adjustment
  got a device write behind it. While the popup is open the user now owns
  brightness and temperature: they are adopted once on open and after either
  switch is used, then left alone.
  Power is still adopted continuously, since a stale icon is the bug this widget
  exists to prevent, and a button is not something anyone drags.

Both sliders also carry `snapMode: SnapAlways`; without it the handle rests
between steps while a rounded value is sent, so the two disagree. The status
line no longer restates brightness and temperature, which made it re-render on
every drag.

### 2026-09-14 - the plasmoid shipped without a file it imports

`package()` used to name each plasmoid file individually, so a new file shipped
only if someone remembered to add a line, and a plasmoid missing an imported
module fails to load outright rather than degrading. It now copies the package
tree wholesale, with `check-packaging.sh` running the real `package()` as a
regression gate. The gate was confirmed to fail against the old version.
