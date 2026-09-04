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
  { id: "webgl-program-link-diagnostics", fn: "patchGodotWebGLProgramLinkDiagnostics", category: "diagnostic-only" },
  { id: "webgl-direct-screen-canvas", fn: "patchGodotWebGLDirectScreenCanvas", category: "godot-template-candidate" },
  { id: "fetch-abort", fn: "patchGodotFetchAbort", category: "platform-required" },
  { id: "display-alert", fn: "patchGodotDisplayAlert", category: "platform-required" },
  { id: "pwa", fn: "patchGodotPwa", category: "platform-required" },
  { id: "emscripten-streaming-probe", fn: "patchGodotEmscriptenStreamingProbe", category: "platform-required" },
  { id: "preloader-stream-errors", fn: "patchGodotPreloaderStreamErrors", category: "diagnostic-only" },
  { id: "engine-compat", fn: "patchGodotEngineCompat", category: "godot-template-candidate" },
  { id: "webassembly-bridge", fn: "createGodotWebAssemblyPatch", category: "platform-required" },
  { id: "navigator-bridge", fn: "createGodotNavigatorPatch", category: "platform-required" },
]);

function listGodotWebMiniGamePatchRegistry() {
  return GODOT_WEB_MINIGAME_PATCH_REGISTRY.map(entry => ({ ...entry }));
}

function patchGodotRuntimeJs(source) {
  let runtimeSource = patchGodotInstantiateWasm(source);
  runtimeSource = patchGodotDylibLoadDiagnostics(runtimeSource);
  runtimeSource = patchGodotRunDependencyDiagnostics(runtimeSource);
  runtimeSource = patchGodotWasmTableSetTypeErrorDetection(runtimeSource);
  runtimeSource = patchGodotConvertJsFunctionToWasmPathFallback(runtimeSource);
  runtimeSource = patchGodotDlinkUndefinedSymbolDiagnostics(runtimeSource);
  runtimeSource = patchGodotDylibNameResolution(runtimeSource);
  runtimeSource = patchGodotDylibPendingLoadCoalescing(runtimeSource);
  runtimeSource = patchGodotDylibExportRegistry(runtimeSource);
  runtimeSource = patchGodotWasmEhTags(runtimeSource);
  runtimeSource = patchGodotDocumentTitleWrite(runtimeSource);
  runtimeSource = patchGodotWindowIconSet(runtimeSource);
  runtimeSource = patchGodotAudioWorklet(runtimeSource);
  runtimeSource = patchGodotImeDom(runtimeSource);
  runtimeSource = patchGodotWebGLProbe(runtimeSource);
  runtimeSource = patchGodotRenderDiagnostics(runtimeSource);
  runtimeSource = patchGodotCanvasTargetResolver(runtimeSource);
  runtimeSource = patchGodotWebGLContextCreation(runtimeSource);
  runtimeSource = patchGodotWebGLProgramLinkDiagnostics(runtimeSource);
  runtimeSource = patchGodotWebGLDirectScreenCanvas(runtimeSource);
  runtimeSource = patchGodotFetchAbort(runtimeSource);
  runtimeSource = patchGodotDisplayAlert(runtimeSource);
  runtimeSource = patchGodotPwa(runtimeSource);
  runtimeSource = patchGodotEmscriptenStreamingProbe(runtimeSource);
  runtimeSource = patchGodotPreloaderStreamErrors(runtimeSource);
  runtimeSource = patchGodotEngineCompat(runtimeSource);
  const patches = [];
  if (!runtimeSource.includes("__jsbradgeGodotWebAssembly")) {
    patches.push(createGodotWebAssemblyPatch());
  }
  if (!runtimeSource.includes("__jsbradgeGodotNavigator")) {
    patches.push(createGodotNavigatorPatch());
  }
  if (patches.length === 0) {
    return runtimeSource;
  }
  return `${patches.join("\n")}\n${runtimeSource}`;
}

function patchGodotEngineCompat(source) {
  if (source.includes("__jsbradgeInstallGodotEngineCompat")) {
    return source;
  }
  return `${source}\n${createGodotEngineCompatPatch()}`;
}

function patchGodotDylibLoadDiagnostics(source) {
  if (source.includes("godot-dylib-load-started")) {
    return source;
  }
  const pattern =
    'var loadDylibs=async()=>{if(!dynamicLibraries.length){reportUndefinedSymbols();return}addRunDependency("loadDylibs");for(var lib of dynamicLibraries){await loadDynamicLibrary(lib,{loadAsync:true,global:true,nodelete:true,allowUndefined:true})}reportUndefinedSymbols();removeRunDependency("loadDylibs")};';
  const replacement =
    'var loadDylibs=async()=>{if(!dynamicLibraries.length){__jsbradgeEmitGodotDylibLoadEvent("info","godot-dylib-load-empty",{});reportUndefinedSymbols();return}addRunDependency("loadDylibs");var lib="";try{__jsbradgeEmitGodotDylibLoadEvent("info","godot-dylib-load-list",{libraries:dynamicLibraries.slice?dynamicLibraries.slice():dynamicLibraries});for(lib of dynamicLibraries){__jsbradgeEmitGodotDylibLoadEvent("info","godot-dylib-load-started",{library:lib});await loadDynamicLibrary(lib,{loadAsync:true,global:true,nodelete:true,allowUndefined:true});__jsbradgeAliasGodotLoadedDylib(LDSO,lib);__jsbradgeEmitGodotDylibLoadEvent("info","godot-dylib-load-passed",{library:lib})}reportUndefinedSymbols();__jsbradgeEmitGodotDylibLoadEvent("info","godot-dylib-load-all-passed",{count:dynamicLibraries.length})}catch(error){__jsbradgeEmitGodotDylibLoadEvent("error","godot-dylib-load-failed",{library:String(lib||""),name:error&&error.name?String(error.name):"",message:error&&error.message?String(error.message):String(error||""),stack:error&&error.stack?String(error.stack):""});throw error}finally{removeRunDependency("loadDylibs")}};';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dlink dynamic library diagnostics in index.js.");
  }
  return `${createGodotDylibLoadDiagnosticsPatch()}\n${patched}`;
}

