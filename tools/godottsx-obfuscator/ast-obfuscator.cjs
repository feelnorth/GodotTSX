"use strict";

const crypto = require("node:crypto");
const path = require("node:path");

function loadTypeScriptCompiler(repoRoot) {
  const candidates = [
    repoRoot ? path.join(repoRoot, "node_modules/typescript") : "",
    "typescript",
  ].filter(Boolean);
  for (const cand of candidates) {
    try {
      return require(cand);
    } catch {
      // try next
    }
  }
  throw new Error("未找到 TypeScript 编译器依赖（node_modules/typescript）。");
}

function createSeededPrng(seedBuffer) {
  let a = seedBuffer.readUInt32LE(0) || 0x6d2b79f5;
  let b = seedBuffer.readUInt32LE(4) || 0x9e3779b9;
  let c = seedBuffer.readUInt32LE(8) || 0x85ebca6b;
  let d = seedBuffer.readUInt32LE(12) || 0xc2b2ae35;
  return {
    nextU32() {
      let t = b << 9;
      let r = Math.imul(a, 5);
      r = ((r << 7) | (r >>> 25)) >>> 0;
      r = Math.imul(r, 9) >>> 0;
      c = (c ^ a) >>> 0;
      d = (d ^ b) >>> 0;
      b = (b ^ c) >>> 0;
      a = (a ^ d) >>> 0;
      c = (c ^ t) >>> 0;
      d = ((d << 11) | (d >>> 21)) >>> 0;
      return r >>> 0;
    },
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = this.nextU32() % (i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    },
  };
}

const JS_RESERVED_OR_GLOBAL = new Set([
  "arguments",
  "eval",
  "this",
  "super",
  "require",
  "module",
  "exports",
  "globalThis",
  "undefined",
  "Infinity",
  "NaN",
  "Object",
  "Function",
  "Boolean",
  "Symbol",
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "Number",
  "BigInt",
  "Math",
  "Date",
  "String",
  "RegExp",
  "Array",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "ArrayBuffer",
  "SharedArrayBuffer",
  "DataView",
  "JSON",
  "Promise",
  "Reflect",
  "Proxy",
  "console",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "AbortController",
  "AbortSignal",
  "WebAssembly",
  "WXWebAssembly",
  "TTWebAssembly",
  "__jsb_a",
  "__jsb_ap",
  "__jsb_aa",
  "__jsb_wp",
  "__jsb_wx",
  "__jsb_wc",
  "__jsb_wt",
  "__jsb_wr",
  "__jsb_ws",
  "__jsb_iw",
  "__jsb_wasm_aot",
  "__jsb_vf",
]);

const { lifecycle: gdclassLifecycle, events: gdclassEvents } = require("../godottsx-script-metadata/gdclass-lifecycle.json");
const GODOT_PROTECTED_MEMBER_NAMES = new Set([
  ...Object.values(gdclassLifecycle).flat(),
  ...Object.values(gdclassEvents),
  "constructor",
  "prototype",
  "length",
  "name",
  "call",
  "__godottsxCallById",
  "apply",
  "bind",
  "toString",
  "valueOf",
  "default",
  "__esModule",
  "factories",
  "createGodotJsBehaviourHost",
  "_unhandled_input",
  "_shortcut_input",
  "_unhandled_key_input",
  "_enter_tree",
  "toTypedArray",
  "toSharedTypedArray",
  "copyTo",
  "copyFrom",
  "snapshot",
  "duplicate",
  "dispose",
  "abort",
  "aborted",
  "reason",
  "onabort",
  "signal",
  "timeoutMs",
  "addEventListener",
  "removeEventListener",
  "runWithOptions",
  "defineStruct",
  "allocate",
  "over",
  "cursor",
  "getField",
  "setField",
  "readInto",
  "writeFrom",
  "copyElement",
  "byteStride",
  "installWasmAotFromExports",
  "installWasmAotFromSideModule",
  "loadWasmAotModule",
  "__jsb_wx",
  "__jsb_wasm_aot",
  "__jsb_vf",
  "_jbv",
]);

const HOT_FRAME_METHOD_NAMES = new Set([...gdclassLifecycle.update, ...gdclassLifecycle.physics_update]);

function isSynthesizedStructCursorIntegerImmediate(ts, numNode, val) {
  if (!Number.isInteger(val) || val < 0 || val > 0x3fffffff) {
    return false;
  }
  const unwrapParens = (n) => {
    let cur = n;
    while (cur && ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
    }
    return cur;
  };

  // Rule A: Inside `_jbcta_<cid>_<type>[<indexExpr>]` (e.g. `_jbcta_0_f32[_jbco_0 + 2]`)
  let prev = numNode;
  let cur = numNode.parent;
  while (cur) {
    if (ts.isElementAccessExpression(cur)) {
      if (
        cur.argumentExpression === prev &&
        ts.isIdentifier(cur.expression) &&
        /^_jbcta_\d+_/.test(cur.expression.text)
      ) {
        return true;
      }
      break;
    }
    if (ts.isVariableDeclaration(cur)) {
      // Rule B: Stride initializer `const _jbco_0 = i * 8;`
      if (
        cur.initializer === prev &&
        ts.isIdentifier(cur.name) &&
        /^_jbco_\d+$/.test(cur.name.text)
      ) {
        return true;
      }
      break;
    }
    if (!ts.isBinaryExpression(cur) && !ts.isParenthesizedExpression(cur)) {
      break;
    }
    prev = cur;
    cur = cur.parent;
  }

  // Rule C: Direct byte-offset/shift arithmetic on synthesized `_jbco_*` / `_jbcbo_*` / `_jbci_*`
  const p = numNode.parent;
  if (p && ts.isBinaryExpression(p) && p.right === numNode) {
    const op = p.operatorToken.kind;
    if (
      op === ts.SyntaxKind.PlusToken ||
      op === ts.SyntaxKind.AsteriskToken ||
      op === ts.SyntaxKind.LessThanLessThanToken ||
      op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken ||
      op === ts.SyntaxKind.BarToken
    ) {
      let lhs = unwrapParens(p.left);
      if (lhs && ts.isBinaryExpression(lhs) && lhs.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        lhs = unwrapParens(lhs.left);
      }
      if (lhs && ts.isIdentifier(lhs) && /^_jbc(?:o|bo|i)_\d+$/.test(lhs.text)) {
        return true;
      }
    }
  }
  return false;
}

function normalizePosixModuleId(request, parentId) {
  let id = String(request || "").replace(/\\/g, "/");
  if (id.startsWith("./") || id.startsWith("../")) {
    const base = parentId ? String(parentId).replace(/\\/g, "/").split("/").slice(0, -1) : [];
    for (const part of id.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") base.pop();
      else base.push(part);
    }
    id = base.join("/");
  }
  return id.endsWith(".js") ? id : id + ".js";
}

