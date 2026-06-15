"use strict";

const fs = require("node:fs");
const path = require("node:path");

const WINDOWS_EXE_NAME = "抖音开发者工具.exe";

function resolveDouyinDevTools(env = process.env) {
  if (env.DOUYIN_DEVTOOLS_EXE) {
    return resolveExplicitCandidate({
      source: "DOUYIN_DEVTOOLS_EXE",
      executablePath: path.resolve(env.DOUYIN_DEVTOOLS_EXE),
    });
  }
  if (env.DOUYIN_DEVTOOLS_ROOT) {
    return resolveExplicitCandidate(createRootCandidate("DOUYIN_DEVTOOLS_ROOT", env.DOUYIN_DEVTOOLS_ROOT));
  }
  const candidates = [];
  for (const root of defaultRoots(env)) {
    candidates.push(createRootCandidate("default", root));
  }

  for (const candidate of candidates) {
    if (candidate.executablePath && isFile(candidate.executablePath)) {
      return {
        source: candidate.source,
        ideRoot: path.dirname(candidate.executablePath),
        executablePath: candidate.executablePath,
      };
    }
  }

  throw new Error(
    [
      "Unable to resolve Douyin Developer Tools.",
      "Set DOUYIN_DEVTOOLS_EXE to the full executable path, or DOUYIN_DEVTOOLS_ROOT to the install directory.",
      `Checked: ${candidates.map(candidate => candidate.executablePath).filter(Boolean).join(", ")}`,
    ].join(" "),
  );
}

function resolveExplicitCandidate(candidate) {
  if (candidate.executablePath && isFile(candidate.executablePath)) {
    return {
      source: candidate.source,
      ideRoot: path.dirname(candidate.executablePath),
      executablePath: candidate.executablePath,
    };
  }
  throw new Error(`Unable to resolve Douyin Developer Tools from ${candidate.source}: ${candidate.executablePath}`);
}

function createDouyinDevToolsOpenCommand({ executablePath, projectPath }) {
  if (!executablePath) {
    throw new Error("Douyin DevTools executablePath is required.");
  }
  if (!projectPath) {
    throw new Error("Douyin DevTools projectPath is required.");
  }
  const projectOpenUrl = `bytedanceide:?path=${encodeURIComponent(path.resolve(projectPath))}&project-type=microgame`;
  return {
    file: executablePath,
    args: [
      "--open-url",
      "--",
      projectOpenUrl,
    ],
  };
}

function createRootCandidate(source, root) {
  const ideRoot = path.resolve(root);
  return {
    source,
    executablePath: path.join(ideRoot, WINDOWS_EXE_NAME),
  };
}

function defaultRoots(env) {
  const roots = [
    "D:\\soft\\@bytedminiprogram-ide",
  ];
  for (const parent of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
    if (!parent) {
      continue;
    }
    roots.push(path.join(parent, "@bytedminiprogram-ide"));
    roots.push(path.join(parent, "抖音开发者工具"));
  }
  return roots;
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

module.exports = {
  WINDOWS_EXE_NAME,
  resolveDouyinDevTools,
  createDouyinDevToolsOpenCommand,
};
