"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { lifecycle: phases, events } = require("./gdclass-lifecycle.json");
const root = path.resolve(__dirname, "../..");

// SDK、小游戏适配器和 V8 内核都能独立发布，运行时没有共享的模块加载器。
function syncLifecycleNames(checkOnly = false) {
  function update(name, render) {
    const file = path.join(root, name);
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
    const after = render(before);
    if (before === after) return;
    if (checkOnly) throw new Error("Stale generated lifecycle names: " + name);
    fs.writeFileSync(file, after);
  }
  for (const name of ["js-core/behaviour-runtime.ts", "native/godottsx_runtime/backends/v8/kernel/v8_fast_suite_kernel.ts",
    "wechat-host/godottsx-minigame-compat.js"]) {
    update(name, source => {
      const block = /^( *)\/\/ BEGIN GENERATED GDCLASS HOOKS\n[\s\S]*?^\1\/\/ END GENERATED GDCLASS HOOKS/m;
      if (!block.test(source)) throw new Error("Missing lifecycle declaration: " + name);
      return source.replace(block, (_, indent) => [
        "// BEGIN GENERATED GDCLASS HOOKS", "const gdclassHooks = {",
        ...Object.entries(phases).map(([key, names]) => `  ${key}: ${JSON.stringify(names)},`),
        name.endsWith(".ts") ? "} as const;" : "};",
        ...(name === "js-core/behaviour-runtime.ts" ? ["const gdclassEvents = {",
          ...Object.entries(events).map(([key, method]) => `  ${key}: ${JSON.stringify(method)},`), "} as const;"] : []),
        "// END GENERATED GDCLASS HOOKS",
      ].map(line => indent + line).join("\n"));
    });
  }
  update("native/godottsx_runtime/godot/godottsx_removed_hook_diagnostics.inc", () =>
    "// Generated from the CLI migration map; editor diagnostics only.\n" +
    Object.entries(require("./lifecycle-migration.cjs").replacements)
      .map(([oldName, method]) => `{"${oldName}", "${method}"},`).join("\n") + "\n");
  update("native/godottsx_runtime/godot/godottsx_lifecycle_names.inc", () =>
    "// Generated from gdclass-lifecycle.json.\n" + Object.entries(phases).flatMap(([phase, names]) =>
      names.map(name => `{"${phase}", "${name}", false},`)).concat(
        Object.entries(events).map(([event, name]) => `{"${event}", "${name}", true},`)).join("\n") + "\n");
}

module.exports = { syncLifecycleNames };
if (require.main === module) syncLifecycleNames(process.argv.includes("--check"));
