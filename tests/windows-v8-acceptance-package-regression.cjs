"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const ts = require("typescript");
const { explicitMappings, inside } = require("../tools/windows-v8-acceptance-package/kit/cli.cjs");

// 编译真正TS并在CommonJS的Function封装中抛错，对照实际V8栈位置。
const source = "export function fail(): never {\n  const text: string = 'mapped';\n\n  throw new Error(text);\n}\nfail();\n";
const compiled = ts.transpileModule(source, { fileName: "Probe.ts", compilerOptions: {
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, sourceMap: true } });
const map = explicitMappings(JSON.parse(compiled.sourceMapText), "Probe.js", "src/Probe.ts");
let stack;
try { Function("require", "module", "exports", compiled.outputText + "\n//# sourceURL=Probe.js")(() => {}, {}, {}); }
catch (error) { stack = error.stack; }
assert.match(stack, /mapped/);
const frame = stack.match(/Probe\.js:(\d+):(\d+)/);
assert.ok(frame);
const matched = map.x_godottsxLineMappings.filter(item => item.generatedLine === Number(frame[1]) && item.generatedColumn <= Number(frame[2]))
  .sort((a,b) => b.generatedColumn - a.generatedColumn)[0];
assert.equal(matched.source, "res://src/Probe.ts");
assert.equal(matched.sourceLine, 4);
assert.throws(() => explicitMappings({mappings:"!"}, "Probe.js", "Probe.ts"), /VLQ/);
assert.throws(() => explicitMappings({mappings:"g"}, "Probe.js", "Probe.ts"), /截断/);
const root = path.resolve(".generated-checks/package-path-boundary");
assert.equal(inside(root, path.join(root, "output", "file")), path.join(root, "output", "file"));
assert.throws(() => inside(root, root), /专属目录/);
assert.throws(() => inside(root, path.resolve(root, "../outside")), /专属目录/);
assert.throws(() => inside(root, path.resolve(root + "-prefix-confusion/file")), /专属目录/);
console.log("Windows验收包：真实TS映射及输出目录边界通过。");
