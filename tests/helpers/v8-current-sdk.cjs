"use strict";
// Windows 诊断在自己的新目录转译当前 SDK；不复制旧 demo、不修改发布／冻结平台输出。
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), assert = require("node:assert/strict");
module.exports = function writeCurrentV8Sdk(root, bundle, modules, bindingProfile = "speed") {
  const relative = path.relative(root, bundle);
  assert.ok(!path.isAbsolute(relative) && !relative.startsWith(".."));
  assert.ok(relative.startsWith(".generated-checks" + path.sep) || relative.startsWith("artifacts" + path.sep), "diagnostic output only");
  assert.ok(["speed", "compact"].includes(bindingProfile));
  const ts = require(path.join(root, "node_modules/typescript"));
  const {
    materializeSpeedOnlyGeneratedSource,
    speedDirectNativeConstructorExportsSource,
    speedFlattenIndexReexports,
    transformTranspiledGeneratedClassesToLazy,
  } = require(path.join(root, "tools/build-minigame-js-resources/build-minigame-js-resources.cjs"));
  const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex"), records = [];
  for (const module of modules) {
    assert.match(module, /^godottsx\/[a-zA-Z0-9_./-]+\.js$/u); assert.ok(!module.split("/").includes(".."));
    const sourceRelative = "js-core/" + module.slice("godottsx/".length, -3) + ".ts";
    const source = path.join(root, sourceRelative), bytes = fs.readFileSync(source);
    const input = sourceRelative === "js-core/generated/godot.typed.generated.ts"
      ? materializeSpeedOnlyGeneratedSource(bytes.toString("utf8"), bindingProfile) : bytes.toString("utf8");
    const result = ts.transpileModule(input, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, sourceMap: false, inlineSourceMap: false, esModuleInterop: false }, fileName: source, reportDiagnostics: true });
    const error = result.diagnostics?.find(d => d.category === ts.DiagnosticCategory.Error);
    assert.ok(!error, error && ts.flattenDiagnosticMessageText(error.messageText, "\n"));
    let output = result.outputText.replace(/\bObject\.defineProperty\(exports,/gu, "globalThis.Object.defineProperty(exports,");
    if (
      (sourceRelative === "js-core/generated/godot.typed.generated.ts" ||
        sourceRelative === "js-core/generated/godot.full.generated.ts") &&
      typeof transformTranspiledGeneratedClassesToLazy === "function"
    ) {
      output = transformTranspiledGeneratedClassesToLazy(output);
    }
    if (sourceRelative === "js-core/generated/godot.typed.generated.ts" && bindingProfile === "speed") {
      output += `\n${speedDirectNativeConstructorExportsSource(output)}\n`;
    } else if (sourceRelative === "js-core/index.ts" && bindingProfile === "speed" && typeof speedFlattenIndexReexports === "function") {
      output = speedFlattenIndexReexports(output);
    }
    if (module === "godottsx/godot-typed-api.js" || module === "godottsx/generated/godot.full.generated.js") assert.ok(output.includes("createCallableFromFunction"), "current native Function factory must be wired: " + module);
    const dest = path.join(bundle, module); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, output, { flag: "wx" });
    assert.equal(hash(fs.readFileSync(source)), hash(bytes), "SDK source unchanged during transpile");
    records.push({ module, source: sourceRelative, sourceSha256: hash(bytes), outputSha256: hash(Buffer.from(output)) });
  }
  return { kind: "current-typescript-sdk-commonjs", bindingProfile, typescriptVersion: ts.version, modules: records, frozenPlatformOutputsTouched: false };
};
