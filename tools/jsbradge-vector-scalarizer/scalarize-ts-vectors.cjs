"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { inlineStructCursorsInSourceFile } = require("./inline-struct-cursors.cjs");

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

// 从生成的 Godot 4.6.2 完整 API 注册表与类型 ID 表构建零硬编码向量方法/属性索引（仅首次加载一次）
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
    path.resolve(__dirname, "../../libs/jsbradge/generated/godot.typed.ids.js"),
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

  // 每个类自身声明的向量方法与属性表
  const parentByClass = new Map();
  const readMethodsByClass = new Map();  // className -> Map<jsMethodName, { dim, declCid, mid }>
  const writeMethodsByClass = new Map(); // className -> Map<jsMethodName, { dim, declCid, mid }>
  const rawMethodsByClass = new Map();   // className -> Map<godotMethodName, { getDim, setDim, declCid, mid }>
  const rawPropsByClass = new Map();     // className -> Array<{ jsPropName, dim, getter, setter }>
  const propsByClass = new Map();        // className -> Map<jsPropName, { dim, getDeclCid, getMid, setDeclCid, setMid }>

  const ensureMap = (outer, key) => {
    let m = outer.get(key);
    if (!m) {
      m = new Map();
      outer.set(key, m);
    }
    return m;
  };

  // 先填充核心基类默认拓扑（保障独立导出套件脱离 .generated 目录仍 100% 可用）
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
  parentByClass.set("Node3D", "Node");
  parentByClass.set("Node2D", "CanvasItem");
  parentByClass.set("Control", "CanvasItem");
  for (const [sub, base] of seedSubclasses) parentByClass.set(sub, base);

  const registerFallbackPropAndMethods = (clsName, dim, propSnake, getSnake, setSnake) => {
    const declCid = classIds.get(clsName) || 0;
    const getMid = methodIds.get(`${clsName}.${getSnake}`) || 0;
    const setMid = methodIds.get(`${clsName}.${setSnake}`) || 0;
    if (!declCid) return;
    if (getMid) {
      ensureMap(readMethodsByClass, clsName).set(godotSnakeToJsCamel(getSnake), { dim, declCid, mid: getMid });
      ensureMap(rawMethodsByClass, clsName).set(getSnake, { getDim: dim, setDim: 0, declCid, mid: getMid });
    }
    if (setMid) {
      ensureMap(writeMethodsByClass, clsName).set(godotSnakeToJsCamel(setSnake), { dim, declCid, mid: setMid });
      ensureMap(rawMethodsByClass, clsName).set(setSnake, { getDim: 0, setDim: dim, declCid, mid: setMid });
    }
    if (propSnake && (getMid || setMid)) {
      ensureMap(propsByClass, clsName).set(godotSnakeToJsCamel(propSnake), {
        dim,
        getDeclCid: getMid ? declCid : 0,
        getMid,
        setDeclCid: setMid ? declCid : 0,
        setMid,
      });
    }
  };

  registerFallbackPropAndMethods("Node3D", 3, "position", "get_position", "set_position");
  registerFallbackPropAndMethods("Node3D", 3, "global_position", "get_global_position", "set_global_position");
  registerFallbackPropAndMethods("Node3D", 3, "rotation", "get_rotation", "set_rotation");
  registerFallbackPropAndMethods("Node3D", 3, "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("Node2D", 2, "position", "get_position", "set_position");
  registerFallbackPropAndMethods("Node2D", 2, "global_position", "get_global_position", "set_global_position");
  registerFallbackPropAndMethods("Node2D", 2, "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("Control", 2, "position", "get_position", "set_position");
  registerFallbackPropAndMethods("Control", 2, "global_position", "get_global_position", "set_global_position");
  registerFallbackPropAndMethods("Control", 2, "scale", "get_scale", "set_scale");
  registerFallbackPropAndMethods("CharacterBody3D", 3, "velocity", "get_velocity", "set_velocity");

  // 若存在完整 API 注册表，自动覆盖扫描全量 1000+ Godot 类的所有非虚 Vector2 / Vector3 方法与属性
  const registryCandidates = [
    repoRoot ? path.join(repoRoot, ".generated/godot-full-api-registry/godot-full-api-registry.json") : "",
    path.resolve(__dirname, "../../.generated/godot-full-api-registry/godot-full-api-registry.json"),
  ].filter(Boolean);

  for (const regPath of registryCandidates) {
    try {
      if (!fs.existsSync(regPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(regPath, "utf8"));
      if (!parsed || !Array.isArray(parsed.classes)) continue;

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
            if (args.length === 0 && (m.returnType === "Vector2" || m.returnType === "Vector3")) {
              const dim = m.returnType === "Vector3" ? 3 : 2;
              ensureMap(readMethodsByClass, cls.name).set(jsName, { dim, declCid, mid });
              ensureMap(rawMethodsByClass, cls.name).set(m.name, { getDim: dim, setDim: 0, declCid, mid });
            } else if (
              args.length === 1 &&
              args[0] &&
              args[0].defaultValue === null &&
              m.returnType === "void" &&
              (args[0].type === "Vector2" || args[0].type === "Vector3")
            ) {
              const dim = args[0].type === "Vector3" ? 3 : 2;
              ensureMap(writeMethodsByClass, cls.name).set(jsName, { dim, declCid, mid });
              ensureMap(rawMethodsByClass, cls.name).set(m.name, { getDim: 0, setDim: dim, declCid, mid });
            }
          }
        }

        if (Array.isArray(cls.properties)) {
          const propList = [];
          for (const p of cls.properties) {
            if (!p || !p.name || p.index !== null || (p.type !== "Vector2" && p.type !== "Vector3")) continue;
            const jsPropName = godotSnakeToJsCamel(p.name);
            if (!jsPropName) continue;
            propList.push({
              jsPropName,
              dim: p.type === "Vector3" ? 3 : 2,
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
          const getOk = gm && gm.getDim === p.dim;
          const setOk = sm && sm.setDim === p.dim;
          if (getOk || setOk) {
            pm.set(p.jsPropName, {
              dim: p.dim,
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
    resolveReadMethod(className, jsMethodName, hintDim) {
      const targetCls =
        className || (hintDim === 3 && UNTYPED_3D_TRANSFORM_METHODS.has(jsMethodName) ? "Node3D" : "");
      if (!targetCls) return null;
      const entry = lookupInHierarchy(readMethodsByClass, targetCls, jsMethodName);
      if (!entry) return null;
      if (hintDim && entry.dim !== hintDim) return null;
      return {
        dim: entry.dim,
        vfOp: entry.dim === 3 ? "gv3" : "gv2",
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
        vfOp: entry.dim === 3 ? "gv3" : "gv2",
        declCid: entry.getDeclCid,
        mid: entry.getMid,
      };
    },
    peekWriteMethodDim(className, jsMethodName) {
      if (!className) return 0;
      const entry = lookupInHierarchy(writeMethodsByClass, className, jsMethodName);
      return entry ? entry.dim : 0;
    },
    resolveWriteMethod(className, jsMethodName, dim) {
      const targetCls =
        className || (dim === 3 && UNTYPED_3D_TRANSFORM_METHODS.has(jsMethodName) ? "Node3D" : "");
      if (!targetCls) return null;
      const entry = lookupInHierarchy(writeMethodsByClass, targetCls, jsMethodName);
      if (!entry || entry.dim !== dim) return null;
      return {
        dim: entry.dim,
        vfOp: entry.dim === 3 ? "sv3" : "sv2",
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
        vfOp: entry.dim === 3 ? "sv3" : "sv2",
        declCid: entry.setDeclCid,
        mid: entry.setMid,
      };
    },
  });

  return cachedFastVectorRegistry;
}

/**
 * 编译期向量标量替换（SROA）、Node2D/Node3D 逃逸安全跨界直传与 `defineStruct` 游标静默内联器。
 *
 * 在不改变任何业务 TypeScript 写法、不引入可变单例引用污染的前提下：
 * 1. 将热点循环内的 `Vector2` / `Vector3` 链式运算与非逃逸局部变量拆解为栈上标量；
 * 2. 将非逃逸的节点 `getPosition/setPosition/position/...` 静默重写至 V8 Fast API 标量通道（逃逸时自动保留原对象）；
 * 3. 将非逃逸的 `defineStruct` 游标静默内联为底层预分配 TypedArray 索引并外提计数循环边界检查。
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
  const hasVecKeyword = src.includes("Vector2") || src.includes("Vector3");
  const hasHostCandidate =
    !pureMathOnly &&
    (src.includes("defineStruct") ||
      src.includes(".cursor(") ||
      src.includes("GodotBehaviour") ||
      src.includes("gdclass") ||
      src.includes("Position") ||
      src.includes("Rotation") ||
      src.includes("Scale") ||
      src.includes("Velocity") ||
      src.includes(".position") ||
      src.includes(".globalPosition") ||
      src.includes(".rotation") ||
      src.includes(".scale") ||
      src.includes(".velocity"));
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
      // 重新解析以刷新全部新建 AST 节点的 parent 指针，供第二阶段逃逸分析精确判定
      sf = ts.createSourceFile(fileName, midText, ts.ScriptTarget.ES2022, true, scriptKind);
    }
  }

  const vecReg = !pureMathOnly && allowFastVecIo ? getGodotFastVectorRegistry(repoRoot) : null;
  let tempIdCounter = 0;
  let scalarizedCount = 0;
  let usedFastVecIo = false;

  // 检测当前模块内可用的 Vector2 / Vector3 构造器表达式（供跨界写回退分支构造兜底实例）
  let defaultVec2CtorFactory = null;
  let defaultVec3CtorFactory = null;
  function detectModuleVectorConstructors() {
    function scan(n) {
      if (!n) return;
      if (ts.isImportSpecifier(n)) {
        const orig = n.propertyName ? n.propertyName.text : n.name.text;
        const local = n.name.text;
        if (orig === "Vector2" && !defaultVec2CtorFactory) {
          defaultVec2CtorFactory = () => f.createIdentifier(local);
        } else if (orig === "Vector3" && !defaultVec3CtorFactory) {
          defaultVec3CtorFactory = () => f.createIdentifier(local);
        }
      }
      const m = matchVectorCtorExpr(n);
      if (m) {
        if (m.dim === 2 && !defaultVec2CtorFactory) defaultVec2CtorFactory = m.ctorFactory;
        if (m.dim === 3 && !defaultVec3CtorFactory) defaultVec3CtorFactory = m.ctorFactory;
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
    const id = `${prefix}${tempIdCounter++}`;
    return id;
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

  // 匹配 `Vector2`, `Vector3`, `godot_1.Vector2`, `godot_1.Vector3`
  function matchVectorCtorExpr(expr) {
    const u = unwrapParens(expr);
    if (!u) return null;
    if (ts.isIdentifier(u)) {
      if (u.text === "Vector2") return { dim: 2, ctorFactory: () => f.createIdentifier("Vector2") };
      if (u.text === "Vector3") return { dim: 3, ctorFactory: () => f.createIdentifier("Vector3") };
    }
    if (ts.isPropertyAccessExpression(u) && ts.isIdentifier(u.expression)) {
      const ns = u.expression.text;
      const prop = u.name.text;
      if (prop === "Vector2") {
        return {
          dim: 2,
          ctorFactory: () => f.createPropertyAccessExpression(f.createIdentifier(ns), "Vector2"),
        };
      }
      if (prop === "Vector3") {
        return {
          dim: 3,
          ctorFactory: () => f.createPropertyAccessExpression(f.createIdentifier(ns), "Vector3"),
        };
      }
    }
    return null;
  }

  detectModuleVectorConstructors();

  function fallbackCtorFactoryForDim(dim) {
    return dim === 3 ? defaultVec3CtorFactory : defaultVec2CtorFactory;
  }

  function cloneCtorFromInfo(info) {
    if (info && typeof info.ctorFactory === "function") {
      return info.ctorFactory();
    }
    const fb = fallbackCtorFactoryForDim(info.dim);
    if (fb) return fb();
    return f.createIdentifier(info.dim === 3 ? "Vector3" : "Vector2");
  }

  function matchNodeVecReadSpec(expr, nodeEnv, hintDim) {
    if (pureMathOnly || !vecReg) return null;
    const u = unwrapParens(expr);
    if (!u) return null;

    // 匹配任意 Godot 类零参非虚向量方法（如 getPosition() / getGlobalPosition() / getVelocity()）
    if (
      ts.isCallExpression(u) &&
      u.arguments.length === 0 &&
      ts.isPropertyAccessExpression(u.expression)
    ) {
      const mName = u.expression.name.text;
      const recvExpr = u.expression.expression;
      const nClass = resolveNodeExprKind(recvExpr, nodeEnv);
      if (nClass === NON_GODOT_TYPE) return null;
      const resolved = vecReg.resolveReadMethod(nClass, mName, hintDim);
      if (!resolved) return null;
      return {
        dim: resolved.dim,
        vfOp: resolved.vfOp,
        declCid: resolved.declCid,
        mid: resolved.mid,
        recvExpr,
        memberName: mName,
        isProperty: false,
        ctorFactory: fallbackCtorFactoryForDim(resolved.dim),
      };
    }

    // 匹配已知 Godot 类接收者上的向量属性（如 position / globalPosition / scale / velocity / offset）
    if (ts.isPropertyAccessExpression(u)) {
      const pName = u.name.text;
      const recvExpr = u.expression;
      const nClass = resolveNodeExprKind(recvExpr, nodeEnv);
      if (!nClass || nClass === NON_GODOT_TYPE) return null;
      const resolved = vecReg.resolveReadProperty(nClass, pName);
      if (!resolved) return null;
      if (hintDim && resolved.dim !== hintDim) return null;
      return {
        dim: resolved.dim,
        vfOp: resolved.vfOp,
        declCid: resolved.declCid,
        mid: resolved.mid,
        recvExpr,
        memberName: pName,
        isProperty: true,
        ctorFactory: fallbackCtorFactoryForDim(resolved.dim),
      };
    }

    return null;
  }

  // 快速维度探测（不触发语句提升）
  function probeVecExprDimension(expr, envMap, nodeEnv, hintDim = 0) {
    const u = unwrapParens(expr);
    if (!u) return null;

    if (ts.isIdentifier(u)) {
      const bound = envMap.get(u.text);
      return bound ? { dim: bound.dim, ctorFactory: bound.ctorFactory, isBareNodeRead: false } : null;
    }

    if (ts.isNewExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (!m) return null;
      const argc = u.arguments ? u.arguments.length : 0;
      if (argc !== 0 && argc !== m.dim) return null;
      if (u.arguments && u.arguments.some((a) => ts.isSpreadElement(a))) return null;
      return { dim: m.dim, ctorFactory: m.ctorFactory, isBareNodeRead: false };
    }

    if (ts.isPropertyAccessExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (m) {
        const cname = u.name.text;
        if (m.dim === 2 && Object.prototype.hasOwnProperty.call(VEC2_CONSTANTS, cname)) {
          return { dim: 2, ctorFactory: m.ctorFactory, isBareNodeRead: false };
        }
        if (m.dim === 3 && Object.prototype.hasOwnProperty.call(VEC3_CONSTANTS, cname)) {
          return { dim: 3, ctorFactory: m.ctorFactory, isBareNodeRead: false };
        }
      }
      const propRead = matchNodeVecReadSpec(u, nodeEnv, hintDim);
      if (propRead) {
        return { dim: propRead.dim, ctorFactory: propRead.ctorFactory, isBareNodeRead: true };
      }
      return null;
    }

    if (ts.isCallExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      if (u.arguments.some((a) => ts.isSpreadElement(a))) return null;
      const directNodeRead = matchNodeVecReadSpec(u, nodeEnv, hintDim);
      if (directNodeRead) {
        return { dim: directNodeRead.dim, ctorFactory: directNodeRead.ctorFactory, isBareNodeRead: true };
      }

      const mname = u.expression.name.text;
      const args = u.arguments;
      // 若一侧参数维度已知（如 node.getPosition().add(vec3)），反向提供维度提示
      let argHintDim = hintDim;
      if (
        (mname === "add" || mname === "sub" || mname === "min" || mname === "max" || mname === "lerp" || mname === "cross") &&
        args.length >= 1
      ) {
        const argInfo = probeVecExprDimension(args[0], envMap, nodeEnv, 0);
        if (argInfo) argHintDim = argInfo.dim;
      }

      const recvInfo = probeVecExprDimension(u.expression.expression, envMap, nodeEnv, argHintDim);
      if (!recvInfo) return null;
      const outInfo = { dim: recvInfo.dim, ctorFactory: recvInfo.ctorFactory, isBareNodeRead: false };
      if (mname === "neg" || mname === "abs" || mname === "floor" || mname === "ceil" || mname === "round" || mname === "normalized") {
        return args.length === 0 ? outInfo : null;
      }
      if (mname === "scale" || mname === "minf" || mname === "maxf") {
        return args.length === 1 && !probeVecExprDimension(args[0], envMap, nodeEnv, 0) ? outInfo : null;
      }
      if (mname === "clampf") {
        return args.length === 2 ? outInfo : null;
      }
      if (mname === "add" || mname === "sub" || mname === "min" || mname === "max") {
        if (args.length !== 1) return null;
        const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim);
        return r && r.dim === recvInfo.dim ? outInfo : null;
      }
      if (mname === "mul" || mname === "div") {
        if (args.length !== 1) return null;
        const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim);
        if (r && r.dim !== recvInfo.dim) return null;
        return outInfo;
      }
      if (mname === "lerp") {
        if (args.length !== 2) return null;
        const r = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim);
        return r && r.dim === recvInfo.dim ? outInfo : null;
      }
      if (mname === "clamp") {
        if (args.length !== 2) return null;
        const lo = probeVecExprDimension(args[0], envMap, nodeEnv, recvInfo.dim);
        const hi = probeVecExprDimension(args[1], envMap, nodeEnv, recvInfo.dim);
        return lo && hi && lo.dim === recvInfo.dim && hi.dim === recvInfo.dim ? outInfo : null;
      }
      if (mname === "cross" && recvInfo.dim === 3) {
        if (args.length !== 1) return null;
        const r = probeVecExprDimension(args[0], envMap, nodeEnv, 3);
        return r && r.dim === 3 ? outInfo : null;
      }
    }

    return null;
  }

  // 局部变量逃逸与可变性静态分析（若变量发生任何逃逸，立刻返回 false 保持真实对象语义）
  function canScalarizeLocalVariable(varName, isLet, expectedDim, followingStmts, baseEnv, nodeEnv, requireNonEscaping) {
    let safe = true;
    const rootTrialEnv = new Map(baseEnv);
    rootTrialEnv.set(varName, { dim: expectedDim, ctorFactory: fallbackCtorFactoryForDim(expectedDim) });

    function registerStmtDeclarationsInEnv(st, targetEnv) {
      if (!ts.isVariableStatement(st)) return false;
      let shadowsTarget = false;
      for (const decl of st.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        if (decl.name.text === varName) {
          shadowsTarget = true;
          continue;
        }
        let declHintDim = 0;
        if (decl.type && ts.isTypeReferenceNode(decl.type) && ts.isIdentifier(decl.type.typeName)) {
          const tn = decl.type.typeName.text;
          if (tn === "Vector2") declHintDim = 2;
          else if (tn === "Vector3") declHintDim = 3;
        }
        if (decl.initializer) {
          const info = probeVecExprDimension(decl.initializer, targetEnv, nodeEnv, declHintDim);
          if (info) {
            targetEnv.set(decl.name.text, { dim: info.dim, ctorFactory: info.ctorFactory });
            continue;
          }
        }
        if (declHintDim === 2 || declHintDim === 3) {
          targetEnv.set(decl.name.text, { dim: declHintDim, ctorFactory: fallbackCtorFactoryForDim(declHintDim) });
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
            const rhsInfo = probeVecExprDimension(node.right, scopeEnv, nodeEnv, expectedDim);
            if (!rhsInfo || rhsInfo.dim !== expectedDim) {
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
        const allowedProps = expectedDim === 3 ? ["x", "y", "z"] : ["x", "y"];
        if (allowedProps.includes(prop)) {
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

      // 若要求严格无逃逸（例如由 getPosition() 初始化且未导入 Vector3 构造器，或避免不必要拆合），检查裸标识符逃逸
      if (requireNonEscaping && ts.isIdentifier(node) && node.text === varName) {
        const p = node.parent;
        const isPropRecv = p && ts.isPropertyAccessExpression(p) && p.expression === node;
        // 允许作为向量运算参数（如 target.sub(v)）或受支持的跨界写方法参数（如 owner.setPosition(v)）
        let isConsumedByVecOp = false;
        if (p && ts.isCallExpression(p) && p.arguments.includes(node) && ts.isPropertyAccessExpression(p.expression)) {
          const calleeProp = p.expression.name.text;
          if (probeVecExprDimension(p.expression.expression, scopeEnv, nodeEnv, expectedDim)) {
            isConsumedByVecOp = true;
          } else if (
            !pureMathOnly &&
            NODE_VEC_SET_METHODS[calleeProp] &&
            p.arguments.length === 1 &&
            p.parent &&
            ts.isExpressionStatement(p.parent) &&
            Boolean(fallbackCtorFactoryForDim(expectedDim))
          ) {
            isConsumedByVecOp = true;
          }
        } else if (
          !pureMathOnly &&
          p &&
          ts.isBinaryExpression(p) &&
          p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          p.right === node &&
          p.parent &&
          ts.isExpressionStatement(p.parent) &&
          ts.isPropertyAccessExpression(p.left) &&
          NODE_VEC_SET_PROPS[p.left.name.text] &&
          resolveNodeExprKind(p.left.expression, nodeEnv) &&
          Boolean(fallbackCtorFactoryForDim(expectedDim))
        ) {
          isConsumedByVecOp = true;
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

    // 形式 A：单向量参数非虚方法调用（如 recv.setPosition(vecExpr); / setVelocity(vecExpr);）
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

      const hoisted = [];
      const argProbe = probeVecExprDimension(expr.arguments[0], env, nodeEnv, hintDim);
      if (!argProbe) return null;
      const dim = argProbe.dim;
      const resolved = vecReg.resolveWriteMethod(nClass, mName, dim);
      if (!resolved) return null;
      const ctorFn = argProbe.ctorFactory || fallbackCtorFactoryForDim(dim);
      if (!ctorFn) return null;

      // 严格保持 JS 从左到右一次求值顺序：先求值接收者，再求值各向量分量
      const recvVal = ensureSingleEval(transformExpr(recvRaw, env, nodeEnv, hoisted, true), hoisted, true);
      const vecVal = lowerVecExpr(expr.arguments[0], env, nodeEnv, hoisted, true, dim);
      if (!vecVal || vecVal.dim !== dim) return null;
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
        [f.createNewExpression(ctorFn(), undefined, compVals)],
      );
      return [
        ...hoisted,
        f.createExpressionStatement(f.createBinaryExpression(fastGuard, ts.SyntaxKind.BarBarToken, slowFallback)),
      ];
    }

    // 形式 B：已知 Godot 类接收者上的向量属性赋值（如 recv.position = vecExpr; / recv.velocity = vecExpr;）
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
      const expectedDim = resolved.dim;

      const hoisted = [];
      const argProbe = probeVecExprDimension(expr.right, env, nodeEnv, expectedDim);
      if (!argProbe || argProbe.dim !== expectedDim) return null;
      const ctorFn = argProbe.ctorFactory || fallbackCtorFactoryForDim(expectedDim);
      if (!ctorFn) return null;

      const recvVal = ensureSingleEval(transformExpr(recvRaw, env, nodeEnv, hoisted, true), hoisted, true);
      const vecVal = lowerVecExpr(expr.right, env, nodeEnv, hoisted, true, expectedDim);
      if (!vecVal || vecVal.dim !== expectedDim) return null;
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
          f.createNewExpression(ctorFn(), undefined, compVals),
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

      // 跟踪局部 const 节点引用（例如 const owner = this.owner; 或 const n: Node3D = ...）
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

      // 检测单变量声明 `const v = <vecExpr>` / `let v = <vecExpr>` 进行 SROA 标量替换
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
          let hintDim = 0;
          if (decl.type && ts.isTypeReferenceNode(decl.type) && ts.isIdentifier(decl.type.typeName)) {
            if (decl.type.typeName.text === "Vector2") hintDim = 2;
            else if (decl.type.typeName.text === "Vector3") hintDim = 3;
          }
          const vecInfo = probeVecExprDimension(decl.initializer, env, nodeEnv, hintDim);
          // 对裸节点读取（如 const p = owner.getPosition()），要求 p 绝不逃逸才拆解，逃逸时直接保留原调用零额外开销
          const mustNotEscape = Boolean(vecInfo && (vecInfo.isBareNodeRead || !vecInfo.ctorFactory));
          if (
            vecInfo &&
            canScalarizeLocalVariable(varName, isLet, vecInfo.dim, remaining, env, nodeEnv, mustNotEscape)
          ) {
            const hoisted = [];
            const initComps = lowerVecExpr(decl.initializer, env, nodeEnv, hoisted, true, vecInfo.dim);
            if (initComps) {
              scalarizedCount += 1;
              const compSuffixes = vecInfo.dim === 3 ? ["x", "y", "z"] : ["x", "y"];
              const compVarNames = compSuffixes.map((sfx) => `_jbv_${varName}_${sfx}_${tempIdCounter++}`);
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
                ctorFactory: initComps.ctorFactory || fallbackCtorFactoryForDim(vecInfo.dim),
                compVars: compVarNames,
                isLet,
              });
              continue;
            }
          }
        }
      }

      // 检测已标量化 let 变量的独立重赋值 `v = <vecExpr>;`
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
          const rhsVec = lowerVecExpr(stmt.expression.right, env, nodeEnv, hoisted, true, bound.dim);
          if (rhsVec && rhsVec.dim === bound.dim) {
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

      // 检测节点跨界向量写入 `owner.setPosition(vecExpr)` 或 `owner.position = vecExpr`
      if (allowHoisting) {
        const fastWriteStmts = tryLowerNodeVecWriteStatement(stmt, env, nodeEnv);
        if (fastWriteStmts) {
          outStmts.push(...fastWriteStmts);
          continue;
        }
      }

      // 检测 `<vecExpr>.toTypedBuffer(target, offset);`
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
        const recvVec = lowerVecExpr(stmt.expression.expression.expression, env, nodeEnv, hoisted, true, 0);
        if (recvVec) {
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
    const propNames = readSpec.dim === 3 ? ["x", "y", "z"] : ["x", "y"];
    const comps = propNames.map((prop, cIdx) =>
      f.createConditionalExpression(
        f.createIdentifier(okVar),
        f.createToken(ts.SyntaxKind.QuestionToken),
        f.createElementAccessExpression(f.createIdentifier("_jbvs"), numLit(cIdx)),
        f.createToken(ts.SyntaxKind.ColonToken),
        f.createPropertyAccessExpression(f.createIdentifier(fbVar), prop),
      ),
    );

    return {
      dim: readSpec.dim,
      comps,
      ctorFactory: readSpec.ctorFactory,
    };
  }

  // 将向量表达式拆解为 `{ dim, comps: Expression[], ctorFactory }`，零中间 Vector 对象分配
  function lowerVecExpr(expr, env, nodeEnv, hoisted, canHoist, hintDim = 0) {
    const u = unwrapParens(expr);
    if (!u) return null;

    if (ts.isIdentifier(u)) {
      const bound = env.get(u.text);
      if (!bound) return null;
      return {
        dim: bound.dim,
        comps: bound.compVars.map((vn) => f.createIdentifier(vn)),
        ctorFactory: bound.ctorFactory,
      };
    }

    if (ts.isNewExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (!m) return null;
      const args = u.arguments || [];
      if (args.some((a) => ts.isSpreadElement(a))) return null;
      if (args.length === 0) {
        return {
          dim: m.dim,
          comps: Array.from({ length: m.dim }, () => numLit(0)),
          ctorFactory: m.ctorFactory,
        };
      }
      if (args.length === m.dim) {
        return {
          dim: m.dim,
          comps: args.map((a) => transformExpr(a, env, nodeEnv, hoisted, canHoist)),
          ctorFactory: m.ctorFactory,
        };
      }
      return null;
    }

    if (ts.isPropertyAccessExpression(u)) {
      const m = matchVectorCtorExpr(u.expression);
      if (m) {
        const cname = u.name.text;
        const vals = m.dim === 2 ? VEC2_CONSTANTS[cname] : VEC3_CONSTANTS[cname];
        if (vals) {
          return {
            dim: m.dim,
            comps: vals.map((v) => numLit(v)),
            ctorFactory: m.ctorFactory,
          };
        }
      }
      if (canHoist) {
        const propRead = matchNodeVecReadSpec(u, nodeEnv, hintDim);
        if (propRead) {
          return emitNodeVecReadComps(propRead, env, nodeEnv, hoisted);
        }
      }
      return null;
    }

    if (ts.isCallExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      if (u.arguments.some((a) => ts.isSpreadElement(a))) return null;

      if (canHoist) {
        const directNodeRead = matchNodeVecReadSpec(u, nodeEnv, hintDim);
        if (directNodeRead) {
          return emitNodeVecReadComps(directNodeRead, env, nodeEnv, hoisted);
        }
      }

      const mname = u.expression.name.text;
      const args = u.arguments;
      let recvHint = hintDim;
      if (
        (mname === "add" || mname === "sub" || mname === "min" || mname === "max" || mname === "lerp" || mname === "cross") &&
        args.length >= 1
      ) {
        const rhsProbe = probeVecExprDimension(args[0], env, nodeEnv, 0);
        if (rhsProbe) recvHint = rhsProbe.dim;
      }

      const recv = lowerVecExpr(u.expression.expression, env, nodeEnv, hoisted, canHoist, recvHint);
      if (!recv) return null;
      const dim = recv.dim;
      const ctorFactory = recv.ctorFactory || fallbackCtorFactoryForDim(dim);

      if (mname === "neg" && args.length === 0) {
        return {
          dim,
          comps: recv.comps.map((c) => f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, c)),
          ctorFactory,
        };
      }
      if ((mname === "abs" || mname === "floor" || mname === "ceil" || mname === "round") && args.length === 0) {
        return {
          dim,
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
          comps: ac.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, invVar)),
          ctorFactory,
        };
      }
      if ((mname === "add" || mname === "sub") && args.length === 1) {
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim);
        if (!rhs || rhs.dim !== dim) return null;
        const tok = mname === "add" ? ts.SyntaxKind.PlusToken : ts.SyntaxKind.MinusToken;
        return {
          dim,
          comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
          ctorFactory: ctorFactory || rhs.ctorFactory,
        };
      }
      if ((mname === "min" || mname === "max") && args.length === 1) {
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim);
        if (!rhs || rhs.dim !== dim) return null;
        return {
          dim,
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
          comps: recv.comps.map((c) => mathCall(mathFn, [c, s])),
          ctorFactory,
        };
      }
      if (mname === "scale" && args.length === 1) {
        if (!canHoist && !isTrivialPureAtom(args[0])) return null;
        const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
        return {
          dim,
          comps: recv.comps.map((c) => bin(c, ts.SyntaxKind.AsteriskToken, s)),
          ctorFactory,
        };
      }
      if ((mname === "mul" || mname === "div") && args.length === 1) {
        const tok = mname === "mul" ? ts.SyntaxKind.AsteriskToken : ts.SyntaxKind.SlashToken;
        if (probeVecExprDimension(args[0], env, nodeEnv, dim)) {
          const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, canHoist, dim);
          if (!rhs || rhs.dim !== dim) return null;
          return {
            dim,
            comps: recv.comps.map((c, i) => bin(c, tok, rhs.comps[i])),
            ctorFactory: ctorFactory || rhs.ctorFactory,
          };
        }
        if (!canHoist && !isTrivialPureAtom(args[0])) return null;
        const s = ensureSingleEval(transformExpr(args[0], env, nodeEnv, hoisted, canHoist), hoisted, canHoist);
        return {
          dim,
          comps: recv.comps.map((c) => bin(c, tok, s)),
          ctorFactory,
        };
      }
      if (mname === "lerp" && args.length === 2) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, dim);
        if (!rhs || rhs.dim !== dim) return null;
        const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
        const w = ensureSingleEval(transformExpr(args[1], env, nodeEnv, hoisted, true), hoisted, true);
        return {
          dim,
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
          comps: ac.map((a) => mathCall("min", [mathCall("max", [a, lo]), hi])),
          ctorFactory,
        };
      }
      if (mname === "clamp" && args.length === 2) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const loVec = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, dim);
        const hiVec = lowerVecExpr(args[1], env, nodeEnv, hoisted, true, dim);
        if (!loVec || !hiVec || loVec.dim !== dim || hiVec.dim !== dim) return null;
        return {
          dim,
          comps: ac.map((a, i) => mathCall("min", [mathCall("max", [a, loVec.comps[i]]), hiVec.comps[i]])),
          ctorFactory,
        };
      }
      if (mname === "cross" && dim === 3 && args.length === 1) {
        if (!canHoist) return null;
        const ac = ensureSingleEvalComps(recv.comps, hoisted, true);
        const rhs = lowerVecExpr(args[0], env, nodeEnv, hoisted, true, 3);
        if (!rhs || rhs.dim !== 3) return null;
        const bc = ensureSingleEvalComps(rhs.comps, hoisted, true);
        return {
          dim: 3,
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

  function transformExpr(expr, env, nodeEnv, hoisted, canHoist) {
    if (!expr) return expr;

    // 1. 标量分量读取：<vecExpr>.x / .y / .z（包括 owner.getPosition().x 等直接分量提取）
    if (ts.isPropertyAccessExpression(expr)) {
      const prop = expr.name.text;
      if (prop === "x" || prop === "y" || prop === "z") {
        const subHoisted = [];
        const vec = lowerVecExpr(expr.expression, env, nodeEnv, subHoisted, canHoist, prop === "z" ? 3 : 0);
        if (vec && (prop !== "z" || vec.dim === 3)) {
          const compIdx = prop === "x" ? 0 : prop === "y" ? 1 : 2;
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

    // 2. 产生标量的向量方法（dot, length, lengthSquared, distanceTo, distanceSquaredTo, 2D cross）
    if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && !expr.arguments.some((a) => ts.isSpreadElement(a))) {
      const mname = expr.expression.name.text;
      const args = expr.arguments;

      if ((mname === "lengthSquared" || mname === "length") && args.length === 0 && canHoist) {
        const subHoisted = [];
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, 0);
        if (recv) {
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

      if (mname === "dot" && args.length === 1 && canHoist) {
        const subHoisted = [];
        const argProbe = probeVecExprDimension(args[0], env, nodeEnv, 0);
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, argProbe ? argProbe.dim : 0);
        const rhs = recv ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, recv.dim) : null;
        if (recv && rhs && recv.dim === rhs.dim) {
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
        const argProbe = probeVecExprDimension(args[0], env, nodeEnv, 0);
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, argProbe ? argProbe.dim : 0);
        const rhs = recv ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, recv.dim) : null;
        if (recv && rhs && recv.dim === rhs.dim) {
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
        const recv = lowerVecExpr(expr.expression.expression, env, nodeEnv, subHoisted, true, 2);
        const rhs = recv && recv.dim === 2 ? lowerVecExpr(args[0], env, nodeEnv, subHoisted, true, 2) : null;
        if (recv && rhs && recv.dim === 2 && rhs.dim === 2) {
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
    }

    // 3. 逃逸向量表达式折叠（注意：裸节点读取如 return owner.getPosition() 直接保持原样，不拆解再重装）
    const u = unwrapParens(expr);
    const probeInfo = ts.isCallExpression(u) ? probeVecExprDimension(u, env, nodeEnv, 0) : null;
    const isCompoundChain = Boolean(probeInfo && !probeInfo.isBareNodeRead && (probeInfo.ctorFactory || fallbackCtorFactoryForDim(probeInfo.dim)));
    const isEscapingScalarizedId = ts.isIdentifier(u) && env.has(u.text);
    if (isCompoundChain || isEscapingScalarizedId) {
      const subHoisted = [];
      const lowered = lowerVecExpr(u, env, nodeEnv, subHoisted, canHoist, 0);
      if (lowered && (lowered.ctorFactory || fallbackCtorFactoryForDim(lowered.dim))) {
        hoisted.push(...subHoisted);
        if (isCompoundChain) scalarizedCount += 1;
        return f.createNewExpression(cloneCtorFromInfo(lowered), undefined, lowered.comps);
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

    function visitSubNode(node) {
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

    // 1. 解析 extends GodotBehaviour<T> 或直接 extends Node3D / Node2D / Control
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

    // 2. 解析 @gdclass({ base: "Node3D" }) 装饰器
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

    // 3. 解析带显式节点类型注解的类成员属性（如 target!: Node3D）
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
      const nextMembers = stmt.members.map((m) => (ts.isMethodDeclaration(m) ? transformFunctionLike(m, env, clsNodeEnv) : m));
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

  // 若模块启用了 V8 节点向量直传通道，在导入语句之后注入模块级一次性绑定（零循环内全局查找开销）
  if (usedFastVecIo) {
    const anyType = !isJavaScript ? f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword) : undefined;
    const globalRef = !isJavaScript
      ? f.createAsExpression(f.createIdentifier("globalThis"), f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword))
      : f.createIdentifier("globalThis");
    const vfHelperStmt = f.createVariableStatement(
      undefined,
      f.createVariableDeclarationList(
        [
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
        ],
        ts.NodeFlags.Const,
      ),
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

  // 在纯数学 TypeScript 模块中，若所有 Vector2 / Vector3 值引用均已标量化消除，自动清理残留值导入，以便无缝进入 Auto-AOT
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
            const localName = el.name.text;
            if ((localName === "Vector2" || localName === "Vector3") && !referencedIds.has(localName)) {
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
  };
}

module.exports = {
  scalarizeTsVectorSource,
};
