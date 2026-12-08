"use strict";

const fs = require("node:fs");
const path = require("node:path");

// 与 js-core/struct-view.ts 严格一致的标量字段对齐与字节宽度元数据表
const SCALAR_TYPE_META = Object.freeze({
  f64: Object.freeze({ size: 8, align: 8, shift: 3, dvGet: "getFloat64", dvSet: "setFloat64" }),
  f32: Object.freeze({ size: 4, align: 4, shift: 2, dvGet: "getFloat32", dvSet: "setFloat32" }),
  i32: Object.freeze({ size: 4, align: 4, shift: 2, dvGet: "getInt32", dvSet: "setInt32" }),
  u32: Object.freeze({ size: 4, align: 4, shift: 2, dvGet: "getUint32", dvSet: "setUint32" }),
  i16: Object.freeze({ size: 2, align: 2, shift: 1, dvGet: "getInt16", dvSet: "setInt16" }),
  u16: Object.freeze({ size: 2, align: 2, shift: 1, dvGet: "getUint16", dvSet: "setUint16" }),
  i8: Object.freeze({ size: 1, align: 1, shift: 0, dvGet: null, dvSet: null }),
  u8: Object.freeze({ size: 1, align: 1, shift: 0, dvGet: null, dvSet: null }),
});

function alignUp(offset, align) {
  const mask = align - 1;
  return (offset + mask) & ~mask;
}

function isPowerOfTwo(n) {
  return n > 0 && (n & (n - 1)) === 0;
}

function log2Pow2(n) {
  let s = 0;
  let v = n;
  while (v > 1) {
    v >>>= 1;
    s += 1;
  }
  return s;
}

function computeStructLayout(schemaEntries) {
  if (!Array.isArray(schemaEntries) || schemaEntries.length === 0) return null;
  const fields = [];
  const fieldByName = new Map();
  const neededTypes = [];
  const neededTypeSet = new Set();
  let currentOffset = 0;
  let maxAlign = 1;

  for (const [name, type] of schemaEntries) {
    if (name === "index" || name === "bind" || fieldByName.has(name)) {
      return null;
    }
    const meta = SCALAR_TYPE_META[type];
    if (!meta) return null;
    currentOffset = alignUp(currentOffset, meta.align);
    if (meta.align > maxAlign) maxAlign = meta.align;
    const fInfo = Object.freeze({
      name,
      type,
      byteOffset: currentOffset,
      byteSize: meta.size,
      alignment: meta.align,
      shift: meta.shift,
      dvGet: meta.dvGet,
      dvSet: meta.dvSet,
    });
    fields.push(fInfo);
    fieldByName.set(name, fInfo);
    if (!neededTypeSet.has(type)) {
      neededTypeSet.add(type);
      neededTypes.push(type);
    }
    currentOffset += meta.size;
  }

  const byteStride = alignUp(currentOffset, maxAlign);
  return Object.freeze({
    byteStride,
    alignment: maxAlign,
    fields: Object.freeze(fields),
    fieldByName,
    neededTypes: Object.freeze(neededTypes),
  });
}

const externalSchemaCache = new Map();

function unwrapAstExpr(ts, node) {
  let cur = node;
  while (cur) {
    if (ts.isParenthesizedExpression(cur) || (ts.isAsExpression && ts.isAsExpression(cur))) {
      cur = cur.expression;
    } else if (ts.isTypeAssertionExpression && ts.isTypeAssertionExpression(cur)) {
      cur = cur.expression;
    } else {
      break;
    }
  }
  return cur;
}

function parseDefineStructCallLayout(ts, expr) {
  const u = unwrapAstExpr(ts, expr);
  if (!u || !ts.isCallExpression(u) || u.arguments.length !== 1) return null;
  const callee = unwrapAstExpr(ts, u.expression);
  let isDefineStruct = false;
  if (ts.isIdentifier(callee) && callee.text === "defineStruct") {
    isDefineStruct = true;
  } else if (ts.isPropertyAccessExpression(callee) && callee.name.text === "defineStruct") {
    isDefineStruct = true;
  }
  if (!isDefineStruct) return null;

  const arg0 = unwrapAstExpr(ts, u.arguments[0]);
  if (!arg0 || !ts.isObjectLiteralExpression(arg0)) return null;
  const entries = [];
  for (const prop of arg0.properties) {
    if (!ts.isPropertyAssignment(prop)) return null;
    let fieldName = null;
    if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) {
      fieldName = prop.name.text;
    }
    if (!fieldName) return null;
    const init = unwrapAstExpr(ts, prop.initializer);
    if (!init || !ts.isStringLiteral(init)) return null;
    entries.push([fieldName, init.text]);
  }
  return computeStructLayout(entries);
}

function loadExportedSchemasFromModuleFile(ts, resolvedPath) {
  if (externalSchemaCache.has(resolvedPath)) {
    return externalSchemaCache.get(resolvedPath);
  }
  const map = new Map();
  externalSchemaCache.set(resolvedPath, map);
  try {
    const raw = fs.readFileSync(resolvedPath, "utf8");
    if (!raw.includes("defineStruct")) return map;
    const isJs = resolvedPath.endsWith(".js") || resolvedPath.endsWith(".cjs") || resolvedPath.endsWith(".mjs");
    const extSf = ts.createSourceFile(
      resolvedPath,
      raw,
      ts.ScriptTarget.ES2022,
      true,
      isJs ? ts.ScriptKind.JS : ts.ScriptKind.TS,
    );
    for (const st of extSf.statements) {
      if (ts.isVariableStatement(st)) {
        const isExported = Boolean(
          st.modifiers && st.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
        );
        if (!isExported) continue;
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer) {
            const layout = parseDefineStructCallLayout(ts, d.initializer);
            if (layout) map.set(d.name.text, layout);
          }
        }
      }
    }
  } catch {
    // 忽略跨文件读取失败，安全回退为运行时游标
  }
  return map;
}

function resolveRelativeModuleCandidate(fromFileName, spec) {
  if (!fromFileName || !spec || !spec.startsWith(".")) return null;
  const dir = path.dirname(fromFileName);
  const stripped = spec.replace(/\.(?:js|cjs|mjs)$/i, "");
  const candidates = [
    path.resolve(dir, spec),
    path.resolve(dir, `${stripped}.ts`),
    path.resolve(dir, `${stripped}.js`),
    path.resolve(dir, spec, "index.ts"),
    path.resolve(dir, spec, "index.js"),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      // next
    }
  }
  return null;
}

/**
 * 编译期逃逸安全 `defineStruct` 游标静默内联器（保持严格 IEEE-754 double 中间精度与越界检查等价）。
 * 当游标局部变量不逃逸时，将 `c.bind(i)` 与 `c.field` 内联为底层预分配 TypedArray 直接索引，
 * 并在标准计数循环上自动外提边界检查，实现零闭包开销、零附加写法约束。
 */
