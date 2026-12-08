"use strict";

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

const COMMON_VEC_METHODS = new Set([
  "add",
  "sub",
  "mul",
  "div",
  "scale",
  "neg",
  "abs",
  "floor",
  "ceil",
  "round",
  "normalized",
  "lerp",
  "clamp",
  "clampf",
  "min",
  "max",
  "minf",
  "maxf",
  "dot",
  "length",
  "lengthSquared",
  "distanceTo",
  "distanceSquaredTo",
  "toTypedBuffer",
]);

const ALLOWED_METHODS_BY_VKIND = Object.freeze({
  Vector2: new Set([...COMMON_VEC_METHODS, "cross"]),
  Vector3: new Set([...COMMON_VEC_METHODS, "cross"]),
  Vector4: new Set([
    "abs",
    "floor",
    "ceil",
    "round",
    "normalized",
    "lerp",
    "clamp",
    "clampf",
    "min",
    "max",
    "minf",
    "maxf",
    "dot",
    "length",
    "lengthSquared",
    "distanceTo",
    "distanceSquaredTo",
  ]),
  Color: new Set([
    "lerp",
    "inverted",
    "lightened",
    "darkened",
    "clamp",
    "getLuminance",
    "toTypedBuffer",
  ]),
  Quaternion: new Set([
    "length",
    "lengthSquared",
    "normalized",
    "inverse",
    "dot",
    "slerp",
  ]),
  Rect2: new Set([
    "getCenter",
    "getArea",
    "hasPoint",
    "grow",
    "abs",
  ]),
});

const PROPS_BY_VKIND = Object.freeze({
  Vector2: ["x", "y"],
  Vector3: ["x", "y", "z"],
  Vector4: ["x", "y", "z", "w"],
  Color: ["r", "g", "b", "a"],
  Quaternion: ["x", "y", "z", "w"],
  Rect2: ["position", "size"],
});

const SUPPORTED_VKINDS = new Set([
  "Vector2",
  "Vector3",
  "Vector4",
  "Color",
  "Quaternion",
  "Rect2",
]);

