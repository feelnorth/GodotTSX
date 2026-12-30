"use strict";

const crypto = require("crypto");
const fs = require("fs");

const EXPECTED_GODOT_VERSION = "4.6.2";
const GODOT_WEB_MINIGAME_PATCH_REGISTRY = Object.freeze([
  { id: "wasm-instantiate-path", fn: "patchGodotInstantiateWasm", category: "platform-required" },
  { id: "dylib-load-diagnostics", fn: "patchGodotDylibLoadDiagnostics", category: "diagnostic-only" },
  { id: "run-dependency-diagnostics", fn: "patchGodotRunDependencyDiagnostics", category: "diagnostic-only" },
  { id: "wasm-table-set-typeerror", fn: "patchGodotWasmTableSetTypeErrorDetection", category: "platform-required" },
  { id: "wasm-function-wrapper-path", fn: "patchGodotConvertJsFunctionToWasmPathFallback", category: "platform-required" },
  { id: "dlink-undefined-symbol-diagnostics", fn: "patchGodotDlinkUndefinedSymbolDiagnostics", category: "diagnostic-only" },
  { id: "dylib-name-resolution", fn: "patchGodotDylibNameResolution", category: "side-module-abi-candidate" },
  { id: "dylib-pending-load-coalescing", fn: "patchGodotDylibPendingLoadCoalescing", category: "side-module-abi-candidate" },
  { id: "dylib-export-registry", fn: "patchGodotDylibExportRegistry", category: "platform-required" },
  { id: "wasm-eh-tags", fn: "patchGodotWasmEhTags", category: "side-module-abi-candidate" },
  { id: "document-title-write", fn: "patchGodotDocumentTitleWrite", category: "platform-required" },
  { id: "window-icon-set", fn: "patchGodotWindowIconSet", category: "platform-required" },
  { id: "audio-worklet", fn: "patchGodotAudioWorklet", category: "platform-required" },
  { id: "ime-dom", fn: "patchGodotImeDom", category: "platform-required" },
  { id: "webgl-probe", fn: "patchGodotWebGLProbe", category: "godot-template-candidate" },
  { id: "render-diagnostics", fn: "patchGodotRenderDiagnostics", category: "diagnostic-only" },
  { id: "canvas-target-resolver", fn: "patchGodotCanvasTargetResolver", category: "platform-required" },
  { id: "webgl-context-creation", fn: "patchGodotWebGLContextCreation", category: "godot-template-candidate" },
  { id: "webgl-cross-realm-compat", fn: "patchGodotWebGLCrossRealmCompat", category: "platform-required" },
  { id: "webgl-program-link-diagnostics", fn: "patchGodotWebGLProgramLinkDiagnostics", category: "diagnostic-only" },
  { id: "webgl-direct-screen-canvas", fn: "patchGodotWebGLDirectScreenCanvas", category: "godot-template-candidate" },
  { id: "fetch-abort", fn: "patchGodotFetchAbort", category: "platform-required" },
  { id: "display-alert", fn: "patchGodotDisplayAlert", category: "platform-required" },
  { id: "pwa", fn: "patchGodotPwa", category: "platform-required" },
  { id: "emscripten-streaming-probe", fn: "patchGodotEmscriptenStreamingProbe", category: "platform-required" },
  { id: "preloader-stream-errors", fn: "patchGodotPreloaderStreamErrors", category: "diagnostic-only" },
  { id: "dlink-symbol-compaction", fn: "patchGodotDlinkSymbolCompaction", category: "godot-template-candidate" },
  { id: "dlink-memory-optimization", fn: "patchGodotDlinkMemoryOptimization", category: "godot-template-candidate" },
  { id: "runtime-alloc-hot-paths", fn: "patchGodotRuntimeAllocHotPaths", category: "godot-template-candidate" },
  { id: "static-wasm-export-registry", fn: "patchGodotStaticWasmExportRegistry", category: "platform-required" },
  { id: "engine-compat", fn: "patchGodotEngineCompat", category: "godot-template-candidate" },
  { id: "webassembly-bridge", fn: "createGodotWebAssemblyPatch", category: "platform-required" },
  { id: "navigator-bridge", fn: "createGodotNavigatorPatch", category: "platform-required" },
]);

function listGodotWebMiniGamePatchRegistry() {
  return GODOT_WEB_MINIGAME_PATCH_REGISTRY.map(entry => ({ ...entry }));
}

function isGodotDlinkRuntimeJs(source) {
  const text = String(source || "");
  return text.includes("function loadDynamicLibrary(") || text.includes("var loadDylibs=");
}

function patchGodotStaticWasmExportRegistry(source) {
  const text = String(source || "");
  if (text.includes("__godottsxStaticWasmExports") || isGodotDlinkRuntimeJs(text)) {
    return text;
  }
  const pattern =
    "function receiveInstance(instance,module){wasmExports=instance.exports;assignWasmExports(wasmExports);updateMemoryViews();return wasmExports}";
  const replacement =
    'function receiveInstance(instance,module){wasmExports=instance.exports;Module.__godottsxStaticWasmExports=wasmExports;if(typeof FS==="object"&&FS){Module.__godottsxEmscriptenFS=FS}if(wasmExports&&wasmExports.memory){Object.defineProperty(Module,"wasmMemory",{value:wasmExports.memory,configurable:true,enumerable:true,writable:true})}assignWasmExports(wasmExports);updateMemoryViews();return wasmExports}';
  const patched = text.replace(pattern, replacement);
  if (patched === text) {
    throw new Error("Unable to patch Godot static wasm export registry in index.js.");
  }
  return patched;
}

function patchGodotRuntimeJs(source) {
  const isDlinkRuntime = isGodotDlinkRuntimeJs(source);
  let runtimeSource = patchGodotInstantiateWasm(source);
  if (isDlinkRuntime) {
    runtimeSource = patchGodotDylibLoadDiagnostics(runtimeSource);
  }
  runtimeSource = patchGodotRunDependencyDiagnostics(runtimeSource);
  if (isDlinkRuntime) {
    runtimeSource = patchGodotWasmTableSetTypeErrorDetection(runtimeSource);
    runtimeSource = patchGodotConvertJsFunctionToWasmPathFallback(runtimeSource);
    runtimeSource = patchGodotDlinkUndefinedSymbolDiagnostics(runtimeSource);
    runtimeSource = patchGodotDylibNameResolution(runtimeSource);
    runtimeSource = patchGodotDylibPendingLoadCoalescing(runtimeSource);
    runtimeSource = patchGodotDylibExportRegistry(runtimeSource);
    runtimeSource = patchGodotWasmEhTags(runtimeSource);
  } else {
    runtimeSource = patchGodotStaticWasmExportRegistry(runtimeSource);
  }
  runtimeSource = patchGodotDocumentTitleWrite(runtimeSource);
  runtimeSource = patchGodotWindowIconSet(runtimeSource);
  runtimeSource = patchGodotAudioWorklet(runtimeSource);
  runtimeSource = patchGodotImeDom(runtimeSource);
  runtimeSource = patchGodotWebGLProbe(runtimeSource);
  runtimeSource = patchGodotRenderDiagnostics(runtimeSource);
  runtimeSource = patchGodotCanvasTargetResolver(runtimeSource);
  runtimeSource = patchGodotWebGLContextCreation(runtimeSource);
  runtimeSource = patchGodotWebGLCrossRealmCompat(runtimeSource);
  runtimeSource = patchGodotWebGLProgramLinkDiagnostics(runtimeSource);
  runtimeSource = patchGodotWebGLDirectScreenCanvas(runtimeSource);
  runtimeSource = patchGodotFetchAbort(runtimeSource);
  runtimeSource = patchGodotDisplayAlert(runtimeSource);
  runtimeSource = patchGodotPwa(runtimeSource);
  runtimeSource = patchGodotEmscriptenStreamingProbe(runtimeSource);
  runtimeSource = patchGodotPreloaderStreamErrors(runtimeSource);
  runtimeSource = patchGodotDlinkSymbolCompaction(runtimeSource);
  runtimeSource = patchGodotDlinkMemoryOptimization(runtimeSource);
  runtimeSource = patchGodotRuntimeAllocHotPaths(runtimeSource);
  runtimeSource = patchGodotEngineCompat(runtimeSource);
  const patches = [];
  if (!runtimeSource.includes("__godottsxGodotWebAssembly")) {
    patches.push(createGodotWebAssemblyPatch());
  }
  if (!runtimeSource.includes("__godottsxGodotNavigator")) {
    patches.push(createGodotNavigatorPatch());
  }
  if (patches.length === 0) {
    return runtimeSource;
  }
  return `${patches.join("\n")}\n${runtimeSource}`;
}

function patchGodotEngineCompat(source) {
  if (source.includes("__godottsxInstallGodotEngineCompat")) {
    return source;
  }
  return `${source}\n${createGodotEngineCompatPatch()}`;
}