function inlineStructCursorsInSourceFile({ ts, sf, fileName = "", isJavaScript = false }) {
  const f = ts.factory;
  let inlinedCount = 0;
  let uidCounter = 0;

  // 收集顶层及相对导入的 defineStruct 布局定义
  const topSchemas = new Map();
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause && ts.isStringLiteral(st.moduleSpecifier)) {
      const targetFile = resolveRelativeModuleCandidate(fileName, st.moduleSpecifier.text);
      if (targetFile && st.importClause.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) {
        const exportedMap = loadExportedSchemasFromModuleFile(ts, targetFile);
        for (const el of st.importClause.namedBindings.elements) {
          const origName = el.propertyName ? el.propertyName.text : el.name.text;
          const layout = exportedMap.get(origName);
          if (layout) topSchemas.set(el.name.text, layout);
        }
      }
    } else if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const) !== 0) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer) {
          const layout = parseDefineStructCallLayout(ts, d.initializer);
          if (layout) topSchemas.set(d.name.text, layout);
        }
      }
    }
  }

  if (topSchemas.size === 0 && !sf.text.includes("defineStruct")) {
    return { sf, inlinedCount: 0 };
  }

  function numLit(n) {
    if (n < 0) return f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(Math.abs(n)));
    return f.createNumericLiteral(n);
  }

  function isIdentifierMutatedIn(varName, rootNode) {
    let mutated = false;
    function visit(n) {
      if (mutated || !n) return;
      if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) {
        const opnd = unwrapAstExpr(ts, n.operand);
        if (ts.isIdentifier(opnd) && opnd.text === varName) {
          mutated = true;
          return;
        }
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        const lhs = unwrapAstExpr(ts, n.left);
        if (ts.isIdentifier(lhs) && lhs.text === varName) {
          mutated = true;
          return;
        }
      }
      ts.forEachChild(n, visit);
    }
    visit(rootNode);
    return mutated;
  }

  function resolveTypeNodeStructLayout(typeNode, schemaMap) {
    if (!typeNode || !ts.isTypeReferenceNode(typeNode)) return null;
    const typeNameText = ts.isIdentifier(typeNode.typeName)
      ? typeNode.typeName.text
      : ts.isQualifiedName(typeNode.typeName)
        ? typeNode.typeName.right.text
        : "";
    if (!typeNode.typeArguments || typeNode.typeArguments.length === 0) return null;
    const arg0 = typeNode.typeArguments[0];

    // 匹配 StructArrayView<typeof MyStruct>
    if (typeNameText === "StructArrayView" && ts.isTypeQueryNode(arg0) && ts.isIdentifier(arg0.exprName)) {
      return schemaMap.get(arg0.exprName.text) || null;
    }
    // 匹配 ReturnType<typeof MyStruct.allocate> 或 ReturnType<typeof MyStruct.over>
    if (
      typeNameText === "ReturnType" &&
      ts.isTypeQueryNode(arg0) &&
      ts.isQualifiedName(arg0.exprName) &&
      ts.isIdentifier(arg0.exprName.left) &&
      (arg0.exprName.right.text === "allocate" || arg0.exprName.right.text === "over")
    ) {
      return schemaMap.get(arg0.exprName.left.text) || null;
    }
    return null;
  }

  function resolveViewExprLayout(expr, schemaMap, viewMap) {
    const u = unwrapAstExpr(ts, expr);
    if (!u) return null;
    if (ts.isIdentifier(u)) {
      return viewMap.get(u.text) || null;
    }
    if (ts.isCallExpression(u) && ts.isPropertyAccessExpression(u.expression)) {
      const mName = u.expression.name.text;
      if (mName === "allocate" || mName === "over") {
        const recv = unwrapAstExpr(ts, u.expression.expression);
        if (ts.isIdentifier(recv)) {
          return schemaMap.get(recv.text) || null;
        }
      }
    }
    return null;
  }

  const COMPOUND_OP_TO_BINARY = new Map([
    [ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.PlusToken],
    [ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.MinusToken],
    [ts.SyntaxKind.AsteriskEqualsToken, ts.SyntaxKind.AsteriskToken],
    [ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.SlashToken],
    [ts.SyntaxKind.PercentEqualsToken, ts.SyntaxKind.PercentToken],
    [ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.BarToken],
    [ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.AmpersandToken],
    [ts.SyntaxKind.CaretEqualsToken, ts.SyntaxKind.CaretToken],
    [ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.LessThanLessThanToken],
    [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanToken],
    [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken],
  ]);

  function canInlineCursorVariable(cursorName, layout, followingStmts) {
    let safe = true;

    function scan(node, shadowed) {
      if (!safe || !node) return;

      if (ts.isBlock(node)) {
        let innerShadow = shadowed;
        for (const st of node.statements) {
          scan(st, innerShadow);
          if (!safe) return;
          if (ts.isVariableStatement(st)) {
            for (const d of st.declarationList.declarations) {
              if (ts.isIdentifier(d.name) && d.name.text === cursorName) {
                innerShadow = true;
              }
            }
          }
        }
        return;
      }

      // 闭包捕获安全回退：嵌套函数内若引用了该游标，保持真实游标对象不内联
      if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node)
      ) {
        if (node.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === cursorName)) {
          return;
        }
        let mentionsCursor = false;
        const checkMention = (sub) => {
          if (mentionsCursor || !sub) return;
          if (ts.isIdentifier(sub) && sub.text === cursorName) {
            mentionsCursor = true;
            return;
          }
          ts.forEachChild(sub, checkMention);
        };
        checkMention(node.body);
        if (mentionsCursor) {
          safe = false;
        }
        return;
      }

      if (shadowed) return;

      if (ts.isIdentifier(node) && node.text === cursorName) {
        const parent = node.parent;
        // 允许作为 c.<prop> 的接收者（拒绝括号包裹或其它逃逸位置）
        if (!parent || !ts.isPropertyAccessExpression(parent) || parent.expression !== node) {
          safe = false;
          return;
        }
        const prop = parent.name.text;
        if (prop === "bind") {
          const callParent = parent.parent;
          if (
            !callParent ||
            !ts.isCallExpression(callParent) ||
            callParent.expression !== parent ||
            callParent.arguments.length !== 1 ||
            ts.isSpreadElement(callParent.arguments[0]) ||
            !callParent.parent ||
            !ts.isExpressionStatement(callParent.parent)
          ) {
            safe = false;
            return;
          }
          return;
        }
        if (prop === "index") {
          const gp = parent.parent;
          if (
            gp &&
            ((ts.isBinaryExpression(gp) &&
              gp.left === parent &&
              gp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
              gp.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
              ((ts.isPrefixUnaryExpression(gp) || ts.isPostfixUnaryExpression(gp)) && gp.operand === parent) ||
              ts.isDeleteExpression(gp))
          ) {
            safe = false;
            return;
          }
          return;
        }
        if (!layout.fieldByName.has(prop)) {
          safe = false;
          return;
        }
        const gp = parent.parent;
        if (gp) {
          if ((ts.isPrefixUnaryExpression(gp) || ts.isPostfixUnaryExpression(gp)) && gp.operand === parent) {
            if (gp.operator === ts.SyntaxKind.PlusPlusToken || gp.operator === ts.SyntaxKind.MinusMinusToken) {
              safe = false;
              return;
            }
          }
          if (ts.isDeleteExpression(gp) && gp.expression === parent) {
            safe = false;
            return;
          }
          if (
            ts.isBinaryExpression(gp) &&
            gp.left === parent &&
            gp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            gp.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          ) {
            if (gp.operatorToken.kind !== ts.SyntaxKind.EqualsToken && !COMPOUND_OP_TO_BINARY.has(gp.operatorToken.kind)) {
              safe = false;
              return;
            }
          }
        }
        return;
      }

      ts.forEachChild(node, (ch) => scan(ch, shadowed));
    }

    let topShadow = false;
    for (const st of followingStmts) {
      scan(st, topShadow);
      if (!safe) return false;
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.name.text === cursorName) {
            topShadow = true;
          }
        }
      }
    }
    return safe;
  }

  function makeByteOffsetMulExpr(idxExpr, byteStride) {
    if (byteStride === 1) return idxExpr;
    if (isPowerOfTwo(byteStride)) {
      return f.createParenthesizedExpression(
        f.createBinaryExpression(idxExpr, ts.SyntaxKind.LessThanLessThanToken, numLit(log2Pow2(byteStride))),
      );
    }
    return f.createParenthesizedExpression(
      f.createBinaryExpression(idxExpr, ts.SyntaxKind.AsteriskToken, numLit(byteStride)),
    );
  }

  function buildInlineBindStatements(curState, rawIndexExpr) {
    const tmpRaw = `_jbcri_${uidCounter++}`;
    const rawId = f.createIdentifier(tmpRaw);
    const idxId = f.createIdentifier(curState.idxVar);
    const boffId = f.createIdentifier(curState.boffVar);
    const lenId = f.createIdentifier(curState.lenVar);

    const errMsg = f.createBinaryExpression(
      f.createBinaryExpression(
        f.createBinaryExpression(
          f.createStringLiteral("StructCursor.bind("),
          ts.SyntaxKind.PlusToken,
          rawId,
        ),
        ts.SyntaxKind.PlusToken,
        f.createStringLiteral(") out of bounds [0, "),
      ),
      ts.SyntaxKind.PlusToken,
      f.createBinaryExpression(lenId, ts.SyntaxKind.PlusToken, f.createStringLiteral(").")),
    );

    return [
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration(tmpRaw, undefined, undefined, rawIndexExpr)],
          ts.NodeFlags.Const,
        ),
      ),
      f.createExpressionStatement(
        f.createBinaryExpression(
          idxId,
          ts.SyntaxKind.EqualsToken,
          f.createBinaryExpression(rawId, ts.SyntaxKind.BarToken, numLit(0)),
        ),
      ),
      f.createIfStatement(
        f.createBinaryExpression(
          f.createParenthesizedExpression(
            f.createBinaryExpression(idxId, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, numLit(0)),
          ),
          ts.SyntaxKind.GreaterThanEqualsToken,
          lenId,
        ),
        f.createThrowStatement(f.createNewExpression(f.createIdentifier("RangeError"), undefined, [errMsg])),
      ),
      f.createExpressionStatement(
        f.createBinaryExpression(boffId, ts.SyntaxKind.EqualsToken, makeByteOffsetMulExpr(idxId, curState.layout.byteStride)),
      ),
    ];
  }

  function buildFieldReadExpr(curState, fieldInfo, fastLoopEntry) {
    const taVar = f.createIdentifier(curState.taVars.get(fieldInfo.type));
    if (fastLoopEntry) {
      const baseId = fastLoopEntry.baseByShift.get(fieldInfo.shift);
      const elemFieldOff = fieldInfo.byteOffset >>> fieldInfo.shift;
      const fullIdx = elemFieldOff === 0
        ? baseId
        : f.createBinaryExpression(baseId, ts.SyntaxKind.PlusToken, numLit(elemFieldOff));
      return f.createElementAccessExpression(taVar, fullIdx);
    }

    const boffId = f.createIdentifier(curState.boffVar);
    const byteOffExpr = fieldInfo.byteOffset === 0
      ? boffId
      : f.createParenthesizedExpression(
          f.createBinaryExpression(boffId, ts.SyntaxKind.PlusToken, numLit(fieldInfo.byteOffset)),
        );
    if (!fieldInfo.dvGet) {
      return f.createElementAccessExpression(taVar, byteOffExpr);
    }
    const shiftedIdx = f.createBinaryExpression(
      byteOffExpr,
      ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
      numLit(fieldInfo.shift),
    );
    return f.createConditionalExpression(
      taVar,
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createElementAccessExpression(taVar, shiftedIdx),
      f.createToken(ts.SyntaxKind.ColonToken),
      f.createCallExpression(
        f.createPropertyAccessExpression(f.createIdentifier(curState.dvVar), fieldInfo.dvGet),
        undefined,
        [byteOffExpr, f.createTrue()],
      ),
    );
  }

  function buildFieldWriteExpr(curState, fieldInfo, rhsExpr, fastElemIndexExpr) {
    const taVar = f.createIdentifier(curState.taVars.get(fieldInfo.type));
    if (fastElemIndexExpr) {
      const targetElem = buildFieldReadExpr(curState, fieldInfo, fastElemIndexExpr);
      return f.createBinaryExpression(targetElem, ts.SyntaxKind.EqualsToken, rhsExpr);
    }

    const boffId = f.createIdentifier(curState.boffVar);
    const byteOffExpr = fieldInfo.byteOffset === 0
      ? boffId
      : f.createParenthesizedExpression(
          f.createBinaryExpression(boffId, ts.SyntaxKind.PlusToken, numLit(fieldInfo.byteOffset)),
        );
    if (!fieldInfo.dvSet) {
      return f.createBinaryExpression(f.createElementAccessExpression(taVar, byteOffExpr), ts.SyntaxKind.EqualsToken, rhsExpr);
    }
    const shiftedIdx = f.createBinaryExpression(
      byteOffExpr,
      ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
      numLit(fieldInfo.shift),
    );
    return f.createConditionalExpression(
      taVar,
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createParenthesizedExpression(
        f.createBinaryExpression(f.createElementAccessExpression(taVar, shiftedIdx), ts.SyntaxKind.EqualsToken, rhsExpr),
      ),
      f.createToken(ts.SyntaxKind.ColonToken),
      f.createCallExpression(
        f.createPropertyAccessExpression(f.createIdentifier(curState.dvVar), fieldInfo.dvSet),
        undefined,
        [byteOffExpr, rhsExpr, f.createTrue()],
      ),
    );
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

  function containsControlHazardForFastLoop(rootNode, cursorName) {
    let hazard = false;
    function scan(n) {
      if (hazard || !n) return;
      if (ts.isBreakStatement(n) || ts.isLabeledStatement(n) || ts.isSwitchStatement(n)) {
        hazard = true;
        return;
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === cursorName &&
        n.expression.name.text === "bind"
      ) {
        hazard = true;
        return;
      }
      ts.forEachChild(n, scan);
    }
    scan(rootNode);
    return hazard;
  }

  function transformExpr(expr, cursorEnv, fastLoopMap) {
    if (!expr) return expr;

    // 字段写入或复合赋值：c.field = rhs / c.field += rhs
    if (
      ts.isBinaryExpression(expr) &&
      ts.isPropertyAccessExpression(expr.left) &&
      ts.isIdentifier(expr.left.expression)
    ) {
      const cState = cursorEnv.get(expr.left.expression.text);
      if (cState) {
        const fInfo = cState.layout.fieldByName.get(expr.left.name.text);
        const opKind = expr.operatorToken.kind;
        if (fInfo && (opKind === ts.SyntaxKind.EqualsToken || COMPOUND_OP_TO_BINARY.has(opKind))) {
          const fastIdx = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          const rhs = transformExpr(expr.right, cursorEnv, fastLoopMap);
          if (opKind === ts.SyntaxKind.EqualsToken) {
            return buildFieldWriteExpr(cState, fInfo, rhs, fastIdx);
          }
          const binOp = COMPOUND_OP_TO_BINARY.get(opKind);
          const curVal = buildFieldReadExpr(cState, fInfo, fastIdx);
          const combined = f.createParenthesizedExpression(f.createBinaryExpression(curVal, binOp, rhs));
          return buildFieldWriteExpr(cState, fInfo, combined, fastIdx);
        }
      }
    }

    // 字段读取或 c.index 读取
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      const cState = cursorEnv.get(expr.expression.text);
      if (cState) {
        const prop = expr.name.text;
        if (prop === "index") {
          const fastEntry = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          return fastEntry ? fastEntry.loopIdxExpr : f.createIdentifier(cState.idxVar);
        }
        const fInfo = cState.layout.fieldByName.get(prop);
        if (fInfo) {
          const fastIdx = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          return buildFieldReadExpr(cState, fInfo, fastIdx);
        }
      }
    }

    if (ts.isFunctionExpression(expr) || ts.isArrowFunction(expr)) {
      return transformFunctionLike(expr, new Map(topSchemas), new Map());
    }

    return ts.visitEachChild(
      expr,
      (sub) => (ts.isExpression(sub) ? transformExpr(sub, cursorEnv, fastLoopMap) : transformNode(sub, new Map(topSchemas), new Map(), cursorEnv, fastLoopMap)),
      nullCtx,
    );
  }

  function trySpecializeCountedForLoop(forStmt, schemaEnv, viewEnv, cursorEnv, fastLoopMap) {
    if (!forStmt.initializer || !ts.isVariableDeclarationList(forStmt.initializer)) return null;
    if ((forStmt.initializer.flags & ts.NodeFlags.Let) === 0 || forStmt.initializer.declarations.length !== 1) {
      return null;
    }
    const loopDecl = forStmt.initializer.declarations[0];
    if (!ts.isIdentifier(loopDecl.name) || !loopDecl.initializer) return null;
    const initLit = unwrapAstExpr(ts, loopDecl.initializer);
    if (!ts.isNumericLiteral(initLit) || Number(initLit.text) !== 0) return null;
    const loopVarName = loopDecl.name.text;
    if (cursorEnv.has(loopVarName)) return null;

    // 要求条件为 i < limitId（limitId 为循环体内不发生突变的标识符）
    if (
      !forStmt.condition ||
      !ts.isBinaryExpression(forStmt.condition) ||
      forStmt.condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken
    ) {
      return null;
    }
    const condL = unwrapAstExpr(ts, forStmt.condition.left);
    const condR = unwrapAstExpr(ts, forStmt.condition.right);
    if (!ts.isIdentifier(condL) || condL.text !== loopVarName || !ts.isIdentifier(condR)) return null;
    const limitVarName = condR.text;
    if (limitVarName === loopVarName) return null;

    // 要求步进为 i++ / ++i / i += 1
    if (!forStmt.incrementor) return null;
    const inc = unwrapAstExpr(ts, forStmt.incrementor);
    let validInc = false;
    if ((ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc)) && inc.operator === ts.SyntaxKind.PlusPlusToken) {
      const opnd = unwrapAstExpr(ts, inc.operand);
      validInc = ts.isIdentifier(opnd) && opnd.text === loopVarName;
    } else if (ts.isBinaryExpression(inc) && inc.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) {
      const l = unwrapAstExpr(ts, inc.left);
      const r = unwrapAstExpr(ts, inc.right);
      validInc = ts.isIdentifier(l) && l.text === loopVarName && ts.isNumericLiteral(r) && Number(r.text) === 1;
    }
    if (!validInc) return null;

    if (!ts.isBlock(forStmt.statement) || forStmt.statement.statements.length < 2) return null;
    const bodyStmts = forStmt.statement.statements;
    const firstStmt = bodyStmts[0];
    if (
      !ts.isExpressionStatement(firstStmt) ||
      !ts.isCallExpression(firstStmt.expression) ||
      !ts.isPropertyAccessExpression(firstStmt.expression.expression) ||
      firstStmt.expression.expression.name.text !== "bind" ||
      firstStmt.expression.arguments.length !== 1 ||
      !ts.isIdentifier(firstStmt.expression.expression.expression)
    ) {
      return null;
    }
    const cursorName = firstStmt.expression.expression.expression.text;
    const cState = cursorEnv.get(cursorName);
    if (!cState) return null;
    const bindArg = unwrapAstExpr(ts, firstStmt.expression.arguments[0]);
    if (!ts.isIdentifier(bindArg) || bindArg.text !== loopVarName) return null;

    const restBodyStmts = bodyStmts.slice(1);
    if (isIdentifierMutatedIn(loopVarName, f.createBlock(restBodyStmts, true))) return null;
    if (isIdentifierMutatedIn(limitVarName, forStmt.statement)) return null;
    for (const s of restBodyStmts) {
      if (containsControlHazardForFastLoop(s, cursorName)) return null;
    }

    // 构造快路径守卫条件：所有需要的 TypedArray 均对齐非空 且 limit <= _jblen
    const limitId = f.createIdentifier(limitVarName);
    const lenId = f.createIdentifier(cState.lenVar);
    let guardCond = f.createBinaryExpression(limitId, ts.SyntaxKind.LessThanEqualsToken, lenId);
    for (const t of cState.layout.neededTypes) {
      const taId = f.createIdentifier(cState.taVars.get(t));
      guardCond = f.createBinaryExpression(
        f.createBinaryExpression(taId, ts.SyntaxKind.ExclamationEqualsEqualsToken, f.createNull()),
        ts.SyntaxKind.AmpersandAmpersandToken,
        guardCond,
      );
    }

    // 按不同标量宽度预先计算单调非负线性基址 `const _jbo = i * elemStride`，保留 V8 TurboFan 范围分析以消除边界检查
    const baseByShift = new Map();
    const baseDecls = [];
    for (const fld of cState.layout.fields) {
      if (baseByShift.has(fld.shift)) continue;
      const elemStride = cState.layout.byteStride >>> fld.shift;
      if (elemStride === 1) {
        baseByShift.set(fld.shift, f.createIdentifier(loopVarName));
      } else {
        const baseVarName = `_jbco_${uidCounter++}`;
        baseDecls.push(
          f.createVariableDeclaration(
            baseVarName,
            undefined,
            undefined,
            f.createBinaryExpression(f.createIdentifier(loopVarName), ts.SyntaxKind.AsteriskToken, numLit(elemStride)),
          ),
        );
        baseByShift.set(fld.shift, f.createIdentifier(baseVarName));
      }
    }
    const nextFastMap = new Map(fastLoopMap || []);
    nextFastMap.set(cursorName, { loopIdxExpr: f.createIdentifier(loopVarName), baseByShift });

    const fastBodyStmts = transformStatementList(restBodyStmts, schemaEnv, viewEnv, cursorEnv, nextFastMap);
    if (baseDecls.length > 0) {
      fastBodyStmts.unshift(
        f.createVariableStatement(undefined, f.createVariableDeclarationList(baseDecls, ts.NodeFlags.Const)),
      );
    }
    const fastFor = f.createForStatement(
      forStmt.initializer,
      forStmt.condition,
      forStmt.incrementor,
      f.createBlock(fastBodyStmts, true),
    );
    const syncAfterFast = f.createIfStatement(
      f.createBinaryExpression(limitId, ts.SyntaxKind.GreaterThanToken, numLit(0)),
      f.createBlock(
        [
          f.createExpressionStatement(
            f.createBinaryExpression(
              f.createIdentifier(cState.idxVar),
              ts.SyntaxKind.EqualsToken,
              f.createBinaryExpression(
                f.createParenthesizedExpression(f.createBinaryExpression(limitId, ts.SyntaxKind.MinusToken, numLit(1))),
                ts.SyntaxKind.BarToken,
                numLit(0),
              ),
            ),
          ),
          f.createExpressionStatement(
            f.createBinaryExpression(
              f.createIdentifier(cState.boffVar),
              ts.SyntaxKind.EqualsToken,
              makeByteOffsetMulExpr(f.createIdentifier(cState.idxVar), cState.layout.byteStride),
            ),
          ),
        ],
        true,
      ),
    );

    const slowBodyStmts = transformStatementList(bodyStmts, schemaEnv, viewEnv, cursorEnv, fastLoopMap);
    const slowFor = f.createForStatement(
      forStmt.initializer,
      forStmt.condition,
      forStmt.incrementor,
      f.createBlock(slowBodyStmts, true),
    );

    return f.createIfStatement(guardCond, f.createBlock([fastFor, syncAfterFast], true), slowFor);
  }

  function transformStatementList(statements, outerSchemas, outerViews, outerCursors, fastLoopMap) {
    const schemaEnv = new Map(outerSchemas);
    const viewEnv = new Map(outerViews);
    const cursorEnv = new Map(outerCursors);
    const out = [];

    for (let idx = 0; idx < statements.length; idx += 1) {
      const stmt = statements[idx];
      const remaining = statements.slice(idx + 1);

      // 记录局部 const Struct = defineStruct(...) 与 const view = Struct.allocate(...)
      if (ts.isVariableStatement(stmt)) {
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
        if (isConst && stmt.declarationList.declarations.length === 1) {
          const decl = stmt.declarationList.declarations[0];
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            const vName = decl.name.text;

            // 检测 const c = <viewExpr>.cursor(initArg?)
            const initUnwrapped = unwrapAstExpr(ts, decl.initializer);
            if (
              ts.isCallExpression(initUnwrapped) &&
              ts.isPropertyAccessExpression(initUnwrapped.expression) &&
              initUnwrapped.expression.name.text === "cursor" &&
              initUnwrapped.arguments.length <= 1 &&
              !initUnwrapped.arguments.some((a) => ts.isSpreadElement(a))
            ) {
              const targetLayout = resolveViewExprLayout(initUnwrapped.expression.expression, schemaEnv, viewEnv);
              if (targetLayout && canInlineCursorVariable(vName, targetLayout, remaining)) {
                const cid = uidCounter++;
                const viewTmp = `_jbct_${cid}`;
                const jbvTmp = `_jbcv_${cid}`;
                const lenTmp = `_jbclen_${cid}`;
                const dvTmp = `_jbcdv_${cid}`;
                const idxTmp = `_jbci_${cid}`;
                const boffTmp = `_jbcbo_${cid}`;
                const taVars = new Map();
                for (const t of targetLayout.neededTypes) {
                  taVars.set(t, `_jbcta_${cid}_${t}`);
                }

                const transformedViewExpr = transformExpr(
                  initUnwrapped.expression.expression,
                  cursorEnv,
                  fastLoopMap,
                );
                const anyType = !isJavaScript ? f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword) : undefined;
                const viewAsAny = !isJavaScript
                  ? f.createAsExpression(f.createIdentifier(viewTmp), f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword))
                  : f.createIdentifier(viewTmp);

                const constDecls = [
                  f.createVariableDeclaration(viewTmp, undefined, undefined, transformedViewExpr),
                  f.createVariableDeclaration(
                    jbvTmp,
                    undefined,
                    anyType,
                    f.createPropertyAccessExpression(viewAsAny, "_jbv"),
                  ),
                  f.createVariableDeclaration(
                    lenTmp,
                    undefined,
                    undefined,
                    f.createPropertyAccessExpression(f.createIdentifier(viewTmp), "length"),
                  ),
                  f.createVariableDeclaration(
                    dvTmp,
                    undefined,
                    anyType,
                    f.createConditionalExpression(
                      f.createIdentifier(jbvTmp),
                      f.createToken(ts.SyntaxKind.QuestionToken),
                      f.createPropertyAccessExpression(f.createIdentifier(jbvTmp), "dv"),
                      f.createToken(ts.SyntaxKind.ColonToken),
                      f.createNull(),
                    ),
                  ),
                ];

                for (const t of targetLayout.neededTypes) {
                  constDecls.push(
                    f.createVariableDeclaration(
                      taVars.get(t),
                      undefined,
                      anyType,
                      f.createConditionalExpression(
                        f.createIdentifier(jbvTmp),
                        f.createToken(ts.SyntaxKind.QuestionToken),
                        f.createPropertyAccessExpression(f.createIdentifier(jbvTmp), t),
                        f.createToken(ts.SyntaxKind.ColonToken),
                        f.createNull(),
                      ),
                    ),
                  );
                }

                out.push(
                  f.createVariableStatement(
                    undefined,
                    f.createVariableDeclarationList(constDecls, ts.NodeFlags.Const),
                  ),
                );
                out.push(
                  f.createVariableStatement(
                    undefined,
                    f.createVariableDeclarationList(
                      [
                        f.createVariableDeclaration(idxTmp, undefined, undefined, numLit(0)),
                        f.createVariableDeclaration(boffTmp, undefined, undefined, numLit(0)),
                      ],
                      ts.NodeFlags.Let,
                    ),
                  ),
                );

                const curState = {
                  cursorName: vName,
                  layout: targetLayout,
                  lenVar: lenTmp,
                  dvVar: dvTmp,
                  idxVar: idxTmp,
                  boffVar: boffTmp,
                  taVars,
                };

                // 若传入了非零初始索引，保持与 struct-view.ts 完全一致的初始绑定检查
                if (initUnwrapped.arguments.length === 1) {
                  const arg0 = unwrapAstExpr(ts, initUnwrapped.arguments[0]);
                  const isZeroLit = ts.isNumericLiteral(arg0) && Number(arg0.text) === 0;
                  if (!isZeroLit) {
                    const initExpr = transformExpr(initUnwrapped.arguments[0], cursorEnv, fastLoopMap);
                    const initValVar = `_jbcinit_${cid}`;
                    out.push(
                      f.createVariableStatement(
                        undefined,
                        f.createVariableDeclarationList(
                          [f.createVariableDeclaration(initValVar, undefined, undefined, initExpr)],
                          ts.NodeFlags.Const,
                        ),
                      ),
                    );
                    out.push(
                      f.createIfStatement(
                        f.createBinaryExpression(
                          f.createBinaryExpression(f.createIdentifier(lenTmp), ts.SyntaxKind.GreaterThanToken, numLit(0)),
                          ts.SyntaxKind.BarBarToken,
                          f.createBinaryExpression(f.createIdentifier(initValVar), ts.SyntaxKind.ExclamationEqualsEqualsToken, numLit(0)),
                        ),
                        f.createBlock(buildInlineBindStatements(curState, f.createIdentifier(initValVar)), true),
                      ),
                    );
                  }
                }

                cursorEnv.set(vName, curState);
                inlinedCount += 1;
                continue;
              }
            }

            const definedSchema = parseDefineStructCallLayout(ts, decl.initializer);
            if (definedSchema) {
              schemaEnv.set(vName, definedSchema);
            } else {
              const viewLayout =
                resolveViewExprLayout(decl.initializer, schemaEnv, viewEnv) ||
                resolveTypeNodeStructLayout(decl.type, schemaEnv);
              if (viewLayout) {
                viewEnv.set(vName, viewLayout);
              }
            }
          }
        }

        // 若新声明遮蔽了已有变量，及时移除旧绑定
        for (const d of stmt.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) {
            if (cursorEnv.has(d.name.text)) cursorEnv.delete(d.name.text);
          }
        }
      }

      // 独立语句 c.bind(idxExpr);
      if (
        ts.isExpressionStatement(stmt) &&
        ts.isCallExpression(stmt.expression) &&
        ts.isPropertyAccessExpression(stmt.expression.expression) &&
        stmt.expression.expression.name.text === "bind" &&
        ts.isIdentifier(stmt.expression.expression.expression)
      ) {
        const cState = cursorEnv.get(stmt.expression.expression.expression.text);
        if (cState && stmt.expression.arguments.length === 1) {
          const idxArg = transformExpr(stmt.expression.arguments[0], cursorEnv, fastLoopMap);
          out.push(...buildInlineBindStatements(cState, idxArg));
          continue;
        }
      }

      // 计数 for 循环特化（外提边界与对齐判定）
      if (ts.isForStatement(stmt) && cursorEnv.size > 0) {
        const specialized = trySpecializeCountedForLoop(stmt, schemaEnv, viewEnv, cursorEnv, fastLoopMap);
        if (specialized) {
          out.push(specialized);
          continue;
        }
      }

      out.push(transformNode(stmt, schemaEnv, viewEnv, cursorEnv, fastLoopMap));
    }
    return out;
  }

  function transformFunctionLike(fnNode, outerSchemas, outerViews) {
    if (!fnNode.body) return fnNode;
    const fnViews = new Map(outerViews);
    for (const p of fnNode.parameters) {
      if (ts.isIdentifier(p.name)) {
        fnViews.delete(p.name.text);
        if (p.type && !isIdentifierMutatedIn(p.name.text, fnNode.body)) {
          const paramLayout = resolveTypeNodeStructLayout(p.type, outerSchemas);
          if (paramLayout) {
            fnViews.set(p.name.text, paramLayout);
          }
        }
      }
    }
    if (!ts.isBlock(fnNode.body)) return fnNode;
    const nextBody = f.updateBlock(
      fnNode.body,
      transformStatementList(fnNode.body.statements, outerSchemas, fnViews, new Map(), null),
    );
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
    return fnNode;
  }

  function wrapChildStmt(stmt, schemaEnv, viewEnv, cursorEnv, fastLoopMap) {
    if (ts.isBlock(stmt)) {
      return f.updateBlock(stmt, transformStatementList(stmt.statements, schemaEnv, viewEnv, cursorEnv, fastLoopMap));
    }
    const list = transformStatementList([stmt], schemaEnv, viewEnv, cursorEnv, fastLoopMap);
    return list.length === 1 ? list[0] : f.createBlock(list, true);
  }

  function transformNode(node, schemaEnv, viewEnv, cursorEnv, fastLoopMap) {
    if (!node) return node;
    if (ts.isBlock(node)) {
      return f.updateBlock(node, transformStatementList(node.statements, schemaEnv, viewEnv, cursorEnv, fastLoopMap));
    }
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      return transformFunctionLike(node, schemaEnv, viewEnv);
    }
    if (ts.isClassDeclaration(node)) {
      const nextMembers = node.members.map((m) =>
        ts.isMethodDeclaration(m) ? transformFunctionLike(m, schemaEnv, viewEnv) : m,
      );
      return f.updateClassDeclaration(node, node.modifiers, node.name, node.typeParameters, node.heritageClauses, nextMembers);
    }
    if (ts.isIfStatement(node)) {
      return f.updateIfStatement(
        node,
        transformExpr(node.expression, cursorEnv, fastLoopMap),
        wrapChildStmt(node.thenStatement, schemaEnv, viewEnv, cursorEnv, fastLoopMap),
        node.elseStatement ? wrapChildStmt(node.elseStatement, schemaEnv, viewEnv, cursorEnv, fastLoopMap) : undefined,
      );
    }
    if (ts.isForStatement(node)) {
      const loopCursorEnv = new Map(cursorEnv);
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const d of node.initializer.declarations) {
          if (ts.isIdentifier(d.name)) loopCursorEnv.delete(d.name.text);
        }
      }
      const nextInit = node.initializer && ts.isExpression(node.initializer)
        ? transformExpr(node.initializer, loopCursorEnv, fastLoopMap)
        : node.initializer;
      const nextCond = node.condition ? transformExpr(node.condition, loopCursorEnv, fastLoopMap) : undefined;
      const nextInc = node.incrementor ? transformExpr(node.incrementor, loopCursorEnv, fastLoopMap) : undefined;
      return f.updateForStatement(
        node,
        nextInit,
        nextCond,
        nextInc,
        wrapChildStmt(node.statement, schemaEnv, viewEnv, loopCursorEnv, fastLoopMap),
      );
    }
    if (ts.isWhileStatement(node)) {
      return f.updateWhileStatement(
        node,
        transformExpr(node.expression, cursorEnv, fastLoopMap),
        wrapChildStmt(node.statement, schemaEnv, viewEnv, cursorEnv, fastLoopMap),
      );
    }
    if (ts.isDoStatement(node)) {
      return f.updateDoStatement(
        node,
        wrapChildStmt(node.statement, schemaEnv, viewEnv, cursorEnv, fastLoopMap),
        transformExpr(node.expression, cursorEnv, fastLoopMap),
      );
    }
    if (ts.isExpression(node)) {
      return transformExpr(node, cursorEnv, fastLoopMap);
    }

    return ts.visitEachChild(
      node,
      (ch) => transformNode(ch, schemaEnv, viewEnv, cursorEnv, fastLoopMap),
      nullCtx,
    );
  }

  const nextTopStmts = transformStatementList(sf.statements, topSchemas, new Map(), new Map(), null);
  if (inlinedCount === 0) {
    return { sf, inlinedCount: 0 };
  }
  return {
    sf: f.updateSourceFile(sf, nextTopStmts),
    inlinedCount,
  };
}