function collectProtectedNamesFromMetadata(scriptMetadataMap = {}, tsFiles = [], ts = null, jsModules = []) {
  const protectedNames = new Set(GODOT_PROTECTED_MEMBER_NAMES);
  for (const meta of Object.values(scriptMetadataMap || {})) {
    if (!meta || typeof meta !== "object") continue;
    if (meta.className) protectedNames.add(String(meta.className));
    if (Array.isArray(meta.lifecycle)) {
      for (const lc of meta.lifecycle) protectedNames.add(String(lc));
    }
    if (Array.isArray(meta.exports)) {
      for (const exp of meta.exports) {
        if (exp && exp.name) protectedNames.add(String(exp.name));
      }
    }
    if (Array.isArray(meta.signals)) {
      for (const sig of meta.signals) {
        if (sig && sig.name) protectedNames.add(String(sig.name));
      }
    }
    if (Array.isArray(meta.customMethods)) {
      for (const m of meta.customMethods) {
        if (m && m.name) protectedNames.add(String(m.name));
      }
    }
  }

  // Extract explicit TypeScript `private` member names across project .ts files for safe mangling
  const mangleablePrivateMembers = new Set();
  const nonPrivateMembers = new Set();
  if (ts && Array.isArray(tsFiles)) {
    for (const fileItem of tsFiles) {
      if (!fileItem || !fileItem.sourceText) continue;
      const sf = ts.createSourceFile(
        fileItem.relPath || "module.ts",
        fileItem.sourceText,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TS,
      );
      const visit = (node) => {
        if (
          ts.isPropertyDeclaration(node) ||
          ts.isMethodDeclaration(node) ||
          ts.isGetAccessorDeclaration(node) ||
          ts.isSetAccessorDeclaration(node)
        ) {
          if (node.name && ts.isIdentifier(node.name)) {
            const memberName = node.name.text;
            const modFlags = ts.getCombinedModifierFlags(node);
            const hasDecorators =
              (typeof ts.canHaveDecorators === "function" &&
                ts.canHaveDecorators(node) &&
                (ts.getDecorators(node) || []).length > 0) ||
              false;
            if ((modFlags & ts.ModifierFlags.Private) !== 0 && !hasDecorators && !protectedNames.has(memberName)) {
              mangleablePrivateMembers.add(memberName);
              for (let c = 0; c < 4; c += 1) {
                mangleablePrivateMembers.add(`_jbf_${memberName}_${c}`);
              }
            } else {
              nonPrivateMembers.add(memberName);
            }
          }
        } else if (ts.isPropertySignature(node) || ts.isMethodSignature(node)) {
          if (node.name && ts.isIdentifier(node.name)) {
            nonPrivateMembers.add(node.name.text);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
  }
  // Scan all JS modules (including prebuilt vendor bundles like fl-framework and transpiled TS)
  // so any non-`this` property access (`obj.prop`), object literal key, destructuring key,
  // string-indexed access (`obj["prop"]`), or vendor class member is NEVER mangled by `this`-only renaming.
  if (ts && Array.isArray(jsModules) && jsModules.length > 0 && mangleablePrivateMembers.size > 0) {
    const projectTsJsIds = new Set();
    for (const fileItem of tsFiles || []) {
      if (fileItem && fileItem.relPath) {
        projectTsJsIds.add(normalizePosixModuleId(String(fileItem.relPath).replace(/\.ts$/i, ".js"), ""));
      }
    }
    for (const mod of jsModules) {
      if (!mod || !mod.source) continue;
      const isVendorJs = !projectTsJsIds.has(normalizePosixModuleId(mod.moduleId || "", ""));
      const jsSf = ts.createSourceFile(
        mod.moduleId || "module.js",
        mod.source,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.JS,
      );
      const visitJs = (node) => {
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
          if (node.expression.kind !== ts.SyntaxKind.ThisKeyword) {
            nonPrivateMembers.add(node.name.text);
          }
        } else if (ts.isPropertyAssignment(node) && node.name && ts.isIdentifier(node.name)) {
          nonPrivateMembers.add(node.name.text);
        } else if (ts.isShorthandPropertyAssignment(node) && node.name && ts.isIdentifier(node.name)) {
          nonPrivateMembers.add(node.name.text);
        } else if (ts.isBindingElement(node)) {
          if (node.propertyName && ts.isIdentifier(node.propertyName)) {
            nonPrivateMembers.add(node.propertyName.text);
          } else if (!node.propertyName && ts.isIdentifier(node.name)) {
            nonPrivateMembers.add(node.name.text);
          }
        } else if (
          ts.isElementAccessExpression(node) &&
          node.argumentExpression &&
          ts.isStringLiteralLike(node.argumentExpression)
        ) {
          nonPrivateMembers.add(node.argumentExpression.text);
        } else if (
          isVendorJs &&
          (ts.isPropertyDeclaration(node) ||
            ts.isMethodDeclaration(node) ||
            ts.isGetAccessorDeclaration(node) ||
            ts.isSetAccessorDeclaration(node)) &&
          node.name &&
          ts.isIdentifier(node.name)
        ) {
          nonPrivateMembers.add(node.name.text);
        }
        ts.forEachChild(node, visitJs);
      };
      visitJs(jsSf);
    }
  }
  for (const pub of nonPrivateMembers) {
    mangleablePrivateMembers.delete(pub);
    for (let c = 0; c < 4; c += 1) {
      mangleablePrivateMembers.delete(`_jbf_${pub}_${c}`);
    }
  }
  for (const prot of protectedNames) {
    mangleablePrivateMembers.delete(prot);
    for (let c = 0; c < 4; c += 1) {
      mangleablePrivateMembers.delete(`_jbf_${prot}_${c}`);
    }
  }

  return { protectedNames, mangleablePrivateMembers };
}

function createIdentifierGenerator(prng) {
  let counter = 0;
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return function nextObfId() {
    const n = counter++;
    const tag = (prng.nextU32() & 0xfff).toString(36);
    const ch = alphabet[n % alphabet.length];
    return `_${ch}${n.toString(36)}${tag}`;
  };
}

function isPropertyNamePosition(ts, node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true;
  if (ts.isGetAccessorDeclaration(parent) && parent.name === node) return true;
  if (ts.isSetAccessorDeclaration(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return true;
  if (ts.isImportSpecifier(parent) && parent.propertyName === node) return true;
  if (ts.isExportSpecifier(parent) && parent.name === node) return true;
  if (ts.isLabeledStatement(parent) && parent.label === node) return true;
  if ((ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) && parent.label === node) return true;
  return false;
}

function isDeclarationNamePosition(ts, node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true;
  if (ts.isFunctionExpression(parent) && parent.name === node) return true;
  if (ts.isClassDeclaration(parent) && parent.name === node) return true;
  if (ts.isClassExpression(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && parent.name === node) return true;
  return false;
}

function collectBindingNames(ts, bindingName, outSet) {
  if (!bindingName) return;
  if (ts.isIdentifier(bindingName)) {
    if (!JS_RESERVED_OR_GLOBAL.has(bindingName.text)) {
      outSet.add(bindingName.text);
    }
  } else if (ts.isObjectBindingPattern(bindingName) || ts.isArrayBindingPattern(bindingName)) {
    for (const elem of bindingName.elements) {
      if (ts.isBindingElement(elem)) {
        collectBindingNames(ts, elem.name, outSet);
      }
    }
  }
}

function transformSingleModuleAst({
  ts,
  moduleId,
  sourceCode,
  moduleIndexMap,
  sdkAnonIdMap = null,
  stringVault,
  numberVault,
  privateMemberMap,
  aotExportMap,
  nextId,
  prng,
  runtimeSyms = null,
}) {
  const strFnIdent = (runtimeSyms && runtimeSyms.strFn) || "__jb_s";
  const numArrIdent = (runtimeSyms && runtimeSyms.numArr) || "__jb_n";
  const modReqIdent = (runtimeSyms && runtimeSyms.modReq) || "__jb_r";
  const sf = ts.createSourceFile(
    moduleId,
    sourceCode,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.JS,
  );

  // Build lexical scope tree for safe local identifier mangling
  const scopeMap = new WeakMap();

  function buildScopes(node, parentScope, currentFnScope) {
    let thisScope = parentScope;
    let fnScope = currentFnScope;

    const isFnLike =
      ts.isSourceFile(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node);

    const isBlockLike =
      isFnLike ||
      ts.isBlock(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isCatchClause(node);

    if (isBlockLike) {
      thisScope = { parent: parentScope, map: new Map() };
      scopeMap.set(node, thisScope);
      if (isFnLike) {
        fnScope = thisScope;
      }
    }

    const registerDeclSet = (targetScope, names) => {
      for (const rawName of names) {
        if (!targetScope.map.has(rawName) && !JS_RESERVED_OR_GLOBAL.has(rawName)) {
          targetScope.map.set(rawName, nextId());
        }
      }
    };

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      if (ts.isFunctionDeclaration(node) && node.name && parentScope) {
        registerDeclSet(parentScope, [node.name.text]);
      }
      if (ts.isFunctionExpression(node) && node.name) {
        registerDeclSet(thisScope, [node.name.text]);
      }
      const paramNames = new Set();
      for (const p of node.parameters) {
        collectBindingNames(ts, p.name, paramNames);
      }
      registerDeclSet(thisScope, paramNames);
    } else if (ts.isClassDeclaration(node) && node.name && parentScope) {
      registerDeclSet(parentScope, [node.name.text]);
    } else if (ts.isClassExpression(node) && node.name) {
      thisScope = { parent: parentScope, map: new Map() };
      scopeMap.set(node, thisScope);
      registerDeclSet(thisScope, [node.name.text]);
    } else if (ts.isCatchClause(node) && node.variableDeclaration) {
      const catchNames = new Set();
      collectBindingNames(ts, node.variableDeclaration.name, catchNames);
      registerDeclSet(thisScope, catchNames);
    } else if (ts.isVariableDeclarationList(node)) {
      const isBlockScoped = (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0;
      const declTarget = isBlockScoped ? thisScope : (fnScope || thisScope);
      const varNames = new Set();
      for (const d of node.declarations) {
        collectBindingNames(ts, d.name, varNames);
      }
      registerDeclSet(declTarget, varNames);
    }

    ts.forEachChild(node, (child) => buildScopes(child, thisScope, fnScope));
  }

  buildScopes(sf, null, null);

  function resolveLexicalMangled(node, name) {
    let cur = node;
    // FunctionDeclaration.name and ClassDeclaration.name are declared in their enclosing parent scope,
    // not inside the declaration's own parameter/body scope (avoids corrupting `function cmd(cmd)`).
    if (
      node &&
      node.parent &&
      ((ts.isFunctionDeclaration(node.parent) && node.parent.name === node) ||
        (ts.isClassDeclaration(node.parent) && node.parent.name === node))
    ) {
      cur = node.parent.parent;
    }
    while (cur) {
      const sc = scopeMap.get(cur);
      if (sc && sc.map.has(name)) {
        return sc.map.get(name);
      }
      cur = cur.parent;
    }
    return null;
  }

  function containsDisallowedFlattenConstruct(node) {
    let bad = false;
    const walk = (n) => {
      if (bad) return;
      if (
        ts.isFunctionLike(n) // don't descend into nested closures
      ) {
        return;
      }
      if (
        n.kind === ts.SyntaxKind.SuperKeyword ||
        ts.isMetaProperty(n) ||
        ts.isWithStatement(n) ||
        ts.isForStatement(n) ||
        ts.isWhileStatement(n) ||
        ts.isDoStatement(n) ||
        ts.isForOfStatement(n) ||
        ts.isForInStatement(n)
      ) {
        bad = true;
        return;
      }
      if (ts.isIdentifier(n) && (n.text === "eval" || n.text === "arguments")) {
        bad = true;
        return;
      }
      ts.forEachChild(n, walk);
    };
    walk(node);
    return bad;
  }

  function canSafelyFlattenFunction(fnNode, bodyBlock) {
    if (!bodyBlock || !ts.isBlock(bodyBlock)) return false;
    if (ts.isConstructorDeclaration(fnNode)) return false;
    const modFlags = ts.getCombinedModifierFlags(fnNode);
    if ((modFlags & ts.ModifierFlags.Async) !== 0) return false;
    if (fnNode.asteriskToken) return false;

    if (
      (ts.isMethodDeclaration(fnNode) || ts.isFunctionDeclaration(fnNode)) &&
      fnNode.name &&
      ts.isIdentifier(fnNode.name) &&
      HOT_FRAME_METHOD_NAMES.has(fnNode.name.text)
    ) {
      return false;
    }

    const stmts = bodyBlock.statements;
    if (stmts.length < 2 || stmts.length > 40) return false;
    if (containsDisallowedFlattenConstruct(bodyBlock)) return false;

    // Ensure top-level variable declarations use simple Identifiers so hoisting is 100% exact
    for (const st of stmts) {
      if (ts.isVariableStatement(st)) {
        for (const decl of st.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name)) return false;
        }
      } else if (ts.isClassDeclaration(st)) {
        return false;
      }
    }
    return true;
  }

  function flattenFunctionBlock(factory, bodyBlock) {
    const hoistedFuncs = [];
    const hoistedVarNames = [];
    const linearSteps = [];

    for (const st of bodyBlock.statements) {
      if (ts.isFunctionDeclaration(st)) {
        hoistedFuncs.push(st);
        continue;
      }
      if (ts.isEmptyStatement(st)) {
        continue;
      }
      if (ts.isVariableStatement(st)) {
        for (const decl of st.declarationList.declarations) {
          hoistedVarNames.push(decl.name.text);
          if (decl.initializer) {
            linearSteps.push({
              kind: "stmt",
              stmt: factory.createExpressionStatement(
                factory.createBinaryExpression(
                  factory.createIdentifier(decl.name.text),
                  factory.createToken(ts.SyntaxKind.EqualsToken),
                  decl.initializer,
                ),
              ),
            });
          }
        }
        continue;
      }
      if (ts.isIfStatement(st)) {
        linearSteps.push({
          kind: "if",
          cond: st.expression,
          thenStmt: st.thenStatement,
          elseStmt: st.elseStatement || null,
        });
        continue;
      }
      linearSteps.push({ kind: "stmt", stmt: st });
    }

    if (linearSteps.length < 2) {
      return bodyBlock;
    }

    const stateVar = factory.createIdentifier(nextId());
    const maskKey = (prng.nextU32() & 0x3fffffff) | 0x10203;
    const opqVar = factory.createIdentifier(nextId());

    const usedStates = new Set([0]);
    const allocState = () => {
      let s = 0;
      do {
        s = (prng.nextU32() & 0x1fffffff) | 1;
      } while (usedStates.has(s) || usedStates.has((s ^ maskKey) >>> 0));
      usedStates.add(s);
      return s;
    };

    const endState = allocState();
    const decoyStateA = allocState();
    const decoyStateB = allocState();
    const stepEntryStates = linearSteps.map(() => allocState());
    stepEntryStates.push(endState);

    const switchClauses = [];

    const makeEncodedStateLit = (rawState) =>
      factory.createNumericLiteral(((rawState ^ maskKey) >>> 0));

    // Opaque predicate: ((opq * (opq + 1)) & 1) !== 0 is mathematically ALWAYS false for all integers
    const makeStateTransitionStmt = (nextRawState, useOpaquePredicate) => {
      const encodedNext = makeEncodedStateLit(nextRawState);
      if (!useOpaquePredicate) {
        return factory.createExpressionStatement(
          factory.createBinaryExpression(stateVar, ts.SyntaxKind.EqualsToken, encodedNext),
        );
      }
      const prod = factory.createCallExpression(
        factory.createPropertyAccessExpression(factory.createIdentifier("Math"), "imul"),
        undefined,
        [
          opqVar,
          factory.createBinaryExpression(opqVar, ts.SyntaxKind.PlusToken, factory.createNumericLiteral(1)),
        ],
      );
      const parity = factory.createBinaryExpression(
        prod,
        ts.SyntaxKind.AmpersandToken,
        factory.createNumericLiteral(1),
      );
      const neverTrue = factory.createBinaryExpression(
        parity,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
        factory.createNumericLiteral(0),
      );
      const decoyTarget = (prng.nextU32() & 1) === 0 ? decoyStateA : decoyStateB;
      return factory.createExpressionStatement(
        factory.createBinaryExpression(
          stateVar,
          ts.SyntaxKind.EqualsToken,
          factory.createConditionalExpression(
            neverTrue,
            factory.createToken(ts.SyntaxKind.QuestionToken),
            makeEncodedStateLit(decoyTarget),
            factory.createToken(ts.SyntaxKind.ColonToken),
            encodedNext,
          ),
        ),
      );
    };

    for (let i = 0; i < linearSteps.length; i += 1) {
      const step = linearSteps[i];
      const curState = stepEntryStates[i];
      const nextState = stepEntryStates[i + 1];

      if (step.kind === "if") {
        const thenState = allocState();
        const elseState = step.elseStmt ? allocState() : nextState;

        switchClauses.push(
          factory.createCaseClause(factory.createNumericLiteral(curState), [
            factory.createExpressionStatement(
              factory.createBinaryExpression(
                stateVar,
                ts.SyntaxKind.EqualsToken,
                factory.createConditionalExpression(
                  step.cond,
                  factory.createToken(ts.SyntaxKind.QuestionToken),
                  makeEncodedStateLit(thenState),
                  factory.createToken(ts.SyntaxKind.ColonToken),
                  makeEncodedStateLit(elseState),
                ),
              ),
            ),
            factory.createBreakStatement(),
          ]),
        );

        const unwrapBranch = (brStmt) => (ts.isBlock(brStmt) ? [...brStmt.statements] : [brStmt]);
        switchClauses.push(
          factory.createCaseClause(factory.createNumericLiteral(thenState), [
            ...unwrapBranch(step.thenStmt),
            makeStateTransitionStmt(nextState, true),
            factory.createBreakStatement(),
          ]),
        );

        if (step.elseStmt) {
          switchClauses.push(
            factory.createCaseClause(factory.createNumericLiteral(elseState), [
              ...unwrapBranch(step.elseStmt),
              makeStateTransitionStmt(nextState, false),
              factory.createBreakStatement(),
            ]),
          );
        }
      } else {
        const isTerminal = ts.isReturnStatement(step.stmt) || ts.isThrowStatement(step.stmt);
        const bodyList = [step.stmt];
        if (!isTerminal) {
          bodyList.push(makeStateTransitionStmt(nextState, (i & 1) === 0));
          bodyList.push(factory.createBreakStatement());
        }
        switchClauses.push(factory.createCaseClause(factory.createNumericLiteral(curState), bodyList));
      }
    }

    // Add unreachable bogus decoy states to pollute bytecode CFG & constant flow
    switchClauses.push(
      factory.createCaseClause(factory.createNumericLiteral(decoyStateA), [
        factory.createExpressionStatement(
          factory.createBinaryExpression(
            opqVar,
            ts.SyntaxKind.EqualsToken,
            factory.createBinaryExpression(
              factory.createBinaryExpression(opqVar, ts.SyntaxKind.CaretToken, factory.createNumericLiteral(0x5a39)),
              ts.SyntaxKind.PlusToken,
              factory.createNumericLiteral(7),
            ),
          ),
        ),
        makeStateTransitionStmt(decoyStateB, false),
        factory.createBreakStatement(),
      ]),
      factory.createCaseClause(factory.createNumericLiteral(decoyStateB), [
        factory.createExpressionStatement(
          factory.createBinaryExpression(
            opqVar,
            ts.SyntaxKind.EqualsToken,
            factory.createBinaryExpression(opqVar, ts.SyntaxKind.BarToken, factory.createNumericLiteral(3)),
          ),
        ),
        makeStateTransitionStmt(endState, false),
        factory.createBreakStatement(),
      ]),
    );

    prng.shuffle(switchClauses);

    const newStmts = [...hoistedFuncs];
    if (hoistedVarNames.length > 0) {
      const uniqueVars = Array.from(new Set(hoistedVarNames));
      newStmts.push(
        factory.createVariableStatement(
          undefined,
          factory.createVariableDeclarationList(
            uniqueVars.map((vName) => factory.createVariableDeclaration(factory.createIdentifier(vName))),
            ts.NodeFlags.Let,
          ),
        ),
      );
    }

    const seedInit = (prng.nextU32() & 0x7f) | 3;
    newStmts.push(
      factory.createVariableStatement(
        undefined,
        factory.createVariableDeclarationList(
          [
            factory.createVariableDeclaration(
              stateVar,
              undefined,
              undefined,
              makeEncodedStateLit(stepEntryStates[0]),
            ),
            factory.createVariableDeclaration(
              opqVar,
              undefined,
              undefined,
              factory.createNumericLiteral(seedInit),
            ),
          ],
          ts.NodeFlags.Let,
        ),
      ),
      factory.createWhileStatement(
        factory.createBinaryExpression(
          stateVar,
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
          makeEncodedStateLit(endState),
        ),
        factory.createBlock([
          factory.createSwitchStatement(
            factory.createBinaryExpression(
              factory.createBinaryExpression(
                stateVar,
                ts.SyntaxKind.CaretToken,
                factory.createNumericLiteral(maskKey),
              ),
              ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
              factory.createNumericLiteral(0),
            ),
            factory.createCaseBlock(switchClauses),
          ),
        ]),
      ),
    );

    return factory.createBlock(newStmts, true);
  }

  const loopHoistByHost = new Map();
  const injectedHoistHosts = new Set();

  function isHoistableFnHost(n) {
    return (
      (ts.isFunctionDeclaration(n) ||
        ts.isFunctionExpression(n) ||
        ts.isArrowFunction(n) ||
        ts.isMethodDeclaration(n) ||
        ts.isGetAccessorDeclaration(n) ||
        ts.isSetAccessorDeclaration(n)) &&
      Boolean(n.body && ts.isBlock(n.body))
    );
  }

  function findLoopHoistHost(numNode) {
    let prev = numNode;
    let cur = numNode.parent;
    let sawLoop = false;
    while (cur) {
      if (
        ts.isForStatement(cur) ||
        ts.isWhileStatement(cur) ||
        ts.isDoStatement(cur) ||
        ts.isForOfStatement(cur) ||
        ts.isForInStatement(cur)
      ) {
        sawLoop = true;
      }
      if (ts.isFunctionLike(cur) || (ts.isClassStaticBlockDeclaration && ts.isClassStaticBlockDeclaration(cur))) {
        return sawLoop && isHoistableFnHost(cur) && prev === cur.body ? cur : null;
      }
      if (ts.isSourceFile(cur)) {
        return sawLoop ? cur : null;
      }
      prev = cur;
      cur = cur.parent;
    }
    return null;
  }

  function registerLoopHoistedNumber(factory, hostNode, slotIdx, val) {
    let hostMap = loopHoistByHost.get(hostNode);
    if (!hostMap) {
      hostMap = new Map();
      loopHoistByHost.set(hostNode, hostMap);
    }
    const rawAccess = factory.createElementAccessExpression(
      factory.createIdentifier(numArrIdent),
      factory.createNumericLiteral(slotIdx),
    );
    let kindKey;
    let initExpr;
    if (Number.isInteger(val) && val >= -2147483648 && val <= 2147483647 && !Object.is(val, -0)) {
      kindKey = `i32:${slotIdx}`;
      initExpr = factory.createBinaryExpression(rawAccess, ts.SyntaxKind.BarToken, factory.createNumericLiteral(0));
    } else if (Number.isInteger(val) && val >= 0 && val <= 4294967295) {
      kindKey = `u32:${slotIdx}`;
      initExpr = factory.createBinaryExpression(
        rawAccess,
        ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
        factory.createNumericLiteral(0),
      );
    } else {
      kindKey = `f64:${slotIdx}`;
      initExpr = factory.createPrefixUnaryExpression(ts.SyntaxKind.PlusToken, rawAccess);
    }
    let entry = hostMap.get(kindKey);
    if (!entry) {
      entry = { id: nextId(), initExpr };
      hostMap.set(kindKey, entry);
    }
    return factory.createIdentifier(entry.id);
  }

  function insertHoistStmtAfterPrologue(factory, statements, hoistEntries) {
    const hoistStmt = factory.createVariableStatement(
      undefined,
      factory.createVariableDeclarationList(
        Array.from(hoistEntries.values()).map((item) =>
          factory.createVariableDeclaration(
            factory.createIdentifier(item.id),
            undefined,
            undefined,
            item.initExpr,
          ),
        ),
        ts.NodeFlags.Const,
      ),
    );
    let insertIdx = 0;
    while (
      insertIdx < statements.length &&
      ts.isExpressionStatement(statements[insertIdx]) &&
      ts.isStringLiteral(statements[insertIdx].expression)
    ) {
      insertIdx += 1;
    }
    return [...statements.slice(0, insertIdx), hoistStmt, ...statements.slice(insertIdx)];
  }

  function injectHoistedConstsIntoBlock(factory, origHostNode, blockNode) {
    if (!blockNode || !ts.isBlock(blockNode)) return blockNode;
    const hoistEntries = loopHoistByHost.get(origHostNode);
    if (!hoistEntries || hoistEntries.size === 0) return blockNode;
    injectedHoistHosts.add(origHostNode);
    return factory.updateBlock(
      blockNode,
      insertHoistStmtAfterPrologue(factory, blockNode.statements, hoistEntries),
      true,
    );
  }

  function injectHoistedConstsIntoSourceFile(factory, origSfNode, sfNode) {
    const hoistEntries = loopHoistByHost.get(origSfNode);
    if (!hoistEntries || hoistEntries.size === 0) return sfNode;
    injectedHoistHosts.add(origSfNode);
    return factory.updateSourceFile(
      sfNode,
      insertHoistStmtAfterPrologue(factory, sfNode.statements, hoistEntries),
    );
  }

  const transformer = (context) => {
    const { factory } = context;

    const visit = (node) => {
      // 1. Rewrite internal relative require("./...") -> __r(moduleIndex)
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const spec = node.arguments[0].text;
        if (spec.startsWith("godottsx/") || spec === "godottsx") {
          if (sdkAnonIdMap) {
            const normSdk = spec === "godottsx" ? "godottsx" : normalizePosixModuleId(spec, "");
            const mappedSdk = sdkAnonIdMap.get(normSdk) || sdkAnonIdMap.get(spec);
            if (mappedSdk) {
              return factory.createCallExpression(factory.createIdentifier("require"), undefined, [
                factory.createStringLiteral(mappedSdk),
              ]);
            }
          }
          return node;
        }
        const resolvedId = normalizePosixModuleId(spec, moduleId);
        if (moduleIndexMap.has(resolvedId)) {
          const targetIdx = moduleIndexMap.get(resolvedId);
          return factory.createCallExpression(factory.createIdentifier(modReqIdent), undefined, [
            factory.createNumericLiteral(targetIdx),
          ]);
        }
        return node;
      }

      // 2. Expand shorthand property assignment `{ x }` -> `{ x: mangled_x }` BEFORE renaming Identifier
      if (ts.isShorthandPropertyAssignment(node)) {
        const rawName = node.name.text;
        const mangled = resolveLexicalMangled(node.name, rawName);
        if (mangled) {
          return factory.createPropertyAssignment(
            factory.createIdentifier(rawName),
            factory.createIdentifier(mangled),
          );
        }
      }

      // 3. Expand object binding element `{ x }` -> `{ x: mangled_x }` BEFORE renaming Identifier
      if (ts.isBindingElement(node)) {
        const parent = node.parent;
        if (parent && ts.isObjectBindingPattern(parent)) {
          if (!node.propertyName && ts.isIdentifier(node.name)) {
            const rawName = node.name.text;
            const propAlias = aotExportMap.get(rawName) || rawName;
            const mangled = resolveLexicalMangled(node.name, rawName);
            if (mangled || propAlias !== rawName) {
              return factory.updateBindingElement(
                node,
                node.dotDotDotToken,
                factory.createIdentifier(propAlias),
                factory.createIdentifier(mangled || rawName),
                node.initializer ? ts.visitNode(node.initializer, visit) : undefined,
              );
            }
          } else if (node.propertyName && ts.isIdentifier(node.propertyName) && aotExportMap.has(node.propertyName.text)) {
            const propAlias = aotExportMap.get(node.propertyName.text);
            return factory.updateBindingElement(
              node,
              node.dotDotDotToken,
              factory.createIdentifier(propAlias),
              ts.visitNode(node.name, visit),
              node.initializer ? ts.visitNode(node.initializer, visit) : undefined,
            );
          }
        }
      }

      // 3b. Mangle AOT exported function property accesses (`mod.computeDamage` -> `mod._ax0`)
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.name) &&
        aotExportMap.has(node.name.text)
      ) {
        return factory.updatePropertyAccessExpression(
          node,
          ts.visitNode(node.expression, visit),
          factory.createIdentifier(aotExportMap.get(node.name.text)),
        );
      }

      // 4. Mangle `this.<privateMember>` and class private declarations
      if (
        ts.isPropertyAccessExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ThisKeyword &&
        ts.isIdentifier(node.name) &&
        privateMemberMap.has(node.name.text)
      ) {
        return factory.updatePropertyAccessExpression(
          node,
          ts.visitNode(node.expression, visit),
          factory.createIdentifier(privateMemberMap.get(node.name.text)),
        );
      }

      if (
        (ts.isMethodDeclaration(node) ||
          ts.isPropertyDeclaration(node) ||
          ts.isGetAccessorDeclaration(node) ||
          ts.isSetAccessorDeclaration(node)) &&
        node.name &&
        ts.isIdentifier(node.name) &&
        privateMemberMap.has(node.name.text)
      ) {
        const newMemberName = factory.createIdentifier(privateMemberMap.get(node.name.text));
        const visitedChildren = ts.visitEachChild(node, visit, context);
        if (ts.isMethodDeclaration(visitedChildren)) {
          const flattenedFirst = canSafelyFlattenFunction(node, visitedChildren.body)
            ? flattenFunctionBlock(factory, visitedChildren.body)
            : visitedChildren.body;
          const flattenedBody = injectHoistedConstsIntoBlock(factory, node, flattenedFirst);
          return factory.updateMethodDeclaration(
            visitedChildren,
            visitedChildren.modifiers,
            visitedChildren.asteriskToken,
            newMemberName,
            visitedChildren.questionToken,
            visitedChildren.typeParameters,
            visitedChildren.parameters,
            visitedChildren.type,
            flattenedBody,
          );
        }
        if (ts.isPropertyDeclaration(visitedChildren)) {
          return factory.updatePropertyDeclaration(
            visitedChildren,
            visitedChildren.modifiers,
            newMemberName,
            visitedChildren.questionToken || visitedChildren.exclamationToken,
            visitedChildren.type,
            visitedChildren.initializer,
          );
        }
        if (ts.isGetAccessorDeclaration(visitedChildren)) {
          return factory.updateGetAccessorDeclaration(
            visitedChildren,
            visitedChildren.modifiers,
            newMemberName,
            visitedChildren.parameters,
            visitedChildren.type,
            injectHoistedConstsIntoBlock(factory, node, visitedChildren.body),
          );
        }
        if (ts.isSetAccessorDeclaration(visitedChildren)) {
          return factory.updateSetAccessorDeclaration(
            visitedChildren,
            visitedChildren.modifiers,
            newMemberName,
            visitedChildren.parameters,
            injectHoistedConstsIntoBlock(factory, node, visitedChildren.body),
          );
        }
      }

      const makeVaultStringCall = (plainText) => {
        const cs = stringVault.registerStringCallsite(plainText);
        const opaqueCallKeyExpr = factory.createBinaryExpression(
          factory.createBinaryExpression(
            factory.createNumericLiteral(cs.maskedCallKey),
            ts.SyntaxKind.CaretToken,
            factory.createNumericLiteral(cs.callsiteMask),
          ),
          ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
          factory.createNumericLiteral(0),
        );
        return factory.createCallExpression(factory.createIdentifier(strFnIdent), undefined, [
          factory.createNumericLiteral(cs.maskedIdx),
          opaqueCallKeyExpr,
        ]);
      };

      // 5a. Encrypt TemplateExpression (`prefix${expr}suffix`) fragments into Polymorphic Vault
      if (ts.isTemplateExpression(node)) {
        if (node.parent && ts.isTaggedTemplateExpression(node.parent) && node.parent.template === node) {
          return ts.visitEachChild(node, visit, context);
        }
        let acc = node.head.text.length > 0
          ? makeVaultStringCall(node.head.text)
          : factory.createStringLiteral("");
        for (const span of node.templateSpans) {
          const visitedExpr = ts.visitNode(span.expression, visit);
          acc = factory.createBinaryExpression(
            acc,
            ts.SyntaxKind.PlusToken,
            factory.createParenthesizedExpression(visitedExpr),
          );
          if (span.literal.text.length > 0) {
            acc = factory.createBinaryExpression(
              acc,
              ts.SyntaxKind.PlusToken,
              makeVaultStringCall(span.literal.text),
            );
          }
        }
        return factory.createParenthesizedExpression(acc);
      }

      // 5b. Encrypt String Literals into Polymorphic Vault (skipping directive prologues & object keys)
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const parent = node.parent;
        const isDirective =
          parent &&
          ts.isExpressionStatement(parent) &&
          (node.text === "use strict" || node.text === "use asm");
        const isPropertyKey =
          parent &&
          ((ts.isPropertyAssignment(parent) && parent.name === node) ||
            (ts.isMethodDeclaration(parent) && parent.name === node) ||
            (ts.isPropertyDeclaration(parent) && parent.name === node) ||
            (ts.isGetAccessorDeclaration(parent) && parent.name === node) ||
            (ts.isSetAccessorDeclaration(parent) && parent.name === node) ||
            (ts.isBindingElement(parent) && parent.propertyName === node));
        const isRequireArg =
          parent &&
          ts.isCallExpression(parent) &&
          ts.isIdentifier(parent.expression) &&
          parent.expression.text === "require";

        const isTypeofOperand =
          parent &&
          ts.isBinaryExpression(parent) &&
          (ts.isTypeOfExpression(parent.left) || ts.isTypeOfExpression(parent.right));

        if (!isDirective && !isPropertyKey && !isRequireArg && !isTypeofOperand && node.text.length > 0) {
          return makeVaultStringCall(node.text);
        }
        return node;
      }

      // 6. Encrypt non-trivial Numeric Literals into Runtime Float64 Vault (defeating V8 constant-folding)
      //    Exempt compiler-synthesized `_jbc*` struct-cursor integer stride/offset/shift immediates so V8 TurboFan
      //    retains 32-bit Smi addressing `[base + idx*stride + disp]` and Monotonic Bounds-Check Elimination (BCE).
      if (ts.isNumericLiteral(node)) {
        const parent = node.parent;
        const isPropKey = parent && ts.isPropertyAssignment(parent) && parent.name === node;
        const isCaseClause = parent && ts.isCaseClause(parent) && parent.expression === node;
        const val = Number(node.text);
        if (
          !isPropKey &&
          !isCaseClause &&
          Number.isFinite(val) &&
          Math.abs(val) >= 2 &&
          !isSynthesizedStructCursorIntegerImmediate(ts, node, val)
        ) {
          const slotIdx = numberVault.registerNumber(val);
          const loopHost = findLoopHoistHost(node);
          if (loopHost) {
            return registerLoopHoistedNumber(factory, loopHost, slotIdx, val);
          }
          return factory.createElementAccessExpression(
            factory.createIdentifier(numArrIdent),
            factory.createNumericLiteral(slotIdx),
          );
        }
        return node;
      }

      // 7. Rename Lexical Identifiers
      if (ts.isIdentifier(node)) {
        if (!isPropertyNamePosition(ts, node) || isDeclarationNamePosition(ts, node)) {
          const mangled = resolveLexicalMangled(node, node.text);
          if (mangled) {
            return factory.createIdentifier(mangled);
          }
        }
        return node;
      }

      // 8. Visit children first, inject loop-hoisted constants, then flatten eligible function/method bodies
      const visited = ts.visitEachChild(node, visit, context);

      if (ts.isSourceFile(node) && ts.isSourceFile(visited)) {
        return injectHoistedConstsIntoSourceFile(factory, node, visited);
      }

      if (isHoistableFnHost(node) && visited.body && ts.isBlock(visited.body)) {
        let nextBody = visited.body;
        if (
          (ts.isFunctionDeclaration(node) ||
            ts.isFunctionExpression(node) ||
            ts.isArrowFunction(node) ||
            ts.isMethodDeclaration(node)) &&
          canSafelyFlattenFunction(node, nextBody)
        ) {
          nextBody = flattenFunctionBlock(factory, nextBody);
        }
        nextBody = injectHoistedConstsIntoBlock(factory, node, nextBody);
        if (nextBody !== visited.body) {
          if (ts.isFunctionDeclaration(visited)) {
            return factory.updateFunctionDeclaration(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isFunctionExpression(visited)) {
            return factory.updateFunctionExpression(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isArrowFunction(visited)) {
            return factory.updateArrowFunction(
              visited,
              visited.modifiers,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              visited.equalsGreaterThanToken,
              nextBody,
            );
          }
          if (ts.isMethodDeclaration(visited)) {
            return factory.updateMethodDeclaration(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.questionToken,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isGetAccessorDeclaration(visited)) {
            return factory.updateGetAccessorDeclaration(
              visited,
              visited.modifiers,
              visited.name,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isSetAccessorDeclaration(visited)) {
            return factory.updateSetAccessorDeclaration(
              visited,
              visited.modifiers,
              visited.name,
              visited.parameters,
              nextBody,
            );
          }
        }
      }

      return visited;
    };

    return (rootNode) => ts.visitNode(rootNode, visit);
  };

  const result = ts.transform(sf, [transformer]);
  if (injectedHoistHosts.size !== loopHoistByHost.size) {
    result.dispose();
    throw new Error("AST 混淆器内部不变量校验失败：存在未注入的函数级循环外提常量。");
  }
  const transformedSf = result.transformed[0];
  const printer = ts.createPrinter({
    removeComments: true,
    omitTrailingSemicolon: false,
    newLine: ts.NewLineKind.LineFeed,
  });
  const printed = printer.printFile(transformedSf);
  result.dispose();
  return printed;
}

function createPolymorphicStringVault(prng) {
  const entryMetaByStr = new Map();
  const entries = [];
  let callsiteSeq = 0;

  // Per-build synthesized polymorphic ARX + S-box cipher parameters (zero fixed LCG constants)
  const indexXorKey = ((prng.nextU32() & 0x3fffffff) | 0x24681) >>> 0;
  const runtimeKeyInit = ((prng.nextU32() & 0x3fffffff) | 0x13579) >>> 0;
  const runtimeKeyStep = ((prng.nextU32() & 0x0fffffff) | 0x1111) >>> 0;
  let computedRuntimeKey = runtimeKeyInit;
  for (let r = 0; r < 5; r += 1) {
    computedRuntimeKey = (Math.imul(computedRuntimeKey ^ r, 0x9e3779b1) + runtimeKeyStep) >>> 0;
  }

  const mulA = ((prng.nextU32() & 0x7ffffffe) | 5) >>> 0;
  const addB = ((prng.nextU32() & 0x7ffffffe) | 3) >>> 0;
  const rotR = (prng.nextU32() % 13) + 5;
  const rotRComp = 32 - rotR;

  const sbox = Array.from({ length: 256 }, (_, i) => i);
  prng.shuffle(sbox);
  const invSbox = new Array(256);
  for (let i = 0; i < 256; i += 1) {
    invSbox[sbox[i]] = i;
  }

  return {
    registerStringCallsite(str) {
      let meta = entryMetaByStr.get(str);
      if (!meta) {
        const idx = entries.length;
        const entrySecretKey = ((prng.nextU32() & 0x7fffffff) | 0x101) >>> 0;
        const utf8 = Buffer.from(str, "utf8");
        const enc = new Array(utf8.length);
        let s = (entrySecretKey ^ Math.imul(idx + 1, mulA)) >>> 0;
        for (let i = 0; i < utf8.length; i += 1) {
          s = (Math.imul(s, mulA) + addB) >>> 0;
          s = ((((s << rotR) | (s >>> rotRComp)) >>> 0) ^ Math.imul(i + 1, addB)) >>> 0;
          const maskByte = (s ^ (s >>> 11) ^ (s >>> 21)) & 0xff;
          enc[i] = sbox[(utf8[i] ^ maskByte) & 0xff];
        }
        entries.push(enc);
        meta = { idx, entrySecretKey };
        entryMetaByStr.set(str, meta);
      }

      callsiteSeq += 1;
      const callsiteMask =
        (((prng.nextU32() ^ Math.imul(callsiteSeq, 0x27d4eb2f)) & 0x3fffffff) | 0x401) >>> 0;
      const maskedCallKey = (meta.entrySecretKey ^ computedRuntimeKey ^ callsiteMask) >>> 0;
      return {
        maskedIdx: (meta.idx ^ indexXorKey) >>> 0,
        maskedCallKey,
        callsiteMask,
      };
    },
    emitRuntimeBootstrap(fnName = "__jb_s", nextIdFn = null) {
      const alloc = typeof nextIdFn === "function" ? nextIdFn : (fb) => fb;
      if (entries.length === 0) {
        return `function ${fnName}(){return '';}\n`;
      }
      const idSb = alloc("__jb_sb");
      const idSo = alloc("__jb_so");
      const idSx = alloc("__jb_sx");
      const idSc = alloc("__jb_sc");
      const idSk = alloc("__jb_sk");
      const offsets = [0];
      const flatBytes = [];
      for (const enc of entries) {
        for (const b of enc) flatBytes.push(b);
        offsets.push(flatBytes.length);
      }
      return [
        `const ${idSb}=new Uint8Array([${flatBytes.join(",")}]);`,
        `const ${idSo}=new Uint32Array([${offsets.join(",")}]);`,
        `const ${idSx}=new Uint8Array([${invSbox.join(",")}]);`,
        `const ${idSc}=new Array(${entries.length});`,
        `const ${idSk}=(function(){let q=${runtimeKeyInit};for(let r=0;r<5;r++){q=(Math.imul(q^r,2654435761)+${runtimeKeyStep})>>>0;}return q;})();`,
        `function ${fnName}(m,ck){`,
        `const k=(m^${indexXorKey})>>>0;`,
        `let v=${idSc}[k];if(v!==undefined)return v;`,
        `const ek=((ck>>>0)^${idSk})>>>0;`,
        `let s=(ek^Math.imul(k+1,${mulA}))>>>0;`,
        `const a=${idSo}[k],b=${idSo}[k+1];`,
        `let out="",i=a;`,
        `const bytes=[];`,
        `for(let j=0;i<b;i++,j++){s=(Math.imul(s,${mulA})+${addB})>>>0;s=((((s<<${rotR})|(s>>>${rotRComp}))>>>0)^Math.imul(j+1,${addB}))>>>0;const mb=(s^(s>>>11)^(s>>>21))&255;bytes.push(${idSx}[${idSb}[i]]^mb);}`,
        `let p=0,n=bytes.length;`,
        `while(p<n){const c0=bytes[p++];if(c0<128){out+=String.fromCharCode(c0);}else if(c0<224){const c1=bytes[p++]&63;out+=String.fromCharCode(((c0&31)<<6)|c1);}else if(c0<240){const c1=bytes[p++]&63,c2=bytes[p++]&63;out+=String.fromCharCode(((c0&15)<<12)|(c1<<6)|c2);}else{const c1=bytes[p++]&63,c2=bytes[p++]&63,c3=bytes[p++]&63;const cp=(((c0&7)<<18)|(c1<<12)|(c2<<6)|c3)-65536;out+=String.fromCharCode(55296+(cp>>10),56320+(cp&1023));}}`,
        `${idSc}[k]=out;return out;}`,
      ].join("");
    },
    count() {
      return entries.length;
    },
  };
}

function createPolymorphicNumberVault(prng) {
  const indexByKey = new Map();
  const rawDoubles = [];
  const xorKeyLo = (prng.nextU32() >>> 0) || 0x517cc1b7;
  const xorKeyHi = (prng.nextU32() >>> 0) || 0x27220a95;

  return {
    registerNumber(num) {
      const mapKey = Object.is(num, -0) ? "-0" : String(num);
      if (indexByKey.has(mapKey)) {
        return indexByKey.get(mapKey);
      }
      const idx = rawDoubles.length;
      rawDoubles.push(num);
      indexByKey.set(mapKey, idx);
      return idx;
    },
    emitRuntimeBootstrap(arrName = "__jb_n") {
      if (rawDoubles.length === 0) {
        return `const ${arrName}=new Float64Array(0);\n`;
      }
      const buf = Buffer.alloc(rawDoubles.length * 8);
      const maskedWords = [];
      for (let i = 0; i < rawDoubles.length; i += 1) {
        buf.writeDoubleLE(rawDoubles[i], i * 8);
        const lo = buf.readUInt32LE(i * 8) >>> 0;
        const hi = buf.readUInt32LE(i * 8 + 4) >>> 0;
        const mLo = (lo ^ Math.imul(i + 1, xorKeyLo)) >>> 0;
        const mHi = (hi ^ Math.imul(i + 3, xorKeyHi)) >>> 0;
        maskedWords.push(mLo, mHi);
      }
      return [
        `const ${arrName}=(function(){`,
        `const u=new Uint32Array([${maskedWords.join(",")}]);`,
        `for(let i=0;i<${rawDoubles.length};i++){`,
        `u[i*2]=(u[i*2]^Math.imul(i+1,${xorKeyLo}))>>>0;`,
        `u[i*2+1]=(u[i*2+1]^Math.imul(i+3,${xorKeyHi}))>>>0;}`,
        `return new Float64Array(u.buffer);})();`,
      ].join("");
    },
    count() {
      return rawDoubles.length;
    },
  };
}

/**
 * Merges all business CommonJS modules into a single anonymous integer-indexed
 * module (`_0.js`), erasing module file paths, mangling lexical & private identifiers,
 * extracting strings & numbers into encrypted vaults, and flattening control flow.
 */
function obfuscateAndMergeBusinessModules({
  repoRoot,
  businessModules,
  entryModuleId = "entry.js",
  scriptMetadataMap = {},
  projectTsSources = [],
  aotExportRenameMap = {},
  sdkExportRenameMap = {},
  sdkAnonIdMap = null,
  internalizedSdkModules = [],
  seedBytes = null,
}) {
  const ts = loadTypeScriptCompiler(repoRoot);
  const entropy = Buffer.isBuffer(seedBytes) && seedBytes.length >= 16 ? seedBytes : crypto.randomBytes(16);
  const prng = createSeededPrng(entropy);
  const nextId = createIdentifierGenerator(prng);

  const normalizedEntryId = normalizePosixModuleId(entryModuleId, "");
  const normalizedMods = businessModules.map((m) => ({
    moduleId: normalizePosixModuleId(m.moduleId, ""),
    source: String(m.source || ""),
  }));

  // Assign randomized integer indices to all business modules so file tree order isn't leaked either
  const indices = normalizedMods.map((_, i) => i);
  prng.shuffle(indices);
  const moduleIndexMap = new Map();
  normalizedMods.forEach((m, origIdx) => {
    moduleIndexMap.set(m.moduleId, indices[origIdx]);
  });

  if (!moduleIndexMap.has(normalizedEntryId)) {
    throw new Error(`入口模块 ${normalizedEntryId} 未包含在待混淆业务模块列表中。`);
  }
  const entryIndex = moduleIndexMap.get(normalizedEntryId);

  const { mangleablePrivateMembers } = collectProtectedNamesFromMetadata(
    scriptMetadataMap,
    projectTsSources,
    ts,
    normalizedMods,
  );
  const privateMemberMap = new Map();
  for (const privName of mangleablePrivateMembers) {
    privateMemberMap.set(privName, nextId());
  }
  const aotExportMap = new Map([
    ...Object.entries(sdkExportRenameMap || {}),
    ...Object.entries(aotExportRenameMap || {}),
  ]);

  const runtimeSyms = {
    strFn: nextId(),
    numArr: nextId(),
    modArr: nextId(),
    modCache: nextId(),
    modReq: nextId(),
    sdkMap: nextId(),
    sdkCache: nextId(),
    innerReq: nextId(),
  };

  const stringVault = createPolymorphicStringVault(prng);
  const numberVault = createPolymorphicNumberVault(prng);

  const transformedByIndex = new Array(normalizedMods.length);
  for (const mod of normalizedMods) {
    const idx = moduleIndexMap.get(mod.moduleId);
    const obfBody = transformSingleModuleAst({
      ts,
      moduleId: mod.moduleId,
      sourceCode: mod.source,
      moduleIndexMap,
      sdkAnonIdMap,
      stringVault,
      numberVault,
      privateMemberMap,
      aotExportMap,
      nextId,
      prng,
      runtimeSyms,
    });
    transformedByIndex[idx] = `function(require,module,exports){\n${obfBody}\n}`;
  }

  const hasInternalSdk = Array.isArray(internalizedSdkModules) && internalizedSdkModules.length > 0;
  const sdkBootstrapLines = hasInternalSdk
    ? [
        `const ${runtimeSyms.sdkMap}={${internalizedSdkModules
          .map((m) => `${JSON.stringify(String(m.moduleId))}:function(require,module,exports){\n${m.source}\n}`)
          .join(",")}};`,
        `const ${runtimeSyms.sdkCache}={};`,
        `function ${runtimeSyms.innerReq}(id){const fn=Object.prototype.hasOwnProperty.call(${runtimeSyms.sdkMap},id)?${runtimeSyms.sdkMap}[id]:null;if(fn){let sc=${runtimeSyms.sdkCache}[id];if(sc)return sc.exports;sc={exports:{}};${runtimeSyms.sdkCache}[id]=sc;try{fn(${runtimeSyms.innerReq},sc,sc.exports);}catch(e){delete ${runtimeSyms.sdkCache}[id];throw e;}return sc.exports;}return require(id);}`,
      ]
    : [`const ${runtimeSyms.innerReq}=require;`];

  const mergedSource = [
    '"use strict";',
    stringVault.emitRuntimeBootstrap(runtimeSyms.strFn, () => nextId()),
    numberVault.emitRuntimeBootstrap(runtimeSyms.numArr),
    ...sdkBootstrapLines,
    `const ${runtimeSyms.modArr}=[${transformedByIndex.join(",")}];`,
    `const ${runtimeSyms.modCache}={};`,
    `function ${runtimeSyms.modReq}(i){let c=${runtimeSyms.modCache}[i];if(c)return c.exports;c={exports:{}};${runtimeSyms.modCache}[i]=c;try{${runtimeSyms.modArr}[i](${runtimeSyms.innerReq},c,c.exports);}catch(e){delete ${runtimeSyms.modCache}[i];throw e;}if(c.exports&&(typeof c.exports==="object"||typeof c.exports==="function")){for(const k of Object.keys(c.exports)){const f=c.exports[k];if(typeof f==="function"&&f._w===undefined){try{Object.defineProperty(f,"_w",{value:i+":"+k,configurable:true});}catch(_){}}}}return c.exports;}`,
    'try{Object.defineProperty(globalThis,"__jsb_wr",{value:function(s){const p=String(s).indexOf(":");return p>=0?' +
      runtimeSyms.modReq +
      '(+s.slice(0,p))[s.slice(p+1)]:undefined;},configurable:true});Object.defineProperty(globalThis,"__jsb_ws",{value:function(t){for(let i=0;i<' +
      transformedByIndex.length +
      ";i++){if(i===" +
      entryIndex +
      ')continue;if(globalThis.__jsb_wt&&globalThis.__jsb_wt.has(t))return;try{' +
      runtimeSyms.modReq +
      '(i);}catch(_){}}},configurable:true});}catch(_){}',
    `module.exports=globalThis.__jsb_iw?{}:${runtimeSyms.modReq}(${entryIndex});`,
  ].join("\n");

  return {
    mergedModuleId: "_0.js",
    mergedSource,
    stats: {
      mergedBusinessModuleCount: normalizedMods.length,
      internalizedSdkModuleCount: hasInternalSdk ? internalizedSdkModules.length : 0,
      encryptedStringCount: stringVault.count(),
      encryptedNumberCount: numberVault.count(),
      mangledPrivateMemberCount: privateMemberMap.size,
    },
  };
}

const SDK_PRESERVED_CTOR_NAMES = new Set([
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Color",
  "Rect2",
  "Rect2i",
  "AABB",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Projection",
  "TypedGodotObject",
]);

const SDK_MANGLEABLE_EXPORT_NAMES = Object.freeze([
  "GodotBehaviour",
  "GodotBehaviourRegistry",
  "GodotJsBehaviourHost",
  "GodotObjectRef",
  "GodotInputFacade",
  "GodotTsEditorPlugin",
  "GodotTsInspectorPlugin",
  "GodotTypedApi",
  "MemoryTypedBindingBridge",
  "gdclass",
  "gdcomp",
  "gdexport",
  "gdnode",
  "gdsignal",
  "gdtool",
  "hotpath",
  "getGdClassMetadata",
  "getRegisteredEditorPlugins",
  "registerEditorPlugin",
  "createDefaultGodotBehaviourContext",
  "createGodotBehaviourContext",
  "createGodotCSNamespace",
  "behaviourToGodotVariant",
  "wrapGodotObject",
  "createGlobalTypedBindingBridge",
  "createMemoryTypedBindingBridge",
  "isNativeTypedGodotObject",
  "isDirectNativeTypedGodotObject",
  "normalizeTypedSignalVector2",
  "normalizeTypedSignalVector3",
  "normalizeTypedSignalColor",
  "wrapTypedGodotObject",
  "registerTypedSignalCallback",
  "unregisterTypedSignalCallback",
  "dispatchTypedSignalCallback",
  "callSpeedSingleton0",
  "tryFastSingletonBoolInt1",
  "callSpeedSingleton1",
  "callSpeedSingleton2",
  "callSpeedSingleton3",
  "callSpeedSingleton4",
  "callSpeedSingletonOpt1",
  "callSpeedSingletonOpt2",
  "callSpeedSingletonOpt3",
  "callSpeedSingletonOpt4",
  "callSpeedSingleton",
  "callSpeedSingletonVarargs",
  "materializeTypedObject",
  "peekTypedObjectMaterialization",
  "beginTypedObjectInheritanceMaterialization",
  "finishTypedObjectMaterialization",
  "activeGodotRuntimeBridge",
  "registerGodotRuntimeBridgeSync",
  "setGodotRuntimeBridge",
  "getGodotRuntimeBridge",
  "clearGodotRuntimeBridge",
  "GodotPackedColorArray",
  "GodotPackedVector4Array",
  "GodotPackedVector3Array",
  "GodotPackedVector2Array",
  "GodotPackedStringArray",
  "GodotPackedFloat64Array",
  "GodotPackedFloat32Array",
  "GodotPackedInt64Array",
  "GodotPackedInt32Array",
  "GodotPackedByteArray",
  "GodotDictionary",
  "GodotArray",
  "RidVariant",
  "SignalVariant",
  "NodePathVariant",
  "CallableVariant",
  "WorkerPool",
  "WorkerAbortController",
  "WorkerAbortSignal",
  "createGodotTSXWorkerRuntime",
  "validateWorkerPayload",
  "defineWorkerTask",
  "isWorkerThread",
  "currentOsThreadId",
  "parallelFor",
  "runTaskAsync",
  "TransformBatch2D",
  "TransformBatch3D",
  "defineStruct",
  "HotUpdateManager",
  "createAsyncModuleManifest",
  "validateAsyncModuleManifest",
  "createAsyncModuleLoader",
  "GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS",
  "GODOT_TYPED_SIGNAL_IDS",
  "GODOT_TYPED_PROPERTY_IDS",
  "GODOT_TYPED_METHOD_IDS",
  "GODOT_TYPED_CLASS_IDS",
  "GODOT_FULL_BUILTIN_METHOD_IDS",
  "GODOT_FULL_BUILTIN_CLASS_IDS",
  "GODOT_FULL_UTILITY_FUNCTION_IDS",
  "GODOT_FULL_GLOBAL_CONSTANT_IDS",
  "GODOT_FULL_GLOBAL_ENUM_IDS",
  "GODOT_FULL_ENUM_BITFIELD_FLAGS",
  "GODOT_FULL_CONSTANT_IDS",
  "GODOT_FULL_ENUM_IDS",
  "GODOT_FULL_SIGNAL_IDS",
  "GODOT_FULL_PROPERTY_IDS",
  "GODOT_FULL_METHOD_IDS",
  "GODOT_FULL_CLASS_IDS",
]);

const SDK_HOT_METHOD_NAMES = new Set([
  ...HOT_FRAME_METHOD_NAMES,
  "dispatchTypedLifecycle",
  "dispatchNativeTypedLifecycle",
  "dispatchTypedSignalCallback",
  "registerTypedInstance",
  "resumeTypedInstance",
  "unregisterTypedInstance",
  "unregisterNativeTypedInstance",
  "call",
  "invoke",
  "get",
  "set",
  "getField",
  "setField",
  "readInto",
  "writeFrom",
  "copyElement",
  "cursor",
  "materializeTypedObject",
  "peekTypedObjectMaterialization",
  "wrapTypedGodotObject",
  "isNativeTypedGodotObject",
  "isDirectNativeTypedGodotObject",
  "callSpeedSingleton0",
  "callSpeedSingleton1",
  "callSpeedSingleton2",
  "callSpeedSingleton3",
  "callSpeedSingleton4",
  "tryFastSingletonBoolInt1",
]);

const SDK_FAST_LITERAL_WHITELIST = new Set([
  "use strict",
  "use asm",
  "undefined",
  "object",
  "boolean",
  "number",
  "string",
  "function",
  "symbol",
  "bigint",
  "__esModule",
  "default",
  "value",
  "get",
  "set",
  "enumerable",
  "configurable",
  "writable",
  "prototype",
  "constructor",
  "then",
  "godot.signal",
  "godot.behaviour.start",
  "godot.behaviour.update",
  "godot.behaviour.physics_update",
  "godot.behaviour.input",
  "godot.behaviour.dispose",
  ...SDK_PRESERVED_CTOR_NAMES,
]);

function shouldEncryptSdkStringLiteral(str) {
  if (!str || str.length < 2 || SDK_FAST_LITERAL_WHITELIST.has(str)) return false;
  return true;
}

function obfuscateHandwrittenSdkModuleAst({
  ts,
  origModuleId,
  sourceCode,
  sdkAnonIdMap,
  sdkExportMap,
  prng,
  nextId,
}) {
  const sf = ts.createSourceFile(origModuleId, sourceCode, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const scopeMap = new WeakMap();

  function buildScopes(node, parentScope, currentFnScope) {
    let thisScope = parentScope;
    let fnScope = currentFnScope;

    const isFnLike =
      ts.isSourceFile(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node);

    const isBlockLike =
      isFnLike ||
      ts.isBlock(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isCatchClause(node);

    if (isBlockLike) {
      thisScope = { parent: parentScope, map: new Map() };
      scopeMap.set(node, thisScope);
      if (isFnLike) {
        fnScope = thisScope;
      }
    }

    const registerDeclSet = (targetScope, names) => {
      for (const rawName of names) {
        if (
          !targetScope.map.has(rawName) &&
          !JS_RESERVED_OR_GLOBAL.has(rawName) &&
          !rawName.startsWith("__godottsx") &&
          !rawName.startsWith("__jsb_")
        ) {
          targetScope.map.set(rawName, nextId());
        }
      }
    };

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      if (ts.isFunctionDeclaration(node) && node.name && parentScope) {
        registerDeclSet(parentScope, [node.name.text]);
      }
      if (ts.isFunctionExpression(node) && node.name) {
        registerDeclSet(thisScope, [node.name.text]);
      }
      const paramNames = new Set();
      for (const p of node.parameters) {
        collectBindingNames(ts, p.name, paramNames);
      }
      registerDeclSet(thisScope, paramNames);
    } else if (
      ts.isClassDeclaration(node) &&
      node.name &&
      parentScope &&
      !SDK_PRESERVED_CTOR_NAMES.has(node.name.text)
    ) {
      registerDeclSet(parentScope, [node.name.text]);
    } else if (
      ts.isClassExpression(node) &&
      node.name &&
      !SDK_PRESERVED_CTOR_NAMES.has(node.name.text)
    ) {
      thisScope = { parent: parentScope, map: new Map() };
      scopeMap.set(node, thisScope);
      registerDeclSet(thisScope, [node.name.text]);
    } else if (ts.isCatchClause(node) && node.variableDeclaration) {
      const catchNames = new Set();
      collectBindingNames(ts, node.variableDeclaration.name, catchNames);
      registerDeclSet(thisScope, catchNames);
    } else if (ts.isVariableDeclarationList(node)) {
      const isBlockScoped = (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0;
      const declTarget = isBlockScoped ? thisScope : (fnScope || thisScope);
      const varNames = new Set();
      for (const d of node.declarations) {
        collectBindingNames(ts, d.name, varNames);
      }
      registerDeclSet(declTarget, varNames);
    }

    ts.forEachChild(node, (child) => buildScopes(child, thisScope, fnScope));
  }

  buildScopes(sf, null, null);

  function resolveLexicalMangled(node, name) {
    let cur = node;
    // FunctionDeclaration.name and ClassDeclaration.name are declared in their enclosing parent scope,
    // not inside the declaration's own parameter/body scope (avoids corrupting `function cmd(cmd)`).
    if (
      node &&
      node.parent &&
      ((ts.isFunctionDeclaration(node.parent) && node.parent.name === node) ||
        (ts.isClassDeclaration(node.parent) && node.parent.name === node))
    ) {
      cur = node.parent.parent;
    }
    while (cur) {
      const sc = scopeMap.get(cur);
      if (sc && sc.map.has(name)) {
        return sc.map.get(name);
      }
      cur = cur.parent;
    }
    return null;
  }

  function containsDisallowedSdkFlattenConstruct(bodyBlock) {
    let bad = false;
    const walk = (n) => {
      if (bad) return;
      if (n !== bodyBlock && ts.isFunctionLike(n)) {
        return;
      }
      if (
        n.kind === ts.SyntaxKind.SuperKeyword ||
        ts.isMetaProperty(n) ||
        ts.isWithStatement(n) ||
        ts.isLabeledStatement(n) ||
        ts.isSwitchStatement(n) ||
        ts.isForStatement(n) ||
        ts.isWhileStatement(n) ||
        ts.isDoStatement(n) ||
        ts.isForOfStatement(n) ||
        ts.isForInStatement(n)
      ) {
        bad = true;
        return;
      }
      if (
        ts.isVariableDeclarationList(n) &&
        n.parent &&
        n.parent.parent !== bodyBlock &&
        (n.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0
      ) {
        bad = true;
        return;
      }
      if (ts.isIdentifier(n) && (n.text === "eval" || n.text === "arguments")) {
        bad = true;
        return;
      }
      ts.forEachChild(n, walk);
    };
    walk(bodyBlock);
    return bad;
  }

  function canSafelyFlattenSdkFunction(fnNode, bodyBlock) {
    if (!bodyBlock || !ts.isBlock(bodyBlock)) return false;
    if (ts.isConstructorDeclaration(fnNode)) return false;
    const modFlags = ts.getCombinedModifierFlags(fnNode);
    if ((modFlags & ts.ModifierFlags.Async) !== 0) return false;
    if (fnNode.asteriskToken) return false;
    if (
      (ts.isMethodDeclaration(fnNode) || ts.isFunctionDeclaration(fnNode)) &&
      fnNode.name &&
      ts.isIdentifier(fnNode.name) &&
      SDK_HOT_METHOD_NAMES.has(fnNode.name.text)
    ) {
      return false;
    }
    const stmts = bodyBlock.statements;
    if (stmts.length < 2 || stmts.length > 36) return false;
    if (containsDisallowedSdkFlattenConstruct(bodyBlock)) return false;
    for (const st of stmts) {
      if (ts.isVariableStatement(st)) {
        for (const decl of st.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name)) return false;
        }
      } else if (ts.isClassDeclaration(st)) {
        return false;
      }
    }
    return true;
  }

  function flattenSdkFunctionBlock(factory, bodyBlock) {
    const hoistedFuncs = [];
    const hoistedVarNames = [];
    const linearSteps = [];

    for (const st of bodyBlock.statements) {
      if (ts.isFunctionDeclaration(st)) {
        hoistedFuncs.push(st);
        continue;
      }
      if (ts.isEmptyStatement(st)) continue;
      if (ts.isVariableStatement(st)) {
        for (const decl of st.declarationList.declarations) {
          hoistedVarNames.push(decl.name.text);
          if (decl.initializer) {
            linearSteps.push({
              kind: "stmt",
              stmt: factory.createExpressionStatement(
                factory.createBinaryExpression(
                  factory.createIdentifier(decl.name.text),
                  factory.createToken(ts.SyntaxKind.EqualsToken),
                  decl.initializer,
                ),
              ),
            });
          }
        }
        continue;
      }
      if (ts.isIfStatement(st)) {
        linearSteps.push({
          kind: "if",
          cond: st.expression,
          thenStmt: st.thenStatement,
          elseStmt: st.elseStatement || null,
        });
        continue;
      }
      linearSteps.push({ kind: "stmt", stmt: st });
    }
    if (linearSteps.length < 2) return bodyBlock;

    const stateVar = factory.createIdentifier(nextId());
    const maskKey = (prng.nextU32() & 0x3fffffff) | 0x10203;
    const opqVar = factory.createIdentifier(nextId());
    const usedStates = new Set([0]);
    const allocState = () => {
      let s = 0;
      do {
        s = (prng.nextU32() & 0x1fffffff) | 1;
      } while (usedStates.has(s) || usedStates.has((s ^ maskKey) >>> 0));
      usedStates.add(s);
      return s;
    };

    const endState = allocState();
    const decoyStateA = allocState();
    const decoyStateB = allocState();
    const stepEntryStates = linearSteps.map(() => allocState());
    stepEntryStates.push(endState);
    const switchClauses = [];
    const makeEncodedStateLit = (rawState) =>
      factory.createNumericLiteral((rawState ^ maskKey) >>> 0);

    const makeStateTransitionStmt = (nextRawState, useOpaquePredicate) => {
      const encodedNext = makeEncodedStateLit(nextRawState);
      if (!useOpaquePredicate) {
        return factory.createExpressionStatement(
          factory.createBinaryExpression(stateVar, ts.SyntaxKind.EqualsToken, encodedNext),
        );
      }
      const prod = factory.createCallExpression(
        factory.createPropertyAccessExpression(factory.createIdentifier("Math"), "imul"),
        undefined,
        [
          opqVar,
          factory.createBinaryExpression(opqVar, ts.SyntaxKind.PlusToken, factory.createNumericLiteral(1)),
        ],
      );
      const parity = factory.createBinaryExpression(
        prod,
        ts.SyntaxKind.AmpersandToken,
        factory.createNumericLiteral(1),
      );
      const neverTrue = factory.createBinaryExpression(
        parity,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
        factory.createNumericLiteral(0),
      );
      const decoyTarget = (prng.nextU32() & 1) === 0 ? decoyStateA : decoyStateB;
      return factory.createExpressionStatement(
        factory.createBinaryExpression(
          stateVar,
          ts.SyntaxKind.EqualsToken,
          factory.createConditionalExpression(
            neverTrue,
            factory.createToken(ts.SyntaxKind.QuestionToken),
            makeEncodedStateLit(decoyTarget),
            factory.createToken(ts.SyntaxKind.ColonToken),
            encodedNext,
          ),
        ),
      );
    };

    for (let i = 0; i < linearSteps.length; i += 1) {
      const step = linearSteps[i];
      const curState = stepEntryStates[i];
      const nextState = stepEntryStates[i + 1];
      if (step.kind === "if") {
        const thenState = allocState();
        const elseState = step.elseStmt ? allocState() : nextState;
        switchClauses.push(
          factory.createCaseClause(factory.createNumericLiteral(curState), [
            factory.createExpressionStatement(
              factory.createBinaryExpression(
                stateVar,
                ts.SyntaxKind.EqualsToken,
                factory.createConditionalExpression(
                  step.cond,
                  factory.createToken(ts.SyntaxKind.QuestionToken),
                  makeEncodedStateLit(thenState),
                  factory.createToken(ts.SyntaxKind.ColonToken),
                  makeEncodedStateLit(elseState),
                ),
              ),
            ),
            factory.createBreakStatement(),
          ]),
        );
        const unwrapBranch = (brStmt) => (ts.isBlock(brStmt) ? [...brStmt.statements] : [brStmt]);
        switchClauses.push(
          factory.createCaseClause(factory.createNumericLiteral(thenState), [
            ...unwrapBranch(step.thenStmt),
            makeStateTransitionStmt(nextState, true),
            factory.createBreakStatement(),
          ]),
        );
        if (step.elseStmt) {
          switchClauses.push(
            factory.createCaseClause(factory.createNumericLiteral(elseState), [
              ...unwrapBranch(step.elseStmt),
              makeStateTransitionStmt(nextState, false),
              factory.createBreakStatement(),
            ]),
          );
        }
      } else {
        const isTerminal = ts.isReturnStatement(step.stmt) || ts.isThrowStatement(step.stmt);
        const bodyList = [step.stmt];
        if (!isTerminal) {
          bodyList.push(makeStateTransitionStmt(nextState, (i & 1) === 0));
          bodyList.push(factory.createBreakStatement());
        }
        switchClauses.push(factory.createCaseClause(factory.createNumericLiteral(curState), bodyList));
      }
    }

    switchClauses.push(
      factory.createCaseClause(factory.createNumericLiteral(decoyStateA), [
        factory.createExpressionStatement(
          factory.createBinaryExpression(
            opqVar,
            ts.SyntaxKind.EqualsToken,
            factory.createBinaryExpression(
              factory.createBinaryExpression(opqVar, ts.SyntaxKind.CaretToken, factory.createNumericLiteral(0x5a39)),
              ts.SyntaxKind.PlusToken,
              factory.createNumericLiteral(7),
            ),
          ),
        ),
        makeStateTransitionStmt(decoyStateB, false),
        factory.createBreakStatement(),
      ]),
      factory.createCaseClause(factory.createNumericLiteral(decoyStateB), [
        factory.createExpressionStatement(
          factory.createBinaryExpression(
            opqVar,
            ts.SyntaxKind.EqualsToken,
            factory.createBinaryExpression(opqVar, ts.SyntaxKind.BarToken, factory.createNumericLiteral(3)),
          ),
        ),
        makeStateTransitionStmt(endState, false),
        factory.createBreakStatement(),
      ]),
    );

    prng.shuffle(switchClauses);

    const newStmts = [...hoistedFuncs];
    if (hoistedVarNames.length > 0) {
      const uniqueVars = Array.from(new Set(hoistedVarNames));
      newStmts.push(
        factory.createVariableStatement(
          undefined,
          factory.createVariableDeclarationList(
            uniqueVars.map((vName) => factory.createVariableDeclaration(factory.createIdentifier(vName))),
            ts.NodeFlags.Let,
          ),
        ),
      );
    }

    const seedInit = (prng.nextU32() & 0x7f) | 3;
    newStmts.push(
      factory.createVariableStatement(
        undefined,
        factory.createVariableDeclarationList(
          [
            factory.createVariableDeclaration(stateVar, undefined, undefined, makeEncodedStateLit(stepEntryStates[0])),
            factory.createVariableDeclaration(opqVar, undefined, undefined, factory.createNumericLiteral(seedInit)),
          ],
          ts.NodeFlags.Let,
        ),
      ),
      factory.createWhileStatement(
        factory.createBinaryExpression(stateVar, ts.SyntaxKind.ExclamationEqualsEqualsToken, makeEncodedStateLit(endState)),
        factory.createBlock([
          factory.createSwitchStatement(
            factory.createBinaryExpression(
              factory.createBinaryExpression(stateVar, ts.SyntaxKind.CaretToken, factory.createNumericLiteral(maskKey)),
              ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
              factory.createNumericLiteral(0),
            ),
            factory.createCaseBlock(switchClauses),
          ),
        ]),
      ),
    );
    return factory.createBlock(newStmts, true);
  }

  const strFnIdent = nextId();
  const numArrIdent = nextId();
  const stringVault = createPolymorphicStringVault(prng);
  const numberVault = createPolymorphicNumberVault(prng);
  let flattenedFnCount = 0;

  const isInsideLoop = (n) => {
    let cur = n.parent;
    while (cur) {
      if (
        ts.isForStatement(cur) ||
        ts.isWhileStatement(cur) ||
        ts.isDoStatement(cur) ||
        ts.isForOfStatement(cur) ||
        ts.isForInStatement(cur)
      ) {
        return true;
      }
      if (ts.isFunctionLike(cur)) return false;
      cur = cur.parent;
    }
    return false;
  };

  const transformer = (context) => {
    const { factory } = context;
    const makeVaultStringCall = (plainText) => {
      const cs = stringVault.registerStringCallsite(plainText);
      const opaqueCallKeyExpr = factory.createBinaryExpression(
        factory.createBinaryExpression(
          factory.createNumericLiteral(cs.maskedCallKey),
          ts.SyntaxKind.CaretToken,
          factory.createNumericLiteral(cs.callsiteMask),
        ),
        ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
        factory.createNumericLiteral(0),
      );
      return factory.createCallExpression(factory.createIdentifier(strFnIdent), undefined, [
        factory.createNumericLiteral(cs.maskedIdx),
        opaqueCallKeyExpr,
      ]);
    };

    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const spec = node.arguments[0].text;
        const resolvedId =
          spec === "godottsx"
            ? "godottsx"
            : spec.startsWith("godottsx/")
              ? normalizePosixModuleId(spec, "")
              : normalizePosixModuleId(spec, origModuleId);
        const mapped = sdkAnonIdMap.get(resolvedId) || sdkAnonIdMap.get(spec);
        if (mapped) {
          return factory.createCallExpression(factory.createIdentifier("require"), undefined, [
            factory.createStringLiteral(mapped),
          ]);
        }
        return node;
      }

      if (ts.isShorthandPropertyAssignment(node)) {
        const rawName = node.name.text;
        const mangled = resolveLexicalMangled(node.name, rawName);
        if (mangled) {
          return factory.createPropertyAssignment(
            factory.createIdentifier(rawName),
            factory.createIdentifier(mangled),
          );
        }
      }

      if (ts.isBindingElement(node) && node.parent && ts.isObjectBindingPattern(node.parent)) {
        if (!node.propertyName && ts.isIdentifier(node.name)) {
          const rawName = node.name.text;
          const propAlias = (sdkExportMap && sdkExportMap.get(rawName)) || rawName;
          const mangled = resolveLexicalMangled(node.name, rawName);
          if (mangled || propAlias !== rawName) {
            return factory.updateBindingElement(
              node,
              node.dotDotDotToken,
              factory.createIdentifier(propAlias),
              factory.createIdentifier(mangled || rawName),
              node.initializer ? ts.visitNode(node.initializer, visit) : undefined,
            );
          }
        } else if (
          node.propertyName &&
          ts.isIdentifier(node.propertyName) &&
          sdkExportMap &&
          sdkExportMap.has(node.propertyName.text)
        ) {
          return factory.updateBindingElement(
            node,
            node.dotDotDotToken,
            factory.createIdentifier(sdkExportMap.get(node.propertyName.text)),
            ts.visitNode(node.name, visit),
            node.initializer ? ts.visitNode(node.initializer, visit) : undefined,
          );
        }
      }

      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.name) &&
        sdkExportMap &&
        sdkExportMap.has(node.name.text)
      ) {
        return factory.updatePropertyAccessExpression(
          node,
          ts.visitNode(node.expression, visit),
          factory.createIdentifier(sdkExportMap.get(node.name.text)),
        );
      }

      if (ts.isTemplateExpression(node)) {
        if (node.parent && ts.isTaggedTemplateExpression(node.parent) && node.parent.template === node) {
          return ts.visitEachChild(node, visit, context);
        }
        const fullStatic =
          node.head.text + node.templateSpans.map((sp) => sp.literal.text).join("");
        if (shouldEncryptSdkStringLiteral(fullStatic)) {
          let acc = node.head.text.length > 0
            ? makeVaultStringCall(node.head.text)
            : factory.createStringLiteral("");
          for (const span of node.templateSpans) {
            const visitedExpr = ts.visitNode(span.expression, visit);
            acc = factory.createBinaryExpression(
              acc,
              ts.SyntaxKind.PlusToken,
              factory.createParenthesizedExpression(visitedExpr),
            );
            if (span.literal.text.length > 0) {
              acc = factory.createBinaryExpression(
                acc,
                ts.SyntaxKind.PlusToken,
                makeVaultStringCall(span.literal.text),
              );
            }
          }
          return factory.createParenthesizedExpression(acc);
        }
        return ts.visitEachChild(node, visit, context);
      }

      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const parent = node.parent;
        if (sdkExportMap && sdkExportMap.has(node.text) && parent) {
          const isDefinePropKey =
            ts.isCallExpression(parent) &&
            parent.arguments.length >= 2 &&
            parent.arguments[1] === node &&
            ts.isPropertyAccessExpression(parent.expression) &&
            parent.expression.name.text === "defineProperty";
          const isEqCompare =
            ts.isBinaryExpression(parent) &&
            (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
              parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
              parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
              parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken);
          if (isDefinePropKey || isEqCompare) {
            return factory.createStringLiteral(sdkExportMap.get(node.text));
          }
        }
        const isDirective =
          parent &&
          ts.isExpressionStatement(parent) &&
          (node.text === "use strict" || node.text === "use asm");
        const isPropertyKey =
          parent &&
          ((ts.isPropertyAssignment(parent) && parent.name === node) ||
            (ts.isMethodDeclaration(parent) && parent.name === node) ||
            (ts.isPropertyDeclaration(parent) && parent.name === node) ||
            (ts.isGetAccessorDeclaration(parent) && parent.name === node) ||
            (ts.isSetAccessorDeclaration(parent) && parent.name === node) ||
            (ts.isBindingElement(parent) && parent.propertyName === node));
        const isRequireArg =
          parent &&
          ts.isCallExpression(parent) &&
          ts.isIdentifier(parent.expression) &&
          node.parent.arguments[0] === node &&
          node.parent.expression.text === "require";
        const isTypeofOperand =
          parent &&
          ts.isBinaryExpression(parent) &&
          (ts.isTypeOfExpression(parent.left) || ts.isTypeOfExpression(parent.right));

        if (
          !isDirective &&
          !isPropertyKey &&
          !isRequireArg &&
          !isTypeofOperand &&
          shouldEncryptSdkStringLiteral(node.text)
        ) {
          return makeVaultStringCall(node.text);
        }
        return node;
      }

      if (ts.isNumericLiteral(node)) {
        const parent = node.parent;
        const isPropKey = parent && ts.isPropertyAssignment(parent) && parent.name === node;
        const isCaseClause = parent && ts.isCaseClause(parent) && parent.expression === node;
        const val = Number(node.text);
        if (
          !isPropKey &&
          !isCaseClause &&
          Number.isFinite(val) &&
          Math.abs(val) >= 2 &&
          !isInsideLoop(node) &&
          !isSynthesizedStructCursorIntegerImmediate(ts, node, val)
        ) {
          const slotIdx = numberVault.registerNumber(val);
          return factory.createElementAccessExpression(
            factory.createIdentifier(numArrIdent),
            factory.createNumericLiteral(slotIdx),
          );
        }
        return node;
      }

      if (ts.isIdentifier(node)) {
        const p = node.parent;
        const isPreservedClassDeclName =
          p &&
          (ts.isClassDeclaration(p) || ts.isClassExpression(p)) &&
          p.name === node &&
          SDK_PRESERVED_CTOR_NAMES.has(node.text);
        if (!isPreservedClassDeclName && (!isPropertyNamePosition(ts, node) || isDeclarationNamePosition(ts, node))) {
          const mangled = resolveLexicalMangled(node, node.text);
          if (mangled) {
            return factory.createIdentifier(mangled);
          }
        }
        return node;
      }

      const visited = ts.visitEachChild(node, visit, context);
      if (
        (ts.isFunctionDeclaration(node) ||
          ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node) ||
          ts.isMethodDeclaration(node)) &&
        visited.body &&
        ts.isBlock(visited.body) &&
        canSafelyFlattenSdkFunction(node, visited.body)
      ) {
        const nextBody = flattenSdkFunctionBlock(factory, visited.body);
        if (nextBody !== visited.body) {
          flattenedFnCount += 1;
          if (ts.isFunctionDeclaration(visited)) {
            return factory.updateFunctionDeclaration(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isFunctionExpression(visited)) {
            return factory.updateFunctionExpression(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
          if (ts.isArrowFunction(visited)) {
            return factory.updateArrowFunction(
              visited,
              visited.modifiers,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              visited.equalsGreaterThanToken,
              nextBody,
            );
          }
          if (ts.isMethodDeclaration(visited)) {
            return factory.updateMethodDeclaration(
              visited,
              visited.modifiers,
              visited.asteriskToken,
              visited.name,
              visited.questionToken,
              visited.typeParameters,
              visited.parameters,
              visited.type,
              nextBody,
            );
          }
        }
      }
      return visited;
    };

    return (rootNode) => ts.visitNode(rootNode, visit);
  };

  const result = ts.transform(sf, [transformer]);
  const transformedSf = result.transformed[0];
  const printer = ts.createPrinter({
    removeComments: true,
    omitTrailingSemicolon: false,
    newLine: ts.NewLineKind.LineFeed,
  });
  let body = printer
    .printFile(transformedSf)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
  result.dispose();

  const bootstraps = [];
  if (stringVault.count() > 0) {
    bootstraps.push(stringVault.emitRuntimeBootstrap(strFnIdent, () => nextId()));
  }
  if (numberVault.count() > 0) {
    bootstraps.push(numberVault.emitRuntimeBootstrap(numArrIdent));
  }
  if (bootstraps.length > 0) {
    const strippedBody = body.replace(/^"use strict";\s*/, "");
    body = `"use strict";\n${bootstraps.join("\n")}\n${strippedBody}`;
  }
  return {
    code: body,
    encryptedStrings: stringVault.count(),
    encryptedNumbers: numberVault.count(),
    flattenedFunctions: flattenedFnCount,
  };
}

/**
 * Anonymizes all `godottsx/*.js` framework SDK module IDs to shuffled `_1.js`..`_N.js`,
 * generates a per-build randomized cross-module export rename table (`sdkExportRenameMap`),
 * and flattens/encrypts all handwritten framework architecture modules in memory without
 * modifying any workspace SDK files on disk.
 */
function obfuscateAndAnonymizeSdkModules({ repoRoot, sdkModules = [], seedBytes = null }) {
  const ts = loadTypeScriptCompiler(repoRoot);
  const entropy = Buffer.isBuffer(seedBytes) && seedBytes.length >= 16 ? seedBytes : crypto.randomBytes(16);
  const prng = createSeededPrng(entropy);
  const nextId = createIdentifierGenerator(prng);

  const sdkExportMap = new Map();
  const sdkExportRenameMap = {};
  for (const symName of SDK_MANGLEABLE_EXPORT_NAMES) {
    const mangledExport = nextId();
    sdkExportMap.set(symName, mangledExport);
    sdkExportRenameMap[symName] = mangledExport;
  }

  const normalizedSdk = sdkModules.map((m) => ({
    origId: normalizePosixModuleId(m.moduleId, ""),
    source: String(m.source || ""),
  }));

  const order = normalizedSdk.map((_, idx) => idx);
  prng.shuffle(order);

  const sdkAnonIdMap = new Map();
  normalizedSdk.forEach((item, origIdx) => {
    const anonId = `_${order[origIdx] + 1}.js`;
    sdkAnonIdMap.set(item.origId, anonId);
    if (item.origId.endsWith(".js")) {
      sdkAnonIdMap.set(item.origId.slice(0, -3), anonId);
    }
  });
  const godotEntryAnon = sdkAnonIdMap.get("godottsx/godot.js") || sdkAnonIdMap.get("godottsx/index.js");
  if (godotEntryAnon) {
    sdkAnonIdMap.set("godottsx", godotEntryAnon);
    sdkAnonIdMap.set("godottsx/godot", godotEntryAnon);
    sdkAnonIdMap.set("godottsx/godot.js", godotEntryAnon);
  }

  let encryptedSdkStrings = 0;
  let encryptedSdkNumbers = 0;
  let flattenedSdkFunctions = 0;
  const outByAnonSlot = new Array(normalizedSdk.length);

  normalizedSdk.forEach((item, origIdx) => {
    const slot = order[origIdx];
    const anonId = `_${slot + 1}.js`;
    if (item.origId.startsWith("godottsx/generated/")) {
      const rewritten = item.source
        .replace(
          /\brequire\s*\(\s*(["'])([^"']+)\1\s*\)/g,
          (full, quote, spec) => {
            const resolved = spec.startsWith("godottsx/")
              ? normalizePosixModuleId(spec, "")
              : normalizePosixModuleId(spec, item.origId);
            const mapped = sdkAnonIdMap.get(resolved) || sdkAnonIdMap.get(spec);
            return mapped ? `require(${quote}${mapped}${quote})` : full;
          },
        )
        .replace(
          /defineProperty\s*\(\s*exports\s*,\s*(["'])([A-Za-z_$][A-Za-z0-9_$]*)\1/g,
          (full, quote, prop) =>
            sdkExportMap.has(prop) ? `defineProperty(exports, ${quote}${sdkExportMap.get(prop)}${quote}` : full,
        )
        .replace(/\.([A-Za-z_$][A-Za-z0-9_$]*)\b/g, (full, prop) =>
          sdkExportMap.has(prop) ? `.${sdkExportMap.get(prop)}` : full,
        )
        .replace(/JSB_[A-Z0-9_]+/g, "E_900");
      outByAnonSlot[slot] = {
        moduleId: anonId,
        source: minifySdkModuleSource(repoRoot, rewritten, anonId),
      };
    } else {
      const obf = obfuscateHandwrittenSdkModuleAst({
        ts,
        origModuleId: item.origId,
        sourceCode: item.source,
        sdkAnonIdMap,
        sdkExportMap,
        prng,
        nextId,
      });
      encryptedSdkStrings += obf.encryptedStrings;
      encryptedSdkNumbers += obf.encryptedNumbers;
      flattenedSdkFunctions += obf.flattenedFunctions;
      outByAnonSlot[slot] = {
        moduleId: anonId,
        source: obf.code,
      };
    }
  });

  return {
    sdkAnonIdMap,
    sdkExportRenameMap,
    anonymizedSdkModules: outByAnonSlot,
    encryptedSdkStringCount: encryptedSdkStrings,
    encryptedSdkNumberCount: encryptedSdkNumbers,
    flattenedSdkFunctionCount: flattenedSdkFunctions,
  };
}

function minifySdkModuleSource(repoRoot, sourceCode, moduleId = "sdk.js") {
  const ts = loadTypeScriptCompiler(repoRoot);
  const sf = ts.createSourceFile(
    moduleId,
    String(sourceCode || ""),
    ts.ScriptTarget.ES2022,
    false,
    ts.ScriptKind.JS,
  );
  const printer = ts.createPrinter({
    removeComments: true,
    omitTrailingSemicolon: false,
    newLine: ts.NewLineKind.LineFeed,
  });
  return printer
    .printFile(sf)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

module.exports = {
  obfuscateAndMergeBusinessModules,
  obfuscateAndAnonymizeSdkModules,
  minifySdkModuleSource,
};
