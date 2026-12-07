"use strict";

const fs = require("node:fs");
const path = require("node:path");

const AGGREGATE_FILE_NAME = "godot_typed_bindings.cpp";
const SHARD_FILE_PATTERN = /^godot_typed_bindings_shard_(\d{3})\.cpp$/;

function listGeneratedTypedBindingCppFiles(generatedDirectory) {
  const names = fs.readdirSync(generatedDirectory)
    .filter((name) => name === AGGREGATE_FILE_NAME || SHARD_FILE_PATTERN.test(name))
    .sort();
  if (names[0] !== AGGREGATE_FILE_NAME) {
    throw new Error(`缺少 generated typed bindings aggregate：${generatedDirectory}`);
  }
  const shardNames = names.slice(1);
  if (shardNames.length === 0) {
    throw new Error(`缺少 generated typed bindings shards：${generatedDirectory}`);
  }
  for (let index = 0; index < shardNames.length; index += 1) {
    const expected = `godot_typed_bindings_shard_${String(index).padStart(3, "0")}.cpp`;
    if (shardNames[index] !== expected) {
      throw new Error(
        `generated typed bindings shard 编号不连续：期望 ${expected}，实际 ${shardNames[index]}`,
      );
    }
  }
  return names.map((name) => path.join(generatedDirectory, name));
}

function readGeneratedTypedBindingsFromDirectory(generatedDirectory) {
  return listGeneratedTypedBindingCppFiles(generatedDirectory)
    .map((filePath) => fs.readFileSync(filePath, "utf8"))
    .join("\n");
}

function repositoryGeneratedTypedBindingsDirectory(repoRoot) {
  return path.join(repoRoot, "native", "godottsx_runtime", "generated");
}

function readRepositoryGeneratedTypedBindings(repoRoot) {
  return readGeneratedTypedBindingsFromDirectory(
    repositoryGeneratedTypedBindingsDirectory(repoRoot),
  );
}

module.exports = {
  listGeneratedTypedBindingCppFiles,
  readGeneratedTypedBindingsFromDirectory,
  readRepositoryGeneratedTypedBindings,
  repositoryGeneratedTypedBindingsDirectory,
};
