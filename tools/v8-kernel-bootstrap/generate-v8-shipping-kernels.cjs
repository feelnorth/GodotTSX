#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..", "..");
const kernelDir = path.join(root, "native", "godottsx_runtime", "backends", "v8", "kernel");
const outIncPath = path.join(root, "native", "godottsx_runtime", "backends", "v8", "v8_shipping_kernels_enc.inc");

const JS_RESERVED_WORDS = new Set([
  "await", "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "enum", "export", "extends", "false",
  "finally", "for", "function", "if", "implements", "import", "in", "instanceof",
  "interface", "let", "new", "null", "package", "private", "protected", "public",
  "return", "static", "super", "switch", "this", "throw", "true", "try",
  "typeof", "undefined", "var", "void", "while", "with", "yield", "arguments", "eval",
]);

function escapeNonAscii(str) {
  let out = "";
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      out += str[i];
    } else if (code === 0x0a) {
      out += "\n";
    } else if (code === 0x09) {
      out += " ";
    } else if (code === 0x0d) {
      // strip CR
    } else {
      out += "\\u" + code.toString(16).padStart(4, "0");
    }
  }
  return out;
}

function makeShortIdGenerator() {
  const firstChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$";
  const restChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_$";
  let counter = 0;
  return function nextShortId(disallowedSet) {
    while (true) {
      let n = counter++;
      let id = firstChars[n % firstChars.length];
      n = Math.floor(n / firstChars.length);
      while (n > 0) {
        id += restChars[(n - 1) % restChars.length];
        n = Math.floor((n - 1) / restChars.length);
      }
      if (!JS_RESERVED_WORDS.has(id) && (!disallowedSet || !disallowedSet.has(id))) {
        return id;
      }
    }
  };
}

function isPropertyAccessName(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  if (ts.isPropertyAssignment(p) && p.name === node) return true;
  if (ts.isMethodDeclaration(p) && p.name === node) return true;
  if (ts.isPropertyDeclaration(p) && p.name === node) return true;
  if (ts.isGetAccessorDeclaration(p) && p.name === node) return true;
  if (ts.isSetAccessorDeclaration(p) && p.name === node) return true;
  if (ts.isBindingElement(p) && p.propertyName === node) return true;
  if ((ts.isLabeledStatement(p) || ts.isBreakStatement(p) || ts.isContinueStatement(p)) && p.label === node) {
    return true;
  }
  return false;
}

function isDeclarationBindingName(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isVariableDeclaration(p) && p.name === node) return true;
  if (ts.isParameter(p) && p.name === node) return true;
  if (ts.isFunctionDeclaration(p) && p.name === node) return true;
  if (ts.isFunctionExpression(p) && p.name === node) return true;
  if (ts.isClassDeclaration(p) && p.name === node) return true;
  if (ts.isClassExpression(p) && p.name === node) return true;
  if (ts.isCatchClause(p) && p.variableDeclaration && p.variableDeclaration.name === node) return true;
  if (ts.isBindingElement(p) && p.name === node) return true;
  return false;
}

/**
 * Mangles all local lexical identifiers (parameters, function-local variables,
 * local functions/classes, catch bindings) while preserving all global free
 * identifiers and all object property names.
 */