const AOT_STRIPPABLE_STRUCT_SPECIFIERS = new Set([
  "defineStruct",
  "StructArrayView",
  "StructCursor",
  "StructCursorBase",
  "DefinedStructType",
  "StructLayoutInfo",
  "StructFieldLayout",
  "StructSchemaSpec",
  "StructScalarType",
  "StructFieldValues",
  "StructAllocateOptions",
]);

function loadExportedSchemasFromSourceText(ts, rawSource, fileName = "schema.ts") {
  const map = new Map();
  if (!rawSource || !rawSource.includes("defineStruct")) return map;
  try {
    const extSf = ts.createSourceFile(
      fileName,
      rawSource,
      ts.ScriptTarget.ES2022,
      true,
      fileName.endsWith(".js") ? ts.ScriptKind.JS : ts.ScriptKind.TS,
    );
    for (const st of extSf.statements) {
      if (ts.isVariableStatement(st)) {
        const isExported = Boolean(
          st.modifiers && st.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
        );
        if (!isExported) continue;
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer) {
            const layout = parseDefineStructCallLayout(ts, d.initializer);
            if (layout) map.set(d.name.text, layout);
          }
        }
      }
    }
  } catch {
    // fallback safely
  }
  return map;
}

function resolveInMemoryRelativeSchemas(ts, fromRelPath, spec, inMemoryFilesByRelPath) {
  if (!inMemoryFilesByRelPath || !fromRelPath || !spec || !spec.startsWith(".")) return null;
  const fromDir = path.posix.dirname(String(fromRelPath).replace(/\\/g, "/"));
  const baseNorm = path.posix.normalize(path.posix.join(fromDir === "." ? "" : fromDir, spec));
  const stripped = baseNorm.replace(/\.(?:js|cjs|mjs|ts)$/i, "");
  const candidates = [baseNorm, `${stripped}.ts`, `${stripped}.js`, `${stripped}/index.ts`];
  for (const cand of candidates) {
    const src = inMemoryFilesByRelPath.get(cand);
    if (typeof src === "string") {
      return loadExportedSchemasFromSourceText(ts, src, cand);
    }
  }
  return null;
}

