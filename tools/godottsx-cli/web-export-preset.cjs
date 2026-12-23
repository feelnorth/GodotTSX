#!/usr/bin/env node
"use strict";

// 独立工具链可用的 Web 静态模板校验、目标归属保护与 export_presets.cfg 受管预设模块：
// - 零源码仓外部依赖（仅依赖 Node 内置模块与 WebAssembly API），可安全打入 godottsx-toolchain.tar.gz；
// - 严禁写死具体 SHA-256 常量，按完整 ZIP/CRC-32/单 WASM/32 项 Typed+Fast ABI/24 项同址导出/零诊断导出/小游戏值类型契约校验实物；
// - 通过 .godottsx/managed-web-template.json 追踪工具安装的默认模板归属，绝不静默覆盖同名用户模板或用户改写过的模板；
// - 严格区分“等待首次静态升级（v1-pending-static / R1 兼容 v1）”与“已生成静态（v1-static）”，绝不反向覆盖人工回切 dlink，
//   仅在唯一选中目标后更新该目标必要排除项，遇到跨平台重名、歧义或未选中预设时原样保留并明确告知。

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const STATIC_WEB_TEMPLATE_REL_PATH = "export_templates/web_nothreads_release.zip";
const STATIC_WEB_TEMPLATE_RES_PATH = `res://${STATIC_WEB_TEMPLATE_REL_PATH}`;
const MANAGED_WEB_TEMPLATE_RECORD_REL_PATH = ".godottsx/managed-web-template.json";
const MANAGED_WEB_TEMPLATE_RECORD_SCHEMA = "godottsx-managed-web-template-v1";

const MANAGED_WEB_PRESET_MARKER = "; godottsx-managed-web-preset=v1";
const MANAGED_WEB_OPTIONS_MARKER_LEGACY = "; godottsx-managed-web-options=v1";
const MANAGED_WEB_OPTIONS_MARKER_PENDING = "; godottsx-managed-web-options=v1-pending-static";
const MANAGED_WEB_OPTIONS_MARKER_STATIC = "; godottsx-managed-web-options=v1-static";
// 兼容既有导入名：对外暴露默认受管选项标记
const MANAGED_WEB_OPTIONS_MARKER = MANAGED_WEB_OPTIONS_MARKER_PENDING;

const REQUIRED_WEB_EXPORT_EXCLUDES = Object.freeze([
  "build/**",
  "export_templates/**",
  "libs/godottsx/**",
  "bundle/**",
  "*.d.ts",
  "*.map",
  ".godottsx/**",
  "node_modules/**",
  "addons/godottsx_editor/**",
  "addons/godottsx_runtime/bin/**",
]);

const REQUIRED_TYPED_ABI_EXPORTS = Object.freeze([
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_runtime_id",
  "godottsx_typed_abi_alloc",
  "godottsx_typed_abi_free",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]);

const REQUIRED_FAST_TYPED_ABI_EXPORTS = Object.freeze([
  "godottsx_web_fast_call_0",
  "godottsx_web_fast_call_bool1",
  "godottsx_web_fast_call_num1",
  "godottsx_web_fast_call_str1",
  "godottsx_web_fast_call_obj1",
  "godottsx_web_fast_call_vec2",
  "godottsx_web_fast_call_vec3",
  "godottsx_web_fast_call_num2",
  "godottsx_web_fast_call_vec3_2",
  "godottsx_web_fast_get_prop",
  "godottsx_web_fast_set_bool",
  "godottsx_web_fast_set_number",
  "godottsx_web_fast_set_str",
  "godottsx_web_fast_set_vec2",
  "godottsx_web_fast_set_vec3",
  "godottsx_web_fast_set_vec4",
  "godottsx_web_fast_set_obj",
  "godottsx_web_fast_construct",
  "godottsx_web_fast_singleton_0",
  "godottsx_web_fast_singleton_int1",
  "godottsx_web_fast_singleton_str1",
  "godottsx_web_fast_free_object",
]);

const REQUIRED_COLOCATED_HOTUPDATE_EXPORTS = Object.freeze([
  "jb_hu_init",
  "jb_hu_dispose",
  "jb_hu_run_gc",
  "jb_hu_alloc",
  "jb_hu_free",
  "jb_hu_get_node_pos3d_buffer",
  "jb_hu_set_master_key",
  "jb_hu_get_last_error",
  "jb_hu_get_last_trap_json",
  "jb_hu_get_script_meta_json",
  "jb_hu_load_vendor_jse",
  "jb_hu_load_jse",
  "jb_hu_load_tvm_jse",
  "jb_hu_bind_godot_runtime",
  "jb_hu_bind_godot_node_handle",
  "jb_hu_clear_godot_node_handles",
  "jb_hu_get_colocated_capabilities",
  "jb_hu_call_tvm_f64",
  "jb_hu_call_tvm_buf_step",
  "jb_hu_instantiate_gdclass",
  "jb_hu_tick_instance",
  "jb_hu_tick_instance_n",
  "jb_hu_call_instance_json",
  "jb_hu_call_module_export_json",
]);

const FORBIDDEN_RELEASE_DIAGNOSTIC_EXPORT_PATTERN = /(?:p3_diag|record_api_signal)/i;
const ALLOWED_MINIGAME_WASM_VALTYPES = new Set([0x7f, 0x7e, 0x7d, 0x7c, 0x7b]);