function mangleAndMinifyKernelJs(rawJs, virtualName) {
  const sf = ts.createSourceFile(virtualName, rawJs, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);

  // Collect all undeclared/global identifier texts so generated short names never shadow a global
  const allIdentifierTexts = new Set();
  const collectAllIds = (n) => {
    if (ts.isIdentifier(n)) allIdentifierTexts.add(n.text);
    ts.forEachChild(n, collectAllIds);
  };
  collectAllIds(sf);

  // Build lexical scopes (only inside functions/blocks, never renaming top-level script globals)
  const scopeByNode = new Map();
  const nextShortId = makeShortIdGenerator();
  const usedShortIds = new Set();

  function allocId() {
    // Avoid colliding with globals like Date, JSON, Map, Set, Object, root globals __godottsx*
    const id = nextShortId(
      new Set([
        "globalThis", "Object", "Array", "Promise", "String", "Number", "Boolean",
        "Date", "Math", "RegExp", "Error", "TypeError", "RangeError", "Symbol",
        "Map", "Set", "WeakMap", "WeakSet", "Int32Array", "Uint32Array", "Uint8Array",
        "Float64Array", "ArrayBuffer", "JSON", "Reflect", "Proxy", "console",
        "Infinity", "NaN", "isNaN", "isFinite", "parseInt", "parseFloat",
      ]),
    );
    usedShortIds.add(id);
    return id;
  }

  function findEnclosingFunctionScope(startNode) {
    let cur = startNode;
    while (cur) {
      const sc = scopeByNode.get(cur);
      if (sc && sc.isFunctionScope) return sc;
      cur = cur.parent;
    }
    return null;
  }

  function findEnclosingLexicalScope(startNode) {
    let cur = startNode;
    while (cur) {
      const sc = scopeByNode.get(cur);
      if (sc) return sc;
      cur = cur.parent;
    }
    return null;
  }

  function registerBindingName(patternNode, targetScope) {
    if (!targetScope || !patternNode) return;
    if (ts.isIdentifier(patternNode)) {
      const raw = patternNode.text;
      if (!JS_RESERVED_WORDS.has(raw) && !raw.startsWith("__godottsx") && !raw.startsWith("__jsb_")) {
        if (!targetScope.map.has(raw)) {
          targetScope.map.set(raw, allocId());
        }
      }
      return;
    }
    if (ts.isObjectBindingPattern(patternNode) || ts.isArrayBindingPattern(patternNode)) {
      for (const el of patternNode.elements) {
        if (ts.isBindingElement(el)) {
          registerBindingName(el.name, targetScope);
        }
      }
    }
  }

  function buildScopes(node, inFunction) {
    const isFunc =
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node);

    const isBlock =
      inFunction &&
      (ts.isBlock(node) ||
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isCatchClause(node));

    if (isFunc) {
      if (ts.isFunctionDeclaration(node) && node.name && inFunction) {
        const outerFnScope = findEnclosingFunctionScope(node.parent);
        registerBindingName(node.name, outerFnScope);
      }
      const fnScope = { isFunctionScope: true, map: new Map() };
      scopeByNode.set(node, fnScope);
      if ((ts.isFunctionExpression(node) || ts.isClassExpression(node)) && node.name) {
        registerBindingName(node.name, fnScope);
      }
      for (const param of node.parameters || []) {
        registerBindingName(param.name, fnScope);
      }
    } else if (isBlock) {
      // Avoid creating duplicate scope on function's immediate body block
      if (!(ts.isBlock(node) && node.parent && scopeByNode.has(node.parent) && scopeByNode.get(node.parent).isFunctionScope)) {
        scopeByNode.set(node, { isFunctionScope: false, map: new Map() });
      }
      if (ts.isCatchClause(node) && node.variableDeclaration) {
        registerBindingName(node.variableDeclaration.name, scopeByNode.get(node));
      }
    } else if (inFunction && ts.isClassDeclaration(node) && node.name) {
      registerBindingName(node.name, findEnclosingLexicalScope(node.parent));
    }

    if (inFunction && ts.isVariableDeclarationList(node)) {
      const isLexical = (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0;
      const targetScope = isLexical
        ? findEnclosingLexicalScope(node)
        : findEnclosingFunctionScope(node);
      for (const decl of node.declarations) {
        registerBindingName(decl.name, targetScope);
      }
    }

    const nextInFn = inFunction || isFunc;
    ts.forEachChild(node, (child) => buildScopes(child, nextInFn));
  }

  buildScopes(sf, false);

  function resolveMangled(idNode) {
    const name = idNode.text;
    let cur = idNode.parent;
    while (cur) {
      const sc = scopeByNode.get(cur);
      if (sc && sc.map.has(name)) {
        return sc.map.get(name);
      }
      cur = cur.parent;
    }
    return null;
  }

  const transformer = (context) => {
    const { factory } = context;
    const visit = (node) => {
      if (ts.isShorthandPropertyAssignment(node)) {
        const raw = node.name.text;
        const mangled = resolveMangled(node.name);
        if (mangled && mangled !== raw) {
          return factory.createPropertyAssignment(
            factory.createIdentifier(raw),
            factory.createIdentifier(mangled),
          );
        }
      }
      if (ts.isBindingElement(node) && node.parent && ts.isObjectBindingPattern(node.parent)) {
        if (!node.propertyName && ts.isIdentifier(node.name)) {
          const raw = node.name.text;
          const mangled = resolveMangled(node.name);
          if (mangled && mangled !== raw) {
            return factory.updateBindingElement(
              node,
              node.dotDotDotToken,
              factory.createIdentifier(raw),
              factory.createIdentifier(mangled),
              node.initializer ? ts.visitNode(node.initializer, visit) : undefined,
            );
          }
        }
      }
      if (ts.isIdentifier(node)) {
        if (!isPropertyAccessName(node) || isDeclarationBindingName(node)) {
          const mangled = resolveMangled(node);
          if (mangled) {
            return factory.createIdentifier(mangled);
          }
        }
        return node;
      }
      return ts.visitEachChild(node, visit, context);
    };
    return (rootNode) => ts.visitNode(rootNode, visit);
  };

  const result = ts.transform(sf, [transformer]);
  const transformedSf = result.transformed[0];
  const printer = ts.createPrinter({
    removeComments: true,
    newLine: ts.NewLineKind.LineFeed,
  });
  let printed = printer.printFile(transformedSf);
  result.dispose();

  // Compact line indentation and blank lines while keeping safe statement boundaries
  printed = printed
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join("\n");

  let ascii = escapeNonAscii(printed).trim();
  if (virtualName.endsWith(".expr.js") && ascii.endsWith(";")) {
    ascii = ascii.slice(0, -1).trim();
  }

  // Build-time syntax self-check: ensure mangled JS parses cleanly in V8!
  // eslint-disable-next-line no-new-func
  new Function("return (function(){\n" + ascii + "\n});");

  return ascii;
}

function transpileTsKernel(fileName) {
  const srcPath = path.join(kernelDir, fileName);
  const src = fs.readFileSync(srcPath, "utf8");
  const out = ts.transpileModule(src, {
    fileName,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
      removeComments: true,
      newLine: ts.NewLineKind.LineFeed,
    },
    reportDiagnostics: true,
  });
  if (out.diagnostics && out.diagnostics.length > 0) {
    throw new Error(`Kernel transpile failed for ${fileName}`);
  }
  let js = out.outputText.trim();
  if (js.endsWith(";")) js = js.slice(0, -1).trim();
  return mangleAndMinifyKernelJs(js, fileName.replace(/\.ts$/, ".expr.js"));
}

