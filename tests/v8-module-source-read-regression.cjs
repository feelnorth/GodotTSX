"use strict";
// 合法UTF-8只读读取当前源码验证；保留完整验证／位置恢复／特殊输入回退与破坏反例。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const root = path.resolve(__dirname, "..");
const norm = (s) => s.replace(/\r/gu, "");

function verify(
  source = norm(
    fs.readFileSync(
      path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"),
      "utf8",
    ),
  ),
) {
  const marker =
    "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\nbool is_canonical_bundle_source_utf8";
  assert.equal(
    source.split(marker).length,
    2,
    "共享读取必须仅 public-target speed V8 存在且唯一",
  );
  const start = source.indexOf(marker);
  const endMarker = "\n#endif\n\nbool has_immutable_bundle_source_bytes";
  const end = source.indexOf(endMarker, start) + 7;
  assert.ok(end > start);
  const guard = source.slice(start, end);
  const predicate = definition(source, "bool is_canonical_bundle_source_utf8(");
  const reader = definition(source, "PackedByteArray read_bundle_source_bytes(");
  for (const part of [
    "if (length >= 3 && data[0] == 0xef && data[1] == 0xbb && data[2] == 0xbf) return false;",
    "if (lead == 0) return false;",
    "if (lead <= 0x7f) { ++index; continue; }",
    "lead >= 0xc2 && lead <= 0xdf",
    "lead >= 0xe0 && lead <= 0xef",
    "if (lead == 0xe0) second_min = 0xa0;",
    "if (lead == 0xed) second_max = 0x9f;",
    "lead >= 0xf0 && lead <= 0xf4",
    "if (lead == 0xf0) second_min = 0x90;",
    "if (lead == 0xf4) second_max = 0x8f;",
    "if (width > length - index) return false;",
    "if (second < second_min || second > second_max) return false;",
    "data[index + tail] < 0x80 || data[index + tail] > 0xbf",
  ]) {
    assert.ok(predicate.includes(part), part);
  }
  for (const part of [
    "~RestorePosition() { file->seek(position); }",
    "module_file->seek(0);",
    "length <= static_cast<uint64_t>(std::numeric_limits<int>::max())",
    "static_cast<uint64_t>(bytes.size()) == length",
    "is_canonical_bundle_source_utf8(bytes)",
    "return module_file->get_as_text().to_utf8_buffer();",
  ]) {
    assert.ok(reader.includes(part), part);
  }
  const current =
    "      // Canonical UTF-8 needs no UTF-32 round trip; special inputs keep the decoder.\n      module_sources[module_path] = read_bundle_source_bytes(module_file);";
  assert.equal(
    source.split(current).length,
    2,
    "所有模块统一读取，不按文件／API特判",
  );
  return { source, predicate, reader, guard };
}

function run({ compile = process.argv.includes("--compile") } = {}) {
  const checked = verify();
  const mutations = [
    ["&& GODOTTSX_RUNTIME_VARIANT_V8", ""],
    ["&& GODOTTSX_NATIVE_CALL_SPEED", ""],
    ["if (lead == 0) return false;", ""],
    [
      "if (length >= 3 && data[0] == 0xef",
      "if (false && length >= 3 && data[0] == 0xef",
    ],
    ["lead >= 0xc2", "lead >= 0xc0"],
    ["lead <= 0xf4", "lead <= 0xf7"],
    ["if (lead == 0xed) second_max = 0x9f;", ""],
    ["if (lead == 0xf4) second_max = 0x8f;", ""],
    ["if (width > length - index) return false;", ""],
    ["file->seek(position);", ""],
    ["static_cast<uint64_t>(bytes.size()) == length", "true"],
    ["return module_file->get_as_text().to_utf8_buffer();", "return bytes;"],
    [
      "module_sources[module_path] = read_bundle_source_bytes(module_file);",
      "module_sources[module_path] = module_file->get_buffer(module_file->get_length());",
    ],
  ];
  for (const [from, to] of mutations) {
    const target = from.startsWith("&&")
      ? checked.guard
      : from.includes("read_bundle_source_bytes")
      ? checked.source
      : checked.guard;
    assert.ok(target.includes(from), from);
    const mutated =
      target === checked.source
        ? checked.source.replace(from, to)
        : checked.source.replace(target, target.replace(from, to));
    assert.throws(() => verify(mutated), undefined, from);
  }
  console.log(
    JSON.stringify({
      passed: true,
      negativeControls: mutations.length,
      formalBenchmark: false,
    }),
  );
  if (compile) return require("./helpers/v8-module-source-read-fixture.cjs")(checked);
}

module.exports = { verify, run };
if (require.main === module) run();