function patchGodotDlinkSymbolCompaction(source) {
  const text = String(source || "");
  if (
    text.includes("__godottsxAssignCompactWasmExports") ||
    !text.includes("function assignWasmExports(wasmExports)") ||
    !text.includes("makeInvalidEarlyAccess(")
  ) {
    return text;
  }
  const assignHeader = "function assignWasmExports(wasmExports)";
  const assignStart = text.indexOf(assignHeader);
  if (assignStart < 0) {
    return text;
  }
  const openBrace = text.indexOf("{", assignStart + assignHeader.length);
  if (openBrace < 0) {
    return text;
  }
  let depth = 0;
  let quote = "";
  let escaped = false;
  let assignEnd = -1;
  for (let i = openBrace; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        assignEnd = i + 1;
        break;
      }
    }
  }
  if (assignEnd <= openBrace) {
    return text;
  }

  const earlyStmtRe = /var ([A-Za-z0-9_$]+)\s*=\s*Module\["\1"\]\s*=\s*makeInvalidEarlyAccess\("\1"\);/g;
  const beforeAssign = text.slice(0, assignStart);
  const afterAssign = text.slice(assignEnd);
  const earlyVars = new Set();
  let match;
  while ((match = earlyStmtRe.exec(beforeAssign)) !== null) {
    earlyVars.add(match[1]);
  }
  earlyStmtRe.lastIndex = 0;
  while ((match = earlyStmtRe.exec(afterAssign)) !== null) {
    earlyVars.add(match[1]);
  }
  if (earlyVars.size < 100) {
    return text;
  }

  const strippedOutside = beforeAssign.replace(earlyStmtRe, " ") + "\n" + afterAssign.replace(earlyStmtRe, " ");
  const usedLocals = new Set();
  const identRe = /\b([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  while ((match = identRe.exec(strippedOutside)) !== null) {
    if (earlyVars.has(match[1])) {
      usedLocals.add(match[1]);
    }
  }

  const filterEarlyDeclarations = segment => segment.replace(earlyStmtRe, (full, varName) => (
    usedLocals.has(varName) ? full : ""
  ));

  const assignBody = text.slice(openBrace + 1, assignEnd - 1);
  const rawStatements = assignBody.split(";");
  const keptStatements = [];
  const stdAssertRe = /^assert\(typeof wasmExports\["([A-Za-z0-9_$]+)"\]\s*!=\s*"undefined",\s*"missing Wasm export: \1"\)$/;
  const stdWrapperRe = /^([A-Za-z0-9_$]+)\s*=\s*Module\["\1"\]\s*=\s*createExportWrapper\("([A-Za-z0-9_$]+)",\s*\d+\)$/;
  const stdGlobalValRe = /^([A-Za-z0-9_$]+)\s*=\s*Module\["\1"\]\s*=\s*wasmExports\["([A-Za-z0-9_$]+)"\]\.value$/;

  for (const rawStmt of rawStatements) {
    const stmt = rawStmt.trim();
    if (!stmt) {
      continue;
    }
    const assertMatch = stmt.match(stdAssertRe);
    if (assertMatch && !usedLocals.has("_" + assertMatch[1])) {
      continue;
    }
    const wrapperMatch = stmt.match(stdWrapperRe);
    if (wrapperMatch && wrapperMatch[1] === "_" + wrapperMatch[2] && !usedLocals.has(wrapperMatch[1])) {
      continue;
    }
    const globalMatch = stmt.match(stdGlobalValRe);
    if (globalMatch && globalMatch[1] === "_" + globalMatch[2] && !usedLocals.has(globalMatch[1])) {
      continue;
    }
    keptStatements.push(stmt);
  }

  const compactHelper = [
    "function __godottsxAssignCompactWasmExports(wasmExports) {",
    "  var skipNames = { memory: 1 };",
    "  for (var expName in wasmExports) {",
    "    if (",
    "      !Object.prototype.hasOwnProperty.call(wasmExports, expName) ||",
    "      skipNames[expName] ||",
    "      (expName.indexOf(\"godottsx_\") !== 0 &&",
    "        expName.indexOf(\"godot_\") !== 0 &&",
    "        expName.indexOf(\"gdextension_\") !== 0)",
    "    ) {",
    "      continue;",
    "    }",
    "    var modKey = \"_\" + expName;",
    "    var existingDesc = Object.getOwnPropertyDescriptor(Module, modKey);",
    "    if (existingDesc && Object.prototype.hasOwnProperty.call(existingDesc, \"value\") && existingDesc.value !== undefined) {",
    "      continue;",
    "    }",
    "    var expVal = wasmExports[expName];",
    "    if (typeof expVal === \"function\") {",
    "      Module[modKey] = createExportWrapper(expName, expVal.length);",
    "    } else if (expVal && typeof expVal === \"object\" && \"value\" in expVal) {",
    "      Module[modKey] = expVal.value;",
    "    } else {",
    "      Module[modKey] = expVal;",
    "    }",
    "  }",
    "}",
  ].join("\n");

  const rebuiltAssign = `${compactHelper}\nfunction assignWasmExports(wasmExports){${keptStatements.join(";")};__godottsxAssignCompactWasmExports(wasmExports);}`;
  return `${filterEarlyDeclarations(beforeAssign)}${rebuiltAssign}${filterEarlyDeclarations(afterAssign)}`;
}

function patchGodotDlinkMemoryOptimization(source) {
  const text = String(source || "");
  if (text.includes("__godottsxDlinkMemoryOptimized")) {
    return text;
  }
  const updateTableMapPattern =
    /var updateTableMap=\(offset,count\)=>\{if\(functionsInTableMap\)\{for\(var i=offset;i<offset\+count;i\+\+\)\{var item=getWasmTableEntry\(i\);if\(item\)\{functionsInTableMap\.set\(item,i\)\}\}\}\};var functionsInTableMap;var getFunctionAddress=func=>\{if\(!functionsInTableMap\)\{functionsInTableMap=new WeakMap;updateTableMap\(0,wasmTable\.length\)\}return functionsInTableMap\.get\(func\)\|\|0\};/;
  const removeFunctionPattern =
    /var removeFunction=index=>\{functionsInTableMap\.delete\(getWasmTableEntry\(index\)\);setWasmTableEntry\(index,null\);freeTableIndexes\.push\(index\)\};/;
  const gotHandlerPattern =
    /var GOTHandler=\{get\(weakImports,symName\)\{var rtn=GOT\[symName\];if\(!rtn\)\{rtn=GOT\[symName\]=new WebAssembly\.Global\(\{value:"i32",mutable:true\},-1\)\}if\(!weakImports\.has\(symName\)\)\{rtn\.required=true\}return rtn\}\};/;
  const updateGotPattern =
    /var updateGOT=\(exports,replace\)=>\{/;

  if (
    !updateTableMapPattern.test(text) ||
    !gotHandlerPattern.test(text) ||
    !updateGotPattern.test(text)
  ) {
    return text;
  }

  let patched = text.replace(
    updateTableMapPattern,
    "var __godottsxDlinkMemoryOptimized=1;var updateTableMap=(offset,count)=>{};var functionsInTableMap;var getFunctionAddress=func=>{if(!functionsInTableMap){functionsInTableMap=new WeakMap}return functionsInTableMap.get(func)||0};",
  );
  if (removeFunctionPattern.test(patched)) {
    patched = patched.replace(
      removeFunctionPattern,
      "var removeFunction=index=>{if(functionsInTableMap){functionsInTableMap.delete(getWasmTableEntry(index))}setWasmTableEntry(index,null);freeTableIndexes.push(index)};",
    );
  }
  patched = patched.replace(
    gotHandlerPattern,
    'var GOTHandler={get(weakImports,symName){var rtn=GOT[symName];if(!rtn){var initial=-1;if(typeof wasmTable==="object"&&wasmTable&&typeof wasmTable.grow==="function"){var sym=wasmImports[symName];if(sym&&!sym.stub){if(typeof sym=="function"){initial=addFunction(sym,sym.sig)}else if(typeof sym.value=="number"){initial=sym.value}}}rtn=GOT[symName]=new WebAssembly.Global({value:"i32",mutable:true},initial)}if(!weakImports.has(symName)){rtn.required=true}return rtn}};',
  );
  patched = patched.replace(
    updateGotPattern,
    'var updateGOT=(exports,replace)=>{if(!replace&&exports===wasmExports){for(var symName in GOT){if(Object.prototype.hasOwnProperty.call(exports,symName)&&!isInternalSym(symName)&&GOT[symName].value==-1){var value=exports[symName];if(typeof value=="function"){GOT[symName].value=addFunction(value)}else if(value&&typeof value.value=="number"){GOT[symName].value=value.value}}}return}',
  );
  return patched;
}

function patchGodotRuntimeAllocHotPaths(source) {
  let patched = String(source || "");
  if (patched.includes("__godottsxRuntimeAllocHotPathsPatched")) {
    return patched;
  }

  let didPatch = false;

  const clockPattern =
    /var nsec\s*=\s*Math\.round\(now\s*\*\s*1e3\s*\*\s*1e3\);\s*HEAP64\[ptime\s*>>\s*3\]\s*=\s*BigInt\(nsec\);\s*return 0;?\s*\}/;
  if (clockPattern.test(patched)) {
    patched = patched.replace(
      clockPattern,
      "var nsec=Math.round(now*1e6);var p32=ptime>>>2;HEAPU32[p32]=nsec>>>0;HEAPU32[p32+1]=Math.floor(nsec/4294967296)>>>0;return 0}",
    );
    didPatch = true;
  }

  const idHandlerPattern =
    /var IDHandler\s*=\s*\{\s*_last_id:\s*0,\s*_references:\s*\{\},\s*get:\s*function\s*\(p_id\)\s*\{\s*return IDHandler\._references\[p_id\];?\s*\},\s*add:\s*function\s*\(p_data\)\s*\{\s*const id\s*=\s*\+\+IDHandler\._last_id;\s*IDHandler\._references\[id\]\s*=\s*p_data;\s*return id;?\s*\},\s*remove:\s*function\s*\(p_id\)\s*\{\s*delete IDHandler\._references\[p_id\];?\s*\}\s*\};/;
  if (idHandlerPattern.test(patched)) {
    patched = patched.replace(
      idHandlerPattern,
      "var IDHandler={_last_id:0,_references:new Map(),get:function(p_id){return IDHandler._references.get(p_id)},add:function(p_data){const id=++IDHandler._last_id;IDHandler._references.set(id,p_data);return id},remove:function(p_id){IDHandler._references.delete(p_id)}};",
    );
    didPatch = true;
  }

  const myProxyPattern =
    /MyProxy:\s*function\s*\(val\)\s*\{\s*const id\s*=\s*IDHandler\.add\(this\);\s*GodotJSWrapper\.proxies\.set\(val,\s*id\);\s*let refs\s*=\s*1;\s*this\.ref\s*=\s*function\s*\(\)\s*\{\s*refs\+\+;?\s*\};\s*this\.unref\s*=\s*function\s*\(\)\s*\{\s*refs--;\s*if\s*\(refs\s*===\s*0\)\s*\{\s*IDHandler\.remove\(id\);\s*GodotJSWrapper\.proxies\.delete\(val\);?\s*\}\s*\};\s*this\.get_val\s*=\s*function\s*\(\)\s*\{\s*return val;?\s*\};\s*this\.get_id\s*=\s*function\s*\(\)\s*\{\s*return id;?\s*\};?\s*\}/;
  const wrapperEndPattern =
    /(isBuffer:\s*function\s*\(obj\)\s*\{\s*return obj instanceof ArrayBuffer\s*\|\|\s*ArrayBuffer\.isView\(obj\);?\s*\}\s*\};)/;
  if (myProxyPattern.test(patched) && wrapperEndPattern.test(patched)) {
    patched = patched.replace(
      myProxyPattern,
      'MyProxy:function(val){const id=IDHandler.add(this);GodotJSWrapper.proxies.set(val,id);this._id=id;this._val=val;this._refs=(typeof window!=="undefined"&&(val===window||val===window.__godottsxReceiveGodotEvent))||(typeof globalThis!=="undefined"&&(val===globalThis||val===globalThis.__godottsxReceiveGodotEvent))?2:1}',
    );
    patched = patched.replace(
      wrapperEndPattern,
      "$1GodotJSWrapper.MyProxy.prototype={ref:function(){this._refs++},unref:function(){this._refs--;if(this._refs===0){IDHandler.remove(this._id);GodotJSWrapper.proxies.delete(this._val)}},get_val:function(){return this._val},get_id:function(){return this._id}};",
    );
    didPatch = true;
  }

  const interfaceGetPattern =
    /function _godot_js_wrapper_interface_get\(p_name\)\s*\{\s*const name\s*=\s*GodotRuntime\.parseString\(p_name\);\s*if\s*\(typeof window\[name\]\s*!==\s*"undefined"\)\s*\{\s*return GodotJSWrapper\.get_proxied\(window\[name\]\);?\s*\}\s*return 0;?\s*\}/;
  if (interfaceGetPattern.test(patched)) {
    patched = patched.replace(
      interfaceGetPattern,
      'function _godot_js_wrapper_interface_get(p_name){if(HEAPU8[p_name]===119&&HEAPU8[p_name+1]===105&&HEAPU8[p_name+2]===110&&HEAPU8[p_name+3]===100&&HEAPU8[p_name+4]===111&&HEAPU8[p_name+5]===119&&HEAPU8[p_name+6]===0&&typeof window!=="undefined"){return GodotJSWrapper.get_proxied(window)}const name=GodotRuntime.parseString(p_name);if(typeof window[name]!=="undefined"){return GodotJSWrapper.get_proxied(window[name])}return 0}',
    );
    didPatch = true;
  }

  const objectCallHeaderPattern =
    /function _godot_js_wrapper_object_call\(p_id,\s*p_method,\s*p_args,\s*p_argc,\s*p_convert_callback,\s*p_exchange,\s*p_lock,\s*p_free_lock_callback\)\s*\{\s*const obj\s*=\s*GodotJSWrapper\.get_proxied_value\(p_id\);\s*if\s*\(obj\s*===\s*undefined\)\s*\{\s*return\s*-1;?\s*\}/;
  if (objectCallHeaderPattern.test(patched)) {
    const fastCallHelpers = [
      'var __GTSX_RECV_METHOD_BYTES=new Uint8Array([95,95,103,111,100,111,116,116,115,120,82,101,99,101,105,118,101,71,111,100,111,116,69,118,101,110,116,0]);',
      'var __GTSX_PHYS_TYPE_BYTES=new Uint8Array([34,116,121,112,101,34,58,34,103,111,100,111,116,46,98,101,104,97,118,105,111,117,114,46,112,104,121,115,105,99,115,95,117,112,100,97,116,101,34]);',
      'var __GTSX_UPD_TYPE_BYTES=new Uint8Array([34,116,121,112,101,34,58,34,103,111,100,111,116,46,98,101,104,97,118,105,111,117,114,46,117,112,100,97,116,101,34]);',
      'function __godottsxCstrEquals(ptr,bytes){for(var i=0;i<bytes.length;i++){if(HEAPU8[ptr+i]!==bytes[i])return false}return true}',
      'function __godottsxCstrContains(ptr,bytes){var n=bytes.length;if(n===0)return true;var first=bytes[0];for(var p=ptr;;p++){var b=HEAPU8[p];if(b===0)return false;if(b===first){var ok=true;for(var j=1;j<n;j++){var nb=HEAPU8[p+j];if(nb!==bytes[j]){if(nb===0)return false;ok=false;break}}if(ok)return true}}}',
    ].join("");
    const fastCallPrelude = [
      'function _godot_js_wrapper_object_call(p_id,p_method,p_args,p_argc,p_convert_callback,p_exchange,p_lock,p_free_lock_callback){',
      'const obj=GodotJSWrapper.get_proxied_value(p_id);',
      'if(obj===undefined){return-1}',
      'if(p_argc===1&&typeof obj.__godottsxReceiveGodotEvent==="function"&&__godottsxCstrEquals(p_method,__GTSX_RECV_METHOD_BYTES)){',
      'const convert=GodotRuntime.get_func(p_convert_callback);',
      'const freeLock=GodotRuntime.get_func(p_free_lock_callback);',
      'const type=convert(p_args,0,p_exchange,p_lock);',
      'const lock=GodotRuntime.getHeapValue(p_lock,"*");',
      'if(type===4){',
      'const cstrPtr=GodotRuntime.getHeapValue(p_exchange,"*");',
      'const diagActive=Boolean(obj.__godottsxRuntimeLogEndpoint||obj.__godottsxRuntimeLogSession);',
      'if(!diagActive){',
      'if(typeof obj.__godottsxCanSkipPhysicsUpdate==="function"&&obj.__godottsxCanSkipPhysicsUpdate()&&__godottsxCstrContains(cstrPtr,__GTSX_PHYS_TYPE_BYTES)){',
      'if(lock)freeLock(p_lock,type);',
      'return 0;',
      '}',
      'const fastMeta=obj.__godottsxFastUpdateMeta;',
      'if(fastMeta&&fastMeta.handleBytes&&typeof fastMeta.dispatch==="function"&&__godottsxCstrContains(cstrPtr,__GTSX_UPD_TYPE_BYTES)&&__godottsxCstrContains(cstrPtr,fastMeta.handleBytes)){',
      'if(lock)freeLock(p_lock,type);',
      'fastMeta.dispatch();',
      'return 0;',
      '}',
      '}',
      '}',
      'const arg0=GodotJSWrapper.variant2js(type,p_exchange);',
      'if(lock)freeLock(p_lock,type);',
      'try{return GodotJSWrapper.js2variant(obj.__godottsxReceiveGodotEvent(arg0),p_exchange)}catch(e){GodotRuntime.error("Error calling method __godottsxReceiveGodotEvent on:",obj,"error:",e);return-1}',
      '}',
    ].join("");
    patched = patched.replace(objectCallHeaderPattern, `${fastCallHelpers}${fastCallPrelude}`);
    didPatch = true;
  }

  const objectGetHeaderPattern =
    /function _godot_js_wrapper_object_get\(p_id,\s*p_exchange,\s*p_prop\)\s*\{\s*const obj\s*=\s*GodotJSWrapper\.get_proxied_value\(p_id\);\s*if\s*\(obj\s*===\s*undefined\)\s*\{\s*return 0;?\s*\}\s*if\s*\(p_prop\)\s*\{\s*const prop\s*=\s*GodotRuntime\.parseString\(p_prop\);/;
  if (objectGetHeaderPattern.test(patched)) {
    patched = patched.replace(
      objectGetHeaderPattern,
      'function _godot_js_wrapper_object_get(p_id,p_exchange,p_prop){const obj=GodotJSWrapper.get_proxied_value(p_id);if(obj===undefined){return 0}if(p_prop){if(typeof __godottsxCstrEquals==="function"&&__godottsxCstrEquals(p_prop,__GTSX_RECV_METHOD_BYTES)){return GodotJSWrapper.js2variant(obj.__godottsxReceiveGodotEvent,p_exchange)}const prop=GodotRuntime.parseString(p_prop);',
    );
    didPatch = true;
  }

  if (!didPatch) {
    return patched;
  }
  return `var __godottsxRuntimeAllocHotPathsPatched=1;\n${patched}`;
}

function patchGodotDylibLoadDiagnostics(source) {
  if (source.includes("godot-dylib-load-started")) {
    return source;
  }
  const pattern =
    'var loadDylibs=async()=>{if(!dynamicLibraries.length){reportUndefinedSymbols();return}addRunDependency("loadDylibs");for(var lib of dynamicLibraries){await loadDynamicLibrary(lib,{loadAsync:true,global:true,nodelete:true,allowUndefined:true})}reportUndefinedSymbols();removeRunDependency("loadDylibs")};';
  const replacement =
    'var loadDylibs=async()=>{if(!dynamicLibraries.length){__godottsxEmitGodotDylibLoadEvent("info","godot-dylib-load-empty",{});reportUndefinedSymbols();return}addRunDependency("loadDylibs");var lib="";try{__godottsxEmitGodotDylibLoadEvent("info","godot-dylib-load-list",{libraries:dynamicLibraries.slice?dynamicLibraries.slice():dynamicLibraries});for(lib of dynamicLibraries){await __godottsxYieldToHostEventLoop(16);__godottsxEmitGodotDylibLoadEvent("info","godot-dylib-load-started",{library:lib});await loadDynamicLibrary(lib,{loadAsync:true,global:true,nodelete:true,allowUndefined:true});__godottsxAliasGodotLoadedDylib(LDSO,lib);__godottsxEmitGodotDylibLoadEvent("info","godot-dylib-load-passed",{library:lib});await __godottsxYieldToHostEventLoop(16)}await __godottsxPrewarmGodotWasmFunctionWrappers(GOT,resolveGlobalSymbol);await __godottsxYieldToHostEventLoop(16);reportUndefinedSymbols();__godottsxEmitGodotDylibLoadEvent("info","godot-dylib-load-all-passed",{count:dynamicLibraries.length})}catch(error){__godottsxEmitGodotDylibLoadEvent("error","godot-dylib-load-failed",{library:String(lib||""),name:error&&error.name?String(error.name):"",message:error&&error.message?String(error.message):String(error||""),stack:error&&error.stack?String(error.stack):""});throw error}finally{removeRunDependency("loadDylibs")}};';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dlink dynamic library diagnostics in index.js.");
  }
  return `${createGodotDylibLoadDiagnosticsPatch()}\n${patched}`;
}

function createGodotDylibLoadDiagnosticsPatch() {
  return `function __godottsxYieldToHostEventLoop(delayMs) {
  return new Promise(function yieldToHost(resolve) {
    if (typeof setTimeout === "function") {
      setTimeout(resolve, delayMs > 0 ? delayMs : 0);
      return;
    }
    resolve();
  });
}

function __godottsxEmitGodotDylibLoadEvent(level, source, detail) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog(level, source, detail || {});
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}

function __godottsxEmitGodotDlinkUndefinedSymbolFailure(symbol, signature, library, error) {
  __godottsxEmitGodotDylibLoadEvent("error", "godot-dlink-undefined-symbol-failed", {
    symbol: String(symbol || ""),
    signature: String(signature || ""),
    library: String(library || ""),
    name: error && error.name ? String(error.name) : "",
    message: error && error.message ? String(error.message) : String(error || ""),
    stack: error && error.stack ? String(error.stack) : ""
  });
}

function __godottsxIsGodotWasmTableSetTypeError(error) {
  if (error instanceof TypeError) {
    return true;
  }
  var name = error && error.name ? String(error.name) : "";
  var message = error && error.message ? String(error.message) : String(error || "");
  var tag = "";
  try {
    tag = Object.prototype.toString.call(error);
  } catch (tagError) {
    tag = "";
  }
  if (tag === "[object TypeError]") {
    return true;
  }
  return name === "TypeError" && (
    message.indexOf("WebAssembly.Table.set") >= 0 ||
    message.indexOf("Argument 1 must be null") >= 0 ||
    message.indexOf("compatible to 'this'") >= 0
  );
}

function __godottsxGetGodotWasmWrapperModuleCache() {
  var root = typeof globalThis !== "undefined" ? globalThis : null;
  if (!root) {
    return Object.create(null);
  }
  if (!root.__godottsxWasmFunctionWrapperModuleCache) {
    root.__godottsxWasmFunctionWrapperModuleCache = Object.create(null);
  }
  return root.__godottsxWasmFunctionWrapperModuleCache;
}

function __godottsxGetOrCompileGodotWasmFunctionWrapperModule(sig, bytes) {
  var filePath = __godottsxResolveGodotWasmFunctionWrapperPath(sig,bytes);
  if (!filePath) {
    return { filePath: "", fileModule: null };
  }
  var cache = __godottsxGetGodotWasmWrapperModuleCache();
  if (cache[filePath]) {
    return { filePath: filePath, fileModule: cache[filePath] };
  }
  var wasmApi = typeof WXWebAssembly !== "undefined" && WXWebAssembly
    ? WXWebAssembly
    : (typeof WebAssembly !== "undefined" ? WebAssembly : null);
  if (!wasmApi || typeof wasmApi.Module !== "function" || typeof wasmApi.Instance !== "function") {
    return { filePath: filePath, fileModule: null };
  }
  var fileModule = new wasmApi.Module(filePath);
  cache[filePath] = fileModule;
  __godottsxEmitGodotDylibLoadEvent("info", "godot-wasm-function-wrapper-package-path-loaded", {
    signature: String(sig || ""),
    path: filePath
  });
  return { filePath: filePath, fileModule: fileModule };
}

async function __godottsxPrewarmGodotWasmFunctionWrappers(gotObj, resolveGlobalSymbolFn) {
  var root = typeof globalThis !== "undefined" ? globalThis : null;
  var pathMode = Boolean(
    root && (
      root.__godottsxWasmModuleBytesUnsupported === true ||
      (typeof WebAssembly !== "undefined" && WebAssembly && WebAssembly.__godottsxPathBasedInstantiate === true)
    )
  );
  if (!pathMode || !gotObj || typeof resolveGlobalSymbolFn !== "function") {
    return;
  }
  var entries = Object.entries(gotObj);
  var cache = __godottsxGetGodotWasmWrapperModuleCache();
  var queuedPaths = Object.create(null);
  var toCompile = [];
  for (var i = 0; i < entries.length; i += 1) {
    var entry = entries[i][1];
    if (!entry || entry.value !== -1) {
      continue;
    }
    var resolved = resolveGlobalSymbolFn(entries[i][0], true);
    var value = resolved && resolved.sym;
    if (typeof value !== "function" || !value.sig) {
      continue;
    }
    var filePath = __godottsxResolveGodotWasmFunctionWrapperPath(value.sig, null);
    if (!filePath || cache[filePath] || queuedPaths[filePath]) {
      continue;
    }
    queuedPaths[filePath] = true;
    toCompile.push({ sig: value.sig, filePath: filePath });
  }
  var batchSize = 6;
  for (var index = 0; index < toCompile.length; index += 1) {
    var item = toCompile[index];
    try {
      __godottsxGetOrCompileGodotWasmFunctionWrapperModule(item.sig, null);
    } catch (error) {
      // Fall back to reportUndefinedSymbols() so exact symbol error context is preserved.
    }
    if ((index + 1) % batchSize === 0 && index + 1 < toCompile.length) {
      await __godottsxYieldToHostEventLoop(0);
    }
  }
}

function __godottsxConvertJsFunctionToWasm(func, sig, bytes) {
  var root = typeof globalThis !== "undefined" ? globalThis : null;
  var skipBytesCompile = Boolean(
    root && (
      root.__godottsxWasmModuleBytesUnsupported === true ||
      (typeof WebAssembly !== "undefined" && WebAssembly && WebAssembly.__godottsxPathBasedInstantiate === true)
    )
  );
  var lastBytesError = null;
  if (!skipBytesCompile) {
    try {
      var module = new WebAssembly.Module(bytes);
      var instance = new WebAssembly.Instance(module, { e: { f: func } });
      return instance.exports["f"];
    } catch (error) {
      if (!__godottsxIsWechatWasmModuleBytesUnsupported(error)) {
        throw error;
      }
      if (root) {
        root.__godottsxWasmModuleBytesUnsupported = true;
      }
      lastBytesError = error;
    }
  }
  var filePath = __godottsxResolveGodotWasmFunctionWrapperPath(sig,bytes);
  if (!filePath) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-package-path-unavailable", {
      signature: String(sig || ""),
      name: lastBytesError && lastBytesError.name ? String(lastBytesError.name) : "",
      message: lastBytesError && lastBytesError.message ? String(lastBytesError.message) : String(lastBytesError || "")
    });
    throw lastBytesError || new Error("Unable to resolve Godot wasm function wrapper path for signature: " + String(sig || ""));
  }
  var wasmApi = typeof WXWebAssembly !== "undefined" && WXWebAssembly
    ? WXWebAssembly
    : (typeof WebAssembly !== "undefined" ? WebAssembly : null);
  if (!wasmApi || typeof wasmApi.Module !== "function" || typeof wasmApi.Instance !== "function") {
    throw lastBytesError || new Error("WXWebAssembly.Module/Instance is unavailable.");
  }
  try {
    var compiled = __godottsxGetOrCompileGodotWasmFunctionWrapperModule(sig, bytes);
    var fileModule = compiled && compiled.fileModule ? compiled.fileModule : new wasmApi.Module(filePath);
    var fileInstance = new wasmApi.Instance(fileModule, { e: { f: func } });
    return fileInstance.exports["f"];
  } catch (fileError) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-package-path-failed", {
      signature: String(sig || ""),
      path: filePath,
      name: fileError && fileError.name ? String(fileError.name) : "",
      message: fileError && fileError.message ? String(fileError.message) : String(fileError || ""),
      stack: fileError && fileError.stack ? String(fileError.stack) : ""
    });
    throw fileError;
  }
}

function __godottsxIsWechatWasmModuleBytesUnsupported(error) {
  var message = error && error.message ? String(error.message) : String(error || "");
  return (
    message.indexOf("WXWebAssembly.Module") >= 0 &&
    message.indexOf("only support file type .wasm or .wasm.br") >= 0
  );
}

function __godottsxResolveGodotWasmFunctionWrapperPath(sig, bytes) {
  var signature = __godottsxSanitizeWasmFunctionSignature(sig);
  var root = typeof globalThis !== "undefined" ? globalThis : this;
  try {
    var registry = root && root.__godottsxGodotWasmFunctionWrappers ? root.__godottsxGodotWasmFunctionWrappers : null;
    var registeredPath = registry && (registry[String(sig || "")] || registry[signature]);
    if (registeredPath) {
      return String(registeredPath);
    }
  } catch (registryError) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-registry-read-failed", {
      signature: String(sig || ""),
      name: registryError && registryError.name ? String(registryError.name) : "",
      message: registryError && registryError.message ? String(registryError.message) : String(registryError || "")
    });
  }
  return "godot/godottsx-wasm-function-wrappers/jsfunc-" + signature + ".wasm";
}

function __godottsxSanitizeWasmFunctionSignature(sig) {
  var value = String(sig || "unknown").replace(/[^A-Za-z0-9_.$-]/g, "_");
  return value || "unknown";
}

function __godottsxAliasGodotLoadedDylib(ldso, library) {
  try {
    if (!ldso || !ldso.loadedLibsByName || !library) {
      return;
    }
    var sourceName = String(library).replace(/\\\\/g, "/");
    var dso = ldso.loadedLibsByName[sourceName] || ldso.loadedLibsByName[String(library)];
    if (!dso || dso.exports === "loading") {
      return;
    }
    var aliases = [];
    var slash = sourceName.lastIndexOf("/");
    if (slash >= 0 && slash + 1 < sourceName.length) {
      aliases.push(sourceName.slice(slash + 1));
    }
    if (sourceName.indexOf("godot/") === 0) {
      aliases.push(sourceName.slice("godot/".length));
    }
    for (var index = 0; index < aliases.length; index += 1) {
      var alias = aliases[index];
      if (alias && !ldso.loadedLibsByName[alias]) {
        ldso.loadedLibsByName[alias] = dso;
        __godottsxEmitGodotDylibLoadEvent("info", "godot-dylib-name-alias-installed", {
          library: sourceName,
          alias: alias
        });
      }
    }
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-name-alias-install-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __godottsxResolveGodotDylibName(library, dynamicLibraries, ldso) {
  try {
    var requested = String(library || "").replace(/\\\\/g, "/");
    if (!requested || requested.indexOf("/") >= 0) {
      return requested;
    }
    var loaded = ldso && ldso.loadedLibsByName ? ldso.loadedLibsByName[requested] : null;
    if (loaded) {
      return requested;
    }
    var libraries = Array.isArray(dynamicLibraries) ? dynamicLibraries : [];
    for (var index = 0; index < libraries.length; index += 1) {
      var candidate = String(libraries[index] || "").replace(/\\\\/g, "/");
      if (!candidate) {
        continue;
      }
      var slash = candidate.lastIndexOf("/");
      var basename = slash >= 0 ? candidate.slice(slash + 1) : candidate;
      if (basename !== requested) {
        continue;
      }
      var candidateDso = ldso && ldso.loadedLibsByName ? ldso.loadedLibsByName[candidate] : null;
      if (candidateDso && candidateDso.exports !== "loading" && !ldso.loadedLibsByName[requested]) {
        ldso.loadedLibsByName[requested] = candidateDso;
        __godottsxEmitGodotDylibLoadEvent("info", "godot-dylib-name-alias-installed", {
          library: candidate,
          alias: requested
        });
      }
      __godottsxEmitGodotDylibLoadEvent("info", "godot-dylib-name-resolved", {
        requested: requested,
        resolved: candidate
      });
      return candidate;
    }
    return requested;
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-name-resolution-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
    return String(library || "");
  }
}`;
}

function patchGodotRunDependencyDiagnostics(source) {
  if (source.includes("__godottsxEmitGodotRunDependencyEvent")) {
    return source;
  }
  const pattern =
    'if(ABORT){clearInterval(runDependencyWatcher);runDependencyWatcher=null;return}var shown=false;for(var dep in runDependencyTracking){if(!shown){shown=true;err("still waiting on run dependencies:")}err(`dependency: ${dep}`)}if(shown){err("(end of list)")}';
  const replacement =
    'if(ABORT){clearInterval(runDependencyWatcher);runDependencyWatcher=null;return}var godottsxRunDependencies=Object.keys(runDependencyTracking);if(godottsxRunDependencies.length){__godottsxEmitGodotRunDependencyEvent("info","godot-run-dependency-waiting",{dependencies:godottsxRunDependencies})}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot run dependency diagnostics in index.js.");
  }
  return `${createGodotRunDependencyDiagnosticsPatch()}\n${patched}`;
}

function createGodotRunDependencyDiagnosticsPatch() {
  return `function __godottsxEmitGodotRunDependencyEvent(level, source, detail) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog(level, source, detail || {});
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}
`;
}

function patchGodotWasmTableSetTypeErrorDetection(source) {
  if (source.includes("__godottsxIsGodotWasmTableSetTypeError(err)")) {
    return source;
  }
  const pattern =
    'if(!(err instanceof TypeError)){throw err}assert(typeof sig!="undefined","Missing signature argument to addFunction: "+func);';
  const replacement =
    'if(!__godottsxIsGodotWasmTableSetTypeError(err)){throw err}assert(typeof sig!="undefined","Missing signature argument to addFunction: "+func);';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot wasm table TypeError detection in index.js.");
  }
  return patched;
}

