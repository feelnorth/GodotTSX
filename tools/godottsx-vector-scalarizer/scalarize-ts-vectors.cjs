"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { inlineStructCursorsInSourceFile } = require("./inline-struct-cursors.cjs");
const { inlinePrivateClassValueFields } = require("./inline-private-class-fields.cjs");

function loadTypeScript(repoRoot) {
  const candidates = [
    repoRoot ? path.join(repoRoot, "node_modules/typescript") : "",
    path.resolve(__dirname, "../../node_modules/typescript"),
    "typescript",
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      // next
    }
  }
  throw new Error("未找到 TypeScript 编译器依赖（node_modules/typescript）。");
}

const VEC2_CONSTANTS = Object.freeze({
  ZERO: [0, 0],
  ONE: [1, 1],
  UP: [0, -1],
  DOWN: [0, 1],
  LEFT: [-1, 0],
  RIGHT: [1, 0],
});

const VEC3_CONSTANTS = Object.freeze({
  ZERO: [0, 0, 0],
  ONE: [1, 1, 1],
  UP: [0, 1, 0],
  DOWN: [0, -1, 0],
  FORWARD: [0, 0, -1],
  BACK: [0, 0, 1],
  LEFT: [-1, 0, 0],
  RIGHT: [1, 0, 0],
});

const VEC4_CONSTANTS = Object.freeze({
  ZERO: [0, 0, 0, 0],
  ONE: [1, 1, 1, 1],
});

const QUAT_CONSTANTS = Object.freeze({
  IDENTITY: [0, 0, 0, 1],
});

const FAST_VALUE_TYPE_META = Object.freeze({
  Vector2: Object.freeze({
    vkind: "Vector2",
    dim: 2,
    vfGet: "gv2",
    vfSet: "sv2",
    props: Object.freeze(["x", "y"]),
    zeroComps: Object.freeze([0, 0]),
    constants: VEC2_CONSTANTS,
  }),
  Vector3: Object.freeze({
    vkind: "Vector3",
    dim: 3,
    vfGet: "gv3",
    vfSet: "sv3",
    props: Object.freeze(["x", "y", "z"]),
    zeroComps: Object.freeze([0, 0, 0]),
    constants: VEC3_CONSTANTS,
  }),
  Vector4: Object.freeze({
    vkind: "Vector4",
    dim: 4,
    vfGet: "gv4",
    vfSet: "sv4",
    props: Object.freeze(["x", "y", "z", "w"]),
    zeroComps: Object.freeze([0, 0, 0, 0]),
    constants: VEC4_CONSTANTS,
  }),
  Color: Object.freeze({
    vkind: "Color",
    dim: 4,
    vfGet: "gv4",
    vfSet: "sv4",
    props: Object.freeze(["r", "g", "b", "a"]),
    zeroComps: Object.freeze([0, 0, 0, 1]),
    constants: null,
  }),
  Quaternion: Object.freeze({
    vkind: "Quaternion",
    dim: 4,
    vfGet: "gv4",
    vfSet: "sv4",
    props: Object.freeze(["x", "y", "z", "w"]),
    zeroComps: Object.freeze([0, 0, 0, 1]),
    constants: QUAT_CONSTANTS,
  }),
  Rect2: Object.freeze({
    vkind: "Rect2",
    dim: 4,
    vfGet: "gv4",
    vfSet: "sv4",
    props: Object.freeze(["position", "size"]),
    zeroComps: Object.freeze([0, 0, 0, 0]),
    constants: null,
  }),
});

function godotSnakeToJsCamel(value) {
  const raw = String(value || "");
  if (!raw || raw.startsWith("_")) return "";
  const parts = raw.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "";
  const pascalVal = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  return pascalVal.charAt(0).toLowerCase() + pascalVal.slice(1);
}

