#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function ensureRegisteredGodotPatch({
  root,
  godotSourceDir,
  registryPath,
  patchId,
  apply,
}) {
  requireDirectory(root, "仓库根目录");
  requireDirectory(godotSourceDir, "Godot Engine 源码目录");
  requireFile(registryPath, "Godot Engine patch registry");

  const registry = readJson(registryPath, "Godot Engine patch registry");
  if (registry.schemaVersion !== 1) {
    throw new Error(`godot_engine_patch_registry_schema_unsupported:${String(registry.schemaVersion)}`);
  }
  if (!/^[0-9a-f]{40}$/u.test(registry.godotBaseCommit || "")) {
    throw new Error("godot_engine_patch_registry_base_commit_invalid");
  }
  const head = runGit(godotSourceDir, ["rev-parse", "HEAD"]).trim();
  if (head !== registry.godotBaseCommit) {
    throw new Error(
      `godot_engine_patch_base_commit_mismatch:expected=${registry.godotBaseCommit};actual=${head}`,
    );
  }

  const entries = Array.isArray(registry.patches) ? registry.patches : [];
  const entry = entries.find((candidate) => candidate && candidate.id === patchId);
  if (!entry) {
    throw new Error(`godot_engine_patch_not_registered:${patchId}`);
  }
  const patchPath = resolveContainedPath(root, entry.file, "Godot Engine patch");
  requireFile(patchPath, `Godot Engine patch ${patchId}`);
  const actualPatchLfSha256 = lfSha256File(patchPath);
  if (actualPatchLfSha256 !== entry.lfSha256) {
    throw new Error(
      `godot_engine_patch_sha_mismatch:id=${patchId};expected=${entry.lfSha256};actual=${actualPatchLfSha256}`,
    );
  }

  if (!Array.isArray(entry.files) || entry.files.length === 0) {
    throw new Error(`godot_engine_patch_files_missing:${patchId}`);
  }
  const seenPaths = new Set();
  const fileStates = entry.files.map((file) => {
    if (!file || typeof file.path !== "string" || seenPaths.has(file.path)) {
      throw new Error(`godot_engine_patch_file_entry_invalid:${patchId}`);
    }
    seenPaths.add(file.path);
    for (const field of ["baseLfSha256", "patchedLfSha256"]) {
      if (!/^[0-9a-f]{64}$/u.test(file[field] || "")) {
        throw new Error(`godot_engine_patch_file_hash_invalid:id=${patchId};path=${file.path};field=${field}`);
      }
    }
    const filePath = resolveContainedPath(godotSourceDir, file.path, "Godot Engine patch 源文件");
    requireFile(filePath, `Godot Engine patch 源文件 ${file.path}`);
    return {
      path: file.path.replace(/\\/g, "/"),
      filePath,
      baseLfSha256: file.baseLfSha256,
      patchedLfSha256: file.patchedLfSha256,
      actualLfSha256: lfSha256File(filePath),
    };
  });

  const allBase = fileStates.every((file) => file.actualLfSha256 === file.baseLfSha256);
  const allPatched = fileStates.every((file) => file.actualLfSha256 === file.patchedLfSha256);
  if (!allBase && !allPatched) {
    throw new Error(
      `godot_engine_patch_source_state_unknown:id=${patchId};files=${fileStates
        .map((file) => `${file.path}:${file.actualLfSha256}`)
        .join(",")}`,
    );
  }

  if (allBase) {
    if (!apply) {
      throw new Error(`godot_engine_patch_not_applied:id=${patchId}`);
    }
    if (!gitApplyCheck(godotSourceDir, patchPath, false)) {
      throw new Error(`godot_engine_patch_forward_check_failed:id=${patchId}`);
    }
    runGit(godotSourceDir, ["apply", patchPath]);
  }

  const finalFiles = fileStates.map((file) => ({
    path: file.path,
    lfSha256: lfSha256File(file.filePath),
  }));
  for (let index = 0; index < finalFiles.length; index += 1) {
    if (finalFiles[index].lfSha256 !== fileStates[index].patchedLfSha256) {
      throw new Error(
        `godot_engine_patch_post_apply_hash_mismatch:id=${patchId};path=${finalFiles[index].path}`,
      );
    }
  }
  if (!gitApplyCheck(godotSourceDir, patchPath, true)) {
    throw new Error(`godot_engine_patch_reverse_check_failed:id=${patchId}`);
  }

  return {
    registry: relative(root, registryPath),
    registrySha256: sha256File(registryPath),
    id: patchId,
    file: relative(root, patchPath),
    lfSha256: actualPatchLfSha256,
    sourceState: "patched",
    reverseCheckPassed: true,
    files: finalFiles,
  };
}

function gitApplyCheck(godotSourceDir, patchPath, reverse) {
  const arguments_ = ["-C", godotSourceDir, "apply"];
  if (reverse) arguments_.push("--reverse");
  arguments_.push("--check", patchPath);
  const result = childProcess.spawnSync("git", arguments_, {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

function runGit(godotSourceDir, arguments_) {
  const result = childProcess.spawnSync("git", ["-C", godotSourceDir, ...arguments_], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `godot_engine_patch_git_failed:args=${arguments_.join(" ")};stderr=${String(result.stderr || "").trim()}`,
    );
  }
  return String(result.stdout || "");
}

function resolveContainedPath(parent, relativePath, label) {
  if (typeof relativePath !== "string" || path.isAbsolute(relativePath)) {
    throw new Error(`${label}路径无效：${String(relativePath)}`);
  }
  const resolved = path.resolve(parent, relativePath);
  const relation = path.relative(path.resolve(parent), resolved);
  if (!relation || relation.startsWith(`..${path.sep}`) || relation === ".." || path.isAbsolute(relation)) {
    throw new Error(`${label}路径越界：${relativePath}`);
  }
  return resolved;
}

function requireDirectory(directoryPath, label) {
  if (!fs.existsSync(directoryPath) || !fs.statSync(directoryPath).isDirectory()) {
    throw new Error(`${label}不存在：${directoryPath}`);
  }
}

function requireFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label}不存在：${filePath}`);
  }
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取${label}“${filePath}”：${message}`);
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function lfSha256File(filePath) {
  const normalized = fs.readFileSync(filePath, "utf8").replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function relative(root, filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

module.exports = {
  ensureRegisteredGodotPatch,
  lfSha256File,
};
