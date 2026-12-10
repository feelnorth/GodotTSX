#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools/windows-v8-canonical-commercial/build-common-host.cjs"),
  "utf8",
);
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const compatibilityPatch = fs.readFileSync(
  path.join(
    root,
    "third_party/godot-engine-patches/0002-gdextension-methodbind-release-argument-types.patch",
  ),
  "utf8",
);

const builder = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const args = builder.buildArguments();
assert.ok(args.includes("target=template_release") && args.includes("tests=no"));
assert.ok(args.includes("disable_path_overrides=no") && args.includes("module_GodotJS_enabled=yes"));
assert.ok(args.includes("skip_js_runtime=yes") && args.includes("use_typescript=no"));
assert.deepEqual(args.filter(arg => arg.startsWith("custom_modules=")),
  ["custom_modules=" + builder.moduleDir.split(path.sep).join("/")]);
assert.equal(path.basename(builder.artifactPath), "godot.windows.template_release.x86_64.godotjs462comparison.v8136shared.exe");
assert.equal(builder.parseArgs(["--jobs=1"]).jobs, 1);
assert.ok(builder.parseArgs(["--check"]).check);
for (const marker of [
  "pathOverridesEnabled: true", "engineTypedHostModuleEnabled: false", "modifiedGodotSources:",
  "Staged GodotJS source differs from its pinned checkout",
  "GodotJS source checkout must remain clean",
  "GODOTJS_ORIGIN",
  "ensureToolDependencies",
  "--no-checkout",
  "core.autocrlf",
  "check 模式禁止联网或创建依赖",
  "pnpm@10.11.0 安装",
  "npm_execpath",
  "ensureIsolatedGodotJsModule",
  "ensureGodotJsModuleJunction",
  "GodotJS source checkout must remain clean before isolated copy",
  "godottsx-generated-isolated-godotjs-module-v1",
  "pnpm-10.11.0",
  "install\", \"--frozen-lockfile",
  "GodotJS scripts/out 缺失；check 模式禁止生成",
  "__pycache__",
  ".pyc",
  "common-host-build-failures",
  "msvcC1002",
  "msvcC1060",
  "retained: true",
  "ensureGdextensionMethodBindReleaseArgumentTypesPatch",
  "gdextensionMethodBindReleaseArgumentTypes",
  "reverseCheckPassed: true",
  "core/extension/gdextension.cpp",
  "0002-gdextension-methodbind-release-argument-types.patch",
]) {
  assert.match(source, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.equal(
  packageJson.scripts["build:windows-v8-canonical-common-host"],
  "node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs",
);
assert.equal(
  packageJson.scripts["validate:windows-v8-canonical-common-host"],
  "node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs --check",
);
assert.doesNotMatch(source, /module_GodotJS_enabled=no/u);
assert.doesNotMatch(source, /target=editor/u);
assert.match(compatibilityPatch, /core\/extension\/gdextension\.cpp/u);
assert.match(compatibilityPatch, /_generate_argument_types\(p_method_info->argument_count\)/u);
assert.match(compatibilityPatch, /^-#ifdef DEBUG_ENABLED$/mu);
assert.match(compatibilityPatch, /^-#endif \/\/ DEBUG_ENABLED$/mu);
assert.match(compatibilityPatch, /GodotJS require the cached argument types in release templates too/u);

// 执行原函数的隔离副本，缺失输入时不许读取 Git 或写文件；不启动 builder/宿主。
const isolatedModuleFunction = source.slice(
  source.indexOf("function ensureIsolatedGodotJsModule(checkOnly) {"),
  source.indexOf("function godotJsRuntimeBundlePaths() {"),
);
assert.match(isolatedModuleFunction, /check 模式禁止创建/u);
function exerciseIsolatedCopy(functionSource, { exists, checkOnly }) {
  const calls = [];
  const isolatedGodotJsModuleDir = path.join(root, "isolated-check-fixture", "GodotJS");
  const sandbox = {
    assert, path, options: { checkOnly }, isolatedGodotJsModuleDir,
    godotJsSourceDir: path.join(root, "pinned-source-fixture"), GODOTJS_SHA: "pinned-head",
    fs: {
      existsSync: () => exists,
      mkdirSync: (...args) => calls.push({ kind: "mkdir", args }),
      cpSync: (...args) => calls.push({ kind: "copy", args }),
      writeFileSync: (...args) => calls.push({ kind: "write", args }),
    },
    git: (_dir, args) => {
      calls.push({ kind: "git", args });
      if (args[0] === "rev-parse") return "pinned-head";
      if (args[0] === "status") return "";
      return "pinned-origin";
    },
    normalizePath: value => value.replaceAll("\\", "/"),
    relative: value => path.relative(root, value).replaceAll("\\", "/"),
  };
  let error = null;
  try {
    vm.runInNewContext(functionSource + "\nensureIsolatedGodotJsModule(options.checkOnly);", sandbox, { timeout: 1000 });
  } catch (caught) { error = caught; }
  return { calls, error };
}
const missingCheck = exerciseIsolatedCopy(isolatedModuleFunction, { exists: false, checkOnly: true });
assert.match(missingCheck.error?.message || "", /check 模式禁止创建/u);
assert.deepEqual(missingCheck.calls, [], "check 必须在 Git 与任何写入之前拒绝缺失输入");
const existingCheck = exerciseIsolatedCopy(isolatedModuleFunction, { exists: true, checkOnly: true });
assert.equal(existingCheck.error, null);
assert.deepEqual(existingCheck.calls, []);
const buildCopy = exerciseIsolatedCopy(isolatedModuleFunction, { exists: false, checkOnly: false });
assert.equal(buildCopy.error, null);
assert.deepEqual(buildCopy.calls.filter(x => x.kind !== "git").map(x => x.kind), ["mkdir", "copy", "write"]);
assert.equal(buildCopy.calls.find(x => x.kind === "write").args[2].flag, "wx");
// 负向控制：移除唯一保护后，原缺陷必须重新出现，防止仅匹配字符串的假回归。
const withoutCheckGuard = isolatedModuleFunction.replace(
  /^  assert\.equal\(checkOnly, false, "GodotJS 隔离源码副本缺失；check 模式禁止创建"\);\r?\n/mu,
  "",
);
assert.notEqual(withoutCheckGuard, isolatedModuleFunction);
const oldBehavior = exerciseIsolatedCopy(withoutCheckGuard, { exists: false, checkOnly: true });
assert.equal(oldBehavior.error, null);
assert.equal(oldBehavior.calls.some(x => x.kind === "copy"), true, "旧缺口须被负向控制捕获");

console.log("Windows V8 GodotJS 单模块对比宿主构建契约通过。");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