function buildShippingCoreBootstrapJs() {
  return mangleAndMinifyKernelJs(
    `(function(g){
      g.__godottsxNativeRuntimeReady = true;
      g.__godottsxNativeBundleManifest = g.__godottsxNativeBundleManifest || {};
      g.__godottsxNativeInstances = g.__godottsxNativeInstances || {};
      g.__godottsxNativeRegisterInstance = function(payload) {
        payload = payload || {};
        const host = g.__godottsxNativeBehaviourHost;
        if (host) {
          if (typeof host.registerTypedInstance !== "function") {
            return { ok: false, errorCode: "E_801", handle: String(payload.handle || ""), className: String(payload.className || "") };
          }
          const normalize = function(value) {
            if (!value || typeof value !== "object") {
              return { ok: false, errorCode: "E_802", handle: String(payload.handle || ""), className: String(payload.className || "") };
            }
            if (value.status !== "registered") {
              return Object.assign({ ok: false, errorCode: "E_803" }, value);
            }
            return Object.assign({ ok: true, registrationMode: "behaviour-host" }, value);
          };
          const op = host.registerTypedInstance(String(payload.handle || ""), payload);
          return op && typeof op.then === "function" ? g.__godottsxNativeAwaitSync(op.then(normalize)) : normalize(op);
        }
        const className = payload && payload.className;
        const Ctor = g[className];
        if (typeof Ctor !== "function") return { ok: false, errorCode: "E_804", className: className || "" };
        g.__godottsxNativeInstances[payload.handle] = new Ctor();
        return { ok: true, className: className };
      };
      g.__godottsxNativeUnregisterInstance = function(payload) {
        const handle = String((payload && payload.handle) || "");
        if (!handle) return { ok: false, errorCode: "E_805" };
        const host = g.__godottsxNativeBehaviourHost;
        if (host) {
          if (typeof host.unregisterTypedInstance !== "function") {
            return { ok: false, errorCode: "E_806", handle: handle };
          }
          const normalize = function(value) {
            if (!value || typeof value !== "object") return { ok: false, errorCode: "E_807", handle: handle };
            if (value.status !== "destroyed" && value.status !== "missing_instance") {
              return Object.assign({ ok: false, errorCode: "E_808" }, value);
            }
            return Object.assign({ ok: true, registrationMode: "behaviour-host", existed: value.status === "destroyed" }, value);
          };
          const unregister = typeof host.unregisterNativeTypedInstance === "function"
            ? host.unregisterNativeTypedInstance
            : host.unregisterTypedInstance;
          const op = unregister.call(host, handle);
          return op && typeof op.then === "function" ? g.__godottsxNativeAwaitSync(op.then(normalize)) : normalize(op);
        }
        const instances = g.__godottsxNativeInstances || {};
        const existed = Object.prototype.hasOwnProperty.call(instances, handle);
        if (!existed) return { ok: true, handle: handle, existed: false };
        const instance = instances[handle];
        const finalize = function() { delete instances[handle]; return { ok: true, handle: handle, existed: true }; };
        const cleanup = (instance && typeof instance.dispose === "function" ? instance.dispose : null);
        if (!cleanup) return finalize();
        try {
          const op = cleanup.call(instance);
          if (op && typeof op.then === "function") {
            return g.__godottsxNativeAwaitSync(op.then(finalize, function(err) { delete instances[handle]; throw err; }));
          }
          return finalize();
        } catch (err) {
          delete instances[handle];
          throw err;
        }
      };
      g.__godottsxNativeUnregisterInstanceByHandle = function(handle) {
        const unregister = g.__godottsxNativeUnregisterInstance;
        if (typeof unregister !== "function") return { ok: false, errorCode: "E_806", handle: String(handle || "") };
        return unregister({ handle: String(handle || "") });
      };
      g.__godottsxNativeRestoreBehaviourState = function(payload) {
        const host = g.__godottsxNativeBehaviourHost;
        if (host && typeof host.restoreTypedInstancesAfterReload === "function") {
          return host.restoreTypedInstancesAfterReload(payload.handles);
        }
        return { ok: true, skipped: true };
      };
      g.__godottsxNativeDispatch = function(event) {
        const instances = g.__godottsxNativeInstances || {};
        const payload = (event && event.payload) || {};
        const handle = payload.handle;
        const instance = instances[handle];
        if (!instance) return { ok: false, errorCode: "E_809", handle: handle || "" };
        const type = (event && event.type) || "";
        const method = type === "godot.behaviour.start" ? "start" :
          type === "godot.behaviour.update" ? "update" :
          type === "godot.behaviour.physics_update" ? "physicsUpdate" :
          type === "godot.behaviour.input" ? "input" :
          type === "godot.behaviour.dispose" ? "dispose" : "";
        if (!method || typeof instance[method] !== "function") return { ok: true, skipped: true, method: method };
        g.__godottsxNativeActiveEvent = event;
        try {
          const val = instance[method](payload);
          return { ok: true, method: method, value: val === undefined ? null : val };
        } finally {
          g.__godottsxNativeActiveEvent = null;
        }
      };
      g.__godottsxNativeDispatchTypedLifecycle = function(payload) {
        const instances = g.__godottsxNativeInstances || {};
        const handle = payload && payload.handle;
        const instance = instances[handle];
        if (!instance) return { ok: false, errorCode: "E_809", handle: handle || "" };
        const methodId = Number((payload && payload.methodId) || 0);
        const args = Array.isArray(payload && payload.args) ? payload.args : [];
        const method = methodId === 1 ? "_ready" :
          methodId === 2 ? "_process" :
          methodId === 3 ? "_physics_process" :
          methodId === 4 ? "_input" :
          methodId === 5 ? "_exit_tree" : methodId === 7 ? "_notification" : "";
        const legacyMethod = methodId === 1 ? "start" :
          methodId === 2 ? "update" :
          methodId === 3 ? "physicsUpdate" :
          methodId === 4 ? "input" :
          methodId === 5 ? "exitTree" : "";
        const selected = method && typeof instance[method] === "function" ? method : legacyMethod;
        const legacyCtx = Object.assign({}, payload || {});
        if (legacyMethod === "update" || legacyMethod === "physicsUpdate") {
          legacyCtx.delta = Number(args[0] === undefined ? (legacyCtx.delta || 0) : args[0]);
        }
        if (legacyMethod === "input") {
          legacyCtx.input = args[0] === undefined ? (legacyCtx.input || null) : args[0];
        }
        const legacyArgs = legacyMethod === "start" || legacyMethod === "update" || legacyMethod === "physicsUpdate" || legacyMethod === "input" ? [legacyCtx] : [];
        if (!selected || typeof instance[selected] !== "function") return { ok: true, skipped: true, methodId: methodId };
        g.__godottsxNativeActiveEvent = { type: (payload && payload.eventType) || "", payload: payload || {} };
        try {
          const val = instance[selected].apply(instance, selected === method ? args : legacyArgs);
          return { ok: true, method: selected, value: val === undefined ? null : val };
        } finally {
          g.__godottsxNativeActiveEvent = null;
        }
      };
    })(globalThis);`,
    "core_boot.stmt.js",
  );
}