/**
 * 将 `defineStruct` / `StructArrayView<typeof Schema>` 纯计算模块降级为 AOT C++20 / Wasm SIMD
 * 零拷贝 `Uint8Array` (`AotSpan<uint8_t>`) 对齐指针访问，保持 100% 原生写法透明编译。
 */
function lowerStructViewsForAot({
  ts,
  sourceText,
  fileName = "module.ts",
  relPath = "",
  inMemoryFilesByRelPath = null,
}) {
  const src = String(sourceText || "");
  if (!src.includes("defineStruct") && !src.includes("StructArrayView") && !src.includes(".cursor(")) {
    return {
      code: src,
      transformed: false,
      exportedStructStubLines: [],
      hasUnsupportedStructEscape: false,
    };
  }

  const f = ts.factory;
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const topSchemas = new Map();
  const exportedStructStubLines = [];
  const keptTopStatements = [];
  let strippedSomething = false;
  let hasUnsupportedStructEscape = false;

  const numLit = (n) =>
    n < 0
      ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(Math.abs(n)))
      : f.createNumericLiteral(n);

  function resolveTypeNodeLayout(typeNode) {
    if (!typeNode || !ts.isTypeReferenceNode(typeNode)) return null;
    const typeNameText = ts.isIdentifier(typeNode.typeName)
      ? typeNode.typeName.text
      : ts.isQualifiedName(typeNode.typeName)
        ? typeNode.typeName.right.text
        : "";
    if (!typeNode.typeArguments || typeNode.typeArguments.length === 0) return null;
    const arg0 = typeNode.typeArguments[0];
    if (typeNameText === "StructArrayView" && ts.isTypeQueryNode(arg0) && ts.isIdentifier(arg0.exprName)) {
      return topSchemas.get(arg0.exprName.text) || null;
    }
    if (
      typeNameText === "ReturnType" &&
      ts.isTypeQueryNode(arg0) &&
      ts.isQualifiedName(arg0.exprName) &&
      ts.isIdentifier(arg0.exprName.left) &&
      (arg0.exprName.right.text === "allocate" || arg0.exprName.right.text === "over")
    ) {
      return topSchemas.get(arg0.exprName.left.text) || null;
    }
    return null;
  }

  // Pass 1: collect top-level & imported defineStruct schemas and strip struct-only imports/declarations
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const modSpec = st.moduleSpecifier.text;
      if (!st.importClause) {
        keptTopStatements.push(st);
        continue;
      }
      if (st.importClause.isTypeOnly) {
        strippedSomething = true;
        continue;
      }
      if (
        (modSpec === "godottsx" ||
          modSpec === "godottsx/godot" ||
          modSpec === "godottsx/godot.js" ||
          modSpec === "godottsx/struct-view" ||
          modSpec === "godottsx/struct-view.js") &&
        !st.importClause.name &&
        st.importClause.namedBindings &&
        ts.isNamedImports(st.importClause.namedBindings)
      ) {
        const remainingSpecs = [];
        for (const el of st.importClause.namedBindings.elements) {
          const origName = el.propertyName ? el.propertyName.text : el.name.text;
          if (el.isTypeOnly || AOT_STRIPPABLE_STRUCT_SPECIFIERS.has(origName)) {
            strippedSomething = true;
          } else {
            remainingSpecs.push(el);
          }
        }
        if (remainingSpecs.length === 0) {
          strippedSomething = true;
          continue;
        }
        if (remainingSpecs.length !== st.importClause.namedBindings.elements.length) {
          keptTopStatements.push(
            f.updateImportDeclaration(
              st,
              st.modifiers,
              f.updateImportClause(
                st.importClause,
                false,
                st.importClause.name,
                f.updateNamedImports(st.importClause.namedBindings, remainingSpecs),
              ),
              st.moduleSpecifier,
              st.attributes,
            ),
          );
          continue;
        }
      } else if (
        modSpec.startsWith(".") &&
        !st.importClause.name &&
        st.importClause.namedBindings &&
        ts.isNamedImports(st.importClause.namedBindings)
      ) {
        const memSchemas = resolveInMemoryRelativeSchemas(
          ts,
          relPath || fileName,
          modSpec,
          inMemoryFilesByRelPath,
        );
        const diskTarget = !memSchemas ? resolveRelativeModuleCandidate(fileName, modSpec) : null;
        const exportedMap = memSchemas || (diskTarget ? loadExportedSchemasFromModuleFile(ts, diskTarget) : null);
        if (exportedMap && exportedMap.size > 0) {
          let allSchemas = true;
          for (const el of st.importClause.namedBindings.elements) {
            if (el.isTypeOnly) continue;
            const origName = el.propertyName ? el.propertyName.text : el.name.text;
            const layout = exportedMap.get(origName);
            if (layout) {
              topSchemas.set(el.name.text, layout);
            } else {
              allSchemas = false;
            }
          }
          if (allSchemas) {
            strippedSomething = true;
            continue;
          }
        }
      }
      keptTopStatements.push(st);
      continue;
    }

    if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const) !== 0) {
      const isExported = Boolean(
        st.modifiers && st.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      );
      const remainingDecls = [];
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer) {
          const layout = parseDefineStructCallLayout(ts, d.initializer);
          if (layout) {
            topSchemas.set(d.name.text, layout);
            strippedSomething = true;
            if (isExported) {
              const specObj = {};
              for (const fld of layout.fields) specObj[fld.name] = fld.type;
              exportedStructStubLines.push(
                `exports.${d.name.text} = require("godottsx").defineStruct(${JSON.stringify(specObj)});`,
              );
            }
            continue;
          }
        }
        remainingDecls.push(d);
      }
      if (remainingDecls.length === 0) {
        continue;
      }
      if (remainingDecls.length !== st.declarationList.declarations.length) {
        keptTopStatements.push(
          f.updateVariableStatement(
            st,
            st.modifiers,
            f.updateVariableDeclarationList(st.declarationList, remainingDecls),
          ),
        );
        continue;
      }
    }

    keptTopStatements.push(st);
  }

  if (topSchemas.size === 0) {
    return {
      code: src,
      transformed: false,
      exportedStructStubLines: [],
      hasUnsupportedStructEscape: false,
    };
  }

  // Pass 2: collect module function signatures & StructArrayView parameter layouts
  const fnParamLayouts = new Map();
  let sawStructViewParam = false;
  for (const st of keptTopStatements) {
    if (ts.isFunctionDeclaration(st) && st.name) {
      if (st.type && resolveTypeNodeLayout(st.type)) {
        hasUnsupportedStructEscape = true;
        break;
      }
      const pLayouts = st.parameters.map((p) => (p.type ? resolveTypeNodeLayout(p.type) : null));
      if (pLayouts.some(Boolean)) {
        sawStructViewParam = true;
      }
      fnParamLayouts.set(st.name.text, pLayouts);
    }
  }

  if (hasUnsupportedStructEscape || !sawStructViewParam) {
    return {
      code: src,
      transformed: false,
      exportedStructStubLines: [],
      hasUnsupportedStructEscape: true,
    };
  }

  const COMPOUND_OP_TO_BINARY = new Map([
    [ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.PlusToken],
    [ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.MinusToken],
    [ts.SyntaxKind.AsteriskEqualsToken, ts.SyntaxKind.AsteriskToken],
    [ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.SlashToken],
    [ts.SyntaxKind.PercentEqualsToken, ts.SyntaxKind.PercentToken],
    [ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.BarToken],
    [ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.AmpersandToken],
    [ts.SyntaxKind.CaretEqualsToken, ts.SyntaxKind.CaretToken],
    [ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.LessThanLessThanToken],
    [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanToken],
    [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken],
  ]);

  let uid = 0;

  function isMutatedIn(varName, rootNode) {
    let mutated = false;
    const walk = (n) => {
      if (mutated || !n) return;
      if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) {
        const opnd = unwrapAstExpr(ts, n.operand);
        if (ts.isIdentifier(opnd) && opnd.text === varName) {
          mutated = true;
          return;
        }
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        const lhs = unwrapAstExpr(ts, n.left);
        if (ts.isIdentifier(lhs) && lhs.text === varName) {
          mutated = true;
          return;
        }
      }
      ts.forEachChild(n, walk);
    };
    walk(rootNode);
    return mutated;
  }

  function validateCursorNonEscaping(cursorName, layout, followingStmts) {
    let ok = true;
    const scan = (node, shadowed) => {
      if (!ok || !node) return;
      if (ts.isBlock(node)) {
        let s = shadowed;
        for (const st of node.statements) {
          scan(st, s);
          if (!ok) return;
          if (ts.isVariableStatement(st)) {
            for (const d of st.declarationList.declarations) {
              if (ts.isIdentifier(d.name) && d.name.text === cursorName) s = true;
            }
          }
        }
        return;
      }
      if (ts.isFunctionLike(node)) {
        ok = false;
        return;
      }
      if (shadowed) return;
      if (ts.isIdentifier(node) && node.text === cursorName) {
        const p = node.parent;
        if (!p || !ts.isPropertyAccessExpression(p) || p.expression !== node) {
          ok = false;
          return;
        }
        const prop = p.name.text;
        if (prop === "bind") {
          const cp = p.parent;
          if (
            !cp ||
            !ts.isCallExpression(cp) ||
            cp.expression !== p ||
            cp.arguments.length !== 1 ||
            !cp.parent ||
            !ts.isExpressionStatement(cp.parent)
          ) {
            ok = false;
          }
          return;
        }
        if (prop === "index") {
          const gp = p.parent;
          if (
            gp &&
            ((ts.isBinaryExpression(gp) &&
              gp.left === p &&
              gp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
              gp.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
              ((ts.isPrefixUnaryExpression(gp) || ts.isPostfixUnaryExpression(gp)) && gp.operand === p))
          ) {
            ok = false;
          }
          return;
        }
        if (!layout.fieldByName.has(prop)) {
          ok = false;
          return;
        }
        const gp = p.parent;
        if (gp) {
          if ((ts.isPrefixUnaryExpression(gp) || ts.isPostfixUnaryExpression(gp)) && gp.operand === p) {
            if (gp.operator === ts.SyntaxKind.PlusPlusToken || gp.operator === ts.SyntaxKind.MinusMinusToken) {
              ok = false;
            }
          } else if (
            ts.isBinaryExpression(gp) &&
            gp.left === p &&
            gp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            gp.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
            gp.operatorToken.kind !== ts.SyntaxKind.EqualsToken &&
            !COMPOUND_OP_TO_BINARY.has(gp.operatorToken.kind)
          ) {
            ok = false;
          }
        }
        return;
      }
      ts.forEachChild(node, (ch) => scan(ch, shadowed));
    };
    let sh = false;
    for (const st of followingStmts) {
      scan(st, sh);
      if (!ok) return false;
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.name.text === cursorName) sh = true;
        }
      }
    }
    return ok;
  }

  function makeAotLoadCall(viewName, fieldInfo, baseByteOffExpr, unchecked) {
    const fnName = `${unchecked ? "__jb_aot_uload_" : "__jb_aot_sload_"}${fieldInfo.type}`;
    const offExpr =
      fieldInfo.byteOffset === 0
        ? baseByteOffExpr
        : f.createBinaryExpression(baseByteOffExpr, ts.SyntaxKind.PlusToken, numLit(fieldInfo.byteOffset));
    return f.createCallExpression(f.createIdentifier(fnName), undefined, [
      f.createIdentifier(viewName),
      offExpr,
    ]);
  }

  function makeAotStoreCall(viewName, fieldInfo, baseByteOffExpr, valExpr, unchecked) {
    const fnName = `${unchecked ? "__jb_aot_ustore_" : "__jb_aot_sstore_"}${fieldInfo.type}`;
    const offExpr =
      fieldInfo.byteOffset === 0
        ? baseByteOffExpr
        : f.createBinaryExpression(baseByteOffExpr, ts.SyntaxKind.PlusToken, numLit(fieldInfo.byteOffset));
    return f.createCallExpression(f.createIdentifier(fnName), undefined, [
      f.createIdentifier(viewName),
      offExpr,
      valExpr,
    ]);
  }

  function makeStrideMul(idxExpr, byteStride) {
    if (byteStride === 1) return idxExpr;
    return f.createBinaryExpression(idxExpr, ts.SyntaxKind.AsteriskToken, numLit(byteStride));
  }

  function buildBindStmts(curState, idxExpr) {
    return [
      f.createExpressionStatement(
        f.createBinaryExpression(
          f.createIdentifier(curState.idxVar),
          ts.SyntaxKind.EqualsToken,
          f.createBinaryExpression(idxExpr, ts.SyntaxKind.BarToken, numLit(0)),
        ),
      ),
      f.createExpressionStatement(
        f.createBinaryExpression(
          f.createIdentifier(curState.boffVar),
          ts.SyntaxKind.EqualsToken,
          makeStrideMul(f.createIdentifier(curState.idxVar), curState.layout.byteStride),
        ),
      ),
    ];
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

  function transformAotExpr(expr, viewEnv, cursorEnv, fastLoopMap) {
    if (!expr) return expr;

    if (ts.isIdentifier(expr) && topSchemas.has(expr.text)) {
      hasUnsupportedStructEscape = true;
      return expr;
    }

    // Cursor field write or compound write: c.field = rhs / c.field += rhs
    if (
      ts.isBinaryExpression(expr) &&
      ts.isPropertyAccessExpression(expr.left) &&
      ts.isIdentifier(expr.left.expression)
    ) {
      const cState = cursorEnv.get(expr.left.expression.text);
      if (cState) {
        const fInfo = cState.layout.fieldByName.get(expr.left.name.text);
        const opKind = expr.operatorToken.kind;
        if (fInfo && (opKind === ts.SyntaxKind.EqualsToken || COMPOUND_OP_TO_BINARY.has(opKind))) {
          const fastEntry = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          const baseOff = fastEntry ? fastEntry.baseByteOffId : f.createIdentifier(cState.boffVar);
          const unchecked = Boolean(fastEntry);
          const rhs = transformAotExpr(expr.right, viewEnv, cursorEnv, fastLoopMap);
          if (opKind === ts.SyntaxKind.EqualsToken) {
            return makeAotStoreCall(cState.viewName, fInfo, baseOff, rhs, unchecked);
          }
          const binOp = COMPOUND_OP_TO_BINARY.get(opKind);
          const curRead = makeAotLoadCall(cState.viewName, fInfo, baseOff, unchecked);
          const combined = f.createBinaryExpression(curRead, binOp, rhs);
          return makeAotStoreCall(cState.viewName, fInfo, baseOff, combined, unchecked);
        }
      }
    }

    // Direct view methods: view.getField(idx, "f") / view.setField(idx, "f", val) / helperFn(..., view, ...)
    if (ts.isCallExpression(expr)) {
      if (ts.isPropertyAccessExpression(expr.expression) && ts.isIdentifier(expr.expression.expression)) {
        const recvName = expr.expression.expression.text;
        const vLayout = viewEnv.get(recvName);
        if (vLayout) {
          const mName = expr.expression.name.text;
          if (mName === "getField" && expr.arguments.length === 2 && ts.isStringLiteral(expr.arguments[1])) {
            const fInfo = vLayout.fieldByName.get(expr.arguments[1].text);
            if (fInfo) {
              const idxArg = transformAotExpr(expr.arguments[0], viewEnv, cursorEnv, fastLoopMap);
              const boff = makeStrideMul(
                f.createParenthesizedExpression(f.createBinaryExpression(idxArg, ts.SyntaxKind.BarToken, numLit(0))),
                vLayout.byteStride,
              );
              return makeAotLoadCall(recvName, fInfo, boff, false);
            }
          }
          if (mName === "setField" && expr.arguments.length === 3 && ts.isStringLiteral(expr.arguments[1])) {
            const fInfo = vLayout.fieldByName.get(expr.arguments[1].text);
            if (fInfo) {
              const idxArg = transformAotExpr(expr.arguments[0], viewEnv, cursorEnv, fastLoopMap);
              const valArg = transformAotExpr(expr.arguments[2], viewEnv, cursorEnv, fastLoopMap);
              const boff = makeStrideMul(
                f.createParenthesizedExpression(f.createBinaryExpression(idxArg, ts.SyntaxKind.BarToken, numLit(0))),
                vLayout.byteStride,
              );
              return makeAotStoreCall(recvName, fInfo, boff, valArg, false);
            }
          }
          hasUnsupportedStructEscape = true;
          return expr;
        }
      }

      if (ts.isIdentifier(expr.expression) && fnParamLayouts.has(expr.expression.text)) {
        const expectedLayouts = fnParamLayouts.get(expr.expression.text);
        const nextArgs = expr.arguments.map((arg, idx) => {
          const u = unwrapAstExpr(ts, arg);
          if (ts.isIdentifier(u) && viewEnv.has(u.text)) {
            const actualLayout = viewEnv.get(u.text);
            const expLayout = expectedLayouts[idx];
            if (!expLayout || expLayout.byteStride !== actualLayout.byteStride) {
              hasUnsupportedStructEscape = true;
            }
            return f.createIdentifier(u.text);
          }
          return transformAotExpr(arg, viewEnv, cursorEnv, fastLoopMap);
        });
        return f.updateCallExpression(expr, expr.expression, expr.typeArguments, nextArgs);
      }
    }

    // Cursor field read / c.index OR view.length / view.byteLength / view.byteStride
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      const targetName = expr.expression.text;
      const cState = cursorEnv.get(targetName);
      if (cState) {
        const prop = expr.name.text;
        if (prop === "index") {
          const fastEntry = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          return fastEntry ? fastEntry.loopIdxExpr : f.createIdentifier(cState.idxVar);
        }
        const fInfo = cState.layout.fieldByName.get(prop);
        if (fInfo) {
          const fastEntry = fastLoopMap ? fastLoopMap.get(cState.cursorName) || null : null;
          const baseOff = fastEntry ? fastEntry.baseByteOffId : f.createIdentifier(cState.boffVar);
          return makeAotLoadCall(cState.viewName, fInfo, baseOff, Boolean(fastEntry));
        }
        hasUnsupportedStructEscape = true;
        return expr;
      }

      const vLayout = viewEnv.get(targetName);
      if (vLayout) {
        const prop = expr.name.text;
        if (prop === "byteStride") {
          return numLit(vLayout.byteStride);
        }
        if (prop === "byteLength") {
          return f.createPropertyAccessExpression(f.createIdentifier(targetName), "length");
        }
        if (prop === "length") {
          return f.createCallExpression(f.createIdentifier("__jb_aot_slen"), undefined, [
            f.createIdentifier(targetName),
            numLit(vLayout.byteStride),
          ]);
        }
        hasUnsupportedStructEscape = true;
        return expr;
      }
    }

    // Bare escaping view identifier
    if (ts.isIdentifier(expr) && viewEnv.has(expr.text)) {
      hasUnsupportedStructEscape = true;
      return expr;
    }

    return ts.visitEachChild(
      expr,
      (sub) =>
        ts.isExpression(sub)
          ? transformAotExpr(sub, viewEnv, cursorEnv, fastLoopMap)
          : transformAotNode(sub, viewEnv, cursorEnv, fastLoopMap),
      nullCtx,
    );
  }

  function hasLoopHazard(rootNode, boundCursorNames) {
    let hazard = false;
    const scan = (n) => {
      if (hazard || !n) return;
      if (ts.isBreakStatement(n) || ts.isLabeledStatement(n) || ts.isSwitchStatement(n)) {
        hazard = true;
        return;
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        boundCursorNames.has(n.expression.expression.text) &&
        n.expression.name.text === "bind"
      ) {
        hazard = true;
        return;
      }
      ts.forEachChild(n, scan);
    };
    scan(rootNode);
    return hazard;
  }

  function trySpecializeAotForLoop(forStmt, viewEnv, cursorEnv, fastLoopMap) {
    if (!forStmt.initializer || !ts.isVariableDeclarationList(forStmt.initializer)) return null;
    if ((forStmt.initializer.flags & ts.NodeFlags.Let) === 0 || forStmt.initializer.declarations.length !== 1) {
      return null;
    }
    const loopDecl = forStmt.initializer.declarations[0];
    if (!ts.isIdentifier(loopDecl.name) || !loopDecl.initializer) return null;
    const loopVarName = loopDecl.name.text;
    if (cursorEnv.has(loopVarName) || viewEnv.has(loopVarName)) return null;

    const initUnwrapped = unwrapAstExpr(ts, loopDecl.initializer);
    const isZeroInit = ts.isNumericLiteral(initUnwrapped) && Number(initUnwrapped.text) === 0;
    const isIdentInit = ts.isIdentifier(initUnwrapped) && initUnwrapped.text !== loopVarName;
    if (!isZeroInit && !isIdentInit) return null;
    if (isIdentInit && isMutatedIn(initUnwrapped.text, forStmt.statement)) return null;

    if (
      !forStmt.condition ||
      !ts.isBinaryExpression(forStmt.condition) ||
      forStmt.condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken
    ) {
      return null;
    }
    const condL = unwrapAstExpr(ts, forStmt.condition.left);
    const condR = unwrapAstExpr(ts, forStmt.condition.right);
    if (!ts.isIdentifier(condL) || condL.text !== loopVarName) return null;

    let validLimit = false;
    if (ts.isIdentifier(condR) && condR.text !== loopVarName && !isMutatedIn(condR.text, forStmt.statement)) {
      validLimit = true;
    } else if (
      ts.isPropertyAccessExpression(condR) &&
      condR.name.text === "length" &&
      ts.isIdentifier(condR.expression) &&
      !isMutatedIn(condR.expression.text, forStmt.statement)
    ) {
      validLimit = true;
    }
    if (!validLimit) return null;

    if (!forStmt.incrementor) return null;
    const inc = unwrapAstExpr(ts, forStmt.incrementor);
    let validInc = false;
    if ((ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc)) && inc.operator === ts.SyntaxKind.PlusPlusToken) {
      const opnd = unwrapAstExpr(ts, inc.operand);
      validInc = ts.isIdentifier(opnd) && opnd.text === loopVarName;
    } else if (ts.isBinaryExpression(inc) && inc.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) {
      const l = unwrapAstExpr(ts, inc.left);
      const r = unwrapAstExpr(ts, inc.right);
      validInc = ts.isIdentifier(l) && l.text === loopVarName && ts.isNumericLiteral(r) && Number(r.text) === 1;
    }
    if (!validInc) return null;

    if (!ts.isBlock(forStmt.statement) || forStmt.statement.statements.length < 2) return null;
    const bodyStmts = forStmt.statement.statements;
    const boundStates = [];
    const boundNames = new Set();
    let leadIdx = 0;
    while (leadIdx < bodyStmts.length) {
      const st = bodyStmts[leadIdx];
      if (
        ts.isExpressionStatement(st) &&
        ts.isCallExpression(st.expression) &&
        ts.isPropertyAccessExpression(st.expression.expression) &&
        st.expression.expression.name.text === "bind" &&
        st.expression.arguments.length === 1 &&
        ts.isIdentifier(st.expression.expression.expression)
      ) {
        const cName = st.expression.expression.expression.text;
        const bArg = unwrapAstExpr(ts, st.expression.arguments[0]);
        const cState = cursorEnv.get(cName);
        if (cState && !boundNames.has(cName) && ts.isIdentifier(bArg) && bArg.text === loopVarName) {
          boundStates.push(cState);
          boundNames.add(cName);
          leadIdx += 1;
          continue;
        }
      }
      break;
    }
    if (boundStates.length === 0 || leadIdx >= bodyStmts.length) return null;

    const restStmts = bodyStmts.slice(leadIdx);
    if (isMutatedIn(loopVarName, f.createBlock(restStmts, true))) return null;
    for (const s of restStmts) {
      if (hasLoopHazard(s, boundNames)) return null;
    }

    const lid = uid++;
    const iniTmp = `_jbcini_${lid}`;
    const limTmp = `_jbclim_${lid}`;
    const iniId = f.createIdentifier(iniTmp);
    const limId = f.createIdentifier(limTmp);

    const transformedInit = transformAotExpr(loopDecl.initializer, viewEnv, cursorEnv, fastLoopMap);
    const transformedLimit = transformAotExpr(forStmt.condition.right, viewEnv, cursorEnv, fastLoopMap);

    let guardExpr = null;
    const nextFastMap = new Map(fastLoopMap || []);
    const baseDecls = [];
    for (const cState of boundStates) {
      const gCall = f.createCallExpression(f.createIdentifier("__jb_aot_sguard"), undefined, [
        f.createIdentifier(cState.viewName),
        iniId,
        limId,
        numLit(cState.layout.byteStride),
      ]);
      guardExpr = guardExpr
        ? f.createBinaryExpression(guardExpr, ts.SyntaxKind.AmpersandAmpersandToken, gCall)
        : gCall;
      const baseVar = `_jbco_${uid++}`;
      baseDecls.push(
        f.createVariableDeclaration(
          baseVar,
          undefined,
          undefined,
          makeStrideMul(f.createIdentifier(loopVarName), cState.layout.byteStride),
        ),
      );
      nextFastMap.set(cState.cursorName, {
        loopIdxExpr: f.createIdentifier(loopVarName),
        baseByteOffId: f.createIdentifier(baseVar),
      });
    }

    const fastBody = transformAotStmtList(restStmts, viewEnv, cursorEnv, nextFastMap);
    fastBody.unshift(
      f.createVariableStatement(undefined, f.createVariableDeclarationList(baseDecls, ts.NodeFlags.Const)),
    );

    const makeLoopHeaderInit = () =>
      f.createVariableDeclarationList(
        [f.createVariableDeclaration(loopVarName, undefined, undefined, iniId)],
        ts.NodeFlags.Let,
      );
    const makeLoopCond = () => f.createBinaryExpression(f.createIdentifier(loopVarName), ts.SyntaxKind.LessThanToken, limId);
    const makeLoopInc = () => f.createPostfixUnaryExpression(f.createIdentifier(loopVarName), ts.SyntaxKind.PlusPlusToken);

    const fastFor = f.createForStatement(
      makeLoopHeaderInit(),
      makeLoopCond(),
      makeLoopInc(),
      f.createBlock(fastBody, true),
    );

    const syncStmts = [];
    for (const cState of boundStates) {
      syncStmts.push(
        ...buildBindStmts(
          cState,
          f.createParenthesizedExpression(f.createBinaryExpression(limId, ts.SyntaxKind.MinusToken, numLit(1))),
        ),
      );
    }
    const syncIf = f.createIfStatement(
      f.createBinaryExpression(limId, ts.SyntaxKind.GreaterThanToken, iniId),
      f.createBlock(syncStmts, true),
    );

    const slowBody = transformAotStmtList(bodyStmts, viewEnv, cursorEnv, fastLoopMap);
    const slowFor = f.createForStatement(
      makeLoopHeaderInit(),
      makeLoopCond(),
      makeLoopInc(),
      f.createBlock(slowBody, true),
    );

    return f.createBlock(
      [
        f.createVariableStatement(
          undefined,
          f.createVariableDeclarationList(
            [
              f.createVariableDeclaration(iniTmp, undefined, undefined, transformedInit),
              f.createVariableDeclaration(limTmp, undefined, undefined, transformedLimit),
            ],
            ts.NodeFlags.Const,
          ),
        ),
        f.createIfStatement(guardExpr, f.createBlock([fastFor, syncIf], true), slowFor),
      ],
      true,
    );
  }

  function transformAotStmtList(statements, outerViews, outerCursors, fastLoopMap) {
    const viewEnv = new Map(outerViews);
    const cursorEnv = new Map(outerCursors);
    const out = [];

    for (let idx = 0; idx < statements.length; idx += 1) {
      const stmt = statements[idx];
      const remaining = statements.slice(idx + 1);

      if (ts.isVariableStatement(stmt)) {
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0;
        if (isConst && stmt.declarationList.declarations.length === 1) {
          const decl = stmt.declarationList.declarations[0];
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            const vName = decl.name.text;
            const initU = unwrapAstExpr(ts, decl.initializer);
            if (
              ts.isCallExpression(initU) &&
              ts.isPropertyAccessExpression(initU.expression) &&
              initU.expression.name.text === "cursor" &&
              ts.isIdentifier(initU.expression.expression) &&
              initU.arguments.length <= 1
            ) {
              const targetViewName = initU.expression.expression.text;
              const targetLayout = viewEnv.get(targetViewName);
              if (targetLayout) {
                if (!validateCursorNonEscaping(vName, targetLayout, remaining)) {
                  hasUnsupportedStructEscape = true;
                  return out;
                }
                const cid = uid++;
                const idxTmp = `_jbci_${cid}`;
                const boffTmp = `_jbcbo_${cid}`;
                out.push(
                  f.createVariableStatement(
                    undefined,
                    f.createVariableDeclarationList(
                      [
                        f.createVariableDeclaration(idxTmp, undefined, undefined, numLit(0)),
                        f.createVariableDeclaration(boffTmp, undefined, undefined, numLit(0)),
                      ],
                      ts.NodeFlags.Let,
                    ),
                  ),
                );
                const curState = {
                  cursorName: vName,
                  viewName: targetViewName,
                  layout: targetLayout,
                  idxVar: idxTmp,
                  boffVar: boffTmp,
                };
                if (initU.arguments.length === 1) {
                  const arg0 = unwrapAstExpr(ts, initU.arguments[0]);
                  if (!(ts.isNumericLiteral(arg0) && Number(arg0.text) === 0)) {
                    const initIdxExpr = transformAotExpr(initU.arguments[0], viewEnv, cursorEnv, fastLoopMap);
                    out.push(...buildBindStmts(curState, initIdxExpr));
                  }
                }
                cursorEnv.set(vName, curState);
                continue;
              }
            }
          }
        }
        for (const d of stmt.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) {
            cursorEnv.delete(d.name.text);
            if (viewEnv.has(d.name.text)) {
              hasUnsupportedStructEscape = true;
            }
          }
        }
      }

      if (
        ts.isExpressionStatement(stmt) &&
        ts.isCallExpression(stmt.expression) &&
        ts.isPropertyAccessExpression(stmt.expression.expression) &&
        stmt.expression.expression.name.text === "bind" &&
        ts.isIdentifier(stmt.expression.expression.expression)
      ) {
        const cState = cursorEnv.get(stmt.expression.expression.expression.text);
        if (cState && stmt.expression.arguments.length === 1) {
          const idxArg = transformAotExpr(stmt.expression.arguments[0], viewEnv, cursorEnv, fastLoopMap);
          out.push(...buildBindStmts(cState, idxArg));
          continue;
        }
      }

      if (ts.isForStatement(stmt) && cursorEnv.size > 0) {
        const spec = trySpecializeAotForLoop(stmt, viewEnv, cursorEnv, fastLoopMap);
        if (spec) {
          out.push(spec);
          continue;
        }
      }

      out.push(transformAotNode(stmt, viewEnv, cursorEnv, fastLoopMap));
    }

    return out;
  }

  function wrapChild(stmt, viewEnv, cursorEnv, fastLoopMap) {
    if (ts.isBlock(stmt)) {
      return f.updateBlock(stmt, transformAotStmtList(stmt.statements, viewEnv, cursorEnv, fastLoopMap));
    }
    const list = transformAotStmtList([stmt], viewEnv, cursorEnv, fastLoopMap);
    return list.length === 1 ? list[0] : f.createBlock(list, true);
  }

  function transformAotNode(node, viewEnv, cursorEnv, fastLoopMap) {
    if (!node) return node;
    if (ts.isBlock(node)) {
      return f.updateBlock(node, transformAotStmtList(node.statements, viewEnv, cursorEnv, fastLoopMap));
    }
    if (ts.isFunctionDeclaration(node) && node.body) {
      const fnViews = new Map();
      const nextParams = node.parameters.map((p) => {
        if (ts.isIdentifier(p.name) && p.type) {
          const pLayout = resolveTypeNodeLayout(p.type);
          if (pLayout) {
            if (isMutatedIn(p.name.text, node.body)) {
              hasUnsupportedStructEscape = true;
              return p;
            }
            fnViews.set(p.name.text, pLayout);
            return f.updateParameterDeclaration(
              p,
              p.modifiers,
              p.dotDotDotToken,
              p.name,
              p.questionToken,
              f.createTypeReferenceNode("Uint8Array", undefined),
              p.initializer,
            );
          }
        }
        return p;
      });
      const nextBody = f.updateBlock(
        node.body,
        transformAotStmtList(node.body.statements, fnViews, new Map(), null),
      );
      return f.updateFunctionDeclaration(
        node,
        node.modifiers,
        node.asteriskToken,
        node.name,
        node.typeParameters,
        nextParams,
        node.type,
        nextBody,
      );
    }
    if (ts.isIfStatement(node)) {
      return f.updateIfStatement(
        node,
        transformAotExpr(node.expression, viewEnv, cursorEnv, fastLoopMap),
        wrapChild(node.thenStatement, viewEnv, cursorEnv, fastLoopMap),
        node.elseStatement ? wrapChild(node.elseStatement, viewEnv, cursorEnv, fastLoopMap) : undefined,
      );
    }
    if (ts.isForStatement(node)) {
      const loopCursorEnv = new Map(cursorEnv);
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const d of node.initializer.declarations) {
          if (ts.isIdentifier(d.name)) loopCursorEnv.delete(d.name.text);
        }
      }
      const nextInit =
        node.initializer && ts.isExpression(node.initializer)
          ? transformAotExpr(node.initializer, viewEnv, loopCursorEnv, fastLoopMap)
          : node.initializer;
      const nextCond = node.condition
        ? transformAotExpr(node.condition, viewEnv, loopCursorEnv, fastLoopMap)
        : undefined;
      const nextInc = node.incrementor
        ? transformAotExpr(node.incrementor, viewEnv, loopCursorEnv, fastLoopMap)
        : undefined;
      return f.updateForStatement(
        node,
        nextInit,
        nextCond,
        nextInc,
        wrapChild(node.statement, viewEnv, loopCursorEnv, fastLoopMap),
      );
    }
    if (ts.isWhileStatement(node)) {
      return f.updateWhileStatement(
        node,
        transformAotExpr(node.expression, viewEnv, cursorEnv, fastLoopMap),
        wrapChild(node.statement, viewEnv, cursorEnv, fastLoopMap),
      );
    }
    if (ts.isDoStatement(node)) {
      return f.updateDoStatement(
        node,
        wrapChild(node.statement, viewEnv, cursorEnv, fastLoopMap),
        transformAotExpr(node.expression, viewEnv, cursorEnv, fastLoopMap),
      );
    }
    if (ts.isExpression(node)) {
      return transformAotExpr(node, viewEnv, cursorEnv, fastLoopMap);
    }
    return ts.visitEachChild(node, (ch) => transformAotNode(ch, viewEnv, cursorEnv, fastLoopMap), nullCtx);
  }

  const transformedStmts = keptTopStatements.map((st) => transformAotNode(st, new Map(), new Map(), null));
  if (hasUnsupportedStructEscape) {
    return {
      code: src,
      transformed: false,
      exportedStructStubLines: [],
      hasUnsupportedStructEscape: true,
    };
  }

  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const outSf = f.updateSourceFile(sf, transformedStmts);
  return {
    code: printer.printFile(outSf),
    transformed: true,
    exportedStructStubLines,
    hasUnsupportedStructEscape: false,
  };
}

module.exports = {
  inlineStructCursorsInSourceFile,
  lowerStructViewsForAot,
};