function sha256FileHex(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function getManagedWebTemplateRecordPath(projectDir) {
  return path.join(path.resolve(projectDir), MANAGED_WEB_TEMPLATE_RECORD_REL_PATH);
}

function readManagedWebTemplateRecord(projectDir) {
  const recPath = getManagedWebTemplateRecordPath(projectDir);
  if (!fs.existsSync(recPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(recPath, "utf8"));
    if (
      parsed &&
      parsed.schema === MANAGED_WEB_TEMPLATE_RECORD_SCHEMA &&
      parsed.relativePath === STATIC_WEB_TEMPLATE_REL_PATH &&
      typeof parsed.sha256 === "string" &&
      /^[a-f0-9]{64}$/i.test(parsed.sha256)
    ) {
      return {
        ...parsed,
        sha256: parsed.sha256.toLowerCase(),
      };
    }
  } catch {
    // 损坏记录按无受管归属处理，避免误覆写用户文件
  }
  return null;
}

function writeManagedWebTemplateRecord(projectDir, templatePath, installedBy = "cli") {
  const absTpl = path.resolve(templatePath);
  const st = fs.statSync(absTpl);
  const rec = {
    schema: MANAGED_WEB_TEMPLATE_RECORD_SCHEMA,
    relativePath: STATIC_WEB_TEMPLATE_REL_PATH,
    sha256: sha256FileHex(absTpl),
    bytes: st.size,
    installedBy: String(installedBy || "cli"),
  };
  const recPath = getManagedWebTemplateRecordPath(projectDir);
  fs.mkdirSync(path.dirname(recPath), { recursive: true });
  fs.writeFileSync(recPath, JSON.stringify(rec, null, 2) + "\n", "utf8");
  return rec;
}

function inspectWebTemplateOwnership(projectDir, targetTemplatePath = "") {
  const absProjectDir = path.resolve(projectDir);
  const tplPath = path.resolve(targetTemplatePath || path.join(absProjectDir, STATIC_WEB_TEMPLATE_REL_PATH));
  if (!fs.existsSync(tplPath)) {
    return {
      exists: false,
      managed: false,
      matchesDisk: false,
      status: "missing",
      diskSha256: "",
      recordSha256: "",
    };
  }
  const diskSha256 = sha256FileHex(tplPath);
  const record = readManagedWebTemplateRecord(absProjectDir);
  if (!record) {
    return {
      exists: true,
      managed: false,
      matchesDisk: false,
      status: "user-owned",
      diskSha256,
      recordSha256: "",
    };
  }
  const matchesDisk = record.sha256 === diskSha256;
  return {
    exists: true,
    managed: true,
    matchesDisk,
    status: matchesDisk ? "managed" : "user-modified",
    diskSha256,
    recordSha256: record.sha256,
  };
}

function checkTargetWebTemplateWriteSafety(projectDir, incomingTemplatePath, targetTemplatePath = "") {
  const absProjectDir = path.resolve(projectDir);
  const dstPath = path.resolve(targetTemplatePath || path.join(absProjectDir, STATIC_WEB_TEMPLATE_REL_PATH));
  const incomingSha = sha256FileHex(incomingTemplatePath);
  if (!fs.existsSync(dstPath)) {
    return {
      action: "write-new",
      conflict: false,
      targetPath: dstPath,
      existingSha256: "",
      incomingSha256: incomingSha,
      ownership: "missing",
      message: "",
    };
  }
  const existingSha = sha256FileHex(dstPath);
  const ownership = inspectWebTemplateOwnership(absProjectDir, dstPath);
  if (existingSha === incomingSha) {
    return {
      action: "reuse-identical",
      conflict: false,
      targetPath: dstPath,
      existingSha256: existingSha,
      incomingSha256: incomingSha,
      ownership: ownership.status,
      message: "",
    };
  }
  if (ownership.managed && ownership.matchesDisk) {
    return {
      action: "upgrade-managed",
      conflict: false,
      targetPath: dstPath,
      existingSha256: existingSha,
      incomingSha256: incomingSha,
      ownership: ownership.status,
      message: "",
    };
  }
  const reasonLabel =
    ownership.status === "user-modified"
      ? "检测到项目内 export_templates/web_nothreads_release.zip 已被用户手动修改"
      : "检测到项目内已存在非 GodotTSX 受管归属的同名 export_templates/web_nothreads_release.zip";
  return {
    action: "conflict",
    conflict: true,
    targetPath: dstPath,
    existingSha256: existingSha,
    incomingSha256: incomingSha,
    ownership: ownership.status,
    message:
      `${reasonLabel}（与本次发行静态模板内容不同），已拒绝写入并原样保留现有模板、项目运行时载荷与导出预设。` +
      "下一步：如需保留自备模板，请继续使用当前文件或将其移至自定义文件名并在 export_presets.cfg 中指向该路径；" +
      "如需改用官方静态模板，请先备份并移除现有 export_templates/web_nothreads_release.zip 后重新安装。",
  };
}

let cachedCrc32Table = null;
function computeCrc32(buf) {
  if (!cachedCrc32Table) {
    cachedCrc32Table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      cachedCrc32Table[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = cachedCrc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipEntriesStrict(zipPath) {
  if (!zipPath || !fs.existsSync(zipPath)) {
    throw new Error(`未找到 Web 导出模板压缩包：${zipPath}`);
  }
  const st = fs.statSync(zipPath);
  if (!st.isFile() || st.size < 22) {
    throw new Error(`Web 导出模板压缩包为空或体积异常过小：${zipPath}`);
  }
  const buf = fs.readFileSync(zipPath);
  const searchStart = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= searchStart; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`Web 导出模板压缩包缺少 ZIP End-of-Central-Directory：${zipPath}`);
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > buf.length) {
    throw new Error(`Web 导出模板压缩包 Central Directory 越界：${zipPath}`);
  }

  const names = [];
  const dataByName = new Map();
  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Web 导出模板压缩包 Central Directory 条目 #${idx} 损坏：${zipPath}`);
    }
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    names.push(name);

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Web 导出模板压缩包本地文件头损坏（${name}）：${zipPath}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) {
      throw new Error(`Web 导出模板压缩包数据越界（${name}）：${zipPath}`);
    }
    const compressed = buf.subarray(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = Buffer.from(compressed);
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`Web 导出模板压缩包包含不支持的压缩方式 ${method}（${name}）：${zipPath}`);
    }
    if (content.length !== uncompSize) {
      throw new Error(`Web 导出模板压缩包解压长度不一致（${name}）：期望 ${uncompSize}，实际 ${content.length}`);
    }
    const actualCrc = computeCrc32(content);
    if (actualCrc !== expectedCrc) {
      throw new Error(`Web 导出模板压缩包 CRC-32 校验失败（${name}）：期望 0x${expectedCrc.toString(16)}，实际 0x${actualCrc.toString(16)}`);
    }
    dataByName.set(name, content);
  }
  return { zipBuffer: buf, names, dataByName };
}