function patchGodotConvertJsFunctionToWasmPathFallback(source) {
  if (source.includes("__godottsxConvertJsFunctionToWasm(func,sig,bytes)")) {
    return source;
  }
  const pattern =
    'var convertJsFunctionToWasm=(func,sig)=>{var bytes=Uint8Array.of(0,97,115,109,1,0,0,0,1,...uleb128EncodeWithLen([1,96,...generateTypePack(sig.slice(1)),...generateTypePack(sig[0]==="v"?"":sig[0])]),2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0);var module=new WebAssembly.Module(bytes);var instance=new WebAssembly.Instance(module,{e:{f:func}});var wrappedFunc=instance.exports["f"];return wrappedFunc};';
  const replacement =
    'var convertJsFunctionToWasm=(func,sig)=>{var bytes=Uint8Array.of(0,97,115,109,1,0,0,0,1,...uleb128EncodeWithLen([1,96,...generateTypePack(sig.slice(1)),...generateTypePack(sig[0]==="v"?"":sig[0])]),2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0);return __godottsxConvertJsFunctionToWasm(func,sig,bytes)};';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot convertJsFunctionToWasm path fallback in index.js.");
  }
  return patched;
}

function patchGodotDlinkUndefinedSymbolDiagnostics(source) {
  if (source.includes("__godottsxEmitGodotDlinkUndefinedSymbolFailure(symName,value&&value.sig")) {
    return source;
  }
  const pattern =
    'if(typeof value=="function"){entry.value=addFunction(value,value.sig)}else if(typeof value=="number"){entry.value=value}';
  const replacement =
    'if(typeof value=="function"){try{entry.value=addFunction(value,value.sig)}catch(godottsxError){__godottsxEmitGodotDlinkUndefinedSymbolFailure(symName,value&&value.sig,dynamicLibraries&&dynamicLibraries.length?dynamicLibraries.join(","):"",godottsxError);throw godottsxError}}else if(typeof value=="number"){entry.value=value}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dlink undefined symbol diagnostics in index.js.");
  }
  return patched;
}

function patchGodotDylibNameResolution(source) {
  if (source.includes("__godottsxResolveGodotDylibName(libName,dynamicLibraries,LDSO)")) {
    return source;
  }
  const pattern =
    "function loadDynamicLibrary(libName,flags={global:true,nodelete:true},localScope,handle){var dso=LDSO.loadedLibsByName[libName];";
  const replacement =
    "function loadDynamicLibrary(libName,flags={global:true,nodelete:true},localScope,handle){libName=__godottsxResolveGodotDylibName(libName,dynamicLibraries,LDSO);var dso=LDSO.loadedLibsByName[libName];";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library name resolution in index.js.");
  }
  return patched;
}

function patchGodotDylibPendingLoadCoalescing(source) {
  if (source.includes("__godottsxGetGodotDylibPendingLoad(libName)")) {
    return source;
  }
  const duplicateLoadPattern =
    "var dso=LDSO.loadedLibsByName[libName];if(dso){assert(dso.exports!==\"loading\",`Attempt to load '${libName}' twice before the first load completed`);";
  const duplicateLoadReplacement =
    "var dso=LDSO.loadedLibsByName[libName];if(dso&&dso.exports===\"loading\"){var godottsxPendingLoad=__godottsxGetGodotDylibPendingLoad(libName);if(godottsxPendingLoad){__godottsxEmitGodotDylibLoadEvent(\"info\",\"godot-dylib-load-coalesced\",{library:String(libName||\"\"),async:!!flags.loadAsync});if(flags.loadAsync){return godottsxPendingLoad.then(()=>{__godottsxAttachGodotPendingDylibHandle(LDSO,libName,handle);return true})}godottsxPendingLoad.then(()=>{__godottsxAttachGodotPendingDylibHandle(LDSO,libName,handle)},()=>{});return true}}if(dso){assert(dso.exports!==\"loading\",`Attempt to load '${libName}' twice before the first load completed`);";
  let patched = source.replace(duplicateLoadPattern, duplicateLoadReplacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library pending-load coalescing guard in index.js.");
  }

  const asyncLoadPattern =
    "if(flags.loadAsync){return getExports().then(exports=>{moduleLoaded(exports);return true})}moduleLoaded(getExports());return true";
  const asyncLoadReplacement =
    "if(flags.loadAsync){var godottsxPendingLoad=getExports().then(exports=>{moduleLoaded(exports);__godottsxAliasGodotLoadedDylib(LDSO,libName);return true});__godottsxRememberGodotDylibPendingLoad(libName,godottsxPendingLoad);return godottsxPendingLoad.then(value=>{__godottsxForgetGodotDylibPendingLoad(libName);return value},error=>{__godottsxForgetGodotDylibPendingLoad(libName);throw error})}moduleLoaded(getExports());__godottsxAliasGodotLoadedDylib(LDSO,libName);return true";
  patched = patched.replace(asyncLoadPattern, asyncLoadReplacement);
  if (patched === source || !patched.includes("__godottsxRememberGodotDylibPendingLoad(libName,godottsxPendingLoad)")) {
    throw new Error("Unable to patch Godot dynamic library async pending-load tracking in index.js.");
  }

  if (!patched.includes("var __godottsxGodotDylibPendingLoads")) {
    patched = `${createGodotDylibPendingLoadPatch()}\n${patched}`;
  }
  return patched;
}

function patchGodotDylibExportRegistry(source) {
  if (source.includes("__godottsxRegisterGodotDynamicLibraryExports(Module,libName,exports)")) {
    return source;
  }
  const pattern = "function moduleLoaded(exports){if(dso.global){mergeLibSymbols(exports,libName)}";
  const replacement = "function moduleLoaded(exports){__godottsxRegisterGodotDynamicLibraryExports(Module,libName,exports);if(dso.global){mergeLibSymbols(exports,libName)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library export registry in index.js.");
  }
  return `${createGodotDylibExportRegistryPatch()}\n${patched}`;
}

function createGodotDylibExportRegistryPatch() {
  return `function __godottsxRegisterGodotDynamicLibraryExports(module, library, exports) {
  if (!module || !exports || typeof exports !== "object") {
    throw new Error("Godot dynamic library exports are unavailable.");
  }
  var registry = module.__godottsxDynamicLibraryExports;
  if (!registry || typeof registry !== "object") {
    registry = Object.create ? Object.create(null) : {};
    module.__godottsxDynamicLibraryExports = registry;
  }
  var normalized = String(library || "").replace(/\\\\/g, "/");
  if (!normalized) {
    throw new Error("Godot dynamic library path is empty.");
  }
  registry[normalized] = exports;
  var slash = normalized.lastIndexOf("/");
  if (slash >= 0) {
    registry[normalized.slice(slash + 1)] = exports;
  }
}`;
}

