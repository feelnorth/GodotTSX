"use strict";

const ts = require("typescript");
const { inferGdClassLifecycle } = require("./gdclass-lifecycle.cjs");
const ALLOWED_LIFECYCLE = new Set(["start", "update", "physics_update", "input", "dispose"]);

function extractBalancedGdClassArgs(source) {
  const m = /@gdclass\s*\(/.exec(source);
  if (!m) return "";
  const lp = m.index + m[0].length - 1;
  let depth = 0;
  let quote = "";
  for (let i = lp; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(lp + 1, i).trim();
      }
    }
  }
  return "";
}

function unquote(raw) {
  const s = String(raw || "").trim();
  if (s.length >= 2 && (s[0] === '"' || s[0] === "'" || s[0] === "`") && s[s.length - 1] === s[0]) {
    return s.slice(1, -1);
  }
  return s;
}

function splitTopLevelCsv(raw) {
  const out = [];
  let cur = "";
  let p = 0;
  let b = 0;
  let k = 0;
  let q = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (q) {
      cur += ch;
      if (ch === "\\" && i + 1 < raw.length) cur += raw[++i];
      else if (ch === q) q = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === "(") p += 1;
    else if (ch === ")" && p > 0) p -= 1;
    else if (ch === "{") b += 1;
    else if (ch === "}" && b > 0) b -= 1;
    else if (ch === "[") k += 1;
    else if (ch === "]" && k > 0) k -= 1;
    if (ch === "," && p === 0 && b === 0 && k === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() || out.length > 0) out.push(cur.trim());
  return out;
}

function extractObjectField(inner, key) {
  const re = new RegExp(`(?:^|[,{\\s])["']?${key}["']?\\s*:`, "m");
  const m = re.exec(inner);
  if (!m) return { present: false, value: "" };
  const pieces = splitTopLevelCsv(inner.slice(m.index + m[0].length));
  return { present: true, value: pieces.length > 0 ? pieces[0].trim() : "" };
}

function formatMetadataLoc(filePath, lineNumber) {
  const cleanFile = String(filePath || "").trim();
  if (!cleanFile && !(lineNumber > 0)) return "";
  if (cleanFile && lineNumber > 0) return ` (${cleanFile}:${lineNumber})`;
  if (cleanFile) return ` (${cleanFile})`;
  return ` (line ${lineNumber})`;
}

