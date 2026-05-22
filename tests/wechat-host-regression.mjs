import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createCommercialMiniGameRuntime } from "../wechat-host/game.js";
import { createWxMock } from "../wechat-host/wx-mock.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const hostRoot = path.join(root, "wechat-host");

function createPapiBridge() {
  const bridgeJson = [];
  return {
    bridgeJson,
    dispatchJson(json) {
      bridgeJson.push(json);
      const command = JSON.parse(json);
      const { op, params } = command.payload;
      if (op === "papi.class.create") {
        return {
          ok: true,
          commandId: command.id,
          value: { __godotType: "ObjectRef", handle: params.handle, className: params.className },
        };
      }
      if (op === "papi.object.set") {
        return { ok: true, commandId: command.id, value: null };
      }
      return { ok: false, commandId: command.id, error: `unsupported op: ${op}` };
    },
  };
}

const wx = createWxMock();
const bridge = createPapiBridge();
const commercial = createCommercialMiniGameRuntime({ wx, bridge });

assert.deepEqual(wx.handlerCounts, { show: 1, hide: 1, touchStart: 1, touchMove: 1, touchEnd: 1 });
wx.triggerShow();
wx.triggerHide();
wx.triggerTouchStart([{ identifier: 1, x: 10, y: 20 }]);
wx.triggerTouchMove([{ identifier: 1, x: 12, y: 24 }]);
wx.triggerTouchEnd([{ identifier: 1, x: 12, y: 24 }]);
assert.deepEqual(
  commercial.runtime.host.takeEvents().map(event => event.type),
  ["wechat.show", "wechat.hide", "wechat.touch_start", "wechat.touch_move", "wechat.touch_end"],
);

const label = await commercial.runtime.generated.createLabel();
await label.setText("Puerts-style host");
assert.deepEqual(
  bridge.bridgeJson.map(json => JSON.parse(json).payload.op),
  ["papi.class.create", "papi.object.set"],
);

commercial.platform.setStorage("profile", { level: 3 });
assert.deepEqual(commercial.platform.getStorage("profile"), { level: 3 });
const audio = commercial.platform.createAudio("user://sfx/click.mp3");
assert.equal(audio.src, "wxfile://user-data/sfx/click.mp3");
audio.play();
audio.stop();
commercial.dispose();
assert.deepEqual(wx.handlerCounts, { show: 0, hide: 0, touchStart: 0, touchMove: 0, touchEnd: 0 });

const hostFiles = fs.readdirSync(hostRoot).filter(file => file.endsWith(".js"));
const bannedPatterns = [
  /\bdocument\b/,
  /\blocalStorage\b/,
  /from\s+["']godot["']/,
  /import\s+["']godot["']/,
  /GodotJS/i,
  /\bV8\b/i,
];

for (const file of hostFiles) {
  const text = fs.readFileSync(path.join(hostRoot, file), "utf8");
  for (const pattern of bannedPatterns) {
    if (file === "wechat-godot-adapter.js" && pattern.source === "\\bdocument\\b") {
      continue;
    }
    assert.ok(!pattern.test(text), `Banned host dependency ${pattern} found in ${file}`);
  }
}

console.log("WeChat-style commercial host regression passed.");