function createGodotDylibPendingLoadPatch() {
  return `var __godottsxGodotDylibPendingLoads = Object.create ? Object.create(null) : {};

function __godottsxNormalizeGodotDylibPendingLoadName(library) {
  return String(library || "").replace(/\\\\/g, "/");
}

function __godottsxRememberGodotDylibPendingLoad(library, promise) {
  try {
    var name = __godottsxNormalizeGodotDylibPendingLoadName(library);
    if (!name || !promise || typeof promise.then !== "function") {
      return;
    }
    __godottsxGodotDylibPendingLoads[name] = promise;
    __godottsxEmitGodotDylibLoadEvent("info", "godot-dylib-pending-load-registered", {
      library: name
    });
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-register-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __godottsxGetGodotDylibPendingLoad(library) {
  try {
    var name = __godottsxNormalizeGodotDylibPendingLoadName(library);
    return name ? __godottsxGodotDylibPendingLoads[name] || null : null;
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-lookup-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
    return null;
  }
}

function __godottsxForgetGodotDylibPendingLoad(library) {
  try {
    var name = __godottsxNormalizeGodotDylibPendingLoadName(library);
    if (name) {
      delete __godottsxGodotDylibPendingLoads[name];
    }
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-forget-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __godottsxAttachGodotPendingDylibHandle(ldso, library, handle) {
  try {
    if (!ldso || !ldso.loadedLibsByName || handle === undefined) {
      return;
    }
    var name = __godottsxNormalizeGodotDylibPendingLoadName(library);
    var dso = ldso.loadedLibsByName[name];
    if (dso && dso.exports !== "loading") {
      ldso.loadedLibsByHandle[handle] = dso;
    }
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-handle-attach-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function patchGodotWasmEhTags(source) {
  if (source.includes("__godottsxInstallGodotWasmEhTags") && source.includes("godottsxLoadDylibsPromise")) {
    return source;
  }
  const oldPatchedPattern =
    "assignWasmExports(wasmExports);__godottsxInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__godottsxInstallGodotWasmEhTags(wasmImports);LDSO.init();loadDylibs();updateMemoryViews();";
  const oldPatchedReplacement =
    "assignWasmExports(wasmExports);__godottsxInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__godottsxInstallGodotWasmEhTags(wasmImports);LDSO.init();var godottsxLoadDylibsPromise=loadDylibs();updateMemoryViews();if(godottsxLoadDylibsPromise&&typeof godottsxLoadDylibsPromise.then===\"function\"){return godottsxLoadDylibsPromise.then(()=>wasmExports)}";
  if (source.includes("__godottsxInstallGodotWasmEhTags")) {
    const upgraded = source.replace(oldPatchedPattern, oldPatchedReplacement);
    if (upgraded === source) {
      throw new Error("Unable to upgrade Godot WebAssembly side-module startup wait in index.js.");
    }
    return upgraded;
  }
  const pattern = "assignWasmExports(wasmExports);updateGOT(origExports);LDSO.init();loadDylibs();updateMemoryViews();";
  const replacement =
    "assignWasmExports(wasmExports);__godottsxInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__godottsxInstallGodotWasmEhTags(wasmImports);LDSO.init();var godottsxLoadDylibsPromise=loadDylibs();updateMemoryViews();if(godottsxLoadDylibsPromise&&typeof godottsxLoadDylibsPromise.then===\"function\"){return godottsxLoadDylibsPromise.then(()=>wasmExports)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebAssembly EH tag imports in index.js.");
  }
  return `${createGodotDlinkAbiAliasesPatch()}\n${createGodotWasmEhTagsPatch()}\n${patched}`;
}

function createGodotDlinkAbiAliasesPatch() {
  return `function __godottsxInstallGodotDlinkAbiAliases(wasmImports, mainExports) {
  try {
    if (!wasmImports || !mainExports) {
      return;
    }
    if (!wasmImports.__wasm_longjmp && typeof mainExports.emscripten_longjmp === "function") {
      wasmImports.__wasm_longjmp = mainExports.emscripten_longjmp;
      __godottsxEmitGodotDylibLoadEvent("info", "godot-dlink-abi-alias-installed", {
        symbol: "__wasm_longjmp",
        target: "emscripten_longjmp"
      });
    }
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-dlink-abi-alias-install-failed", {
      symbol: "__wasm_longjmp",
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function createGodotWasmEhTagsPatch() {
  return `function __godottsxInstallGodotWasmEhTags(wasmImports) {
  try {
    if (!wasmImports || wasmImports.__c_longjmp) {
      return;
    }
    if (typeof WebAssembly === "undefined" || typeof WebAssembly.Tag !== "function") {
      __godottsxEmitGodotDylibLoadEvent("warn", "godot-wasm-eh-tag-unavailable", {
        symbol: "__c_longjmp",
        reason: "missing-WebAssembly.Tag"
      });
      return;
    }
    wasmImports.__c_longjmp = new WebAssembly.Tag({ parameters: ["i32"], results: [] });
    __godottsxEmitGodotDylibLoadEvent("info", "godot-wasm-eh-tag-installed", {
      symbol: "__c_longjmp",
      parameters: ["i32"]
    });
  } catch (error) {
    __godottsxEmitGodotDylibLoadEvent("error", "godot-wasm-eh-tag-install-failed", {
      symbol: "__c_longjmp",
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function createGodotEngineCompatPatch() {
  return `function __godottsxInstallGodotEngineCompat(root, GodotFactory) {
  "use strict";
  if (!root || (typeof root.Engine === "function" && root.Engine.__godottsxGodotEngineCompat === true)) {
    return;
  }
  if (typeof GodotFactory !== "function") {
    emit("error", "godot-engine-compat-install-failed", { reason: "missing-godot-factory" });
    return;
  }

  function __godottsxPublishGodotModule(module) {
    var sharedRoot = getGameGlobal() || root;
    sharedRoot.__godottsxGodotModule = module;
    if (root !== sharedRoot) {
      root.__godottsxGodotModule = module;
    }
    return sharedRoot;
  }

  function GodotEngineCompat(config) {
    this.config = config && typeof config === "object" ? config : {};
    this.module = null;
    this.startPromise = null;
  }

  GodotEngineCompat.getMissingFeatures = function getMissingFeatures() {
    return [];
  };
  GodotEngineCompat.__godottsxGodotEngineCompat = true;

  GodotEngineCompat.prototype.installServiceWorker = function installServiceWorker() {
    return Promise.resolve();
  };

  GodotEngineCompat.prototype.startGame = function startGame(options) {
    if (this.startPromise) {
      return this.startPromise;
    }
    var config = this.config || {};
    var startOptions = options && typeof options === "object" ? options : {};
    var moduleArg = createModuleArg(config, startOptions);
    var mainArgs = createMainArgs(config);
    var self = this;
    emit("info", "godot-engine-compat-start", {
      executable: String(config.executable || ""),
      mainPack: String(config.mainPack || ""),
      hasCanvas: Boolean(moduleArg.canvas),
      canvasId: moduleArg.canvas && moduleArg.canvas.id ? String(moduleArg.canvas.id) : "",
      dynamicLibraries: moduleArg.dynamicLibraries || []
    });
    var yieldToHost = function yieldToHost(delayMs) {
      return new Promise(function waitTick(resolve) {
        if (typeof setTimeout === "function") {
          setTimeout(resolve, delayMs > 0 ? delayMs : 0);
          return;
        }
        resolve();
      });
    };
    this.startPromise = Promise.resolve()
      .then(function instantiateGodotModule() {
        return GodotFactory(moduleArg);
      })
      .then(function yieldAfterFactory(module) {
        return yieldToHost(16).then(function returnModule() {
          return module;
        });
      })
      .then(function preloadMainPack(module) {
        self.module = module;
        __godottsxPublishGodotModule(module);
        return __godottsxInitGodotModule(module, moduleArg, config, startOptions)
          .then(function yieldAfterInitModule() {
            return yieldToHost(16);
          })
          .then(function preloadGodotMainPack() {
            return __godottsxPreloadGodotMainPack(module, config, startOptions);
          })
          .then(function yieldBeforeMain() {
            return yieldToHost(16);
          })
          .then(function runMain() {
          if (!module || typeof module.callMain !== "function") {
            throw new Error("Godot module does not expose callMain().");
          }
          module.callMain(mainArgs);
          emit("info", "godot-engine-compat-main-called", {
            args: mainArgs,
            mainPack: String(config.mainPack || "")
          });
          return module;
        });
      });
    return this.startPromise;
  };

  root.Engine = GodotEngineCompat;
  emit("info", "godot-engine-compat-installed", {
    factory: "Godot",
    engine: "Engine",
    api: "startGame"
  });

  function createModuleArg(config, startOptions) {
    var executable = normalizePackagePath(config.executable || "godot/index").replace(/\\.js$/i, "");
    var canvas = resolveGodotCanvas(config, startOptions);
    var dynamicLibraries = normalizeDynamicLibraries(config, executable);
    return {
      canvas: canvas,
      thisProgram: executable,
      arguments: createMainArgs(config),
      noInitialRun: true,
      dynamicLibraries: dynamicLibraries,
      locateFile: function locateGodotFile(fileName, prefix) {
        return resolveGodotAssetPath(fileName, executable, config, prefix);
      },
      print: typeof config.onPrint === "function"
        ? config.onPrint
        : function print(message) {
            emit("info", "godot-print", { message: String(message || "") });
          },
      printErr: typeof config.onPrintError === "function"
        ? config.onPrintError
        : function printErr(message) {
            emit("error", "godot-print-error", { message: String(message || "") });
          },
      setStatus: typeof startOptions.onProgress === "function"
        ? function setStatus(status) {
            emit("info", "godot-engine-status", { status: String(status || "") });
          }
        : undefined
    };
  }

  function __godottsxInitGodotModule(module, moduleArg, config, startOptions) {
    if (!module) {
      throw new Error("Godot module is unavailable after factory initialization.");
    }
    var runtimeConfig = createRuntimeConfig(moduleArg, config, startOptions);
    if (typeof module.initConfig !== "function") {
      throw new Error("Godot module does not expose initConfig().");
    }
    module.initConfig(runtimeConfig);
    emit("info", "godot-engine-compat-config-initialized", {
      canvasId: runtimeConfig.canvas && runtimeConfig.canvas.id ? String(runtimeConfig.canvas.id) : "",
      canvasResizePolicy: runtimeConfig.canvasResizePolicy,
      focusCanvas: !!runtimeConfig.focusCanvas
    });
    var persistentPaths = Array.isArray(config.persistentPaths) ? config.persistentPaths.slice() : [];
    if (typeof module.initFS !== "function") {
      emit("warn", "godot-engine-compat-fs-init-skipped", {
        reason: "missing-initFS",
        persistentPaths: persistentPaths
      });
      return Promise.resolve(module);
    }
    return Promise.resolve(module.initFS(persistentPaths)).then(function onGodotFsInitialized() {
      emit("info", "godot-engine-compat-fs-initialized", {
        persistentPaths: persistentPaths
      });
      return module;
    });
  }

  function createRuntimeConfig(moduleArg, config, startOptions) {
    return {
      canvas: moduleArg.canvas,
      canvasResizePolicy: typeof config.canvasResizePolicy === "number" ? config.canvasResizePolicy : 2,
      locale: config.locale || startOptions.locale || "en",
      virtualKeyboard: !!config.virtualKeyboard,
      persistentDrops: !!config.persistentDrops,
      godotPoolSize: typeof config.godotPoolSize === "number" ? config.godotPoolSize : 4,
      onExecute: typeof config.onExecute === "function" ? config.onExecute : null,
      onExit: typeof config.onExit === "function" ? config.onExit : null,
      focusCanvas: !!config.focusCanvas
    };
  }

  function resolveGodotCanvas(config, startOptions) {
    var gameGlobal = getGameGlobal();
    var canvas =
      config.canvas ||
      startOptions.canvas ||
      root.__godottsxGodotCanvas ||
      (gameGlobal && gameGlobal.__godottsxGodotCanvas) ||
      root.canvas ||
      null;
    if (!canvas && typeof root.__godottsxCreateCanvas === "function") {
      canvas = root.__godottsxCreateCanvas("godot-canvas");
    }
    if (!canvas && gameGlobal && typeof gameGlobal.__godottsxCreateCanvas === "function") {
      canvas = gameGlobal.__godottsxCreateCanvas("godot-canvas");
    }
    if (!canvas) {
      emit("error", "godot-engine-compat-canvas-missing", {
        rootCanvasFactory: typeof root.__godottsxCreateCanvas,
        gameGlobalCanvasFactory: gameGlobal ? typeof gameGlobal.__godottsxCreateCanvas : "missing"
      });
      throw new Error("Godot canvas is unavailable for mini-game startup.");
    }
    if (!canvas.id) {
      canvas.id = "godot-canvas";
    }
    if (!canvas.style) {
      canvas.style = {};
    }
    if (typeof canvas.focus !== "function") {
      canvas.focus = function focus() {};
    }
    if (typeof canvas.blur !== "function") {
      canvas.blur = function blur() {};
    }
    if (typeof canvas.getBoundingClientRect !== "function") {
      canvas.getBoundingClientRect = function getBoundingClientRect() {
        var dpr = Number(root.devicePixelRatio) || 1;
        var w = Number(canvas.clientWidth) || Number(root.innerWidth) || (Number(canvas.width) > 0 ? Number(canvas.width) / dpr : 960);
        var h = Number(canvas.clientHeight) || Number(root.innerHeight) || (Number(canvas.height) > 0 ? Number(canvas.height) / dpr : 600);
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: w,
          bottom: h,
          width: w,
          height: h
        };
      };
    }
    root.__godottsxGodotCanvas = canvas;
    if (gameGlobal) {
      gameGlobal.__godottsxGodotCanvas = canvas;
    }
    return canvas;
  }

  function getGameGlobal() {
    var platformGlobal = typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object" ? GameGlobal : null;
    if (platformGlobal) {
      return platformGlobal;
    }
    return root.GameGlobal && typeof root.GameGlobal === "object" ? root.GameGlobal : null;
  }

  function createMainArgs(config) {
    var args = Array.isArray(config.args) ? config.args.slice() : [];
    var mainPack = normalizePackagePath(config.mainPack || "godot/index.pck");
    if (mainPack && !args.some(function hasMainPackArg(value) { return String(value) === "--main-pack"; })) {
      args.unshift(mainPack);
      args.unshift("--main-pack");
    }
    return args;
  }

  function normalizeDynamicLibraries(config, executable) {
    if (
      config && (
        config.staticSingleWasm === true ||
        (config.hasSideWasm === false && Array.isArray(config.dynamicLibraries) && config.dynamicLibraries.length === 0)
      )
    ) {
      return [];
    }
    var libs = [executable + ".side.wasm"];
    if (Array.isArray(config.dynamicLibraries)) {
      libs = libs.concat(config.dynamicLibraries);
    } else if (Array.isArray(config.gdextensionLibs)) {
      libs = libs.concat(config.gdextensionLibs);
    } else {
      libs.push("godottsx_runtime.wasm");
    }
    var baseDir = dirname(executable);
    var seen = {};
    return libs
      .map(function normalizeLib(lib) {
        var value = normalizePackagePath(lib);
        if (!value) {
          return "";
        }
        return value.indexOf("/") >= 0 ? value : joinPath(baseDir, value);
      })
      .filter(function keepUnique(value) {
        if (!value || seen[value]) {
          return false;
        }
        seen[value] = true;
        return true;
      });
  }

  function resolveGodotAssetPath(fileName, executable, config, prefix) {
    var normalizedFile = normalizePackagePath(fileName);
    var baseDir = dirname(executable);
    if (/\\.wasm$/i.test(normalizedFile)) {
      if (
        normalizedFile === "godot.web.template_release.wasm32.nothreads.dlink.wasm" ||
        normalizedFile === "godot.web.template_release.wasm32.nothreads.wasm"
      ) {
        return executable + ".wasm";
      }
      if (normalizedFile.indexOf("/") < 0) {
        return joinPath(baseDir, normalizedFile);
      }
    }
    if (/\\.pck$/i.test(normalizedFile)) {
      return normalizePackagePath(config.mainPack || joinPath(baseDir, normalizedFile));
    }
    if (normalizedFile.indexOf("/") >= 0) {
      return normalizedFile;
    }
    return normalizePackagePath(String(prefix || "")) + normalizedFile;
  }

  function emit(level, source, detail) {
    try {
      if (typeof root.__godottsxEmitRuntimeLog === "function") {
        root.__godottsxEmitRuntimeLog(level, source, detail || {});
      }
    } catch (error) {
      // Runtime diagnostics must stay best-effort.
    }
  }
}
__godottsxInstallGodotEngineCompat(typeof globalThis !== "undefined" ? globalThis : this, typeof Godot === "function" ? Godot : null);

function __godottsxPreloadGodotMainPack(module, config, options) {
  var root = typeof globalThis !== "undefined" ? globalThis : this;
  var mainPack = normalizePackagePath(config && config.mainPack ? config.mainPack : "godot/index.pck");
  if (!mainPack) {
    return Promise.resolve(module);
  }
  return fetch(mainPack)
    .then(function readMainPack(response) {
      if (!response || response.ok === false) {
        throw new Error("Failed to fetch Godot main pack: " + mainPack);
      }
      return response.arrayBuffer();
    })
    .then(function createMainPackFile(buffer) {
      var bytes = new Uint8Array(buffer);
      var fsPath = "/" + mainPack.replace(/^\\/+/, "");
      if (typeof module.copyToFS === "function") {
        module.copyToFS(fsPath, buffer);
      } else {
        createFsDataFile(module, fsPath, bytes);
      }
      if (options && typeof options.onProgress === "function") {
        options.onProgress(bytes.byteLength, bytes.byteLength);
      }
      emit(root, "info", "godot-main-pack-preloaded", {
        path: mainPack,
        fsPath: fsPath,
        bytes: bytes.byteLength
      });
      return module;
    });

  function emit(root, level, source, detail) {
    try {
      if (root && typeof root.__godottsxEmitRuntimeLog === "function") {
        root.__godottsxEmitRuntimeLog(level, source, detail || {});
      }
    } catch (error) {
      // Runtime diagnostics must stay best-effort.
    }
  }
}

function createFsDataFile(module, fsPath, bytes) {
  if (!module || !module.FS || typeof module.FS_createDataFile !== "function") {
    throw new Error("Godot module filesystem API is unavailable.");
  }
  var parent = dirname(fsPath);
  var name = basename(fsPath);
  ensureFsDirectory(module.FS, parent);
  try {
    module.FS.unlink(fsPath);
  } catch (error) {
    // The file may not exist on first startup.
  }
  module.FS_createDataFile(parent, name, bytes, true, true, true);
}

function ensureFsDirectory(FS, dir) {
  var normalized = normalizePackagePath(dir);
  if (!normalized || normalized === "/") {
    return;
  }
  var parts = normalized.replace(/^\\/+/, "").split("/").filter(Boolean);
  var current = "";
  for (var index = 0; index < parts.length; index += 1) {
    current += "/" + parts[index];
    try {
      FS.mkdir(current);
    } catch (error) {
      // Directory already exists or the runtime created it.
    }
  }
}

function normalizePackagePath(value) {
  return String(value || "").replace(/\\\\/g, "/").replace(/^\\.\\//, "").replace(/\\/+/g, "/");
}

function dirname(value) {
  var normalized = normalizePackagePath(value);
  var index = normalized.lastIndexOf("/");
  if (index <= 0) {
    return index === 0 ? "/" : "";
  }
  return normalized.slice(0, index);
}

function basename(value) {
  var normalized = normalizePackagePath(value);
  var index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

function joinPath(left, right) {
  var normalizedLeft = normalizePackagePath(left).replace(/\\/+$/, "");
  var normalizedRight = normalizePackagePath(right).replace(/^\\/+/, "");
  return normalizedLeft ? normalizedLeft + "/" + normalizedRight : normalizedRight;
}`;
}

function patchGodotEmscriptenStreamingProbe(source) {
  if (source.includes("__godottsxCanUseEmscriptenInstantiateStreaming")) {
    return source;
  }
  const pattern =
    /async function instantiateAsync\(binary,binaryFile,imports\)\{if\(!binary\)\{try\{var response=fetch\(binaryFile,\{credentials:"same-origin"\}\);var instantiationResult=await WebAssembly\.instantiateStreaming\(response,imports\);return instantiationResult\}catch\(reason\)\{err\(`wasm streaming compile failed: \$\{reason\}`\);err\("falling back to ArrayBuffer instantiation"\)\}\}return instantiateArrayBuffer\(binaryFile,imports\)\}/;
  const replacement =
    "async function instantiateAsync(binary,binaryFile,imports){if(!binary&&__godottsxCanUseEmscriptenInstantiateStreaming()){try{var response=fetch(binaryFile,{credentials:\"same-origin\"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err(\"falling back to ArrayBuffer instantiation\")}}return instantiateArrayBuffer(binaryFile,imports)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot Emscripten instantiateStreaming probe in index.js.");
  }
  return `${createGodotEmscriptenStreamingProbePatch()}\n${patched}`;
}

function createGodotEmscriptenStreamingProbePatch() {
  return `function __godottsxCanUseEmscriptenInstantiateStreaming() {
  try {
    return typeof WebAssembly !== "undefined" && typeof WebAssembly.instantiateStreaming === "function";
  } catch (error) {
    return false;
  }
}`;
}

function patchGodotPreloaderStreamErrors(source) {
  if (source.includes("__godottsxReportGodotPreloaderStreamError")) {
    return source;
  }
  const pattern = createLegacyGodotPreloaderStreamPattern();
  const replacement = `onloadprogress(reader, controller).then(function () {
\t\t\t\t\tcontroller.close();
\t\t\t\t}).catch(function (error) {
\t\t\t\t\t__godottsxReportGodotPreloaderStreamError(error);
\t\t\t\t\ttry {
\t\t\t\t\t\tcontroller.error(error);
\t\t\t\t\t} catch (controllerError) {
\t\t\t\t\t\t// The stream may already be closed by the time the host reports an abort.
\t\t\t\t\t}
\t\t\t\t});`;
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    return source;
  }
  return `${createGodotPreloaderStreamErrorPatch()}\n${patched}`;
}

function createLegacyGodotPreloaderStreamPattern() {
  return /onloadprogress\(reader, controller\)\.then\(function \(\) \{\s*controller\.close\(\);\s*\}\);/m;
}

function hasLegacyGodotPreloaderStream(source) {
  return createLegacyGodotPreloaderStreamPattern().test(String(source || ""));
}

function createGodotPreloaderStreamErrorPatch() {
  return `function __godottsxReportGodotPreloaderStreamError(error) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("warn", "godot-preloader-stream-error", {
        name: error && error.name ? String(error.name) : "",
        message: error && error.message ? String(error.message) : String(error || "")
      });
    }
  } catch (logError) {
    // Preloader diagnostics must stay best-effort.
  }
}`;
}

function patchGodotWindowIconSet(source) {
  if (source.includes("godot-window-icon-skipped")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_window_icon_set\(p_ptr,p_len\)\{let link=document\.getElementById\("-gd-engine-icon"\);const old_icon=GodotDisplay\.window_icon;if\(p_ptr\)\{if\(link===null\)\{link=document\.createElement\("link"\);link\.rel="icon";link\.id="-gd-engine-icon";document\.head\.appendChild\(link\)\}const png=new Blob\(\[GodotRuntime\.heapSlice\(HEAPU8,p_ptr,p_len\)\],\{type:"image\/png"\}\);GodotDisplay\.window_icon=URL\.createObjectURL\(png\);link\.href=GodotDisplay\.window_icon\}else\{if\(link\)\{link\.remove\(\)\}GodotDisplay\.window_icon=null\}if\(old_icon\)\{URL\.revokeObjectURL\(old_icon\)\}\}/;
  const replacement =
    'function _godot_js_display_window_icon_set(p_ptr,p_len){try{if(typeof globalThis!=="undefined"&&typeof globalThis.__godottsxEmitRuntimeLog==="function"){globalThis.__godottsxEmitRuntimeLog("info","godot-window-icon-skipped",{reason:"wechat-minigame",bytes:p_len||0})}}catch(error){}}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot window icon setter in index.js.");
  }
  return patched;
}

function patchGodotAudioWorklet(source) {
  if (source.includes("__godottsxGodotAudioPositionWorkletDisabled")) {
    return source;
  }
  const workletProbePatched = source.replace(
    /function _godot_audio_has_worklet\(\)\{return GodotAudio\.ctx&&GodotAudio\.ctx\.audioWorklet\?1:0\}/,
    "function _godot_audio_has_worklet(){return __godottsxGodotAudioWorkletDisabled()}",
  );
  const workletCreatePatched = workletProbePatched.replace(
    /function _godot_audio_worklet_create\(channels\)\{try\{GodotAudioWorklet\.create\(channels\)\}catch\(e\)\{GodotRuntime\.error\("Error starting AudioDriverWorklet",e\);return 1\}return 0\}/,
    'function _godot_audio_worklet_create(channels){__godottsxGodotAudioWorkletDisabled();return 1}',
  );
  const workletPosPatched = workletCreatePatched.replace(
    /GodotAudio\.audioPositionWorkletPromise=ctx\.audioWorklet\.addModule\(path\);/,
    "GodotAudio.audioPositionWorkletPromise=__godottsxGodotAudioPositionWorkletDisabled(path);",
  );
  if (workletProbePatched === source || workletCreatePatched === workletProbePatched || workletPosPatched === workletCreatePatched) {
    throw new Error("Unable to patch Godot AudioWorklet usage in index.js.");
  }
  const patched = workletPosPatched
    .replace(
      "GodotAudioScript.script=GodotAudio.ctx.createScriptProcessor(buffer_length,2,channel_count);",
      'if(typeof wx!=="undefined"||typeof tt!=="undefined"){GodotAudioScript.script={bufferSize:buffer_length||1024,connect:function(){},disconnect:function(){},__godottsxSilentMiniGameAudio:true};GodotAudio.driver=GodotAudioScript;return GodotAudioScript.script.bufferSize}GodotAudioScript.script=GodotAudio.ctx.createScriptProcessor(buffer_length,2,channel_count);',
    )
    .replace(
      "start:function(p_in_buf,p_in_size,p_out_buf,p_out_size,onprocess){",
      "start:function(p_in_buf,p_in_size,p_out_buf,p_out_size,onprocess){if(GodotAudioScript.script&&GodotAudioScript.script.__godottsxSilentMiniGameAudio){return}",
    )
    .replace(
      /return\s+ctx\.destination\.channelCount\b/,
      'return ctx&&ctx.destination&&typeof ctx.destination.channelCount==="number"?ctx.destination.channelCount:2',
    )
    .replace(
      /GodotRuntime\.setHeapValue\(p_mix_rate,\s*GodotAudio\.ctx\.sampleRate,\s*"i32"\)/,
      'GodotRuntime.setHeapValue(p_mix_rate,GodotAudio.ctx&&GodotAudio.ctx.sampleRate?GodotAudio.ctx.sampleRate:44100,"i32")',
    )
    .replace(
      /async\s+connectPositionWorklet\(start\)\{await\s+GodotAudio\.audioPositionWorkletPromise;if\(this\.isCanceled\)\{return\}this\._source\.connect\(this\.getPositionWorklet\(\)\);if\(start\)\{this\.start\(\)\}\}/,
      'async connectPositionWorklet(start){await GodotAudio.audioPositionWorkletPromise;if(this.isCanceled){return}if(typeof AudioWorkletNode!=="undefined"&&typeof wx==="undefined"&&typeof tt==="undefined"){this._source.connect(this.getPositionWorklet())}if(start){this.start()}}',
    )
    .replace(
      /getPlaybackPosition\(\)\{return\s+this\._playbackPosition\}/,
      'getPlaybackPosition(){if(this._positionWorklet==null&&this.isStarted&&!this.isPaused&&GodotAudio.ctx&&typeof GodotAudio.ctx.currentTime==="number"){return Math.max(0,GodotAudio.ctx.currentTime-this._sourceStartTime)+this.offset}return this._playbackPosition}',
    );
  return `${createGodotAudioWorkletPatch()}\n${patched}`;
}

function patchGodotWebGLProbe(source) {
  if (source.includes("__godottsxGodotHasWebGL")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_has_webgl\(p_version\)\{if\(p_version!==1&&p_version!==2\)\{return false\}try\{return!!document\.createElement\("canvas"\)\.getContext\(p_version===2\?"webgl2":"webgl"\)\}catch\(e\)\{\}return false\}/;
  const replacement = "function _godot_js_display_has_webgl(p_version){return __godottsxGodotHasWebGL(p_version)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL availability probe in index.js.");
  }
  return `${createGodotWebGLProbePatch()}\n${patched}`;
}

function createGodotWebGLProbePatch() {
  return `function __godottsxGodotHasWebGL(version) {
  const contextType = version === 2 ? "webgl2" : version === 1 ? "webgl" : "";
  let supported = false;
  let errorMessage = "";
  let canvasId = "";
  if (contextType) {
    try {
      const root = typeof globalThis !== "undefined" ? globalThis : {};
      const canvas =
        root.wx && typeof root.wx.createOffscreenCanvas === "function"
          ? root.wx.createOffscreenCanvas({ type: "webgl" })
          : root.wx && typeof root.wx.createCanvas === "function"
            ? root.wx.createCanvas()
            : root.tt && typeof root.tt.createCanvas === "function"
              ? root.tt.createCanvas()
              : root.document && typeof root.document.createElement === "function"
                ? root.document.createElement("canvas")
                : root.canvas;
      canvasId = canvas && canvas.id ? String(canvas.id) : "";
      supported = Boolean(canvas && typeof canvas.getContext === "function" && canvas.getContext(contextType));
    } catch (error) {
      errorMessage = error && error.message ? String(error.message) : String(error || "");
      supported = false;
    }
  }
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxWebGLProbeLogCount = (globalThis.__godottsxWebGLProbeLogCount || 0) + 1;
      globalThis.__godottsxEmitRuntimeLog("info", "godot-webgl-probe-forced", {
        version,
        contextType,
        supported,
        canvasId,
        error: errorMessage,
        count: globalThis.__godottsxWebGLProbeLogCount
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return supported;
}`;
}

function patchGodotWebGLDirectScreenCanvas(source) {
  if (source.includes("__godottsxPrepareGodotWebGLContextAttributes")) {
    return source;
  }
  const originalPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/;
  const originalReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__godottsxPrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
  const diagnosticPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}__godottsxGodotRenderDiag\("webgl\.create_context\.request",\{target:target,majorVersion:contextAttributes\.majorVersion,alpha:contextAttributes\.alpha,depth:contextAttributes\.depth,stencil:contextAttributes\.stencil,antialias:contextAttributes\.antialias,preserveDrawingBuffer:contextAttributes\.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes\.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes\.renderViaOffscreenBackBuffer\}\);var canvas=findCanvasEventTarget\(target\);/;
  const diagnosticReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__godottsxGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});__godottsxPrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
  let patched = source.replace(diagnosticPattern, diagnosticReplacement);
  if (patched === source) {
    patched = source.replace(originalPattern, originalReplacement);
  }
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL screen-canvas context attributes in index.js.");
  }
  return `${createGodotWebGLDirectScreenCanvasPatch()}\n${patched}`;
}

function createGodotWebGLDirectScreenCanvasPatch() {
  return `function __godottsxPrepareGodotWebGLContextAttributes(contextAttributes) {
  try {
    if (!contextAttributes || typeof wx === "undefined") {
      return contextAttributes;
    }
    const requestedExplicitSwap = !!contextAttributes.explicitSwapControl;
    const requestedOffscreenBackBuffer = !!contextAttributes.renderViaOffscreenBackBuffer;
    if (!requestedExplicitSwap && !requestedOffscreenBackBuffer) {
      return contextAttributes;
    }
    contextAttributes.explicitSwapControl = false;
    contextAttributes.renderViaOffscreenBackBuffer = false;
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("info", "godot-webgl-direct-screen-canvas", {
        reason: "wechat-minigame-screen-canvas",
        requestedExplicitSwap,
        requestedOffscreenBackBuffer,
        explicitSwapControl: !!contextAttributes.explicitSwapControl,
        renderViaOffscreenBackBuffer: !!contextAttributes.renderViaOffscreenBackBuffer,
        preserveDrawingBuffer: !!contextAttributes.preserveDrawingBuffer
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return contextAttributes;
}`;
}

function patchGodotWebGLProgramLinkDiagnostics(source) {
  if (source.includes("__godottsxReportProgramLinkStatus")) {
    return source;
  }
  const shaderSourcePattern =
    /var _emscripten_glShaderSource=\(shader,count,string,length\)=>\{var source=GL\.getSource\(shader,count,string,length\);GLctx\.shaderSource\(GL\.shaders\[shader\],source\)\}/;
  const shaderSourceReplacement =
    "var _emscripten_glShaderSource=(shader,count,string,length)=>{var source=GL.getSource(shader,count,string,length);source=__godottsxPatchGodotMiniGameShaderSource(source);__godottsxRememberShaderSource(GL.shaders[shader],shader,source);GLctx.shaderSource(GL.shaders[shader],source)}";
  const compileShaderPattern =
    /var _emscripten_glCompileShader=shader=>\{GLctx\.compileShader\(GL\.shaders\[shader\]\)\};/;
  const compileShaderReplacement =
    "var _emscripten_glCompileShader=shader=>{var godottsxShaderId=shader;var godottsxShader=GL.shaders[shader];GLctx.compileShader(godottsxShader);__godottsxReportShaderCompileStatus(GLctx,godottsxShader,godottsxShaderId)};";
  const linkProgramPattern =
    /var _emscripten_glLinkProgram=program=>\{program=GL\.programs\[program\];GLctx\.linkProgram\(program\);program\.uniformLocsById=0;program\.uniformSizeAndIdsByName=\{\}\}/;
  const linkProgramReplacement =
    "var _emscripten_glLinkProgram=program=>{var godottsxProgramId=program;program=GL.programs[program];GLctx.linkProgram(program);__godottsxReportProgramLinkStatus(GLctx,program,godottsxProgramId);program.uniformLocsById=0;program.uniformSizeAndIdsByName={}}";
  const shaderPatched = source.replace(shaderSourcePattern, shaderSourceReplacement);
  const compilePatched = shaderPatched.replace(compileShaderPattern, compileShaderReplacement);
  const patched = compilePatched.replace(linkProgramPattern, linkProgramReplacement);
  if (shaderPatched === source || compilePatched === shaderPatched || patched === compilePatched) {
    throw new Error("Unable to patch Godot WebGL program link diagnostics in index.js.");
  }
  return `${createGodotWebGLProgramLinkDiagnosticsPatch()}\n${patched}`;
}

function patchGodotMiniGameShaderSource(source) {
  const original = String(source || "");
  if (!isGodotMiniGameSceneShaderSource(original) && !isGodotMiniGameCanvasShaderSource(original)) {
    return original;
  }
  const limits = {
    MAX_LIGHT_DATA_STRUCTS: 1,
    MAX_FORWARD_LIGHTS: 1,
    MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS: 8,
    MAX_GLOBAL_SHADER_UNIFORMS: 8,
    MAX_LIGHTS: 1,
  };
  let patched = original;
  for (const [name, value] of Object.entries(limits)) {
    const pattern = new RegExp(`(#define\\s+${name}\\s+)(\\d+)`, "g");
    patched = patched.replace(pattern, (_match, prefix, rawCurrent) => {
      const current = Number(rawCurrent);
      const clamped = Number.isFinite(current) ? Math.min(current, value) : value;
      return `${prefix}${clamped}`;
    });
  }
  return patched;
}

function isGodotMiniGameCanvasShaderSource(source) {
  const text = String(source || "");
  return (
    text.includes("MAX_LIGHTS") ||
    text.includes("MAX_GLOBAL_SHADER_UNIFORMS")
  ) && (
    text.includes("CanvasData") ||
    text.includes("LightData") ||
    text.includes("light_array") ||
    text.includes("atlas_texture")
  );
}

function isGodotMiniGameSceneShaderSource(source) {
  const text = String(source || "");
  return (
    text.includes("MAX_LIGHT_DATA_STRUCTS") ||
    text.includes("MAX_FORWARD_LIGHTS") ||
    text.includes("MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS") ||
    text.includes("MAX_GLOBAL_SHADER_UNIFORMS")
  ) && (
    text.includes("SceneDataBlock") ||
    text.includes("DirectionalLights") ||
    text.includes("omni_lights") ||
    text.includes("spot_lights") ||
    text.includes("refprobe1_")
  );
}

function createGodotMiniGameShaderSourcePatch() {
  return `function __godottsxPatchGodotMiniGameShaderSource(source) {
  const original = String(source || "");
  if (!__godottsxIsGodotMiniGameSceneShaderSource(original) && !__godottsxIsGodotMiniGameCanvasShaderSource(original)) {
    return original;
  }
  const limits = {
    MAX_LIGHT_DATA_STRUCTS: 1,
    MAX_FORWARD_LIGHTS: 1,
    MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS: 8,
    MAX_GLOBAL_SHADER_UNIFORMS: 8,
    MAX_LIGHTS: 1
  };
  let patched = original;
  for (const name in limits) {
    const limitValue = limits[name];
    const pattern = new RegExp("(#define\\\\s+" + name + "\\\\s+)(\\\\d+)", "g");
    patched = patched.replace(pattern, function clampShaderDefine(_match, prefix, rawCurrent) {
      const current = Number(rawCurrent);
      const clamped = Number.isFinite(current) && current < limitValue ? current : limitValue;
      return prefix + clamped;
    });
  }
  try {
    const root = typeof globalThis !== "undefined" ? globalThis : null;
    if (
      patched !== original &&
      root &&
      !root.__godottsxShaderSourceProfileLogged &&
      typeof root.__godottsxEmitRuntimeLog === "function"
    ) {
      root.__godottsxShaderSourceProfileLogged = true;
      root.__godottsxEmitRuntimeLog("info", "godot-webgl-shader-source-profile-applied", {
        profile: "wechat-minigame-webgl-direct",
        limits
      });
    }
  } catch (error) {
    // Shader profile diagnostics must stay best-effort.
  }
  return patched;
}

function __godottsxIsGodotMiniGameCanvasShaderSource(source) {
  const text = String(source || "");
  return (
    text.indexOf("MAX_LIGHTS") >= 0 ||
    text.indexOf("MAX_GLOBAL_SHADER_UNIFORMS") >= 0
  ) && (
    text.indexOf("CanvasData") >= 0 ||
    text.indexOf("LightData") >= 0 ||
    text.indexOf("light_array") >= 0 ||
    text.indexOf("atlas_texture") >= 0
  );
}

function __godottsxIsGodotMiniGameSceneShaderSource(source) {
  const text = String(source || "");
  return (
    text.indexOf("MAX_LIGHT_DATA_STRUCTS") >= 0 ||
    text.indexOf("MAX_FORWARD_LIGHTS") >= 0 ||
    text.indexOf("MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS") >= 0 ||
    text.indexOf("MAX_GLOBAL_SHADER_UNIFORMS") >= 0
  ) && (
    text.indexOf("SceneDataBlock") >= 0 ||
    text.indexOf("DirectionalLights") >= 0 ||
    text.indexOf("omni_lights") >= 0 ||
    text.indexOf("spot_lights") >= 0 ||
    text.indexOf("refprobe1_") >= 0
  );
}`;
}

function createGodotWebGLProgramLinkDiagnosticsPatch() {
  return `${createGodotMiniGameShaderSourcePatch()}
function __godottsxRememberShaderSource(shader, shaderId, source) {
  try {
    const text = String(source || "");
    const root = typeof globalThis !== "undefined" ? globalThis : {};
    if (!root.__godottsxShaderSourceMap && typeof WeakMap === "function") {
      root.__godottsxShaderSourceMap = new WeakMap();
    }
    if (root.__godottsxShaderSourceMap && shader) {
      root.__godottsxShaderSourceMap.set(shader, text);
    }
    if (shader) {
      shader.__godottsxSource = text;
      shader.__godottsxShaderId = shaderId;
    }
  } catch (error) {
    // Shader source capture is diagnostic-only.
  }
}

function __godottsxForgetShaderSource(shader) {
  try {
    const root = typeof globalThis !== "undefined" ? globalThis : null;
    if (root && root.__godottsxShaderSourceMap && typeof root.__godottsxShaderSourceMap.delete === "function" && shader) {
      root.__godottsxShaderSourceMap.delete(shader);
    }
    if (shader && shader.__godottsxSource !== undefined) {
      delete shader.__godottsxSource;
    }
  } catch (error) {
    // Release must stay best-effort.
  }
}

function __godottsxInspectShaderCompileStatus(gl, shader, shaderId) {
  try {
    if (!gl || !shader || typeof gl.getShaderParameter !== "function") {
      return;
    }
    if (typeof gl.isShader === "function" && !gl.isShader(shader)) {
      __godottsxForgetShaderSource(shader);
      return;
    }
    const compiled = !!gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (compiled) {
      const root = typeof globalThis !== "undefined" ? globalThis : null;
      if (!(root && root.__godottsxRetainShaderSources === true)) {
        __godottsxForgetShaderSource(shader);
      }
      return;
    }
    const source = __godottsxReadRememberedShaderSource(shader);
    const detail = {
      shaderId,
      type: __godottsxReadShaderTypeName(gl, shader),
      infoLog: typeof gl.getShaderInfoLog === "function" ? String(gl.getShaderInfoLog(shader) || "") : "",
      sourceLength: source.length,
      uniformDeclarationCount: __godottsxExtractUniformDeclarations(source).length,
      uniformDeclarations: __godottsxExtractUniformDeclarations(source).slice(0, 80),
      sourceSnippets: __godottsxExtractShaderSourceSnippets(source)
    };
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("error", "godot-webgl-shader-compile-failed", detail);
    }
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
        globalThis.__godottsxEmitRuntimeLog("warn", "godot-webgl-shader-compile-diagnostic-failed", {
          shaderId,
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Diagnostics must not affect Godot runtime behavior.
    }
  }
}

function __godottsxReportShaderCompileStatus(gl, shader, shaderId) {
  try {
    if (!gl || !shader || typeof gl.getShaderParameter !== "function") {
      return;
    }
    const root = typeof globalThis !== "undefined" ? globalThis : null;
    if ((root && root.__godottsxSyncShaderDiagnostics === true) || typeof setTimeout !== "function") {
      __godottsxInspectShaderCompileStatus(gl, shader, shaderId);
      return;
    }
    setTimeout(function deferredShaderCompileCheck() {
      __godottsxInspectShaderCompileStatus(gl, shader, shaderId);
    }, 0);
  } catch (error) {
    // Shader diagnostics must remain non-fatal.
  }
}

function __godottsxInspectProgramLinkStatus(gl, program, programId) {
  try {
    if (!gl || !program || typeof gl.getProgramParameter !== "function") {
      return;
    }
    if (typeof gl.isProgram === "function" && !gl.isProgram(program)) {
      return;
    }
    const linked = !!gl.getProgramParameter(program, gl.LINK_STATUS);
    if (linked) {
      return;
    }
    const detail = {
      programId,
      infoLog: typeof gl.getProgramInfoLog === "function" ? String(gl.getProgramInfoLog(program) || "") : "",
      activeUniformCount: __godottsxReadProgramParameter(gl, program, gl.ACTIVE_UNIFORMS),
      activeAttribCount: __godottsxReadProgramParameter(gl, program, gl.ACTIVE_ATTRIBUTES),
      maxFragmentUniformVectors: __godottsxReadGlParameter(gl, gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: __godottsxReadGlParameter(gl, gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxTextureImageUnits: __godottsxReadGlParameter(gl, gl.MAX_TEXTURE_IMAGE_UNITS),
      uniformNames: __godottsxReadActiveUniformNames(gl, program),
      attachedShaders: __godottsxReadAttachedShaderDiagnostics(gl, program)
    };
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("error", "godot-webgl-program-link-failed", detail);
    }
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
        globalThis.__godottsxEmitRuntimeLog("warn", "godot-webgl-program-link-diagnostic-failed", {
          programId,
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Diagnostics must not affect Godot runtime behavior.
    }
  }
}

function __godottsxReportProgramLinkStatus(gl, program, programId) {
  try {
    if (!gl || !program || typeof gl.getProgramParameter !== "function") {
      return;
    }
    const root = typeof globalThis !== "undefined" ? globalThis : null;
    if ((root && root.__godottsxSyncShaderDiagnostics === true) || typeof setTimeout !== "function") {
      __godottsxInspectProgramLinkStatus(gl, program, programId);
      return;
    }
    setTimeout(function deferredProgramLinkCheck() {
      __godottsxInspectProgramLinkStatus(gl, program, programId);
    }, 0);
  } catch (error) {
    // Program link diagnostics must remain non-fatal.
  }
}

function __godottsxReadProgramParameter(gl, program, parameter) {
  try {
    if (parameter == null || typeof gl.getProgramParameter !== "function") {
      return null;
    }
    const value = gl.getProgramParameter(program, parameter);
    return Number.isFinite(Number(value)) ? Number(value) : null;
  } catch (error) {
    return null;
  }
}

function __godottsxReadGlParameter(gl, parameter) {
  try {
    if (parameter == null || typeof gl.getParameter !== "function") {
      return null;
    }
    const value = gl.getParameter(parameter);
    return Number.isFinite(Number(value)) ? Number(value) : null;
  } catch (error) {
    return null;
  }
}

function __godottsxReadActiveUniformNames(gl, program) {
  const count = __godottsxReadProgramParameter(gl, program, gl.ACTIVE_UNIFORMS);
  if (!count || typeof gl.getActiveUniform !== "function") {
    return [];
  }
  const names = [];
  for (let index = 0; index < Math.min(count, 96); index += 1) {
    try {
      const uniform = gl.getActiveUniform(program, index);
      if (uniform && uniform.name) {
        names.push(String(uniform.name));
      }
    } catch (error) {
      break;
    }
  }
  return names;
}

function __godottsxReadAttachedShaderDiagnostics(gl, program) {
  try {
    if (typeof gl.getAttachedShaders !== "function") {
      return [];
    }
    const attachedShaders = gl.getAttachedShaders(program) || [];
    return Array.prototype.slice.call(attachedShaders, 0, 4).map(function readShader(shader) {
      const source = __godottsxReadRememberedShaderSource(shader);
      return {
        shaderId: shader && shader.__godottsxShaderId != null ? shader.__godottsxShaderId : null,
        type: __godottsxReadShaderTypeName(gl, shader),
        sourceLength: source.length,
        uniformDeclarationCount: __godottsxExtractUniformDeclarations(source).length,
        uniformDeclarations: __godottsxExtractUniformDeclarations(source).slice(0, 80),
        sourceSnippets: __godottsxExtractShaderSourceSnippets(source)
      };
    });
  } catch (error) {
    return [];
  }
}

function __godottsxReadRememberedShaderSource(shader) {
  try {
    const root = typeof globalThis !== "undefined" ? globalThis : {};
    if (root.__godottsxShaderSourceMap && shader) {
      const source = root.__godottsxShaderSourceMap.get(shader);
      if (source) {
        return String(source);
      }
    }
    if (shader && shader.__godottsxSource) {
      return String(shader.__godottsxSource);
    }
  } catch (error) {
    // Keep diagnostics best-effort.
  }
  return "";
}

function __godottsxReadShaderTypeName(gl, shader) {
  try {
    const type = typeof gl.getShaderParameter === "function" ? gl.getShaderParameter(shader, gl.SHADER_TYPE) : null;
    if (type === gl.VERTEX_SHADER) {
      return "vertex";
    }
    if (type === gl.FRAGMENT_SHADER) {
      return "fragment";
    }
    return type == null ? "" : String(type);
  } catch (error) {
    return "";
  }
}

function __godottsxExtractUniformDeclarations(source) {
  const text = String(source || "");
  const matches = text.match(/uniform\\s+[^;]+;/g) || [];
  return matches.map(function trimUniform(declaration) {
    return declaration.replace(/\\s+/g, " ").slice(0, 180);
  });
}

function __godottsxExtractShaderSourceSnippets(source) {
  const text = String(source || "");
  const tokens = ["refprobe1", "radiance_map", "omni_lights", "directional_lights", "MAX_FORWARD_LIGHTS"];
  const snippets = {};
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const foundAt = text.indexOf(token);
    if (foundAt >= 0) {
      snippets[token] = text.slice(Math.max(0, foundAt - 700), Math.min(text.length, foundAt + 1300));
    }
  }
  return snippets;
}`;
}

function patchGodotRenderDiagnostics(source) {
  if (source.includes("__godottsxGodotRenderDiag")) {
    return source;
  }
  let patched = source.replace(
    /var _emscripten_set_main_loop=\(func,fps,simulateInfiniteLoop\)=>\{var iterFunc=getWasmTableEntry\(func\);setMainLoop\(iterFunc,fps,simulateInfiniteLoop\)\};/,
    'var _emscripten_set_main_loop=(func,fps,simulateInfiniteLoop)=>{__godottsxGodotRenderDiag("main-loop.set",{fps:fps,simulateInfiniteLoop:!!simulateInfiniteLoop});var iterFunc=getWasmTableEntry(func);setMainLoop(iterFunc,fps,simulateInfiniteLoop)};',
  );
  patched = patched.replace(
    /var _emscripten_webgl_do_commit_frame=\(\)=>\{/,
    'var _emscripten_webgl_do_commit_frame=()=>{if(!GL.__godottsxCommitDiagLogged||(typeof globalThis!=="undefined"&&(globalThis.__godottsxRuntimeLogEndpoint||globalThis.__godottsxRuntimeLogSession))){GL.__godottsxCommitDiagLogged=true;__godottsxGodotRenderDiag("webgl.commit_frame",{hasCurrent:!!(GL&&GL.currentContext),hasDefaultFbo:!!(GL&&GL.currentContext&&GL.currentContext.defaultFbo),explicitSwapControl:!!(GL&&GL.currentContext&&GL.currentContext.attributes&&GL.currentContext.attributes.explicitSwapControl)});}',
  );
  patched = patched.replace(
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/,
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__godottsxGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});var canvas=findCanvasEventTarget(target);',
  );
  patched = patched.replace(
    /var contextHandle=GL\.createContext\(canvas,contextAttributes\);return contextHandle\};/,
    'var contextHandle=GL.createContext(canvas,contextAttributes);__godottsxGodotRenderDiag("webgl.create_context.result",{handle:contextHandle,canvasId:canvas&&canvas.id?String(canvas.id):"",width:canvas&&canvas.width||0,height:canvas&&canvas.height||0,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});var glContext=GL&&typeof GL.getContext==="function"&&contextHandle?GL.getContext(contextHandle):null;__godottsxCollectWebGLCapabilities(glContext&&glContext.GLctx?glContext.GLctx:null,canvas,"webgl.create_context.result");return contextHandle};',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL render diagnostics in index.js.");
  }
  return `${createGodotRenderDiagnosticPatch()}\n${patched}`;
}

function createGodotRenderDiagnosticPatch() {
  return `function __godottsxGodotRenderDiag(source, detail) {
  try {
    if (typeof globalThis === "undefined" || typeof globalThis.__godottsxEmitRuntimeLog !== "function") {
      return;
    }
    globalThis.__godottsxGodotRenderDiagCounts = globalThis.__godottsxGodotRenderDiagCounts || {};
    const counts = globalThis.__godottsxGodotRenderDiagCounts;
    const key = String(source || "unknown");
    counts[key] = (counts[key] || 0) + 1;
    const count = counts[key];
    if (key !== "webgl.create_context.result" && count !== 1 && count % 60 !== 0) {
      return;
    }
    globalThis.__godottsxEmitRuntimeLog("info", "godot-render-diagnostic", {
      source: key,
      count,
      detail: detail || {}
    });
  } catch (error) {
    // Render diagnostics must not affect Godot runtime behavior.
  }
}

function __godottsxCollectWebGLCapabilities(gl, canvas, source) {
  try {
    if (!gl || typeof gl.getParameter !== "function") {
      __godottsxGodotRenderDiag(source || "webgl.capabilities", {
        contextType: "unavailable",
        reason: "missing-gl"
      });
      return;
    }
    const contextType =
      (typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext) ||
      typeof gl.renderbufferStorageMultisample === "function"
        ? "webgl2"
        : "webgl1";
    __godottsxGodotRenderDiag(source || "webgl.capabilities", {
      contextType,
      canvasId: canvas && canvas.id ? String(canvas.id) : "",
      width: canvas && canvas.width || 0,
      height: canvas && canvas.height || 0,
      maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxTextureImageUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxCombinedTextureImageUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      highpFragmentPrecision: __godottsxReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.HIGH_FLOAT),
      mediumpFragmentPrecision: __godottsxReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)
    });
  } catch (error) {
    __godottsxGodotRenderDiag("webgl.capabilities.failed", {
      message: error && error.message ? error.message : String(error)
    });
  }
}

function __godottsxReadShaderPrecision(gl, shaderType, precisionType) {
  try {
    const format = gl.getShaderPrecisionFormat(shaderType, precisionType);
    if (!format) {
      return null;
    }
    return {
      rangeMin: format.rangeMin,
      rangeMax: format.rangeMax,
      precision: format.precision
    };
  } catch (error) {
    return null;
  }
}`;
}

function patchGodotWebGLContextCreation(source) {
  if (source.includes("__godottsxCreateGodotWebGLContext")) {
    return source;
  }
  let patched = source.replace(
    /if\(!canvas\)\{return 0\}/,
    'if(!canvas){__godottsxGodotRenderDiag("webgl.create_context.missing_canvas",{target:target});return 0}',
  );
  patched = patched.replace(
    /var contextHandle=GL\.createContext\(canvas,contextAttributes\);__godottsxGodotRenderDiag\("webgl\.create_context\.result",\{handle:contextHandle,canvasId:canvas&&canvas\.id\?String\(canvas\.id\):"",width:canvas&&canvas\.width\|\|0,height:canvas&&canvas\.height\|\|0,explicitSwapControl:!!contextAttributes\.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes\.renderViaOffscreenBackBuffer\}\);/,
    'var contextHandle=__godottsxCreateGodotWebGLContext(GL,canvas,contextAttributes);__godottsxGodotRenderDiag("webgl.create_context.result",{handle:contextHandle,canvasId:canvas&&canvas.id?String(canvas.id):"",width:canvas&&canvas.width||0,height:canvas&&canvas.height||0,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL context creation in index.js.");
  }
  return `${createGodotWebGLContextCreationPatch()}\n${patched}`;
}

function createGodotWebGLContextCreationPatch() {
  return `function __godottsxCreateGodotWebGLContext(GL, canvas, contextAttributes) {
  try {
    __godottsxSanitizeGodotWebGLContextAttributes(contextAttributes);
    return GL.createContext(canvas, contextAttributes);
  } catch (error) {
    __godottsxGodotRenderDiag("webgl.create_context.failed", {
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || ""),
      canvasId: canvas && canvas.id ? String(canvas.id) : "",
      width: canvas && canvas.width || 0,
      height: canvas && canvas.height || 0,
      majorVersion: contextAttributes && contextAttributes.majorVersion || 0,
      keys: contextAttributes ? Object.keys(contextAttributes).sort() : []
    });
    return 0;
  }
}

function __godottsxSanitizeGodotWebGLContextAttributes(contextAttributes) {
  if (!contextAttributes) {
    return contextAttributes;
  }
  const root = typeof globalThis !== "undefined" ? globalThis : {};
  const isMiniGame = typeof root.wx !== "undefined" || typeof root.tt !== "undefined";
  if (!isMiniGame) {
    return contextAttributes;
  }
  contextAttributes.explicitSwapControl = false;
  contextAttributes.renderViaOffscreenBackBuffer = false;
  try {
    delete contextAttributes.proxyContextToMainThread;
    delete contextAttributes.minorVersion;
  } catch (error) {
    // Some host objects may reject deleting properties; boolean overrides above are enough.
  }
  __godottsxGodotRenderDiag("webgl.create_context.attributes_sanitized", {
    majorVersion: contextAttributes.majorVersion,
    explicitSwapControl: !!contextAttributes.explicitSwapControl,
    renderViaOffscreenBackBuffer: !!contextAttributes.renderViaOffscreenBackBuffer,
    preserveDrawingBuffer: !!contextAttributes.preserveDrawingBuffer,
    keys: Object.keys(contextAttributes).sort()
  });
  return contextAttributes;
}`;
}

function patchGodotWebGLCrossRealmCompat(source) {
  if (source.includes("__godottsxIsWebGLArrayLikeResult")) {
    return source;
  }
  const arrayResultPattern =
    "else if(result instanceof Float32Array||result instanceof Uint32Array||result instanceof Int32Array||result instanceof Array)";
  const arrayResultReplacement =
    "else if(__godottsxIsWebGLArrayLikeResult(result))";
  const fboAttachmentPattern =
    "if(result instanceof WebGLRenderbuffer||result instanceof WebGLTexture){result=result.name|0}";
  const fboAttachmentReplacement =
    "if(__godottsxIsWebGLNamedObjectResult(result)){result=result.name|0}";
  const indexedBufferPattern =
    "else if(result instanceof WebGLBuffer){ret=result.name|0}";
  const indexedBufferReplacement =
    "else if(__godottsxIsWebGLNamedObjectResult(result)){ret=result.name|0}";
  const msaaPattern =
    "var _emscripten_glRenderbufferStorageMultisample=(x0,x1,x2,x3,x4)=>GLctx.renderbufferStorageMultisample(x0,x1,x2,x3,x4);";
  const msaaReplacement =
    "var _emscripten_glRenderbufferStorageMultisample=(x0,x1,x2,x3,x4)=>__godottsxRenderbufferStorageMultisample(GLctx,x0,x1,x2,x3,x4);";
  let patched = source.replace(arrayResultPattern, arrayResultReplacement);
  patched = patched.replace(fboAttachmentPattern, fboAttachmentReplacement);
  patched = patched.replace(indexedBufferPattern, indexedBufferReplacement);
  patched = patched.replace(msaaPattern, msaaReplacement);
  if (patched === source || !patched.includes("__godottsxIsWebGLArrayLikeResult")) {
    throw new Error("Unable to patch Godot WebGL cross-realm compatibility in index.js.");
  }
  return `${createGodotWebGLCrossRealmCompatPatch()}\n${patched}`;
}

function createGodotWebGLCrossRealmCompatPatch() {
  return `function __godottsxIsWebGLArrayLikeResult(result) {
  if (!result || typeof result !== "object") {
    return false;
  }
  if (Array.isArray(result)) {
    return true;
  }
  if (typeof ArrayBuffer !== "undefined" && typeof ArrayBuffer.isView === "function" && ArrayBuffer.isView(result)) {
    return true;
  }
  var tag = "";
  try {
    tag = Object.prototype.toString.call(result);
  } catch (error) {
    tag = "";
  }
  return (
    tag === "[object Float32Array]" ||
    tag === "[object Uint32Array]" ||
    tag === "[object Int32Array]" ||
    tag === "[object Array]"
  );
}

function __godottsxIsWebGLNamedObjectResult(result) {
  if (!result || typeof result !== "object") {
    return false;
  }
  if ("name" in result) {
    return true;
  }
  var tag = "";
  try {
    tag = Object.prototype.toString.call(result);
  } catch (error) {
    tag = "";
  }
  return (
    tag === "[object WebGLRenderbuffer]" ||
    tag === "[object WebGLTexture]" ||
    tag === "[object WebGLBuffer]"
  );
}

function __godottsxRenderbufferStorageMultisample(gl, target, samples, internalformat, width, height) {
  var effectiveSamples = Number(samples) || 0;
  if (effectiveSamples > 0 && gl && typeof gl.getInternalformatParameter === "function") {
    try {
      var supported = gl.getInternalformatParameter(target, internalformat, gl.SAMPLES);
      if (supported && typeof supported.length === "number" && supported.length > 0) {
        var maxSupported = 0;
        for (var i = 0; i < supported.length; i += 1) {
          var candidate = Number(supported[i]) || 0;
          if (candidate > maxSupported) {
            maxSupported = candidate;
          }
        }
        if (maxSupported > 0 && effectiveSamples > maxSupported) {
          effectiveSamples = maxSupported;
        }
      }
    } catch (error) {
      // Keep requested sample count if internalformat query is unsupported.
    }
  }
  return gl.renderbufferStorageMultisample(target, effectiveSamples, internalformat, width, height);
}`;
}

function patchGodotCanvasTargetResolver(source) {
  if (source.includes("__godottsxResolveGodotCanvasTarget")) {
    return source;
  }
  const pattern =
    /var findEventTarget=target=>\{target=maybeCStringToJsString\(target\);var domElement=specialHTMLTargets\[target\]\|\|(?:globalThis\.document\?\.querySelector\(target\)|\(typeof document!="undefined"\?document\.querySelector\(target\):null\));return domElement\};/;
  const replacement =
    "var findEventTarget=target=>__godottsxResolveGodotCanvasTarget(target,maybeCStringToJsString,specialHTMLTargets);";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot canvas target resolver in index.js.");
  }
  return `${createGodotCanvasTargetResolverPatch()}\n${patched}`;
}

function createGodotCanvasTargetResolverPatch() {
  return `function __godottsxResolveGodotCanvasTarget(rawTarget, maybeCStringToJsString, specialHTMLTargets) {
  let target = rawTarget;
  try {
    target = maybeCStringToJsString(rawTarget);
  } catch (error) {
    target = rawTarget;
  }
  let domElement = null;
  try {
    domElement = specialHTMLTargets[target] || (globalThis.document && typeof globalThis.document.querySelector === "function" ? globalThis.document.querySelector(target) : null);
  } catch (error) {
    __godottsxGodotRenderDiag("canvas.target.query_failed", {
      rawTarget: rawTarget,
      target: String(target || ""),
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
  if (!domElement) {
    const fallback = __godottsxGetFallbackGodotCanvas();
    if (fallback) {
      __godottsxGodotRenderDiag("canvas.target.fallback", {
        rawTarget: rawTarget,
        target: String(target || ""),
        fallbackId: String(fallback.id || "")
      });
      return fallback;
    }
  }
  return domElement;
}

function __godottsxGetFallbackGodotCanvas() {
  const root = typeof globalThis !== "undefined" ? globalThis : {};
  if (root.__godottsxGodotCanvas) {
    return root.__godottsxGodotCanvas;
  }
  if (root.document) {
    try {
      return root.document.querySelector("#godot-canvas") || root.document.querySelector("canvas");
    } catch (error) {
      return null;
    }
  }
  return null;
}`;
}

function createGodotAudioWorkletPatch() {
  return `function __godottsxGodotAudioWorkletDisabled() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function" && !globalThis.__godottsxAudioWorkletDisabledLogged) {
      globalThis.__godottsxAudioWorkletDisabledLogged = true;
      globalThis.__godottsxEmitRuntimeLog("info", "godot-audioworklet-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return 0;
}
function __godottsxGodotAudioPositionWorkletDisabled(path) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function" && !globalThis.__godottsxAudioPositionWorkletDisabledLogged) {
      globalThis.__godottsxAudioPositionWorkletDisabledLogged = true;
      globalThis.__godottsxEmitRuntimeLog("info", "godot-audio-position-worklet-disabled", {
        reason: "wechat-minigame",
        path: String(path || "")
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return Promise.resolve();
}`;
}

function patchGodotImeDom(source) {
  if (source.includes("__godottsxGodotImeInitSkipped")) {
    return source;
  }
  const pattern =
    /const ime=document\.createElement\("div"\);ime\.className="ime";ime\.style\.background="none";ime\.style\.opacity=0;ime\.style\.position="fixed";ime\.style\.textAlign="left";ime\.style\.fontSize="1px";ime\.style\.left="0px";ime\.style\.top="0px";ime\.style\.width="100%";ime\.style\.height="40px";ime\.style\.pointerEvents="none";ime\.style\.display="none";ime\.contentEditable="true";GodotEventListeners\.add\(ime,"compositionstart",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionupdate",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionend",ime_event_cb,false\);GodotEventListeners\.add\(ime,"keydown",key_event_cb\.bind\(null,1\),false\);GodotEventListeners\.add\(ime,"keyup",key_event_cb\.bind\(null,0\),false\);ime\.onblur=function\(\)\{this\.style\.display="none";GodotConfig\.canvas\.focus\(\);GodotIME\.active=false\};GodotConfig\.canvas\.parentElement\.appendChild\(ime\);GodotIME\.ime=ime/;
  const replacement = "__godottsxGodotImeInitSkipped();GodotIME.ime=null";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot DOM IME initialization in index.js.");
  }
  return `${createGodotImeDomPatch()}\n${patched}`;
}

function createGodotImeDomPatch() {
  return `function __godottsxGodotImeInitSkipped() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function" && !globalThis.__godottsxImeDisabledLogged) {
      globalThis.__godottsxImeDisabledLogged = true;
      globalThis.__godottsxEmitRuntimeLog("info", "godot-ime-dom-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotFetchAbort(source) {
  if (source.includes("__godottsxAbortGodotFetchResponse")) {
    return source;
  }
  const pattern = /obj\.request\.then\(function\(response\)\{response\.abort\(\)\}\)\.catch\(function\(e\)\{\}\)/g;
  const replacement =
    "obj.request.then(function(response){__godottsxAbortGodotFetchResponse(response)}).catch(function(e){})";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot fetch abort release path in index.js.");
  }
  return `${createGodotFetchAbortPatch()}\n${patched}`;
}

function createGodotFetchAbortPatch() {
  return `function __godottsxAbortGodotFetchResponse(response) {
  try {
    if (!response || response.__godottsxMiniResponse !== true || typeof response.abort !== "function") {
      if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
        globalThis.__godottsxEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
          hasResponse: Boolean(response),
          isMiniResponse: Boolean(response && response.__godottsxMiniResponse === true),
          hasAbort: Boolean(response && typeof response.abort === "function")
        });
      }
      return;
    }
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("warn", "godot-fetch-abort-mini-response", {
        url: response && response.url ? String(response.url) : ""
      });
    }
    response.abort();
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
        globalThis.__godottsxEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
          name: error && error.name ? String(error.name) : "",
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Startup diagnostics must stay best-effort.
    }
  }
}`;
}

function patchGodotDisplayAlert(source) {
  if (source.includes("__godottsxDisplayAlertSkipped")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_alert\(p_text\)\{window\.alert\(GodotRuntime\.parseString\(p_text\)\)\}/;
  const replacement =
    "function _godot_js_display_alert(p_text){__godottsxDisplayAlertSkipped(GodotRuntime.parseString(p_text))}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot display alert in index.js.");
  }
  return `${createGodotDisplayAlertPatch()}\n${patched}`;
}

function createGodotDisplayAlertPatch() {
  return `function __godottsxDisplayAlertSkipped(message) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("warn", "godot-display-alert-skipped", {
        reason: "minigame-no-browser-alert",
        message: String(message || "")
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotPwa(source) {
  if (source.includes("__godottsxGodotPwaDisabled")) {
    return source;
  }
  let patched = source.replace(
    /function _godot_js_pwa_cb\(p_update_cb\)\{if\("serviceWorker"in navigator\)\{try\{const cb=GodotRuntime\.get_func\(p_update_cb\);navigator\.serviceWorker\.getRegistration\(\)\.then\(GodotPWA\.updateState\.bind\(null,cb\)\)\}catch\(e\)\{GodotRuntime\.error\("Failed to assign PWA callback",e\)\}\}\}/,
    'function _godot_js_pwa_cb(p_update_cb){__godottsxGodotPwaDisabled("callback")}',
  );
  patched = patched.replace(
    /function _godot_js_pwa_update\(\)\{if\("serviceWorker"in navigator&&GodotPWA\.hasUpdate\)\{try\{navigator\.serviceWorker\.getRegistration\(\)\.then\(function\(reg\)\{if\(!reg\|\|!reg\.waiting\)\{return\}reg\.waiting\.postMessage\("update"\)\}\)\}catch\(e\)\{GodotRuntime\.error\(e\);return 1\}return 0\}return 1\}/,
    'function _godot_js_pwa_update(){__godottsxGodotPwaDisabled("update");return 1}',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot PWA service worker usage in index.js.");
  }
  return `${createGodotPwaPatch()}\n${patched}`;
}

function createGodotPwaPatch() {
  return `function __godottsxGodotPwaDisabled(operation) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function" && !globalThis.__godottsxPwaDisabledLogged) {
      globalThis.__godottsxPwaDisabledLogged = true;
      globalThis.__godottsxEmitRuntimeLog("info", "godot-pwa-disabled", {
        reason: "minigame-no-service-worker",
        operation: String(operation || "")
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotDocumentTitleWrite(source) {
  if (source.includes("__godottsxSetGodotDocumentTitle")) {
    return source;
  }
  const patched = source.replace(
    /document\.title\s*=\s*GodotRuntime\.parseString\(p_data\)/g,
    "__godottsxSetGodotDocumentTitle(GodotRuntime.parseString(p_data))",
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot document.title write in index.js.");
  }
  return `${createGodotDocumentTitlePatch()}\n${patched}`;
}

function createGodotDocumentTitlePatch() {
  return `function __godottsxSetGodotDocumentTitle(title) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__godottsxEmitRuntimeLog === "function") {
      globalThis.__godottsxEmitRuntimeLog("info", "godot-document-title-skipped", { title: String(title || "") });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotInstantiateWasm(source) {
  let runtimeSource = source;
  const emscriptenDlinkPattern =
    /async function instantiateAsync\(binary,binaryFile,imports\)\{if\(!binary\)\{try\{var response=fetch\(binaryFile,\{credentials:"same-origin"\}\);var instantiationResult=await WebAssembly\.instantiateStreaming\(response,imports\);return instantiationResult\}catch\(reason\)\{err\(`wasm streaming compile failed: \$\{reason\}`\);err\("falling back to ArrayBuffer instantiation"\)\}\}return instantiateArrayBuffer\(binaryFile,imports\)\}/;
  const emscriptenDlinkReplacement =
    'async function instantiateAsync(binary,binaryFile,imports){if(!binary){var godottsxRoot=typeof globalThis!=="undefined"?globalThis:null;if(godottsxRoot&&typeof godottsxRoot.__godottsxInstantiateWasm==="function"){var godottsxResponse={url:binaryFile,arrayBuffer:async function(){var bytes=await getWasmBinary(binaryFile);var offset=bytes.byteOffset||0;var length=bytes.byteLength||0;return bytes.buffer.slice?bytes.buffer.slice(offset,offset+length):bytes.buffer}};return godottsxRoot.__godottsxInstantiateWasm(godottsxResponse,imports,null,binaryFile)}if(__godottsxCanUseEmscriptenInstantiateStreaming()){try{var response=fetch(binaryFile,{credentials:"same-origin"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err("falling back to ArrayBuffer instantiation")}}}return instantiateArrayBuffer(binaryFile,imports)}';
  if (!runtimeSource.includes("godottsxRoot.__godottsxInstantiateWasm(godottsxResponse,imports,null,binaryFile)")) {
    const emscriptenDlinkPatched = runtimeSource.replace(emscriptenDlinkPattern, emscriptenDlinkReplacement);
    if (emscriptenDlinkPatched !== runtimeSource) {
      runtimeSource = emscriptenDlinkPatched;
    }
  }

  const pattern =
    /if \(typeof \(WebAssembly\.instantiateStreaming\) !== 'undefined'\) \{\s*WebAssembly\.instantiateStreaming\(Promise\.resolve\(r\), imports\)\.then\(done\);\s*\} else \{\s*r\.arrayBuffer\(\)\.then\(function \(buffer\) \{\s*WebAssembly\.instantiate\(buffer, imports\)\.then\(done\);\s*\}\);\s*\}/m;
  const replacement = `var godottsxRoot = typeof globalThis !== 'undefined' ? globalThis : null;
\t\t\t\tif (godottsxRoot && typeof godottsxRoot.__godottsxInstantiateWasm === 'function') {
\t\t\t\t\tgodottsxRoot.__godottsxInstantiateWasm(r, imports, onSuccess, loadPath + '.wasm');
\t\t\t\t} else if (typeof (WebAssembly.instantiateStreaming) !== 'undefined') {
\t\t\t\t\tWebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done);
\t\t\t\t} else {
\t\t\t\t\tr.arrayBuffer().then(function (buffer) {
\t\t\t\t\t\tWebAssembly.instantiate(buffer, imports).then(done);
\t\t\t\t\t});
\t\t\t\t}`;
  if (!runtimeSource.includes("__godottsxInstantiateWasm(r, imports, onSuccess, loadPath + '.wasm')")) {
    const patched = runtimeSource.replace(pattern, replacement);
    if (patched === runtimeSource) {
      throw new Error("Unable to patch Godot WebAssembly instantiation hook in index.js.");
    }
    runtimeSource = patched;
  }
  const streamingProbeCall = "__godottsxCanUseEmscriptenInstantiateStreaming()";
  const streamingProbeDefinition = "function __godottsxCanUseEmscriptenInstantiateStreaming()";
  if (runtimeSource.includes(streamingProbeCall) && !runtimeSource.includes(streamingProbeDefinition)) {
    runtimeSource = `${createGodotEmscriptenStreamingProbePatch()}\n${runtimeSource}`;
  }
  return runtimeSource;
}

function createGodotWebAssemblyPatch() {
  return `var WebAssembly = (function __godottsxGodotWebAssembly(root) {
  "use strict";
  var nativeWebAssembly = safeRead(root, "WebAssembly");
  var wxWebAssembly = safeRead(root, "WXWebAssembly");
  var hostWebAssembly = nativeWebAssembly || wxWebAssembly;
  if (!hostWebAssembly) {
    safeEmit("warn", "godot-webassembly-unavailable", {
      hasWebAssembly: false,
      hasWXWebAssembly: false
    });
    return hostWebAssembly;
  }
  var bridgedWebAssembly = createBridge(hostWebAssembly);
  safeSet(root, "WebAssembly", bridgedWebAssembly);
  if (!wxWebAssembly) {
    safeSet(root, "WXWebAssembly", bridgedWebAssembly);
  }
  safeEmit("info", "godot-webassembly-bridge-installed", {
    source: nativeWebAssembly ? "WebAssembly" : "WXWebAssembly",
    hasInstantiate: typeof bridgedWebAssembly.instantiate === "function",
    hasInstantiateStreaming: typeof bridgedWebAssembly.instantiateStreaming === "function"
  });
  return bridgedWebAssembly;

  function createBridge(source) {
    var bridge = {};
    copyProperty(source, bridge, "Module");
    copyProperty(source, bridge, "Instance");
    copyProperty(source, bridge, "Memory");
    copyProperty(source, bridge, "Table");
    copyProperty(source, bridge, "Global");
    copyProperty(source, bridge, "Tag");
    copyProperty(source, bridge, "Exception");
    copyProperty(source, bridge, "Suspending");
    copyProperty(source, bridge, "Function");
    copyProperty(source, bridge, "CompileError");
    copyProperty(source, bridge, "LinkError");
    copyProperty(source, bridge, "RuntimeError");
    ensureErrorConstructor(bridge, "CompileError");
    ensureErrorConstructor(bridge, "LinkError");
    ensureErrorConstructor(bridge, "RuntimeError");
    bindMethod(source, bridge, "compile");
    bindWebAssemblyInstantiate(source, bridge);
    bindMethod(source, bridge, "validate");
    copyProperty(source, bridge, "__godottsxPathBasedInstantiate");
    copyProperty(source, bridge, "__godottsxRawInstantiate");
    copyProperty(source, bridge, "__godottsxRawHost");
    bridge.instantiateStreaming = undefined;
    return bridge;
  }

  function copyProperty(source, target, name) {
    var value = safeRead(source, name);
    if (value !== undefined) {
      safeSet(target, name, value);
    }
  }

  function ensureErrorConstructor(target, name) {
    if (typeof safeRead(target, name) === "function") {
      return;
    }
    safeSet(target, name, createErrorConstructor(name));
  }

  function createErrorConstructor(name) {
    function WebAssemblyBridgeError(message) {
      this.name = "WebAssembly." + name;
      this.message = message == null ? "" : String(message);
      try {
        this.stack = new Error(this.message).stack;
      } catch (error) {
        this.stack = "";
      }
    }
    WebAssemblyBridgeError.prototype = Object.create(Error.prototype);
    WebAssemblyBridgeError.prototype.constructor = WebAssemblyBridgeError;
    return WebAssemblyBridgeError;
  }

  function bindMethod(source, target, name) {
    var method = safeRead(source, name);
    if (typeof method !== "function") {
      return;
    }
    safeSet(target, name, function bridgedWebAssemblyMethod() {
      return method.apply(source, arguments);
    });
  }

  function bindWebAssemblyInstantiate(source, target) {
    var method = safeRead(source, "instantiate");
    if (typeof method !== "function") {
      return;
    }
    safeSet(target, "instantiate", function bridgedWebAssemblyInstantiate(wasmSource, imports) {
      if (typeof wasmSource === "string" || !safeRead(source, "__godottsxPathBasedInstantiate")) {
        return method.apply(source, arguments);
      }
      var godottsxWasmUrl = getWasmSourceUrl(wasmSource);
      var instantiateWasm = safeRead(root, "__godottsxInstantiateWasm");
      if (godottsxWasmUrl && typeof instantiateWasm === "function") {
        var godottsxResponse = createWasmResponse(wasmSource, godottsxWasmUrl);
        return instantiateWasm(godottsxResponse, imports, null, godottsxWasmUrl);
      }
      safeEmit("warn", "godot-webassembly-instantiate-buffer-without-package-path", {
        reason: "WXWebAssembly requires a package .wasm/.wasm.br path; no tagged path was available."
      });
      return Promise.reject(new Error("WXWebAssembly.instantiate requires a tagged package .wasm/.wasm.br path."));
    });
  }

  function createWasmResponse(wasmSource, url) {
    return {
      url: url,
      arrayBuffer: function godottsxArrayBufferFromWasmSource() {
        return Promise.resolve(toArrayBuffer(wasmSource));
      }
    };
  }

  function toArrayBuffer(wasmSource) {
    if (!wasmSource) {
      return wasmSource;
    }
    if (typeof ArrayBuffer !== "undefined" && wasmSource instanceof ArrayBuffer) {
      return wasmSource;
    }
    if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(wasmSource)) {
      var buffer = wasmSource.buffer;
      var offset = wasmSource.byteOffset || 0;
      var length = wasmSource.byteLength || 0;
      if (buffer && typeof buffer.slice === "function") {
        return buffer.slice(offset, offset + length);
      }
    }
    return wasmSource;
  }

  function getWasmSourceUrl(wasmSource) {
    var resolver = safeRead(root, "__godottsxResolveWasmBufferUrl");
    if (typeof resolver === "function") {
      var resolved = callWasmUrlResolver(resolver, wasmSource);
      if (resolved) {
        return resolved;
      }
      if (wasmSource && wasmSource.buffer) {
        resolved = callWasmUrlResolver(resolver, wasmSource.buffer);
        if (resolved) {
          return resolved;
        }
      }
    }
    try {
      if (wasmSource && wasmSource.__godottsxWasmUrl) {
        return String(wasmSource.__godottsxWasmUrl);
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    try {
      if (wasmSource && wasmSource.buffer && wasmSource.buffer.__godottsxWasmUrl) {
        return String(wasmSource.buffer.__godottsxWasmUrl);
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    return "";
  }

  function callWasmUrlResolver(resolver, wasmSource) {
    try {
      return String(resolver(wasmSource) || "");
    } catch (error) {
      return "";
    }
  }

  function safeRead(target, name) {
    try {
      return target ? target[name] : undefined;
    } catch (error) {
      return undefined;
    }
  }

  function safeSet(target, name, value) {
    if (!target) {
      return false;
    }
    try {
      target[name] = value;
      if (target[name] === value) {
        return true;
      }
    } catch (error) {
      // Some WeChat globals are accessor-only properties.
    }
    try {
      Object.defineProperty(target, name, {
        value: value,
        configurable: true,
        enumerable: true,
        writable: true
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  function safeEmit(level, source, detail) {
    try {
      if (root && typeof root.__godottsxEmitRuntimeLog === "function") {
        root.__godottsxEmitRuntimeLog(level, source, detail);
      }
    } catch (error) {
      // Startup diagnostics must stay best-effort.
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);`;
}

function createGodotNavigatorPatch() {
  return `var navigator = (function __godottsxGodotNavigator(root) {
  "use strict";
  var fallbackUserAgent = "Mozilla/5.0 (Linux; Android 12; WeChat MiniGame) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile MicroMessenger/8.0.0 MiniGame";
  var currentNavigator = root && root.navigator ? root.navigator : {};
  var currentUserAgent = "";
  try {
    currentUserAgent = String(currentNavigator.userAgent || "");
  } catch (error) {
    currentUserAgent = "";
  }
  if (isGodotCompatibleUserAgent(currentUserAgent)) {
    return currentNavigator;
  }
  try {
    return new Proxy(currentNavigator, {
      get: function getNavigatorProperty(target, name) {
        if (name === "userAgent") {
          return fallbackUserAgent;
        }
        return target[name];
      }
    });
  } catch (error) {
    var patchedNavigator = {};
    for (var key in currentNavigator) {
      try {
        patchedNavigator[key] = currentNavigator[key];
      } catch (copyError) {
        // Keep copying best-effort for host navigator objects.
      }
    }
    patchedNavigator.userAgent = fallbackUserAgent;
    return patchedNavigator;
  }

  function isGodotCompatibleUserAgent(userAgent) {
    if (!userAgent) {
      return true;
    }
    var chromeMatch = userAgent.match(/Chrome\\/(\\d+(?:\\.\\d+)?)/);
    if (chromeMatch && parseFloat(chromeMatch[1]) >= 95) {
      return true;
    }
    var safariVersionMatch = userAgent.includes("Safari/") && userAgent.match(/Version\\/(\\d+\\.?\\d*\\.?\\d*)/);
    if (!safariVersionMatch) {
      return true;
    }
    return packVersion(safariVersionMatch[1]) >= 150200;
  }

  function packVersion(version) {
    var parts = String(version).split("-")[0].split(".").slice(0, 3);
    while (parts.length < 3) {
      parts.push("00");
    }
    return Number(parts.map(function normalizePart(part) {
      return String(part).padStart(2, "0");
    }).join(""));
  }
})(typeof globalThis !== "undefined" ? globalThis : this);`;
}

function inspectPatchedGodotRuntime(source) {
  const text = String(source || "");
  const hasPreloaderStreamErrorPatch = text.includes("__godottsxReportGodotPreloaderStreamError");
  const hasLegacyPreloaderStream = hasLegacyGodotPreloaderStream(text);
  return {
    hasWasmInstantiationPatch: text.includes("__godottsxInstantiateWasm"),
    hasAudioWorkletDisablePatch: text.includes("__godottsxGodotAudioWorkletDisabled"),
    hasImeDomPatch: text.includes("__godottsxGodotImeInitSkipped"),
    hasRenderDiagnosticsPatch: text.includes("__godottsxGodotRenderDiag"),
    hasWebGLProbePatch: text.includes("__godottsxGodotHasWebGL"),
    hasWebGLCapabilitiesPatch: text.includes("__godottsxCollectWebGLCapabilities"),
    hasShaderSourceProfilePatch: text.includes("__godottsxPatchGodotMiniGameShaderSource"),
    hasShaderCompileDiagnosticsPatch: text.includes("__godottsxReportShaderCompileStatus"),
    hasProgramLinkDiagnosticsPatch: text.includes("__godottsxReportProgramLinkStatus"),
    hasDirectScreenCanvasPatch: text.includes("__godottsxPrepareGodotWebGLContextAttributes"),
    hasFetchAbortPatch: text.includes("__godottsxAbortGodotFetchResponse"),
    hasDisplayAlertPatch: text.includes("__godottsxDisplayAlertSkipped"),
    hasPwaDisablePatch: text.includes("__godottsxGodotPwaDisabled"),
    hasWebGLContextCreationPatch: text.includes("__godottsxCreateGodotWebGLContext"),
    hasWebGLCrossRealmCompatPatch: text.includes("__godottsxIsWebGLArrayLikeResult"),
    hasCanvasTargetResolverPatch: text.includes("__godottsxResolveGodotCanvasTarget"),
    hasEngineCompatPatch: text.includes("__godottsxInstallGodotEngineCompat"),
    hasMainPackPreloadPatch: text.includes("__godottsxPreloadGodotMainPack"),
    hasWechatUserAgentPatch: text.includes("Chrome/120.0.0.0"),
    hasPreloaderStreamErrorPatch,
    hasLegacyPreloaderStream,
    preloaderStreamErrorPatchRequired: hasLegacyPreloaderStream,
  };
}

function validateGodotWebMiniGameTemplate(options) {
  const runtimeJsPath = options && options.runtimeJsPath ? String(options.runtimeJsPath) : "";
  if (!runtimeJsPath || !fs.existsSync(runtimeJsPath)) {
    throw new Error(`Missing Godot runtime JS: ${runtimeJsPath}`);
  }
  const runtimeSource = fs.readFileSync(runtimeJsPath, "utf8");
  const inspection = inspectPatchedGodotRuntime(runtimeSource);
  const missing = createMissingTemplatePatches(inspection);
  const report = {
    status: missing.length === 0 ? "passed" : "failed",
    generatedBy: "tools/godot-web-minigame-template/validate-template.cjs",
    generatedAt: new Date().toISOString(),
    godotVersion: (options && options.expectedGodotVersion) || EXPECTED_GODOT_VERSION,
    runtimeJsPath,
    runtimeSha256: crypto.createHash("sha256").update(runtimeSource).digest("hex"),
    disabledFeatures: {
      audioWorklet: inspection.hasAudioWorkletDisablePatch,
      imeDom: inspection.hasImeDomPatch,
      fetchAbort: inspection.hasFetchAbortPatch,
      displayAlert: inspection.hasDisplayAlertPatch,
      pwa: inspection.hasPwaDisablePatch,
    },
    renderer: {
      renderDiagnosticsPatch: inspection.hasRenderDiagnosticsPatch,
      directScreenCanvasPatch: inspection.hasDirectScreenCanvasPatch,
      webglContextCreationPatch: inspection.hasWebGLContextCreationPatch,
      canvasTargetResolverPatch: inspection.hasCanvasTargetResolverPatch,
      webglProbePatch: inspection.hasWebGLProbePatch,
      webglCapabilitiesPatch: inspection.hasWebGLCapabilitiesPatch,
      shaderSourceProfilePatch: inspection.hasShaderSourceProfilePatch,
      shaderCompileDiagnosticsPatch: inspection.hasShaderCompileDiagnosticsPatch,
      programLinkDiagnosticsPatch: inspection.hasProgramLinkDiagnosticsPatch,
    },
    wasmCompatibility: {
      instantiatePatch: inspection.hasWasmInstantiationPatch,
      userAgentPatch: inspection.hasWechatUserAgentPatch,
    },
    runtimeApi: {
      engineCompatPatch: inspection.hasEngineCompatPatch,
      mainPackPreloadPatch: inspection.hasMainPackPreloadPatch,
    },
    preloader: {
      streamErrorPatchRequired: inspection.preloaderStreamErrorPatchRequired,
      streamErrorPatch: inspection.hasPreloaderStreamErrorPatch,
    },
    missing,
  };
  if (missing.length > 0) {
    throw new Error(`Godot Web mini-game template validation failed: missing ${missing.join(", ")}`);
  }
  return report;
}

function createMissingTemplatePatches(inspection) {
  const expected = [
    ["wasmInstantiationPatch", inspection.hasWasmInstantiationPatch],
    ["audioWorkletDisablePatch", inspection.hasAudioWorkletDisablePatch],
    ["imeDomPatch", inspection.hasImeDomPatch],
    ["renderDiagnosticsPatch", inspection.hasRenderDiagnosticsPatch],
    ["webglProbePatch", inspection.hasWebGLProbePatch],
    ["webglCapabilitiesPatch", inspection.hasWebGLCapabilitiesPatch],
    ["shaderSourceProfilePatch", inspection.hasShaderSourceProfilePatch],
    ["shaderCompileDiagnosticsPatch", inspection.hasShaderCompileDiagnosticsPatch],
    ["programLinkDiagnosticsPatch", inspection.hasProgramLinkDiagnosticsPatch],
    ["directScreenCanvasPatch", inspection.hasDirectScreenCanvasPatch],
    ["webglContextCreationPatch", inspection.hasWebGLContextCreationPatch],
    ["webglCrossRealmCompatPatch", inspection.hasWebGLCrossRealmCompatPatch],
    ["canvasTargetResolverPatch", inspection.hasCanvasTargetResolverPatch],
    ["engineCompatPatch", inspection.hasEngineCompatPatch],
    ["mainPackPreloadPatch", inspection.hasMainPackPreloadPatch],
    ["fetchAbortPatch", inspection.hasFetchAbortPatch],
    ["displayAlertPatch", inspection.hasDisplayAlertPatch],
    ["pwaDisablePatch", inspection.hasPwaDisablePatch],
    ["wechatUserAgentPatch", inspection.hasWechatUserAgentPatch],
    ["preloaderStreamErrorPatch", !inspection.preloaderStreamErrorPatchRequired || inspection.hasPreloaderStreamErrorPatch],
  ];
  return expected.filter(([, present]) => !present).map(([name]) => name);
}

module.exports = {
  EXPECTED_GODOT_VERSION,
  isGodotDlinkRuntimeJs,
  listGodotWebMiniGamePatchRegistry,
  patchGodotRuntimeJs,
  patchGodotRuntimeAllocHotPaths,
  patchGodotStaticWasmExportRegistry,
  patchGodotMiniGameShaderSource,
  inspectPatchedGodotRuntime,
  validateGodotWebMiniGameTemplate,
};