function buildShippingHostBootstrapJs(isSpeed) {
  return mangleAndMinifyKernelJs(
    `(function(root){
      root.__godottsxNativeRecordedEvents = root.__godottsxNativeRecordedEvents || [];
      root.__godottsxNativeReceiveGodotEvent = root.__godottsxNativeReceiveGodotEvent || function(event) {
        const rec = root.__godottsxNativeRecordedEvents;
        rec.push(event);
        if (rec.length > 256) rec.splice(0, rec.length - 200);
        const host = root.__godottsxNativeBehaviourHost;
        if (host && typeof host.receiveEvent === "function") return host.receiveEvent(event);
        if (host && host.apiClient && typeof host.apiClient.handleSignalEvent === "function" && event && event.type === "godot.signal") {
          return host.apiClient.handleSignalEvent(event.payload || {});
        }
        return { ok: true, stored: true };
      };
      root.__godottsxNativeTimers = root.__godottsxNativeTimers || { nextId: 1, callbacks: {} };
      (function(){
        const origDate = root.Date;
        const origDateNow = origDate && origDate.now;
        const origConsole = root.console;
        const origConsoleLog = origConsole && origConsole.log;
        const fastLog2 = root.__godottsxFastLog2WithTs;
        const hasFastLog2 = typeof fastLog2 === "function";
        let fastLog2Direct = typeof root.__godottsxFastLog2Direct === "function" ? root.__godottsxFastLog2Direct : null;
        let checkedFastLog2Direct = fastLog2Direct !== null;
        const initRecArr = root.__godottsxNativeRecordedEvents;
        const hasOwn = Object.hasOwn;
        const dueIds = [];
        const arrProto = Array.prototype;
        const origArrPush = arrProto.push;
        function fastNow() {
          if (typeof Date === "function" && Date === origDate && origDate.now === origDateNow) return origDateNow();
          const d = typeof Date === "function" || typeof Date === "object" ? Date : root.Date;
          return d && d.now ? d.now() : 0;
        }
        root.__godottsxNativeBehaviourContext = root.__godottsxNativeBehaviourContext || {
          now: fastNow,
          setTimeout: function(callback, ms) {
            const rtTimers = typeof __godottsxNativeTimers === "object" ? __godottsxNativeTimers : root.__godottsxNativeTimers;
            const timers = rtTimers !== null && typeof rtTimers === "object" ? rtTimers : { nextId: 1, callbacks: {} };
            const id = timers.nextId++;
            const isOrigDate = typeof Date === "function" && Date === origDate && origDate.now === origDateNow;
            const now = isOrigDate ? origDateNow() : ((root.Date && root.Date.now) ? root.Date.now() : 0);
            const dueAt = now + Number(ms || 0);
            timers.callbacks[id] = { callback: callback, dueAt: dueAt };
            ${isSpeed ? 'if (typeof __godottsxNativeWakeSessionTimers === "function") { __godottsxNativeWakeSessionTimers(isOrigDate && Number.isFinite(dueAt) ? dueAt : 0); }' : ""}
            return id;
          },
          clearTimeout: function(id) {
            const rtTimers = typeof __godottsxNativeTimers === "object" ? __godottsxNativeTimers : root.__godottsxNativeTimers;
            if (rtTimers !== null && typeof rtTimers === "object") delete rtTimers.callbacks[id];
          },
          recordEvent: function(type, detail) {
            const isOrigDate = typeof Date === "function" && Date === origDate && origDate.now === origDateNow;
            const now = isOrigDate ? origDateNow() : ((root.Date && root.Date.now) ? root.Date.now() : 0);
            const evType = typeof type === "string" ? type : String(type || "");
            const event = { type: evType, detail: detail === undefined ? null : detail, timestamp: now };
            if (typeof __godottsxNativeRecordedEvents === "object" && __godottsxNativeRecordedEvents === initRecArr && initRecArr.push === origArrPush && arrProto.push === origArrPush) {
              let len = initRecArr.length;
              initRecArr[len++] = event;
              if (len > 512) { initRecArr.copyWithin(0, 256); initRecArr.length = len - 256; }
            } else {
              const rec = root.__godottsxNativeRecordedEvents;
              rec.push(event);
              if (rec.length > 512) { rec.copyWithin(0, 256); rec.length -= 256; }
            }
            const arg1 = detail === undefined ? "" : detail;
            if (hasFastLog2 && typeof console === "object" && console === origConsole && origConsole.log === origConsoleLog) {
              if (!checkedFastLog2Direct) {
                checkedFastLog2Direct = true;
                const fd = root.__godottsxFastLog2Direct;
                if (typeof fd === "function") fastLog2Direct = fd;
              }
              if (fastLog2Direct !== null && fastLog2Direct(evType, arg1, now, undefined)) return;
              fastLog2(evType, arg1, now);
            } else {
              const c = root.console;
              if (c) {
                const fn = c.log;
                if (typeof fn === "function") fn.call(c, type, arg1);
              }
            }
          }
        };
        Object.defineProperty(root.__godottsxNativeBehaviourContext, "__jsbWarm", {
          value: function(resetRing) {
            const ctx = root.__godottsxNativeBehaviourContext;
            if (!ctx || !hasFastLog2 || typeof console !== "object" || console !== origConsole || origConsole.log !== origConsoleLog) return;
            const fd = root.__godottsxFastLog2Direct;
            if (typeof fd !== "function") return;
            fastLog2Direct = fd;
            checkedFastLog2Direct = true;
            const ce = root.__godottsxConsoleEntries;
            if (!Array.isArray(ce) || ce.length !== 0) return;
            const baseLen = initRecArr.length;
            const wItem = { name: "b", className: "R", typedClassId: 1 };
            const wObj = { ball: wItem };
            const wNull = { ball: null };
            for (let i = 0; i < 520; i += 1) {
              fastNow();
              ctx.recordEvent("__w", (i & 1) === 0 ? wObj : wNull);
              initRecArr.length = baseLen;
              if (ce.length !== 0) { ce.length = 0; break; }
              ctx.recordEvent("__w", "s");
              initRecArr.length = baseLen;
              if (ce.length !== 0) { ce.length = 0; break; }
              resetRing();
            }
          }
        });
        root.__godottsxNativePumpTimers = function() {
          const timers = typeof __godottsxNativeTimers === "object" ? __godottsxNativeTimers : root.__godottsxNativeTimers;
          const callbacks = (timers && timers.callbacks) || {};
          const isOrigDate = typeof Date === "function" && Date === origDate && origDate.now === origDateNow;
          const now = isOrigDate ? origDateNow() : (Date.now ? Date.now() : 0);
          let dueCount = 0;
          for (const id in callbacks) {
            if (!hasOwn(callbacks, id)) continue;
            const timer = callbacks[id];
            if (timer && Number(timer.dueAt || 0) <= now) {
              dueIds[dueCount++] = id;
            }
          }
          if (dueCount !== 0) {
            for (let i = 0; i < dueCount; i += 1) {
              const id = dueIds[i];
              dueIds[i] = undefined;
              const timer = callbacks[id];
              if (!timer || Number(timer.dueAt || 0) > now) continue;
              delete callbacks[id];
              if (typeof timer.callback === "function") timer.callback();
            }
            dueIds.length = 0;
          }
          ${
            isSpeed
              ? `let hasAny = false;
                 let minDue = Infinity;
                 const checkOrig = Date === origDate && Date.now === origDateNow;
                 for (const id in callbacks) {
                   if (!hasOwn(callbacks, id)) continue;
                   hasAny = true;
                   if (!checkOrig) return 0;
                   const t = callbacks[id];
                   const d = t ? Number(t.dueAt || 0) : 0;
                   if (!Number.isFinite(d) || d <= 0) return 0;
                   if (d < minDue) minDue = d;
                 }
                 if (!hasAny) return false;
                 return Number.isFinite(minDue) ? minDue : 0;`
              : ""
          }
        };
      })();
      root.__godottsxNativeAwaitSync = function(value) {
        if (value && typeof value.then === "function") {
          const promiseKind = typeof Promise === "function" ? "Promise" : "thenable";
          const box = { ok: true, pending: true, value: null, promiseKind: promiseKind };
          value.then(
            function(resolved) { box.pending = false; box.value = resolved === undefined ? null : resolved; },
            function(err) { box.pending = false; box.ok = false; box.errorCode = "E_810"; box.message = String((err && err.message) || err); }
          );
          return box;
        }
        return { ok: true, pending: false, value: value === undefined ? null : value };
      };
      root.__godottsxNativeNormalizeModuleId = function(request, parent) {
        let id = String(request || "").replace(/\\\\/g, "/");
        if (id.startsWith("./") || id.startsWith("../")) {
          const base = parent ? String(parent).replace(/\\\\/g, "/").split("/").slice(0, -1) : [];
          for (const part of id.split("/")) {
            if (!part || part === ".") continue;
            if (part === "..") base.pop(); else base.push(part);
          }
          id = base.join("/");
        }
        return id.endsWith(".js") ? id : id + ".js";
      };
      root.__godottsxNativeInstallCommonJsBundle = function(_unused, manifest) {
        const mfKey = String.fromCharCode(95, 95, 106, 115, 98, 95, 109, 102);
        let factories = root[mfKey] || null;
        if (!factories) throw new Error("E_770");
        const cache = {};
        const normalize = root.__godottsxNativeNormalizeModuleId;
        function load(request, parent) {
          const id = normalize(request, parent || "");
          if (cache[id]) return cache[id].exports;
          const trimmedId = id.replace(/\\.js$/, "");
          const factory = factories && (factories[id] || factories[trimmedId]);
          if (typeof factory !== "function") throw new Error("E_771:" + id);
          try { delete factories[id]; delete factories[trimmedId]; } catch (_) {}
          const mod = { id: id, exports: {} };
          cache[id] = mod;
          const localReq = function(child) { return load(child, id); };
          factory(localReq, mod, mod.exports);
          return mod.exports;
        }
        const entry = String((manifest && manifest.entry) || "_0.js");
        const entryModule = load(entry, "");
        for (const fk of Object.keys(factories)) { try { delete factories[fk]; } catch (_) {} }
        factories = null;
        try { delete root[mfKey]; } catch (_) {}
        try { delete root.__godottsxNativeBundleManifest; } catch (_) {}
        try { delete root.__godottsxNativeInstallCommonJsBundle; } catch (_) {}
        if (entryModule && typeof entryModule.createGodotJsBehaviourHost === "function") {
          Object.defineProperty(root, "__godottsxNativeBehaviourHost", {
            value: entryModule.createGodotJsBehaviourHost(root.__godottsxNativeBehaviourContext),
            writable: false,
            enumerable: true,
            configurable: false,
          });
        }
        return { ok: true, entry: entry, hasBehaviourHost: !!root.__godottsxNativeBehaviourHost };
      };
      root.__godottsxNativeLegacyDispatch = root.__godottsxNativeDispatch;
      root.__godottsxNativeDispatch = function(event) {
        const host = root.__godottsxNativeBehaviourHost;
        if (event && event.type === "godot.behaviour.update") root.__godottsxNativePumpTimers();
        if (host && typeof host.dispatchEvent === "function") {
          return root.__godottsxNativeAwaitSync(host.dispatchEvent(event));
        }
        return root.__godottsxNativeLegacyDispatch(event);
      };
      root.__godottsxNativeLegacyDispatchTypedLifecycle = root.__godottsxNativeDispatchTypedLifecycle;
      root.__godottsxNativeDispatchTypedLifecycle = function(payload) {
        const host = root.__godottsxNativeBehaviourHost;
        const methodId = Number((payload && payload.methodId) || 0);
        const handle = String((payload && payload.handle) || "");
        if (methodId === 6) {
          if (host && typeof host.resumeTypedInstance === "function") return host.resumeTypedInstance(handle);
          return { ok: true, skipped: true, methodId: methodId };
        }
        ${!isSpeed ? "if (methodId === 2 || methodId === 3) root.__godottsxNativePumpTimers();" : ""}
        if (host && typeof host.dispatchTypedLifecycle === "function") {
          const args = Array.isArray(payload && payload.args) ? payload.args : [];
          const dispatch = typeof host.dispatchNativeTypedLifecycle === "function"
            ? host.dispatchNativeTypedLifecycle
            : host.dispatchTypedLifecycle;
          const op = dispatch.call(host, handle, methodId, args, payload || {});
          return op && typeof op.then === "function" ? root.__godottsxNativeAwaitSync(op) : op;
        }
        if (typeof root.__godottsxNativeLegacyDispatchTypedLifecycle === "function") {
          return root.__godottsxNativeLegacyDispatchTypedLifecycle(payload);
        }
        return { ok: false, errorCode: "E_811" };
      };
      ${
        isSpeed
          ? `root.__godottsxNativeInvokeRegisteredLifecycle = (function(r) {
               return function(invoke, handle, methodId, args) {
                 "use strict";
                 if (globalThis !== r) return undefined;
                 const op = invoke(handle, methodId, args);
                 return op && typeof op.then === "function" ? r.__godottsxNativeAwaitSync(op) : op;
               };
             })(root);`
          : ""
      }
    })(globalThis);`,
    isSpeed ? "host_boot_speed.stmt.js" : "host_boot_compact.stmt.js",
  );
}

