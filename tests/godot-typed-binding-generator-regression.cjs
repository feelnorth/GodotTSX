const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  listGeneratedTypedBindingCppFiles,
  readGeneratedTypedBindingsFromDirectory,
} = require("./helpers/generated-typed-bindings-source.cjs");

const repoRoot = path.resolve(__dirname, "..");
const generatorPath = "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs";
const apiFixturePath = "api-fixtures/godot-extension-api.sample.json";
const outputDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings");
const fixtureDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings-fixture");
const negativeDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings-negative");
const rawMetadataDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings-raw-metadata");
const exposurePath = "api-fixtures/godot-typed-binding-exposure.sample.json";
const generatedBaseFileNames = [
  "godot.typed.ids.ts",
  "godot.typed.generated.ts",
  "godot.typed.generated.d.ts",
  "godot_typed_binding_ids.h",
  "godot_typed_bindings.h",
  "godot_typed_bindings.cpp",
  "godot-typed-abi.manifest.json",
  "godot-typed-object-model.manifest.json",
  "godot-typed-binding-report.json",
];

fs.rmSync(outputDir, { recursive: true, force: true });
fs.rmSync(fixtureDir, { recursive: true, force: true });
fs.rmSync(negativeDir, { recursive: true, force: true });
fs.rmSync(rawMetadataDir, { recursive: true, force: true });
fs.mkdirSync(negativeDir, { recursive: true });

const sampleApi = JSON.parse(fs.readFileSync(path.join(repoRoot, apiFixturePath), "utf8"));
addPropertyAccessorMetadata(sampleApi);
fs.mkdirSync(fixtureDir, { recursive: true });
const completeApiFixturePath = path.join(fixtureDir, "extension_api.json");
fs.writeFileSync(completeApiFixturePath, `${JSON.stringify(sampleApi, null, 2)}\n`, "utf8");

const result = spawnSync(
  process.execPath,
  [generatorPath, completeApiFixturePath, outputDir, exposurePath],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
);

assert.equal(
  result.status,
  0,
  `Generator exited with ${result.status}.
stdout:
${result.stdout}
stderr:
${result.stderr}`
);

const readGenerated = (fileName) => fs.readFileSync(path.join(outputDir, fileName), "utf8");

const typedIds = readGenerated("godot.typed.ids.ts");
const headerIds = readGenerated("godot_typed_binding_ids.h");
const cppBindings = readGeneratedTypedBindingsFromDirectory(outputDir);
const facade = readGenerated("godot.typed.generated.ts");
const manifest = JSON.parse(readGenerated("godot-typed-abi.manifest.json"));
const report = JSON.parse(readGenerated("godot-typed-binding-report.json"));
const generatedFileNames = [
  ...generatedBaseFileNames,
  ...listGeneratedTypedBindingCppFiles(outputDir)
    .map((filePath) => path.basename(filePath))
    .filter((fileName) => fileName !== "godot_typed_bindings.cpp"),
];