function unwrapParens(ts, node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function exprMentionsThis(ts, root) {
  let found = false;
  const walk = (n) => {
    if (found || !n) return;
    if (n.kind === ts.SyntaxKind.ThisKeyword) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(root);
  return found;
}

/**
 * 编译期逃逸安全的类 `private` 值类型成员字段标量替换（SROA）：
 * 将不逃逸的 `private velocity = new Vector3(...)` / `private tint = new Color(...)` 等拆解为
 * 独立数值私有字段 `this._jbf_<name>_0..k`，彻底消除 `_process(dt)` 每帧属性更新导致的堆对象分配。
 */
function inlinePrivateClassValueFields({ ts, sf, vecReg = null, isJavaScript = false }) {
  if (isJavaScript) {
    return { sf, scalarizedFieldCount: 0 };
  }
  const f = ts.factory;
  let scalarizedFieldCount = 0;
  let uid = 0;

  const numLit = (n) =>
    n < 0
      ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(Math.abs(n)))
      : f.createNumericLiteral(n);

  function matchValueCtorRef(expr) {
    const u = unwrapParens(ts, expr);
    if (!u) return null;
    if (ts.isIdentifier(u) && SUPPORTED_VKINDS.has(u.text)) {
      const vkind = u.text;
      return { vkind, makeCtor: () => f.createIdentifier(vkind) };
    }
    if (ts.isPropertyAccessExpression(u) && ts.isIdentifier(u.expression) && SUPPORTED_VKINDS.has(u.name.text)) {
      const ns = u.expression.text;
      const vkind = u.name.text;
      return { vkind, makeCtor: () => f.createPropertyAccessExpression(f.createIdentifier(ns), vkind) };
    }
    return null;
  }

  function parseFieldInitializer(initExpr) {
    const u = unwrapParens(ts, initExpr);
    if (!u || exprMentionsThis(ts, u)) return null;

    if (ts.isPropertyAccessExpression(u)) {
      const m = matchValueCtorRef(u.expression);
      if (!m) return null;
      const cname = u.name.text;
      const table =
        m.vkind === "Vector2"
          ? VEC2_CONSTANTS
          : m.vkind === "Vector3"
            ? VEC3_CONSTANTS
            : m.vkind === "Vector4"
              ? VEC4_CONSTANTS
              : m.vkind === "Quaternion"
                ? QUAT_CONSTANTS
                : null;
      if (table && Object.prototype.hasOwnProperty.call(table, cname)) {
        return {
          vkind: m.vkind,
          dim: table[cname].length,
          makeCtor: m.makeCtor,
          makeVec2Ctor: null,
          initComps: table[cname].map((v) => numLit(v)),
        };
      }
      return null;
    }

    if (ts.isNewExpression(u)) {
      const m = matchValueCtorRef(u.expression);
      if (!m) return null;
      const args = u.arguments || [];
      if (args.some((a) => ts.isSpreadElement(a))) return null;

      if (m.vkind === "Vector2") {
        if (args.length === 0) return { vkind: "Vector2", dim: 2, makeCtor: m.makeCtor, makeVec2Ctor: m.makeCtor, initComps: [numLit(0), numLit(0)] };
        if (args.length === 2) return { vkind: "Vector2", dim: 2, makeCtor: m.makeCtor, makeVec2Ctor: m.makeCtor, initComps: [args[0], args[1]] };
        return null;
      }
      if (m.vkind === "Vector3") {
        if (args.length === 0) return { vkind: "Vector3", dim: 3, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [numLit(0), numLit(0), numLit(0)] };
        if (args.length === 3) return { vkind: "Vector3", dim: 3, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [args[0], args[1], args[2]] };
        return null;
      }
      if (m.vkind === "Vector4") {
        if (args.length === 0) return { vkind: "Vector4", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [numLit(0), numLit(0), numLit(0), numLit(0)] };
        if (args.length === 4) return { vkind: "Vector4", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [args[0], args[1], args[2], args[3]] };
        return null;
      }
      if (m.vkind === "Color") {
        if (args.length === 0) return { vkind: "Color", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [numLit(0), numLit(0), numLit(0), numLit(1)] };
        if (args.length === 3) return { vkind: "Color", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [args[0], args[1], args[2], numLit(1)] };
        if (args.length === 4) return { vkind: "Color", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [args[0], args[1], args[2], args[3]] };
        return null;
      }
      if (m.vkind === "Quaternion") {
        if (args.length === 0) return { vkind: "Quaternion", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [numLit(0), numLit(0), numLit(0), numLit(1)] };
        if (args.length === 4) return { vkind: "Quaternion", dim: 4, makeCtor: m.makeCtor, makeVec2Ctor: null, initComps: [args[0], args[1], args[2], args[3]] };
        return null;
      }
      if (m.vkind === "Rect2" && args.length === 2) {
        const pInit = parseFieldInitializer(args[0]);
        const sInit = parseFieldInitializer(args[1]);
        if (pInit && sInit && pInit.vkind === "Vector2" && sInit.vkind === "Vector2") {
          return {
            vkind: "Rect2",
            dim: 4,
            makeCtor: m.makeCtor,
            makeVec2Ctor: pInit.makeCtor,
            initComps: [pInit.initComps[0], pInit.initComps[1], sInit.initComps[0], sInit.initComps[1]],
          };
        }
        return null;
      }
    }
    return null;
  }

  function extractClassNodeMap(clsStmt) {
    const map = new Map();
    if (!vecReg) return map;
    const extractTypeClass = (tn) => {
      if (!tn) return "";
      if (ts.isTypeReferenceNode(tn)) {
        if (ts.isIdentifier(tn.typeName)) return tn.typeName.text;
        if (ts.isQualifiedName(tn.typeName)) return tn.typeName.right.text;
      }
      return "";
    };
    if (clsStmt.heritageClauses) {
      for (const hc of clsStmt.heritageClauses) {
        if (hc.token !== ts.SyntaxKind.ExtendsKeyword) continue;
        for (const et of hc.types) {
          const bName = ts.isIdentifier(et.expression)
            ? et.expression.text
            : ts.isPropertyAccessExpression(et.expression)
              ? et.expression.name.text
              : "";
          if (bName === "GodotBehaviour" && et.typeArguments && et.typeArguments.length === 1) {
            const ok = extractTypeClass(et.typeArguments[0]);
            if (vecReg.isKnownGodotClass(ok)) map.set("this.owner", ok);
          } else if (vecReg.isKnownGodotClass(bName)) {
            map.set("this", bName);
            map.set("this.owner", bName);
          }
        }
      }
    }
    const decs = ts.canHaveDecorators && ts.canHaveDecorators(clsStmt) ? ts.getDecorators(clsStmt) : clsStmt.decorators;
    if (Array.isArray(decs)) {
      for (const dec of decs) {
        if (!ts.isCallExpression(dec.expression) || dec.expression.arguments.length === 0) continue;
        const arg0 = dec.expression.arguments[0];
        if (ts.isObjectLiteralExpression(arg0)) {
          for (const p of arg0.properties) {
            if (
              ts.isPropertyAssignment(p) &&
              (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
              p.name.text === "base" &&
              ts.isStringLiteral(p.initializer) &&
              vecReg.isKnownGodotClass(p.initializer.text)
            ) {
              map.set("this.owner", p.initializer.text);
            }
          }
        }
      }
    }
    for (const m of clsStmt.members) {
      if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name) && m.type) {
        let tn = m.type;
        if (ts.isUnionTypeNode(tn)) {
          const nonNull = tn.types.filter(
            (t) => t.kind !== ts.SyntaxKind.NullKeyword && t.kind !== ts.SyntaxKind.UndefinedKeyword,
          );
          if (nonNull.length === 1) tn = nonNull[0];
        }
        const cn = extractTypeClass(tn);
        if (vecReg.isKnownGodotClass(cn)) {
          map.set(`this.${m.name.text}`, cn);
        }
      }
    }
    return map;
  }

  function resolveSimpleNodeClass(expr, clsNodeMap) {
    const u = unwrapParens(ts, expr);
    if (!u) return "";
    if (u.kind === ts.SyntaxKind.ThisKeyword) return clsNodeMap.get("this") || "";
    if (ts.isPropertyAccessExpression(u) && u.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return clsNodeMap.get(`this.${u.name.text}`) || "";
    }
    return "";
  }

  function isMutationTarget(node) {
    const p = node.parent;
    if (!p) return false;
    if ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && p.operand === node) {
      return p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken;
    }
    if (ts.isDeleteExpression(p) && p.expression === node) return true;
    if (
      ts.isBinaryExpression(p) &&
      p.left === node &&
      p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      p.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      return true;
    }
    return false;
  }

  function validatePrivateFieldNonEscaping(clsStmt, propDecl, fieldName, fieldSpec, allCandidates, clsNodeMap) {
    let safe = true;
    let usageCount = 0;
    const allowedProps = PROPS_BY_VKIND[fieldSpec.vkind];
    const allowedMethods = ALLOWED_METHODS_BY_VKIND[fieldSpec.vkind];

    const checkNode = (node, insideReboundThisFn) => {
      if (!safe || !node || node === propDecl) return;

      if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
        ts.forEachChild(node, (ch) => checkNode(ch, true));
        return;
      }

      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === fieldName) {
        safe = false;
        return;
      }

      if (ts.isPropertyAccessExpression(node) && node.name.text === fieldName) {
        if (insideReboundThisFn || node.expression.kind !== ts.SyntaxKind.ThisKeyword) {
          safe = false;
          return;
        }
        usageCount += 1;
        const p = node.parent;
        if (!p) {
          safe = false;
          return;
        }

        // Case A: this.<field>.<propOrMethod>
        if (ts.isPropertyAccessExpression(p) && p.expression === node) {
          const subName = p.name.text;
          if (allowedProps.includes(subName)) {
            if (isMutationTarget(p)) {
              safe = false;
              return;
            }
            if (fieldSpec.vkind === "Rect2") {
              const gp = p.parent;
              if (!gp || !ts.isPropertyAccessExpression(gp) || gp.expression !== p) {
                safe = false;
                return;
              }
              const sub2 = gp.name.text;
              if (sub2 === "x" || sub2 === "y") {
                if (isMutationTarget(gp)) safe = false;
              } else if (
                !(ALLOWED_METHODS_BY_VKIND.Vector2.has(sub2) && gp.parent && ts.isCallExpression(gp.parent) && gp.parent.expression === gp)
              ) {
                safe = false;
              }
            }
            return;
          }
          if (allowedMethods.has(subName) && p.parent && ts.isCallExpression(p.parent) && p.parent.expression === p) {
            return;
          }
          safe = false;
          return;
        }

        // Case B: this.<field> = <rhs>;
        if (
          ts.isBinaryExpression(p) &&
          p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          p.left === node
        ) {
          const gp = p.parent;
          const isBlockStmt =
            gp &&
            ts.isExpressionStatement(gp) &&
            gp.parent &&
            (ts.isBlock(gp.parent) || ts.isCaseClause(gp.parent) || ts.isDefaultClause(gp.parent));
          if (!isBlockStmt) {
            safe = false;
          }
          return;
        }

        // Case C: consumed as argument to value math method or Godot fast write method or new Rect2(...)
        if (ts.isCallExpression(p) && p.arguments.includes(node)) {
          if (ts.isPropertyAccessExpression(p.expression)) {
            const mName = p.expression.name.text;
            const recvClass = resolveSimpleNodeClass(p.expression.expression, clsNodeMap);
            if (
              vecReg &&
              p.arguments.length === 1 &&
              p.parent &&
              ts.isExpressionStatement(p.parent) &&
              vecReg.resolveWriteMethod(recvClass, mName, fieldSpec.dim, fieldSpec.vkind)
            ) {
              return;
            }
            if (allowedMethods.has(mName) && !recvClass) {
              return;
            }
            if (
              fieldSpec.vkind === "Vector2" &&
              ALLOWED_METHODS_BY_VKIND.Rect2.has(mName) &&
              !recvClass
            ) {
              return;
            }
          }
          safe = false;
          return;
        }

        if (ts.isNewExpression(p) && p.arguments && p.arguments.includes(node)) {
          const cm = matchValueCtorRef(p.expression);
          if (cm && cm.vkind === "Rect2" && fieldSpec.vkind === "Vector2" && p.arguments.length === 2) {
            return;
          }
          safe = false;
          return;
        }

        // Case D: RHS of `this.otherPrivField = this.<field>;` or `this.owner.position = this.<field>;`
        if (
          ts.isBinaryExpression(p) &&
          p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          p.right === node &&
          p.parent &&
          ts.isExpressionStatement(p.parent) &&
          ts.isPropertyAccessExpression(p.left)
        ) {
          if (p.left.expression.kind === ts.SyntaxKind.ThisKeyword && allCandidates.has(p.left.name.text)) {
            const lhsCand = allCandidates.get(p.left.name.text);
            if (lhsCand.vkind === fieldSpec.vkind) return;
          }
          const recvClass = resolveSimpleNodeClass(p.left.expression, clsNodeMap);
          if (vecReg && recvClass) {
            const propRes = vecReg.resolveWriteProperty(recvClass, p.left.name.text);
            if (propRes && propRes.vkind === fieldSpec.vkind) return;
          }
          safe = false;
          return;
        }

        safe = false;
        return;
      }

      ts.forEachChild(node, (ch) => checkNode(ch, insideReboundThisFn));
    };

    for (const m of clsStmt.members) {
      checkNode(m, false);
      if (!safe) return false;
    }
    return safe && usageCount > 0;
  }

  function makeSyntheticReadExpr(activeInfo) {
    const compExprs = activeInfo.scalarFieldNames.map((fn) =>
      f.createPropertyAccessExpression(f.createThis(), fn),
    );
    if (activeInfo.vkind === "Rect2") {
      return f.createNewExpression(activeInfo.makeCtor(), undefined, [
        f.createNewExpression(activeInfo.makeVec2Ctor(), undefined, [compExprs[0], compExprs[1]]),
        f.createNewExpression(activeInfo.makeVec2Ctor(), undefined, [compExprs[2], compExprs[3]]),
      ]);
    }
    return f.createNewExpression(activeInfo.makeCtor(), undefined, compExprs);
  }

  function makeExtractCompExpr(activeInfo, tmpId, compIndex) {
    if (activeInfo.vkind === "Rect2") {
      const subProp = compIndex < 2 ? "position" : "size";
      const xy = compIndex % 2 === 0 ? "x" : "y";
      return f.createPropertyAccessExpression(
        f.createPropertyAccessExpression(tmpId, subProp),
        xy,
      );
    }
    const prop = PROPS_BY_VKIND[activeInfo.vkind][compIndex];
    return f.createPropertyAccessExpression(tmpId, prop);
  }

  const nullCtx = {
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
    onSubstituteNode: (_h, n) => n,
    enableEmitNotification: () => {},
    isEmitNotificationEnabled: () => false,
    onEmitNode: (_h, n, cb) => cb(_h, n),
  };

  function rewriteClassBodyWithActiveFields(clsStmt, activeFields) {
    function rewriteStmtList(stmts) {
      const out = [];
      for (const st of stmts) {
        if (
          ts.isExpressionStatement(st) &&
          ts.isBinaryExpression(st.expression) &&
          st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isPropertyAccessExpression(st.expression.left) &&
          st.expression.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
          activeFields.has(st.expression.left.name.text)
        ) {
          const info = activeFields.get(st.expression.left.name.text);
          const rewrittenRhs = rewriteNode(st.expression.right);
          const tmpName = `_jbfv_${uid++}`;
          const tmpId = f.createIdentifier(tmpName);
          out.push(
            f.createVariableStatement(
              undefined,
              f.createVariableDeclarationList(
                [f.createVariableDeclaration(tmpName, undefined, undefined, rewrittenRhs)],
                ts.NodeFlags.Const,
              ),
            ),
          );
          for (let c = 0; c < info.dim; c += 1) {
            out.push(
              f.createExpressionStatement(
                f.createBinaryExpression(
                  f.createPropertyAccessExpression(f.createThis(), info.scalarFieldNames[c]),
                  ts.SyntaxKind.EqualsToken,
                  makeExtractCompExpr(info, tmpId, c),
                ),
              ),
            );
          }
          continue;
        }
        out.push(rewriteNode(st));
      }
      return out;
    }

    function rewriteNode(node) {
      if (!node) return node;
      if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
        return node;
      }
      if (ts.isBlock(node)) {
        return f.updateBlock(node, rewriteStmtList(node.statements));
      }
      if (ts.isCaseClause(node)) {
        return f.updateCaseClause(node, rewriteNode(node.expression), rewriteStmtList(node.statements));
      }
      if (ts.isDefaultClause(node)) {
        return f.updateDefaultClause(node, rewriteStmtList(node.statements));
      }
      if (
        ts.isPropertyAccessExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ThisKeyword &&
        activeFields.has(node.name.text)
      ) {
        return makeSyntheticReadExpr(activeFields.get(node.name.text));
      }
      return ts.visitEachChild(node, rewriteNode, nullCtx);
    }

    const nextMembers = [];
    for (const m of clsStmt.members) {
      if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name) && activeFields.has(m.name.text)) {
        const info = activeFields.get(m.name.text);
        const privMod = f.createModifier(ts.SyntaxKind.PrivateKeyword);
        for (let c = 0; c < info.dim; c += 1) {
          nextMembers.push(
            f.createPropertyDeclaration(
              [privMod],
              f.createIdentifier(info.scalarFieldNames[c]),
              undefined,
              f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
              info.initComps[c],
            ),
          );
        }
        continue;
      }
      nextMembers.push(rewriteNode(m));
    }
    return f.updateClassDeclaration(
      clsStmt,
      clsStmt.modifiers,
      clsStmt.name,
      clsStmt.typeParameters,
      clsStmt.heritageClauses,
      nextMembers,
    );
  }

  const nextTopStmts = sf.statements.map((st) => {
    if (!ts.isClassDeclaration(st)) return st;
    const candidates = new Map();
    for (const m of st.members) {
      if (!ts.isPropertyDeclaration(m) || !ts.isIdentifier(m.name) || !m.initializer) continue;
      const flags = ts.getCombinedModifierFlags(m);
      if ((flags & ts.ModifierFlags.Private) === 0 || (flags & ts.ModifierFlags.Static) !== 0) continue;
      const hasDec =
        (typeof ts.canHaveDecorators === "function" &&
          ts.canHaveDecorators(m) &&
          (ts.getDecorators(m) || []).length > 0) ||
        false;
      if (hasDec) continue;
      const parsed = parseFieldInitializer(m.initializer);
      if (parsed) {
        candidates.set(m.name.text, { propDecl: m, ...parsed });
      }
    }
    if (candidates.size === 0) return st;

    const clsNodeMap = extractClassNodeMap(st);
    const activeFields = new Map();
    for (const [fName, spec] of candidates.entries()) {
      if (validatePrivateFieldNonEscaping(st, spec.propDecl, fName, spec, candidates, clsNodeMap)) {
        const scalarFieldNames = Array.from({ length: spec.dim }, (_, i) => `_jbf_${fName}_${i}`);
        activeFields.set(fName, { ...spec, scalarFieldNames });
      }
    }
    if (activeFields.size === 0) return st;
    scalarizedFieldCount += activeFields.size;
    return rewriteClassBodyWithActiveFields(st, activeFields);
  });

  if (scalarizedFieldCount === 0) {
    return { sf, scalarizedFieldCount: 0 };
  }
  return {
    sf: f.updateSourceFile(sf, nextTopStmts),
    scalarizedFieldCount,
  };
}

module.exports = {
  inlinePrivateClassValueFields,
};
