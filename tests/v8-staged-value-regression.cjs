"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { windowsV8FixtureSdk } = require("./helpers/windows-v8-fixture-sdk.cjs");
const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
const root = path.resolve(__dirname, "..");
const runtime = path.join(root, "native/godottsx_runtime/backends/v8");
const header = fs.readFileSync(path.join(runtime, "v8_typed_object_arena.h"), "utf8");
const bindings = fs.readFileSync(path.join(runtime, "v8_typed_bindings.cpp"), "utf8");
const sdkSource = fs.readFileSync(path.join(root, "dist/js-core/godot-typed-api.js"), "utf8");
const types = ["Vector2", "Vector2i", "Vector3", "Vector3i", "Vector4", "Vector4i", "Color", "Rect2",
  "Rect2i", "AABB", "Quaternion", "Plane", "Basis", "Transform2D", "Transform3D", "Projection"];
const bindReturn = definition(sdkSource, "function bindNativeValueReturn(");
assert.doesNotMatch(bindReturn, /__proto__\s*:|\bObject\.setPrototypeOf\s*\(/,
  "Native returns must allocate with the final prototype");
const nativeEnum = definition(header, "enum class V8NativeValuePrototype");
assert.deepEqual([...nativeEnum.matchAll(/^\s+(\w+),/gm)].map(match => match[1]), [...types.map(t => t.toUpperCase()), "COUNT"]);
if (process.argv.includes("--compile")) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "v8-staged-value-"));
  try {
    fs.writeFileSync(path.join(work, "stage-types.inc"), nativeEnum + ";\n" +
      definition(header, "struct V8NativeValueReturnStage") + ";\n");
    fs.writeFileSync(path.join(work, "stage-functions.inc"),
      definition(bindings, "bool bind_v8_value_return_stage(") + "\ntemplate <size_t N>\n" +
      definition(bindings, "v8::MaybeLocal<v8::Object> try_v8_staged_value("));
    const script = path.join(work, "fixture.js");
    fs.writeFileSync(script, `
const types = ${JSON.stringify(types)};
const sizes = [2,2,3,3,4,4,4,4,4,6,4,4,9,6,12,16];
const nativeValuePrototypes = Object.fromEntries(types.map(name => [name, {}]));
${bindReturn}
let nested = false;
Object.defineProperty(nativeValuePrototypes, "_bindReturn", {value(stage) {
  const build = bindNativeValueReturn(stage);
  return slot => {
    const outer = build(slot);
    if (!nested) {
      nested = true;
      const inner = nativeRead(15, 8000);
      if (inner.w.w !== 8015) throw Error("inner projection");
      nested = false;
    }
    return outer;
  };
}});
globalThis.__godottsxNativeValuePrototypesV1 = Object.freeze(nativeValuePrototypes);
function verify(object, values) {
  if (Object.getPrototypeOf(object) !== nativeValuePrototypes[object.__godotType]) throw Error("prototype");
  const keys = Reflect.ownKeys(object);
  if (keys[0] !== "__godotType") throw Error("type tag order");
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(object, key);
    if (!field.writable || !field.configurable || !field.enumerable) throw Error("descriptor " + key);
  }
  for (const [key, val] of Object.entries(object)) {
    if (key === "__godotType") continue;
    if (typeof val === "number") values.push(val); else verify(val, values);
  }
}
function check(base) {
  // Reenter while the outer Projection is still being materialized.
  const create = Object.create;
  let reentered = false;
  try {
    Object.create = function(prototype) {
      if (!reentered) {
        reentered = true;
        const inner = nativeRead(15, 4000);
        if (inner.x.x !== 4000 || inner.w.w !== 4015) throw Error("reentrant result");
      }
      return create(prototype);
    };
    const projection = nativeRead(15, base);
    if (!reentered || projection.x.x !== base || projection.w.w !== base + 15) throw Error("stage overwrite");
  } finally {
    Object.create = create;
  }
  for (let i = 0; i < types.length; i++) {
    const result = nativeRead(i, base), next = nativeRead(i, -base), values = [];
    if (result === next || result.__godotType !== types[i]) throw Error("identity " + types[i]);
    verify(result, values);
    if (values.length !== sizes[i] || !values.every((n, j) => n === base + j)) throw Error("fields " + types[i]);
  }
}
`);
    const sdk = windowsV8FixtureSdk(root);
    const { compiler, env } = resolveMsvcCompiler();
    const options = { cwd: work, env, windowsHide: true, encoding: "utf8", timeout: 120000 };
    const exe = path.join(work, "check.exe");
    const built = cp.spawnSync(compiler, ["/nologo", "/MT", "/O2", "/utf-8", ...sdk.compileFlags,
      "/DNOMINMAX", "/D_ITERATOR_DEBUG_LEVEL=0", "/I" + work, path.join(__dirname, "fixtures/v8-staged-value.cpp"),
      "/Fe:" + exe, "/link", "/INCREMENTAL:NO", ...sdk.linkFlags], options);
    assert.ifError(built.error);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const run = cp.spawnSync(exe, [script], options);
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    process.stdout.write(run.stdout);
  } finally {
    fs.rmSync(work, { force: true, recursive: true });
  }
}
