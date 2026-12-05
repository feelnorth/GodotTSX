#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * 引擎模块裁剪目录：每一项声明可裁剪模块、默认开启状态、SCons 开关、体积预估与静态防裁坏特征类。
 */
const TRIM_MODULES = Object.freeze([
  {
    id: "3d",
    label: "3D 渲染与场景 (disable_3d)",
    category: "核心管线",
    defaultEnabled: true,
    estimatedRawKb: 7200,
    estimatedBrotliKb: 1180,
    disableFlags: [
      "disable_3d=yes",
      "module_gridmap_enabled=no",
      "module_meshoptimizer_enabled=no",
    ],
    enableFlags: ["disable_3d=no"],
    detectClasses: [
      "Node3D",
      "Camera3D",
      "MeshInstance3D",
      "DirectionalLight3D",
      "OmniLight3D",
      "SpotLight3D",
      "WorldEnvironment",
      "GridMap",
      "Skeleton3D",
      "CSGBox3D",
    ],
  },
  {
    id: "physics_2d",
    label: "2D 物理引擎 (GodotPhysics2D)",
    category: "物理与寻路",
    defaultEnabled: true,
    estimatedRawKb: 1450,
    estimatedBrotliKb: 240,
    disableFlags: ["disable_physics_2d=yes", "module_godot_physics_2d_enabled=no"],
    enableFlags: ["disable_physics_2d=no", "module_godot_physics_2d_enabled=yes"],
    detectClasses: [
      "RigidBody2D",
      "CharacterBody2D",
      "StaticBody2D",
      "Area2D",
      "CollisionShape2D",
      "CollisionPolygon2D",
      "RayCast2D",
      "PhysicsServer2D",
    ],
  },
  {
    id: "physics_3d",
    label: "3D 物理引擎 (GodotPhysics3D)",
    category: "物理与寻路",
    defaultEnabled: true,
    estimatedRawKb: 2200,
    estimatedBrotliKb: 360,
    disableFlags: ["disable_physics_3d=yes", "module_godot_physics_3d_enabled=no"],
    enableFlags: ["disable_physics_3d=no", "module_godot_physics_3d_enabled=yes"],
    detectClasses: [
      "RigidBody3D",
      "CharacterBody3D",
      "StaticBody3D",
      "Area3D",
      "CollisionShape3D",
      "RayCast3D",
      "PhysicsServer3D",
    ],
  },
  {
    id: "navigation",
    label: "2D/3D 导航寻路",
    category: "物理与寻路",
    defaultEnabled: true,
    estimatedRawKb: 980,
    estimatedBrotliKb: 165,
    disableFlags: [
      "disable_navigation_2d=yes",
      "disable_navigation_3d=yes",
      "module_navigation_2d_enabled=no",
      "module_navigation_3d_enabled=no",
    ],
    enableFlags: [
      "disable_navigation_2d=no",
      "disable_navigation_3d=no",
      "module_navigation_2d_enabled=yes",
      "module_navigation_3d_enabled=yes",
    ],
    detectClasses: [
      "NavigationAgent2D",
      "NavigationAgent3D",
      "NavigationRegion2D",
      "NavigationRegion3D",
      "NavigationServer2D",
      "NavigationServer3D",
    ],
  },
  {
    id: "xr",
    label: "XR / OpenXR 支持",
    category: "核心管线",
    defaultEnabled: false,
    estimatedRawKb: 520,
    estimatedBrotliKb: 90,
    disableFlags: ["disable_xr=yes", "module_openxr_enabled=no", "module_webxr_enabled=no"],
    enableFlags: ["disable_xr=no"],
    detectClasses: ["XRInterface", "XROrigin3D", "XRCamera3D", "WebXRInterface"],
  },
  {
    id: "text_advanced",
    label: "矢量动态字体 (FreeType / TextServerFB)",
    category: "文字与 GUI",
    defaultEnabled: true,
    estimatedRawKb: 2450,
    estimatedBrotliKb: 430,
    disableFlags: ["module_text_server_fb_enabled=no", "module_freetype_enabled=no", "module_msdfgen_enabled=no"],
    enableFlags: ["module_text_server_fb_enabled=yes", "module_freetype_enabled=yes"],
    detectClasses: ["FontFile", "SystemFont", "TextServerManager"],
    severity: "warning",
  },
  {
    id: "audio_ogg",
    label: "Ogg / Vorbis 音频解码",
    category: "音视频与纹理",
    defaultEnabled: true,
    estimatedRawKb: 480,
    estimatedBrotliKb: 85,
    disableFlags: ["module_ogg_enabled=no", "module_vorbis_enabled=no"],
    enableFlags: ["module_ogg_enabled=yes", "module_vorbis_enabled=yes"],
    detectClasses: ["AudioStreamOggVorbis"],
    detectExtensions: [".ogg"],
  },
  {
    id: "audio_mp3",
    label: "MP3 音频解码 (minimp3)",
    category: "音视频与纹理",
    defaultEnabled: true,
    estimatedRawKb: 260,
    estimatedBrotliKb: 45,
    disableFlags: ["module_mp3_enabled=no"],
    enableFlags: ["module_mp3_enabled=yes"],
    detectClasses: ["AudioStreamMP3"],
    detectExtensions: [".mp3"],
  },
  {
    id: "video_theora",
    label: "Theora 视频解码",
    category: "音视频与纹理",
    defaultEnabled: false,
    estimatedRawKb: 380,
    estimatedBrotliKb: 68,
    disableFlags: ["module_theora_enabled=no"],
    enableFlags: ["module_theora_enabled=yes"],
    detectClasses: ["VideoStreamTheora", "VideoStreamPlayer"],
    detectExtensions: [".ogv"],
  },
  {
    id: "webrtc",
    label: "WebRTC / 多人实时协议",
    category: "网络与加密",
    defaultEnabled: false,
    estimatedRawKb: 420,
    estimatedBrotliKb: 70,
    disableFlags: ["module_webrtc_enabled=no"],
    enableFlags: ["module_webrtc_enabled=yes"],
    detectClasses: ["WebRTCPeerConnection", "WebRTCMultiplayerPeer"],
  },
  {
    id: "mbedtls",
    label: "内置 TLS / mbedTLS 证书栈",
    category: "网络与加密",
    defaultEnabled: true,
    estimatedRawKb: 760,
    estimatedBrotliKb: 145,
    disableFlags: ["module_mbedtls_enabled=no"],
    enableFlags: ["module_mbedtls_enabled=yes"],
    detectClasses: ["TLSOptions", "Crypto", "HTTPRequest", "StreamPeerTLS"],
    severity: "warning",
  },
  {
    id: "gdscript",
    label: "GDScript 运行时（纯 TS 项目可安全关闭）",
    category: "脚本与工具",
    defaultEnabled: false,
    estimatedRawKb: 1350,
    estimatedBrotliKb: 220,
    disableFlags: ["module_gdscript_enabled=no"],
    enableFlags: ["module_gdscript_enabled=yes"],
    detectExtensions: [".gd"],
  },
]);