function assertWasmMiniGameFeatureCompat(bytes, label) {
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error(`${label} 不是合法的 WebAssembly 二进制模块（魔数不匹配）。`);
  }
  let pos = 8;
  function readUleb(context) {
    let result = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result >>> 0;
      shift += 7;
      if (shift > 35) throw new Error(`${label} LEB128 编码越界（${context}）。`);
    }
    throw new Error(`${label} 在读取 ${context} 时意外截断。`);
  }
  let typeCount = 0;
  while (pos < bytes.length) {
    const sectionId = bytes[pos++];
    const sectionSize = readUleb(`section(${sectionId}) size`);
    const sectionEnd = pos + sectionSize;
    if (sectionEnd > bytes.length) {
      throw new Error(`${label} section(${sectionId}) 长度越界。`);
    }
    if (sectionId === 13) {
      throw new Error(`${label} 包含 Tag/Exception-Handling section(13)，不兼容小游戏真机环境。`);
    }
    if (sectionId === 1) {
      typeCount = readUleb("type section count");
      for (let i = 0; i < typeCount; i += 1) {
        const form = bytes[pos++];
        if (form !== 0x60) {
          throw new Error(`${label} Type[${i}] 含不兼容复合类型 form=0x${form.toString(16)}。`);
        }
        for (const kindLabel of ["param", "result"]) {
          const count = readUleb(`Type[${i}].${kindLabel} count`);
          for (let j = 0; j < count; j += 1) {
            const valType = bytes[pos++];
            if (!ALLOWED_MINIGAME_WASM_VALTYPES.has(valType)) {
              throw new Error(`${label} Type[${i}].${kindLabel}[${j}] 含不兼容值类型 0x${valType.toString(16)}。`);
            }
          }
        }
      }
    }
    pos = sectionEnd;
  }
  return { typeCount };
}

function validateProjectWebStaticTemplateZip(zipPath, options = {}) {
  const requireColocated = options.requireColocated !== false;
  const forbidDiagnostics = options.forbidDiagnostics !== false;
  const label = options.label || `静态 Web 模板（${path.basename(zipPath || "web_nothreads_release.zip")}）`;
  const { zipBuffer, names, dataByName } = readZipEntriesStrict(zipPath);

  for (const req of ["godot.wasm", "godot.js", "godot.html"]) {
    const count = names.filter((n) => n === req).length;
    if (count !== 1) {
      throw new Error(`${label} 布局非法：${req} 出现 ${count} 次（要求恰好 1 次）。`);
    }
  }
  const wasmEntries = names.filter((n) => n.endsWith(".wasm"));
  if (wasmEntries.length !== 1 || wasmEntries[0] !== "godot.wasm") {
    throw new Error(`${label} 必须是静态单 WASM 模板，当前包含：${wasmEntries.join(", ") || "<空>"}`);
  }

  const wasmBytes = dataByName.get("godot.wasm");
  const jsBytes = dataByName.get("godot.js");
  const htmlBytes = dataByName.get("godot.html");
  if (!wasmBytes || wasmBytes.length <= 0 || !jsBytes || jsBytes.length <= 0 || !htmlBytes || htmlBytes.length <= 0) {
    throw new Error(`${label} 核心文件（godot.wasm/godot.js/godot.html）不可为空。`);
  }

  let wasmModule;
  try {
    wasmModule = new WebAssembly.Module(wasmBytes);
  } catch (err) {
    throw new Error(`${label} 内 godot.wasm 无法通过 WebAssembly.Module 校验：${err.message}`);
  }
  const exportsList = WebAssembly.Module.exports(wasmModule);
  const exportMap = new Map(exportsList.map((e) => [e.name, e.kind]));

  const requiredTyped = [...REQUIRED_TYPED_ABI_EXPORTS, ...REQUIRED_FAST_TYPED_ABI_EXPORTS];
  const missingTyped = [];
  const nonFnTyped = [];
  for (const name of requiredTyped) {
    if (!exportMap.has(name)) missingTyped.push(name);
    else if (exportMap.get(name) !== "function") nonFnTyped.push(`${name}(${exportMap.get(name)})`);
  }
  if (missingTyped.length > 0 || nonFnTyped.length > 0) {
    const parts = [];
    if (missingTyped.length > 0) parts.push(`缺失函数：${missingTyped.join(", ")}`);
    if (nonFnTyped.length > 0) parts.push(`非函数导出：${nonFnTyped.join(", ")}`);
    throw new Error(`${label} 未满足 Typed/Fast ABI 导出契约（${parts.join("；")}）。`);
  }

  const missingColocated = [];
  const nonFnColocated = [];
  let colocatedFound = 0;
  for (const name of REQUIRED_COLOCATED_HOTUPDATE_EXPORTS) {
    if (!exportMap.has(name)) missingColocated.push(name);
    else if (exportMap.get(name) !== "function") nonFnColocated.push(`${name}(${exportMap.get(name)})`);
    else colocatedFound += 1;
  }
  if (requireColocated && (missingColocated.length > 0 || nonFnColocated.length > 0)) {
    const parts = [];
    if (missingColocated.length > 0) parts.push(`缺失同址函数：${missingColocated.join(", ")}`);
    if (nonFnColocated.length > 0) parts.push(`非函数导出：${nonFnColocated.join(", ")}`);
    throw new Error(`${label} 未满足客户端同址运行时 24 项导出契约（${parts.join("；")}）。`);
  }

  const diagnosticsFound = exportsList
    .filter((entry) => FORBIDDEN_RELEASE_DIAGNOSTIC_EXPORT_PATTERN.test(entry.name))
    .map((entry) => `${entry.name}(${entry.kind})`)
    .sort();
  if (forbidDiagnostics && diagnosticsFound.length > 0) {
    throw new Error(`${label} 包含正式版禁止的诊断导出：${diagnosticsFound.join(", ")}`);
  }

  const compat = assertWasmMiniGameFeatureCompat(wasmBytes, label);
  return {
    valid: true,
    templatePath: path.resolve(zipPath),
    templateSha256: crypto.createHash("sha256").update(zipBuffer).digest("hex"),
    templateBytes: zipBuffer.length,
    wasmSha256: crypto.createHash("sha256").update(wasmBytes).digest("hex"),
    wasmBytes: wasmBytes.length,
    jsSha256: crypto.createHash("sha256").update(jsBytes).digest("hex"),
    jsBytes: jsBytes.length,
    typedAbiExportsCount: requiredTyped.length,
    colocatedExportsCount: colocatedFound,
    diagnosticsFound,
    compatTypeCount: compat.typeCount,
  };
}

