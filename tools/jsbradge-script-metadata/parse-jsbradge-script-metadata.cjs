"use strict";

const ALLOWED_LIFECYCLE = new Set(["start", "update", "physics_update", "input", "dispose"]);

function parseJsBradgeScriptMetadata(source, options = {}) {
  const commercial = options.commercial === true;
  const metadata = {
    className: "",
    bundleManifestPath: "",
    runtimePath: "",
    autoProcess: true,
    lifecycle: [],
    owner: "",
    exports: [],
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
      continue;
    }
    if (key === "lifecycle") {
      metadata.lifecycle = parseLifecycle(value);
      continue;
    }
    if (key === "owner") {
      metadata.owner = value;
      continue;
    }
    if (key === "exports") {
      metadata.exports = parseExports(value);
    }
  }

  if (!metadata.className) {
    throw new Error("jsbradge_class_missing");
  }
  if (commercial && !metadata.bundleManifestPath) {
    throw new Error("jsbradge_manifest_missing");
  }
  if (commercial && metadata.owner !== "typescript") {
    throw new Error("jsbradge_owner_invalid");
  }

  return metadata;
}

function parseLifecycle(value) {
  if (!value) {
    return [];
  }
  const result = value.split(",").map((item) => item.trim()).filter(Boolean);
  for (const item of result) {
    if (!ALLOWED_LIFECYCLE.has(item)) {
      throw new Error("jsbradge_lifecycle_invalid");
    }
  }
  return result;
}

function parseExports(value) {
  if (!value) {
    return [];
  }
  return value.split(",").map((item) => {
    const [name, type = "variant"] = item.split(":").map((part) => part.trim());
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name || "")) {
      throw new Error("jsbradge_exports_invalid");
    }
    return { name, type: type || "variant" };
  });
}

module.exports = { parseJsBradgeScriptMetadata, parseLifecycle, parseExports };