const TRIM_PRESETS = Object.freeze({
  "full-3d": {
    id: "full-3d",
    label: "3D 全量商业小游戏",
    baseRawKb: 28550,
    baseBrotliKb: 4960,
    modules: {
      "3d": true,
      physics_2d: true,
      physics_3d: true,
      navigation: true,
      xr: false,
      text_advanced: true,
      audio_ogg: true,
      audio_mp3: true,
      video_theora: false,
      webrtc: false,
      mbedtls: true,
      gdscript: false,
    },
  },
  "2d-standard": {
    id: "2d-standard",
    label: "2D 标准小游戏（保留物理与矢量字体）",
    modules: {
      "3d": false,
      physics_2d: true,
      physics_3d: false,
      navigation: false,
      xr: false,
      text_advanced: true,
      audio_ogg: true,
      audio_mp3: true,
      video_theora: false,
      webrtc: false,
      mbedtls: true,
      gdscript: false,
    },
  },
  "2d-ultra": {
    id: "2d-ultra",
    label: "2D 极致小包 (<3 MB 装入主包)",
    modules: {
      "3d": false,
      physics_2d: false,
      physics_3d: false,
      navigation: false,
      xr: false,
      text_advanced: false,
      audio_ogg: false,
      audio_mp3: false,
      video_theora: false,
      webrtc: false,
      mbedtls: false,
      gdscript: false,
    },
  },
});

function normalizeTrimConfig(rawConfig = {}) {
  const presetId = typeof rawConfig.preset === "string" && TRIM_PRESETS[rawConfig.preset]
    ? rawConfig.preset
    : "full-3d";
  const baseModules = { ...TRIM_PRESETS[presetId].modules };
  if (rawConfig.modules && typeof rawConfig.modules === "object") {
    for (const mod of TRIM_MODULES) {
      if (typeof rawConfig.modules[mod.id] === "boolean") {
        baseModules[mod.id] = rawConfig.modules[mod.id];
      }
    }
  }
  const bindingProfile = rawConfig.bindingProfile === "speed" ? "speed" : "compact";
  return {
    schema: "jsbradge-trim-config-v1",
    preset: typeof rawConfig.preset === "string" ? rawConfig.preset : presetId,
    bindingProfile,
    modules: baseModules,
  };
}

function estimateTrimmedWasmSizes(rawConfig) {
  const cfg = normalizeTrimConfig(rawConfig);
  let rawKb = TRIM_PRESETS["full-3d"].baseRawKb;
  let brotliKb = TRIM_PRESETS["full-3d"].baseBrotliKb;
  for (const mod of TRIM_MODULES) {
    const enabled = Boolean(cfg.modules[mod.id]);
    const inFull = Boolean(TRIM_PRESETS["full-3d"].modules[mod.id]);
    if (inFull && !enabled) {
      rawKb -= mod.estimatedRawKb;
      brotliKb -= mod.estimatedBrotliKb;
    } else if (!inFull && enabled) {
      rawKb += mod.estimatedRawKb;
      brotliKb += mod.estimatedBrotliKb;
    }
  }
  return {
    estimatedRawKb: Math.max(4200, rawKb),
    estimatedBrotliKb: Math.max(1650, brotliKb),
    estimatedRawMb: Number((Math.max(4200, rawKb) / 1024).toFixed(2)),
    estimatedBrotliMb: Number((Math.max(1650, brotliKb) / 1024).toFixed(2)),
  };
}