function buildShippingWorkerBootstrapJs() {
  return mangleAndMinifyKernelJs(
    `(function(g){
      g.__godottsxIsWorkerThread = true;
      g.__jsb_iw = true;
      g.__jsb_wt = g.__jsb_wt || new Map();
      g.__godottsxNativeNormalizeModuleId = function(request, parent) {
        let id = String(request || "").replace(/\\\\/g, "/");
        if (id.startsWith("./") || id.startsWith("../")) {
          const base = parent ? String(parent).replace(/\\\\/g, "/").split("/").slice(0, -1) : [];
          for (const part of id.split("/")) {
            if (!part || part === ".") continue;
            if (part === "..") base.pop(); else base.push(part);
          }
          id = base.join("/");
        }
        return id.endsWith(".js") ? id : id + ".js";
      };
      g.__jsb_wboot = function(_unused, entryId) {
        const mfKey = String.fromCharCode(95, 95, 106, 115, 98, 95, 109, 102);
        let factories = g[mfKey] || null;
        if (!factories) throw new Error("E_772");
        const cache = {};
        const norm = g.__godottsxNativeNormalizeModuleId;
        const entryNorm = norm(entryId || "_0.js", "");
        const entryTrimmed = entryNorm.replace(/\\.js$/, "");
        function load(req, parent) {
          const id = norm(req, parent || "");
          if (cache[id]) return cache[id].exports;
          const trimmed = id.replace(/\\.js$/, "");
          const fac = factories && (factories[id] || factories[trimmed]);
          if (typeof fac !== "function") throw new Error("E_773:" + id);
          try { delete factories[id]; delete factories[trimmed]; } catch (_) {}
          const mod = { id: id, exports: {} };
          cache[id] = mod;
          try {
            fac(function(c) { return load(c, id); }, mod, mod.exports);
          } catch (e) {
            delete cache[id];
            throw e;
          }
          return mod.exports;
        }
        for (const fk of Object.keys(factories)) {
          if (fk === entryNorm || fk === entryTrimmed || !fk.endsWith(".js")) continue;
          try { load(fk, ""); } catch (_) {}
        }
        load(entryNorm, "");
        for (const fk of Object.keys(factories)) { try { delete factories[fk]; } catch (_) {} }
        factories = null;
        try { delete g[mfKey]; } catch (_) {}
        try { delete g.__jsb_wboot; } catch (_) {}
      };
      const noop = function(){};
      if (!g.console) {
        g.console = { log: noop, info: noop, warn: noop, error: noop, debug: noop };
      }
    })(globalThis);`,
    "worker_boot.stmt.js",
  );
}