function stripCommentsForDecoratorCheck(source) {
  return String(source || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function hasExplicitGdDecoratorInSource(source) {
  return /^\s*@(?:gdclass|gdexport|gdtool)\b/m.test(stripCommentsForDecoratorCheck(source));
}

function parseDecoratorExports(lines, filePath = "") {
  const exports = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith("@gdexport")) continue;
    let argBody = "";
    let decl = "";
    const lp = line.indexOf("(");
    if (lp >= 0) {
      let depth = 0;
      let rp = -1;
      let q = "";
      for (let c = lp; c < line.length; c += 1) {
        const ch = line[c];
        if (q) {
          if (ch === "\\") c += 1;
          else if (ch === q) q = "";
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") q = ch;
        else if (ch === "(") depth += 1;
        else if (ch === ")") {
          depth -= 1;
          if (depth === 0) {
            rp = c;
            break;
          }
        }
      }
      if (rp > lp) {
        argBody = line.slice(lp + 1, rp).trim();
        decl = line.slice(rp + 1).trim();
      }
    } else {
      decl = line.slice("@gdexport".length).trim();
    }
    if (!decl && i + 1 < lines.length) {
      decl = lines[i + 1].trim();
    }
    decl = decl.replace(/^(?:public|private|protected|readonly)\s+/, "");
    const propMatch = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(decl);
    if (!propMatch) {
      throw new Error(
        `godottsx_exports_invalid${formatMetadataLoc(filePath, i + 1)}: @gdexport 装饰器后未找到有效的属性名声明，示例：@gdexport("float") speed = 200;`,
      );
    }
    let type = "variant";
    if (argBody.startsWith("{") && argBody.endsWith("}")) {
      const f = extractObjectField(argBody.slice(1, -1), "type");
      if (f.present && f.value) type = unquote(f.value);
    } else if (argBody) {
      type = unquote(argBody);
    }
    exports.push({ name: propMatch[1], type: type || "variant", rawDecoratorLine: line });
  }
  return exports;
}

function parseTsAuthoringScriptMetadata(source, options = {}) {
  const text = String(source || "");
  const lines = text.split(/\r?\n/);
  const optObj = typeof options === "string" ? { filePath: options } : (options || {});
  const commercial = optObj.commercial === true;
  const filePath = String(optObj.filePath || "").trim();
  const hasGdClassDecorator = /^\s*@gdclass\b/m.test(stripCommentsForDecoratorCheck(text));
  const gdClassLineIdx = lines.findIndex((l) => /^\s*@gdclass\b/.test(l));
  const gdClassLine = gdClassLineIdx >= 0 ? gdClassLineIdx + 1 : 0;
  const result = {
    className: "",
    baseType: "Node",
    isTool: lines.some((l) => /^\s*@gdtool\b/.test(l)),
    bundleManifestPath: "",
    runtimePath: "",
    autoProcess: true,
    lifecycle: [],
    owner: "typescript",
    exports: [],
    hasExplicitDirectives: false,
    hasGdClassDecorator,
  };

  const arg = extractBalancedGdClassArgs(text);
  if (arg) {
    result.hasExplicitDirectives = true;
    const quoted = /^["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]$/.exec(arg);
    if (quoted) {
      result.className = quoted[1];
    } else if (arg.startsWith("{") && arg.endsWith("}")) {
      const inner = arg.slice(1, -1);
      const nameF = extractObjectField(inner, "name");
      if (nameF.present && unquote(nameF.value)) result.className = unquote(nameF.value);
      const baseF = extractObjectField(inner, "base");
      if (baseF.present && unquote(baseF.value)) result.baseType = unquote(baseF.value);
      const toolF = extractObjectField(inner, "tool");
      if (toolF.present) result.isTool = toolF.value === "true";
      const manifestF = extractObjectField(inner, "manifest");
      if (manifestF.present) result.bundleManifestPath = unquote(manifestF.value);
      const runtimeF = extractObjectField(inner, "runtime");
      if (runtimeF.present) result.runtimePath = unquote(runtimeF.value);
      const apF = extractObjectField(inner, "autoProcess");
      if (apF.present) {
        if (apF.value === "true") result.autoProcess = true;
        else if (apF.value === "false") result.autoProcess = false;
        else {
          throw new Error(
            `godottsx_auto_process_invalid${formatMetadataLoc(filePath, gdClassLine)}: @gdclass 的 autoProcess 仅支持布尔字面量 true 或 false（当前值：${apF.value || "<empty>"}）。`,
          );
        }
      }
      const lcF = extractObjectField(inner, "lifecycle");
      if (lcF.present) {
        if (!lcF.value.startsWith("[") || !lcF.value.endsWith("]")) {
          throw new Error(
            `godottsx_lifecycle_invalid${formatMetadataLoc(filePath, gdClassLine)}: @gdclass 的 lifecycle 必须是字符串数组（如 ["start", "update"]），常规脚本无需手动填写 lifecycle，直接定义 _ready / _process / _physics_process / _input 即可自动推导。`,
          );
        }
        const lcInner = lcF.value.slice(1, -1).trim();
        result.lifecycle = lcInner ? parseLifecycle(splitTopLevelCsv(lcInner).map(unquote).join(","), filePath, gdClassLine) : [];
      }
    }
  }

  const hasExportedClassDecl = /^\s*export\s+(?:default\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(text);
  if (!result.className && hasExportedClassDecl) {
    result.className = hasExportedClassDecl[1];
  }
  if (hasGdClassDecorator && !hasExportedClassDecl) {
    const unexportedClassMatch = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(text);
    if (unexportedClassMatch) {
      const clsLine = lines.findIndex((l) => /^\s*class\s+[A-Za-z_]/.test(l)) + 1;
      throw new Error(
        `godottsx_class_missing${formatMetadataLoc(filePath, clsLine || gdClassLine)}: 检测到 @gdclass 装饰的类 "${unexportedClassMatch[1]}" 未导出，请在 class 前添加 export（即 export class ${unexportedClassMatch[1]} extends GodotBehaviour {}）。`,
      );
    }
  }

  result.exports = parseDecoratorExports(lines, filePath);

  const hasMethodInLines = (names) =>
    lines.some((rawLine) => {
      const clean = rawLine.replace(/\/\/.*$/, "").trim();
      if (!clean || clean.startsWith("*") || clean.startsWith("/*")) return false;
      return names.some((n) =>
        new RegExp(`^(?:(?:public|protected|private|async|override)\\s+)*${n}\\s*\\(`).test(clean),
      );
    });

  if (!result.bundleManifestPath) {
    const sourceFile = optObj.sourceFile || ts.createSourceFile(
      filePath || "component.ts", text, ts.ScriptTarget.Latest, true);
    result.eventCallbacks = [];
    const inferred = inferGdClassLifecycle(sourceFile, optObj.checker, result.className, optObj.lifecycleSources, result.eventCallbacks);
    if (result.lifecycle.length === 0) result.lifecycle = inferred;
    else if (inferred.includes("notification")) result.lifecycle.push("notification");
  }
  if (result.lifecycle.length === 0 && result.bundleManifestPath) {
    result.hasProcessHook = result.autoProcess && hasMethodInLines(["_process", "update"]);
    result.hasPhysicsProcessHook =
      result.autoProcess && hasMethodInLines(["_physics_process", "physicsUpdate"]);
    result.hasInputHook = hasMethodInLines(["_input", "input"]);
  } else {
    result.hasProcessHook = result.autoProcess && result.lifecycle.includes("update");
    result.hasPhysicsProcessHook = result.autoProcess && result.lifecycle.includes("physics_update");
    result.hasInputHook = result.lifecycle.includes("input");
  }

  if (!result.className) {
    throw new Error(
      `godottsx_class_missing${formatMetadataLoc(filePath, gdClassLine)}: 未找到导出的组件类声明，请使用 @gdclass("MyComponent") export class MyComponent extends GodotBehaviour<Node> {}。`,
    );
  }
  if (result.bundleManifestPath && hasMethodInLines(["_notification"])) result.lifecycle.push("notification");
  if (commercial && !result.bundleManifestPath) {
    throw new Error(
      `godottsx_manifest_missing${formatMetadataLoc(filePath, gdClassLine)}: 商业独立清单校验要求 @gdclass({ manifest: "res://..." }) 提供非空 manifest 路径。`,
    );
  }
  return result;
}

function parseGodotTSXScriptMetadata(source, options = {}) {
  return parseTsAuthoringScriptMetadata(source, options);
}

function parseLifecycle(value, filePath = "", lineNumber = 0) {
  if (!value) {
    return [];
  }
  const result = value.split(",").map((item) => item.trim());
  for (const item of result) {
    if (!item || !ALLOWED_LIFECYCLE.has(item)) {
      throw new Error(
        `godottsx_lifecycle_invalid${formatMetadataLoc(filePath, lineNumber)}: 不支持的 lifecycle 项 "${item || "<empty>"}"，允许值为 start、update、physics_update、input、dispose。`,
      );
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
      throw new Error("godottsx_exports_invalid");
    }
    return { name, type: type || "variant" };
  });
}

module.exports = {
  parseGodotTSXScriptMetadata,
  parseTsAuthoringScriptMetadata,
  parseLifecycle,
  parseExports,
  hasExplicitGdDecoratorInSource,
};