function createGodotDylibLoadDiagnosticsPatch() {
  return `function __jsbradgeEmitGodotDylibLoadEvent(level, source, detail) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog(level, source, detail || {});
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}

function __jsbradgeEmitGodotDlinkUndefinedSymbolFailure(symbol, signature, library, error) {
  __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dlink-undefined-symbol-failed", {
    symbol: String(symbol || ""),
    signature: String(signature || ""),
    library: String(library || ""),
    name: error && error.name ? String(error.name) : "",
    message: error && error.message ? String(error.message) : String(error || ""),
    stack: error && error.stack ? String(error.stack) : ""
  });
}

function __jsbradgeIsGodotWasmTableSetTypeError(error) {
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

function __jsbradgeConvertJsFunctionToWasm(func, sig, bytes) {
  try {
    var module = new WebAssembly.Module(bytes);
    var instance = new WebAssembly.Instance(module, { e: { f: func } });
    return instance.exports["f"];
  } catch (error) {
    if (!__jsbradgeIsWechatWasmModuleBytesUnsupported(error)) {
      throw error;
    }
    var filePath = __jsbradgeResolveGodotWasmFunctionWrapperPath(sig,bytes);
    if (!filePath) {
      __jsbradgeEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-package-path-unavailable", {
        signature: String(sig || ""),
        name: error && error.name ? String(error.name) : "",
        message: error && error.message ? String(error.message) : String(error || "")
      });
      throw error;
    }
    var wasmApi = typeof WXWebAssembly !== "undefined" && WXWebAssembly
      ? WXWebAssembly
      : (typeof WebAssembly !== "undefined" ? WebAssembly : null);
    if (!wasmApi || typeof wasmApi.Module !== "function" || typeof wasmApi.Instance !== "function") {
      throw error;
    }
    try {
      var fileModule = new wasmApi.Module(filePath);
      var fileInstance = new wasmApi.Instance(fileModule, { e: { f: func } });
      __jsbradgeEmitGodotDylibLoadEvent("info", "godot-wasm-function-wrapper-package-path-loaded", {
        signature: String(sig || ""),
        path: filePath
      });
      return fileInstance.exports["f"];
    } catch (fileError) {
      __jsbradgeEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-package-path-failed", {
        signature: String(sig || ""),
        path: filePath,
        name: fileError && fileError.name ? String(fileError.name) : "",
        message: fileError && fileError.message ? String(fileError.message) : String(fileError || ""),
        stack: fileError && fileError.stack ? String(fileError.stack) : ""
      });
      throw fileError;
    }
  }
}

function __jsbradgeIsWechatWasmModuleBytesUnsupported(error) {
  var message = error && error.message ? String(error.message) : String(error || "");
  return (
    message.indexOf("WXWebAssembly.Module") >= 0 &&
    message.indexOf("only support file type .wasm or .wasm.br") >= 0
  );
}

function __jsbradgeResolveGodotWasmFunctionWrapperPath(sig, bytes) {
  var signature = __jsbradgeSanitizeWasmFunctionSignature(sig);
  var root = typeof globalThis !== "undefined" ? globalThis : this;
  try {
    var registry = root && root.__jsbradgeGodotWasmFunctionWrappers ? root.__jsbradgeGodotWasmFunctionWrappers : null;
    var registeredPath = registry && (registry[String(sig || "")] || registry[signature]);
    if (registeredPath) {
      return String(registeredPath);
    }
  } catch (registryError) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-wasm-function-wrapper-registry-read-failed", {
      signature: String(sig || ""),
      name: registryError && registryError.name ? String(registryError.name) : "",
      message: registryError && registryError.message ? String(registryError.message) : String(registryError || "")
    });
  }
  return "godot/jsbradge-wasm-function-wrappers/jsfunc-" + signature + ".wasm";
}

function __jsbradgeSanitizeWasmFunctionSignature(sig) {
  var value = String(sig || "unknown").replace(/[^A-Za-z0-9_.$-]/g, "_");
  return value || "unknown";
}

function __jsbradgeAliasGodotLoadedDylib(ldso, library) {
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
        __jsbradgeEmitGodotDylibLoadEvent("info", "godot-dylib-name-alias-installed", {
          library: sourceName,
          alias: alias
        });
      }
    }
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-name-alias-install-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __jsbradgeResolveGodotDylibName(library, dynamicLibraries, ldso) {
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
        __jsbradgeEmitGodotDylibLoadEvent("info", "godot-dylib-name-alias-installed", {
          library: candidate,
          alias: requested
        });
      }
      __jsbradgeEmitGodotDylibLoadEvent("info", "godot-dylib-name-resolved", {
        requested: requested,
        resolved: candidate
      });
      return candidate;
    }
    return requested;
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-name-resolution-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
    return String(library || "");
  }
}`;
}

function patchGodotRunDependencyDiagnostics(source) {
  if (source.includes("__jsbradgeEmitGodotRunDependencyEvent")) {
    return source;
  }
  const pattern =
    'if(ABORT){clearInterval(runDependencyWatcher);runDependencyWatcher=null;return}var shown=false;for(var dep in runDependencyTracking){if(!shown){shown=true;err("still waiting on run dependencies:")}err(`dependency: ${dep}`)}if(shown){err("(end of list)")}';
  const replacement =
    'if(ABORT){clearInterval(runDependencyWatcher);runDependencyWatcher=null;return}var jsbradgeRunDependencies=Object.keys(runDependencyTracking);if(jsbradgeRunDependencies.length){__jsbradgeEmitGodotRunDependencyEvent("info","godot-run-dependency-waiting",{dependencies:jsbradgeRunDependencies})}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot run dependency diagnostics in index.js.");
  }
  return `${createGodotRunDependencyDiagnosticsPatch()}\n${patched}`;
}

function createGodotRunDependencyDiagnosticsPatch() {
  return `function __jsbradgeEmitGodotRunDependencyEvent(level, source, detail) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog(level, source, detail || {});
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}
`;
}

function patchGodotWasmTableSetTypeErrorDetection(source) {
  if (source.includes("__jsbradgeIsGodotWasmTableSetTypeError(err)")) {
    return source;
  }
  const pattern =
    'if(!(err instanceof TypeError)){throw err}assert(typeof sig!="undefined","Missing signature argument to addFunction: "+func);';
  const replacement =
    'if(!__jsbradgeIsGodotWasmTableSetTypeError(err)){throw err}assert(typeof sig!="undefined","Missing signature argument to addFunction: "+func);';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot wasm table TypeError detection in index.js.");
  }
  return patched;
}

function patchGodotConvertJsFunctionToWasmPathFallback(source) {
  if (source.includes("__jsbradgeConvertJsFunctionToWasm(func,sig,bytes)")) {
    return source;
  }
  const pattern =
    'var convertJsFunctionToWasm=(func,sig)=>{var bytes=Uint8Array.of(0,97,115,109,1,0,0,0,1,...uleb128EncodeWithLen([1,96,...generateTypePack(sig.slice(1)),...generateTypePack(sig[0]==="v"?"":sig[0])]),2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0);var module=new WebAssembly.Module(bytes);var instance=new WebAssembly.Instance(module,{e:{f:func}});var wrappedFunc=instance.exports["f"];return wrappedFunc};';
  const replacement =
    'var convertJsFunctionToWasm=(func,sig)=>{var bytes=Uint8Array.of(0,97,115,109,1,0,0,0,1,...uleb128EncodeWithLen([1,96,...generateTypePack(sig.slice(1)),...generateTypePack(sig[0]==="v"?"":sig[0])]),2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0);return __jsbradgeConvertJsFunctionToWasm(func,sig,bytes)};';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot convertJsFunctionToWasm path fallback in index.js.");
  }
  return patched;
}

function patchGodotDlinkUndefinedSymbolDiagnostics(source) {
  if (source.includes("__jsbradgeEmitGodotDlinkUndefinedSymbolFailure(symName,value&&value.sig")) {
    return source;
  }
  const pattern =
    'if(typeof value=="function"){entry.value=addFunction(value,value.sig)}else if(typeof value=="number"){entry.value=value}';
  const replacement =
    'if(typeof value=="function"){try{entry.value=addFunction(value,value.sig)}catch(jsbradgeError){__jsbradgeEmitGodotDlinkUndefinedSymbolFailure(symName,value&&value.sig,dynamicLibraries&&dynamicLibraries.length?dynamicLibraries.join(","):"",jsbradgeError);throw jsbradgeError}}else if(typeof value=="number"){entry.value=value}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dlink undefined symbol diagnostics in index.js.");
  }
  return patched;
}

function patchGodotDylibNameResolution(source) {
  if (source.includes("__jsbradgeResolveGodotDylibName(libName,dynamicLibraries,LDSO)")) {
    return source;
  }
  const pattern =
    "function loadDynamicLibrary(libName,flags={global:true,nodelete:true},localScope,handle){var dso=LDSO.loadedLibsByName[libName];";
  const replacement =
    "function loadDynamicLibrary(libName,flags={global:true,nodelete:true},localScope,handle){libName=__jsbradgeResolveGodotDylibName(libName,dynamicLibraries,LDSO);var dso=LDSO.loadedLibsByName[libName];";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library name resolution in index.js.");
  }
  return patched;
}

function patchGodotDylibPendingLoadCoalescing(source) {
  if (source.includes("__jsbradgeGetGodotDylibPendingLoad(libName)")) {
    return source;
  }
  const duplicateLoadPattern =
    "var dso=LDSO.loadedLibsByName[libName];if(dso){assert(dso.exports!==\"loading\",`Attempt to load '${libName}' twice before the first load completed`);";
  const duplicateLoadReplacement =
    "var dso=LDSO.loadedLibsByName[libName];if(dso&&dso.exports===\"loading\"){var jsbradgePendingLoad=__jsbradgeGetGodotDylibPendingLoad(libName);if(jsbradgePendingLoad){__jsbradgeEmitGodotDylibLoadEvent(\"info\",\"godot-dylib-load-coalesced\",{library:String(libName||\"\"),async:!!flags.loadAsync});if(flags.loadAsync){return jsbradgePendingLoad.then(()=>{__jsbradgeAttachGodotPendingDylibHandle(LDSO,libName,handle);return true})}jsbradgePendingLoad.then(()=>{__jsbradgeAttachGodotPendingDylibHandle(LDSO,libName,handle)},()=>{});return true}}if(dso){assert(dso.exports!==\"loading\",`Attempt to load '${libName}' twice before the first load completed`);";
  let patched = source.replace(duplicateLoadPattern, duplicateLoadReplacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library pending-load coalescing guard in index.js.");
  }

  const asyncLoadPattern =
    "if(flags.loadAsync){return getExports().then(exports=>{moduleLoaded(exports);return true})}moduleLoaded(getExports());return true";
  const asyncLoadReplacement =
    "if(flags.loadAsync){var jsbradgePendingLoad=getExports().then(exports=>{moduleLoaded(exports);__jsbradgeAliasGodotLoadedDylib(LDSO,libName);return true});__jsbradgeRememberGodotDylibPendingLoad(libName,jsbradgePendingLoad);return jsbradgePendingLoad.then(value=>{__jsbradgeForgetGodotDylibPendingLoad(libName);return value},error=>{__jsbradgeForgetGodotDylibPendingLoad(libName);throw error})}moduleLoaded(getExports());__jsbradgeAliasGodotLoadedDylib(LDSO,libName);return true";
  patched = patched.replace(asyncLoadPattern, asyncLoadReplacement);
  if (patched === source || !patched.includes("__jsbradgeRememberGodotDylibPendingLoad(libName,jsbradgePendingLoad)")) {
    throw new Error("Unable to patch Godot dynamic library async pending-load tracking in index.js.");
  }

  if (!patched.includes("var __jsbradgeGodotDylibPendingLoads")) {
    patched = `${createGodotDylibPendingLoadPatch()}\n${patched}`;
  }
  return patched;
}