function buildShippingTypedFlatHelperJs() {
  return mangleAndMinifyKernelJs(
    `(function(f64){
      const fin = Number.isFinite;
      function rn(v) {
        if (typeof v === "number") return v;
        if ((typeof v === "object" && v !== null) || typeof v === "function") return +v;
        return NaN;
      }
      return [
        function(kind, proto, typeStr) {
          if (kind === 2) { function V2() { this.__godotType = typeStr; this.x = f64[0]; this.y = f64[1]; } V2.prototype = proto; return function() { return new V2(); }; }
          if (kind === 3) { function V3() { this.__godotType = typeStr; this.x = f64[0]; this.y = f64[1]; this.z = f64[2]; } V3.prototype = proto; return function() { return new V3(); }; }
          if (kind === 4) { function V4() { this.__godotType = typeStr; this.x = f64[0]; this.y = f64[1]; this.z = f64[2]; this.w = f64[3]; } V4.prototype = proto; return function() { return new V4(); }; }
          function C4() { this.__godotType = typeStr; this.r = f64[0]; this.g = f64[1]; this.b = f64[2]; this.a = f64[3]; } C4.prototype = proto; return function() { return new C4(); };
        },
        function(o) { const x = rn(o.x); if (!fin(x)) return 0; const y = rn(o.y); if (!fin(y)) return 0; f64[0] = x; f64[1] = y; return 1; },
        function(o) { const x = rn(o.x); if (!fin(x)) return 0; const y = rn(o.y); if (!fin(y)) return 0; const z = rn(o.z); if (!fin(z)) return 0; f64[0] = x; f64[1] = y; f64[2] = z; return 1; },
        function(o) { const x = rn(o.x); if (!fin(x)) return 0; const y = rn(o.y); if (!fin(y)) return 0; const z = rn(o.z); if (!fin(z)) return 0; const w = rn(o.w); if (!fin(w)) return 0; f64[0] = x; f64[1] = y; f64[2] = z; f64[3] = w; return 1; },
        function(o) { const r = rn(o.r); if (!fin(r)) return 0; const g = rn(o.g); if (!fin(g)) return 0; const b = rn(o.b); if (!fin(b)) return 0; const a = rn(o.a); if (!fin(a)) return 0; f64[0] = r; f64[1] = g; f64[2] = b; f64[3] = a; return 1; },
        function(kind, hasTag, typeStr) {
          if (hasTag) {
            if (kind === 2) return { __godotType: typeStr, x: f64[0], y: f64[1] };
            if (kind === 3) return { __godotType: typeStr, x: f64[0], y: f64[1], z: f64[2] };
            if (kind === 4) return { __godotType: typeStr, x: f64[0], y: f64[1], z: f64[2], w: f64[3] };
            return { __godotType: typeStr, r: f64[0], g: f64[1], b: f64[2], a: f64[3] };
          }
          if (kind === 2) return { x: f64[0], y: f64[1] };
          if (kind === 3) return { x: f64[0], y: f64[1], z: f64[2] };
          if (kind === 4) return { x: f64[0], y: f64[1], z: f64[2], w: f64[3] };
          return { r: f64[0], g: f64[1], b: f64[2], a: f64[3] };
        }
      ];
    })`,
    "typed_flat_helper.expr.js",
  );
}