function inspectProjectWebStaticTemplate(zipPath, options = {}) {
  const absPath = path.resolve(zipPath);
  if (!fs.existsSync(absPath)) {
    return {
      exists: false,
      valid: false,
      status: "missing",
      templatePath: absPath,
      templateSha256: "",
      templateBytes: 0,
      wasmSha256: "",
      wasmBytes: 0,
      error: "",
    };
  }
  try {
    const validated = validateProjectWebStaticTemplateZip(absPath, options);
    return {
      exists: true,
      valid: true,
      status: "valid",
      ...validated,
      error: "",
    };
  } catch (err) {
    return {
      exists: true,
      valid: false,
      status: "invalid",
      templatePath: absPath,
      templateSha256: "",
      templateBytes: fs.statSync(absPath).size,
      wasmSha256: "",
      wasmBytes: 0,
      error: err.message,
    };
  }
}

function parseQuotedString(rawValue) {
  const trimmed = String(rawValue ?? "").trim();
  const m = trimmed.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (!m) return { ok: false, value: trimmed };
  return {
    ok: true,
    value: m[1].replace(/\\(["\\])/g, "$1"),
  };
}

function parseBooleanValue(rawValue) {
  const trimmed = String(rawValue ?? "").trim().toLowerCase();
  if (trimmed === "true") return { ok: true, value: true };
  if (trimmed === "false") return { ok: true, value: false };
  return { ok: false, value: null };
}

function parseExportPresetsCfg(rawText) {
  const text = String(rawText ?? "");
  const hasBom = text.startsWith("\uFEFF");
  const body = hasBom ? text.slice(1) : text;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const hasTrailingNewline = body.endsWith("\n") || body.endsWith("\r");
  const splitLines = body.split(/\r?\n/);
  if (hasTrailingNewline && splitLines.length > 0 && splitLines[splitLines.length - 1] === "") {
    splitLines.pop();
  }

  const preambleLines = [];
  const sections = [];
  let current = null;

  for (let i = 0; i < splitLines.length; i += 1) {
    const line = splitLines[i];
    const headerMatch = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (headerMatch) {
      current = {
        header: headerMatch[1].trim(),
        headerLine: line,
        lines: [],
        entries: new Map(),
      };
      sections.push(current);
      continue;
    }
    if (!current) {
      preambleLines.push(line);
      continue;
    }
    const lineIndex = current.lines.length;
    current.lines.push(line);
    if (/^\s*(?:$|;|#)/.test(line)) {
      continue;
    }
    const kvMatch = line.match(/^(\s*)([^=\s][^=]*?)(\s*=\s*)(.*)$/);
    if (kvMatch) {
      const key = kvMatch[2].trim();
      current.entries.set(key, {
        lineIndex,
        indent: kvMatch[1],
        rawKey: kvMatch[2],
        sep: kvMatch[3],
        rawValue: kvMatch[4].trim(),
      });
    }
  }

  return {
    hasBom,
    eol,
    hasTrailingNewline,
    preambleLines,
    sections,
  };
}

function serializeExportPresetsCfg(parsed) {
  const allLines = [...parsed.preambleLines];
  for (const sec of parsed.sections) {
    allLines.push(sec.headerLine);
    for (const line of sec.lines) {
      allLines.push(line);
    }
  }
  const joined = allLines.join(parsed.eol) + (parsed.hasTrailingNewline ? parsed.eol : "");
  return (parsed.hasBom ? "\uFEFF" : "") + joined;
}

function sectionHasMarker(section, marker) {
  if (!section) return false;
  return section.lines.some((line) => line.trim() === marker);
}

function replaceOrInsertMarkerLine(section, nextMarker) {
  const knownMarkers = new Set([
    MANAGED_WEB_OPTIONS_MARKER_PENDING,
    MANAGED_WEB_OPTIONS_MARKER_STATIC,
    MANAGED_WEB_OPTIONS_MARKER_LEGACY,
  ]);
  for (let i = 0; i < section.lines.length; i += 1) {
    if (knownMarkers.has(section.lines[i].trim())) {
      if (section.lines[i].trim() === nextMarker) return false;
      const indent = (section.lines[i].match(/^(\s*)/) || ["", ""])[1];
      section.lines[i] = `${indent}${nextMarker}`;
      return true;
    }
  }
  let insertAt = 0;
  while (insertAt < section.lines.length && section.lines[insertAt].trim() === "") {
    insertAt += 1;
  }
  section.lines.splice(insertAt, 0, nextMarker);
  for (const entry of section.entries.values()) {
    if (entry.lineIndex >= insertAt) {
      entry.lineIndex += 1;
    }
  }
  return true;
}

function setSectionEntry(section, key, formattedValue, insertAfterKey = "") {
  const existing = section.entries.get(key);
  if (existing) {
    const nextLine = `${existing.indent}${existing.rawKey.trim()}${existing.sep}${formattedValue}`;
    if (section.lines[existing.lineIndex] === nextLine) {
      return false;
    }
    section.lines[existing.lineIndex] = nextLine;
    existing.rawValue = formattedValue;
    return true;
  }
  const newLine = `${key}=${formattedValue}`;
  let insertAt = section.lines.length;
  if (insertAfterKey && section.entries.has(insertAfterKey)) {
    insertAt = section.entries.get(insertAfterKey).lineIndex + 1;
  } else {
    while (insertAt > 0 && section.lines[insertAt - 1].trim() === "") {
      insertAt -= 1;
    }
  }
  section.lines.splice(insertAt, 0, newLine);
  for (const entry of section.entries.values()) {
    if (entry.lineIndex >= insertAt) {
      entry.lineIndex += 1;
    }
  }
  section.entries.set(key, {
    lineIndex: insertAt,
    indent: "",
    rawKey: key,
    sep: "=",
    rawValue: formattedValue,
  });
  return true;
}

function detectManagedState(presetSection, optionsSections) {
  const hasPresetMarker = sectionHasMarker(presetSection, MANAGED_WEB_PRESET_MARKER);
  const hasStaticOptionsMarker = optionsSections.some((s) => sectionHasMarker(s, MANAGED_WEB_OPTIONS_MARKER_STATIC));
  const hasPendingOptionsMarker = optionsSections.some((s) => sectionHasMarker(s, MANAGED_WEB_OPTIONS_MARKER_PENDING));
  const hasLegacyOptionsMarker = optionsSections.some((s) => sectionHasMarker(s, MANAGED_WEB_OPTIONS_MARKER_LEGACY));

  if (hasStaticOptionsMarker) {
    return { hasManagedMarker: true, managedState: "static" };
  }
  if (hasPendingOptionsMarker || hasLegacyOptionsMarker || hasPresetMarker) {
    // 兼容 R1 遗留待升级标记（v1）；只要未升级为 v1-static 即视为待首次升级态
    return { hasManagedMarker: true, managedState: "pending-static" };
  }
  return { hasManagedMarker: false, managedState: "unmanaged" };
}

function collectPresetRecords(parsed) {
  const optionsByIndex = new Map();
  for (const sec of parsed.sections) {
    const optMatch = sec.header.match(/^preset\.(\d+)\.options$/);
    if (optMatch) {
      const idx = optMatch[1];
      if (!optionsByIndex.has(idx)) optionsByIndex.set(idx, []);
      optionsByIndex.get(idx).push(sec);
    }
  }

  const presets = [];
  for (const sec of parsed.sections) {
    const presetMatch = sec.header.match(/^preset\.(\d+)$/);
    if (!presetMatch) continue;
    const index = presetMatch[1];
    const nameEntry = sec.entries.get("name");
    const platformEntry = sec.entries.get("platform");
    const nameParsed = nameEntry ? parseQuotedString(nameEntry.rawValue) : { ok: false, value: "" };
    const platformParsed = platformEntry ? parseQuotedString(platformEntry.rawValue) : { ok: false, value: "" };
    const matchingOptions = optionsByIndex.get(index) || [];
    const managedInfo = detectManagedState(sec, matchingOptions);
    presets.push({
      index,
      numericIndex: Number(index),
      presetSection: sec,
      optionsSections: matchingOptions,
      optionsSection: matchingOptions.length === 1 ? matchingOptions[0] : null,
      name: nameParsed.ok ? nameParsed.value : "",
      platform: platformParsed.ok ? platformParsed.value : "",
      hasManagedMarker: managedInfo.hasManagedMarker,
      managedState: managedInfo.managedState,
    });
  }
  return presets;
}

function resolveSingleWebExportPreset(rawText, options = {}) {
  const targetName = String(options.presetName || "Web");
  const targetPlatform = String(options.platform || "Web");
  const requireStaticTemplatePath = options.requireStaticTemplatePath !== false;
  const parsed = parseExportPresetsCfg(rawText);
  const presets = collectPresetRecords(parsed);

  const byName = presets.filter((p) => p.name === targetName);
  if (byName.length === 0) {
    throw new Error(`export_presets.cfg 中未找到名称为 "${targetName}" 的导出预设。`);
  }
  if (byName.length > 1) {
    const indices = byName.map((p) => `preset.${p.index}`).join(", ");
    throw new Error(`export_presets.cfg 存在多个同名导出预设 "${targetName}"（歧义：${indices}）。`);
  }

  const target = byName[0];
  if (target.platform !== targetPlatform) {
    throw new Error(
      `导出预设 "${targetName}"（preset.${target.index}）的 platform 为 "${target.platform}"，与期望 "${targetPlatform}" 不符。`,
    );
  }
  if (target.optionsSections.length === 0) {
    throw new Error(`导出预设 "${targetName}"（preset.${target.index}）缺少对应的 [preset.${target.index}.options] 配置段。`);
  }
  if (target.optionsSections.length > 1) {
    throw new Error(`导出预设 "${targetName}"（preset.${target.index}）存在重复的 [preset.${target.index}.options] 配置段（歧义）。`);
  }

  const optSec = target.optionsSection;
  const extEntry = optSec.entries.get("variant/extensions_support");
  const extParsed = extEntry ? parseBooleanValue(extEntry.rawValue) : { ok: false, value: null };
  if (!extParsed.ok) {
    throw new Error(
      `导出预设 [preset.${target.index}.options] 缺少合法的 variant/extensions_support 布尔配置。`,
    );
  }
  const expectStaticSingleWasm = extParsed.value === false;

  const relEntry = optSec.entries.get("custom_template/release");
  const relParsed = relEntry ? parseQuotedString(relEntry.rawValue) : { ok: true, value: "" };
  if (!relParsed.ok) {
    throw new Error(
      `导出预设 [preset.${target.index}.options] 的 custom_template/release 不是合法的双引号字符串：${relEntry.rawValue}`,
    );
  }
  const customTemplateRelease = relParsed.value.trim();

  if (expectStaticSingleWasm && requireStaticTemplatePath) {
    if (!customTemplateRelease || !customTemplateRelease.startsWith("res://") || !customTemplateRelease.toLowerCase().endsWith(".zip")) {
      throw new Error(
        `静态单 .wasm 导出预设（preset.${target.index}, variant/extensions_support=false）必须显式指定有效的 res://*.zip custom_template/release 模板路径，当前为 "${customTemplateRelease}"（禁止以空值绕过正式模板校验）。`,
      );
    }
  }

  const thrEntry = optSec.entries.get("variant/thread_support");
  const thrParsed = thrEntry ? parseBooleanValue(thrEntry.rawValue) : { ok: false, value: null };
  const dbgEntry = optSec.entries.get("custom_template/debug");
  const dbgParsed = dbgEntry ? parseQuotedString(dbgEntry.rawValue) : { ok: true, value: "" };
  const exportPathEntry = target.presetSection.entries.get("export_path");
  const exportPathParsed = exportPathEntry ? parseQuotedString(exportPathEntry.rawValue) : { ok: true, value: "" };

  return {
    presetIndex: target.index,
    name: target.name,
    platform: target.platform,
    expectStaticSingleWasm,
    extensionsSupport: extParsed.value,
    threadSupport: thrParsed.ok ? thrParsed.value : null,
    customTemplateRelease,
    customTemplateDebug: dbgParsed.ok ? dbgParsed.value.trim() : "",
    exportPath: exportPathParsed.ok ? exportPathParsed.value.trim() : "",
    hasManagedMarker: target.hasManagedMarker,
    managedState: target.managedState,
  };
}

function buildManagedWebPresetLines(presetIndex, useStaticWebTpl, options = {}) {
  const enableMobileVramCompression = Boolean(options.enableMobileVramCompression);
  const optionsMarker = useStaticWebTpl ? MANAGED_WEB_OPTIONS_MARKER_STATIC : MANAGED_WEB_OPTIONS_MARKER_PENDING;
  return [
    `[preset.${presetIndex}]`,
    "",
    MANAGED_WEB_PRESET_MARKER,
    'name="Web"',
    'platform="Web"',
    "runnable=true",
    "dedicated_server=false",
    'custom_features=""',
    'export_filter="all_resources"',
    'include_filter=""',
    `exclude_filter="${REQUIRED_WEB_EXPORT_EXCLUDES.join(",")}"`,
    'export_path="build/web/index.html"',
    'encryption_include_filters=""',
    'encryption_exclude_filters=""',
    "encrypt_pck=false",
    "encrypt_directory=false",
    "",
    `[preset.${presetIndex}.options]`,
    "",
    optionsMarker,
    'custom_template/debug=""',
    useStaticWebTpl
      ? `custom_template/release="${STATIC_WEB_TEMPLATE_RES_PATH}"`
      : 'custom_template/release=""',
    useStaticWebTpl ? "variant/extensions_support=false" : "variant/extensions_support=true",
    "variant/thread_support=false",
    "vram_texture_compression/for_desktop=true",
    `vram_texture_compression/for_mobile=${enableMobileVramCompression ? "true" : "false"}`,
    "html/export_icon=true",
    "html/canvas_resize_policy=2",
    "html/focus_canvas_on_start=true",
  ];
}

function mergeRequiredExcludeFilters(presetSection) {
  const entry = presetSection.entries.get("exclude_filter");
  if (!entry) return false;
  const parsedVal = parseQuotedString(entry.rawValue);
  if (!parsedVal.ok) return false;
  const existing = parsedVal.value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set(existing);
  let added = false;
  for (const req of REQUIRED_WEB_EXPORT_EXCLUDES) {
    if (!seen.has(req)) {
      existing.push(req);
      seen.add(req);
      added = true;
    }
  }
  if (!added) return false;
  return setSectionEntry(presetSection, "exclude_filter", `"${existing.join(",")}"`);
}

function summarizeEffectivePresetState(presetsPath) {
  if (!fs.existsSync(presetsPath)) {
    return {
      presetIndex: "",
      selectedMode: "unconfigured",
      selectedTemplate: "",
      selectedExtensionsSupport: null,
      presetError: "",
    };
  }
  try {
    const resolved = resolveSingleWebExportPreset(fs.readFileSync(presetsPath, "utf8"), {
      requireStaticTemplatePath: false,
    });
    return {
      presetIndex: resolved.presetIndex,
      selectedMode: resolved.expectStaticSingleWasm ? "static-single-wasm" : "dlink",
      selectedTemplate: resolved.customTemplateRelease,
      selectedExtensionsSupport: resolved.extensionsSupport,
      presetError: "",
    };
  } catch (err) {
    return {
      presetIndex: "",
      selectedMode: "conflict",
      selectedTemplate: "",
      selectedExtensionsSupport: null,
      presetError: err.message,
    };
  }
}

function ensureProjectWebExportPreset(projectDir, options = {}) {
  const absProjectDir = path.resolve(projectDir);
  const presetsPath = path.join(absProjectDir, "export_presets.cfg");
  const projectTemplatePath = path.join(absProjectDir, STATIC_WEB_TEMPLATE_REL_PATH);
  const sourceRepoRoot = options.sourceRepoRoot ? path.resolve(options.sourceRepoRoot) : "";

  // 源码仓模式保持兼容：仅在项目尚无目标模板时单文件复制并登记受管归属，绝不覆写既有同名模板
  if (sourceRepoRoot && !fs.existsSync(projectTemplatePath)) {
    const repoTplPath = path.join(sourceRepoRoot, "godot-js-bridge-demo", STATIC_WEB_TEMPLATE_REL_PATH);
    if (path.resolve(repoTplPath) !== path.resolve(projectTemplatePath) && fs.existsSync(repoTplPath)) {
      const repoCheck = inspectProjectWebStaticTemplate(repoTplPath);
      if (repoCheck.valid) {
        fs.mkdirSync(path.dirname(projectTemplatePath), { recursive: true });
        fs.copyFileSync(repoTplPath, projectTemplatePath);
        writeManagedWebTemplateRecord(absProjectDir, projectTemplatePath, "source-repo-init");
      }
    }
  }

  const templateCheck = inspectProjectWebStaticTemplate(projectTemplatePath);
  const ownership = inspectWebTemplateOwnership(absProjectDir, projectTemplatePath);
  const warning =
    templateCheck.exists && !templateCheck.valid
      ? `项目内 ${STATIC_WEB_TEMPLATE_REL_PATH} 未通过静态模板校验（未自动启用）：${templateCheck.error}`
      : "";

  const projectGodotPath = path.join(absProjectDir, "project.godot");
  const projectGodotText = fs.existsSync(projectGodotPath) ? fs.readFileSync(projectGodotPath, "utf8") : "";
  const enableMobileVramCompression = /^\s*textures\/vram_compression\/import_etc2_astc\s*=\s*true\s*$/m.test(
    projectGodotText,
  );

  if (!fs.existsSync(presetsPath)) {
    if (!fs.existsSync(projectGodotPath)) {
      return {
        updated: false,
        created: false,
        conflict: false,
        action: "skipped-no-project",
        templateStatus: templateCheck.status,
        templateValid: templateCheck.valid,
        templateOwnership: ownership.status,
        warning,
        notice: "",
        ...summarizeEffectivePresetState(presetsPath),
      };
    }
    const useStaticWebTpl = templateCheck.valid === true;
    const starterText =
      buildManagedWebPresetLines(0, useStaticWebTpl, { enableMobileVramCompression }).join("\n") + "\n";
    fs.writeFileSync(presetsPath, starterText, "utf8");
    return {
      updated: true,
      created: true,
      conflict: false,
      action: useStaticWebTpl ? "created-static" : "created-dlink",
      templateStatus: templateCheck.status,
      templateValid: templateCheck.valid,
      templateOwnership: ownership.status,
      warning,
      notice: useStaticWebTpl
        ? `已生成受管 Web 预设并启用静态单 Wasm 模板（${STATIC_WEB_TEMPLATE_RES_PATH}）。`
        : "已生成受管 Web 默认预设（当前为 dlink 等待首次静态升级态，未检测到有效静态单 Wasm 模板）。",
      ...summarizeEffectivePresetState(presetsPath),
    };
  }

  const original = fs.readFileSync(presetsPath, "utf8");
  const parsed = parseExportPresetsCfg(original);
  const presets = collectPresetRecords(parsed);
  const allNamedWeb = presets.filter((p) => p.name === "Web");
  const nonWebNamedWeb = allNamedWeb.filter((p) => p.platform !== "Web");
  const webNamedWeb = allNamedWeb.filter((p) => p.platform === "Web");
  const webPresets = presets.filter((p) => p.platform === "Web");

  let excludeUpdated = false;
  let presetOptionsUpdated = false;
  let action = "unchanged";
  let notice = "";
  let conflict = false;

  // 先检查跨平台同名冲突与同名歧义：任何冲突或未唯一选中情形一律不修改任何段（含 exclude_filter），不制造重复名称
  if (nonWebNamedWeb.length > 0) {
    conflict = true;
    action = "preserved-name-conflict-other-platform";
    const desc = nonWebNamedWeb.map((p) => `preset.${p.index}(platform="${p.platform}")`).join(", ");
    notice = `检测到其他平台预设已占用名称 "Web"（${desc}），为避免制造同名歧义已原样保留 export_presets.cfg；请重命名冲突预设后再试。`;
  } else if (webNamedWeb.length > 1) {
    conflict = true;
    action = "preserved-ambiguous-web-presets";
    notice = "检测到多个同名 \"Web\" 导出预设，为避免误改用户配置已原样保留。";
  } else if (webNamedWeb.length === 0) {
    if (webPresets.length === 0) {
      if (options.allowAppendManagedWebPreset && templateCheck.valid) {
        const maxIndex = presets.reduce((acc, p) => Math.max(acc, p.numericIndex), -1);
        const nextIndex = maxIndex + 1;
        const appendLines = buildManagedWebPresetLines(nextIndex, true, { enableMobileVramCompression });
        if (parsed.sections.length > 0) {
          const lastSec = parsed.sections[parsed.sections.length - 1];
          if (lastSec.lines.length === 0 || lastSec.lines[lastSec.lines.length - 1].trim() !== "") {
            lastSec.lines.push("");
          }
        }
        const appendedParsed = parseExportPresetsCfg(appendLines.join(parsed.eol) + parsed.eol);
        for (const sec of appendedParsed.sections) {
          parsed.sections.push(sec);
        }
        presetOptionsUpdated = true;
        action = "appended-managed-static";
        notice = `已在保留既有预设的前提下追加受管 Web 静态模板预设（preset.${nextIndex}）。`;
      } else {
        action = "no-web-preset";
      }
    } else {
      action = "preserved-non-default-web-name";
      notice = "现有 Web 预设名称非默认 \"Web\"，已原样保留全部预设与排除项。";
    }
  } else {
    // 已唯一选中目标：仅对这一个 [preset.N] 合并必要排除项并评估受管选项，严禁改动任何未选中的其他 Web 或其他平台预设
    const target = webNamedWeb[0];
    if (!target.optionsSection) {
      conflict = true;
      action = "preserved-missing-or-duplicate-options";
      notice = `Web 预设 preset.${target.index} 缺少唯一 options 配置段，已原样保留。`;
    } else {
      if (mergeRequiredExcludeFilters(target.presetSection)) {
        excludeUpdated = true;
      }
      if (!target.hasManagedMarker) {
        const relEntry = target.optionsSection.entries.get("custom_template/release");
        const relParsed = relEntry ? parseQuotedString(relEntry.rawValue) : { ok: true, value: "" };
        const hasCustomTemplate = relParsed.ok && relParsed.value.trim().length > 0;
        action = hasCustomTemplate ? "preserved-custom-template" : "preserved-unmanaged-preset";
        notice = hasCustomTemplate
          ? `保留用户自选 Web 模板（${relParsed.value.trim()}）与自定义导出选项。`
          : "现有 Web 预设无工具受管标记（可能为用户手动维护的 dlink 预设），已保留未自动切换。";
      } else {
        const optSec = target.optionsSection;
        const relEntry = optSec.entries.get("custom_template/release");
        const dbgEntry = optSec.entries.get("custom_template/debug");
        const extEntry = optSec.entries.get("variant/extensions_support");
        const thrEntry = optSec.entries.get("variant/thread_support");

        const relParsed = relEntry ? parseQuotedString(relEntry.rawValue) : { ok: true, value: "" };
        const dbgParsed = dbgEntry ? parseQuotedString(dbgEntry.rawValue) : { ok: true, value: "" };
        const extParsed = extEntry ? parseBooleanValue(extEntry.rawValue) : { ok: false, value: null };
        const thrParsed = thrEntry ? parseBooleanValue(thrEntry.rawValue) : { ok: true, value: false };

        const curRel = relParsed.ok ? relParsed.value.trim() : null;
        const curDbg = dbgParsed.ok ? dbgParsed.value.trim() : null;
        const curExt = extParsed.ok ? extParsed.value : null;
        const curThr = thrParsed.ok ? thrParsed.value : null;

        if (target.managedState === "static") {
          // 已经完成静态初始化/升级的预设：若用户手动切回 dlink 或修改模板，严禁反向覆写！
          if (curRel === STATIC_WEB_TEMPLATE_RES_PATH && curExt === false && curThr === false) {
            action = "already-static";
          } else if (curExt === true && curRel === "") {
            action = "preserved-user-manual-dlink";
            notice = "检测到受管 Web 预设在启用静态模板后被手动切回 dlink 模式，已保留人工选择不自动切回静态。";
          } else {
            action = "preserved-user-modified";
            notice = "检测到已启用的受管 Web 预设被手动修改，已保留当前配置不覆盖。";
          }
        } else {
          // target.managedState === "pending-static"（含 R1 遗留 v1 待升级标记）
          if (!templateCheck.valid) {
            action = templateCheck.exists ? "preserved-invalid-template" : "preserved-legacy-dlink";
            notice = templateCheck.exists
              ? "项目内静态 Web 模板未通过校验，未自动切换受管 Web 预设。"
              : "项目未安装静态 Web 模板，受管 Web 预设保持等待首次静态升级的 dlink 配置。";
          } else if (curRel === STATIC_WEB_TEMPLATE_RES_PATH && curExt === false && curThr === false) {
            // 兼容 R1 已处于静态状态但仍挂旧标记 v1 的情况：幂等保持选项，仅在需要时将标记规范为 v1-static
            if (replaceOrInsertMarkerLine(optSec, MANAGED_WEB_OPTIONS_MARKER_STATIC)) {
              presetOptionsUpdated = true;
            }
            action = "already-static";
          } else if (curRel === "" && curDbg === "" && curExt === true && curThr === false) {
            const c0 = replaceOrInsertMarkerLine(optSec, MANAGED_WEB_OPTIONS_MARKER_STATIC);
            const c1 = setSectionEntry(optSec, "custom_template/release", `"${STATIC_WEB_TEMPLATE_RES_PATH}"`, "custom_template/debug");
            const c2 = setSectionEntry(optSec, "variant/extensions_support", "false", "custom_template/release");
            const c3 = setSectionEntry(optSec, "variant/thread_support", "false", "variant/extensions_support");
            presetOptionsUpdated = c0 || c1 || c2 || c3;
            action = "upgraded-managed-static";
            notice = `已将等待升级的受管默认 Web 预设升级为静态单 Wasm 模板（${STATIC_WEB_TEMPLATE_RES_PATH}）。`;
          } else {
            action = "preserved-user-modified";
            notice = "检测到受管 Web 预设的模板或运行选项已被手动调整，已保留当前配置不覆盖。";
          }
        }
      }
    }
  }

  const nextText = serializeExportPresetsCfg(parsed);
  const changed = nextText !== original;
  if (changed) {
    fs.writeFileSync(presetsPath, nextText, "utf8");
  }
  return {
    updated: changed,
    created: false,
    conflict,
    excludeUpdated,
    presetOptionsUpdated,
    action,
    templateStatus: templateCheck.status,
    templateValid: templateCheck.valid,
    templateOwnership: ownership.status,
    warning,
    notice,
    ...summarizeEffectivePresetState(presetsPath),
  };
}

function main(argv = process.argv.slice(2)) {
  const idx = argv.indexOf("--validate-zip");
  if (idx >= 0 && argv[idx + 1]) {
    const zipPath = path.resolve(argv[idx + 1]);
    const res = validateProjectWebStaticTemplateZip(zipPath);
    console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    return;
  }
  throw new Error("用法：node web-export-preset.cjs --validate-zip <path-to-web_nothreads_release.zip>");
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`[web-export-preset] 失败：${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  FORBIDDEN_RELEASE_DIAGNOSTIC_EXPORT_PATTERN,
  MANAGED_WEB_OPTIONS_MARKER,
  MANAGED_WEB_OPTIONS_MARKER_LEGACY,
  MANAGED_WEB_OPTIONS_MARKER_PENDING,
  MANAGED_WEB_OPTIONS_MARKER_STATIC,
  MANAGED_WEB_PRESET_MARKER,
  MANAGED_WEB_TEMPLATE_RECORD_REL_PATH,
  MANAGED_WEB_TEMPLATE_RECORD_SCHEMA,
  REQUIRED_COLOCATED_HOTUPDATE_EXPORTS,
  REQUIRED_FAST_TYPED_ABI_EXPORTS,
  REQUIRED_TYPED_ABI_EXPORTS,
  REQUIRED_WEB_EXPORT_EXCLUDES,
  STATIC_WEB_TEMPLATE_REL_PATH,
  STATIC_WEB_TEMPLATE_RES_PATH,
  checkTargetWebTemplateWriteSafety,
  ensureProjectWebExportPreset,
  inspectProjectWebStaticTemplate,
  inspectWebTemplateOwnership,
  parseExportPresetsCfg,
  readManagedWebTemplateRecord,
  readZipEntriesStrict,
  resolveSingleWebExportPreset,
  serializeExportPresetsCfg,
  validateProjectWebStaticTemplateZip,
  writeManagedWebTemplateRecord,
};
