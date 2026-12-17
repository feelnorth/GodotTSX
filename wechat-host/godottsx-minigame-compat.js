(function installGodotTSXMiniGameCompat(root) {
  "use strict";

  // BEGIN GENERATED GDCLASS HOOKS
  const gdclassHooks = {
    start: ["_ready"],
    update: ["_process"],
    physics_update: ["_physics_process"],
    input: ["_input"],
    exit_tree: ["_exit_tree"],
    notification: ["_notification"],
  };
  // END GENERATED GDCLASS HOOKS
  const compatVersion = "0.1.0";
  const resourceRoot = "godottsx_minigame_js_resources";
  const wx = root.wx || null;
  const localRequire = typeof require === "function" ? require : null;

  safeSetDefault(root, "global", root);
  safeSetDefault(root, "__tgjsEvalScript", typeof eval === "undefined" ? function noopEval() {} : eval);

  if (typeof root.require === "function") {
    safeSetDefault(root, "wxRequire", root.require.bind(root));
  } else if (localRequire) {
    safeSetDefault(root, "wxRequire", function adapterScopedRequire(modulePath) {
      const normalized = String(modulePath || "").replace(/\\/g, "/").replace(/^\.\//, "");
      return localRequire("../" + normalized);
    });
  }

  safeSetDefault(root, "__tgjsSetPromiseRejectCallback", function setPromiseRejectCallback(callback) {
    if (typeof callback !== "function") {
      return;
    }
    if (wx && typeof wx.onUnhandledRejection === "function") {
      wx.onUnhandledRejection(callback);
      return;
    }
    if (typeof root.addEventListener === "function") {
      root.addEventListener("unhandledrejection", callback);
    }
  });

  safeSetDefault(root, "__godottsxLoadMiniGameModule", function loadMiniGameModule(fileName) {
    if (typeof root.wxRequire !== "function" && !localRequire) {
      throw new Error("GodotTSX 小游戏模块加载缺少 wxRequire。");
    }
    const normalizedFileName = String(fileName || "").replace(/^\/+/, "");
    const resourcePath = resourceRoot + "/" + (normalizedFileName.endsWith(".js") ? normalizedFileName : normalizedFileName + ".js");
    const modulePath = !root.wx ? "./" + resourcePath : resourcePath;
    let primaryError = null;
    if (typeof root.wxRequire === "function") {
      const requireCandidates = modulePath === resourcePath ? [resourcePath, "./" + resourcePath] : [modulePath, resourcePath];
      for (let i = 0; i < requireCandidates.length; i += 1) {
        try {
          return root.wxRequire(requireCandidates[i]);
        } catch (error) {
          if (!primaryError) {
            primaryError = error;
          }
        }
      }
    }
    if (localRequire) {
      try {
        return localRequire("../" + resourcePath);
      } catch (fallbackError) {
        if (!primaryError) {
          primaryError = fallbackError;
        }
      }
    }
    emitRuntimeLog("warn", "minigame-module-load-failed", {
      requested: normalizedFileName,
      modulePath,
      message: primaryError && primaryError.message ? String(primaryError.message) : String(primaryError || ""),
    });
    throw new Error(
      "无法加载 GodotTSX 小游戏模块：" + normalizedFileName + "；路径：" + modulePath +
        "；原因：" + (primaryError && primaryError.message ? String(primaryError.message) : String(primaryError || "未知错误")),
    );
  });

  let activeBehaviourHost = null;
  let activeBehaviourRuntimeId = 0;
  let activeBehaviourBridge = null;
  let hasAnyPhysicsUpdateBehaviour = false;
  let fastZeroArgUpdateHandle = "";
  let fastZeroArgUpdateHandleToken = "";
  let fastZeroArgUpdatePayload = null;
  const EMPTY_FAST_ARGS = Object.freeze([]);
  const directSlotHandles = [];
  const directSlotEntries = [];
  let pendingGodotEvents = [];
  let retryTimerScheduled = false;

  function mirrorGlobal(name, value) {
    safeSetDefault(root, name, value);
    if (root && root.window && typeof root.window === "object") {
      safeSetDefault(root.window, name, value);
    }
    if (root && root.GameGlobal && typeof root.GameGlobal === "object") {
      safeSetDefault(root.GameGlobal, name, value);
    }
    if (typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object") {
      safeSetDefault(GameGlobal, name, value);
    }
  }

  function isUtf8LabelSupported(label) {
    const normalized = String(label || "utf-8").trim().toLowerCase();
    return (
      normalized === "utf-8" ||
      normalized === "utf8" ||
      normalized === "unicode-1-1-utf-8" ||
      normalized === "unicode11utf8" ||
      normalized === "unicode20utf8" ||
      normalized === "x-unicode20utf8"
    );
  }

  function readCodePointAt(str, index) {
    const hi = str.charCodeAt(index);
    if (hi >= 0xd800 && hi <= 0xdbff && index + 1 < str.length) {
      const lo = str.charCodeAt(index + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        return { cp: 0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00), step: 2 };
      }
      return { cp: 0xfffd, step: 1 };
    }
    if (hi >= 0xdc00 && hi <= 0xdfff) {
      return { cp: 0xfffd, step: 1 };
    }
    return { cp: hi, step: 1 };
  }

  function encodeUtf8Bytes(input) {
    const str = input === undefined ? "" : String(input);
    const out = new Uint8Array(str.length * 3);
    let written = 0;
    for (let i = 0; i < str.length;) {
      const next = readCodePointAt(str, i);
      const cp = next.cp;
      i += next.step;
      if (cp <= 0x7f) {
        out[written++] = cp;
      } else if (cp <= 0x7ff) {
        out[written++] = 0xc0 | (cp >> 6);
        out[written++] = 0x80 | (cp & 0x3f);
      } else if (cp <= 0xffff) {
        out[written++] = 0xe0 | (cp >> 12);
        out[written++] = 0x80 | ((cp >> 6) & 0x3f);
        out[written++] = 0x80 | (cp & 0x3f);
      } else {
        out[written++] = 0xf0 | (cp >> 18);
        out[written++] = 0x80 | ((cp >> 12) & 0x3f);
        out[written++] = 0x80 | ((cp >> 6) & 0x3f);
        out[written++] = 0x80 | (cp & 0x3f);
      }
    }
    return out.subarray(0, written);
  }

  function toReadableUint8View(input) {
    if (input instanceof Uint8Array) {
      return input;
    }
    if (input && typeof input === "object" && ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    const tag = Object.prototype.toString.call(input);
    if (
      input instanceof ArrayBuffer ||
      tag === "[object ArrayBuffer]" ||
      (typeof SharedArrayBuffer === "function" && input instanceof SharedArrayBuffer) ||
      tag === "[object SharedArrayBuffer]"
    ) {
      return new Uint8Array(input);
    }
    throw new TypeError("Failed to execute 'decode' on 'TextDecoder': The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
  }

  function decodeUtf8Buffer(bytes, fatal, ignoreBom) {
    let start = 0;
    const len = bytes.length;
    if (!ignoreBom && len >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      start = 3;
    }
    let out = "";
    let i = start;
    while (i < len) {
      const b0 = bytes[i];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
        i += 1;
        continue;
      }
      if (b0 >= 0xc2 && b0 <= 0xdf) {
        if (i + 1 < len && (bytes[i + 1] & 0xc0) === 0x80) {
          out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
          i += 2;
          continue;
        }
        if (fatal) throw new TypeError("The encoded data was not valid for encoding utf-8.");
        out += "\ufffd";
        i += 1;
        continue;
      }
      if (b0 >= 0xe0 && b0 <= 0xef) {
        if (i + 2 < len) {
          const b1 = bytes[i + 1];
          const b2 = bytes[i + 2];
          const validB1 = b0 === 0xe0
            ? (b1 >= 0xa0 && b1 <= 0xbf)
            : b0 === 0xed
              ? (b1 >= 0x80 && b1 <= 0x9f)
              : ((b1 & 0xc0) === 0x80);
          if (validB1 && (b2 & 0xc0) === 0x80) {
            out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
            i += 3;
            continue;
          }
        }
        if (fatal) throw new TypeError("The encoded data was not valid for encoding utf-8.");
        out += "\ufffd";
        i += 1;
        continue;
      }
      if (b0 >= 0xf0 && b0 <= 0xf4) {
        if (i + 3 < len) {
          const b1 = bytes[i + 1];
          const b2 = bytes[i + 2];
          const b3 = bytes[i + 3];
          const validB1 = b0 === 0xf0
            ? (b1 >= 0x90 && b1 <= 0xbf)
            : b0 === 0xf4
              ? (b1 >= 0x80 && b1 <= 0x8f)
              : ((b1 & 0xc0) === 0x80);
          if (validB1 && (b2 & 0xc0) === 0x80 && (b3 & 0xc0) === 0x80) {
            const cp = (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
            out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
            i += 4;
            continue;
          }
        }
        if (fatal) throw new TypeError("The encoded data was not valid for encoding utf-8.");
        out += "\ufffd";
        i += 1;
        continue;
      }
      if (fatal) throw new TypeError("The encoded data was not valid for encoding utf-8.");
      out += "\ufffd";
      i += 1;
    }
    return out;
  }

  function installMiniGameTextCodecCompat() {
    if (typeof root.TextEncoder !== "function") {
      const MiniTextEncoder = function TextEncoder() {
        if (!(this instanceof MiniTextEncoder)) {
          throw new TypeError("Failed to construct 'TextEncoder': Please use the 'new' operator.");
        }
        this.encoding = "utf-8";
      };
      MiniTextEncoder.prototype.encode = function encode(input) {
        return new Uint8Array(encodeUtf8Bytes(input));
      };
      MiniTextEncoder.prototype.encodeInto = function encodeInto(source, destination) {
        if (!(destination instanceof Uint8Array)) {
          throw new TypeError("Failed to execute 'encodeInto' on 'TextEncoder': parameter 2 is not of type 'Uint8Array'.");
        }
        const str = source === undefined ? "" : String(source);
        let read = 0;
        let written = 0;
        const limit = destination.length;
        for (let i = 0; i < str.length;) {
          const next = readCodePointAt(str, i);
          const cp = next.cp;
          const need = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
          if (written + need > limit) {
            break;
          }
          if (need === 1) {
            destination[written++] = cp;
          } else if (need === 2) {
            destination[written++] = 0xc0 | (cp >> 6);
            destination[written++] = 0x80 | (cp & 0x3f);
          } else if (need === 3) {
            destination[written++] = 0xe0 | (cp >> 12);
            destination[written++] = 0x80 | ((cp >> 6) & 0x3f);
            destination[written++] = 0x80 | (cp & 0x3f);
          } else {
            destination[written++] = 0xf0 | (cp >> 18);
            destination[written++] = 0x80 | ((cp >> 12) & 0x3f);
            destination[written++] = 0x80 | ((cp >> 6) & 0x3f);
            destination[written++] = 0x80 | (cp & 0x3f);
          }
          i += next.step;
          read += next.step;
        }
        return { read: read, written: written };
      };
      mirrorGlobal("TextEncoder", MiniTextEncoder);
    }

    if (typeof root.TextDecoder !== "function") {
      const MiniTextDecoder = function TextDecoder(label, options) {
        if (!(this instanceof MiniTextDecoder)) {
          throw new TypeError("Failed to construct 'TextDecoder': Please use the 'new' operator.");
        }
        if (label !== undefined && !isUtf8LabelSupported(label)) {
          throw new RangeError("Failed to construct 'TextDecoder': The encoding label provided is not supported.");
        }
        const opts = options && typeof options === "object" ? options : {};
        this.encoding = "utf-8";
        this.fatal = Boolean(opts.fatal);
        this.ignoreBOM = Boolean(opts.ignoreBOM);
      };
      MiniTextDecoder.prototype.decode = function decode(input, options) {
        if (options !== undefined && options !== null && typeof options !== "object") {
          throw new TypeError("Failed to execute 'decode' on 'TextDecoder': parameter 2 is not of type 'TextDecodeOptions'.");
        }
        if (input === undefined || input === null) {
          return "";
        }
        return decodeUtf8Buffer(toReadableUint8View(input), this.fatal, this.ignoreBOM);
      };
      mirrorGlobal("TextDecoder", MiniTextDecoder);
    }
  }

  installMiniGameTextCodecCompat();
  const sharedUtf8Decoder = typeof root.TextDecoder === "function"
    ? new root.TextDecoder("utf-8")
    : typeof TextDecoder === "function"
      ? new TextDecoder("utf-8")
      : null;

  function decodeUtf8View(heapU8, ptr, len) {
    if (!heapU8 || len <= 0) {
      return "";
    }
    const start = ptr >>> 0;
    const end = start + (len | 0);
    if (sharedUtf8Decoder) {
      return sharedUtf8Decoder.decode(heapU8.subarray(start, end));
    }
    let asciiOnly = true;
    for (let i = start; i < end; i += 1) {
      if (heapU8[i] >= 0x80) {
        asciiOnly = false;
        break;
      }
    }
    if (asciiOnly) {
      let out = "";
      for (let i = start; i < end; i += 4096) {
        const sliceEnd = i + 4096 < end ? i + 4096 : end;
        out += String.fromCharCode.apply(null, heapU8.subarray(i, sliceEnd));
      }
      return out;
    }
    let text = "";
    let i = start;
    while (i < end) {
      const b0 = heapU8[i++];
      if (b0 < 0x80) {
        text += String.fromCharCode(b0);
      } else if ((b0 & 0xe0) === 0xc0 && i < end) {
        text += String.fromCharCode(((b0 & 0x1f) << 6) | (heapU8[i++] & 0x3f));
      } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
        const b1 = heapU8[i++] & 0x3f;
        const b2 = heapU8[i++] & 0x3f;
        text += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
      } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
        const b1 = heapU8[i++] & 0x3f;
        const b2 = heapU8[i++] & 0x3f;
        const b3 = heapU8[i++] & 0x3f;
        const cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000;
        text += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return text;
  }

  function onAsyncBehaviourError(error) {
    emitRuntimeLog("error", "minigame-ts-behaviour-error", {
      message: error && error.message ? String(error.message) : String(error || ""),
      stack: error && error.stack ? String(error.stack) : "",
    });
  }

  function encodeAsciiBytes(text) {
    const str = String(text || "");
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i += 1) {
      bytes[i] = str.charCodeAt(i) & 0xff;
    }
    return bytes;
  }

  function dispatchFastUpdateZeroAlloc() {
    if (
      !activeBehaviourHost ||
      !activeBehaviourBridge ||
      pendingGodotEvents.length !== 0 ||
      !fastZeroArgUpdateHandle
    ) {
      return false;
    }
    const operation = activeBehaviourHost.dispatchNativeTypedLifecycle(
      fastZeroArgUpdateHandle,
      2,
      EMPTY_FAST_ARGS,
      fastZeroArgUpdatePayload,
    );
    if (operation && typeof operation.then === "function") {
      operation.catch(onAsyncBehaviourError);
    }
    return true;
  }

  function installWebFastInputHost(bridge) {
    if (!bridge) {
      return;
    }
    try {
      const fastSingletonHost = {
        boolInt1: typeof bridge.callSingletonTypedMethodInt1 === "function"
          ? function boolInt1(classId, methodId, arg0) {
              return bridge.callSingletonTypedMethodInt1(classId, methodId, arg0) ? 1 : 0;
            }
          : function boolInt1(classId, methodId, arg0) {
              return bridge.callSingletonTypedMethod(classId, methodId, [arg0]) ? 1 : 0;
            },
      };
      mirrorGlobal("__godottsxTypedGodot", bridge);
      mirrorGlobal("__godottsxFastSingletonHost", fastSingletonHost);
    } catch (error) {
      // Fast input host installation must stay best-effort.
    }
  }

  function refreshLifecycleFastPaths(host) {
    directSlotEntries.length = 0;
    if (!host || !host.instances || typeof host.instances.entries !== "function") {
      hasAnyPhysicsUpdateBehaviour = true;
      fastZeroArgUpdateHandle = "";
      fastZeroArgUpdateHandleToken = "";
      fastZeroArgUpdatePayload = null;
      root.__godottsxFastUpdateMeta = null;
      return;
    }
    if (typeof host.syncSlotsToInstances === "function") {
      try {
        host.syncSlotsToInstances();
      } catch (error) {
        // Ignore slot sync failure on custom mock hosts.
      }
    }
    let foundPhysics = false;
    let updateInstanceCount = 0;
    let soloUpdateHandle = "";
    let soloUpdateInstance = null;
    for (const entry of host.instances.entries()) {
      const handle = entry[0];
      const record = entry[1];
      const instance = record && record.instance;
      if (instance) {
        if (typeof instance[gdclassHooks.update[0]] === "function") {
          updateInstanceCount += 1;
          soloUpdateHandle = String(handle || "");
          soloUpdateInstance = instance;
        }
        if (typeof (instance[gdclassHooks.physics_update[0]]) === "function") {
          foundPhysics = true;
        }
      }
    }
    hasAnyPhysicsUpdateBehaviour = foundPhysics;
    if (
      updateInstanceCount === 1 &&
      soloUpdateHandle &&
      soloUpdateInstance &&
      soloUpdateInstance[gdclassHooks.update[0]].length === 0 &&
      typeof host.dispatchNativeTypedLifecycle === "function"
    ) {
      fastZeroArgUpdateHandle = soloUpdateHandle;
      fastZeroArgUpdateHandleToken = '"handle":"' + soloUpdateHandle + '"';
      fastZeroArgUpdatePayload = Object.freeze({
        methodId: 2,
        handle: soloUpdateHandle,
      });
      root.__godottsxFastUpdateMeta = {
        handleBytes: encodeAsciiBytes(fastZeroArgUpdateHandleToken),
        dispatch: dispatchFastUpdateZeroAlloc,
      };
    } else {
      fastZeroArgUpdateHandle = "";
      fastZeroArgUpdateHandleToken = "";
      fastZeroArgUpdatePayload = null;
      root.__godottsxFastUpdateMeta = null;
    }
  }

  safeSetDefault(root, "__godottsxCanSkipPhysicsUpdate", function canSkipPhysicsUpdate() {
    return Boolean(activeBehaviourHost && !hasAnyPhysicsUpdateBehaviour && pendingGodotEvents.length === 0);
  });

  safeSetDefault(root, "__godottsxTryFastUpdateTick", function tryFastUpdateTick(rawEvent) {
    if (
      !activeBehaviourHost ||
      !activeBehaviourBridge ||
      pendingGodotEvents.length !== 0 ||
      !fastZeroArgUpdateHandle ||
      typeof rawEvent !== "string" ||
      rawEvent.indexOf('"type":"godot.behaviour.update"') < 0 ||
      rawEvent.indexOf(fastZeroArgUpdateHandleToken) < 0
    ) {
      return false;
    }
    const operation = activeBehaviourHost.dispatchNativeTypedLifecycle(
      fastZeroArgUpdateHandle,
      2,
      EMPTY_FAST_ARGS,
      fastZeroArgUpdatePayload,
    );
    if (operation && typeof operation.then === "function") {
      operation.catch(onAsyncBehaviourError);
    }
    return true;
  });

  function resolveDirectSlotEntry(slotId) {
    const existing = directSlotEntries[slotId];
    if (existing) {
      return existing;
    }
    const handle = directSlotHandles[slotId];
    if (!handle || !activeBehaviourHost || !activeBehaviourHost.instances) {
      return null;
    }
    const record = activeBehaviourHost.instances.get(handle);
    const instance = record && record.instance;
    if (!instance || record.destroying) {
      return null;
    }
    const updateFn = instance[gdclassHooks.update[0]];
    const physicsFn = instance[gdclassHooks.physics_update[0]];
    const entry = {
      handle,
      instance,
      record,
      updateFn,
      updateZeroArg: Boolean(updateFn && updateFn.length === 0),
      physicsFn,
      physicsZeroArg: Boolean(physicsFn && physicsFn.length === 0),
    };
    directSlotEntries[slotId] = entry;
    return entry;
  }

  let cachedBinViewBuffer = null;
  let cachedBinDataView = null;

  function getSignalBinDataView(heapU8) {
    const buf = heapU8.buffer;
    if (cachedBinViewBuffer !== buf) {
      cachedBinViewBuffer = buf;
      cachedBinDataView = new DataView(buf);
    }
    return cachedBinDataView;
  }

  function decodeBinString(heapU8, start, byteLen) {
    if (byteLen <= 0) {
      return "";
    }
    if (byteLen <= 64) {
      let ascii = true;
      for (let i = 0; i < byteLen; i += 1) {
        if (heapU8[start + i] >= 0x80) {
          ascii = false;
          break;
        }
      }
      if (ascii) {
        let out = "";
        for (let i = 0; i < byteLen; i += 1) {
          out += String.fromCharCode(heapU8[start + i]);
        }
        return out;
      }
    }
    return decodeUtf8View(heapU8, start, byteLen);
  }

  function decodeGodotSignalBinFrame(heapU8, ptr, len, bridge, fallbackTransientHandles, outRefHandles, outPendingFinalizers) {
    const base = (ptr >>> 0) + (heapU8.byteOffset >>> 0);
    const end = base + (len | 0);
    if (!heapU8 || len < 16 || end > heapU8.buffer.byteLength) {
      throw new Error("JSB_SIGNAL_BIN_TRUNCATED：二进制信号帧头长度不足。");
    }
    const dv = getSignalBinDataView(heapU8);
    const rawU8 = heapU8.byteOffset === 0 ? heapU8 : new Uint8Array(heapU8.buffer);
    const magic = dv.getUint32(base, true);
    if (magic !== 0x4e494247) {
      throw new Error("JSB_SIGNAL_BIN_MAGIC：二进制信号帧魔数无效 0x" + magic.toString(16));
    }
    const version = rawU8[base + 4];
    if (version !== 1) {
      throw new Error("JSB_SIGNAL_BIN_VERSION：不支持的二进制信号帧版本 " + version);
    }
    const flags = rawU8[base + 5];
    const argCount = dv.getUint16(base + 6, true);
    let pos = base + 8;

    function readStr() {
      if (pos + 4 > end) throw new Error("JSB_SIGNAL_BIN_EOF：字符串长度越界。");
      const slen = dv.getUint32(pos, true);
      pos += 4;
      if (pos + slen > end) throw new Error("JSB_SIGNAL_BIN_EOF：字符串内容越界。");
      const s = decodeBinString(rawU8, pos, slen);
      pos += slen;
      return s;
    }

    function readF64() {
      if (pos + 8 > end) throw new Error("JSB_SIGNAL_BIN_EOF：双精度浮点越界。");
      const v = dv.getFloat64(pos, true);
      pos += 8;
      return v;
    }

    function readI32() {
      if (pos + 4 > end) throw new Error("JSB_SIGNAL_BIN_EOF：32 位有符号整数越界。");
      const v = dv.getInt32(pos, true);
      pos += 4;
      return v;
    }

    function readU32() {
      if (pos + 4 > end) throw new Error("JSB_SIGNAL_BIN_EOF：32 位无符号整数越界。");
      const v = dv.getUint32(pos, true);
      pos += 4;
      return v;
    }

    function readVec2(sdk) {
      const x = readF64();
      const y = readF64();
      return sdk && typeof sdk.Vector2 === "function" ? new sdk.Vector2(x, y) : { __godotType: "Vector2", x, y };
    }

    function readVec2i(sdk) {
      const x = readI32();
      const y = readI32();
      return sdk && typeof sdk.Vector2i === "function" ? new sdk.Vector2i(x, y) : { __godotType: "Vector2i", x, y };
    }

    function readVec3(sdk) {
      const x = readF64();
      const y = readF64();
      const z = readF64();
      return sdk && typeof sdk.Vector3 === "function" ? new sdk.Vector3(x, y, z) : { __godotType: "Vector3", x, y, z };
    }

    function readVec3i(sdk) {
      const x = readI32();
      const y = readI32();
      const z = readI32();
      return sdk && typeof sdk.Vector3i === "function" ? new sdk.Vector3i(x, y, z) : { __godotType: "Vector3i", x, y, z };
    }

    function readVec4(sdk) {
      const x = readF64();
      const y = readF64();
      const z = readF64();
      const w = readF64();
      return sdk && typeof sdk.Vector4 === "function" ? new sdk.Vector4(x, y, z, w) : { __godotType: "Vector4", x, y, z, w };
    }

    function readVec4i(sdk) {
      const x = readI32();
      const y = readI32();
      const z = readI32();
      const w = readI32();
      return sdk && typeof sdk.Vector4i === "function" ? new sdk.Vector4i(x, y, z, w) : { __godotType: "Vector4i", x, y, z, w };
    }

    function readColor(sdk) {
      const r = readF64();
      const g = readF64();
      const b = readF64();
      const a = readF64();
      return sdk && typeof sdk.Color === "function" ? new sdk.Color(r, g, b, a) : { __godotType: "Color", r, g, b, a };
    }

    function readBasis(sdk) {
      const x = readVec3(sdk);
      const y = readVec3(sdk);
      const z = readVec3(sdk);
      return sdk && typeof sdk.Basis === "function" ? new sdk.Basis(x, y, z) : { __godotType: "Basis", x, y, z };
    }

    const sdk = activeGodotSdk;

    function readValue(depth) {
      if (depth > 14 || pos >= end) {
        throw new Error("JSB_SIGNAL_BIN_EOF：值类型标签越界或嵌套过深。");
      }
      const tag = rawU8[pos++];
      switch (tag) {
        case 0: // BIN_NIL
          return null;
        case 1: { // BIN_BOOL
          if (pos >= end) throw new Error("JSB_SIGNAL_BIN_EOF：布尔值越界。");
          return rawU8[pos++] !== 0;
        }
        case 2: { // BIN_INT64
          if (pos + 8 > end) throw new Error("JSB_SIGNAL_BIN_EOF：64 位整数越界。");
          const lo = dv.getUint32(pos, true);
          const hi = dv.getInt32(pos + 4, true);
          pos += 8;
          if (hi >= -0x200000 && hi <= 0x1fffff) {
            const num = hi * 4294967296 + lo;
            if (num >= -9007199254740991 && num <= 9007199254740991) {
              return num;
            }
          }
          if (typeof BigInt === "function") {
            return (BigInt(hi) << 32n) | BigInt(lo);
          }
          return hi * 4294967296 + lo;
        }
        case 3: // BIN_FLOAT64
          return readF64();
        case 4: // BIN_STRING (String / StringName / NodePath)
          return readStr();
        case 5: { // BIN_OBJECT
          if (pos + 13 > end) throw new Error("JSB_SIGNAL_BIN_EOF：对象引用越界。");
          const classId = dv.getUint32(pos, true);
          const lo = dv.getUint32(pos + 4, true);
          const hi = dv.getUint32(pos + 8, true);
          const isRefCounted = rawU8[pos + 12] !== 0;
          pos += 13;
          const handle = hi <= 0x1fffff
            ? (hi * 4294967296 + lo)
            : (typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo));
          if (isRefCounted && Array.isArray(outRefHandles)) {
            outRefHandles.push(handle);
          }
          if (bridge && typeof bridge.wrapTypedObject === "function" && Number(handle) > 0) {
            const rawHandle = bridge.wrapTypedObject(classId >>> 0, handle);
            if (isRefCounted) {
              if (Array.isArray(outPendingFinalizers)) {
                outPendingFinalizers.push({ rawHandle, handle });
              } else if (refCountedFinalizationRegistry && rawHandle && typeof rawHandle === "object") {
                const runtimeId = Number(bridge.runtimeId) >>> 0;
                const handleKey = String(runtimeId) + ":" + String(handle);
                if (!registeredRefCountedHandles.has(handleKey)) {
                  registeredRefCountedHandles.add(handleKey);
                  refCountedFinalizationRegistry.register(rawHandle, {
                    key: handleKey,
                    bridge,
                    handle,
                  });
                }
              } else if (Array.isArray(fallbackTransientHandles)) {
                fallbackTransientHandles.push(handle);
              }
            }
            return wrapHandleAsTypedObject(rawHandle);
          }
          return {
            __godottsxBackendTypedObjectRef: true,
            typedClassId: classId,
            typedObjectHandle: handle,
            typedObjectHandleLo: lo,
            typedObjectHandleHi: hi,
            ...(isRefCounted ? { refCounted: true } : {}),
            dispatcherContract: "native-typed-binding",
          };
        }
        case 6: // BIN_VECTOR2
          return readVec2(sdk);
        case 7: // BIN_VECTOR2I
          return readVec2i(sdk);
        case 8: // BIN_VECTOR3
          return readVec3(sdk);
        case 9: // BIN_VECTOR3I
          return readVec3i(sdk);
        case 10: // BIN_VECTOR4
          return readVec4(sdk);
        case 11: // BIN_VECTOR4I
          return readVec4i(sdk);
        case 12: { // BIN_RECT2
          const position = readVec2(sdk);
          const size = readVec2(sdk);
          return sdk && typeof sdk.Rect2 === "function" ? new sdk.Rect2(position, size) : { __godotType: "Rect2", position, size };
        }
        case 13: { // BIN_RECT2I
          const position = readVec2i(sdk);
          const size = readVec2i(sdk);
          return sdk && typeof sdk.Rect2i === "function" ? new sdk.Rect2i(position, size) : { __godotType: "Rect2i", position, size };
        }
        case 14: // BIN_COLOR
          return readColor(sdk);
        case 15: { // BIN_QUATERNION
          const x = readF64();
          const y = readF64();
          const z = readF64();
          const w = readF64();
          return sdk && typeof sdk.Quaternion === "function" ? new sdk.Quaternion(x, y, z, w) : { __godotType: "Quaternion", x, y, z, w };
        }
        case 16: { // BIN_AABB
          const position = readVec3(sdk);
          const size = readVec3(sdk);
          return sdk && typeof sdk.AABB === "function" ? new sdk.AABB(position, size) : { __godotType: "AABB", position, size };
        }
        case 17: { // BIN_PLANE
          const normal = readVec3(sdk);
          const d = readF64();
          return sdk && typeof sdk.Plane === "function" ? new sdk.Plane(normal, d) : { __godotType: "Plane", normal, d };
        }
        case 18: // BIN_BASIS
          return readBasis(sdk);
        case 19: { // BIN_TRANSFORM2D
          const x = readVec2(sdk);
          const y = readVec2(sdk);
          const origin = readVec2(sdk);
          return sdk && typeof sdk.Transform2D === "function" ? new sdk.Transform2D(x, y, origin) : { __godotType: "Transform2D", x, y, origin };
        }
        case 20: { // BIN_TRANSFORM3D
          const basis = readBasis(sdk);
          const origin = readVec3(sdk);
          return sdk && typeof sdk.Transform3D === "function" ? new sdk.Transform3D(basis, origin) : { __godotType: "Transform3D", basis, origin };
        }
        case 21: { // BIN_PROJECTION
          const x = readVec4(sdk);
          const y = readVec4(sdk);
          const z = readVec4(sdk);
          const w = readVec4(sdk);
          return sdk && typeof sdk.Projection === "function" ? new sdk.Projection(x, y, z, w) : { __godotType: "Projection", x, y, z, w };
        }
        case 22: { // BIN_RID
          if (pos + 9 > end) throw new Error("JSB_SIGNAL_BIN_EOF：RID 数据越界。");
          const lo = dv.getUint32(pos, true);
          const hi = dv.getUint32(pos + 4, true);
          const valid = rawU8[pos + 8] !== 0;
          pos += 9;
          const ridId = typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo);
          return sdk && typeof sdk.RidVariant === "function" ? new sdk.RidVariant(ridId, valid) : { __godotType: "RID", id: ridId, valid };
        }
        case 23: { // BIN_CALLABLE
          if (pos >= end) throw new Error("JSB_SIGNAL_BIN_EOF：Callable 数据越界。");
          const hasTarget = rawU8[pos++] !== 0;
          const target = hasTarget ? readValue(depth + 1) : null;
          const method = readStr();
          return sdk && typeof sdk.CallableVariant === "function"
            ? new sdk.CallableVariant(target, method)
            : { __godotType: "Callable", target, method };
        }
        case 24: { // BIN_SIGNAL
          if (pos >= end) throw new Error("JSB_SIGNAL_BIN_EOF：Signal 数据越界。");
          const hasTarget = rawU8[pos++] !== 0;
          const target = hasTarget ? readValue(depth + 1) : null;
          const sigName = readStr();
          return sdk && typeof sdk.SignalVariant === "function"
            ? new sdk.SignalVariant(target, sigName)
            : { __godotType: "Signal", target, signalName: sigName };
        }
        case 25: { // BIN_ARRAY
          const count = readU32();
          const arr = new Array(count);
          for (let i = 0; i < count; i += 1) {
            arr[i] = readValue(depth + 1);
          }
          return arr;
        }
        case 26: { // BIN_DICTIONARY
          const count = readU32();
          const obj = {};
          for (let i = 0; i < count; i += 1) {
            const k = readStr();
            obj[k] = readValue(depth + 1);
          }
          if (typeof obj.__godotType === "string") {
            return hydrateEncodedGodotValueType(obj, sdk);
          }
          return obj;
        }
        case 27: { // BIN_PACKED_BYTE_ARRAY
          const count = readU32();
          if (pos + count > end) throw new Error("JSB_SIGNAL_BIN_EOF：PackedByteArray 数据越界。");
          const out = new Uint8Array(count);
          out.set(rawU8.subarray(pos, pos + count));
          pos += count;
          return out;
        }
        case 28: { // BIN_PACKED_INT32_ARRAY
          const count = readU32();
          const bytes = count * 4;
          if (pos + bytes > end) throw new Error("JSB_SIGNAL_BIN_EOF：PackedInt32Array 数据越界。");
          const out = new Int32Array(count);
          for (let i = 0; i < count; i += 1) out[i] = dv.getInt32(pos + i * 4, true);
          pos += bytes;
          return out;
        }
        case 29: { // BIN_PACKED_INT64_ARRAY
          const count = readU32();
          const bytes = count * 8;
          if (pos + bytes > end) throw new Error("JSB_SIGNAL_BIN_EOF：PackedInt64Array 数据越界。");
          if (typeof BigInt64Array === "function" && typeof BigInt === "function") {
            const out = new BigInt64Array(count);
            for (let i = 0; i < count; i += 1) {
              const lo = dv.getUint32(pos + i * 8, true);
              const hi = dv.getInt32(pos + i * 8 + 4, true);
              out[i] = (BigInt(hi) << 32n) | BigInt(lo);
            }
            pos += bytes;
            return out;
          }
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) {
            const lo = dv.getUint32(pos + i * 8, true);
            const hi = dv.getInt32(pos + i * 8 + 4, true);
            out[i] = hi * 4294967296 + lo;
          }
          pos += bytes;
          return out;
        }
        case 30: { // BIN_PACKED_FLOAT32_ARRAY
          const count = readU32();
          const bytes = count * 4;
          if (pos + bytes > end) throw new Error("JSB_SIGNAL_BIN_EOF：PackedFloat32Array 数据越界。");
          const out = new Float32Array(count);
          for (let i = 0; i < count; i += 1) out[i] = dv.getFloat32(pos + i * 4, true);
          pos += bytes;
          return out;
        }
        case 31: { // BIN_PACKED_FLOAT64_ARRAY
          const count = readU32();
          const bytes = count * 8;
          if (pos + bytes > end) throw new Error("JSB_SIGNAL_BIN_EOF：PackedFloat64Array 数据越界。");
          const out = new Float64Array(count);
          for (let i = 0; i < count; i += 1) out[i] = dv.getFloat64(pos + i * 8, true);
          pos += bytes;
          return out;
        }
        case 32: { // BIN_PACKED_STRING_ARRAY
          const count = readU32();
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) out[i] = readStr();
          return out;
        }
        case 33: { // BIN_PACKED_VECTOR2_ARRAY
          const count = readU32();
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) out[i] = readVec2(sdk);
          return out;
        }
        case 34: { // BIN_PACKED_VECTOR3_ARRAY
          const count = readU32();
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) out[i] = readVec3(sdk);
          return out;
        }
        case 35: { // BIN_PACKED_COLOR_ARRAY
          const count = readU32();
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) out[i] = readColor(sdk);
          return out;
        }
        case 36: { // BIN_PACKED_VECTOR4_ARRAY
          const count = readU32();
          const out = new Array(count);
          for (let i = 0; i < count; i += 1) out[i] = readVec4(sdk);
          return out;
        }
        case 37: { // BIN_JSON_FALLBACK
          const jsonText = readStr();
          const parsed = JSON.parse(jsonText);
          return hydrateGodotPayloadValue(parsed, bridge, depth + 1, fallbackTransientHandles);
        }
        default:
          throw new Error("JSB_SIGNAL_BIN_TAG：未知的二进制 Variant 标签 " + tag);
      }
    }

    const callbackId = readStr();
    const signalName = readStr();
    const args = new Array(argCount);
    for (let i = 0; i < argCount; i += 1) {
      args[i] = readValue(0);
    }
    return { callbackId, signalName, args, flags };
  }

  function canReceiveGodotSignalBin() {
    if (!activeBehaviourHost || !activeBehaviourBridge || pendingGodotEvents.length !== 0) {
      return 0;
    }
    if (root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession) {
      return 0;
    }
    const recv = root.__godottsxReceiveGodotEvent;
    if (typeof recv !== "function" || recv.__godottsxDefaultEventReceiver !== true) {
      return 0;
    }
    return typeof activeBehaviourHost.receiveEvent === "function" ? 1 : 0;
  }

  mirrorGlobal("__godottsxCanReceiveGodotSignalBin", canReceiveGodotSignalBin);

  mirrorGlobal("__godottsxDecodeGodotSignalBin", function decodeGodotSignalBinForTest(heapU8, ptr, len, bridge, fallbackTransientHandles, outRefHandles) {
    return decodeGodotSignalBinFrame(heapU8, ptr, len, bridge || activeBehaviourBridge, fallbackTransientHandles, outRefHandles);
  });

  mirrorGlobal("__godottsxReceiveGodotSignalBin", function receiveGodotSignalBin(heapU8, ptr, len) {
    if (!canReceiveGodotSignalBin()) {
      return 0;
    }
    const bridge = activeBehaviourBridge;
    const host = activeBehaviourHost;
    if (pendingDroppedRefCountedHandles.length > 0) {
      drainPendingDroppedRefCountedHandles(bridge);
    }
    const base = (ptr >>> 0) + (heapU8 ? (heapU8.byteOffset >>> 0) : 0);
    const end = base + (len | 0);
    if (heapU8 && len >= 16 && end <= heapU8.buffer.byteLength) {
      const dv = getSignalBinDataView(heapU8);
      const rawU8 = heapU8.byteOffset === 0 ? heapU8 : new Uint8Array(heapU8.buffer);
      if (dv.getUint32(base, true) === 0x4e494247 && rawU8[base + 4] === 1 && (rawU8[base + 5] & 1) === 0) {
        const argCount = dv.getUint16(base + 6, true);
        if (argCount <= 1) {
          let pos = base + 8;
          if (pos + 4 <= end) {
            const cbLen = dv.getUint32(pos, true);
            pos += 4;
            if (pos + cbLen + 4 <= end) {
              const callbackId = decodeBinString(rawU8, pos, cbLen);
              pos += cbLen;
              const sigLen = dv.getUint32(pos, true);
              pos += 4;
              if (pos + sigLen <= end) {
                const sigPos = pos;
                pos += sigLen;
                const useDirectHost =
                  typeof host.dispatchSignalDirect1 === "function" &&
                  host.receiveEvent &&
                  host.receiveEvent.__godottsxDefaultHostReceiveEvent === true;
                if (argCount === 0) {
                  let operation = null;
                  try {
                    if (useDirectHost) {
                      host.dispatchSignalDirect0(callbackId);
                    } else {
                      operation = host.receiveEvent({
                        type: "godot.signal",
                        payload: {
                          callbackId,
                          signalName: decodeBinString(rawU8, sigPos, sigLen),
                          args: EMPTY_FAST_ARGS,
                        },
                      });
                    }
                  } catch (error) {
                    emitRuntimeLog("error", "minigame-ts-behaviour-error", {
                      eventType: "godot.signal",
                      callbackId,
                      signalName: decodeBinString(rawU8, sigPos, sigLen),
                      message: error && error.message ? String(error.message) : String(error || ""),
                      stack: error && error.stack ? String(error.stack) : "",
                    });
                  }
                  if (operation && typeof operation.then === "function") {
                    operation.catch(onAsyncBehaviourError);
                  }
                  return 1;
                }
                if (pos + 14 <= end && rawU8[pos] === 5 && rawU8[pos + 13] === 0 && typeof bridge.wrapTypedObject === "function") {
                  const classId = dv.getUint32(pos + 1, true);
                  const lo = dv.getUint32(pos + 5, true);
                  const hi = dv.getUint32(pos + 9, true);
                  const handle = hi <= 0x1fffff
                    ? (hi * 4294967296 + lo)
                    : (typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo));
                  if (Number(handle) > 0) {
                    const arg0 = wrapHandleAsTypedObject(bridge.wrapTypedObject(classId >>> 0, handle));
                    let operation = null;
                    try {
                      if (useDirectHost) {
                        host.dispatchSignalDirect1(callbackId, arg0);
                      } else {
                        operation = host.receiveEvent({
                          type: "godot.signal",
                          payload: {
                            callbackId,
                            signalName: decodeBinString(rawU8, sigPos, sigLen),
                            args: [arg0],
                          },
                        });
                      }
                    } catch (error) {
                      emitRuntimeLog("error", "minigame-ts-behaviour-error", {
                        eventType: "godot.signal",
                        callbackId,
                        signalName: decodeBinString(rawU8, sigPos, sigLen),
                        message: error && error.message ? String(error.message) : String(error || ""),
                        stack: error && error.stack ? String(error.stack) : "",
                      });
                    }
                    if (operation && typeof operation.then === "function") {
                      operation.catch(onAsyncBehaviourError);
                    }
                    return 1;
                  }
                }
              }
            }
          }
        }
      }
    }
    const maybeHasRefCounted = !heapU8 || len < 6 || end > heapU8.buffer.byteLength || ((heapU8[ptr + 5] & 1) !== 0);
    const fallbackTransientHandles = maybeHasRefCounted && !refCountedFinalizationRegistry ? [] : null;
    const decodedRefHandles = maybeHasRefCounted ? [] : null;
    const pendingFinalizers = maybeHasRefCounted ? [] : null;
    let decoded = null;
    try {
      decoded = decodeGodotSignalBinFrame(
        heapU8,
        ptr,
        len,
        bridge,
        fallbackTransientHandles,
        decodedRefHandles,
        pendingFinalizers,
      );
    } catch (error) {
      if (decodedRefHandles && decodedRefHandles.length > 0 && bridge && typeof bridge.freeObject === "function") {
        const runtimeId = Number(bridge.runtimeId) >>> 0;
        const freedSet = new Set();
        for (let i = 0; i < decodedRefHandles.length; i += 1) {
          const h = decodedRefHandles[i];
          const hk = String(runtimeId) + ":" + String(h);
          if (registeredRefCountedHandles.has(hk) || freedSet.has(hk)) continue;
          freedSet.add(hk);
          try {
            bridge.freeObject(h);
          } catch {}
        }
      }
      emitRuntimeLog("error", "minigame-ts-behaviour-error", {
        eventType: "godot.signal",
        message: error && error.message ? String(error.message) : String(error || ""),
        stack: error && error.stack ? String(error.stack) : "",
      });
      return -1;
    }
    if (pendingFinalizers && pendingFinalizers.length > 0) {
      const runtimeId = Number(bridge.runtimeId) >>> 0;
      for (let i = 0; i < pendingFinalizers.length; i += 1) {
        const entry = pendingFinalizers[i];
        if (refCountedFinalizationRegistry && entry.rawHandle && typeof entry.rawHandle === "object") {
          const handleKey = String(runtimeId) + ":" + String(entry.handle);
          if (!registeredRefCountedHandles.has(handleKey)) {
            registeredRefCountedHandles.add(handleKey);
            refCountedFinalizationRegistry.register(entry.rawHandle, {
              key: handleKey,
              bridge,
              handle: entry.handle,
            });
          }
        } else if (Array.isArray(fallbackTransientHandles)) {
          fallbackTransientHandles.push(entry.handle);
        }
      }
    }
    // Note: ALL bytes from heapU8 are now decoded before invoking user TS handlers,
    // so re-entrant emitSignal inside the handler can safely use/grow the WASM arena.
    let operation = null;
    try {
      if (
        typeof host.dispatchSignalDirect === "function" &&
        host.receiveEvent &&
        host.receiveEvent.__godottsxDefaultHostReceiveEvent === true
      ) {
        host.dispatchSignalDirect(decoded.callbackId, decoded.args);
      } else {
        operation = host.receiveEvent({
          type: "godot.signal",
          payload: {
            callbackId: decoded.callbackId,
            signalName: decoded.signalName,
            args: decoded.args,
          },
        });
      }
    } catch (error) {
      emitRuntimeLog("error", "minigame-ts-behaviour-error", {
        eventType: "godot.signal",
        callbackId: decoded.callbackId,
        signalName: decoded.signalName,
        message: error && error.message ? String(error.message) : String(error || ""),
        stack: error && error.stack ? String(error.stack) : "",
      });
    } finally {
      if (fallbackTransientHandles && fallbackTransientHandles.length > 0 && typeof bridge.freeObject === "function") {
        for (let i = 0; i < fallbackTransientHandles.length; i += 1) {
          try {
            bridge.freeObject(fallbackTransientHandles[i]);
          } catch {}
        }
      }
    }
    if (operation && typeof operation.then === "function") {
      operation.catch(onAsyncBehaviourError);
    }
    return 1;
  });

  mirrorGlobal("__godottsxReceiveGodotEventUtf8", function receiveGodotEventUtf8(heapU8, ptr, len) {
    if (typeof root.__godottsxReceiveGodotEvent !== "function") {
      return 0;
    }
    const raw = decodeUtf8View(heapU8, ptr, len);
    if (raw) {
      root.__godottsxReceiveGodotEvent(raw);
    }
    return 1;
  });

  mirrorGlobal("__godottsxWebDirectBindSlotUtf8", function webDirectBindSlotUtf8(slotId, heapU8, ptr, len) {
    const idx = slotId | 0;
    if (idx <= 0) {
      return;
    }
    directSlotHandles[idx] = decodeUtf8View(heapU8, ptr, len);
    directSlotEntries[idx] = null;
  });

  mirrorGlobal("__godottsxWebDirectUnbindSlot", function webDirectUnbindSlot(slotId) {
    const idx = slotId | 0;
    if (idx <= 0) {
      return;
    }
    directSlotHandles[idx] = null;
    directSlotEntries[idx] = null;
  });

  mirrorGlobal("__godottsxWebDirectTick", function webDirectTick(slotId, methodId, delta) {
    if (!activeBehaviourHost || !activeBehaviourBridge || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const entry = resolveDirectSlotEntry(slotId | 0);
    if (!entry) {
      return 0;
    }
    if (entry.record && entry.record.destroying) {
      return 1;
    }
    let op = null;
    try {
      if (methodId === 2) {
        if (!entry.updateFn) {
          return 1;
        }
        op = entry.updateZeroArg ? entry.updateFn.call(entry.instance) : entry.updateFn.call(entry.instance, delta);
      } else if (methodId === 3) {
        if (!entry.physicsFn) {
          return 1;
        }
        op = entry.physicsZeroArg ? entry.physicsFn.call(entry.instance) : entry.physicsFn.call(entry.instance, delta);
      } else {
        return 0;
      }
    } catch (error) {
      emitRuntimeLog("error", "minigame-ts-behaviour-error", {
        eventType: methodId === 3 ? "godot.behaviour.physics_update" : "godot.behaviour.update",
        handle: entry.handle,
        message: error && error.message ? String(error.message) : String(error || ""),
        stack: error && error.stack ? String(error.stack) : "",
      });
      return 1;
    }
    if (op && typeof op.then === "function") {
      op.catch(onAsyncBehaviourError);
    }
    return 1;
  });

  function buildDirectSlotEntry(handle, instance, record) {
    const updateFn = instance[gdclassHooks.update[0]];
    const physicsFn = instance[gdclassHooks.physics_update[0]];
    if (typeof physicsFn === "function") {
      hasAnyPhysicsUpdateBehaviour = true;
    }
    return {
      handle,
      instance,
      record: record || null,
      updateFn,
      updateZeroArg: Boolean(updateFn && updateFn.length === 0),
      physicsFn,
      physicsZeroArg: Boolean(physicsFn && physicsFn.length === 0),
    };
  }

  mirrorGlobal(
    "__godottsxWebDirectStart",
    function webDirectStart(slotId, heapU8, hPtr, hLen, cPtr, cLen, objClassId, objLo, objHi) {
      const idx = slotId | 0;
      if (idx <= 0 || !activeBehaviourHost || !activeBehaviourBridge || pendingGodotEvents.length !== 0) {
        return 0;
      }
      const handle = decodeUtf8View(heapU8, hPtr, hLen);
      const className = decodeUtf8View(heapU8, cPtr, cLen);
      if (!handle || !className) {
        return 0;
      }
      const lo = objLo >>> 0;
      const hi = objHi >>> 0;
      const objectHandle = hi <= 0x1fffff ? (hi * 4294967296 + lo) : ((BigInt(hi) << 32n) | BigInt(lo));
      const rawObj = activeBehaviourBridge.wrapTypedObject(objClassId >>> 0, objectHandle);
      const nativeObj = wrapHandleAsTypedObject(rawObj);
      if (
        typeof activeBehaviourHost.registerVerifiedNativeInstance === "function" &&
        typeof activeBehaviourHost.dispatchVerifiedNativeLifecycle === "function"
      ) {
        const regStatus = activeBehaviourHost.registerVerifiedNativeInstance(
          activeBehaviourHost.instances,
          handle,
          className,
          nativeObj,
        );
        if (regStatus !== 1 && regStatus !== 11 && regStatus !== 3) {
          return 0;
        }
        const record = activeBehaviourHost.instances && activeBehaviourHost.instances.get(handle);
        directSlotHandles[idx] = handle;
        directSlotEntries[idx] = record && record.instance ? buildDirectSlotEntry(handle, record.instance, record) : null;
        const startOp = activeBehaviourHost.dispatchVerifiedNativeLifecycle(activeBehaviourHost.instances, handle, 1, 0);
        if (startOp && typeof startOp.then === "function") {
          startOp.catch(onAsyncBehaviourError);
        }
        return 1;
      }
      if (typeof activeBehaviourHost.startBehaviour === "function") {
        const res = activeBehaviourHost.startBehaviour({
          handle,
          className,
          object: nativeObj,
        });
        if (res && typeof res.then === "function") {
          res.catch(onAsyncBehaviourError);
        }
        const record = activeBehaviourHost.instances && activeBehaviourHost.instances.get(handle);
        directSlotHandles[idx] = handle;
        directSlotEntries[idx] = record && record.instance ? buildDirectSlotEntry(handle, record.instance, record) : null;
        return 1;
      }
      return 0;
    },
  );

  mirrorGlobal("__godottsxWebDirectEnterTree", function webDirectEnterTree(slotId) {
    const idx = slotId | 0;
    if (idx <= 0 || !activeBehaviourHost || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const handle = directSlotHandles[idx];
    directSlotEntries[idx] = null;
    if (!handle) {
      return 0;
    }
    if (typeof activeBehaviourHost.dispatchVerifiedNativeLifecycle === "function") {
      const op = activeBehaviourHost.dispatchVerifiedNativeLifecycle(activeBehaviourHost.instances, handle, 6, 0);
      if (op && typeof op.then === "function") {
        op.catch(onAsyncBehaviourError);
      }
      return 1;
    }
    if (typeof activeBehaviourHost.resumeTypedInstance === "function") {
      activeBehaviourHost.resumeTypedInstance(handle);
      return 1;
    }
    return 0;
  });

  mirrorGlobal("__godottsxWebDirectExitTree", function webDirectExitTree(slotId) {
    const idx = slotId | 0;
    if (idx <= 0 || !activeBehaviourHost || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const handle = directSlotHandles[idx];
    directSlotEntries[idx] = null;
    if (!handle) {
      return 0;
    }
    if (typeof activeBehaviourHost.dispatchVerifiedNativeLifecycle === "function") {
      const op = activeBehaviourHost.dispatchVerifiedNativeLifecycle(activeBehaviourHost.instances, handle, 5, 0);
      if (op && typeof op.then === "function") {
        op.catch(onAsyncBehaviourError);
      }
      return 1;
    }
    if (typeof activeBehaviourHost.dispatchNativeTypedLifecycle === "function") {
      const op = activeBehaviourHost.dispatchNativeTypedLifecycle(handle, 5, EMPTY_FAST_ARGS);
      if (op && typeof op.then === "function") {
        op.catch(onAsyncBehaviourError);
      }
      return 1;
    }
    return 0;
  });

  mirrorGlobal("__godottsxWebDirectDestroy", function webDirectDestroy(slotId) {
    const idx = slotId | 0;
    if (idx <= 0) {
      return 0;
    }
    const handle = directSlotHandles[idx];
    directSlotHandles[idx] = null;
    directSlotEntries[idx] = null;
    if (!handle || !activeBehaviourHost) {
      return 0;
    }
    if (typeof activeBehaviourHost.unregisterVerifiedNativeInstance === "function") {
      const op = activeBehaviourHost.unregisterVerifiedNativeInstance(activeBehaviourHost.instances, handle);
      if (op && typeof op.then === "function") {
        op.catch(onAsyncBehaviourError);
      }
      return 1;
    }
    if (typeof activeBehaviourHost.unregisterNativeTypedInstance === "function") {
      const op = activeBehaviourHost.unregisterNativeTypedInstance(handle);
      if (op && typeof op.then === "function") {
        op.catch(onAsyncBehaviourError);
      }
      return 1;
    }
    return 0;
  });

  let activeTypedApi = null;
  let activeGodotSdk = null;
  let activeClassCtorById = null;
  let activeParentClassIds = null;
  const hasWeakMapAndWeakRef = typeof WeakMap === "function" && typeof WeakRef === "function";
  let activeSdkWrapperByRawHandle = hasWeakMapAndWeakRef ? new WeakMap() : null;
  const registeredRefCountedHandles = new Set();
  const pendingDroppedRefCountedHandles = [];
  const pendingDroppedRefCountedHandleKeys = new Set();
  const refCountedFinalizationRegistry = typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry(function onRefCountedEventHandleCollected(entry) {
        if (!entry) {
          return;
        }
        registeredRefCountedHandles.delete(entry.key);
        const targetBridge = entry.bridge;
        if (
          targetBridge &&
          typeof targetBridge.freeObject === "function" &&
          (Number(targetBridge.runtimeId) >>> 0) === activeBehaviourRuntimeId
        ) {
          try {
            targetBridge.freeObject(entry.handle);
          } catch {
            // Ignore late finalization after session teardown or explicit disposal.
          }
        }
      })
    : null;

  function resolveTypedClassCtorById(classId, fallbackCtor) {
    const id = Number(classId) >>> 0;
    if (!activeClassCtorById || id === 0) {
      return fallbackCtor || null;
    }
    const direct = activeClassCtorById.get(id);
    if (direct) {
      if (!fallbackCtor || direct === fallbackCtor || direct.prototype instanceof fallbackCtor) {
        return direct;
      }
      return fallbackCtor;
    }
    let cursor = activeParentClassIds ? (Number(activeParentClassIds[id] || 0) >>> 0) : 0;
    for (let depth = 0; depth < 24 && cursor > 0; depth += 1) {
      const candidate = activeClassCtorById.get(cursor);
      if (candidate) {
        activeClassCtorById.set(id, candidate);
        if (!fallbackCtor || candidate === fallbackCtor || candidate.prototype instanceof fallbackCtor) {
          return candidate;
        }
        return fallbackCtor;
      }
      cursor = activeParentClassIds ? (Number(activeParentClassIds[cursor] || 0) >>> 0) : 0;
    }
    return fallbackCtor || null;
  }

  function wrapHandleAsTypedObject(rawHandle) {
    if (!rawHandle || !activeTypedApi || !activeClassCtorById) {
      return rawHandle;
    }
    if (activeSdkWrapperByRawHandle && typeof rawHandle === "object") {
      const cachedRef = activeSdkWrapperByRawHandle.get(rawHandle);
      if (cachedRef) {
        const cached = cachedRef.deref();
        if (cached) {
          return cached;
        }
      }
    }
    const ctor = resolveTypedClassCtorById(rawHandle.classId, null);
    if (!ctor) {
      return rawHandle;
    }
    try {
      const wrapped = activeTypedApi.wrapObject(ctor, rawHandle);
      if (activeSdkWrapperByRawHandle && wrapped && typeof wrapped === "object" && typeof rawHandle === "object") {
        activeSdkWrapperByRawHandle.set(rawHandle, new WeakRef(wrapped));
      }
      return wrapped;
    } catch {
      return rawHandle;
    }
  }

  function installTypedObjectClassResolver(bridge) {
    activeTypedApi = null;
    activeGodotSdk = null;
    activeClassCtorById = null;
    activeParentClassIds = null;
    activeSdkWrapperByRawHandle = hasWeakMapAndWeakRef ? new WeakMap() : null;
    try {
      const godotSdk = root.__godottsxLoadMiniGameModule("godottsx/godot");
      if (!godotSdk || typeof godotSdk.GodotTypedApi !== "function") {
        return;
      }
      activeGodotSdk = godotSdk;
      const ctorMap = new Map();
      const keys = Object.keys(godotSdk);
      for (let i = 0; i < keys.length; i += 1) {
        const exp = godotSdk[keys[i]];
        if (typeof exp === "function" && typeof exp.typedClassId === "number" && exp.typedClassId > 0) {
          ctorMap.set(exp.typedClassId >>> 0, exp);
        }
      }
      const model = bridge && bridge.typedObjectModel ? bridge.typedObjectModel : null;
      let parents = model && model.parentClassIds ? model.parentClassIds : null;
      if (!parents && model && model.classes) {
        parents = {};
        const names = Object.keys(model.classes);
        for (let i = 0; i < names.length; i += 1) {
          const entry = model.classes[names[i]];
          const pName = entry && typeof entry.inherits === "string" ? entry.inherits : "";
          const pEntry = pName ? model.classes[pName] : null;
          if (entry && entry.classId > 0 && pEntry && pEntry.classId > 0) {
            parents[entry.classId >>> 0] = pEntry.classId >>> 0;
          }
        }
      }
      activeClassCtorById = ctorMap;
      activeParentClassIds = parents;
      activeTypedApi = new godotSdk.GodotTypedApi(bridge);
      mirrorGlobal("__godottsxResolveTypedClassCtor", resolveTypedClassCtorById);
    } catch {
      // Fall back to raw TypedAbiObjectHandle if SDK cannot be loaded.
    }
  }

  function ensureMiniGameBehaviourHost(bridge) {
    if (!bridge || Number(bridge.runtimeId) <= 0) {
      return null;
    }
    const runtimeId = Number(bridge.runtimeId) >>> 0;
    if (activeBehaviourHost && activeBehaviourRuntimeId === runtimeId) {
      return activeBehaviourHost;
    }
    installWebFastInputHost(bridge);
    installTypedObjectClassResolver(bridge);
    const entryModule = root.__godottsxLoadMiniGameModule("entry");
    if (!entryModule || typeof entryModule.createGodotJsBehaviourHost !== "function") {
      throw new Error("小游戏业务入口模块缺少 createGodotJsBehaviourHost 导出。");
    }
    activeBehaviourHost = entryModule.createGodotJsBehaviourHost({
      typedBridge: bridge,
      recordEvent: function recordMiniGameBehaviourEvent(type, detail) {
        emitRuntimeLog("info", String(type || "ts-event"), detail);
      },
    });
    if (!activeBehaviourHost) {
      return null;
    }
    const previousRuntimeId = activeBehaviourRuntimeId;
    activeBehaviourRuntimeId = runtimeId;
    activeBehaviourBridge = bridge;
    hasAnyPhysicsUpdateBehaviour = false;
    fastZeroArgUpdateHandle = "";
    fastZeroArgUpdateHandleToken = "";
    fastZeroArgUpdatePayload = null;
    if (previousRuntimeId !== 0 && previousRuntimeId !== runtimeId) {
      directSlotHandles.length = 0;
      registeredRefCountedHandles.clear();
    }
    directSlotEntries.length = 0;
    root.__godottsxFastUpdateMeta = null;
    mirrorGlobal("__godottsxMiniGameBehaviourHost", activeBehaviourHost);
    try {
      root.__godottsxMiniGameBehaviourHost = activeBehaviourHost;
    } catch (error) {
      // Ignore non-writable root assignment.
    }
    emitRuntimeLog("info", "minigame-ts-behaviour-host-ready", {
      runtimeId,
    });
    return activeBehaviourHost;
  }

  function hydrateEncodedGodotValueType(hydrated, sdk) {
    const typeName = hydrated && typeof hydrated.__godotType === "string" ? hydrated.__godotType : "";
    if (!typeName) {
      return hydrated;
    }
    if (typeName === "NonFiniteFloat") {
      if (hydrated.value === "Infinity") return Infinity;
      if (hydrated.value === "-Infinity") return -Infinity;
      return NaN;
    }
    if (typeName === "Int64") {
      const raw = String(hydrated.value !== undefined ? hydrated.value : "0");
      return typeof BigInt === "function" ? BigInt(raw) : Number(raw);
    }
    if (typeName === "PackedByteArray" && Array.isArray(hydrated.elements)) {
      return Uint8Array.from(hydrated.elements);
    }
    if (typeName === "PackedInt32Array" && Array.isArray(hydrated.elements)) {
      return Int32Array.from(hydrated.elements);
    }
    if (typeName === "PackedInt64Array" && Array.isArray(hydrated.elements)) {
      return typeof BigInt64Array === "function" && typeof BigInt === "function"
        ? BigInt64Array.from(hydrated.elements, function toI64(item) {
            return typeof item === "bigint" ? item : BigInt(item);
          })
        : hydrated.elements;
    }
    if (typeName === "PackedFloat32Array" && Array.isArray(hydrated.elements)) {
      return Float32Array.from(hydrated.elements);
    }
    if (typeName === "PackedFloat64Array" && Array.isArray(hydrated.elements)) {
      return Float64Array.from(hydrated.elements);
    }
    if (
      (typeName === "PackedStringArray" ||
        typeName === "PackedVector2Array" ||
        typeName === "PackedVector3Array" ||
        typeName === "PackedColorArray" ||
        typeName === "PackedVector4Array") &&
      Array.isArray(hydrated.elements)
    ) {
      return hydrated.elements;
    }
    if (!sdk) {
      return hydrated;
    }
    switch (typeName) {
      case "Vector2":
        return typeof sdk.Vector2 === "function"
          ? new sdk.Vector2(Number(hydrated.x), Number(hydrated.y))
          : hydrated;
      case "Vector2i":
        return typeof sdk.Vector2i === "function"
          ? new sdk.Vector2i(Number(hydrated.x), Number(hydrated.y))
          : hydrated;
      case "Vector3":
        return typeof sdk.Vector3 === "function"
          ? new sdk.Vector3(Number(hydrated.x), Number(hydrated.y), Number(hydrated.z))
          : hydrated;
      case "Vector3i":
        return typeof sdk.Vector3i === "function"
          ? new sdk.Vector3i(Number(hydrated.x), Number(hydrated.y), Number(hydrated.z))
          : hydrated;
      case "Vector4":
        return typeof sdk.Vector4 === "function"
          ? new sdk.Vector4(Number(hydrated.x), Number(hydrated.y), Number(hydrated.z), Number(hydrated.w))
          : hydrated;
      case "Vector4i":
        return typeof sdk.Vector4i === "function"
          ? new sdk.Vector4i(Number(hydrated.x), Number(hydrated.y), Number(hydrated.z), Number(hydrated.w))
          : hydrated;
      case "Color":
        return typeof sdk.Color === "function"
          ? new sdk.Color(
              Number(hydrated.r),
              Number(hydrated.g),
              Number(hydrated.b),
              typeof hydrated.a === "number" ? hydrated.a : 1,
            )
          : hydrated;
      case "Quaternion":
        return typeof sdk.Quaternion === "function"
          ? new sdk.Quaternion(
              Number(hydrated.x),
              Number(hydrated.y),
              Number(hydrated.z),
              typeof hydrated.w === "number" ? hydrated.w : 1,
            )
          : hydrated;
      case "Rect2":
        return typeof sdk.Rect2 === "function" && hydrated.position && hydrated.size
          ? new sdk.Rect2(hydrated.position, hydrated.size)
          : hydrated;
      case "Rect2i":
        return typeof sdk.Rect2i === "function" && hydrated.position && hydrated.size
          ? new sdk.Rect2i(hydrated.position, hydrated.size)
          : hydrated;
      case "AABB":
        return typeof sdk.AABB === "function" && hydrated.position && hydrated.size
          ? new sdk.AABB(hydrated.position, hydrated.size)
          : hydrated;
      case "Plane":
        return typeof sdk.Plane === "function" && hydrated.normal
          ? new sdk.Plane(hydrated.normal, Number(hydrated.d))
          : hydrated;
      case "Basis":
        return typeof sdk.Basis === "function" && hydrated.x && hydrated.y && hydrated.z
          ? new sdk.Basis(hydrated.x, hydrated.y, hydrated.z)
          : hydrated;
      case "Transform2D":
        return typeof sdk.Transform2D === "function" && hydrated.x && hydrated.y && hydrated.origin
          ? new sdk.Transform2D(hydrated.x, hydrated.y, hydrated.origin)
          : hydrated;
      case "Transform3D":
        return typeof sdk.Transform3D === "function" && hydrated.basis && hydrated.origin
          ? new sdk.Transform3D(hydrated.basis, hydrated.origin)
          : hydrated;
      case "Projection":
        return typeof sdk.Projection === "function" && hydrated.x && hydrated.y && hydrated.z && hydrated.w
          ? new sdk.Projection(hydrated.x, hydrated.y, hydrated.z, hydrated.w)
          : hydrated;
      case "RID": {
        if (typeof sdk.RidVariant !== "function") {
          return hydrated;
        }
        const ridId = typeof hydrated.id === "bigint"
          ? hydrated.id
          : (typeof BigInt === "function"
              ? BigInt(Math.trunc(Number(hydrated.id || 0)))
              : Number(hydrated.id || 0));
        return new sdk.RidVariant(ridId, Boolean(hydrated.valid));
      }
      case "Callable":
        return typeof sdk.CallableVariant === "function"
          ? new sdk.CallableVariant(
              hydrated.target !== undefined ? hydrated.target : null,
              String(hydrated.method || ""),
            )
          : hydrated;
      case "Signal":
        return typeof sdk.SignalVariant === "function"
          ? new sdk.SignalVariant(
              hydrated.target !== undefined ? hydrated.target : null,
              String(hydrated.signalName || ""),
            )
          : hydrated;
      case "NodePath":
        return typeof sdk.NodePathVariant === "function"
          ? new sdk.NodePathVariant(String(hydrated.value || ""))
          : hydrated;
      default:
        return hydrated;
    }
  }

  function hydrateGodotPayloadValue(value, bridge, depth, fallbackTransientHandles) {
    if (depth > 12 || !value || typeof value !== "object") {
      return value;
    }
    if (Array.isArray(value)) {
      const mapped = new Array(value.length);
      for (let i = 0; i < value.length; i += 1) {
        mapped[i] = hydrateGodotPayloadValue(value[i], bridge, depth + 1, fallbackTransientHandles);
      }
      return mapped;
    }
    let typedObjectHandle = value.typedObjectHandle;
    if (typeof value.typedObjectHandleLo === "number" && typeof value.typedObjectHandleHi === "number") {
      const lo = value.typedObjectHandleLo >>> 0;
      const hi = value.typedObjectHandleHi >>> 0;
      typedObjectHandle = hi <= 0x1fffff
        ? (hi * 4294967296 + lo)
        : (typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo));
    }
    const typedClassId = value.typedClassId;
    if (
      (value.__godottsxBackendTypedObjectRef === true || value.__godotType === "ObjectRef") &&
      (typeof typedObjectHandle === "number" || typeof typedObjectHandle === "bigint") &&
      Number(typedObjectHandle) > 0 &&
      typeof bridge.wrapTypedObject === "function"
    ) {
      const rawHandle = bridge.wrapTypedObject(Number(typedClassId || 0) >>> 0, typedObjectHandle);
      if (value.refCounted === true) {
        if (refCountedFinalizationRegistry && rawHandle && typeof rawHandle === "object") {
          const runtimeId = Number(bridge.runtimeId) >>> 0;
          const handleKey = String(runtimeId) + ":" + String(typedObjectHandle);
          if (!registeredRefCountedHandles.has(handleKey)) {
            registeredRefCountedHandles.add(handleKey);
            refCountedFinalizationRegistry.register(rawHandle, {
              key: handleKey,
              bridge,
              handle: typedObjectHandle,
            });
          }
        } else if (Array.isArray(fallbackTransientHandles)) {
          fallbackTransientHandles.push(typedObjectHandle);
        }
      }
      return wrapHandleAsTypedObject(rawHandle);
    }
    const hydrated = {};
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      hydrated[key] = hydrateGodotPayloadValue(value[key], bridge, depth + 1, fallbackTransientHandles);
    }
    if (typeof hydrated.__godotType === "string") {
      return hydrateEncodedGodotValueType(hydrated, activeGodotSdk);
    }
    return hydrated;
  }

  function extractRefCountedPayloadHandle(value) {
    if (!value || typeof value !== "object" || value.refCounted !== true) {
      return null;
    }
    if (value.__godottsxBackendTypedObjectRef !== true && value.__godotType !== "ObjectRef") {
      return null;
    }
    let typedObjectHandle = value.typedObjectHandle;
    if (typeof value.typedObjectHandleLo === "number" && typeof value.typedObjectHandleHi === "number") {
      const lo = value.typedObjectHandleLo >>> 0;
      const hi = value.typedObjectHandleHi >>> 0;
      typedObjectHandle = hi <= 0x1fffff
        ? (hi * 4294967296 + lo)
        : (typeof BigInt === "function" ? ((BigInt(hi) << 32n) | BigInt(lo)) : (hi * 4294967296 + lo));
    }
    if ((typeof typedObjectHandle === "number" || typeof typedObjectHandle === "bigint") && Number(typedObjectHandle) > 0) {
      return typedObjectHandle;
    }
    return null;
  }

  function collectDroppedRefCountedHandles(value, depth, seenKeys, outHandles) {
    if (depth > 12 || !value || typeof value !== "object") {
      return;
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        collectDroppedRefCountedHandles(value[i], depth + 1, seenKeys, outHandles);
      }
      return;
    }
    const handle = extractRefCountedPayloadHandle(value);
    if (handle !== null) {
      const key = String(handle);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        outHandles.push(handle);
      }
      return;
    }
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      collectDroppedRefCountedHandles(value[keys[i]], depth + 1, seenKeys, outHandles);
    }
  }

  function drainPendingDroppedRefCountedHandles(bridge) {
    if (!bridge || typeof bridge.freeObject !== "function" || pendingDroppedRefCountedHandles.length === 0) {
      return;
    }
    const runtimeId = Number(bridge.runtimeId) >>> 0;
    const handles = pendingDroppedRefCountedHandles.splice(0, pendingDroppedRefCountedHandles.length);
    pendingDroppedRefCountedHandleKeys.clear();
    for (let i = 0; i < handles.length; i += 1) {
      const handle = handles[i];
      const handleKey = String(runtimeId) + ":" + String(handle);
      if (registeredRefCountedHandles.has(handleKey)) {
        continue;
      }
      try {
        bridge.freeObject(handle);
      } catch {
        // Ignore late or duplicate handle release on dropped events.
      }
    }
  }

  function releaseDroppedEventRefCountedHandles(event, bridgeOrResolver) {
    if (!event || typeof event !== "object" || !event.payload || typeof event.payload !== "object") {
      return;
    }
    const handles = [];
    collectDroppedRefCountedHandles(event.payload, 0, new Set(), handles);
    if (handles.length === 0) {
      return;
    }
    let bridge = null;
    if (bridgeOrResolver && typeof bridgeOrResolver === "object" && typeof bridgeOrResolver.freeObject === "function") {
      bridge = bridgeOrResolver;
    } else if (typeof bridgeOrResolver === "function") {
      try {
        bridge = bridgeOrResolver();
      } catch {
        bridge = null;
      }
    }
    if (!bridge && activeBehaviourBridge && typeof activeBehaviourBridge.freeObject === "function") {
      bridge = activeBehaviourBridge;
    }
    if (bridge && typeof bridge.freeObject === "function") {
      drainPendingDroppedRefCountedHandles(bridge);
      const runtimeId = Number(bridge.runtimeId) >>> 0;
      for (let i = 0; i < handles.length; i += 1) {
        const handle = handles[i];
        const handleKey = String(runtimeId) + ":" + String(handle);
        if (registeredRefCountedHandles.has(handleKey)) {
          continue;
        }
        try {
          bridge.freeObject(handle);
        } catch {
          // Ignore late or duplicate handle release on dropped events.
        }
      }
      return;
    }
    for (let i = 0; i < handles.length; i += 1) {
      const handle = handles[i];
      const key = String(handle);
      if (!pendingDroppedRefCountedHandleKeys.has(key)) {
        pendingDroppedRefCountedHandleKeys.add(key);
        pendingDroppedRefCountedHandles.push(handle);
      }
    }
  }

  function dispatchSingleGodotEvent(event, bridge) {
    let host = null;
    try {
      host = ensureMiniGameBehaviourHost(bridge);
    } catch (error) {
      releaseDroppedEventRefCountedHandles(event, bridge);
      throw error;
    }
    if (!host) {
      releaseDroppedEventRefCountedHandles(event, bridge);
      return;
    }
    const eventType = String(event && event.type || "");
    const rawPayload = event && event.payload && typeof event.payload === "object" ? event.payload : {};
    if (
      eventType === "godot.behaviour.physics_update" &&
      !hasAnyPhysicsUpdateBehaviour
    ) {
      releaseDroppedEventRefCountedHandles(event, bridge);
      return;
    }
    let operation = null;
    if (
      (eventType === "godot.behaviour.update" || eventType === "godot.behaviour.physics_update") &&
      typeof rawPayload.methodId === "number" &&
      typeof host.dispatchNativeTypedLifecycle === "function"
    ) {
      operation = host.dispatchNativeTypedLifecycle(
        String(rawPayload.handle || ""),
        Number(rawPayload.methodId),
        Array.isArray(rawPayload.args) ? rawPayload.args : [],
        rawPayload,
      );
    } else {
      const fallbackTransientHandles = refCountedFinalizationRegistry ? null : [];
      const hydratedPayload = hydrateGodotPayloadValue(rawPayload, bridge, 0, fallbackTransientHandles);
      try {
        const hydratedEvent = Object.assign({}, event, { payload: hydratedPayload });
        if (eventType === "godot.signal") {
          if (typeof host.receiveEvent === "function") {
            operation = host.receiveEvent(hydratedEvent);
          }
        } else if (typeof hydratedPayload.methodId === "number" && typeof host.dispatchNativeTypedLifecycle === "function") {
          const handle = String(hydratedPayload.handle || "");
          const args = Array.isArray(hydratedPayload.args) ? hydratedPayload.args : [];
          operation = host.dispatchNativeTypedLifecycle(handle, Number(hydratedPayload.methodId), args, hydratedPayload);
        } else if (eventType.indexOf("godot.behaviour.") === 0 && typeof host.dispatchEvent === "function") {
          operation = host.dispatchEvent(hydratedEvent);
        }
        refreshLifecycleFastPaths(host);
      } finally {
        if (fallbackTransientHandles && fallbackTransientHandles.length > 0 && typeof bridge.freeObject === "function") {
          for (let i = 0; i < fallbackTransientHandles.length; i += 1) {
            try {
              bridge.freeObject(fallbackTransientHandles[i]);
            } catch {
              // Ignore fallback cleanup errors.
            }
          }
        }
      }
    }
    if (operation && typeof operation.then === "function") {
      operation.catch(onAsyncBehaviourError);
    }
  }

  function flushPendingGodotEvents(resolveBridge) {
    if (typeof resolveBridge !== "function") {
      return;
    }
    let bridge = null;
    try {
      bridge = resolveBridge();
    } catch (error) {
      bridge = null;
    }
    if (!bridge) {
      if (
        (pendingGodotEvents.length > 0 || pendingDroppedRefCountedHandles.length > 0) &&
        !retryTimerScheduled &&
        typeof setTimeout === "function"
      ) {
        retryTimerScheduled = true;
        setTimeout(function retryPendingGodotEvents() {
          retryTimerScheduled = false;
          flushPendingGodotEvents(resolveBridge);
        }, 16);
      }
      return;
    }
    drainPendingDroppedRefCountedHandles(bridge);
    const queued = pendingGodotEvents;
    pendingGodotEvents = [];
    for (let i = 0; i < queued.length; i += 1) {
      try {
        dispatchSingleGodotEvent(queued[i], bridge);
      } catch (error) {
        emitRuntimeLog("error", "minigame-ts-behaviour-error", {
          eventType: queued[i] && queued[i].type,
          message: error && error.message ? String(error.message) : String(error || ""),
          stack: error && error.stack ? String(error.stack) : "",
        });
      }
    }
  }

  safeSetDefault(root, "__godottsxForwardMiniGameGodotEvent", function forwardMiniGameGodotEvent(event, resolveBridge) {
    if (!event || typeof event !== "object" || typeof event.type !== "string") {
      return;
    }
    const eventType = event.type;
    if (eventType !== "godot.signal" && eventType.indexOf("godot.behaviour.") !== 0) {
      releaseDroppedEventRefCountedHandles(event, resolveBridge);
      return;
    }
    if (activeBehaviourHost && activeBehaviourBridge && pendingGodotEvents.length === 0) {
      drainPendingDroppedRefCountedHandles(activeBehaviourBridge);
      try {
        dispatchSingleGodotEvent(event, activeBehaviourBridge);
      } catch (error) {
        emitRuntimeLog("error", "minigame-ts-behaviour-error", {
          eventType,
          message: error && error.message ? String(error.message) : String(error || ""),
          stack: error && error.stack ? String(error.stack) : "",
        });
      }
      return;
    }
    pendingGodotEvents.push(event);
    if (pendingGodotEvents.length > 128) {
      const evicted = pendingGodotEvents.splice(0, pendingGodotEvents.length - 128);
      for (let i = 0; i < evicted.length; i += 1) {
        releaseDroppedEventRefCountedHandles(evicted[i], resolveBridge);
      }
    }
    flushPendingGodotEvents(resolveBridge);
  });

  safeSetDefault(root, "__godottsxMiniGameCompat", {
    version: compatVersion,
    resourceRoot,
    hasWxRequire: typeof root.wxRequire === "function",
    hasPromiseRejectCallback: typeof root.__tgjsSetPromiseRejectCallback === "function",
  });

  emitRuntimeLog("info", "godottsx-minigame-compat-installed", root.__godottsxMiniGameCompat);

  function safeSetDefault(target, name, value) {
    try {
      if (target[name] === undefined) {
        Object.defineProperty(target, name, {
          value,
          configurable: true,
          writable: true,
        });
      }
    } catch (error) {
      if (target[name] === undefined) {
        target[name] = value;
      }
    }
  }

  function emitRuntimeLog(level, source, detail) {
    const logger = root.__godottsxEmitRuntimeLog || root.__godottsxRecordRuntimeLog;
    if (typeof logger === "function") {
      logger(level, source, detail);
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