function patchGodotDylibExportRegistry(source) {
  if (source.includes("__jsbradgeRegisterGodotDynamicLibraryExports(Module,libName,exports)")) {
    return source;
  }
  const pattern = "function moduleLoaded(exports){if(dso.global){mergeLibSymbols(exports,libName)}";
  const replacement = "function moduleLoaded(exports){__jsbradgeRegisterGodotDynamicLibraryExports(Module,libName,exports);if(dso.global){mergeLibSymbols(exports,libName)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot dynamic library export registry in index.js.");
  }
  return `${createGodotDylibExportRegistryPatch()}\n${patched}`;
}

function createGodotDylibExportRegistryPatch() {
  return `function __jsbradgeRegisterGodotDynamicLibraryExports(module, library, exports) {
  if (!module || !exports || typeof exports !== "object") {
    throw new Error("Godot dynamic library exports are unavailable.");
  }
  var registry = module.__jsbradgeDynamicLibraryExports;
  if (!registry || typeof registry !== "object") {
    registry = Object.create ? Object.create(null) : {};
    module.__jsbradgeDynamicLibraryExports = registry;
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
  return `var __jsbradgeGodotDylibPendingLoads = Object.create ? Object.create(null) : {};

function __jsbradgeNormalizeGodotDylibPendingLoadName(library) {
  return String(library || "").replace(/\\\\/g, "/");
}

function __jsbradgeRememberGodotDylibPendingLoad(library, promise) {
  try {
    var name = __jsbradgeNormalizeGodotDylibPendingLoadName(library);
    if (!name || !promise || typeof promise.then !== "function") {
      return;
    }
    __jsbradgeGodotDylibPendingLoads[name] = promise;
    __jsbradgeEmitGodotDylibLoadEvent("info", "godot-dylib-pending-load-registered", {
      library: name
    });
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-register-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __jsbradgeGetGodotDylibPendingLoad(library) {
  try {
    var name = __jsbradgeNormalizeGodotDylibPendingLoadName(library);
    return name ? __jsbradgeGodotDylibPendingLoads[name] || null : null;
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-lookup-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
    return null;
  }
}

function __jsbradgeForgetGodotDylibPendingLoad(library) {
  try {
    var name = __jsbradgeNormalizeGodotDylibPendingLoadName(library);
    if (name) {
      delete __jsbradgeGodotDylibPendingLoads[name];
    }
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-forget-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}

function __jsbradgeAttachGodotPendingDylibHandle(ldso, library, handle) {
  try {
    if (!ldso || !ldso.loadedLibsByName || handle === undefined) {
      return;
    }
    var name = __jsbradgeNormalizeGodotDylibPendingLoadName(library);
    var dso = ldso.loadedLibsByName[name];
    if (dso && dso.exports !== "loading") {
      ldso.loadedLibsByHandle[handle] = dso;
    }
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dylib-pending-load-handle-attach-failed", {
      library: String(library || ""),
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function patchGodotWasmEhTags(source) {
  if (source.includes("__jsbradgeInstallGodotWasmEhTags") && source.includes("jsbradgeLoadDylibsPromise")) {
    return source;
  }
  const oldPatchedPattern =
    "assignWasmExports(wasmExports);__jsbradgeInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__jsbradgeInstallGodotWasmEhTags(wasmImports);LDSO.init();loadDylibs();updateMemoryViews();";
  const oldPatchedReplacement =
    "assignWasmExports(wasmExports);__jsbradgeInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__jsbradgeInstallGodotWasmEhTags(wasmImports);LDSO.init();var jsbradgeLoadDylibsPromise=loadDylibs();updateMemoryViews();if(jsbradgeLoadDylibsPromise&&typeof jsbradgeLoadDylibsPromise.then===\"function\"){return jsbradgeLoadDylibsPromise.then(()=>wasmExports)}";
  if (source.includes("__jsbradgeInstallGodotWasmEhTags")) {
    const upgraded = source.replace(oldPatchedPattern, oldPatchedReplacement);
    if (upgraded === source) {
      throw new Error("Unable to upgrade Godot WebAssembly side-module startup wait in index.js.");
    }
    return upgraded;
  }
  const pattern = "assignWasmExports(wasmExports);updateGOT(origExports);LDSO.init();loadDylibs();updateMemoryViews();";
  const replacement =
    "assignWasmExports(wasmExports);__jsbradgeInstallGodotDlinkAbiAliases(wasmImports,origExports);updateGOT(origExports);__jsbradgeInstallGodotWasmEhTags(wasmImports);LDSO.init();var jsbradgeLoadDylibsPromise=loadDylibs();updateMemoryViews();if(jsbradgeLoadDylibsPromise&&typeof jsbradgeLoadDylibsPromise.then===\"function\"){return jsbradgeLoadDylibsPromise.then(()=>wasmExports)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebAssembly EH tag imports in index.js.");
  }
  return `${createGodotDlinkAbiAliasesPatch()}\n${createGodotWasmEhTagsPatch()}\n${patched}`;
}

function createGodotDlinkAbiAliasesPatch() {
  return `function __jsbradgeInstallGodotDlinkAbiAliases(wasmImports, mainExports) {
  try {
    if (!wasmImports || !mainExports) {
      return;
    }
    if (!wasmImports.__wasm_longjmp && typeof mainExports.emscripten_longjmp === "function") {
      wasmImports.__wasm_longjmp = mainExports.emscripten_longjmp;
      __jsbradgeEmitGodotDylibLoadEvent("info", "godot-dlink-abi-alias-installed", {
        symbol: "__wasm_longjmp",
        target: "emscripten_longjmp"
      });
    }
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dlink-abi-alias-install-failed", {
      symbol: "__wasm_longjmp",
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function createGodotWasmEhTagsPatch() {
  return `function __jsbradgeInstallGodotWasmEhTags(wasmImports) {
  try {
    if (!wasmImports || wasmImports.__c_longjmp) {
      return;
    }
    if (typeof WebAssembly === "undefined" || typeof WebAssembly.Tag !== "function") {
      __jsbradgeEmitGodotDylibLoadEvent("warn", "godot-wasm-eh-tag-unavailable", {
        symbol: "__c_longjmp",
        reason: "missing-WebAssembly.Tag"
      });
      return;
    }
    wasmImports.__c_longjmp = new WebAssembly.Tag({ parameters: ["i32"], results: [] });
    __jsbradgeEmitGodotDylibLoadEvent("info", "godot-wasm-eh-tag-installed", {
      symbol: "__c_longjmp",
      parameters: ["i32"]
    });
  } catch (error) {
    __jsbradgeEmitGodotDylibLoadEvent("error", "godot-wasm-eh-tag-install-failed", {
      symbol: "__c_longjmp",
      name: error && error.name ? String(error.name) : "",
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
}`;
}

function createGodotEngineCompatPatch() {
  return `function __jsbradgeInstallGodotEngineCompat(root, GodotFactory) {
  "use strict";
  if (!root || (typeof root.Engine === "function" && root.Engine.__jsbradgeGodotEngineCompat === true)) {
    return;
  }
  if (typeof GodotFactory !== "function") {
    emit("error", "godot-engine-compat-install-failed", { reason: "missing-godot-factory" });
    return;
  }

  function __jsbradgePublishGodotModule(module) {
    var sharedRoot = getGameGlobal() || root;
    sharedRoot.__jsbradgeGodotModule = module;
    if (root !== sharedRoot) {
      root.__jsbradgeGodotModule = module;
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
  GodotEngineCompat.__jsbradgeGodotEngineCompat = true;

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
    this.startPromise = Promise.resolve()
      .then(function instantiateGodotModule() {
        return GodotFactory(moduleArg);
      })
      .then(function preloadMainPack(module) {
        self.module = module;
        __jsbradgePublishGodotModule(module);
        return __jsbradgeInitGodotModule(module, moduleArg, config, startOptions)
          .then(function preloadGodotMainPack() {
            return __jsbradgePreloadGodotMainPack(module, config, startOptions);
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

  function __jsbradgeInitGodotModule(module, moduleArg, config, startOptions) {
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
      root.__jsbradgeGodotCanvas ||
      (gameGlobal && gameGlobal.__jsbradgeGodotCanvas) ||
      root.canvas ||
      null;
    if (!canvas && typeof root.__jsbradgeCreateCanvas === "function") {
      canvas = root.__jsbradgeCreateCanvas("godot-canvas");
    }
    if (!canvas && gameGlobal && typeof gameGlobal.__jsbradgeCreateCanvas === "function") {
      canvas = gameGlobal.__jsbradgeCreateCanvas("godot-canvas");
    }
    if (!canvas) {
      emit("error", "godot-engine-compat-canvas-missing", {
        rootCanvasFactory: typeof root.__jsbradgeCreateCanvas,
        gameGlobalCanvasFactory: gameGlobal ? typeof gameGlobal.__jsbradgeCreateCanvas : "missing"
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
    root.__jsbradgeGodotCanvas = canvas;
    if (gameGlobal) {
      gameGlobal.__jsbradgeGodotCanvas = canvas;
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
    var libs = [executable + ".side.wasm"];
    if (Array.isArray(config.dynamicLibraries)) {
      libs = libs.concat(config.dynamicLibraries);
    } else if (Array.isArray(config.gdextensionLibs)) {
      libs = libs.concat(config.gdextensionLibs);
    } else {
      libs.push("jsbradge_runtime.wasm");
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
      if (normalizedFile === "godot.web.template_release.wasm32.nothreads.dlink.wasm") {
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
      if (typeof root.__jsbradgeEmitRuntimeLog === "function") {
        root.__jsbradgeEmitRuntimeLog(level, source, detail || {});
      }
    } catch (error) {
      // Runtime diagnostics must stay best-effort.
    }
  }
}
__jsbradgeInstallGodotEngineCompat(typeof globalThis !== "undefined" ? globalThis : this, typeof Godot === "function" ? Godot : null);

function __jsbradgePreloadGodotMainPack(module, config, options) {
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
      createFsDataFile(module, fsPath, bytes);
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
      if (root && typeof root.__jsbradgeEmitRuntimeLog === "function") {
        root.__jsbradgeEmitRuntimeLog(level, source, detail || {});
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
  if (source.includes("__jsbradgeCanUseEmscriptenInstantiateStreaming")) {
    return source;
  }
  const pattern =
    /async function instantiateAsync\(binary,binaryFile,imports\)\{if\(!binary\)\{try\{var response=fetch\(binaryFile,\{credentials:"same-origin"\}\);var instantiationResult=await WebAssembly\.instantiateStreaming\(response,imports\);return instantiationResult\}catch\(reason\)\{err\(`wasm streaming compile failed: \$\{reason\}`\);err\("falling back to ArrayBuffer instantiation"\)\}\}return instantiateArrayBuffer\(binaryFile,imports\)\}/;
  const replacement =
    "async function instantiateAsync(binary,binaryFile,imports){if(!binary&&__jsbradgeCanUseEmscriptenInstantiateStreaming()){try{var response=fetch(binaryFile,{credentials:\"same-origin\"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err(\"falling back to ArrayBuffer instantiation\")}}return instantiateArrayBuffer(binaryFile,imports)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot Emscripten instantiateStreaming probe in index.js.");
  }
  return `${createGodotEmscriptenStreamingProbePatch()}\n${patched}`;
}

function createGodotEmscriptenStreamingProbePatch() {
  return `function __jsbradgeCanUseEmscriptenInstantiateStreaming() {
  try {
    return typeof WebAssembly !== "undefined" && typeof WebAssembly.instantiateStreaming === "function";
  } catch (error) {
    return false;
  }
}`;
}

function patchGodotPreloaderStreamErrors(source) {
  if (source.includes("__jsbradgeReportGodotPreloaderStreamError")) {
    return source;
  }
  const pattern = createLegacyGodotPreloaderStreamPattern();
  const replacement = `onloadprogress(reader, controller).then(function () {
\t\t\t\t\tcontroller.close();
\t\t\t\t}).catch(function (error) {
\t\t\t\t\t__jsbradgeReportGodotPreloaderStreamError(error);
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
  return `function __jsbradgeReportGodotPreloaderStreamError(error) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-preloader-stream-error", {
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
    'function _godot_js_display_window_icon_set(p_ptr,p_len){try{if(typeof globalThis!=="undefined"&&typeof globalThis.__jsbradgeEmitRuntimeLog==="function"){globalThis.__jsbradgeEmitRuntimeLog("info","godot-window-icon-skipped",{reason:"wechat-minigame",bytes:p_len||0})}}catch(error){}}';
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot window icon setter in index.js.");
  }
  return patched;
}

function patchGodotAudioWorklet(source) {
  if (source.includes("__jsbradgeGodotAudioPositionWorkletDisabled")) {
    return source;
  }
  const workletProbePatched = source.replace(
    /function _godot_audio_has_worklet\(\)\{return GodotAudio\.ctx&&GodotAudio\.ctx\.audioWorklet\?1:0\}/,
    "function _godot_audio_has_worklet(){return __jsbradgeGodotAudioWorkletDisabled()}",
  );
  const workletCreatePatched = workletProbePatched.replace(
    /function _godot_audio_worklet_create\(channels\)\{try\{GodotAudioWorklet\.create\(channels\)\}catch\(e\)\{GodotRuntime\.error\("Error starting AudioDriverWorklet",e\);return 1\}return 0\}/,
    'function _godot_audio_worklet_create(channels){__jsbradgeGodotAudioWorkletDisabled();return 1}',
  );
  const patched = workletCreatePatched.replace(
    /GodotAudio\.audioPositionWorkletPromise=ctx\.audioWorklet\.addModule\(path\);/,
    "GodotAudio.audioPositionWorkletPromise=__jsbradgeGodotAudioPositionWorkletDisabled(path);",
  );
  if (workletProbePatched === source || workletCreatePatched === workletProbePatched || patched === workletCreatePatched) {
    throw new Error("Unable to patch Godot AudioWorklet usage in index.js.");
  }
  return `${createGodotAudioWorkletPatch()}\n${patched}`;
}

function patchGodotWebGLProbe(source) {
  if (source.includes("__jsbradgeGodotHasWebGL")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_has_webgl\(p_version\)\{if\(p_version!==1&&p_version!==2\)\{return false\}try\{return!!document\.createElement\("canvas"\)\.getContext\(p_version===2\?"webgl2":"webgl"\)\}catch\(e\)\{\}return false\}/;
  const replacement = "function _godot_js_display_has_webgl(p_version){return __jsbradgeGodotHasWebGL(p_version)}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL availability probe in index.js.");
  }
  return `${createGodotWebGLProbePatch()}\n${patched}`;
}

function createGodotWebGLProbePatch() {
  return `function __jsbradgeGodotHasWebGL(version) {
  const contextType = version === 2 ? "webgl2" : version === 1 ? "webgl" : "";
  let supported = false;
  let errorMessage = "";
  let canvasId = "";
  if (contextType) {
    try {
      const root = typeof globalThis !== "undefined" ? globalThis : {};
      const canvas =
        root.wx && typeof root.wx.createCanvas === "function"
          ? root.wx.createCanvas()
          : root.canvas ||
            (typeof root.__jsbradgeCreateCanvas === "function" ? root.__jsbradgeCreateCanvas("godot-canvas") : null);
      canvasId = canvas && canvas.id ? String(canvas.id) : "";
      supported = Boolean(canvas && typeof canvas.getContext === "function" && canvas.getContext(contextType));
    } catch (error) {
      errorMessage = error && error.message ? String(error.message) : String(error || "");
      supported = false;
    }
  }
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeWebGLProbeLogCount = (globalThis.__jsbradgeWebGLProbeLogCount || 0) + 1;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-webgl-probe-forced", {
        version,
        contextType,
        supported,
        canvasId,
        error: errorMessage,
        count: globalThis.__jsbradgeWebGLProbeLogCount
      });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return supported;
}`;
}

function patchGodotWebGLDirectScreenCanvas(source) {
  if (source.includes("__jsbradgePrepareGodotWebGLContextAttributes")) {
    return source;
  }
  const originalPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/;
  const originalReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgePrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
  const diagnosticPattern =
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}__jsbradgeGodotRenderDiag\("webgl\.create_context\.request",\{target:target,majorVersion:contextAttributes\.majorVersion,alpha:contextAttributes\.alpha,depth:contextAttributes\.depth,stencil:contextAttributes\.stencil,antialias:contextAttributes\.antialias,preserveDrawingBuffer:contextAttributes\.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes\.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes\.renderViaOffscreenBackBuffer\}\);var canvas=findCanvasEventTarget\(target\);/;
  const diagnosticReplacement =
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgeGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});__jsbradgePrepareGodotWebGLContextAttributes(contextAttributes);var canvas=findCanvasEventTarget(target);';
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
  return `function __jsbradgePrepareGodotWebGLContextAttributes(contextAttributes) {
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
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-webgl-direct-screen-canvas", {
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
  if (source.includes("__jsbradgeReportProgramLinkStatus")) {
    return source;
  }
  const shaderSourcePattern =
    /var _emscripten_glShaderSource=\(shader,count,string,length\)=>\{var source=GL\.getSource\(shader,count,string,length\);GLctx\.shaderSource\(GL\.shaders\[shader\],source\)\}/;
  const shaderSourceReplacement =
    "var _emscripten_glShaderSource=(shader,count,string,length)=>{var source=GL.getSource(shader,count,string,length);source=__jsbradgePatchGodotMiniGameShaderSource(source);__jsbradgeRememberShaderSource(GL.shaders[shader],shader,source);GLctx.shaderSource(GL.shaders[shader],source)}";
  const compileShaderPattern =
    /var _emscripten_glCompileShader=shader=>\{GLctx\.compileShader\(GL\.shaders\[shader\]\)\};/;
  const compileShaderReplacement =
    "var _emscripten_glCompileShader=shader=>{var jsbradgeShaderId=shader;var jsbradgeShader=GL.shaders[shader];GLctx.compileShader(jsbradgeShader);__jsbradgeReportShaderCompileStatus(GLctx,jsbradgeShader,jsbradgeShaderId)};";
  const linkProgramPattern =
    /var _emscripten_glLinkProgram=program=>\{program=GL\.programs\[program\];GLctx\.linkProgram\(program\);program\.uniformLocsById=0;program\.uniformSizeAndIdsByName=\{\}\}/;
  const linkProgramReplacement =
    "var _emscripten_glLinkProgram=program=>{var jsbradgeProgramId=program;program=GL.programs[program];GLctx.linkProgram(program);__jsbradgeReportProgramLinkStatus(GLctx,program,jsbradgeProgramId);program.uniformLocsById=0;program.uniformSizeAndIdsByName={}}";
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
    MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS: 4,
    MAX_GLOBAL_SHADER_UNIFORMS: 8,
    MAX_LIGHTS: 1,
  };
  let patched = original;
  for (const [name, value] of Object.entries(limits)) {
    const pattern = new RegExp(`(#define\\s+${name}\\s+)\\d+`, "g");
    patched = patched.replace(pattern, `$1${value}`);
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
  return `function __jsbradgePatchGodotMiniGameShaderSource(source) {
  const original = String(source || "");
  if (!__jsbradgeIsGodotMiniGameSceneShaderSource(original) && !__jsbradgeIsGodotMiniGameCanvasShaderSource(original)) {
    return original;
  }
  const limits = {
    MAX_LIGHT_DATA_STRUCTS: 1,
    MAX_FORWARD_LIGHTS: 1,
    MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS: 4,
    MAX_GLOBAL_SHADER_UNIFORMS: 8,
    MAX_LIGHTS: 1
  };
  let patched = original;
  for (const name in limits) {
    const pattern = new RegExp("(#define\\\\s+" + name + "\\\\s+)\\\\d+", "g");
    patched = patched.replace(pattern, "$1" + limits[name]);
  }
  try {
    if (patched !== original && typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-webgl-shader-source-profile-applied", {
        profile: "wechat-minigame-basketball-direct",
        limits
      });
    }
  } catch (error) {
    // Shader profile diagnostics must stay best-effort.
  }
  return patched;
}

function __jsbradgeIsGodotMiniGameCanvasShaderSource(source) {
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

function __jsbradgeIsGodotMiniGameSceneShaderSource(source) {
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
function __jsbradgeRememberShaderSource(shader, shaderId, source) {
  try {
    const text = String(source || "");
    const root = typeof globalThis !== "undefined" ? globalThis : {};
    if (!root.__jsbradgeShaderSourceMap && typeof WeakMap === "function") {
      root.__jsbradgeShaderSourceMap = new WeakMap();
    }
    if (root.__jsbradgeShaderSourceMap && shader) {
      root.__jsbradgeShaderSourceMap.set(shader, text);
    }
    if (shader) {
      shader.__jsbradgeSource = text;
      shader.__jsbradgeShaderId = shaderId;
    }
  } catch (error) {
    // Shader source capture is diagnostic-only.
  }
}

function __jsbradgeReportShaderCompileStatus(gl, shader, shaderId) {
  try {
    if (!gl || !shader || typeof gl.getShaderParameter !== "function") {
      return;
    }
    const compiled = !!gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (compiled) {
      return;
    }
    const source = __jsbradgeReadRememberedShaderSource(shader);
    const detail = {
      shaderId,
      type: __jsbradgeReadShaderTypeName(gl, shader),
      infoLog: typeof gl.getShaderInfoLog === "function" ? String(gl.getShaderInfoLog(shader) || "") : "",
      sourceLength: source.length,
      uniformDeclarationCount: __jsbradgeExtractUniformDeclarations(source).length,
      uniformDeclarations: __jsbradgeExtractUniformDeclarations(source).slice(0, 80),
      sourceSnippets: __jsbradgeExtractShaderSourceSnippets(source)
    };
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("error", "godot-webgl-shader-compile-failed", detail);
    }
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-webgl-shader-compile-diagnostic-failed", {
          shaderId,
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Diagnostics must not affect Godot runtime behavior.
    }
  }
}

function __jsbradgeReportProgramLinkStatus(gl, program, programId) {
  try {
    if (!gl || !program || typeof gl.getProgramParameter !== "function") {
      return;
    }
    const linked = !!gl.getProgramParameter(program, gl.LINK_STATUS);
    if (linked) {
      return;
    }
    const detail = {
      programId,
      infoLog: typeof gl.getProgramInfoLog === "function" ? String(gl.getProgramInfoLog(program) || "") : "",
      activeUniformCount: __jsbradgeReadProgramParameter(gl, program, gl.ACTIVE_UNIFORMS),
      activeAttribCount: __jsbradgeReadProgramParameter(gl, program, gl.ACTIVE_ATTRIBUTES),
      maxFragmentUniformVectors: __jsbradgeReadGlParameter(gl, gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: __jsbradgeReadGlParameter(gl, gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxTextureImageUnits: __jsbradgeReadGlParameter(gl, gl.MAX_TEXTURE_IMAGE_UNITS),
      uniformNames: __jsbradgeReadActiveUniformNames(gl, program),
      attachedShaders: __jsbradgeReadAttachedShaderDiagnostics(gl, program)
    };
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("error", "godot-webgl-program-link-failed", detail);
    }
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-webgl-program-link-diagnostic-failed", {
          programId,
          message: error && error.message ? String(error.message) : String(error || "")
        });
      }
    } catch (logError) {
      // Diagnostics must not affect Godot runtime behavior.
    }
  }
}

function __jsbradgeReadProgramParameter(gl, program, parameter) {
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

function __jsbradgeReadGlParameter(gl, parameter) {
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

function __jsbradgeReadActiveUniformNames(gl, program) {
  const count = __jsbradgeReadProgramParameter(gl, program, gl.ACTIVE_UNIFORMS);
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

function __jsbradgeReadAttachedShaderDiagnostics(gl, program) {
  try {
    if (typeof gl.getAttachedShaders !== "function") {
      return [];
    }
    const attachedShaders = gl.getAttachedShaders(program) || [];
    return Array.prototype.slice.call(attachedShaders, 0, 4).map(function readShader(shader) {
      const source = __jsbradgeReadRememberedShaderSource(shader);
      return {
        shaderId: shader && shader.__jsbradgeShaderId != null ? shader.__jsbradgeShaderId : null,
        type: __jsbradgeReadShaderTypeName(gl, shader),
        sourceLength: source.length,
        uniformDeclarationCount: __jsbradgeExtractUniformDeclarations(source).length,
        uniformDeclarations: __jsbradgeExtractUniformDeclarations(source).slice(0, 80),
        sourceSnippets: __jsbradgeExtractShaderSourceSnippets(source)
      };
    });
  } catch (error) {
    return [];
  }
}

function __jsbradgeReadRememberedShaderSource(shader) {
  try {
    const root = typeof globalThis !== "undefined" ? globalThis : {};
    if (root.__jsbradgeShaderSourceMap && shader) {
      const source = root.__jsbradgeShaderSourceMap.get(shader);
      if (source) {
        return String(source);
      }
    }
    if (shader && shader.__jsbradgeSource) {
      return String(shader.__jsbradgeSource);
    }
  } catch (error) {
    // Keep diagnostics best-effort.
  }
  return "";
}

function __jsbradgeReadShaderTypeName(gl, shader) {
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

function __jsbradgeExtractUniformDeclarations(source) {
  const text = String(source || "");
  const matches = text.match(/uniform\\s+[^;]+;/g) || [];
  return matches.map(function trimUniform(declaration) {
    return declaration.replace(/\\s+/g, " ").slice(0, 180);
  });
}

function __jsbradgeExtractShaderSourceSnippets(source) {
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
  if (source.includes("__jsbradgeGodotRenderDiag")) {
    return source;
  }
  let patched = source.replace(
    /var _emscripten_set_main_loop=\(func,fps,simulateInfiniteLoop\)=>\{var iterFunc=getWasmTableEntry\(func\);setMainLoop\(iterFunc,fps,simulateInfiniteLoop\)\};/,
    'var _emscripten_set_main_loop=(func,fps,simulateInfiniteLoop)=>{__jsbradgeGodotRenderDiag("main-loop.set",{fps:fps,simulateInfiniteLoop:!!simulateInfiniteLoop});var iterFunc=getWasmTableEntry(func);setMainLoop(iterFunc,fps,simulateInfiniteLoop)};',
  );
  patched = patched.replace(
    /var _emscripten_webgl_do_commit_frame=\(\)=>\{/,
    'var _emscripten_webgl_do_commit_frame=()=>{__jsbradgeGodotRenderDiag("webgl.commit_frame",{hasCurrent:!!(GL&&GL.currentContext),hasDefaultFbo:!!(GL&&GL.currentContext&&GL.currentContext.defaultFbo),explicitSwapControl:!!(GL&&GL.currentContext&&GL.currentContext.attributes&&GL.currentContext.attributes.explicitSwapControl)});',
  );
  patched = patched.replace(
    /if\(contextAttributes\.majorVersion!==1&&contextAttributes\.majorVersion!==2\)\{err\(`Invalid WebGL version requested: \$\{contextAttributes\.majorVersion\}`\)\}var canvas=findCanvasEventTarget\(target\);/,
    'if(contextAttributes.majorVersion!==1&&contextAttributes.majorVersion!==2){err(`Invalid WebGL version requested: ${contextAttributes.majorVersion}`)}__jsbradgeGodotRenderDiag("webgl.create_context.request",{target:target,majorVersion:contextAttributes.majorVersion,alpha:contextAttributes.alpha,depth:contextAttributes.depth,stencil:contextAttributes.stencil,antialias:contextAttributes.antialias,preserveDrawingBuffer:contextAttributes.preserveDrawingBuffer,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});var canvas=findCanvasEventTarget(target);',
  );
  patched = patched.replace(
    /var contextHandle=GL\.createContext\(canvas,contextAttributes\);return contextHandle\};/,
    'var contextHandle=GL.createContext(canvas,contextAttributes);__jsbradgeGodotRenderDiag("webgl.create_context.result",{handle:contextHandle,canvasId:canvas&&canvas.id?String(canvas.id):"",width:canvas&&canvas.width||0,height:canvas&&canvas.height||0,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});var glContext=GL&&typeof GL.getContext==="function"&&contextHandle?GL.getContext(contextHandle):null;__jsbradgeCollectWebGLCapabilities(glContext&&glContext.GLctx?glContext.GLctx:null,canvas,"webgl.create_context.result");return contextHandle};',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL render diagnostics in index.js.");
  }
  return `${createGodotRenderDiagnosticPatch()}\n${patched}`;
}

function createGodotRenderDiagnosticPatch() {
  return `function __jsbradgeGodotRenderDiag(source, detail) {
  try {
    if (typeof globalThis === "undefined" || typeof globalThis.__jsbradgeEmitRuntimeLog !== "function") {
      return;
    }
    globalThis.__jsbradgeGodotRenderDiagCounts = globalThis.__jsbradgeGodotRenderDiagCounts || {};
    const counts = globalThis.__jsbradgeGodotRenderDiagCounts;
    const key = String(source || "unknown");
    counts[key] = (counts[key] || 0) + 1;
    const count = counts[key];
    if (key !== "webgl.create_context.result" && count !== 1 && count % 60 !== 0) {
      return;
    }
    globalThis.__jsbradgeEmitRuntimeLog("info", "godot-render-diagnostic", {
      source: key,
      count,
      detail: detail || {}
    });
  } catch (error) {
    // Render diagnostics must not affect Godot runtime behavior.
  }
}

function __jsbradgeCollectWebGLCapabilities(gl, canvas, source) {
  try {
    if (!gl || typeof gl.getParameter !== "function") {
      __jsbradgeGodotRenderDiag(source || "webgl.capabilities", {
        contextType: "unavailable",
        reason: "missing-gl"
      });
      return;
    }
    const contextType =
      typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext
        ? "webgl2"
        : "webgl1";
    __jsbradgeGodotRenderDiag(source || "webgl.capabilities", {
      contextType,
      canvasId: canvas && canvas.id ? String(canvas.id) : "",
      width: canvas && canvas.width || 0,
      height: canvas && canvas.height || 0,
      maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxTextureImageUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxCombinedTextureImageUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      highpFragmentPrecision: __jsbradgeReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.HIGH_FLOAT),
      mediumpFragmentPrecision: __jsbradgeReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)
    });
  } catch (error) {
    __jsbradgeGodotRenderDiag("webgl.capabilities.failed", {
      message: error && error.message ? error.message : String(error)
    });
  }
}

function __jsbradgeReadShaderPrecision(gl, shaderType, precisionType) {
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
  if (source.includes("__jsbradgeCreateGodotWebGLContext")) {
    return source;
  }
  let patched = source.replace(
    /if\(!canvas\)\{return 0\}/,
    'if(!canvas){__jsbradgeGodotRenderDiag("webgl.create_context.missing_canvas",{target:target});return 0}',
  );
  patched = patched.replace(
    /var contextHandle=GL\.createContext\(canvas,contextAttributes\);__jsbradgeGodotRenderDiag\("webgl\.create_context\.result",\{handle:contextHandle,canvasId:canvas&&canvas\.id\?String\(canvas\.id\):"",width:canvas&&canvas\.width\|\|0,height:canvas&&canvas\.height\|\|0,explicitSwapControl:!!contextAttributes\.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes\.renderViaOffscreenBackBuffer\}\);/,
    'var contextHandle=__jsbradgeCreateGodotWebGLContext(GL,canvas,contextAttributes);__jsbradgeGodotRenderDiag("webgl.create_context.result",{handle:contextHandle,canvasId:canvas&&canvas.id?String(canvas.id):"",width:canvas&&canvas.width||0,height:canvas&&canvas.height||0,explicitSwapControl:!!contextAttributes.explicitSwapControl,renderViaOffscreenBackBuffer:!!contextAttributes.renderViaOffscreenBackBuffer});',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot WebGL context creation in index.js.");
  }
  return `${createGodotWebGLContextCreationPatch()}\n${patched}`;
}

function createGodotWebGLContextCreationPatch() {
  return `function __jsbradgeCreateGodotWebGLContext(GL, canvas, contextAttributes) {
  try {
    __jsbradgeSanitizeGodotWebGLContextAttributes(contextAttributes);
    return GL.createContext(canvas, contextAttributes);
  } catch (error) {
    __jsbradgeGodotRenderDiag("webgl.create_context.failed", {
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

function __jsbradgeSanitizeGodotWebGLContextAttributes(contextAttributes) {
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
  __jsbradgeGodotRenderDiag("webgl.create_context.attributes_sanitized", {
    majorVersion: contextAttributes.majorVersion,
    explicitSwapControl: !!contextAttributes.explicitSwapControl,
    renderViaOffscreenBackBuffer: !!contextAttributes.renderViaOffscreenBackBuffer,
    preserveDrawingBuffer: !!contextAttributes.preserveDrawingBuffer,
    keys: Object.keys(contextAttributes).sort()
  });
  return contextAttributes;
}`;
}

function patchGodotCanvasTargetResolver(source) {
  if (source.includes("__jsbradgeResolveGodotCanvasTarget")) {
    return source;
  }
  const pattern =
    /var findEventTarget=target=>\{target=maybeCStringToJsString\(target\);var domElement=specialHTMLTargets\[target\]\|\|globalThis\.document\?\.querySelector\(target\);return domElement\};/;
  const replacement =
    "var findEventTarget=target=>__jsbradgeResolveGodotCanvasTarget(target,maybeCStringToJsString,specialHTMLTargets);";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot canvas target resolver in index.js.");
  }
  return `${createGodotCanvasTargetResolverPatch()}\n${patched}`;
}

function createGodotCanvasTargetResolverPatch() {
  return `function __jsbradgeResolveGodotCanvasTarget(rawTarget, maybeCStringToJsString, specialHTMLTargets) {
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
    __jsbradgeGodotRenderDiag("canvas.target.query_failed", {
      rawTarget: rawTarget,
      target: String(target || ""),
      message: error && error.message ? String(error.message) : String(error || "")
    });
  }
  if (!domElement) {
    const fallback = __jsbradgeGetFallbackGodotCanvas();
    if (fallback) {
      __jsbradgeGodotRenderDiag("canvas.target.fallback", {
        rawTarget: rawTarget,
        target: String(target || ""),
        fallbackId: String(fallback.id || "")
      });
      return fallback;
    }
  }
  return domElement;
}

function __jsbradgeGetFallbackGodotCanvas() {
  const root = typeof globalThis !== "undefined" ? globalThis : {};
  if (root.__jsbradgeGodotCanvas) {
    return root.__jsbradgeGodotCanvas;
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
  return `function __jsbradgeGodotAudioWorkletDisabled() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeAudioWorkletDisabledLogged) {
      globalThis.__jsbradgeAudioWorkletDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-audioworklet-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
  return 0;
}
function __jsbradgeGodotAudioPositionWorkletDisabled(path) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeAudioPositionWorkletDisabledLogged) {
      globalThis.__jsbradgeAudioPositionWorkletDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-audio-position-worklet-disabled", {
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
  if (source.includes("__jsbradgeGodotImeInitSkipped")) {
    return source;
  }
  const pattern =
    /const ime=document\.createElement\("div"\);ime\.className="ime";ime\.style\.background="none";ime\.style\.opacity=0;ime\.style\.position="fixed";ime\.style\.textAlign="left";ime\.style\.fontSize="1px";ime\.style\.left="0px";ime\.style\.top="0px";ime\.style\.width="100%";ime\.style\.height="40px";ime\.style\.pointerEvents="none";ime\.style\.display="none";ime\.contentEditable="true";GodotEventListeners\.add\(ime,"compositionstart",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionupdate",ime_event_cb,false\);GodotEventListeners\.add\(ime,"compositionend",ime_event_cb,false\);GodotEventListeners\.add\(ime,"keydown",key_event_cb\.bind\(null,1\),false\);GodotEventListeners\.add\(ime,"keyup",key_event_cb\.bind\(null,0\),false\);ime\.onblur=function\(\)\{this\.style\.display="none";GodotConfig\.canvas\.focus\(\);GodotIME\.active=false\};GodotConfig\.canvas\.parentElement\.appendChild\(ime\);GodotIME\.ime=ime/;
  const replacement = "__jsbradgeGodotImeInitSkipped();GodotIME.ime=null";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot DOM IME initialization in index.js.");
  }
  return `${createGodotImeDomPatch()}\n${patched}`;
}

function createGodotImeDomPatch() {
  return `function __jsbradgeGodotImeInitSkipped() {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgeImeDisabledLogged) {
      globalThis.__jsbradgeImeDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-ime-dom-disabled", { reason: "wechat-minigame" });
    }
  } catch (error) {
    // Startup diagnostics must stay best-effort.
  }
}`;
}

function patchGodotFetchAbort(source) {
  if (source.includes("__jsbradgeAbortGodotFetchResponse")) {
    return source;
  }
  const pattern = /obj\.request\.then\(function\(response\)\{response\.abort\(\)\}\)\.catch\(function\(e\)\{\}\)/g;
  const replacement =
    "obj.request.then(function(response){__jsbradgeAbortGodotFetchResponse(response)}).catch(function(e){})";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot fetch abort release path in index.js.");
  }
  return `${createGodotFetchAbortPatch()}\n${patched}`;
}

function createGodotFetchAbortPatch() {
  return `function __jsbradgeAbortGodotFetchResponse(response) {
  try {
    if (!response || response.__jsbradgeMiniResponse !== true || typeof response.abort !== "function") {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
          hasResponse: Boolean(response),
          isMiniResponse: Boolean(response && response.__jsbradgeMiniResponse === true),
          hasAbort: Boolean(response && typeof response.abort === "function")
        });
      }
      return;
    }
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-mini-response", {
        url: response && response.url ? String(response.url) : ""
      });
    }
    response.abort();
  } catch (error) {
    try {
      if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
        globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-fetch-abort-skipped", {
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
  if (source.includes("__jsbradgeDisplayAlertSkipped")) {
    return source;
  }
  const pattern =
    /function _godot_js_display_alert\(p_text\)\{window\.alert\(GodotRuntime\.parseString\(p_text\)\)\}/;
  const replacement =
    "function _godot_js_display_alert(p_text){__jsbradgeDisplayAlertSkipped(GodotRuntime.parseString(p_text))}";
  const patched = source.replace(pattern, replacement);
  if (patched === source) {
    throw new Error("Unable to patch Godot display alert in index.js.");
  }
  return `${createGodotDisplayAlertPatch()}\n${patched}`;
}

function createGodotDisplayAlertPatch() {
  return `function __jsbradgeDisplayAlertSkipped(message) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("warn", "godot-display-alert-skipped", {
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
  if (source.includes("__jsbradgeGodotPwaDisabled")) {
    return source;
  }
  let patched = source.replace(
    /function _godot_js_pwa_cb\(p_update_cb\)\{if\("serviceWorker"in navigator\)\{try\{const cb=GodotRuntime\.get_func\(p_update_cb\);navigator\.serviceWorker\.getRegistration\(\)\.then\(GodotPWA\.updateState\.bind\(null,cb\)\)\}catch\(e\)\{GodotRuntime\.error\("Failed to assign PWA callback",e\)\}\}\}/,
    'function _godot_js_pwa_cb(p_update_cb){__jsbradgeGodotPwaDisabled("callback")}',
  );
  patched = patched.replace(
    /function _godot_js_pwa_update\(\)\{if\("serviceWorker"in navigator&&GodotPWA\.hasUpdate\)\{try\{navigator\.serviceWorker\.getRegistration\(\)\.then\(function\(reg\)\{if\(!reg\|\|!reg\.waiting\)\{return\}reg\.waiting\.postMessage\("update"\)\}\)\}catch\(e\)\{GodotRuntime\.error\(e\);return 1\}return 0\}return 1\}/,
    'function _godot_js_pwa_update(){__jsbradgeGodotPwaDisabled("update");return 1}',
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot PWA service worker usage in index.js.");
  }
  return `${createGodotPwaPatch()}\n${patched}`;
}

function createGodotPwaPatch() {
  return `function __jsbradgeGodotPwaDisabled(operation) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function" && !globalThis.__jsbradgePwaDisabledLogged) {
      globalThis.__jsbradgePwaDisabledLogged = true;
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-pwa-disabled", {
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
  if (source.includes("__jsbradgeSetGodotDocumentTitle")) {
    return source;
  }
  const patched = source.replace(
    /document\.title\s*=\s*GodotRuntime\.parseString\(p_data\)/g,
    "__jsbradgeSetGodotDocumentTitle(GodotRuntime.parseString(p_data))",
  );
  if (patched === source) {
    throw new Error("Unable to patch Godot document.title write in index.js.");
  }
  return `${createGodotDocumentTitlePatch()}\n${patched}`;
}

function createGodotDocumentTitlePatch() {
  return `function __jsbradgeSetGodotDocumentTitle(title) {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.__jsbradgeEmitRuntimeLog === "function") {
      globalThis.__jsbradgeEmitRuntimeLog("info", "godot-document-title-skipped", { title: String(title || "") });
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
    'async function instantiateAsync(binary,binaryFile,imports){if(!binary){var jsbradgeRoot=typeof globalThis!=="undefined"?globalThis:null;if(jsbradgeRoot&&typeof jsbradgeRoot.__jsbradgeInstantiateWasm==="function"){var jsbradgeResponse={url:binaryFile,arrayBuffer:async function(){var bytes=await getWasmBinary(binaryFile);var offset=bytes.byteOffset||0;var length=bytes.byteLength||0;return bytes.buffer.slice?bytes.buffer.slice(offset,offset+length):bytes.buffer}};return jsbradgeRoot.__jsbradgeInstantiateWasm(jsbradgeResponse,imports,null,binaryFile)}if(__jsbradgeCanUseEmscriptenInstantiateStreaming()){try{var response=fetch(binaryFile,{credentials:"same-origin"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err("falling back to ArrayBuffer instantiation")}}}return instantiateArrayBuffer(binaryFile,imports)}';
  if (!runtimeSource.includes("jsbradgeRoot.__jsbradgeInstantiateWasm(jsbradgeResponse,imports,null,binaryFile)")) {
    const emscriptenDlinkPatched = runtimeSource.replace(emscriptenDlinkPattern, emscriptenDlinkReplacement);
    if (emscriptenDlinkPatched !== runtimeSource) {
      runtimeSource = emscriptenDlinkPatched;
    }
  }

  const pattern =
    /if \(typeof \(WebAssembly\.instantiateStreaming\) !== 'undefined'\) \{\s*WebAssembly\.instantiateStreaming\(Promise\.resolve\(r\), imports\)\.then\(done\);\s*\} else \{\s*r\.arrayBuffer\(\)\.then\(function \(buffer\) \{\s*WebAssembly\.instantiate\(buffer, imports\)\.then\(done\);\s*\}\);\s*\}/m;
  const replacement = `var jsbradgeRoot = typeof globalThis !== 'undefined' ? globalThis : null;
\t\t\t\tif (jsbradgeRoot && typeof jsbradgeRoot.__jsbradgeInstantiateWasm === 'function') {
\t\t\t\t\tjsbradgeRoot.__jsbradgeInstantiateWasm(r, imports, onSuccess, loadPath + '.wasm');
\t\t\t\t} else if (typeof (WebAssembly.instantiateStreaming) !== 'undefined') {
\t\t\t\t\tWebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done);
\t\t\t\t} else {
\t\t\t\t\tr.arrayBuffer().then(function (buffer) {
\t\t\t\t\t\tWebAssembly.instantiate(buffer, imports).then(done);
\t\t\t\t\t});
\t\t\t\t}`;
  if (!runtimeSource.includes("__jsbradgeInstantiateWasm(r, imports, onSuccess, loadPath + '.wasm')")) {
    const patched = runtimeSource.replace(pattern, replacement);
    if (patched === runtimeSource) {
      throw new Error("Unable to patch Godot WebAssembly instantiation hook in index.js.");
    }
    runtimeSource = patched;
  }
  const streamingProbeCall = "__jsbradgeCanUseEmscriptenInstantiateStreaming()";
  const streamingProbeDefinition = "function __jsbradgeCanUseEmscriptenInstantiateStreaming()";
  if (runtimeSource.includes(streamingProbeCall) && !runtimeSource.includes(streamingProbeDefinition)) {
    runtimeSource = `${createGodotEmscriptenStreamingProbePatch()}\n${runtimeSource}`;
  }
  return runtimeSource;
}

function createGodotWebAssemblyPatch() {
  return `var WebAssembly = (function __jsbradgeGodotWebAssembly(root) {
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
    copyProperty(source, bridge, "__jsbradgePathBasedInstantiate");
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
      if (typeof wasmSource === "string" || !safeRead(source, "__jsbradgePathBasedInstantiate")) {
        return method.apply(source, arguments);
      }
      var jsbradgeWasmUrl = getWasmSourceUrl(wasmSource);
      var instantiateWasm = safeRead(root, "__jsbradgeInstantiateWasm");
      if (jsbradgeWasmUrl && typeof instantiateWasm === "function") {
        var jsbradgeResponse = createWasmResponse(wasmSource, jsbradgeWasmUrl);
        return instantiateWasm(jsbradgeResponse, imports, null, jsbradgeWasmUrl);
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
      arrayBuffer: function jsbradgeArrayBufferFromWasmSource() {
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
    var resolver = safeRead(root, "__jsbradgeResolveWasmBufferUrl");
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
      if (wasmSource && wasmSource.__jsbradgeWasmUrl) {
        return String(wasmSource.__jsbradgeWasmUrl);
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    try {
      if (wasmSource && wasmSource.buffer && wasmSource.buffer.__jsbradgeWasmUrl) {
        return String(wasmSource.buffer.__jsbradgeWasmUrl);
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
      if (root && typeof root.__jsbradgeEmitRuntimeLog === "function") {
        root.__jsbradgeEmitRuntimeLog(level, source, detail);
      }
    } catch (error) {
      // Startup diagnostics must stay best-effort.
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);`;
}

function createGodotNavigatorPatch() {
  return `var navigator = (function __jsbradgeGodotNavigator(root) {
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
  const hasPreloaderStreamErrorPatch = text.includes("__jsbradgeReportGodotPreloaderStreamError");
  const hasLegacyPreloaderStream = hasLegacyGodotPreloaderStream(text);
  return {
    hasWasmInstantiationPatch: text.includes("__jsbradgeInstantiateWasm"),
    hasAudioWorkletDisablePatch: text.includes("__jsbradgeGodotAudioWorkletDisabled"),
    hasImeDomPatch: text.includes("__jsbradgeGodotImeInitSkipped"),
    hasRenderDiagnosticsPatch: text.includes("__jsbradgeGodotRenderDiag"),
    hasWebGLProbePatch: text.includes("__jsbradgeGodotHasWebGL"),
    hasWebGLCapabilitiesPatch: text.includes("__jsbradgeCollectWebGLCapabilities"),
    hasShaderSourceProfilePatch: text.includes("__jsbradgePatchGodotMiniGameShaderSource"),
    hasShaderCompileDiagnosticsPatch: text.includes("__jsbradgeReportShaderCompileStatus"),
    hasProgramLinkDiagnosticsPatch: text.includes("__jsbradgeReportProgramLinkStatus"),
    hasDirectScreenCanvasPatch: text.includes("__jsbradgePrepareGodotWebGLContextAttributes"),
    hasFetchAbortPatch: text.includes("__jsbradgeAbortGodotFetchResponse"),
    hasDisplayAlertPatch: text.includes("__jsbradgeDisplayAlertSkipped"),
    hasPwaDisablePatch: text.includes("__jsbradgeGodotPwaDisabled"),
    hasWebGLContextCreationPatch: text.includes("__jsbradgeCreateGodotWebGLContext"),
    hasCanvasTargetResolverPatch: text.includes("__jsbradgeResolveGodotCanvasTarget"),
    hasEngineCompatPatch: text.includes("__jsbradgeInstallGodotEngineCompat"),
    hasMainPackPreloadPatch: text.includes("__jsbradgePreloadGodotMainPack"),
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
  listGodotWebMiniGamePatchRegistry,
  patchGodotRuntimeJs,
  patchGodotMiniGameShaderSource,
  inspectPatchedGodotRuntime,
  validateGodotWebMiniGameTemplate,
};