function trimConfigToSconsFlags(rawConfig) {
  const cfg = normalizeTrimConfig(rawConfig);
  const flags = [
    "platform=web",
    "target=template_release",
    "arch=wasm32",
    "threads=no",
    "optimize=size",
    "debug_symbols=no",
    "deprecated=no",
    "module_mono_enabled=no",
  ];
  for (const mod of TRIM_MODULES) {
    const enabled = Boolean(cfg.modules[mod.id]);
    const modFlags = enabled ? mod.enableFlags : mod.disableFlags;
    for (const f of modFlags) {
      flags.push(f);
    }
  }
  return flags;
}

function generateCustomPyFromTrimConfig(rawConfig) {
  const cfg = normalizeTrimConfig(rawConfig);
  const lines = [
    "# Auto-generated by JsBradge Studio Engine Trimmer",
    `# Preset: ${cfg.preset} | Binding Profile: ${cfg.bindingProfile}`,
    "",
  ];
  const seen = new Set();
  for (const flag of trimConfigToSconsFlags(cfg)) {
    const eq = flag.indexOf("=");
    if (eq <= 0) continue;
    const key = flag.slice(0, eq).trim();
    const val = flag.slice(eq + 1).trim();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${key} = "${val}"`);
  }
  lines.push("");
  return lines.join("\n");
}

function collectProjectScanFiles(projectDir, out = [], relBase = "") {
  const ignoredDirs = new Set([".godot", ".git", "node_modules", "build", "addons", "libs", "bundle", "dist", ".generated-checks"]);
  const entries = fs.readdirSync(projectDir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    const abs = path.join(projectDir, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) {
        collectProjectScanFiles(abs, out, rel);
      }
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if ([".tscn", ".tres", ".ts", ".js", ".gd", ".ogg", ".mp3", ".ogv"].includes(ext)) {
      out.push({ abs, rel, ext });
    }
  }
  return out;
}

function scanProjectTrimConflicts(projectDir, rawConfig) {
  const cfg = normalizeTrimConfig(rawConfig);
  const resolvedRoot = path.resolve(projectDir);
  const files = fs.existsSync(resolvedRoot) ? collectProjectScanFiles(resolvedRoot) : [];
  const disabledModules = TRIM_MODULES.filter((m) => cfg.modules[m.id] === false);
  const conflictMap = new Map();

  for (const file of files) {
    let text = "";
    const isAssetFile = [".ogg", ".mp3", ".ogv"].includes(file.ext);
    if (!isAssetFile) {
      try {
        text = fs.readFileSync(file.abs, "utf8");
      } catch {
        continue;
      }
    }

    for (const mod of disabledModules) {
      if (Array.isArray(mod.detectExtensions) && mod.detectExtensions.includes(file.ext)) {
        const key = `${mod.id}:ext:${file.ext}`;
        if (!conflictMap.has(key)) {
          conflictMap.set(key, {
            moduleId: mod.id,
            moduleLabel: mod.label,
            symbol: `*${file.ext}`,
            severity: mod.severity || "error",
            files: [],
            message: `模块 "${mod.label}" 已关闭，但项目存在 ${file.ext} 资源文件`,
          });
        }
        conflictMap.get(key).files.push(file.rel);
      }

      if (text && Array.isArray(mod.detectClasses)) {
        for (const cls of mod.detectClasses) {
          const rx = new RegExp(`(?:type="${cls}"|\\b${cls}\\b)`);
          if (rx.test(text)) {
            const key = `${mod.id}:cls:${cls}`;
            if (!conflictMap.has(key)) {
              conflictMap.set(key, {
                moduleId: mod.id,
                moduleLabel: mod.label,
                symbol: cls,
                severity: mod.severity || "error",
                files: [],
                message: `模块 "${mod.label}" 已关闭，但项目引用了 ${cls}`,
              });
            }
            const bucket = conflictMap.get(key);
            if (!bucket.files.includes(file.rel)) {
              bucket.files.push(file.rel);
            }
          }
        }
      }
    }
  }

  const conflicts = [...conflictMap.values()];
  const errorCount = conflicts.filter((c) => c.severity === "error").length;
  const warningCount = conflicts.filter((c) => c.severity === "warning").length;
  return {
    ok: errorCount === 0,
    preset: cfg.preset,
    scannedFilesCount: files.length,
    errorCount,
    warningCount,
    conflicts,
    estimate: estimateTrimmedWasmSizes(cfg),
  };
}

module.exports = {
  TRIM_MODULES,
  TRIM_PRESETS,
  estimateTrimmedWasmSizes,
  generateCustomPyFromTrimConfig,
  normalizeTrimConfig,
  scanProjectTrimConflicts,
  trimConfigToSconsFlags,
};