/**
 * ARX stream encryption matching C++ `v8_decrypt_shipping_kernel_bytes`:
 *   s0 = (imul(s0, 0x85ebca6b) + 0x9e3779b9 + i) >>> 0
 *   s1 = (((s1 << 13) | (s1 >>> 19)) ^ s0) >>> 0
 *   mask = ((s0 ^ (s1 >>> 7) ^ (s0 >>> 16)) & 0xff)
 */
function encryptRawBuffer(plainBuf, label) {
  const digest = crypto
    .createHmac("sha256", "godottsx-shipping-v8-kernel-stream-v4.2")
    .update(label + ":")
    .update(plainBuf)
    .digest();
  const seedLo = (digest.readUInt32LE(0) | 1) >>> 0;
  const seedHi = (digest.readUInt32LE(4) | 0x101) >>> 0;

  const enc = Buffer.alloc(plainBuf.length);
  let s0 = seedLo;
  let s1 = seedHi;
  for (let i = 0; i < plainBuf.length; i += 1) {
    s0 = (Math.imul(s0, 0x85ebca6b) + 0x9e3779b9 + i) >>> 0;
    s1 = ((((s1 << 13) | (s1 >>> 19)) >>> 0) ^ s0) >>> 0;
    const mask = (s0 ^ (s1 >>> 7) ^ (s0 >>> 16)) & 0xff;
    enc[i] = (plainBuf[i] ^ mask) & 0xff;
  }
  return { enc, seedLo, seedHi };
}

function encryptKernelBuffer(asciiText, label) {
  const plainBuf = Buffer.from(asciiText, "ascii");
  if (plainBuf.toString("ascii") !== asciiText) {
    throw new Error(`Non-ASCII byte detected in kernel ${label}`);
  }
  return encryptRawBuffer(plainBuf, label);
}

function formatEncryptedArrayLines(cppIdent, enc, seedLo, seedHi) {
  const lines = [];
  lines.push(`static constexpr uint32_t ${cppIdent}SeedLo = 0x${seedLo.toString(16).padStart(8, "0")}u;`);
  lines.push(`static constexpr uint32_t ${cppIdent}SeedHi = 0x${seedHi.toString(16).padStart(8, "0")}u;`);
  lines.push(`static constexpr size_t ${cppIdent}Len = ${enc.length}u;`);
  lines.push(`static constexpr uint8_t ${cppIdent}Data[${enc.length}] = {`);
  const perRow = 24;
  for (let i = 0; i < enc.length; i += perRow) {
    const slice = enc.subarray(i, Math.min(i + perRow, enc.length));
    const row = Array.from(slice, (b) => "0x" + b.toString(16).padStart(2, "0")).join(",");
    lines.push("  " + row + (i + perRow < enc.length ? "," : ""));
  }
  lines.push("};");
  return lines.join("\n");
}

function formatWin64BcBlock(cppIdent, win64Entry, tagSuffix) {
  const bcBuf = win64Entry.bytecode;
  const winPlain = Buffer.alloc(8 + bcBuf.length);
  winPlain.writeUInt32LE(0x56384243, 0); // "V8BC" sourceless precompiled CachedData header
  winPlain.writeUInt32LE(win64Entry.utf16Length >>> 0, 4);
  bcBuf.copy(winPlain, 8);
  const bcEnc = encryptRawBuffer(winPlain, `${cppIdent}:${tagSuffix}`);
  return formatEncryptedArrayLines(cppIdent, bcEnc.enc, bcEnc.seedLo, bcEnc.seedHi);
}

function formatCppByteArray(cppIdent, asciiText, win64CompactEntry = null, win64SpeedEntry = null) {
  const jsEnc = encryptKernelBuffer(asciiText, cppIdent);
  const jsBlock = formatEncryptedArrayLines(cppIdent, jsEnc.enc, jsEnc.seedLo, jsEnc.seedHi);
  if (!win64CompactEntry || !win64SpeedEntry) {
    return jsBlock;
  }
  const compactBcBlock = formatWin64BcBlock(cppIdent, win64CompactEntry, "win64bc-compact");
  const speedBcBlock = formatWin64BcBlock(cppIdent, win64SpeedEntry, "win64bc-speed");
  return [
    "#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))",
    "#if GODOTTSX_NATIVE_CALL_SPEED",
    speedBcBlock,
    "#else",
    compactBcBlock,
    "#endif",
    "#else",
    jsBlock,
    "#endif",
  ].join("\n");
}

