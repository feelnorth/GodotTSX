"use strict";

function parseJsBradgeScriptMetadata(source) {
  const metadata = {
    className: "",
    bundleManifestPath: "",
    runtimePath: "",
    autoProcess: true,
  };

  for (const rawLine of String(source || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = /^\/\/\s*@jsbradge\s+([A-Za-z][A-Za-z0-9_]*)(?:\s+(.+))?$/.exec(line);
    if (!match) {
      continue;
    }

    const key = match[1];
    const value = (match[2] || "").trim();
    if (key === "class") {
      if (value.length > 0) {
        metadata.className = value;
      }
      continue;
    }
    if (key === "manifest") {
      metadata.bundleManifestPath = value;
      continue;
    }
    if (key === "runtime") {
      metadata.runtimePath = value;
      continue;
    }
    if (key === "autoProcess") {
      if (value !== "true" && value !== "false") {
        throw new Error("jsbradge_auto_process_invalid");
      }
      metadata.autoProcess = value === "true";
    }
  }

  if (!metadata.className) {
    throw new Error("jsbradge_class_missing");
  }

  return metadata;
}

module.exports = { parseJsBradgeScriptMetadata };
