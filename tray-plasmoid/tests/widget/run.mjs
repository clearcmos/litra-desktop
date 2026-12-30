// Behaviour tests for main.qml, off screen and against a fake light.
//
//     node tray-plasmoid/tests/widget/run.mjs
//
// Runs the real main.qml under plain qml6 with stand-ins for what only
// plasmashell provides, and with bin/ first on PATH, so no test reaches the
// real light or systemd. Needs qml6 and the Plasma QML modules, so it runs on a
// workstation with Plasma and not in CI. Scenarios run in parallel; the slowest
// waits out the widget's 10 s limit on a stuck command.

import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const here = import.meta.dirname;
const contents = join(here, "../../package/contents");

// plasmashell supplies the PlasmoidItem type, the Plasmoid attached object and
// i18n(). An Item with the same members stands in for them.
const ROOT = `Item {
    property bool expanded: true
    property string toolTipMainText
    property string toolTipSubText
    property var preferredRepresentation
    property Component compactRepresentation
    property Component fullRepresentation
    function i18n(text, ...values) { return values.reduce((t, v, i) => t.replace("%" + (i + 1), v), text) }
`;

function widgetSource() {
    const source = readFileSync(join(contents, "ui/main.qml"), "utf8");
    assert.match(source, /^PlasmoidItem \{$/m);
    return source
        .replace(/^import org\.kde\.plasma\.plasmoid$/m, "")
        .replace(/^PlasmoidItem \{$/m, ROOT)
        .replace(/^ {4}Plasmoid\.(\w+):/gm, "    property var plasmoid_$1:");
}

/** Steps are [milliseconds, QML statement]; snap("name") records the state. */
function harness(steps) {
    const list = steps.map(([at, code]) => `{ at: ${at}, run: () => { ${code} } }`).join(",\n        ");
    return `import QtQuick
import QtQuick.Window
import org.kde.plasma.plasma5support as Plasma5Support
Window {
    id: win
    visible: true
    readonly property double started: Date.now()
    property int next: 0
    property var steps: [
        ${list}
    ]
    Widget { id: w; anchors.fill: parent }
    Loader { id: popup; anchors.fill: parent; sourceComponent: w.fullRepresentation }
    // Its keys show which source names plasmashell would keep for good.
    Plasma5Support.DataSource {
        id: bystander
        engine: "executable"
        onNewData: source => disconnectSource(source)
    }
    function sh(command) { bystander.connectSource(command) }
    function snap(name) {
        console.log("SNAP " + JSON.stringify({ name, on: w.lightOn, percent: w.brightness, status: w.statusText,
            agentInstalled: w.agentLightInstalled, agentOn: w.agentLightOn, names: Object.keys(bystander.data).length }))
    }
    // A slider dragged through values, one every 20 ms
    property var dragValues: []
    function drag(values) { dragValues = values; dragTimer.start() }
    Timer {
        id: dragTimer
        interval: 20
        repeat: true
        onTriggered: {
            if (win.dragValues.length === 0) { stop(); return }
            w.brightness = win.dragValues.shift()
            w.pumpBrightness()
        }
    }
    Timer {
        interval: 20
        repeat: true
        running: true
        onTriggered: {
            while (win.next < win.steps.length && Date.now() - win.started >= win.steps[win.next].at)
                win.steps[win.next++].run()
            if (win.next === win.steps.length) Qt.quit()
        }
    }
}
`;
}

async function run({ on = false, lumen = 125, flags = [] }, steps) {
    const dir = mkdtempSync(join(tmpdir(), "litra-widget-"));
    try {
        const light = join(dir, "light");
        mkdirSync(light);
        for (const [name, value] of Object.entries({ on, lumen, unit: "active", log: "" })) {
            writeFileSync(join(light, name), `${value}\n`);
        }
        for (const flag of flags) {
            writeFileSync(join(light, flag), "");
        }
        cpSync(join(contents, "code"), join(dir, "code"), { recursive: true });
        cpSync(join(contents, "icons"), join(dir, "icons"), { recursive: true });
        mkdirSync(join(dir, "ui"));
        writeFileSync(join(dir, "ui/Widget.qml"), widgetSource());
        writeFileSync(join(dir, "ui/main.qml"), harness(steps));

        const child = spawn("qml6", ["main.qml"], {
            cwd: join(dir, "ui"),
            timeout: 45000,
            env: {
                ...process.env,
                PATH: `${join(here, "bin")}:${process.env.PATH}`,
                FAKE_LIGHT: light,
                QML_DISABLE_DISK_CACHE: "1",
                QT_QPA_PLATFORM: "offscreen",
                QT_FORCE_STDERR_LOGGING: "1",
                QT_QUICK_CONTROLS_STYLE: "org.kde.desktop",
            },
        });
        let output = "";
        child.stdout.on("data", (chunk) => (output += chunk));
        child.stderr.on("data", (chunk) => (output += chunk));
        const code = await new Promise((resolve, reject) => {
            child.on("error", reject);
            child.on("close", resolve);
        });
        assert.equal(code, 0, output);

        const snaps = {};
        for (const [, json] of output.matchAll(/SNAP (\{.*\})$/gm)) {
            const snap = JSON.parse(json);
            snaps[snap.name] = snap;
        }
        const calls = readFileSync(join(light, "log"), "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => {
                const [at, pid, updateCheck, event, command, ...args] = line.split(" ");
                return { at: Number(at), pid, updateCheck, event, command, args };
            });
        const read = (name) => readFileSync(join(light, name), "utf8").trim();
        return { snaps, calls, output, device: { on: read("on") === "true", lumen: Number(read("lumen")) } };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const options = { concurrency: true };

test("widget", options, async (t) => {
    const scenarios = [];
    const scenario = (name, body) => scenarios.push(t.test(name, body));

    // The popup held the agent light's 40 lm and Turn On wrote it over the
    // 250 lm the user had set.
    scenario("Turn On keeps the brightness the light has", async () => {
        const { snaps, device } = await run({ on: true, lumen: 40 }, [
            [1000, `snap("open"); w.setAgentLight(false)`],
            [4000, `snap("off"); w.togglePower()`],
            [6500, `snap("on")`],
        ]);
        assert.equal(snaps.open.percent, 9);
        assert.equal(snaps.off.on, false);
        assert.equal(snaps.off.percent, 100);
        assert.deepEqual(device, { on: true, lumen: 250 });
        assert.equal(snaps.on.percent, 100);
    });

    scenario("the sliders still set the light, on or off", async () => {
        const { snaps, device } = await run({ on: false }, [
            [1000, `w.brightness = 50; w.pumpBrightness()`],
            [2000, `w.togglePower()`],
            [4500, `snap("end")`],
        ]);
        assert.deepEqual(device, { on: true, lumen: 135 });
        assert.equal(snaps.end.percent, 50);
    });

    // Every read was thrown away while a command that never returned counted as
    // running, so the icon froze until plasmashell restarted.
    scenario("a stuck command does not stop the widget following the light", async () => {
        const { snaps, device } = await run({ on: true }, [
            [1000, `sh("touch $FAKE_LIGHT/hang-write")`],
            [1300, `w.applyBrightness()`],
            [2000, `sh("echo false > $FAKE_LIGHT/on")`],
            [14500, `snap("later"); w.brightness = 50; w.applyBrightness()`],
            [16500, `snap("end")`],
        ]);
        assert.equal(snaps.later.on, false);
        assert.match(snaps.later.status, /did not finish/);
        assert.equal(device.lumen, 135);
        assert.equal(snaps.end.status, "Off");
    });

    // The retry reconnected a source that was still connected, which does nothing.
    scenario("a stuck read does not stop the widget following the light", async () => {
        const { snaps } = await run({ on: true }, [
            [1000, `sh("touch $FAKE_LIGHT/hang-read")`],
            [4000, `sh("echo false > $FAKE_LIGHT/on")`],
            [16500, `snap("later")`],
        ]);
        assert.equal(snaps.later.on, false);
        assert.equal(snaps.later.status, "Off");
    });

    scenario("a change made elsewhere shows at the next read", async () => {
        const { snaps } = await run({ on: true }, [
            [1000, `snap("before"); sh("echo false > $FAKE_LIGHT/on")`],
            [3500, `snap("after")`],
        ]);
        assert.equal(snaps.before.on, true);
        assert.equal(snaps.after.on, false);
    });

    // One reading of 3700 lm was shown as 100% and then written to the light.
    scenario("a garbled reading is not used", async () => {
        const { snaps, device } = await run({ flags: ["garble"] }, [
            [1000, `snap("garbled")`],
            [3000, `snap("next"); w.togglePower()`],
            [5000, `snap("end")`],
        ]);
        assert.equal(snaps.garbled.status, "Checking device...");
        assert.equal(snaps.next.percent, 46);
        assert.deepEqual(device, { on: true, lumen: 125 });
    });

    // The next good read cleared the message after 0.9 s.
    scenario("a failed switch goes back and its error stays until the popup closes", async () => {
        const { snaps } = await run({ flags: ["disable-fails"] }, [
            [1000, `w.setAgentLight(false)`],
            [4500, `snap("failed"); w.expanded = false`],
            [4700, `w.expanded = true; snap("reopened")`],
        ]);
        assert.equal(snaps.failed.agentOn, true);
        assert.match(snaps.failed.status, /systemctl: .*Access denied/);
        assert.equal(snaps.reopened.status, "Off");
    });

    scenario("the switch stays when systemctl fails to answer", async () => {
        const { snaps } = await run({}, [
            [1000, `snap("before"); sh("touch $FAKE_LIGHT/show-fails")`],
            [1500, `w.expanded = false; w.expanded = true`],
            [2500, `snap("after")`],
        ]);
        assert.equal(snaps.before.agentInstalled, true);
        assert.equal(snaps.after.agentInstalled, true);
        assert.equal(snaps.after.agentOn, true);
    });

    // Writes overlapped and could land out of order, and each one left a new
    // source name in plasmashell for good.
    scenario("a drag writes one value at a time, ends on the last, and reuses names", async () => {
        const { snaps, calls, device } = await run({ on: true, flags: ["slow"] }, [
            [1000, `drag(Array.from({ length: 150 }, (_, i) => 60 + i % 4))`],
            [6000, `snap("first"); drag(Array.from({ length: 150 }, (_, i) => 60 + i % 4).concat(75))`],
            [11500, `snap("second")`],
        ]);
        const writes = calls.filter((call) => call.command === "brightness");
        assert.ok(writes.length > 20);
        writes.forEach((call, i) => assert.equal(call.event, i % 2 === 0 ? "start" : "end", "writes overlapped"));
        assert.equal(device.lumen, 193);
        assert.ok(snaps.second.names - snaps.first.names <= 4, `${snaps.first.names} then ${snaps.second.names} names`);
    });

    scenario("no litra call may check for updates", async () => {
        const { calls } = await run({}, [
            [500, `w.togglePower(); w.applyBrightness(); w.applyTemperature()`],
            [2500, `w.togglePower()`],
            [3500, ``],
        ]);
        assert.deepEqual(
            new Set(calls.map((call) => call.command)),
            new Set(["devices", "on", "off", "brightness", "temperature"]),
        );
        assert.deepEqual([...new Set(calls.map((call) => call.updateCheck))], ["1"]);
    });

    await Promise.all(scenarios);
});