assert.match(typedIds, /export const GODOT_TYPED_CLASS_IDS/);
assert.match(typedIds, /RigidBody3D:\s*1003/);
assert.match(headerIds, /JSB_CLASS_RIGIDBODY3D\s*=\s*1003/);
assert.match(cppBindings, /jsb_typed_call_RigidBody3D_apply_central_impulse/);
assert.match(cppBindings, /target->apply_central_impulse\(impulse\)/);
assert.doesNotMatch(cppBindings, /Vector3\s+target;\s*[\s\S]*?target->look_at\(target\)/);
assert.match(cppBindings, /Node \*typed_ret = static_cast<Node \*>\(ret\)/);
assert.match(cppBindings, /target->set\(StringName\("position"\), property_value\)/);
assert.match(cppBindings, /target->add_child\(node\)/);
assert.match(cppBindings, /generated_godot_typed_class_compatibility/);
assert.match(cppBindings, /extern constinit const std::array<int16_t, kGeneratedTypedClassMaxId \+ 1> kGeneratedTypedClassCompactIndices =/);
assert.match(cppBindings, /extern constinit const uint64_t kGeneratedTypedClassAncestorBits\[kGeneratedTypedClassCount\]\[kGeneratedTypedClassWordCount\] =/);
assert.match(cppBindings, /generated_typed_class_compact_indices/);
assert.match(cppBindings, /generated_godot_typed_parent_class_id/);
assert.match(
  cppBindings,
  /case JSB_CLASS_RIGIDBODY3D:\s*parent_class_id = JSB_CLASS_PHYSICSBODY3D;\s*return true;/,
);
assert.match(cppBindings, /visit_generated_godot_typed_methods_for_class/);
assert.match(cppBindings, /visit_generated_godot_typed_properties_for_class/);
assert.match(cppBindings, /visit_generated_godot_typed_signals_for_class/);
assert.match(
  cppBindings,
  /case JSB_CLASS_RIGIDBODY3D:[\s\S]*?GodotTSXGeneratedTypedMethodInfo\{"applyCentralImpulse"[\s\S]*?return true;/,
);
assert.match(
  cppBindings,
  /visit_generated_godot_typed_methods_for_class\(JSB_CLASS_RIGIDBODY3D, visitor, user_data\);/,
);
assert.match(cppBindings, /return -1;/);
const generatedCompatibility = parseGeneratedClassCompatibility(cppBindings);
assert.equal(generatedCompatibility("RIGIDBODY3D", "NODE"), 1);
assert.equal(generatedCompatibility("RIGIDBODY3D", "RESOURCE"), 0);
assert.equal(generatedCompatibility("RIGIDBODY3D", "DYNAMIC_EXTENSION_CLASS"), -1);
assert.match(cppBindings, /target->load\(path,\s*typeHint\)/);
assert.match(cppBindings, /target->instantiate\(\)/);
assert.doesNotMatch(cppBindings, /\bundefined\b/);
assert.doesNotMatch(cppBindings, /ClassDB::get_method/);
assert.doesNotMatch(cppBindings, /MethodBind/);
assert.match(cppBindings, /callv/);
assert.match(facade, /applyCentralImpulse\(impulse:\s*Vector3\):\s*void/);
assert.match(facade, /getInstanceId\(\):\s*GodotInt64/);
assert.match(facade, /type GodotInt64/);
assert.match(facade, /get position\(\):\s*Vector2/);
assert.match(facade, /get color\(\):\s*Color/);
assert.match(
  facade,
  /play\([^)]*\)[\s\S]*?if \(arguments\.length === 0\) \{[\s\S]*?nativeMethod\.call\(nativeObject\)[\s\S]*?nativeMethod\.apply\(nativeObject,/u,
  "Generated direct methods with optional arguments must skip array/slice/apply for the omitted-default shape while retaining the existing non-zero-arity path.",
);
assert.ok(
  (facade.match(/GODOTTSX_SPEED_ZERO_ARG_DEFAULT_BEGIN/g) || []).length > 0,
  "Generated speed-only facade branches must carry an explicit profile marker.",
);
assert.equal(
  (facade.match(/GODOTTSX_SPEED_ZERO_ARG_DEFAULT_BEGIN/g) || []).length,
  (facade.match(/GODOTTSX_SPEED_ZERO_ARG_DEFAULT_END/g) || []).length,
  "Generated speed-only facade markers must be balanced.",
);
assert.equal(manifest.schemaVersion, 1);
assert.ok(manifest.typedFastPathMembers.includes("RigidBody3D.apply_central_impulse"));
assert.ok(manifest.variantSlowPathMembers.includes("ProjectSettings.get_setting"));
assert.equal(
  manifest.classes.RigidBody3D.methods.apply_central_impulse.methodId,
  3001
);
assert.equal(manifest.classes.Button.signals.pressed.path, "typed-fast-path");
assert.equal(manifest.classes.ProjectSettings.methods.get_setting.path, "variant-slow-path");
assert.ok(report.generatedClasses >= 28);
assert.ok(report.generatedMethods >= 35);
assert.ok(report.generatedProperties >= 25);
assert.ok(report.generatedSignals >= 8);
assert.equal(report.typedFastPathMembers, manifest.typedFastPathMembers.length);
assert.equal(report.variantSlowPathMembers, manifest.variantSlowPathMembers.length);
assert.ok(report.typedFastPathMembers >= 1);
assert.ok(report.variantSlowPathMembers >= 1);
assert.equal(report.failClosed, true);

const stableTimestamp = new Date("2026-01-01T00:00:00.000Z");
for (const fileName of generatedFileNames) {
  fs.utimesSync(path.join(outputDir, fileName), stableTimestamp, stableTimestamp);
}
const obsoleteShardPath = path.join(outputDir, "godot_typed_bindings_shard_999.cpp");
fs.writeFileSync(obsoleteShardPath, "// obsolete shard\n", "utf8");
const secondResult = spawnSync(
  process.execPath,
  [generatorPath, completeApiFixturePath, outputDir, exposurePath],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
);

assert.equal(
  secondResult.status,
  0,
  `Second generator run exited with ${secondResult.status}.
stdout:
${secondResult.stdout}
stderr:
${secondResult.stderr}`
);
assert.equal(
  fs.existsSync(obsoleteShardPath),
  false,
  "Generator must remove obsolete typed binding shards.",
);

for (const fileName of generatedFileNames) {
  const stat = fs.statSync(path.join(outputDir, fileName));
  assert.equal(
    Math.trunc(stat.mtimeMs),
    stableTimestamp.getTime(),
    `Generator must preserve mtime for unchanged generated output: ${fileName}`
  );
}

const sampleExposure = JSON.parse(fs.readFileSync(path.join(repoRoot, exposurePath), "utf8"));

{
  const rawApi = structuredClone(sampleApi);
  const rawNode3D = rawApi.classes.find((cls) => cls.name === "Node3D");
  const rawResource = rawApi.classes.find((cls) => cls.name === "Resource");
  delete rawNode3D.isInstantiable;
  delete rawNode3D.isAbstract;
  rawNode3D.is_instantiable = false;
  delete rawResource.isInstantiable;
  delete rawResource.isAbstract;
  rawResource.is_abstract = true;

  fs.mkdirSync(rawMetadataDir, { recursive: true });
  const rawApiPath = path.join(rawMetadataDir, "api.json");
  const rawExposurePath = path.join(rawMetadataDir, "exposure.json");
  const rawOutputDir = path.join(rawMetadataDir, "out");
  fs.writeFileSync(rawApiPath, JSON.stringify(rawApi, null, 2), "utf8");
  fs.writeFileSync(rawExposurePath, JSON.stringify(sampleExposure, null, 2), "utf8");
  const rawResult = spawnSync(
    process.execPath,
    [generatorPath, rawApiPath, rawOutputDir, rawExposurePath],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(rawResult.status, 0, `${rawResult.stdout}\n${rawResult.stderr}`);
  const rawCpp = readGeneratedTypedBindingsFromDirectory(rawOutputDir);
  const rawManifest = JSON.parse(fs.readFileSync(
    path.join(rawOutputDir, "godot-typed-object-model.manifest.json"),
    "utf8",
  ));
  for (const className of ["Node3D", "Resource"]) {
    assert.doesNotMatch(rawCpp, new RegExp(`Object \\*jsb_typed_direct_construct_${className}\\s*\\(`));
    assert.match(
      rawCpp,
      new RegExp(`GodotTSXGeneratedTypedClassInfo\\{\"${className}\",[^}]*false, nullptr\\}`),
    );
    assert.equal(rawManifest.classes[className].constructible, false);
  }
}

function addPropertyAccessorMetadata(api) {
  let nextHash = 900000;
  for (const cls of api.classes || []) {
    cls.methods = cls.methods || [];
    const methodNames = new Set(cls.methods.map((method) => method.name));
    for (const property of cls.properties || []) {
      if (property.getter && !methodNames.has(property.getter)) {
        cls.methods.push({
          name: property.getter,
          hash: nextHash++,
          return_value: { type: property.type },
          arguments: [],
        });
        methodNames.add(property.getter);
      }
      if (property.setter && !methodNames.has(property.setter)) {
        cls.methods.push({
          name: property.setter,
          hash: nextHash++,
          return_value: { type: "void" },
          arguments: [{ name: "value", type: property.type }],
        });
        methodNames.add(property.setter);
      }
    }
  }
}

function parseGeneratedClassCompatibility(source) {
  const compactIndices = new Map(
    [...source.matchAll(/value\[JSB_CLASS_([A-Z0-9_]+)\] = int16_t\((\d+)\);/g)]
      .map((match) => [match[1], Number(match[2])]),
  );
  const tableMatch = source.match(
    /kGeneratedTypedClassAncestorBits\[[^\]]+\]\[[^\]]+\] = \{([\s\S]*?)\n\};/,
  );
  assert.ok(tableMatch, "generated compatibility ancestor bitset is missing");
  const rows = [...tableMatch[1].matchAll(/\{\s*([^{}]+?)\s*\}/g)].map((row) =>
    [...row[1].matchAll(/UINT64_C\(0x([0-9a-f]+)\)/gi)].map((word) => BigInt(`0x${word[1]}`)),
  );
  assert.equal(rows.length, compactIndices.size);

  return (classSymbol, ancestorSymbol) => {
    const classIndex = compactIndices.get(classSymbol);
    const ancestorIndex = compactIndices.get(ancestorSymbol);
    if (classIndex === undefined || ancestorIndex === undefined) return -1;
    const word = rows[classIndex][ancestorIndex >> 6];
    assert.notEqual(word, undefined);
    return (word & (1n << BigInt(ancestorIndex & 63))) !== 0n ? 1 : 0;
  };
}

function runGeneratorNegative(name, api, exposureContent) {
  const caseDir = path.join(negativeDir, name);
  const caseOutputDir = path.join(caseDir, "out");
  const caseApiPath = path.join(caseDir, "api.json");
  const caseExposurePath = path.join(caseDir, "exposure.json");
  fs.mkdirSync(caseDir, { recursive: true });
  fs.writeFileSync(caseApiPath, JSON.stringify(api, null, 2), "utf8");
  fs.writeFileSync(
    caseExposurePath,
    typeof exposureContent === "string" ? exposureContent : JSON.stringify(exposureContent, null, 2),
    "utf8"
  );

  const negativeResult = spawnSync(
    process.execPath,
    [generatorPath, caseApiPath, caseOutputDir, caseExposurePath],
    {
      cwd: repoRoot,
      encoding: "utf8",
    }
  );

  assert.notEqual(
    negativeResult.status,
    0,
    `Expected ${name} to fail.
stdout:
${negativeResult.stdout}
stderr:
${negativeResult.stderr}`
  );
  return {
    message: `${negativeResult.stdout}\n${negativeResult.stderr}`,
    exposurePath: caseExposurePath,
  };
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.classIds.RigidBody3D;
  const { message } = runGeneratorNegative("missing-class-id", sampleApi, exposure);
  assert.match(message, /classIds/);
  assert.match(message, /RigidBody3D/);
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.methodIds;
  const { message } = runGeneratorNegative("missing-method-ids", sampleApi, exposure);
  assert.match(message, /methodIds/);
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.propertyIds;
  const { message } = runGeneratorNegative("missing-property-ids", sampleApi, exposure);
  assert.match(message, /propertyIds/);
}

{
  const api = JSON.parse(JSON.stringify(sampleApi));
  const rigidBody = api.classes.find((cls) => cls.name === "RigidBody3D");
  rigidBody.methods.push({
    name: "apply_central_impulse",
    return_value: { type: "void" },
    arguments: [],
  });
  const { message } = runGeneratorNegative("overloaded-method", api, sampleExposure);
  assert.match(message, /overloaded method/);
}

{
  const { message, exposurePath: malformedExposurePath } = runGeneratorNegative(
    "malformed-exposure-json",
    sampleApi,
    "{"
  );
  assert.match(message, /exposure/);
  assert.match(message, new RegExp(malformedExposurePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ALLOWED_AUDITED_GETTER_ERROR_MACROS = new Set([
  "ERR_READ_THREAD_GUARD_V",
  "ERR_THREAD_GUARD_V",
  "ERR_FAIL_COND_V",
  "ERR_FAIL_COND_V_MSG",
  "ERR_FAIL_NULL_V_MSG",
]);

// Frozen set of 6 pre-R2 multi-reference hand-audited getters whose bodies use
// internal helper/branch paths verified by multi-range citations. Every other
// entry (including all newly added entries) must strictly consist of zero or
// more allowed error macros followed by a single `return <expr>;` statement.
const LEGACY_MULTI_STATEMENT_AUDITED_GETTERS = new Set([
  "Node.get_child_count",
  "Node.get_index",
  "Node.get_physics_process_delta_time",
  "Node.get_process_delta_time",
  "Node2D.get_rotation",
  "Node2D.get_skew",
]);

function stripCppComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function splitTopLevelCppStatements(body) {
  const statements = [];
  let current = "";
  let parenDepth = 0;
  let braceDepth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      current += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") {
      inString = true;
      current += ch;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth -= 1;
    else if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;
    if (ch === ";" && parenDepth === 0 && braceDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function verifyAuditedGetterBodyShape(key, sliceText) {
  if (LEGACY_MULTI_STATEMENT_AUDITED_GETTERS.has(key)) return;
  const openBrace = sliceText.indexOf("{");
  const closeBrace = sliceText.lastIndexOf("}");
  assert.ok(
    openBrace >= 0 && closeBrace > openBrace,
    `Audited getter ${key} body braces not found in cited range:\n${sliceText}`,
  );
  const body = stripCppComments(sliceText.slice(openBrace + 1, closeBrace)).trim();
  const statements = splitTopLevelCppStatements(body);
  assert.ok(
    statements.length >= 1,
    `Audited getter ${key} body is empty:\n${sliceText}`,
  );
  const lastStmt = statements[statements.length - 1];
  assert.match(
    lastStmt,
    /^return\b/,
    `Audited getter ${key} final statement must be a single return, got: ${lastStmt}`,
  );
  assert.ok(
    !/[{}]/.test(lastStmt) && !/\b(if|for|while|switch|do)\b/.test(lastStmt),
    `Audited getter ${key} return statement contains disallowed control flow: ${lastStmt}`,
  );
  for (let i = 0; i < statements.length - 1; i += 1) {
    const stmt = statements[i];
    const macroMatch = /^([A-Z0-9_]+)\s*\([\s\S]*\)$/.exec(stmt);
    assert.ok(
      macroMatch && ALLOWED_AUDITED_GETTER_ERROR_MACROS.has(macroMatch[1]),
      `Audited getter ${key} contains disallowed statement before return: ${stmt}`,
    );
  }
}

function verifyAuditedGetterEntry(godotSrcRoot, key, refSpec, fileCache) {
  const dotIdx = key.indexOf(".");
  assert.ok(dotIdx > 0, `Invalid audited getter key: ${key}`);
  const className = key.slice(0, dotIdx);
  const methodName = key.slice(dotIdx + 1);
  const firstRef = String(refSpec || "").split(";")[0].trim();
  const refMatch = firstRef.match(/^([^:]+):(\d+)(?:-(\d+))?$/);
  assert.ok(refMatch, `Invalid line reference format for ${key}: ${refSpec}`);
  const relFile = refMatch[1];
  const startLine = Number(refMatch[2]);
  const endLine = Number(refMatch[3] || refMatch[2]);
  const absFile = path.join(godotSrcRoot, relFile);
  assert.ok(fs.existsSync(absFile), `Audited Godot source file missing for ${key}: ${relFile}`);
  const readCached = (abs) => {
    if (!fileCache.has(abs)) {
      const text = fs.readFileSync(abs, "utf8");
      fileCache.set(abs, { text, lines: text.split(/\r?\n/) });
    }
    return fileCache.get(abs);
  };
  const { text: fileText, lines } = readCached(absFile);
  assert.ok(
    startLine >= 1 && endLine >= startLine && endLine <= lines.length,
    `Audited line range out of bounds for ${key}: ${firstRef} (file has ${lines.length} lines)`,
  );
  const sliceText = lines.slice(startLine - 1, endLine).join("\n");

  // Resolve C++ symbol alias when ClassDB binds a different C++ method name (e.g. is_node_ready -> Node::is_ready).
  const candidateCppNames = new Set([methodName]);
  const bindSourceFile = relFile.endsWith(".h") ? relFile.replace(/\.h$/, ".cpp") : relFile;
  const absBindSource = path.join(godotSrcRoot, bindSourceFile);
  if (fs.existsSync(absBindSource)) {
    const bindText = absBindSource === absFile ? fileText : readCached(absBindSource).text;
    const bindRe = new RegExp(
      `D_METHOD\\("${escapeRegExp(methodName)}"[\\s\\S]{0,160}?&${escapeRegExp(className)}::([A-Za-z_][A-Za-z0-9_]*)`,
      "g",
    );
    for (const match of bindText.matchAll(bindRe)) {
      candidateCppNames.add(match[1]);
    }
  }

  let matched = false;
  if (relFile.endsWith(".h")) {
    const headerBefore = lines.slice(0, startLine).join("\n");
    const hasClassDecl = new RegExp(`\\bclass\\s+${escapeRegExp(className)}\\b`).test(headerBefore);
    if (hasClassDecl) {
      for (const cppName of candidateCppNames) {
        if (new RegExp(`\\b${escapeRegExp(cppName)}\\s*\\(`).test(sliceText)) {
          matched = true;
          break;
        }
      }
    }
  } else {
    for (const cppName of candidateCppNames) {
      if (new RegExp(`\\b${escapeRegExp(className)}::${escapeRegExp(cppName)}\\s*\\(`).test(sliceText)) {
        matched = true;
        break;
      }
    }
  }
  assert.ok(
    matched,
    `Audited getter ${key} definition (${className}::${methodName}() or bound C++ alias) not found in ${firstRef}:\n${sliceText}`,
  );
  verifyAuditedGetterBodyShape(key, sliceText);
}

{
  const godotSrcRoot = path.join(repoRoot, ".tools", "godot-4.6.2-src");
  const auditJsonPath = path.join(
    repoRoot,
    "tools",
    "generate-godot-typed-bindings",
    "audited-godot-462-effect-free-scalar-getters.json",
  );
  const genSource = fs.readFileSync(generatorPath, "utf8");
  assert.match(
    genSource,
    /AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS[\s\S]{0,160}audited-godot-462-effect-free-scalar-getters\.json/,
    "Generator must load AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS from audited-godot-462-effect-free-scalar-getters.json",
  );
  for (const macroName of ALLOWED_AUDITED_GETTER_ERROR_MACROS) {
    assert.ok(
      genSource.includes(macroName),
      `Generator documentation for AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS must explicitly list allowed macro ${macroName}`,
    );
  }
  const auditTable = JSON.parse(fs.readFileSync(auditJsonPath, "utf8"));
  const entries = Object.entries(auditTable);
  assert.ok(entries.length >= 20, `Unexpected audited getter count: ${entries.length}`);
  // Negative controls for audited getter body-shape verification (run even without Godot source checkout).
  assert.doesNotThrow(
    () => verifyAuditedGetterBodyShape(
      "Synthetic.ok_getter",
      "int Synthetic::ok_getter() const { ERR_READ_THREAD_GUARD_V(0); return value; }",
    ),
  );
  assert.throws(
    () => verifyAuditedGetterBodyShape(
      "Synthetic.bad_macro",
      "int Synthetic::bad_macro() const { WARN_PRINT(\"x\"); return value; }",
    ),
    { code: "ERR_ASSERTION" },
    "Disallowed error/warn macro before return must be rejected",
  );
  assert.throws(
    () => verifyAuditedGetterBodyShape(
      "Synthetic.extra_stmt",
      "int Synthetic::extra_stmt() const { mutate(); return value; }",
    ),
    { code: "ERR_ASSERTION" },
    "Extra non-macro statement before return must be rejected",
  );
  assert.throws(
    () => verifyAuditedGetterBodyShape(
      "Synthetic.branch_stmt",
      "int Synthetic::branch_stmt() const { if (flag) { return 1; } return 0; }",
    ),
    { code: "ERR_ASSERTION" },
    "Branch statement in newly audited getter must be rejected",
  );
  if (!fs.existsSync(godotSrcRoot)) {
    console.log("已跳过：未找到 .tools/godot-4.6.2-src，跳过 AUDITED_GODOT_462_EFFECT_FREE_SCALAR_GETTERS 源码行号核对。");
  } else {
    const fileCache = new Map();
    for (const [key, refSpec] of entries) {
      verifyAuditedGetterEntry(godotSrcRoot, key, refSpec, fileCache);
    }
    // Negative control: old mistaken line numbers must fail verification.
    assert.throws(
      () => verifyAuditedGetterEntry(godotSrcRoot, "Node.get_process_priority", "scene/main/node.cpp:1049-1051", fileCache),
      { code: "ERR_ASSERTION" },
      "Mistaken line reference for Node.get_process_priority must be rejected",
    );
    console.log(`Godot 4.6.2 审计行号核对通过：${entries.length} 条只读标量 getter 均命中对应方法定义。`);
  }
  const fastBindingsPath = path.join(
    repoRoot,
    "native",
    "godottsx_runtime",
    "generated",
    "godot_v8_fast_bindings.cpp",
  );
  if (fs.existsSync(fastBindingsPath)) {
    const fastCpp = fs.readFileSync(fastBindingsPath, "utf8");
    assert.match(
      fastCpp,
      /\bint32_t jsb_v8_fast_zero_arg_int_Node3D_get_rotation_order\(/,
      "Non-bitfield enum getter must emit int32_t return type for V8 Fast API eligibility",
    );
    assert.match(
      fastCpp,
      /\bint64_t jsb_v8_fast_zero_arg_int_Object_get_instance_id\(/,
      "64-bit integer getter must remain int64_t so BigInt precision is preserved",
    );
    assert.match(
      fastCpp,
      /\bint64_t jsb_v8_fast_zero_arg_int_Control_get_h_size_flags\(/,
      "BitField getter must remain int64_t so >32-bit flags are never truncated",
    );
  }
}

console.log("Godot typed binding generator regression passed.");