function buildKernelDefinitions() {
  const fastSuite = transpileTsKernel("v8_fast_suite_kernel.ts");
  const consoleCapture = transpileTsKernel("v8_console_capture_kernel.ts");
  const consoleFallback = mangleAndMinifyKernelJs(
    `(function(g){
      if (!Array.isArray(g.__godottsxConsoleEntries)) g.__godottsxConsoleEntries = [];
      g.console = g.console || {};
      function fmt(val) {
        if (typeof val === "string") return val;
        try { return JSON.stringify(val); } catch (_) { return String(val); }
      }
      function cap(level, args) {
        const len = args.length;
        const tsNow = Date.now ? Date.now() : 0;
        if (len === 1) {
          const s0 = fmt(args[0]);
          g.__godottsxConsoleEntries.push({ level: level, message: s0 === undefined ? "" : s0, values: [s0], timestamp: tsNow });
          return;
        }
        if (len === 2) {
          const s0 = fmt(args[0]);
          const s1 = fmt(args[1]);
          g.__godottsxConsoleEntries.push({ level: level, message: (s0 === undefined ? "" : s0) + " " + (s1 === undefined ? "" : s1), values: [s0, s1], timestamp: tsNow });
          return;
        }
        const vals = new Array(len);
        for (let i = 0; i < len; i += 1) vals[i] = fmt(args[i]);
        g.__godottsxConsoleEntries.push({ level: level, message: vals.join(" "), values: vals, timestamp: tsNow });
      }
      let orig = g.console.__godottsxOrigConsole;
      if (!orig) {
        orig = {
          log: typeof g.console.log === "function" ? g.console.log : null,
          warn: typeof g.console.warn === "function" ? g.console.warn : null,
          error: typeof g.console.error === "function" ? g.console.error : null,
          info: typeof g.console.info === "function" ? g.console.info : null,
          debug: typeof g.console.debug === "function" ? g.console.debug : null
        };
        try { Object.defineProperty(g.console, "__godottsxOrigConsole", { value: orig, configurable: false, enumerable: false, writable: false }); } catch (_) { g.console.__godottsxOrigConsole = orig; }
      }
      g.console.log = function(){ cap("log", arguments); if (orig.log) orig.log.apply(g.console, arguments); };
      g.console.info = function(){ cap("log", arguments); if (orig.info) orig.info.apply(g.console, arguments); };
      g.console.debug = function(){ cap("log", arguments); if (orig.debug) orig.debug.apply(g.console, arguments); };
      g.console.warn = function(){ cap("warn", arguments); if (orig.warn) orig.warn.apply(g.console, arguments); };
      g.console.error = function(){ cap("error", arguments); if (orig.error) orig.error.apply(g.console, arguments); };
    })(globalThis);`,
    "console_fallback.stmt.js",
  );
  const coreBoot = buildShippingCoreBootstrapJs();
  const hostBootCompact = buildShippingHostBootstrapJs(false);
  const hostBootSpeed = buildShippingHostBootstrapJs(true);
  const workerBoot = buildShippingWorkerBootstrapJs();
  const typedFlatHelper = buildShippingTypedFlatHelperJs();

  const kernels = [
    { cppIdent: "kFastSuiteKernel", js: fastSuite, isExpr: true },
    { cppIdent: "kConsoleCaptureKernel", js: consoleCapture, isExpr: true },
    { cppIdent: "kConsoleCaptureFallback", js: consoleFallback, isExpr: false },
    { cppIdent: "kCoreBootstrap", js: coreBoot, isExpr: false },
    { cppIdent: "kHostBootstrapCompact", js: hostBootCompact, isExpr: false },
    { cppIdent: "kHostBootstrapSpeed", js: hostBootSpeed, isExpr: false },
    { cppIdent: "kWorkerBootstrap", js: workerBoot, isExpr: false },
    { cppIdent: "kTypedFlatHelper", js: typedFlatHelper, isExpr: true },
  ];
  const digestHex = crypto
    .createHash("sha256")
    .update("v8-13.6.233.17-win64-sourceless-bc-dual-profile-v2\n", "utf8")
    .update(kernels.map((k) => `${k.cppIdent}:${k.isExpr ? "expr" : "stmt"}:${k.js}`).join("\n---\n"), "utf8")
    .digest("hex");
  return { kernels, digestHex };
}

function compileWin64KernelBytecodesForProfile(kernels, profile) {
  const {
    compileBytecodeAndMetadataViaGodot,
    resolveGodotEditorExecutable,
    resolveWindowsCompilerDllPath,
  } = require("../godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
  const demoDir = path.join(root, "godot-js-bridge-demo");
  const godotBin = resolveGodotEditorExecutable("", root);
  const compilerDllPath = resolveWindowsCompilerDllPath(root, demoDir, profile);
  const modulesToCompile = kernels.map((k) => ({
    moduleId: "",
    source: k.isExpr ? `return (${k.js});` : `${k.js};`,
  }));
  const compiled = compileBytecodeAndMetadataViaGodot({
    godotBin,
    compilerDllPath,
    modulesToCompile,
    tsFilesToInspect: [],
    workParentDir: path.join(root, ".generated-checks"),
  });
  if (!compiled || !Array.isArray(compiled.bytecodeModules) || compiled.bytecodeModules.length !== kernels.length) {
    throw new Error(`Failed to precompile Windows x64 V8 (${profile}) shipping kernel bytecodes.`);
  }
  return compiled.bytecodeModules;
}

function renderShippingKernelsInc(kernels, digestHex, compactBytecodes, speedBytecodes) {
  const header = [
    "// Auto-generated by tools/v8-kernel-bootstrap/generate-v8-shipping-kernels.cjs.",
    "// Encrypted sourceless V8 CachedData (Win64 compact + speed) & mangled JS fallback kernels for GODOTTSX_SHIPPING=1.",
    `// KernelJsSourceSha256: ${digestHex}`,
    "// Do not edit by hand.",
    "#pragma once",
    "#include <cstddef>",
    "#include <cstdint>",
    "",
    "namespace godot {",
    "namespace shipping_kernels {",
    "",
  ];
  kernels.forEach((k, idx) => {
    header.push(
      formatCppByteArray(
        k.cppIdent,
        k.js,
        compactBytecodes ? compactBytecodes[idx] : null,
        speedBytecodes ? speedBytecodes[idx] : null,
      ),
      "",
    );
  });
  header.push("} // namespace shipping_kernels", "} // namespace godot", "");
  return header.join("\n");
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const { kernels, digestHex } = buildKernelDefinitions();
  if (checkOnly) {
    if (!fs.existsSync(outIncPath)) {
      throw new Error(`Missing generated shipping kernel include: ${path.relative(root, outIncPath)}`);
    }
    const existing = fs.readFileSync(outIncPath, "utf8").replace(/\r\n/g, "\n");
    if (!existing.includes(`// KernelJsSourceSha256: ${digestHex}`)) {
      throw new Error(`Stale generated shipping kernel include (digest mismatch): ${path.relative(root, outIncPath)}`);
    }
    if (
      !existing.includes("#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))") ||
      !existing.includes("#if GODOTTSX_NATIVE_CALL_SPEED")
    ) {
      throw new Error(`Shipping kernel include missing Win64 dual-profile V8 bytecode branch: ${path.relative(root, outIncPath)}`);
    }
    for (const k of kernels) {
      const expectedJsBlock = formatCppByteArray(k.cppIdent, k.js, null, null);
      if (!existing.includes(expectedJsBlock)) {
        throw new Error(`Stale JS fallback block for ${k.cppIdent} in ${path.relative(root, outIncPath)}`);
      }
    }
  } else {
    const compactBytecodes = compileWin64KernelBytecodesForProfile(kernels, "compact");
    const speedBytecodes = compileWin64KernelBytecodesForProfile(kernels, "speed");
    const rendered = renderShippingKernelsInc(kernels, digestHex, compactBytecodes, speedBytecodes);
    fs.writeFileSync(outIncPath, rendered, "utf8");
  }
  console.log(`v8_shipping_kernels:${checkOnly ? "verified" : "generated"}:7`);
}

main();