function parseGodotTypedIdsText(src, classIdsOut, methodIdsOut) {
  const cBlock = src.match(/GODOT_TYPED_CLASS_IDS\s*=\s*\{([\s\S]*?)\}/);
  if (cBlock) {
    for (const m of cBlock[1].matchAll(/\b([A-Za-z0-9_]+)\s*:\s*(\d+)/g)) {
      classIdsOut.set(m[1], Number(m[2]));
    }
  }
  const mBlock = src.match(/GODOT_TYPED_METHOD_IDS\s*=\s*\{([\s\S]*?)\}/);
  if (mBlock) {
    for (const m of mBlock[1].matchAll(/["']?([A-Za-z0-9_]+\.[A-Za-z0-9_]+)["']?\s*:\s*(\d+)/g)) {
      methodIdsOut.set(m[1], Number(m[2]));
    }
  }
}

// 从生成的 Godot 4.6.2 完整 API 注册表与类型 ID 表构建零硬编码值类型方法/属性索引（仅首次加载一次）
let cachedFastVectorRegistry = null;
function getGodotFastVectorRegistry(repoRoot) {
  if (cachedFastVectorRegistry) return cachedFastVectorRegistry;

  const classIds = new Map([
    ["Node3D", 1002],
    ["Node2D", 1017],
    ["Control", 1014],
    ["CharacterBody3D", 1010],
    ["CharacterBody2D", 1009],
    ["RigidBody3D", 1008],
    ["RigidBody2D", 1007],
  ]);
  const methodIds = new Map([
    ["Node3D.set_position", 212294],
    ["Node3D.get_position", 212295],
    ["Node3D.set_rotation", 212296],
    ["Node3D.get_rotation", 212297],
    ["Node3D.set_scale", 212302],
    ["Node3D.get_scale", 212303],
    ["Node3D.set_global_position", 212313],
    ["Node3D.get_global_position", 212314],
    ["Node2D.set_position", 201990],
    ["Node2D.get_position", 201995],
    ["Node2D.set_scale", 201993],
    ["Node2D.get_scale", 201998],
    ["Node2D.set_global_position", 202006],
    ["Node2D.get_global_position", 202007],
    ["Control.set_position", 213799],
    ["Control.get_position", 213811],
    ["Control.set_scale", 213804],
    ["Control.get_scale", 213815],
    ["Control.set_global_position", 213801],
    ["Control.get_global_position", 213812],
    ["CharacterBody3D.set_velocity", 203052],
    ["CharacterBody3D.get_velocity", 203053],
  ]);

  const idsCandidates = [
    repoRoot ? path.join(repoRoot, "js-core/generated/godot.typed.ids.ts") : "",
    repoRoot ? path.join(repoRoot, "dist/js-core/generated/godot.typed.ids.js") : "",
    path.resolve(__dirname, "../../js-core/generated/godot.typed.ids.ts"),
    path.resolve(__dirname, "../../dist/js-core/generated/godot.typed.ids.js"),
    path.resolve(__dirname, "../../libs/godottsx/generated/godot.typed.ids.js"),
  ].filter(Boolean);

  for (const p of idsCandidates) {
    try {
      if (fs.existsSync(p)) {
        parseGodotTypedIdsText(fs.readFileSync(p, "utf8"), classIds, methodIds);
        break;
      }
    } catch {
      // 继续尝试候选路径
    }
  }

  const parentByClass = new Map();
  const readMethodsByClass = new Map();  // className -> Map<jsMethodName, { dim, vkind, declCid, mid }>
  const writeMethodsByClass = new Map(); // className -> Map<jsMethodName, { dim, vkind, declCid, mid }>
  const rawMethodsByClass = new Map();   // className -> Map<godotMethodName, { getKind, setKind, dim, declCid, mid }>
  const rawPropsByClass = new Map();     // className -> Array<{ jsPropName, vkind, dim, getter, setter }>
  const propsByClass = new Map();        // className -> Map<jsPropName, { dim, vkind, getDeclCid, getMid, setDeclCid, setMid }>
  const stringNameMethodsByClass = new Map(); // className -> Map<`${jsMethodName}:${snCount}`, { snCount, vfOp, retKind, declCid, mid }>
  const singletonClasses = new Set([
    "Input",
    "OS",
    "Engine",
    "Time",
    "ProjectSettings",
    "Performance",
    "ResourceLoader",
    "DisplayServer",
  ]);

  const ensureMap = (outer, key) => {
    let m = outer.get(key);
    if (!m) {
      m = new Map();
      outer.set(key, m);
    }
    return m;
  };

  const seedSubclasses = [
    ["VisualInstance3D", "Node3D"], ["GeometryInstance3D", "VisualInstance3D"], ["MeshInstance3D", "GeometryInstance3D"],
    ["MultiMeshInstance3D", "GeometryInstance3D"], ["SpriteBase3D", "GeometryInstance3D"], ["Sprite3D", "SpriteBase3D"],
    ["AnimatedSprite3D", "SpriteBase3D"], ["Label3D", "GeometryInstance3D"], ["Light3D", "VisualInstance3D"],
    ["DirectionalLight3D", "Light3D"], ["OmniLight3D", "Light3D"], ["SpotLight3D", "Light3D"], ["Camera3D", "Node3D"],
    ["CollisionObject3D", "Node3D"], ["PhysicsBody3D", "CollisionObject3D"], ["StaticBody3D", "PhysicsBody3D"],
    ["AnimatableBody3D", "StaticBody3D"], ["RigidBody3D", "PhysicsBody3D"], ["CharacterBody3D", "PhysicsBody3D"],
    ["VehicleBody3D", "RigidBody3D"], ["Area3D", "CollisionObject3D"], ["CollisionShape3D", "Node3D"],
    ["RayCast3D", "Node3D"], ["ShapeCast3D", "Node3D"], ["SpringArm3D", "Node3D"], ["Skeleton3D", "Node3D"],
    ["GPUParticles3D", "GeometryInstance3D"], ["CPUParticles3D", "GeometryInstance3D"], ["AudioStreamPlayer3D", "Node3D"],
    ["Marker3D", "Node3D"], ["Path3D", "Node3D"], ["PathFollow3D", "Node3D"], ["CSGShape3D", "GeometryInstance3D"],
    ["CSGBox3D", "CSGShape3D"], ["CSGSphere3D", "CSGShape3D"], ["CSGCylinder3D", "CSGShape3D"],
    ["Sprite2D", "Node2D"], ["AnimatedSprite2D", "Node2D"], ["MeshInstance2D", "Node2D"], ["MultiMeshInstance2D", "Node2D"],
    ["Polygon2D", "Node2D"], ["Line2D", "Node2D"], ["TileMapLayer", "Node2D"], ["Camera2D", "Node2D"],
    ["CollisionObject2D", "Node2D"], ["PhysicsBody2D", "CollisionObject2D"], ["StaticBody2D", "PhysicsBody2D"],
    ["AnimatableBody2D", "StaticBody2D"], ["RigidBody2D", "PhysicsBody2D"], ["CharacterBody2D", "PhysicsBody2D"],
    ["Area2D", "CollisionObject2D"], ["CollisionShape2D", "Node2D"], ["RayCast2D", "Node2D"], ["ShapeCast2D", "Node2D"],
    ["GPUParticles2D", "Node2D"], ["CPUParticles2D", "Node2D"], ["AudioStreamPlayer2D", "Node2D"], ["Marker2D", "Node2D"],
    ["Path2D", "Node2D"], ["PathFollow2D", "Node2D"], ["Skeleton2D", "Node2D"], ["Bone2D", "Node2D"],
    ["BaseButton", "Control"], ["Button", "BaseButton"], ["CheckBox", "Button"], ["CheckButton", "Button"],
    ["TextureButton", "BaseButton"], ["Label", "Control"], ["RichTextLabel", "Control"], ["Panel", "Control"],
    ["Container", "Control"], ["PanelContainer", "Container"], ["BoxContainer", "Container"],
    ["HBoxContainer", "BoxContainer"], ["VBoxContainer", "BoxContainer"], ["GridContainer", "Container"],
    ["MarginContainer", "Container"], ["CenterContainer", "Container"], ["ScrollContainer", "Container"],
    ["TextureRect", "Control"], ["ColorRect", "Control"], ["NinePatchRect", "Control"], ["LineEdit", "Control"],
    ["TextEdit", "Control"], ["Range", "Control"], ["ProgressBar", "Range"], ["Slider", "Range"],
    ["HSlider", "Slider"], ["VSlider", "Slider"],
  ];
  parentByClass.set("CanvasItem", "Node");
  parentByClass.set("Node3D", "Node");
  parentByClass.set("Node2D", "CanvasItem");
  parentByClass.set("Control", "CanvasItem");
  for (const [sub, base] of seedSubclasses) parentByClass.set(sub, base);

  const registerFallbackPropAndMethods = (clsName, vkind, propSnake, getSnake, setSnake) => {
    const meta = FAST_VALUE_TYPE_META[vkind];
    if (!meta) return;
    const dim = meta.dim;
    const declCid = classIds.get(clsName) || 0;
    const getMid = getSnake ? methodIds.get(`${clsName}.${getSnake}`) || 0 : 0;
    const setMid = setSnake ? methodIds.get(`${clsName}.${setSnake}`) || 0 : 0;
    if (!declCid) return;
    if (getMid) {
      ensureMap(readMethodsByClass, clsName).set(godotSnakeToJsCamel(getSnake), { dim, vkind, declCid, mid: getMid });
      ensureMap(rawMethodsByClass, clsName).set(getSnake, { getKind: vkind, setKind: "", dim, declCid, mid: getMid });
    }
    if (setMid) {
      ensureMap(writeMethodsByClass, clsName).set(godotSnakeToJsCamel(setSnake), { dim, vkind, declCid, mid: setMid });
      ensureMap(rawMethodsByClass, clsName).set(setSnake, { getKind: "", setKind: vkind, dim, declCid, mid: setMid });
    }
    if (propSnake && (getMid || setMid)) {
      ensureMap(propsByClass, clsName).set(godotSnakeToJsCamel(propSnake), {
        dim,
        vkind,
        getDeclCid: getMid ? declCid : 0,
        getMid,
        setDeclCid: setMid ? declCid : 0,
        setMid,
      });
    }
  };

  registerFallbackPropAndMethods("Node3D", "Vector3", "position", "get_position", "set_position");
  registerFallbackPropAndMethods("Node3D", "Vector3", "global_position", "get_global_position", "set_global_position");
  registerFallbackPropAndMethods("Node3D", "Vector3", "rotation", "get_rotation", "set_rotation");
  registerFallbackPropAndMethods("Node3D", "Vector3", "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("Node3D", "Quaternion", "quaternion", "get_quaternion", "set_quaternion");
  registerFallbackPropAndMethods("Node2D", "Vector2", "position", "get_position", "set_position");
  registerFallbackPropAndMethods("Node2D", "Vector2", "global_position", "get_global_position", "set_global_position");
  registerFallbackPropAndMethods("Node2D", "Vector2", "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("Control", "Vector2", "position", "get_position", "");
  registerFallbackPropAndMethods("Control", "Vector2", "global_position", "get_global_position", "");
  registerFallbackPropAndMethods("Control", "Vector2", "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("Control", "Rect2", "", "get_rect", "");
  registerFallbackPropAndMethods("CanvasItem", "Color", "modulate", "get_modulate", "set_modulate");
  registerFallbackPropAndMethods("CanvasItem", "Color", "self_modulate", "get_self_modulate", "set_self_modulate");
  registerFallbackPropAndMethods("ColorRect", "Color", "color", "get_color", "set_color");
  registerFallbackPropAndMethods("Light3D", "Color", "light_color", "get_color", "set_color");
  registerFallbackPropAndMethods("CharacterBody3D", "Vector3", "velocity", "get_velocity", "set_velocity");
  registerFallbackPropAndMethods(
    "VisualShaderNodeVec4Parameter",
    "Vector4",
    "default_value",
    "get_default_value",
    "set_default_value",
  );

  const classifyFastStringNameMethod = (args, returnType) => {
    if (!Array.isArray(args) || args.length === 0) return null;
    let leadingSn = 0;
    while (leadingSn < args.length && args[leadingSn] && args[leadingSn].type === "StringName") {
      leadingSn += 1;
    }
    if (leadingSn === 0) return null;
    const candidateCounts = [1, 2, 4].filter((c) => c <= leadingSn);
    const out = [];
    for (const snCount of candidateCounts) {
      // Required args must not exceed snCount
      let requiredOk = true;
      for (let i = snCount; i < args.length; i += 1) {
        const a = args[i];
        if (!a || a.defaultValue === null || a.defaultValue === undefined) {
          requiredOk = false;
          break;
        }
        if (a.type !== "bool" && a.type !== "int" && a.type !== "float") {
          requiredOk = false;
          break;
        }
      }
      if (!requiredOk || args.length - snCount > 3) continue;
      if (snCount === 1) {
        if (returnType === "bool") out.push({ snCount: 1, vfOp: "csn1_b", retKind: "bool" });
        else if (returnType === "int") out.push({ snCount: 1, vfOp: "csn1_i", retKind: "number" });
        else if (returnType === "float") out.push({ snCount: 1, vfOp: "csn1_f", retKind: "number" });
        else if (returnType === "void") out.push({ snCount: 1, vfOp: "csn1_v", retKind: "void" });
      } else if (snCount === 2 && returnType === "float") {
        out.push({ snCount: 2, vfOp: "csn2_f", retKind: "number" });
      } else if (snCount === 4 && returnType === "Vector2") {
        out.push({ snCount: 4, vfOp: "csn4_v2", retKind: "Vector2" });
      }
    }
    return out.length > 0 ? out : null;
  };

  const registerFallbackSnMethod = (clsName, snakeName, snCount, vfOp, retKind) => {
    const declCid = classIds.get(clsName) || 0;
    const mid = methodIds.get(`${clsName}.${snakeName}`) || 0;
    const jsName = godotSnakeToJsCamel(snakeName);
    if (!declCid || !mid || !jsName) return;
    ensureMap(stringNameMethodsByClass, clsName).set(`${jsName}:${snCount}`, {
      snCount,
      vfOp,
      retKind,
      declCid,
      mid,
    });
  };

  parentByClass.set("Node", "Object");
  parentByClass.set("Input", "Object");
  registerFallbackSnMethod("Input", "is_action_pressed", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Input", "is_action_just_pressed", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Input", "is_action_just_released", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Input", "get_action_strength", 1, "csn1_f", "number");
  registerFallbackSnMethod("Input", "get_action_raw_strength", 1, "csn1_f", "number");
  registerFallbackSnMethod("Input", "get_axis", 2, "csn2_f", "number");
  registerFallbackSnMethod("Input", "get_vector", 4, "csn4_v2", "Vector2");
  registerFallbackSnMethod("Input", "action_press", 1, "csn1_v", "void");
  registerFallbackSnMethod("Input", "action_release", 1, "csn1_v", "void");
  registerFallbackSnMethod("Node", "is_in_group", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Node", "add_to_group", 1, "csn1_v", "void");
  registerFallbackSnMethod("Node", "remove_from_group", 1, "csn1_v", "void");
  registerFallbackSnMethod("Object", "has_meta", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Object", "has_signal", 1, "csn1_b", "bool");
  registerFallbackSnMethod("Object", "has_method", 1, "csn1_b", "bool");

  // 若存在完整 API 注册表，自动覆盖扫描全量 1000+ Godot 类的所有非虚 Vector2/3/4、Color、Quaternion、Rect2 方法与属性
  const registryCandidates = [
    repoRoot ? path.join(repoRoot, ".generated/godot-full-api-registry/godot-full-api-registry.json") : "",
    path.resolve(__dirname, "../../.generated/godot-full-api-registry/godot-full-api-registry.json"),
  ].filter(Boolean);

  for (const regPath of registryCandidates) {
    try {
      if (!fs.existsSync(regPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(regPath, "utf8"));
      if (!parsed || !Array.isArray(parsed.classes)) continue;
      if (Array.isArray(parsed.singletons)) {
        for (const s of parsed.singletons) {
          if (s && s.name) singletonClasses.add(s.name);
          if (s && s.type) singletonClasses.add(s.type);
        }
      }

      for (const cls of parsed.classes) {
        if (!cls || !cls.name) continue;
        parentByClass.set(cls.name, cls.inherits || "");
        const declCid = classIds.get(cls.name) || 0;
        if (!declCid) continue;

        if (Array.isArray(cls.methods)) {
          for (const m of cls.methods) {
            if (!m || !m.name || m.isStatic || m.isVararg || m.isVirtual) continue;
            const jsName = godotSnakeToJsCamel(m.name);
            if (!jsName) continue;
            const mid = methodIds.get(`${cls.name}.${m.name}`) || 0;
            if (!mid) continue;
            const args = Array.isArray(m.arguments) ? m.arguments : [];
            const retMeta = FAST_VALUE_TYPE_META[m.returnType];
            if (args.length === 0 && retMeta) {
              ensureMap(readMethodsByClass, cls.name).set(jsName, {
                dim: retMeta.dim,
                vkind: retMeta.vkind,
                declCid,
                mid,
              });
              ensureMap(rawMethodsByClass, cls.name).set(m.name, {
                getKind: retMeta.vkind,
                setKind: "",
                dim: retMeta.dim,
                declCid,
                mid,
              });
            } else if (args.length === 1 && args[0] && args[0].defaultValue === null && m.returnType === "void") {
              const argMeta = FAST_VALUE_TYPE_META[args[0].type];
              if (argMeta) {
                ensureMap(writeMethodsByClass, cls.name).set(jsName, {
                  dim: argMeta.dim,
                  vkind: argMeta.vkind,
                  declCid,
                  mid,
                });
                ensureMap(rawMethodsByClass, cls.name).set(m.name, {
                  getKind: "",
                  setKind: argMeta.vkind,
                  dim: argMeta.dim,
                  declCid,
                  mid,
                });
              }
            }
            const snSpecs = classifyFastStringNameMethod(args, m.returnType);
            if (snSpecs) {
              const snMap = ensureMap(stringNameMethodsByClass, cls.name);
              for (const spec of snSpecs) {
                snMap.set(`${jsName}:${spec.snCount}`, {
                  snCount: spec.snCount,
                  vfOp: spec.vfOp,
                  retKind: spec.retKind,
                  declCid,
                  mid,
                });
              }
            }
          }
        }

        if (Array.isArray(cls.properties)) {
          const propList = [];
          for (const p of cls.properties) {
            if (!p || !p.name || p.index !== null) continue;
            const pMeta = FAST_VALUE_TYPE_META[p.type];
            if (!pMeta) continue;
            const jsPropName = godotSnakeToJsCamel(p.name);
            if (!jsPropName) continue;
            propList.push({
              jsPropName,
              vkind: pMeta.vkind,
              dim: pMeta.dim,
              getter: p.getter || "",
              setter: p.setter || "",
            });
          }
          if (propList.length > 0) rawPropsByClass.set(cls.name, propList);
        }
      }

      const findRawMethodInChain = (startCls, godotMethodName) => {
        let cur = startCls;
        let guard = 0;
        while (cur && guard++ < 32) {
          const mm = rawMethodsByClass.get(cur);
          if (mm && mm.has(godotMethodName)) return mm.get(godotMethodName);
          cur = parentByClass.get(cur) || "";
        }
        return null;
      };

      for (const [clsName, propList] of rawPropsByClass.entries()) {
        const pm = ensureMap(propsByClass, clsName);
        for (const p of propList) {
          const gm = p.getter ? findRawMethodInChain(clsName, p.getter) : null;
          const sm = p.setter ? findRawMethodInChain(clsName, p.setter) : null;
          const getOk = gm && gm.getKind === p.vkind;
          const setOk = sm && sm.setKind === p.vkind;
          if (getOk || setOk) {
            pm.set(p.jsPropName, {
              dim: p.dim,
              vkind: p.vkind,
              getDeclCid: getOk ? gm.declCid : 0,
              getMid: getOk ? gm.mid : 0,
              setDeclCid: setOk ? sm.declCid : 0,
              setMid: setOk ? sm.mid : 0,
            });
          }
        }
      }
      break;
    } catch {
      // 使用默认表
    }
  }

  function lookupInHierarchy(mapByClass, startClass, memberName) {
    let cur = startClass;
    let guard = 0;
    while (cur && guard++ < 32) {
      const m = mapByClass.get(cur);
      if (m && m.has(memberName)) return m.get(memberName);
      cur = parentByClass.get(cur) || "";
    }
    return null;
  }

  const UNTYPED_3D_TRANSFORM_METHODS = new Set([
    "getPosition",
    "setPosition",
    "getGlobalPosition",
    "setGlobalPosition",
    "getRotation",
    "setRotation",
    "getScale",
    "setScale",
  ]);

  cachedFastVectorRegistry = Object.freeze({
    isKnownGodotClass(className) {
      return Boolean(className && (parentByClass.has(className) || classIds.has(className)));
    },
    isSingletonClass(className) {
      return Boolean(className && singletonClasses.has(className));
    },
    resolveStringNameMethod(className, jsMethodName, suppliedSnCount) {
      if (!className || !jsMethodName) return null;
      return lookupInHierarchy(stringNameMethodsByClass, className, `${jsMethodName}:${suppliedSnCount}`);
    },
    resolveReadMethod(className, jsMethodName, hintDim, hintVkind) {
      const targetCls =
        className ||
        ((hintDim === 3 || hintVkind === "Vector3") && UNTYPED_3D_TRANSFORM_METHODS.has(jsMethodName) ? "Node3D" : "");
      if (!targetCls) return null;
      const entry = lookupInHierarchy(readMethodsByClass, targetCls, jsMethodName);
      if (!entry) return null;
      if (hintDim && entry.dim !== hintDim) return null;
      if (hintVkind && entry.vkind !== hintVkind) return null;
      return {
        dim: entry.dim,
        vkind: entry.vkind,
        vfOp: FAST_VALUE_TYPE_META[entry.vkind].vfGet,
        declCid: entry.declCid,
        mid: entry.mid,
      };
    },
    resolveReadProperty(className, jsPropName) {
      if (!className) return null;
      const entry = lookupInHierarchy(propsByClass, className, jsPropName);
      if (!entry || !entry.getDeclCid || !entry.getMid) return null;
      return {
        dim: entry.dim,
        vkind: entry.vkind,
        vfOp: FAST_VALUE_TYPE_META[entry.vkind].vfGet,
        declCid: entry.getDeclCid,
        mid: entry.getMid,
      };
    },
    peekWriteMethodDim(className, jsMethodName) {
      if (!className) return 0;
      const entry = lookupInHierarchy(writeMethodsByClass, className, jsMethodName);
      return entry ? entry.dim : 0;
    },
    peekWriteMethodKind(className, jsMethodName) {
      if (!className) return "";
      const entry = lookupInHierarchy(writeMethodsByClass, className, jsMethodName);
      return entry ? entry.vkind : "";
    },
    resolveWriteMethod(className, jsMethodName, dim, vkind) {
      const targetCls =
        className ||
        ((dim === 3 || vkind === "Vector3") && UNTYPED_3D_TRANSFORM_METHODS.has(jsMethodName) ? "Node3D" : "");
      if (!targetCls) return null;
      const entry = lookupInHierarchy(writeMethodsByClass, targetCls, jsMethodName);
      if (!entry || entry.dim !== dim) return null;
      if (vkind && entry.vkind !== vkind) return null;
      return {
        dim: entry.dim,
        vkind: entry.vkind,
        vfOp: FAST_VALUE_TYPE_META[entry.vkind].vfSet,
        declCid: entry.declCid,
        mid: entry.mid,
      };
    },
    resolveWriteProperty(className, jsPropName) {
      if (!className) return null;
      const entry = lookupInHierarchy(propsByClass, className, jsPropName);
      if (!entry || !entry.setDeclCid || !entry.setMid) return null;
      return {
        dim: entry.dim,
        vkind: entry.vkind,
        vfOp: FAST_VALUE_TYPE_META[entry.vkind].vfSet,
        declCid: entry.setDeclCid,
        mid: entry.setMid,
      };
    },
  });

  return cachedFastVectorRegistry;
}

/**
 * 编译期值类型标量替换（SROA）、类私有向量/颜色成员字段拆解、V8 Fast API 逃逸安全跨界直传与 `defineStruct` 游标静默内联器。
 */
function scalarizeTsVectorSource({
  ts: explicitTs,
  repoRoot,
  sourceText,
  fileName = "module.ts",
  isJavaScript = false,
  pureMathOnly = false,
  allowFastVecIo = true,
}) {
  const src = String(sourceText || "");
  const hasVecKeyword =
    src.includes("Vector2") ||
    src.includes("Vector3") ||
    src.includes("Vector4") ||
    src.includes("Color") ||
    src.includes("Quaternion") ||
    src.includes("Rect2");
  const hasHostCandidate =
    !pureMathOnly &&
    (src.includes("defineStruct") ||
      src.includes(".cursor(") ||
      src.includes("GodotBehaviour") ||
      src.includes("gdclass") ||
      src.includes("Position") ||
      src.includes("Rotation") ||
      src.includes("Quaternion") ||
      src.includes("Modulate") ||
      src.includes("Color") ||
      src.includes("Rect") ||
      src.includes("Scale") ||
      src.includes("Velocity") ||
      src.includes(".position") ||
      src.includes(".globalPosition") ||
      src.includes(".rotation") ||
      src.includes(".quaternion") ||
      src.includes(".modulate") ||
      src.includes(".selfModulate") ||
      src.includes(".color") ||
      src.includes(".lightColor") ||
      src.includes(".scale") ||
      src.includes(".velocity") ||
      (allowFastVecIo && /["'][^"'\r\n]{1,128}["']\s*(?:,|\))/.test(src)));
  if (!hasVecKeyword && !hasHostCandidate) {
    return { code: src, transformed: false, scalarizedCount: 0, inlinedCursorCount: 0 };
  }

  const ts = explicitTs || loadTypeScript(repoRoot);
  const f = ts.factory;
  const scriptKind = isJavaScript ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  let sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.ES2022, true, scriptKind);

  // 第一阶段：编译期逃逸安全 defineStruct 游标静默内联（保持严格 double 中间精度）
  let inlinedCursorCount = 0;
  if (!pureMathOnly && (src.includes("defineStruct") || src.includes(".cursor("))) {
    const structPass = inlineStructCursorsInSourceFile({ ts, sf, fileName, isJavaScript });
    if (structPass.inlinedCount > 0) {
      inlinedCursorCount = structPass.inlinedCount;
      const midPrinter = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
      const midText = midPrinter.printFile(structPass.sf);
      sf = ts.createSourceFile(fileName, midText, ts.ScriptTarget.ES2022, true, scriptKind);
    }
  }

  const vecReg = !pureMathOnly && allowFastVecIo ? getGodotFastVectorRegistry(repoRoot) : null;

  // 第一阶段 B：类 private Vector2/Vector3/Vector4/Color/Quaternion/Rect2 成员字段零逃逸标量拆解
  let privateFieldScalarizedCount = 0;
  if (!pureMathOnly && !isJavaScript && hasVecKeyword && src.includes("private ")) {
    const privPass = inlinePrivateClassValueFields({ ts, sf, vecReg, isJavaScript });
    if (privPass.scalarizedFieldCount > 0) {
      privateFieldScalarizedCount = privPass.scalarizedFieldCount;
      const midPrinter = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
      const midText = midPrinter.printFile(privPass.sf);
      sf = ts.createSourceFile(fileName, midText, ts.ScriptTarget.ES2022, true, scriptKind);
    }
  }

  let tempIdCounter = 0;
  let scalarizedCount = privateFieldScalarizedCount;
  let usedFastVecIo = false;
  const internedStringNames = new Map();

  function internStringNameLiteral(litText) {
    let varName = internedStringNames.get(litText);
    if (!varName) {
      varName = `_jbsn_${internedStringNames.size}`;
      internedStringNames.set(litText, varName);
    }
    usedFastVecIo = true;
    return f.createIdentifier(varName);
  }

  function isSimpleIdOrThisProp(expr) {
    const u = unwrapParens(expr);
    if (!u) return false;
    if (u.kind === ts.SyntaxKind.ThisKeyword || ts.isIdentifier(u)) return true;
    if (ts.isPropertyAccessExpression(u) && u.expression.kind === ts.SyntaxKind.ThisKeyword) return true;
    return false;
  }

  function resolveSingletonClassFromExpr(recvExpr, env, nodeEnv) {
    if (!vecReg || !recvExpr) return null;
    const u = unwrapParens(recvExpr);
    if (ts.isIdentifier(u)) {
      if ((env && env.has(u.text)) || (nodeEnv && nodeEnv.has(u.text))) return null;
      return vecReg.isSingletonClass(u.text) ? u.text : null;
    }
    if (ts.isPropertyAccessExpression(u) && ts.isIdentifier(u.expression)) {
      const ns = u.expression.text;
      // 跳过 this.CS.Input / context.CS.Input（GodotInputFacade 并非原生 Input 单例）
      if (ns === "CS") return null;
      return vecReg.isSingletonClass(u.name.text) ? u.name.text : null;
    }
    return null;
  }

  function matchFastStringNameCall(callNode, env, nodeEnv) {
    if (pureMathOnly || !allowFastVecIo || !vecReg) return null;
    const u = unwrapParens(callNode);
    if (!u || !ts.isCallExpression(u) || !ts.isPropertyAccessExpression(u.expression)) return null;
    const args = u.arguments;
    if (args.length !== 1 && args.length !== 2 && args.length !== 4) return null;
    const literals = [];
    for (const a of args) {
      if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) {
        if (a.text.length > 256) return null;
        literals.push(a.text);
      } else {
        return null;
      }
    }
    const mname = u.expression.name.text;
    const recvExpr = u.expression.expression;
    const singletonCls = resolveSingletonClassFromExpr(recvExpr, env, nodeEnv);
    if (singletonCls) {
      const spec = vecReg.resolveStringNameMethod(singletonCls, mname, literals.length);
      if (!spec) return null;
      return {
        isSingleton: true,
        recvExpr,
        methodName: mname,
        literals,
        ...spec,
      };
    }
    const instCls = resolveNodeExprKind(recvExpr, nodeEnv);
    if (!instCls || instCls === NON_GODOT_TYPE) return null;
    const spec = vecReg.resolveStringNameMethod(instCls, mname, literals.length);
    if (!spec) return null;
    return {
      isSingleton: false,
      recvExpr,
      methodName: mname,
      literals,
      ...spec,
    };
  }

  // 检测当前模块内可用的各值类型构造器表达式（供跨界写回退分支构造兜底实例）
  const defaultCtorFactories = new Map();
  function detectModuleVectorConstructors() {
    function scan(n) {
      if (!n) return;
      if (ts.isImportSpecifier(n)) {
        const orig = n.propertyName ? n.propertyName.text : n.name.text;
        const local = n.name.text;
        if (FAST_VALUE_TYPE_META[orig] && !defaultCtorFactories.has(orig)) {
          defaultCtorFactories.set(orig, () => f.createIdentifier(local));
        }
      }
      const m = matchVectorCtorExpr(n);
      if (m && !defaultCtorFactories.has(m.vkind)) {
        defaultCtorFactories.set(m.vkind, m.ctorFactory);
      }
      ts.forEachChild(n, scan);
    }
    scan(sf);
  }

  function classifyNodeClassName(typeName) {
    if (!vecReg || !typeName) return null;
    return vecReg.isKnownGodotClass(typeName) ? typeName : null;
  }

  function extractTypeNodeClassName(typeNode) {
    if (!typeNode) return "";
    if (ts.isTypeReferenceNode(typeNode)) {
      if (ts.isIdentifier(typeNode.typeName)) return typeNode.typeName.text;
      if (ts.isQualifiedName(typeNode.typeName)) return typeNode.typeName.right.text;
    }
    return "";
  }

  const NON_GODOT_TYPE = "__non_godot__";

  function classifyTypeNodeAsNodeKind(typeNode) {
    if (!typeNode) return null;
    if (typeNode.kind === ts.SyntaxKind.AnyKeyword || typeNode.kind === ts.SyntaxKind.UnknownKeyword) {
      return null;
    }
    if (ts.isParenthesizedTypeNode && ts.isParenthesizedTypeNode(typeNode)) {
      return classifyTypeNodeAsNodeKind(typeNode.type);
    }
    if (ts.isUnionTypeNode(typeNode)) {
      const nonNull = typeNode.types.filter(
        (t) =>
          t.kind !== ts.SyntaxKind.NullKeyword &&
          t.kind !== ts.SyntaxKind.UndefinedKeyword &&
          !(ts.isLiteralTypeNode && ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword),
      );
      if (nonNull.length === 1) return classifyTypeNodeAsNodeKind(nonNull[0]);
      return null;
    }
    const tn = extractTypeNodeClassName(typeNode);
    if (!tn) return NON_GODOT_TYPE;
    if (tn === "GodotBehaviour" && ts.isTypeReferenceNode(typeNode) && typeNode.typeArguments && typeNode.typeArguments.length === 1) {
      return classifyTypeNodeAsNodeKind(typeNode.typeArguments[0]);
    }
    return classifyNodeClassName(tn) || NON_GODOT_TYPE;
  }

  function resolveNodeExprKind(expr, nodeEnv) {
    if (pureMathOnly || !expr || !nodeEnv) return null;
    const u = unwrapParens(expr);
    if (!u) return null;
    if (u.kind === ts.SyntaxKind.ThisKeyword) {
      return nodeEnv.get("this") || null;
    }
    if (ts.isIdentifier(u)) {
      return nodeEnv.get(u.text) || null;
    }
    if (ts.isPropertyAccessExpression(u) && u.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return nodeEnv.get(`this.${u.name.text}`) || null;
    }
    if (ts.isNewExpression(u) && ts.isIdentifier(u.expression)) {
      return classifyNodeClassName(u.expression.text);
    }
    if (ts.isNewExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      return classifyNodeClassName(u.expression.name.text);
    }
    return null;
  }

  function freshTempName(prefix = "_jbt") {
    return `${prefix}${tempIdCounter++}`;
  }

  function numLit(n) {
    if (Object.is(n, -0)) {
      return f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(0));
    }
    if (n < 0) {
      return f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(Math.abs(n)));
    }
    return f.createNumericLiteral(n);
  }

  function mathCall(methodName, args) {
    return f.createCallExpression(
      f.createPropertyAccessExpression(f.createIdentifier("Math"), methodName),
      undefined,
      args,
    );
  }

  function bin(lhs, token, rhs) {
    return f.createParenthesizedExpression(f.createBinaryExpression(lhs, token, rhs));
  }

  function isTrivialPureAtom(expr) {
    const unwrapped = unwrapParens(expr);
    if (ts.isNumericLiteral(unwrapped)) return true;
    if (
      ts.isPrefixUnaryExpression(unwrapped) &&
      (unwrapped.operator === ts.SyntaxKind.MinusToken || unwrapped.operator === ts.SyntaxKind.PlusToken) &&
      ts.isNumericLiteral(unwrapped.operand)
    ) {
      return true;
    }
    if (ts.isIdentifier(unwrapped) && unwrapped.text.startsWith("_jb")) {
      return true;
    }
    return false;
  }

  function unwrapParens(node) {
    let cur = node;
    while (cur && ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
    }
    return cur;
  }

  function matchVectorCtorExpr(expr) {
    const u = unwrapParens(expr);
    if (!u) return null;
    if (ts.isIdentifier(u) && FAST_VALUE_TYPE_META[u.text]) {
      const meta = FAST_VALUE_TYPE_META[u.text];
      return {
        dim: meta.dim,
        vkind: meta.vkind,
        ctorFactory: () => f.createIdentifier(meta.vkind),
      };
    }
    if (ts.isPropertyAccessExpression(u) && ts.isIdentifier(u.expression) && FAST_VALUE_TYPE_META[u.name.text]) {
      const ns = u.expression.text;
      const meta = FAST_VALUE_TYPE_META[u.name.text];
      return {
        dim: meta.dim,
        vkind: meta.vkind,
        ctorFactory: () => f.createPropertyAccessExpression(f.createIdentifier(ns), meta.vkind),
      };
    }
    return null;
  }

  detectModuleVectorConstructors();

  function vkindFromHint(hintDim, hintVkind) {
    if (hintVkind) return hintVkind;
    if (hintDim === 2) return "Vector2";
    if (hintDim === 3) return "Vector3";
    return "";
  }

  function fallbackCtorFactoryForKind(vkind) {
    return defaultCtorFactories.get(vkind) || null;
  }

  function canMaterializeFallbackForKind(vkind, ctorFactory) {
    const mainCtor = ctorFactory || fallbackCtorFactoryForKind(vkind);
    if (!mainCtor) return false;
    if (vkind === "Rect2") {
      return Boolean(fallbackCtorFactoryForKind("Vector2"));
    }
    return true;
  }

  function buildMaterializedValueInstance(vkind, ctorFactory, compExprs) {
    const mainCtor = ctorFactory || fallbackCtorFactoryForKind(vkind) || (() => f.createIdentifier(vkind));
    if (vkind === "Rect2") {
      const vec2Ctor = fallbackCtorFactoryForKind("Vector2") || (() => f.createIdentifier("Vector2"));
      return f.createNewExpression(mainCtor(), undefined, [
        f.createNewExpression(vec2Ctor(), undefined, [compExprs[0], compExprs[1]]),
        f.createNewExpression(vec2Ctor(), undefined, [compExprs[2], compExprs[3]]),
      ]);
    }
    return f.createNewExpression(mainCtor(), undefined, compExprs);
  }

  function matchNodeVecReadSpec(expr, nodeEnv, hintDim, hintVkind) {
    if (pureMathOnly || !vecReg) return null;
    const u = unwrapParens(expr);
    if (!u) return null;
    const effHintKind = vkindFromHint(hintDim, hintVkind);

    if (
      ts.isCallExpression(u) &&
      u.arguments.length === 0 &&
      ts.isPropertyAccessExpression(u.expression)
    ) {
      const mName = u.expression.name.text;
      const recvExpr = u.expression.expression;
      const nClass = resolveNodeExprKind(recvExpr, nodeEnv);
      if (nClass === NON_GODOT_TYPE) return null;
      const resolved = vecReg.resolveReadMethod(nClass, mName, hintDim, effHintKind);
      if (!resolved) return null;
      return {
        dim: resolved.dim,
        vkind: resolved.vkind,
        vfOp: resolved.vfOp,
        declCid: resolved.declCid,
        mid: resolved.mid,
        recvExpr,
        memberName: mName,
        isProperty: false,
        ctorFactory: fallbackCtorFactoryForKind(resolved.vkind),
      };
    }

    if (ts.isPropertyAccessExpression(u)) {
      const pName = u.name.text;
      const recvExpr = u.expression;
      const nClass = resolveNodeExprKind(recvExpr, nodeEnv);
      if (!nClass || nClass === NON_GODOT_TYPE) return null;
      const resolved = vecReg.resolveReadProperty(nClass, pName);
      if (!resolved) return null;
      if (hintDim && resolved.dim !== hintDim) return null;
      if (effHintKind && resolved.vkind !== effHintKind) return null;
      return {
        dim: resolved.dim,
        vkind: resolved.vkind,
        vfOp: resolved.vfOp,
        declCid: resolved.declCid,
        mid: resolved.mid,
        recvExpr,
        memberName: pName,
        isProperty: true,
        ctorFactory: fallbackCtorFactoryForKind(resolved.vkind),
      };
    }

    return null;
  }

  function extractHintFromTypeNode(typeNode) {
    if (typeNode && ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
      const meta = FAST_VALUE_TYPE_META[typeNode.typeName.text];
      if (meta) return { dim: meta.dim, vkind: meta.vkind };
    }
    return { dim: 0, vkind: "" };
  }

  function probeVecExprDimension(expr, envMap, nodeEnv, hintDim = 0, hintVkind = "") {
    const u = unwrapParens(expr);
    if (!u) return null;
    const effHintKind = vkindFromHint(hintDim, hintVkind);

    if (ts.isIdentifier(u)) {
      const bound = envMap.get(u.text);
      if (!bound) return null;
      if (effHintKind && bound.vkind !== effHintKind) return null;
      return { dim: bound.dim, vkind: bound.vkind, ctorFactory: bound.ctorFactory, isBareNodeRead: false };
    }

    if (ts.isNewExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (!m) return null;
      if (effHintKind && m.vkind !== effHintKind) return null;
      const args = u.arguments || [];
      if (args.some((a) => ts.isSpreadElement(a))) return null;
      const argc = args.length;
      if (m.vkind === "Rect2") {
        if (argc === 0) return { dim: 4, vkind: "Rect2", ctorFactory: m.ctorFactory, isBareNodeRead: false };
        if (argc === 2) {
          const p0 = probeVecExprDimension(args[0], envMap, nodeEnv, 2, "Vector2");
          const p1 = probeVecExprDimension(args[1], envMap, nodeEnv, 2, "Vector2");
          if (p0 && p1 && p0.vkind === "Vector2" && p1.vkind === "Vector2") {
            return { dim: 4, vkind: "Rect2", ctorFactory: m.ctorFactory, isBareNodeRead: false };
          }
        }
        return null;
      }
      if (m.vkind === "Color") {
        if (argc === 0 || argc === 3 || argc === 4) {
          return { dim: 4, vkind: "Color", ctorFactory: m.ctorFactory, isBareNodeRead: false };
        }
        return null;
      }
      if (argc !== 0 && argc !== m.dim) return null;
      return { dim: m.dim, vkind: m.vkind, ctorFactory: m.ctorFactory, isBareNodeRead: false };
    }

    if (ts.isPropertyAccessExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (m) {
        const meta = FAST_VALUE_TYPE_META[m.vkind];
        const cname = u.name.text;
        if (meta.constants && Object.prototype.hasOwnProperty.call(meta.constants, cname)) {
          if (effHintKind && m.vkind !== effHintKind) return null;
          return { dim: m.dim, vkind: m.vkind, ctorFactory: m.ctorFactory, isBareNodeRead: false };
        }
      }
      if ((u.name.text === "position" || u.name.text === "size") && (!effHintKind || effHintKind === "Vector2")) {
        const rectInfo = probeVecExprDimension(u.expression, envMap, nodeEnv, 4, "Rect2");
        if (rectInfo && rectInfo.vkind === "Rect2") {
          return {
            dim: 2,
            vkind: "Vector2",
            ctorFactory: fallbackCtorFactoryForKind("Vector2"),
            isBareNodeRead: false,
          };
        }
      }
      const propRead = matchNodeVecReadSpec(u, nodeEnv, hintDim, effHintKind);
      if (propRead) {
        return { dim: propRead.dim, vkind: propRead.vkind, ctorFactory: propRead.ctorFactory, isBareNodeRead: true };
      }
      return null;
    }

    if (ts.isCallExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      if (u.arguments.some((a) => ts.isSpreadElement(a))) return null;
      const directNodeRead = matchNodeVecReadSpec(u, nodeEnv, hintDim, effHintKind);
      if (directNodeRead) {
        return {
          dim: directNodeRead.dim,
          vkind: directNodeRead.vkind,
          ctorFactory: directNodeRead.ctorFactory,
          isBareNodeRead: true,
        };
      }
      const snVecRead = matchFastStringNameCall(u, envMap, nodeEnv);
      if (snVecRead && snVecRead.retKind === "Vector2" && (!effHintKind || effHintKind === "Vector2")) {
        return {
          dim: 2,
          vkind: "Vector2",
          ctorFactory: fallbackCtorFactoryForKind("Vector2"),
          isBareNodeRead: true,
        };
      }

      const mname = u.expression.name.text;
      const args = u.arguments;

      // Rect2.getCenter() -> Vector2
      if (mname === "getCenter" && args.length === 0 && (!effHintKind || effHintKind === "Vector2")) {
        const rectRecv = probeVecExprDimension(u.expression.expression, envMap, nodeEnv, 4, "Rect2");
        if (rectRecv && rectRecv.vkind === "Rect2") {
          return {
            dim: 2,
            vkind: "Vector2",
            ctorFactory: fallbackCtorFactoryForKind("Vector2"),
            isBareNodeRead: false,
          };
        }
      }

      let argHintDim = hintDim;
      let argHintKind = effHintKind;
      if (
        (mname === "add" || mname === "sub" || mname === "min" || mname === "max" || mname === "lerp" || mname === "slerp" || mname === "cross") &&
        args.length >= 1
      ) {
        const argInfo = probeVecExprDimension(args[0], envMap, nodeEnv, 0, "");
        if (argInfo) {
          argHintDim = argInfo.dim;
          argHintKind = argInfo.vkind;
        }
      }

      const recvInfo = probeVecExprDimension(u.expression.expression, envMap, nodeEnv, argHintDim, argHintKind);
      if (!recvInfo) return null;
      if (effHintKind && recvInfo.vkind !== effHintKind) return null;
      const vk = recvInfo.vkind;
      const outInfo = { dim: recvInfo.dim, vkind: vk, ctorFactory: recvInfo.ctorFactory, isBareNodeRead: false };

      if (vk === "Vector2" || vk === "Vector3" || vk === "Vector4") {
        if (mname === "abs" || mname === "floor" || mname === "ceil" || mname === "round" || mname === "normalized" || mname === "neg") {
          return args.length === 0 ? outInfo : null;
        }
        if (mname === "scale" || mname === "minf" || mname === "maxf") {
          return args.length === 1 && !probeVecExprDimension(args[0], envMap, nodeEnv, 0, "") ? outInfo : null;
        }
        if (mname === "clampf") {
          return args.length === 2 ? outInfo : null;
        }
        if (mname === "min" || mname === "max" || mname === "add" || mname === "sub") {
          if (args.length !== 1) return null;
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim, vk);
          return r && r.vkind === vk ? outInfo : null;
        }
        if (mname === "mul" || mname === "div") {
          if (args.length !== 1) return null;
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim, vk);
          if (r && r.vkind !== vk) return null;
          return outInfo;
        }
        if (mname === "lerp") {
          if (args.length !== 2) return null;
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim, vk);
          return r && r.vkind === vk ? outInfo : null;
        }
        if (mname === "clamp") {
          if (args.length !== 2) return null;
          const lo = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim, vk);
          const hi = probeVecExprDimension(args[1], envMap, nodeEnv, recvInfo.dim, vk);
          return lo && hi && lo.vkind === vk && hi.vkind === vk ? outInfo : null;
        }
        if (mname === "cross" && vk === "Vector3") {
          if (args.length !== 1) return null;
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 3, "Vector3");
          return r && r.vkind === "Vector3" ? outInfo : null;
        }
      } else if (vk === "Color") {
        if ((mname === "inverted" || mname === "neg") && args.length === 0) return outInfo;
        if ((mname === "lightened" || mname === "darkened") && args.length === 1) return outInfo;
        if (mname === "scale" && args.length === 1 && !probeVecExprDimension(args[0], envMap, nodeEnv, 0, "")) return outInfo;
        if ((mname === "add" || mname === "sub") && args.length === 1) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Color");
          return r && r.vkind === "Color" ? outInfo : null;
        }
        if ((mname === "mul" || mname === "div") && args.length === 1) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Color");
          if (r && r.vkind !== "Color") return null;
          return outInfo;
        }
        if (mname === "lerp" && args.length === 2) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Color");
          return r && r.vkind === "Color" ? outInfo : null;
        }
        if (mname === "clamp") {
          if (args.length === 0) return outInfo;
          if (args.length === 2) {
            const lo = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Color");
            const hi = probeVecExprDimension(args[1], envMap, nodeEnv, 4, "Color");
            return lo && hi && lo.vkind === "Color" && hi.vkind === "Color" ? outInfo : null;
          }
        }
      } else if (vk === "Quaternion") {
        if ((mname === "normalized" || mname === "inverse" || mname === "neg") && args.length === 0) return outInfo;
        if ((mname === "scale" || mname === "div") && args.length === 1 && !probeVecExprDimension(args[0], envMap, nodeEnv, 0, "")) return outInfo;
        if ((mname === "add" || mname === "sub") && args.length === 1) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Quaternion");
          return r && r.vkind === "Quaternion" ? outInfo : null;
        }
        if (mname === "mul" && args.length === 1) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Quaternion");
          if (r && r.vkind !== "Quaternion") return null;
          return outInfo;
        }
        if (mname === "slerp" && args.length === 2) {
          const r = probeVecExprDimension(args[0], envMap, nodeEnv, 4, "Quaternion");
          return r && r.vkind === "Quaternion" ? outInfo : null;
        }
      } else if (vk === "Rect2") {
        if (mname === "abs" && args.length === 0) return outInfo;
        if (mname === "grow" && args.length === 1) return outInfo;
      }
    }

    return null;
  }

  // 局部变量逃逸与可变性静态分析（若变量发生任何逃逸，立刻返回 false 保持真实对象语义）
  function canScalarizeLocalVariable(varName, isLet, expectedDim, expectedVkind, followingStmts, baseEnv, nodeEnv, requireNonEscaping) {
    let safe = true;
    const rootTrialEnv = new Map(baseEnv);
    rootTrialEnv.set(varName, {
      dim: expectedDim,
      vkind: expectedVkind,
      ctorFactory: fallbackCtorFactoryForKind(expectedVkind),
    });

    function registerStmtDeclarationsInEnv(st, targetEnv) {
      if (!ts.isVariableStatement(st)) return false;
      let shadowsTarget = false;
      for (const decl of st.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        if (decl.name.text === varName) {
          shadowsTarget = true;
          continue;
        }
        const declHint = extractHintFromTypeNode(decl.type);
        if (decl.initializer) {
          const info = probeVecExprDimension(decl.initializer, targetEnv, nodeEnv, declHint.dim, declHint.vkind);
          if (info) {
            targetEnv.set(decl.name.text, { dim: info.dim, vkind: info.vkind, ctorFactory: info.ctorFactory });
            continue;
          }
        }
        if (declHint.vkind) {
          targetEnv.set(decl.name.text, {
            dim: declHint.dim,
            vkind: declHint.vkind,
            ctorFactory: fallbackCtorFactoryForKind(declHint.vkind),
          });
        }
      }
      return shadowsTarget;
    }

    function scan(node, shadowed, scopeEnv) {
      if (!safe || !node) return;

      if (ts.isBlock(node)) {
        let localShadow = shadowed;
        const innerEnv = new Map(scopeEnv);
        for (const st of node.statements) {
          scan(st, localShadow, innerEnv);
          if (!safe) return;
          if (registerStmtDeclarationsInEnv(st, innerEnv)) {
            localShadow = true;
          }
        }
        return;
      }

      if (
        (ts.isFunctionDeclaration(node) ||
          ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node) ||
          ts.isMethodDeclaration(node)) &&
        node.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === varName)
      ) {
        return;
      }

      if (shadowed) return;

      if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
        if (ts.isIdentifier(node.operand) && node.operand.text === varName) {
          safe = false;
          return;
        }
      }
      if (ts.isTypeOfExpression(node) || ts.isDeleteExpression(node)) {
        if (ts.isIdentifier(unwrapParens(node.expression)) && unwrapParens(node.expression).text === varName) {
          safe = false;
          return;
        }
      }

      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        if (
          op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          op === ts.SyntaxKind.EqualsEqualsToken ||
          op === ts.SyntaxKind.ExclamationEqualsToken ||
          op === ts.SyntaxKind.InstanceOfKeyword ||
          op === ts.SyntaxKind.InKeyword
        ) {
          const l = unwrapParens(node.left);
          const r = unwrapParens(node.right);
          if ((ts.isIdentifier(l) && l.text === varName) || (ts.isIdentifier(r) && r.text === varName)) {
            safe = false;
            return;
          }
        }

        if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) {
          const l = unwrapParens(node.left);
          if (ts.isPropertyAccessExpression(l) && ts.isIdentifier(unwrapParens(l.expression)) && unwrapParens(l.expression).text === varName) {
            safe = false;
            return;
          }
          if (ts.isIdentifier(l) && l.text === varName) {
            if (!isLet || op !== ts.SyntaxKind.EqualsToken || !node.parent || !ts.isExpressionStatement(node.parent)) {
              safe = false;
              return;
            }
            const rhsInfo = probeVecExprDimension(node.right, scopeEnv, nodeEnv, expectedDim, expectedVkind);
            if (!rhsInfo || rhsInfo.vkind !== expectedVkind) {
              safe = false;
              return;
            }
            scan(node.right, shadowed, scopeEnv);
            return;
          }
        }
      }

      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(unwrapParens(node.expression)) && unwrapParens(node.expression).text === varName) {
        const prop = node.name.text;
        const allowedProps = FAST_VALUE_TYPE_META[expectedVkind].props;
        if (allowedProps.includes(prop)) {
          if (expectedVkind === "Rect2") {
            const gp = node.parent;
            if (!gp || !ts.isPropertyAccessExpression(gp) || gp.expression !== node) {
              if (!canMaterializeFallbackForKind("Vector2", null)) {
                safe = false;
              }
            }
          }
          return;
        }
        if (node.parent && ts.isCallExpression(node.parent) && node.parent.expression === node) {
          for (const arg of node.parent.arguments) {
            scan(arg, shadowed, scopeEnv);
          }
          return;
        }
        safe = false;
        return;
      }

      if (requireNonEscaping && ts.isIdentifier(node) && node.text === varName) {
        const p = node.parent;
        const isPropRecv = p && ts.isPropertyAccessExpression(p) && p.expression === node;
        let isConsumedByVecOp = false;
        if (p && ts.isCallExpression(p) && p.arguments.includes(node) && ts.isPropertyAccessExpression(p.expression)) {
          const calleeProp = p.expression.name.text;
          const recvProbe = probeVecExprDimension(p.expression.expression, scopeEnv, nodeEnv, 0, "");
          if (recvProbe && (recvProbe.vkind === expectedVkind || (recvProbe.vkind === "Rect2" && expectedVkind === "Vector2" && calleeProp === "hasPoint"))) {
            isConsumedByVecOp = true;
          } else if (
            !pureMathOnly &&
            vecReg &&
            p.arguments.length === 1 &&
            p.parent &&
            ts.isExpressionStatement(p.parent) &&
            canMaterializeFallbackForKind(expectedVkind, null)
          ) {
            const nCls = resolveNodeExprKind(p.expression.expression, nodeEnv);
            if (nCls !== NON_GODOT_TYPE && vecReg.resolveWriteMethod(nCls, calleeProp, expectedDim, expectedVkind)) {
              isConsumedByVecOp = true;
            }
          }
        } else if (
          p &&
          ts.isNewExpression(p) &&
          p.arguments &&
          p.arguments.includes(node) &&
          expectedVkind === "Vector2"
        ) {
          const cm = matchVectorCtorExpr(p.expression);
          if (cm && cm.vkind === "Rect2" && p.arguments.length === 2) {
            isConsumedByVecOp = true;
          }
        } else if (
          !pureMathOnly &&
          vecReg &&
          p &&
          ts.isBinaryExpression(p) &&
          p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          p.right === node &&
          p.parent &&
          ts.isExpressionStatement(p.parent) &&
          ts.isPropertyAccessExpression(p.left) &&
          canMaterializeFallbackForKind(expectedVkind, null)
        ) {
          const nCls = resolveNodeExprKind(p.left.expression, nodeEnv);
          const propRes = nCls && nCls !== NON_GODOT_TYPE ? vecReg.resolveWriteProperty(nCls, p.left.name.text) : null;
          if (propRes && propRes.vkind === expectedVkind) {
            isConsumedByVecOp = true;
          }
        }
        if (!isPropRecv && !isConsumedByVecOp) {
          safe = false;
          return;
        }
      }

      ts.forEachChild(node, (child) => scan(child, shadowed, scopeEnv));
    }

    let topShadowed = false;
    for (const st of followingStmts) {
      scan(st, topShadowed, rootTrialEnv);
      if (!safe) return false;
      if (registerStmtDeclarationsInEnv(st, rootTrialEnv)) {
        topShadowed = true;
      }
    }
    return safe;
  }

  function tryLowerNodeVecWriteStatement(stmt, env, nodeEnv) {
    if (pureMathOnly || !vecReg || !ts.isExpressionStatement(stmt)) return null;
    const expr = stmt.expression;

    if (
      ts.isCallExpression(expr) &&
      expr.arguments.length === 1 &&
      !ts.isSpreadElement(expr.arguments[0]) &&
      ts.isPropertyAccessExpression(expr.expression)
    ) {
      const mName = expr.expression.name.text;
      const recvRaw = expr.expression.expression;
      const nClass = resolveNodeExprKind(recvRaw, nodeEnv);
      if (nClass === NON_GODOT_TYPE) return null;
      const hintDim = vecReg.peekWriteMethodDim(nClass, mName);
      const hintKind = vecReg.peekWriteMethodKind(nClass, mName);

      const hoisted = [];
      const argProbe = probeVecExprDimension(expr.arguments[0], env, nodeEnv, hintDim, hintKind);
      if (!argProbe) return null;
      const { dim, vkind } = argProbe;
      const resolved = vecReg.resolveWriteMethod(nClass, mName, dim, vkind);
      if (!resolved) return null;
      if (!canMaterializeFallbackForKind(vkind, argProbe.ctorFactory)) return null;

      const recvVal = ensureSingleEval(transformExpr(recvRaw, env, nodeEnv, hoisted, true), hoisted, true);
      const vecVal = lowerVecExpr(expr.arguments[0], env, nodeEnv, hoisted, true, dim, vkind);
      if (!vecVal || vecVal.vkind !== vkind) return null;
      const compVals = ensureSingleEvalComps(vecVal.comps, hoisted, true);

      usedFastVecIo = true;
      scalarizedCount += 1;

      const fastCall = f.createCallExpression(
        f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), resolved.vfOp),
        undefined,
        [recvVal, numLit(resolved.declCid), numLit(resolved.mid), ...compVals],
      );
      const fastGuard = f.createParenthesizedExpression(
        f.createBinaryExpression(f.createIdentifier("_jbvf"), ts.SyntaxKind.AmpersandAmpersandToken, fastCall),
      );
      const slowFallback = f.createCallExpression(
        f.createPropertyAccessExpression(recvVal, mName),
        undefined,
        [buildMaterializedValueInstance(vkind, argProbe.ctorFactory, compVals)],
      );
      return [
        ...hoisted,
        f.createExpressionStatement(f.createBinaryExpression(fastGuard, ts.SyntaxKind.BarBarToken, slowFallback)),
      ];
    }

    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(expr.left)
    ) {
      const pName = expr.left.name.text;
      const recvRaw = expr.left.expression;
      const nClass = resolveNodeExprKind(recvRaw, nodeEnv);
      if (!nClass || nClass === NON_GODOT_TYPE) return null;
      const resolved = vecReg.resolveWriteProperty(nClass, pName);
      if (!resolved) return null;
      const { dim: expectedDim, vkind: expectedKind } = resolved;

      const hoisted = [];
      const argProbe = probeVecExprDimension(expr.right, env, nodeEnv, expectedDim, expectedKind);
      if (!argProbe || argProbe.vkind !== expectedKind) return null;
      if (!canMaterializeFallbackForKind(expectedKind, argProbe.ctorFactory)) return null;

      const recvVal = ensureSingleEval(transformExpr(recvRaw, env, nodeEnv, hoisted, true), hoisted, true);
      const vecVal = lowerVecExpr(expr.right, env, nodeEnv, hoisted, true, expectedDim, expectedKind);
      if (!vecVal || vecVal.vkind !== expectedKind) return null;
      const compVals = ensureSingleEvalComps(vecVal.comps, hoisted, true);

      usedFastVecIo = true;
      scalarizedCount += 1;

      const fastCall = f.createCallExpression(
        f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), resolved.vfOp),
        undefined,
        [recvVal, numLit(resolved.declCid), numLit(resolved.mid), ...compVals],
      );
      const fastGuard = f.createParenthesizedExpression(
        f.createBinaryExpression(f.createIdentifier("_jbvf"), ts.SyntaxKind.AmpersandAmpersandToken, fastCall),
      );
      const slowFallback = f.createParenthesizedExpression(
        f.createBinaryExpression(
          f.createPropertyAccessExpression(recvVal, pName),
          ts.SyntaxKind.EqualsToken,
          buildMaterializedValueInstance(expectedKind, argProbe.ctorFactory, compVals),
        ),
      );
      return [
        ...hoisted,
        f.createExpressionStatement(f.createBinaryExpression(fastGuard, ts.SyntaxKind.BarBarToken, slowFallback)),
      ];
    }

    return null;
  }

  function transformStatementList(statements, outerEnv, outerNodeEnv, allowHoisting) {
    const env = new Map(outerEnv);
    const nodeEnv = new Map(outerNodeEnv);
    const outStmts = [];

    for (let idx = 0; idx < statements.length; idx += 1) {
      const stmt = statements[idx];
      const remaining = statements.slice(idx + 1);

      if (!pureMathOnly && ts.isVariableStatement(stmt)) {
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
        for (const d of stmt.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) {
            const vName = d.name.text;
            if (isConst) {
              const fromType = classifyTypeNodeAsNodeKind(d.type);
              const fromInit = d.initializer ? resolveNodeExprKind(d.initializer, nodeEnv) : null;
              const resolvedKind = fromType || fromInit;
              if (resolvedKind) {
                nodeEnv.set(vName, resolvedKind);
              } else {
                nodeEnv.delete(vName);
              }
            } else {
              nodeEnv.delete(vName);
            }
          }
        }
      }

      if (
        allowHoisting &&
        ts.isVariableStatement(stmt) &&
        (stmt.declarationList.flags & (ts.NodeFlags.Const | ts.NodeFlags.Let)) !== 0 &&
        !(ts.getCombinedModifierFlags(stmt) & ts.ModifierFlags.Export) &&
        stmt.declarationList.declarations.length === 1
      ) {
        const decl = stmt.declarationList.declarations[0];
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const varName = decl.name.text;
          const isLet = (stmt.declarationList.flags & ts.NodeFlags.Let) !== 0;
          const hint = extractHintFromTypeNode(decl.type);
          const vecInfo = probeVecExprDimension(decl.initializer, env, nodeEnv, hint.dim, hint.vkind);
          const mustNotEscape = Boolean(
            vecInfo && (vecInfo.isBareNodeRead || !canMaterializeFallbackForKind(vecInfo.vkind, vecInfo.ctorFactory)),
          );
          if (
            vecInfo &&
            canScalarizeLocalVariable(
              varName,
              isLet,
              vecInfo.dim,
              vecInfo.vkind,
              remaining,
              env,
              nodeEnv,
              mustNotEscape,
            )
          ) {
            const hoisted = [];
            const initComps = lowerVecExpr(decl.initializer, env, nodeEnv, hoisted, true, vecInfo.dim, vecInfo.vkind);
            if (initComps) {
              scalarizedCount += 1;
              const compVarNames = Array.from(
                { length: vecInfo.dim },
                (_, cIdx) => `_jbv_${varName}_${cIdx}_${tempIdCounter++}`,
              );
              const declFlag = isLet ? ts.NodeFlags.Let : ts.NodeFlags.Const;
              outStmts.push(...hoisted);
              outStmts.push(
                f.createVariableStatement(
                  undefined,
                  f.createVariableDeclarationList(
                    compVarNames.map((vName, cIdx) =>
                      f.createVariableDeclaration(vName, undefined, undefined, initComps.comps[cIdx]),
                    ),
                    declFlag,
                  ),
                ),
              );
              env.set(varName, {
                dim: vecInfo.dim,
                vkind: vecInfo.vkind,
                ctorFactory: initComps.ctorFactory || fallbackCtorFactoryForKind(vecInfo.vkind),
                compVars: compVarNames,
                isLet,
              });
              continue;
            }
          }
        }
      }

      if (
        allowHoisting &&
        ts.isExpressionStatement(stmt) &&
        ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(unwrapParens(stmt.expression.left))
      ) {
        const targetId = unwrapParens(stmt.expression.left).text;
        const bound = env.get(targetId);
        if (bound && bound.isLet) {
          const hoisted = [];
          const rhsVec = lowerVecExpr(stmt.expression.right, env, nodeEnv, hoisted, true, bound.dim, bound.vkind);
          if (rhsVec && rhsVec.vkind === bound.vkind) {
            scalarizedCount += 1;
            const nextTmpNames = rhsVec.comps.map((cExpr) => {
              const tName = freshTempName("_jba");
              hoisted.push(
                f.createVariableStatement(
                  undefined,
                  f.createVariableDeclarationList(
                    [f.createVariableDeclaration(tName, undefined, undefined, cExpr)],
                    ts.NodeFlags.Const,
                  ),
                ),
              );
              return tName;
            });
            outStmts.push(...hoisted);
            for (let c = 0; c < bound.dim; c += 1) {
              outStmts.push(
                f.createExpressionStatement(
                  f.createBinaryExpression(
                    f.createIdentifier(bound.compVars[c]),
                    ts.SyntaxKind.EqualsToken,
                    f.createIdentifier(nextTmpNames[c]),
                  ),
                ),
              );
            }
            continue;
          }
        }
      }

      if (allowHoisting) {
        const fastWriteStmts = tryLowerNodeVecWriteStatement(stmt, env, nodeEnv);
        if (fastWriteStmts) {
          outStmts.push(...fastWriteStmts);
          continue;
        }
      }

      if (
        allowHoisting &&
        ts.isExpressionStatement(stmt) &&
        ts.isCallExpression(stmt.expression) &&
        ts.isPropertyAccessExpression(stmt.expression.expression) &&
        stmt.expression.expression.name.text === "toTypedBuffer" &&
        stmt.expression.arguments.length === 2 &&
        !stmt.expression.arguments.some((a) => ts.isSpreadElement(a))
      ) {
        const hoisted = [];
        const recvVec = lowerVecExpr(stmt.expression.expression.expression, env, nodeEnv, hoisted, true, 0, "");
        if (recvVec && (recvVec.vkind === "Vector2" || recvVec.vkind === "Vector3" || recvVec.vkind === "Color")) {
          scalarizedCount += 1;
          const targetExpr = ensureSingleEval(transformExpr(stmt.expression.arguments[0], env, nodeEnv, hoisted, true), hoisted, true);
          const offExpr = ensureSingleEval(transformExpr(stmt.expression.arguments[1], env, nodeEnv, hoisted, true), hoisted, true);
          outStmts.push(...hoisted);
          for (let c = 0; c < recvVec.dim; c += 1) {
            const idxExpr = c === 0 ? offExpr : bin(offExpr, ts.SyntaxKind.PlusToken, numLit(c));
            outStmts.push(
              f.createExpressionStatement(
                f.createBinaryExpression(
                  f.createElementAccessExpression(targetExpr, idxExpr),
                  ts.SyntaxKind.EqualsToken,
                  recvVec.comps[c],
                ),
              ),
            );
          }
          continue;
        }
      }

      const hoisted = [];
      const transformedStmt = transformStatement(stmt, env, nodeEnv, hoisted, allowHoisting);
      if (hoisted.length > 0) {
        outStmts.push(...hoisted);
      }
      outStmts.push(transformedStmt);
    }

    return outStmts;
  }

  function ensureSingleEval(expr, hoisted, canHoist) {
    if (isTrivialPureAtom(expr) || !canHoist) {
      return expr;
    }
    const tName = freshTempName("_jbs");
    hoisted.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration(tName, undefined, undefined, expr)],
          ts.NodeFlags.Const,
        ),
      ),
    );
    return f.createIdentifier(tName);
  }

  function ensureSingleEvalComps(comps, hoisted, canHoist) {
    return comps.map((c) => ensureSingleEval(c, hoisted, canHoist));
  }

  function buildFallbackComponentReadExpr(vkind, fbId, cIdx) {
    if (vkind === "Rect2") {
      const subProp = cIdx < 2 ? "position" : "size";
      const xy = cIdx % 2 === 0 ? "x" : "y";
      return f.createPropertyAccessExpression(f.createPropertyAccessExpression(fbId, subProp), xy);
    }
    const prop = FAST_VALUE_TYPE_META[vkind].props[cIdx];
    return f.createPropertyAccessExpression(fbId, prop);
  }

  // 原生 getter 共用一块暂存区。必须在下一次 getter 调用前保存本次返回的每个分量。
  function snapshotFastComponents(vkind, okVar, fbVar, hoisted) {
    const fbId = f.createIdentifier(fbVar);
    return Array.from({ length: FAST_VALUE_TYPE_META[vkind].dim }, (_, idx) =>
      ensureSingleEval(f.createConditionalExpression(
        f.createIdentifier(okVar),
        f.createToken(ts.SyntaxKind.QuestionToken),
        f.createElementAccessExpression(f.createIdentifier("_jbvs"), numLit(idx)),
        f.createToken(ts.SyntaxKind.ColonToken),
        buildFallbackComponentReadExpr(vkind, fbId, idx),
      ), hoisted, true),
    );
  }

  function emitNodeVecReadComps(readSpec, env, nodeEnv, hoisted) {
    const recvVal = ensureSingleEval(transformExpr(readSpec.recvExpr, env, nodeEnv, hoisted, true), hoisted, true);
    const okVar = freshTempName("_jbok");
    const fbVar = freshTempName("_jbfb");
    const anyType = !isJavaScript ? f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword) : undefined;

    const fastCall = f.createConditionalExpression(
      f.createIdentifier("_jbvf"),
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createCallExpression(
        f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), readSpec.vfOp),
        undefined,
        [recvVal, numLit(readSpec.declCid), numLit(readSpec.mid)],
      ),
      f.createToken(ts.SyntaxKind.ColonToken),
      numLit(0),
    );

    const slowExpr = readSpec.isProperty
      ? f.createPropertyAccessExpression(recvVal, readSpec.memberName)
      : f.createCallExpression(f.createPropertyAccessExpression(recvVal, readSpec.memberName), undefined, []);

    const fbInit = f.createConditionalExpression(
      f.createIdentifier(okVar),
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createNull(),
      f.createToken(ts.SyntaxKind.ColonToken),
      slowExpr,
    );

    hoisted.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [
            f.createVariableDeclaration(okVar, undefined, undefined, fastCall),
            f.createVariableDeclaration(fbVar, undefined, anyType, fbInit),
          ],
          ts.NodeFlags.Const,
        ),
      ),
    );

    usedFastVecIo = true;

    return {
      dim: readSpec.dim,
      vkind: readSpec.vkind,
      comps: snapshotFastComponents(readSpec.vkind, okVar, fbVar, hoisted),
      ctorFactory: readSpec.ctorFactory,
    };
  }

  function lowerVecExpr(expr, env, nodeEnv, hoisted, canHoist, hintDim = 0, hintVkind = "") {
    const u = unwrapParens(expr);
    if (!u) return null;
    const effHintKind = vkindFromHint(hintDim, hintVkind);

    if (ts.isIdentifier(u)) {
      const bound = env.get(u.text);
      if (!bound) return null;
      if (effHintKind && bound.vkind !== effHintKind) return null;
      return {
        dim: bound.dim,
        vkind: bound.vkind,
        comps: bound.compVars.map((vn) => f.createIdentifier(vn)),
        ctorFactory: bound.ctorFactory,
      };
    }

    if (ts.isNewExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (!m) return null;
      if (effHintKind && m.vkind !== effHintKind) return null;
      const args = u.arguments || [];
      if (args.some((a) => ts.isSpreadElement(a))) return null;
      const meta = FAST_VALUE_TYPE_META[m.vkind];
      if (args.length === 0) {
        return {
          dim: m.dim,
          vkind: m.vkind,
          comps: meta.zeroComps.map((v) => numLit(v)),
          ctorFactory: m.ctorFactory,
        };
      }
      if (m.vkind === "Rect2" && args.length === 2) {
        const pVec = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, 2, "Vector2");
        const sVec = lowerVecExpr(args[1], env, nodeEnv, hoisted, canHoist, 2, "Vector2");
        if (pVec && sVec && pVec.vkind === "Vector2" && sVec.vkind === "Vector2") {
          return {
            dim: 4,
            vkind: "Rect2",
            comps: [pVec.comps[0], pVec.comps[1], sVec.comps[0], sVec.comps[1]],
            ctorFactory: m.ctorFactory,
          };
        }
        return null;
      }
      if (m.vkind === "Color" && args.length === 3) {
        return {
          dim: 4,
          vkind: "Color",
          comps: [
            transformExpr(args[0], env, nodeEnv, hoisted, canHoist),
            transformExpr(args[1], env, nodeEnv, hoisted, canHoist),
            transformExpr(args[2], env, nodeEnv, hoisted, canHoist),
            numLit(1),
          ],
          ctorFactory: m.ctorFactory,
        };
      }
      if (args.length === m.dim) {
        return {
          dim: m.dim,
          vkind: m.vkind,
          comps: args.map((a) => transformExpr(a, env, nodeEnv, hoisted, canHoist)),
          ctorFactory: m.ctorFactory,
        };
      }
      return null;
    }

    if (ts.isPropertyAccessExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (m) {
        const meta = FAST_VALUE_TYPE_META[m.vkind];
        const cname = u.name.text;
        const vals = meta.constants ? meta.constants[cname] : null;
        if (vals && (!effHintKind || effHintKind === m.vkind)) {
          return {
            dim: m.dim,
            vkind: m.vkind,
            comps: vals.map((v) => numLit(v)),
            ctorFactory: m.ctorFactory,
          };
        }
      }
      if ((u.name.text === "position" || u.name.text === "size") && (!effHintKind || effHintKind === "Vector2")) {
        const rectVal = lowerVecExpr(u.expression, env, nodeEnv, hoisted, canHoist, 4, "Rect2");
        if (rectVal && rectVal.vkind === "Rect2") {
          const isPos = u.name.text === "position";
          const unusedIndices = isPos ? [2, 3] : [0, 1];
          for (const ui of unusedIndices) {
            if (!isTrivialPureAtom(rectVal.comps[ui]) && canHoist) {
              ensureSingleEval(rectVal.comps[ui], hoisted, true);
            }
          }
          return {
            dim: 2,
            vkind: "Vector2",
            comps: isPos ? [rectVal.comps[0], rectVal.comps[1]] : [rectVal.comps[2], rectVal.comps[3]],
            ctorFactory: fallbackCtorFactoryForKind("Vector2"),
          };
        }
      }
      if (canHoist) {
        const propRead = matchNodeVecReadSpec(u, nodeEnv, hintDim, effHintKind);
        if (propRead) {
          return emitNodeVecReadComps(propRead, env, nodeEnv, hoisted);
        }
      }
      return null;
    }

    if (ts.isCallExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      if (u.arguments.some((a) => ts.isSpreadElement(a))) return null;

      if (canHoist) {
        const directNodeRead = matchNodeVecReadSpec(u, nodeEnv, hintDim, effHintKind);
        if (directNodeRead) {
          return emitNodeVecReadComps(directNodeRead, env, nodeEnv, hoisted);
        }
        const snVecRead = matchFastStringNameCall(u, env, nodeEnv);
        if (snVecRead && snVecRead.retKind === "Vector2" && (!effHintKind || effHintKind === "Vector2")) {
          const snIds = snVecRead.literals.map((lit) => internStringNameLiteral(lit));
          const recvVal = snVecRead.isSingleton
            ? snVecRead.recvExpr
            : ensureSingleEval(transformExpr(snVecRead.recvExpr, env, nodeEnv, hoisted, true), hoisted, true);
          const targetArg = snVecRead.isSingleton ? f.createNull() : recvVal;
          let guardCond = f.createBinaryExpression(snIds[0], ts.SyntaxKind.GreaterThanEqualsToken, numLit(0));
          for (let k = 1; k < snIds.length; k += 1) {
            guardCond = f.createBinaryExpression(
              guardCond,
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createBinaryExpression(snIds[k], ts.SyntaxKind.GreaterThanEqualsToken, numLit(0)),
            );
          }
          const fastCall = f.createConditionalExpression(
            guardCond,
            f.createToken(ts.SyntaxKind.QuestionToken),
            f.createCallExpression(
              f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), snVecRead.vfOp),
              undefined,
              [targetArg, numLit(snVecRead.declCid), numLit(snVecRead.mid), ...snIds],
            ),
            f.createToken(ts.SyntaxKind.ColonToken),
            numLit(0),
          );
          const okVar = freshTempName("_jbok");
          const fbVar = freshTempName("_jbfb");
          const anyType = !isJavaScript ? f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword) : undefined;
          const slowCall = f.createCallExpression(
            f.createPropertyAccessExpression(recvVal, snVecRead.methodName),
            undefined,
            u.arguments,
          );
          hoisted.push(
            f.createVariableStatement(
              undefined,
              f.createVariableDeclarationList(
                [
                  f.createVariableDeclaration(okVar, undefined, undefined, fastCall),
                  f.createVariableDeclaration(
                    fbVar,
                    undefined,
                    anyType,
                    f.createConditionalExpression(
                      f.createIdentifier(okVar),
                      f.createToken(ts.SyntaxKind.QuestionToken),
                      f.createNull(),
                      f.createToken(ts.SyntaxKind.ColonToken),
                      slowCall,
                    ),
                  ),
                ],
                ts.NodeFlags.Const,
              ),
            ),
          );
          return {
            dim: 2,
            vkind: "Vector2",
            comps: snapshotFastComponents("Vector2", okVar, fbVar, hoisted),
            ctorFactory: fallbackCtorFactoryForKind("Vector2"),
          };
        }
      }

      const mname = u.expression.name.text;
      const args = u.arguments;

      // Rect2.getCenter() -> Vector2(px + sx * 0.5, py + sy * 0.5)
      if (mname === "getCenter" && args.length === 0 && (!effHintKind || effHintKind === "Vector2")) {
        if (!canHoist) return null;
        const rectRecv = lowerVecExpr(u.expression.expression, env, nodeEnv, hoisted, true, 4, "Rect2");
        if (rectRecv && rectRecv.vkind === "Rect2") {
          const rc = ensureSingleEvalComps(rectRecv.comps, hoisted, true);
          return {
            dim: 2,
            vkind: "Vector2",
            comps: [
              bin(rc[0], ts.SyntaxKind.PlusToken, bin(rc[2], ts.SyntaxKind.AsteriskToken, numLit(0.5))),
              bin(rc[1], ts.SyntaxKind.PlusToken, bin(rc[3], ts.SyntaxKind.AsteriskToken, numLit(0.5))),
            ],
            ctorFactory: fallbackCtorFactoryForKind("Vector2"),
          };
        }
      }

      let recvHintDim = hintDim;
      let recvHintKind = effHintKind;
      if (
        (mname === "add" || mname === "sub" || mname === "min" || mname === "max" || mname === "lerp" || mname === "slerp" || mname === "cross") &&
        args.length >= 1
      ) {
        const rhsProbe = probeVecExprDimension(args[0], env, nodeEnv, 0, "");
        if (rhsProbe) {
          recvHintDim = rhsProbe.dim;
          recvHintKind = rhsProbe.vkind;
        }
      }

      const recv = lowerVecExpr(u.expression.expression, env, nodeEnv, hoisted, canHoist, recvHintDim, recvHintKind);
      if (!recv) return null;
      if (effHintKind && recv.vkind !== effHintKind) return null;
      const { dim, vkind } = recv;
      const ctorFactory = recv.ctorFactory || fallbackCtorFactoryForKind(vkind);

      if (vkind === "Color") {
        if (mname === "neg" && args.length === 0) {
          return {
            dim: 4,
            vkind: "Color",
            comps: recv.comps.map((c) => bin(numLit(1), ts.SyntaxKind.MinusToken, c)),
            ctorFactory,
          };
        }
        if ((mname === "add" || mname === "sub") && args.length === 1) {
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, 4, "Color");
          if (!rhs || rhs.vkind !== "Color") return null;
          const tok = mname === "add" ? ts.SyntaxKind.PlusToken : ts.SyntaxKind.MinusToken;
          return {
            dim: 4,
            vkind: "Color",
            comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        if (mname === "scale" && args.length === 1) {
          if (!canHoist && !isTrivialPureAtom(args[0])) return null;
          const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
          return {
            dim: 4,
            vkind: "Color",
            comps: recv.comps.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, s)),
            ctorFactory,
          };
        }
        if ((mname === "mul" || mname === "div") && args.length === 1) {
          const tok = mname === "mul" ? ts.SyntaxKind.AsteriskToken : ts.SyntaxKind.SlashToken;
          if (probeVecExprDimension(args[0], env, nodeEnv, 4, "Color")) {
            const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, 4, "Color");
            if (!rhs || rhs.vkind !== "Color") return null;
            return {
              dim: 4,
              vkind: "Color",
              comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
              ctorFactory: ctorFactory || rhs.ctorFactory,
            };
          }
          if (!canHoist && !isTrivialPureAtom(args[0])) return null;
          const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
          return {
            dim: 4,
            vkind: "Color",
            comps: recv.comps.map((c) => bin(c, tok, s)),
            ctorFactory,
          };
        }
        if (mname === "inverted" && args.length === 0) {
          return {
            dim: 4,
            vkind: "Color",
            comps: [
              bin(numLit(1), ts.SyntaxKind.MinusToken, recv.comps[0]),
              bin(numLit(1), ts.SyntaxKind.MinusToken, recv.comps[1]),
              bin(numLit(1), ts.SyntaxKind.MinusToken, recv.comps[2]),
              recv.comps[3],
            ],
            ctorFactory,
          };
        }
        if ((mname === "lightened" || mname === "darkened") && args.length === 1 && canHoist) {
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          const amt = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, true), hoisted, true);
          if (mname === "lightened") {
            return {
              dim: 4,
              vkind: "Color",
              comps: [
                bin(ac[0], ts.SyntaxKind.PlusToken, bin(bin(numLit(1), ts.SyntaxKind.MinusToken, ac[0]), ts.SyntaxKind.AsteriskToken, amt)),
                bin(ac[1], ts.SyntaxKind.PlusToken, bin(bin(numLit(1), ts.SyntaxKind.MinusToken, ac[1]), ts.SyntaxKind.AsteriskToken, amt)),
                bin(ac[2], ts.SyntaxKind.PlusToken, bin(bin(numLit(1), ts.SyntaxKind.MinusToken, ac[2]), ts.SyntaxKind.AsteriskToken, amt)),
                ac[3],
              ],
              ctorFactory,
            };
          }
          const keep = ensureSingleEval(bin(numLit(1), ts.SyntaxKind.MinusToken, amt), hoisted, true);
          return {
            dim: 4,
            vkind: "Color",
            comps: [
              bin(ac[0], ts.SyntaxKind.AsteriskToken, keep),
              bin(ac[1], ts.SyntaxKind.AsteriskToken, keep),
              bin(ac[2], ts.SyntaxKind.AsteriskToken, keep),
              ac[3],
            ],
            ctorFactory,
          };
        }
        if (mname === "lerp" && args.length === 2 && canHoist) {
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 4, "Color");
          if (!rhs || rhs.vkind !== "Color") return null;
          const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
          const w = ensureSingleEval(transformExpr(args[1], env, nodeEnv, hoisted, true), hoisted, true);
          return {
            dim: 4,
            vkind: "Color",
            comps: ac.map((a, i) =>
              bin(a, ts.SyntaxKind.PlusToken, bin(bin(bc[i], ts.SyntaxKind.MinusToken, a), ts.SyntaxKind.AsteriskToken, w)),
            ),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        if (mname === "clamp" && canHoist) {
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          if (args.length === 0) {
            return {
              dim: 4,
              vkind: "Color",
              comps: ac.map((a) => mathCall("min", [mathCall("max", [a, numLit(0)]), numLit(1)])),
              ctorFactory,
            };
          }
          if (args.length === 2) {
            const lo = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 4, "Color");
            const hi = lowerVecExpr(args[1], env, nodeEnv, hoisted, true, 4, "Color");
            if (!lo || !hi || lo.vkind !== "Color" || hi.vkind !== "Color") return null;
            return {
              dim: 4,
              vkind: "Color",
              comps: ac.map((a, i) => mathCall("min", [mathCall("max", [a, lo.comps[i]]), hi.comps[i]])),
              ctorFactory,
            };
          }
        }
        return null;
      }

      if (vkind === "Quaternion") {
        if (mname === "neg" && args.length === 0) {
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: recv.comps.map((c) => f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, c)),
            ctorFactory,
          };
        }
        if ((mname === "add" || mname === "sub") && args.length === 1) {
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, 4, "Quaternion");
          if (!rhs || rhs.vkind !== "Quaternion") return null;
          const tok = mname === "add" ? ts.SyntaxKind.PlusToken : ts.SyntaxKind.MinusToken;
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        if ((mname === "scale" || mname === "div") && args.length === 1) {
          if (!canHoist && !isTrivialPureAtom(args[0])) return null;
          const tok = mname === "scale" ? ts.SyntaxKind.AsteriskToken : ts.SyntaxKind.SlashToken;
          const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: recv.comps.map((c) => bin(c, tok, s)),
            ctorFactory,
          };
        }
        if (mname === "mul" && args.length === 1) {
          if (probeVecExprDimension(args[0], env, nodeEnv, 4, "Quaternion")) {
            if (!canHoist) return null;
            const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
            const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 4, "Quaternion");
            if (!rhs || rhs.vkind !== "Quaternion") return null;
            const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
            const [ax, ay, az, aw] = ac;
            const [bx, by, bz, bw] = bc;
            return {
              dim: 4,
              vkind: "Quaternion",
              comps: [
                bin(bin(bin(aw, ts.SyntaxKind.AsteriskToken, bx), ts.SyntaxKind.PlusToken, bin(ax, ts.SyntaxKind.AsteriskToken, bw)), ts.SyntaxKind.PlusToken, bin(bin(ay, ts.SyntaxKind.AsteriskToken, bz), ts.SyntaxKind.MinusToken, bin(az, ts.SyntaxKind.AsteriskToken, by))),
                bin(bin(bin(aw, ts.SyntaxKind.AsteriskToken, by), ts.SyntaxKind.MinusToken, bin(ax, ts.SyntaxKind.AsteriskToken, bz)), ts.SyntaxKind.PlusToken, bin(bin(ay, ts.SyntaxKind.AsteriskToken, bw), ts.SyntaxKind.PlusToken, bin(az, ts.SyntaxKind.AsteriskToken, bx))),
                bin(bin(bin(aw, ts.SyntaxKind.AsteriskToken, bz), ts.SyntaxKind.PlusToken, bin(ax, ts.SyntaxKind.AsteriskToken, by)), ts.SyntaxKind.PlusToken, bin(bin(az, ts.SyntaxKind.AsteriskToken, bw), ts.SyntaxKind.MinusToken, bin(ay, ts.SyntaxKind.AsteriskToken, bx))),
                bin(bin(bin(aw, ts.SyntaxKind.AsteriskToken, bw), ts.SyntaxKind.MinusToken, bin(ax, ts.SyntaxKind.AsteriskToken, bx)), ts.SyntaxKind.MinusToken, bin(bin(ay, ts.SyntaxKind.AsteriskToken, by), ts.SyntaxKind.PlusToken, bin(az, ts.SyntaxKind.AsteriskToken, bz))),
              ],
              ctorFactory: ctorFactory || rhs.ctorFactory,
            };
          }
          if (!canHoist && !isTrivialPureAtom(args[0])) return null;
          const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: recv.comps.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, s)),
            ctorFactory,
          };
        }
        if (mname === "inverse" && args.length === 0) {
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: [
              f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, recv.comps[0]),
              f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, recv.comps[1]),
              f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, recv.comps[2]),
              recv.comps[3],
            ],
            ctorFactory,
          };
        }
        if (mname === "normalized" && args.length === 0 && canHoist) {
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          let lenSq = bin(ac[0], ts.SyntaxKind.AsteriskToken, ac[0]);
          for (let i = 1; i < 4; i += 1) {
            lenSq = bin(lenSq, ts.SyntaxKind.PlusToken, bin(ac[i], ts.SyntaxKind.AsteriskToken, ac[i]));
          }
          const lenSqVar = ensureSingleEval(lenSq, hoisted, true);
          const isZeroVar = ensureSingleEval(
            f.createBinaryExpression(lenSqVar, ts.SyntaxKind.EqualsEqualsEqualsToken, numLit(0)),
            hoisted,
            true,
          );
          const invVar = ensureSingleEval(
            f.createConditionalExpression(
              isZeroVar,
              f.createToken(ts.SyntaxKind.QuestionToken),
              numLit(0),
              f.createToken(ts.SyntaxKind.ColonToken),
              bin(numLit(1), ts.SyntaxKind.SlashToken, mathCall("sqrt", [lenSqVar])),
            ),
            hoisted,
            true,
          );
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: [
              bin(ac[0], ts.SyntaxKind.AsteriskToken, invVar),
              bin(ac[1], ts.SyntaxKind.AsteriskToken, invVar),
              bin(ac[2], ts.SyntaxKind.AsteriskToken, invVar),
              f.createConditionalExpression(
                isZeroVar,
                f.createToken(ts.SyntaxKind.QuestionToken),
                numLit(1),
                f.createToken(ts.SyntaxKind.ColonToken),
                bin(ac[3], ts.SyntaxKind.AsteriskToken, invVar),
              ),
            ],
            ctorFactory,
          };
        }
        if (mname === "slerp" && args.length === 2 && canHoist) {
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 4, "Quaternion");
          if (!rhs || rhs.vkind !== "Quaternion") return null;
          const bcRaw = ensureSingleEvalComps(rhs.comps, hoisted, true);
          const w = ensureSingleEval(transformExpr(args[1], env, nodeEnv, hoisted, true), hoisted, true);
          let rawDot = bin(ac[0], ts.SyntaxKind.AsteriskToken, bcRaw[0]);
          for (let i = 1; i < 4; i += 1) {
            rawDot = bin(rawDot, ts.SyntaxKind.PlusToken, bin(ac[i], ts.SyntaxKind.AsteriskToken, bcRaw[i]));
          }
          const dotVar = ensureSingleEval(rawDot, hoisted, true);
          const negFlag = ensureSingleEval(
            f.createBinaryExpression(dotVar, ts.SyntaxKind.LessThanToken, numLit(0)),
            hoisted,
            true,
          );
          const cosom = ensureSingleEval(
            f.createConditionalExpression(
              negFlag,
              f.createToken(ts.SyntaxKind.QuestionToken),
              f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, dotVar),
              f.createToken(ts.SyntaxKind.ColonToken),
              dotVar,
            ),
            hoisted,
            true,
          );
          const bc = bcRaw.map((b) =>
            ensureSingleEval(
              f.createConditionalExpression(
                negFlag,
                f.createToken(ts.SyntaxKind.QuestionToken),
                f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, b),
                f.createToken(ts.SyntaxKind.ColonToken),
                b,
              ),
              hoisted,
              true,
            ),
          );
          const farAngle = ensureSingleEval(
            f.createBinaryExpression(
              bin(numLit(1), ts.SyntaxKind.MinusToken, cosom),
              ts.SyntaxKind.GreaterThanToken,
              numLit(0.00001),
            ),
            hoisted,
            true,
          );
          const omega = ensureSingleEval(
            f.createConditionalExpression(
              farAngle,
              f.createToken(ts.SyntaxKind.QuestionToken),
              mathCall("acos", [cosom]),
              f.createToken(ts.SyntaxKind.ColonToken),
              numLit(0),
            ),
            hoisted,
            true,
          );
          const invSin = ensureSingleEval(
            f.createConditionalExpression(
              farAngle,
              f.createToken(ts.SyntaxKind.QuestionToken),
              bin(numLit(1), ts.SyntaxKind.SlashToken, mathCall("sin", [omega])),
              f.createToken(ts.SyntaxKind.ColonToken),
              numLit(0),
            ),
            hoisted,
            true,
          );
          const s0 = ensureSingleEval(
            f.createConditionalExpression(
              farAngle,
              f.createToken(ts.SyntaxKind.QuestionToken),
              bin(mathCall("sin", [bin(bin(numLit(1), ts.SyntaxKind.MinusToken, w), ts.SyntaxKind.AsteriskToken, omega)]), ts.SyntaxKind.AsteriskToken, invSin),
              f.createToken(ts.SyntaxKind.ColonToken),
              bin(numLit(1), ts.SyntaxKind.MinusToken, w),
            ),
            hoisted,
            true,
          );
          const s1 = ensureSingleEval(
            f.createConditionalExpression(
              farAngle,
              f.createToken(ts.SyntaxKind.QuestionToken),
              bin(mathCall("sin", [bin(w, ts.SyntaxKind.AsteriskToken, omega)]), ts.SyntaxKind.AsteriskToken, invSin),
              f.createToken(ts.SyntaxKind.ColonToken),
              w,
            ),
            hoisted,
            true,
          );
          return {
            dim: 4,
            vkind: "Quaternion",
            comps: ac.map((a, i) =>
              bin(bin(s0, ts.SyntaxKind.AsteriskToken, a), ts.SyntaxKind.PlusToken, bin(s1, ts.SyntaxKind.AsteriskToken, bc[i])),
            ),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        return null;
      }

      if (vkind === "Rect2") {
        if (mname === "grow" && args.length === 1 && canHoist) {
          const rc = ensureSingleEvalComps(recv.comps, hoisted, true);
          const by = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, true), hoisted, true);
          const by2 = bin(by, ts.SyntaxKind.AsteriskToken, numLit(2));
          return {
            dim: 4,
            vkind: "Rect2",
            comps: [
              bin(rc[0], ts.SyntaxKind.MinusToken, by),
              bin(rc[1], ts.SyntaxKind.MinusToken, by),
              bin(rc[2], ts.SyntaxKind.PlusToken, by2),
              bin(rc[3], ts.SyntaxKind.PlusToken, by2),
            ],
            ctorFactory,
          };
        }
        if (mname === "abs" && args.length === 0 && canHoist) {
          const rc = ensureSingleEvalComps(recv.comps, hoisted, true);
          return {
            dim: 4,
            vkind: "Rect2",
            comps: [
              bin(rc[0], ts.SyntaxKind.PlusToken, mathCall("min", [rc[2], numLit(0)])),
              bin(rc[1], ts.SyntaxKind.PlusToken, mathCall("min", [rc[3], numLit(0)])),
              mathCall("abs", [rc[2]]),
              mathCall("abs", [rc[3]]),
            ],
            ctorFactory,
          };
        }
        return null;
      }

      // Vector2 / Vector3 / Vector4
      if (mname === "neg" && args.length === 0) {
        return {
          dim,
          vkind,
          comps: recv.comps.map((c) => f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, c)),
          ctorFactory,
        };
      }
      if ((mname === "abs" || mname === "floor" || mname === "ceil" || mname === "round") && args.length === 0) {
        return {
          dim,
          vkind,
          comps: recv.comps.map((c) => mathCall(mname, [c])),
          ctorFactory,
        };
      }
      if (mname === "normalized" && args.length === 0) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        let lenSq = bin(ac[0], ts.SyntaxKind.AsteriskToken, ac[0]);
        for (let i = 1; i < dim; i += 1) {
          lenSq = bin(lenSq, ts.SyntaxKind.PlusToken, bin(ac[i], ts.SyntaxKind.AsteriskToken, ac[i]));
        }
        const lenSqVar = ensureSingleEval(lenSq, hoisted, true);
        const invExpr = f.createConditionalExpression(
          f.createBinaryExpression(lenSqVar, ts.SyntaxKind.GreaterThanToken, numLit(0)),
          f.createToken(ts.SyntaxKind.QuestionToken),
          bin(numLit(1), ts.SyntaxKind.SlashToken, mathCall("sqrt", [lenSqVar])),
          f.createToken(ts.SyntaxKind.ColonToken),
          numLit(0),
        );
        const invVar = ensureSingleEval(invExpr, hoisted, true);
        return {
          dim,
          vkind,
          comps: ac.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, invVar)),
          ctorFactory,
        };
      }
      if ((mname === "add" || mname === "sub") && args.length === 1) {
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim, vkind);
        if (!rhs || rhs.vkind !== vkind) return null;
        const tok = mname === "add" ? ts.SyntaxKind.PlusToken : ts.SyntaxKind.MinusToken;
        return {
          dim,
          vkind,
          comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
          ctorFactory: ctorFactory || rhs.ctorFactory,
        };
      }
      if ((mname === "min" || mname === "max") && args.length === 1) {
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim, vkind);
        if (!rhs || rhs.vkind !== vkind) return null;
        return {
          dim,
          vkind,
          comps: recv.comps.map((c, i) => mathCall(mname, [c, rhs.comps[i]])),
          ctorFactory: ctorFactory || rhs.ctorFactory,
        };
      }
      if ((mname === "minf" || mname === "maxf") && args.length === 1) {
        if (!canHoist && !isTrivialPureAtom(args[0])) return null;
        const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
        const mathFn = mname === "minf" ? "min" : "max";
        return {
          dim,
          vkind,
          comps: recv.comps.map((c) => mathCall(mathFn, [c, s])),
          ctorFactory,
        };
      }
      if (mname === "scale" && args.length === 1) {
        if (!canHoist && !isTrivialPureAtom(args[0])) return null;
        const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
        return {
          dim,
          vkind,
          comps: recv.comps.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, s)),
          ctorFactory,
        };
      }
      if ((mname === "mul" || mname === "div") && args.length === 1) {
        const tok = mname === "mul" ? ts.SyntaxKind.AsteriskToken : ts.SyntaxKind.SlashToken;
        if (probeVecExprDimension(args[0], env, nodeEnv, dim, vkind)) {
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim, vkind);
          if (!rhs || rhs.vkind !== vkind) return null;
          return {
            dim,
            vkind,
            comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        if (!canHoist && !isTrivialPureAtom(args[0])) return null;
        const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
        return {
          dim,
          vkind,
          comps: recv.comps.map((c) => bin(c, tok, s)),
          ctorFactory,
        };
      }
      if (mname === "lerp" && args.length === 2) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, dim, vkind);
        if (!rhs || rhs.vkind !== vkind) return null;
        const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
        const w = ensureSingleEval(transformExpr(args[1], env, nodeEnv, hoisted, true), hoisted, true);
        return {
          dim,
          vkind,
          comps: ac.map((a, i) =>
            bin(a, ts.SyntaxKind.PlusToken, bin(bin(bc[i], ts.SyntaxKind.MinusToken, a), ts.SyntaxKind.AsteriskToken, w)),
          ),
          ctorFactory: ctorFactory || rhs.ctorFactory,
        };
      }
      if (mname === "clampf" && args.length === 2) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const lo = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, true), hoisted, true);
        const hi = ensureSingleEval(transformExpr(args[1], env, nodeEnv, hoisted, true), hoisted, true);
        return {
          dim,
          vkind,
          comps: ac.map((a) => mathCall("min", [mathCall("max", [a, lo]), hi])),
          ctorFactory,
        };
      }
      if (mname === "clamp" && args.length === 2) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const loVec = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, dim, vkind);
        const hiVec = lowerVecExpr(args[1], env, nodeEnv, hoisted, true, dim, vkind);
        if (!loVec || !hiVec || loVec.vkind !== vkind || hiVec.vkind !== vkind) return null;
        return {
          dim,
          vkind,
          comps: ac.map((a, i) => mathCall("min", [mathCall("max", [a, loVec.comps[i]]), hiVec.comps[i]])),
          ctorFactory,
        };
      }
      if (mname === "cross" && vkind === "Vector3" && args.length === 1) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 3, "Vector3");
        if (!rhs || rhs.vkind !== "Vector3") return null;
        const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
        return {
          dim: 3,
          vkind: "Vector3",
          comps: [
            bin(bin(ac[1], ts.SyntaxKind.AsteriskToken, bc[2]), ts.SyntaxKind.MinusToken, bin(ac[2], ts.SyntaxKind.AsteriskToken, bc[1])),
            bin(bin(ac[2], ts.SyntaxKind.AsteriskToken, bc[0]), ts.SyntaxKind.MinusToken, bin(ac[0], ts.SyntaxKind.AsteriskToken, bc[2])),
            bin(bin(ac[0], ts.SyntaxKind.AsteriskToken, bc[1]), ts.SyntaxKind.MinusToken, bin(ac[1], ts.SyntaxKind.AsteriskToken, bc[0])),
          ],
          ctorFactory,
        };
      }
    }

    return null;
  }

  const SCALAR_COMPONENT_NAMES = new Set(["x", "y", "z", "w", "r", "g", "b", "a"]);

  function transformExpr(expr, env, nodeEnv, hoisted, canHoist) {
    if (!expr) return expr;

    // 1. 标量分量读取：<valExpr>.x/.y/.z/.w 或 <colorExpr>.r/.g/.b/.a
    if (ts.isPropertyAccessExpression(expr)) {
      const prop = expr.name.text;
      if (SCALAR_COMPONENT_NAMES.has(prop)) {
        const isColorProp = prop === "r" || prop === "g" || prop === "b" || prop === "a";
        const hintK = isColorProp ? "Color" : "";
        const hintD = isColorProp ? 4 : 0;
        const subHoisted = [];
        const vec = lowerVecExpr(expr.expression, env, nodeEnv, subHoisted, canHoist, hintD, hintK);
        if (vec && vec.vkind !== "Rect2") {
          const compIdx = FAST_VALUE_TYPE_META[vec.vkind].props.indexOf(prop);
          if (compIdx >= 0) {
            for (let i = 0; i < vec.dim; i += 1) {
              if (i !== compIdx && !isTrivialPureAtom(vec.comps[i]) && canHoist) {
                ensureSingleEval(vec.comps[i], subHoisted, true);
              }
            }
            hoisted.push(...subHoisted);
            scalarizedCount += 1;
            return vec.comps[compIdx];
          }
        }
      }
    }

    // 2. 产生标量/布尔值的方法
    if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && !expr.arguments.some((a) => ts.isSpreadElement(a))) {
      const mname = expr.expression.name.text;
      const args = expr.arguments;

      const snCall = matchFastStringNameCall(expr, env, nodeEnv);
      if (snCall && (snCall.retKind === "bool" || snCall.retKind === "number" || snCall.retKind === "void")) {
        if (snCall.isSingleton || isSimpleIdOrThisProp(snCall.recvExpr) || canHoist) {
          const recvVal = snCall.isSingleton || isSimpleIdOrThisProp(snCall.recvExpr)
            ? (snCall.isSingleton ? snCall.recvExpr : transformExpr(snCall.recvExpr, env, nodeEnv, hoisted, canHoist))
            : ensureSingleEval(transformExpr(snCall.recvExpr, env, nodeEnv, hoisted, true), hoisted, true);
          const targetArg = snCall.isSingleton ? f.createNull() : recvVal;
          const snIds = snCall.literals.map((lit) => internStringNameLiteral(lit));
          let cond = f.createBinaryExpression(snIds[0], ts.SyntaxKind.GreaterThanEqualsToken, numLit(0));
          for (let k = 1; k < snIds.length; k += 1) {
            cond = f.createBinaryExpression(
              cond,
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createBinaryExpression(snIds[k], ts.SyntaxKind.GreaterThanEqualsToken, numLit(0)),
            );
          }
          cond = f.createBinaryExpression(
            cond,
            ts.SyntaxKind.AmpersandAmpersandToken,
            f.createCallExpression(
              f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), snCall.vfOp),
              undefined,
              [targetArg, numLit(snCall.declCid), numLit(snCall.mid), ...snIds],
            ),
          );
          const hitExpr =
            snCall.retKind === "bool"
              ? f.createBinaryExpression(
                  f.createElementAccessExpression(f.createIdentifier("_jbvs"), numLit(0)),
                  ts.SyntaxKind.ExclamationEqualsEqualsToken,
                  numLit(0),
                )
              : snCall.retKind === "number"
                ? f.createPrefixUnaryExpression(
                    ts.SyntaxKind.PlusToken,
                    f.createElementAccessExpression(f.createIdentifier("_jbvs"), numLit(0)),
                  )
                : f.createVoidZero();
          const fallbackCall = f.createCallExpression(
            f.createPropertyAccessExpression(recvVal, snCall.methodName),
            undefined,
            expr.arguments,
          );
          scalarizedCount += 1;
          return f.createParenthesizedExpression(
            f.createConditionalExpression(
              cond,
              f.createToken(ts.SyntaxKind.QuestionToken),
              hitExpr,
              f.createToken(ts.SyntaxKind.ColonToken),
              fallbackCall,
            ),
          );
        }
      }

      if ((mname === "lengthSquared" || mname === "length") && args.length === 0 && canHoist) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, 0, "");
        if (recv && recv.vkind !== "Color" && recv.vkind !== "Rect2") {
          hoisted.push(...subHoisted);
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          let sumSq = bin(ac[0], ts.SyntaxKind.AsteriskToken, ac[0]);
          for (let i = 1; i < recv.dim; i += 1) {
            sumSq = bin(sumSq, ts.SyntaxKind.PlusToken, bin(ac[i], ts.SyntaxKind.AsteriskToken, ac[i]));
          }
          scalarizedCount += 1;
          return mname === "length" ? mathCall("sqrt", [sumSq]) : sumSq;
        }
      }

      if (mname === "dot" && args.length === 1) {
        const subHoisted = [];
        const argProbe = probeVecExprDimension(args[0], env, nodeEnv, 0, "");
        const recv = lowerVecExpr(
          expr.expression.expression,
          env,
          nodeEnv,
          subHoisted,
          canHoist,
          argProbe ? argProbe.dim : 0,
          argProbe ? argProbe.vkind : "",
        );
        const rhs = recv ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, canHoist, recv.dim, recv.vkind) : null;
        if (recv && rhs && recv.vkind === rhs.vkind && recv.vkind !== "Color" && recv.vkind !== "Rect2" && (canHoist || subHoisted.length === 0)) {
          hoisted.push(...subHoisted);
          let dotExpr = bin(recv.comps[0], ts.SyntaxKind.AsteriskToken, rhs.comps[0]);
          for (let i = 1; i < recv.dim; i += 1) {
            dotExpr = bin(dotExpr, ts.SyntaxKind.PlusToken, bin(recv.comps[i], ts.SyntaxKind.AsteriskToken, rhs.comps[i]));
          }
          scalarizedCount += 1;
          return dotExpr;
        }
      }

      if ((mname === "distanceSquaredTo" || mname === "distanceTo") && args.length === 1 && canHoist) {
        const subHoisted = [];
        const argProbe = probeVecExprDimension(args[0], env, nodeEnv, 0, "");
        const recv = lowerVecExpr(
          expr.expression.expression,
          env,
          nodeEnv,
          subHoisted,
          true,
          argProbe ? argProbe.dim : 0,
          argProbe ? argProbe.vkind : "",
        );
        const rhs = recv ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, recv.dim, recv.vkind) : null;
        if (recv && rhs && recv.vkind === rhs.vkind && (recv.vkind === "Vector2" || recv.vkind === "Vector3" || recv.vkind === "Vector4")) {
          hoisted.push(...subHoisted);
          const diffs = recv.comps.map((c, i) =>
            ensureSingleEval(bin(c, ts.SyntaxKind.MinusToken, rhs.comps[i]), hoisted, true),
          );
          let distSq = bin(diffs[0], ts.SyntaxKind.AsteriskToken, diffs[0]);
          for (let i = 1; i < recv.dim; i += 1) {
            distSq = bin(distSq, ts.SyntaxKind.PlusToken, bin(diffs[i], ts.SyntaxKind.AsteriskToken, diffs[i]));
          }
          scalarizedCount += 1;
          return mname === "distanceTo" ? mathCall("sqrt", [distSq]) : distSq;
        }
      }

      if (mname === "cross" && args.length === 1 && canHoist) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, 2, "Vector2");
        const rhs = recv && recv.vkind === "Vector2" ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, 2, "Vector2") : null;
        if (recv && rhs && recv.vkind === "Vector2" && rhs.vkind === "Vector2") {
          hoisted.push(...subHoisted);
          const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
          const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
          scalarizedCount += 1;
          return bin(
            bin(ac[0], ts.SyntaxKind.AsteriskToken, bc[1]),
            ts.SyntaxKind.MinusToken,
            bin(ac[1], ts.SyntaxKind.AsteriskToken, bc[0]),
          );
        }
      }

      if (mname === "getLuminance" && args.length === 0) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, canHoist, 4, "Color");
        if (recv && recv.vkind === "Color" && (canHoist || subHoisted.length === 0)) {
          hoisted.push(...subHoisted);
          const ac = ensureSingleEvalComps(recv.comps, hoisted, canHoist);
          scalarizedCount += 1;
          return bin(
            bin(
              bin(numLit(0.2126), ts.SyntaxKind.AsteriskToken, ac[0]),
              ts.SyntaxKind.PlusToken,
              bin(numLit(0.7152), ts.SyntaxKind.AsteriskToken, ac[1]),
            ),
            ts.SyntaxKind.PlusToken,
            bin(numLit(0.0722), ts.SyntaxKind.AsteriskToken, ac[2]),
          );
        }
      }

      if (mname === "getArea" && args.length === 0) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, canHoist, 4, "Rect2");
        if (recv && recv.vkind === "Rect2" && (canHoist || subHoisted.length === 0)) {
          hoisted.push(...subHoisted);
          const rc = ensureSingleEvalComps(recv.comps, hoisted, canHoist);
          scalarizedCount += 1;
          return bin(rc[2], ts.SyntaxKind.AsteriskToken, rc[3]);
        }
      }

      if (mname === "hasPoint" && args.length === 1 && canHoist) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, 4, "Rect2");
        const pt = recv && recv.vkind === "Rect2" ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, 2, "Vector2") : null;
        if (recv && pt && recv.vkind === "Rect2" && pt.vkind === "Vector2") {
          hoisted.push(...subHoisted);
          const rc = ensureSingleEvalComps(recv.comps, hoisted, true);
          const pc = ensureSingleEvalComps(pt.comps, hoisted, true);
          scalarizedCount += 1;
          const c0 = f.createBinaryExpression(pc[0], ts.SyntaxKind.GreaterThanEqualsToken, rc[0]);
          const c1 = f.createBinaryExpression(pc[1], ts.SyntaxKind.GreaterThanEqualsToken, rc[1]);
          const c2 = f.createBinaryExpression(pc[0], ts.SyntaxKind.LessThanToken, bin(rc[0], ts.SyntaxKind.PlusToken, rc[2]));
          const c3 = f.createBinaryExpression(pc[1], ts.SyntaxKind.LessThanToken, bin(rc[1], ts.SyntaxKind.PlusToken, rc[3]));
          return bin(bin(c0, ts.SyntaxKind.AmpersandAmpersandToken, c1), ts.SyntaxKind.AmpersandAmpersandToken, bin(c2, ts.SyntaxKind.AmpersandAmpersandToken, c3));
        }
      }
    }

    // 3. 逃逸值类型表达式折叠
    const u = unwrapParens(expr);
    const probeInfo = ts.isCallExpression(u) || (ts.isPropertyAccessExpression(u) && (u.name.text === "position" || u.name.text === "size"))
      ? probeVecExprDimension(u, env, nodeEnv, 0, "")
      : null;
    const isCompoundChain = Boolean(
      probeInfo && !probeInfo.isBareNodeRead && canMaterializeFallbackForKind(probeInfo.vkind, probeInfo.ctorFactory),
    );
    const isEscapingScalarizedId = ts.isIdentifier(u) && env.has(u.text);
    if (isCompoundChain || isEscapingScalarizedId) {
      const subHoisted = [];
      const lowered = lowerVecExpr(u, env, nodeEnv, subHoisted, canHoist, 0, "");
      if (lowered && canMaterializeFallbackForKind(lowered.vkind, lowered.ctorFactory)) {
        hoisted.push(...subHoisted);
        if (isCompoundChain) scalarizedCount += 1;
        return buildMaterializedValueInstance(lowered.vkind, lowered.ctorFactory, lowered.comps);
      }
    }

    // 4. 递归子表达式
    if (ts.isFunctionExpression(expr) || ts.isArrowFunction(expr)) {
      return transformFunctionLike(expr, env, nodeEnv);
    }
    if (ts.isConditionalExpression(expr)) {
      const cond = transformExpr(expr.condition, env, nodeEnv, hoisted, canHoist);
      const whenTrue = transformExpr(expr.whenTrue, env, nodeEnv, [], false);
      const whenFalse = transformExpr(expr.whenFalse, env, nodeEnv, [], false);
      return f.updateConditionalExpression(expr, cond, expr.questionToken, whenTrue, expr.colonToken, whenFalse);
    }
    if (
      ts.isBinaryExpression(expr) &&
      (expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        expr.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      const left = transformExpr(expr.left, env, nodeEnv, hoisted, canHoist);
      const right = transformExpr(expr.right, env, nodeEnv, [], false);
      return f.updateBinaryExpression(expr, left, expr.operatorToken, right);
    }

    if (ts.isPropertyAccessExpression(expr)) {
      const nextRecv = transformExpr(expr.expression, env, nodeEnv, hoisted, canHoist);
      return f.updatePropertyAccessExpression(expr, nextRecv, expr.name);
    }

    function visitSubNode(node) {
      if (ts.isShorthandPropertyAssignment(node)) {
        if (ts.isIdentifier(node.name) && env.has(node.name.text)) {
          const materialized = transformExpr(node.name, env, nodeEnv, hoisted, canHoist);
          return f.createPropertyAssignment(f.createIdentifier(node.name.text), materialized);
        }
        return node;
      }
      if (ts.isPropertyAssignment(node)) {
        const nextName = ts.isComputedPropertyName(node.name)
          ? f.updateComputedPropertyName(node.name, transformExpr(node.name.expression, env, nodeEnv, hoisted, canHoist))
          : node.name;
        const nextInit = transformExpr(node.initializer, env, nodeEnv, hoisted, canHoist);
        return f.updatePropertyAssignment(node, nextName, nextInit);
      }
      if (ts.isExpression(node)) {
        return transformExpr(node, env, nodeEnv, hoisted, canHoist);
      }
      return ts.visitEachChild(node, visitSubNode, nullTransformationContext);
    }

    return ts.visitEachChild(expr, visitSubNode, nullTransformationContext);
  }

  const nullTransformationContext = {
    factory: f,
    getCompilerOptions: () => ({ target: ts.ScriptTarget.ES2022 }),
    startLexicalEnvironment: () => {},
    suspendLexicalEnvironment: () => {},
    resumeLexicalEnvironment: () => {},
    endLexicalEnvironment: () => undefined,
    setLexicalEnvironmentFlags: () => {},
    getLexicalEnvironmentFlags: () => 0,
    startBlockScope: () => {},
    endBlockScope: () => undefined,
    addBlockScopedVariable: () => {},
    hoistFunctionDeclaration: () => {},
    hoistVariableDeclaration: () => {},
    requestEmitHelper: () => {},
    readEmitHelpers: () => undefined,
    enableSubstitution: () => {},
    isSubstitutionEnabled: () => false,
    onSubstituteNode: (_hint, node) => node,
    enableEmitNotification: () => {},
    isEmitNotificationEnabled: () => false,
    onEmitNode: (_hint, node, emitCallback) => emitCallback(_hint, node),
  };

  function wrapChildBodyStatement(bodyStmt, env, nodeEnv) {
    if (ts.isBlock(bodyStmt)) {
      return f.updateBlock(bodyStmt, transformStatementList(bodyStmt.statements, env, nodeEnv, true));
    }
    const stmts = transformStatementList([bodyStmt], env, nodeEnv, true);
    if (stmts.length === 1) return stmts[0];
    return f.createBlock(stmts, true);
  }

  function maskShadowedVars(stmt, env) {
    if (!ts.isVariableStatement(stmt)) return env;
    let nextEnv = env;
    for (const d of stmt.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && nextEnv.has(d.name.text)) {
        if (nextEnv === env) nextEnv = new Map(env);
        nextEnv.delete(d.name.text);
      }
    }
    return nextEnv;
  }

  function extractClassNodeBindings(clsStmt, outerNodeEnv) {
    const clsNodeEnv = new Map(outerNodeEnv);
    if (pureMathOnly) return clsNodeEnv;

    if (clsStmt.heritageClauses) {
      for (const hc of clsStmt.heritageClauses) {
        if (hc.token !== ts.SyntaxKind.ExtendsKeyword) continue;
        for (const exprType of hc.types) {
          const baseIdent = ts.isIdentifier(exprType.expression)
            ? exprType.expression.text
            : ts.isPropertyAccessExpression(exprType.expression)
              ? exprType.expression.name.text
              : "";
          if (baseIdent === "GodotBehaviour" && exprType.typeArguments && exprType.typeArguments.length === 1) {
            const ownerKind = classifyNodeClassName(extractTypeNodeClassName(exprType.typeArguments[0]));
            if (ownerKind) clsNodeEnv.set("this.owner", ownerKind);
          } else {
            const selfKind = classifyNodeClassName(baseIdent);
            if (selfKind) {
              clsNodeEnv.set("this", selfKind);
              clsNodeEnv.set("this.owner", selfKind);
            }
          }
        }
      }
    }

    const decorators = ts.canHaveDecorators && ts.canHaveDecorators(clsStmt) ? ts.getDecorators(clsStmt) : clsStmt.decorators;
    if (Array.isArray(decorators)) {
      for (const dec of decorators) {
        if (!ts.isCallExpression(dec.expression) || dec.expression.arguments.length === 0) continue;
        const callee = dec.expression.expression;
        const decName = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
        if (decName !== "gdclass") continue;
        const arg0 = dec.expression.arguments[0];
        if (ts.isObjectLiteralExpression(arg0)) {
          for (const prop of arg0.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
              prop.name.text === "base" &&
              ts.isStringLiteral(prop.initializer)
            ) {
              const ownerKind = classifyNodeClassName(prop.initializer.text);
              if (ownerKind) clsNodeEnv.set("this.owner", ownerKind);
            }
          }
        }
      }
    }

    for (const member of clsStmt.members) {
      if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name) && member.type) {
        const mKind = classifyTypeNodeAsNodeKind(member.type);
        if (mKind) {
          clsNodeEnv.set(`this.${member.name.text}`, mKind);
        }
      }
    }

    return clsNodeEnv;
  }

  function transformFunctionLike(fnNode, outerEnv, outerNodeEnv) {
    const fnEnv = new Map(outerEnv);
    const fnNodeEnv = new Map(outerNodeEnv);
    for (const p of fnNode.parameters) {
      if (ts.isIdentifier(p.name)) {
        fnEnv.delete(p.name.text);
        if (!pureMathOnly && p.type) {
          const pKind = classifyTypeNodeAsNodeKind(p.type);
          if (pKind) fnNodeEnv.set(p.name.text, pKind);
          else fnNodeEnv.delete(p.name.text);
        } else {
          fnNodeEnv.delete(p.name.text);
        }
      }
    }
    if (!fnNode.body) return fnNode;
    if (ts.isBlock(fnNode.body)) {
      const nextBody = f.updateBlock(fnNode.body, transformStatementList(fnNode.body.statements, fnEnv, fnNodeEnv, true));
      if (ts.isFunctionDeclaration(fnNode)) {
        return f.updateFunctionDeclaration(fnNode, fnNode.modifiers, fnNode.asteriskToken, fnNode.name, fnNode.typeParameters, fnNode.parameters, fnNode.type, nextBody);
      }
      if (ts.isMethodDeclaration(fnNode)) {
        return f.updateMethodDeclaration(fnNode, fnNode.modifiers, fnNode.asteriskToken, fnNode.name, fnNode.questionToken, fnNode.typeParameters, fnNode.parameters, fnNode.type, nextBody);
      }
      if (ts.isConstructorDeclaration(fnNode)) {
        return f.updateConstructorDeclaration(fnNode, fnNode.modifiers, fnNode.parameters, nextBody);
      }
      if (ts.isFunctionExpression(fnNode)) {
        return f.updateFunctionExpression(fnNode, fnNode.modifiers, fnNode.asteriskToken, fnNode.name, fnNode.typeParameters, fnNode.parameters, fnNode.type, nextBody);
      }
      if (ts.isArrowFunction(fnNode)) {
        return f.updateArrowFunction(fnNode, fnNode.modifiers, fnNode.typeParameters, fnNode.parameters, fnNode.type, fnNode.equalsGreaterThanToken, nextBody);
      }
    } else if (ts.isArrowFunction(fnNode)) {
      const hoisted = [];
      const exprBody = transformExpr(fnNode.body, fnEnv, fnNodeEnv, hoisted, true);
      const nextBody = hoisted.length > 0
        ? f.createBlock([...hoisted, f.createReturnStatement(exprBody)], true)
        : exprBody;
      return f.updateArrowFunction(fnNode, fnNode.modifiers, fnNode.typeParameters, fnNode.parameters, fnNode.type, fnNode.equalsGreaterThanToken, nextBody);
    }
    return fnNode;
  }

  function transformStatement(stmt, env, nodeEnv, hoisted, canHoist) {
    if (ts.isBlock(stmt)) {
      return f.updateBlock(stmt, transformStatementList(stmt.statements, env, nodeEnv, true));
    }
    if (ts.isFunctionDeclaration(stmt)) {
      return transformFunctionLike(stmt, env, nodeEnv);
    }
    if (ts.isClassDeclaration(stmt)) {
      const clsNodeEnv = extractClassNodeBindings(stmt, nodeEnv);
      const nextMembers = stmt.members.map((m) =>
        ts.isMethodDeclaration(m) || ts.isConstructorDeclaration(m) ? transformFunctionLike(m, env, clsNodeEnv) : m,
      );
      return f.updateClassDeclaration(stmt, stmt.modifiers, stmt.name, stmt.typeParameters, stmt.heritageClauses, nextMembers);
    }
    if (ts.isVariableStatement(stmt)) {
      const nextDecls = stmt.declarationList.declarations.map((d) => {
        if (!d.initializer) return d;
        const nextInit = transformExpr(d.initializer, env, nodeEnv, hoisted, canHoist);
        return f.updateVariableDeclaration(d, d.name, d.exclamationToken, d.type, nextInit);
      });
      const updated = f.updateVariableStatement(stmt, stmt.modifiers, f.updateVariableDeclarationList(stmt.declarationList, nextDecls));
      const masked = maskShadowedVars(stmt, env);
      if (masked !== env) {
        env.clear();
        for (const [k, v] of masked) env.set(k, v);
      }
      return updated;
    }
    if (ts.isExpressionStatement(stmt)) {
      return f.updateExpressionStatement(stmt, transformExpr(stmt.expression, env, nodeEnv, hoisted, canHoist));
    }
    if (ts.isReturnStatement(stmt)) {
      if (!stmt.expression) return stmt;
      return f.updateReturnStatement(stmt, transformExpr(stmt.expression, env, nodeEnv, hoisted, canHoist));
    }
    if (ts.isIfStatement(stmt)) {
      const cond = transformExpr(stmt.expression, env, nodeEnv, hoisted, canHoist);
      const thenS = wrapChildBodyStatement(stmt.thenStatement, env, nodeEnv);
      const elseS = stmt.elseStatement ? wrapChildBodyStatement(stmt.elseStatement, env, nodeEnv) : undefined;
      return f.updateIfStatement(stmt, cond, thenS, elseS);
    }
    if (ts.isForStatement(stmt)) {
      const loopEnv = new Map(env);
      const loopNodeEnv = new Map(nodeEnv);
      if (stmt.initializer && ts.isVariableDeclarationList(stmt.initializer)) {
        for (const d of stmt.initializer.declarations) {
          if (ts.isIdentifier(d.name)) {
            loopEnv.delete(d.name.text);
            loopNodeEnv.delete(d.name.text);
          }
        }
      }
      const nextInit = stmt.initializer && ts.isExpression(stmt.initializer)
        ? transformExpr(stmt.initializer, loopEnv, loopNodeEnv, [], false)
        : stmt.initializer;
      const nextCond = stmt.condition ? transformExpr(stmt.condition, loopEnv, loopNodeEnv, [], false) : undefined;
      const nextInc = stmt.incrementor ? transformExpr(stmt.incrementor, loopEnv, loopNodeEnv, [], false) : undefined;
      const nextBody = wrapChildBodyStatement(stmt.statement, loopEnv, loopNodeEnv);
      return f.updateForStatement(stmt, nextInit, nextCond, nextInc, nextBody);
    }
    if (ts.isWhileStatement(stmt)) {
      const nextCond = transformExpr(stmt.expression, env, nodeEnv, [], false);
      const nextBody = wrapChildBodyStatement(stmt.statement, env, nodeEnv);
      return f.updateWhileStatement(stmt, nextCond, nextBody);
    }
    if (ts.isDoStatement(stmt)) {
      const nextBody = wrapChildBodyStatement(stmt.statement, env, nodeEnv);
      const nextCond = transformExpr(stmt.expression, env, nodeEnv, [], false);
      return f.updateDoStatement(stmt, nextBody, nextCond);
    }
    if (ts.isForOfStatement(stmt)) {
      const loopEnv = new Map(env);
      const loopNodeEnv = new Map(nodeEnv);
      const nextExpr = transformExpr(stmt.expression, env, nodeEnv, hoisted, canHoist);
      const nextBody = wrapChildBodyStatement(stmt.statement, loopEnv, loopNodeEnv);
      return f.updateForOfStatement(stmt, stmt.awaitModifier, stmt.initializer, nextExpr, nextBody);
    }
    if (ts.isTryStatement(stmt)) {
      const nextTry = f.updateBlock(stmt.tryBlock, transformStatementList(stmt.tryBlock.statements, env, nodeEnv, true));
      let nextCatch = stmt.catchClause;
      if (stmt.catchClause) {
        const catchEnv = new Map(env);
        const catchNodeEnv = new Map(nodeEnv);
        if (stmt.catchClause.variableDeclaration && ts.isIdentifier(stmt.catchClause.variableDeclaration.name)) {
          catchEnv.delete(stmt.catchClause.variableDeclaration.name.text);
          catchNodeEnv.delete(stmt.catchClause.variableDeclaration.name.text);
        }
        nextCatch = f.updateCatchClause(
          stmt.catchClause,
          stmt.catchClause.variableDeclaration,
          f.updateBlock(stmt.catchClause.block, transformStatementList(stmt.catchClause.block.statements, catchEnv, catchNodeEnv, true)),
        );
      }
      const nextFinally = stmt.finallyBlock
        ? f.updateBlock(stmt.finallyBlock, transformStatementList(stmt.finallyBlock.statements, env, nodeEnv, true))
        : undefined;
      return f.updateTryStatement(stmt, nextTry, nextCatch, nextFinally);
    }
    if (ts.isSwitchStatement(stmt)) {
      const nextDisc = transformExpr(stmt.expression, env, nodeEnv, hoisted, canHoist);
      const nextClauses = stmt.caseBlock.clauses.map((cl) => {
        const nextStmts = transformStatementList(cl.statements, env, nodeEnv, true);
        if (ts.isCaseClause(cl)) {
          return f.updateCaseClause(cl, transformExpr(cl.expression, env, nodeEnv, [], false), nextStmts);
        }
        return f.updateDefaultClause(cl, nextStmts);
      });
      return f.updateSwitchStatement(stmt, nextDisc, f.updateCaseBlock(stmt.caseBlock, nextClauses));
    }
    return stmt;
  }

  let nextStatements = transformStatementList(sf.statements, new Map(), new Map(), true);
  if (scalarizedCount === 0 && inlinedCursorCount === 0) {
    return { code: src, transformed: false, scalarizedCount: 0, inlinedCursorCount: 0 };
  }

  if (usedFastVecIo) {
    const anyType = !isJavaScript ? f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword) : undefined;
    const globalRef = !isJavaScript
      ? f.createAsExpression(f.createIdentifier("globalThis"), f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword))
      : f.createIdentifier("globalThis");
    const helperDecls = [
      f.createVariableDeclaration(
        "_jbvf",
        undefined,
        anyType,
        f.createPropertyAccessExpression(globalRef, "__jsb_vf"),
      ),
      f.createVariableDeclaration(
        "_jbvs",
        undefined,
        anyType,
        f.createConditionalExpression(
          f.createIdentifier("_jbvf"),
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), "s"),
          f.createToken(ts.SyntaxKind.ColonToken),
          f.createNull(),
        ),
      ),
    ];
    for (const [litText, snVar] of internedStringNames.entries()) {
      helperDecls.push(
        f.createVariableDeclaration(
          snVar,
          undefined,
          anyType,
          f.createConditionalExpression(
            f.createBinaryExpression(
              f.createIdentifier("_jbvf"),
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), "isn"),
            ),
            f.createToken(ts.SyntaxKind.QuestionToken),
            f.createCallExpression(
              f.createPropertyAccessExpression(f.createIdentifier("_jbvf"), "isn"),
              undefined,
              [f.createStringLiteral(litText)],
            ),
            f.createToken(ts.SyntaxKind.ColonToken),
            numLit(-1),
          ),
        ),
      );
    }
    const vfHelperStmt = f.createVariableStatement(
      undefined,
      f.createVariableDeclarationList(helperDecls, ts.NodeFlags.Const),
    );
    let insertIdx = 0;
    while (insertIdx < nextStatements.length && ts.isImportDeclaration(nextStatements[insertIdx])) {
      insertIdx += 1;
    }
    nextStatements = [
      ...nextStatements.slice(0, insertIdx),
      vfHelperStmt,
      ...nextStatements.slice(insertIdx),
    ];
  }

  // 在 TypeScript 模块中，若所有值类型引用均已标量化消除，自动清理残留值导入以便无缝进入 Auto-AOT
  if (!isJavaScript) {
    const referencedIds = new Set();
    const collectRefs = (node) => {
      if (!node) return;
      if (ts.isImportDeclaration(node)) return;
      if (ts.isIdentifier(node)) referencedIds.add(node.text);
      ts.forEachChild(node, collectRefs);
    };
    for (const st of nextStatements) collectRefs(st);

    nextStatements = nextStatements
      .map((st) => {
        if (
          ts.isImportDeclaration(st) &&
          st.importClause &&
          !st.importClause.name &&
          st.importClause.namedBindings &&
          ts.isNamedImports(st.importClause.namedBindings)
        ) {
          const keptSpecs = st.importClause.namedBindings.elements.filter((el) => {
            const origName = el.propertyName ? el.propertyName.text : el.name.text;
            const localName = el.name.text;
            if (FAST_VALUE_TYPE_META[origName] && !referencedIds.has(localName)) {
              return false;
            }
            return true;
          });
          if (keptSpecs.length === 0) {
            return null;
          }
          if (keptSpecs.length !== st.importClause.namedBindings.elements.length) {
            return f.updateImportDeclaration(
              st,
              st.modifiers,
              f.updateImportClause(st.importClause, st.importClause.isTypeOnly, undefined, f.createNamedImports(keptSpecs)),
              st.moduleSpecifier,
              st.attributes,
            );
          }
        }
        return st;
      })
      .filter(Boolean);
  }

  const updatedSf = f.updateSourceFile(sf, nextStatements);
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const printed = printer.printFile(updatedSf);
  return {
    code: printed,
    transformed: true,
    scalarizedCount,
    inlinedCursorCount,
    privateFieldScalarizedCount,
  };
}

module.exports = {
  scalarizeTsVectorSource,
  getGodotFastVectorRegistry,
};
