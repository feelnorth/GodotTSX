(function installJsBradgePuertsMiniGameCompat(root) {
  "use strict";

  const compatVersion = "0.1.0";
  const resourceRoot = "jsbradge_minigame_js_resources";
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

  safeSetDefault(root, "__jsbradgeLoadPuertsMiniGameModule", function loadPuertsMiniGameModule(fileName) {
    if (typeof root.wxRequire !== "function" && !localRequire) {
      throw new Error("Puerts 风格小游戏模块加载缺少 wxRequire。");
    }
    const normalizedFileName = String(fileName || "").replace(/^\/+/, "");
    const resourcePath = resourceRoot + "/" + (normalizedFileName.endsWith(".js") ? normalizedFileName : normalizedFileName + ".js");
    const modulePath = root.tt && !root.wx ? "./" + resourcePath : resourcePath;
    let primaryError = null;
    if (typeof root.wxRequire === "function") {
      try {
        return root.wxRequire(modulePath);
      } catch (error) {
        primaryError = error;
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
    emitRuntimeLog("warn", "puerts-minigame-module-load-failed", {
      requested: normalizedFileName,
      modulePath,
      message: primaryError && primaryError.message ? String(primaryError.message) : String(primaryError || ""),
    });
    throw new Error(
      "无法加载 Puerts 风格小游戏模块：" + normalizedFileName + "；路径：" + modulePath +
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
  const sharedUtf8Decoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8") : null;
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
      mirrorGlobal("__jsbradgeTypedGodot", bridge);
      mirrorGlobal("__jsbradgeFastSingletonHost", fastSingletonHost);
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
      root.__jsbradgeFastUpdateMeta = null;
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
        if (typeof instance.Update === "function") {
          updateInstanceCount += 1;
          soloUpdateHandle = String(handle || "");
          soloUpdateInstance = instance;
        }
        if (typeof instance.PhysicsUpdate === "function" || typeof instance.FixedUpdate === "function") {
          foundPhysics = true;
        }
      }
    }
    hasAnyPhysicsUpdateBehaviour = foundPhysics;
    if (
      updateInstanceCount === 1 &&
      soloUpdateHandle &&
      soloUpdateInstance &&
      soloUpdateInstance.Update.length === 0 &&
      typeof host.dispatchNativeTypedLifecycle === "function"
    ) {
      fastZeroArgUpdateHandle = soloUpdateHandle;
      fastZeroArgUpdateHandleToken = '"handle":"' + soloUpdateHandle + '"';
      fastZeroArgUpdatePayload = Object.freeze({
        methodId: 2,
        handle: soloUpdateHandle,
      });
      root.__jsbradgeFastUpdateMeta = {
        handleBytes: encodeAsciiBytes(fastZeroArgUpdateHandleToken),
        dispatch: dispatchFastUpdateZeroAlloc,
      };
    } else {
      fastZeroArgUpdateHandle = "";
      fastZeroArgUpdateHandleToken = "";
      fastZeroArgUpdatePayload = null;
      root.__jsbradgeFastUpdateMeta = null;
    }
  }

  safeSetDefault(root, "__jsbradgeCanSkipPhysicsUpdate", function canSkipPhysicsUpdate() {
    return Boolean(activeBehaviourHost && !hasAnyPhysicsUpdateBehaviour && pendingGodotEvents.length === 0);
  });

  safeSetDefault(root, "__jsbradgeTryFastUpdateTick", function tryFastUpdateTick(rawEvent) {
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
    const updateFn = typeof instance._process === "function"
      ? instance._process
      : (instance._process === undefined && typeof instance.Update === "function" ? instance.Update : null);
    const physicsFn = typeof instance._physics_process === "function" ? instance._physics_process : null;
    const entry = {
      handle,
      instance,
      updateFn,
      updateZeroArg: Boolean(updateFn && updateFn.length === 0),
      physicsFn,
      physicsZeroArg: Boolean(physicsFn && physicsFn.length === 0),
    };
    directSlotEntries[slotId] = entry;
    return entry;
  }

  mirrorGlobal("__jsbradgeReceiveGodotEventUtf8", function receiveGodotEventUtf8(heapU8, ptr, len) {
    const raw = decodeUtf8View(heapU8, ptr, len);
    if (raw && typeof root.__jsbradgeReceiveGodotEvent === "function") {
      root.__jsbradgeReceiveGodotEvent(raw);
    }
  });

  mirrorGlobal("__jsbradgeWebDirectBindSlotUtf8", function webDirectBindSlotUtf8(slotId, heapU8, ptr, len) {
    const idx = slotId | 0;
    if (idx <= 0) {
      return;
    }
    directSlotHandles[idx] = decodeUtf8View(heapU8, ptr, len);
    directSlotEntries[idx] = null;
  });

  mirrorGlobal("__jsbradgeWebDirectUnbindSlot", function webDirectUnbindSlot(slotId) {
    const idx = slotId | 0;
    if (idx <= 0) {
      return;
    }
    directSlotHandles[idx] = null;
    directSlotEntries[idx] = null;
  });

  mirrorGlobal("__jsbradgeWebDirectTick", function webDirectTick(slotId, methodId, delta) {
    if (!activeBehaviourHost || !activeBehaviourBridge || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const entry = resolveDirectSlotEntry(slotId | 0);
    if (!entry) {
      return 0;
    }
    let op = null;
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
    if (op && typeof op.then === "function") {
      op.catch(onAsyncBehaviourError);
    }
    return 1;
  });

  function buildDirectSlotEntry(handle, instance) {
    const updateFn = typeof instance._process === "function"
      ? instance._process
      : (instance._process === undefined && typeof instance.Update === "function" ? instance.Update : null);
    const physicsFn = typeof instance._physics_process === "function" ? instance._physics_process : null;
    if (typeof instance.PhysicsUpdate === "function" || typeof instance.FixedUpdate === "function" || physicsFn) {
      hasAnyPhysicsUpdateBehaviour = true;
    }
    return {
      handle,
      instance,
      updateFn,
      updateZeroArg: Boolean(updateFn && updateFn.length === 0),
      physicsFn,
      physicsZeroArg: Boolean(physicsFn && physicsFn.length === 0),
    };
  }

  mirrorGlobal(
    "__jsbradgeWebDirectStart",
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
      const nativeObj = activeBehaviourBridge.wrapTypedObject(objClassId >>> 0, objectHandle);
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
        directSlotEntries[idx] = record && record.instance ? buildDirectSlotEntry(handle, record.instance) : null;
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
        directSlotEntries[idx] = record && record.instance ? buildDirectSlotEntry(handle, record.instance) : null;
        return 1;
      }
      return 0;
    },
  );

  mirrorGlobal("__jsbradgeWebDirectEnterTree", function webDirectEnterTree(slotId) {
    const idx = slotId | 0;
    if (idx <= 0 || !activeBehaviourHost || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const handle = directSlotHandles[idx];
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

  mirrorGlobal("__jsbradgeWebDirectExitTree", function webDirectExitTree(slotId) {
    const idx = slotId | 0;
    if (idx <= 0 || !activeBehaviourHost || pendingGodotEvents.length !== 0) {
      return 0;
    }
    const handle = directSlotHandles[idx];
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

  mirrorGlobal("__jsbradgeWebDirectDestroy", function webDirectDestroy(slotId) {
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

  function ensureMiniGameBehaviourHost(bridge) {
    if (!bridge || Number(bridge.runtimeId) <= 0) {
      return null;
    }
    const runtimeId = Number(bridge.runtimeId) >>> 0;
    if (activeBehaviourHost && activeBehaviourRuntimeId === runtimeId) {
      return activeBehaviourHost;
    }
    installWebFastInputHost(bridge);
    const entryModule = root.__jsbradgeLoadPuertsMiniGameModule("entry");
    if (!entryModule || typeof entryModule.createGodotJsBehaviourHost !== "function") {
      throw new Error("小游戏业务入口模块缺少 createGodotJsBehaviourHost 导出。");
    }
    activeBehaviourHost = entryModule.createGodotJsBehaviourHost({
      typedBridge: bridge,
      recordEvent: function recordMiniGameBehaviourEvent(type, detail) {
        emitRuntimeLog("info", String(type || "ts-event"), detail);
      },
    });
    const previousRuntimeId = activeBehaviourRuntimeId;
    activeBehaviourRuntimeId = runtimeId;
    activeBehaviourBridge = bridge;
    hasAnyPhysicsUpdateBehaviour = false;
    fastZeroArgUpdateHandle = "";
    fastZeroArgUpdateHandleToken = "";
    fastZeroArgUpdatePayload = null;
    if (previousRuntimeId !== 0 && previousRuntimeId !== runtimeId) {
      directSlotHandles.length = 0;
    }
    directSlotEntries.length = 0;
    root.__jsbradgeFastUpdateMeta = null;
    mirrorGlobal("__jsbradgeMiniGameBehaviourHost", activeBehaviourHost);
    try {
      root.__jsbradgeMiniGameBehaviourHost = activeBehaviourHost;
    } catch (error) {
      // Ignore non-writable root assignment.
    }
    emitRuntimeLog("info", "minigame-ts-behaviour-host-ready", {
      runtimeId,
    });
    return activeBehaviourHost;
  }

  function hydrateGodotPayloadValue(value, bridge, depth) {
    if (depth > 6 || !value || typeof value !== "object") {
      return value;
    }
    if (Array.isArray(value)) {
      const mapped = new Array(value.length);
      for (let i = 0; i < value.length; i += 1) {
        mapped[i] = hydrateGodotPayloadValue(value[i], bridge, depth + 1);
      }
      return mapped;
    }
    const typedObjectHandle = value.typedObjectHandle;
    const typedClassId = value.typedClassId;
    if (
      (value.__jsbradgeBackendTypedObjectRef === true || value.__godotType === "ObjectRef") &&
      (typeof typedObjectHandle === "number" || typeof typedObjectHandle === "bigint") &&
      Number(typedObjectHandle) > 0 &&
      typeof bridge.wrapTypedObject === "function"
    ) {
      return bridge.wrapTypedObject(Number(typedClassId || 0) >>> 0, typedObjectHandle);
    }
    const hydrated = {};
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      hydrated[key] = hydrateGodotPayloadValue(value[key], bridge, depth + 1);
    }
    return hydrated;
  }

  function dispatchSingleGodotEvent(event, bridge) {
    const host = ensureMiniGameBehaviourHost(bridge);
    if (!host) {
      return;
    }
    const eventType = String(event && event.type || "");
    const rawPayload = event && event.payload && typeof event.payload === "object" ? event.payload : {};
    if (
      eventType === "godot.behaviour.physics_update" &&
      !hasAnyPhysicsUpdateBehaviour
    ) {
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
      const hydratedPayload = hydrateGodotPayloadValue(rawPayload, bridge, 0);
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
      if (pendingGodotEvents.length > 0 && !retryTimerScheduled && typeof setTimeout === "function") {
        retryTimerScheduled = true;
        setTimeout(function retryPendingGodotEvents() {
          retryTimerScheduled = false;
          flushPendingGodotEvents(resolveBridge);
        }, 16);
      }
      return;
    }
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

  safeSetDefault(root, "__jsbradgeForwardMiniGameGodotEvent", function forwardMiniGameGodotEvent(event, resolveBridge) {
    if (!event || typeof event !== "object" || typeof event.type !== "string") {
      return;
    }
    const eventType = event.type;
    if (eventType !== "godot.signal" && eventType.indexOf("godot.behaviour.") !== 0) {
      return;
    }
    if (activeBehaviourHost && activeBehaviourBridge && pendingGodotEvents.length === 0) {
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
      pendingGodotEvents.splice(0, pendingGodotEvents.length - 128);
    }
    flushPendingGodotEvents(resolveBridge);
  });

  safeSetDefault(root, "__jsbradgeMiniGameCompat", {
    version: compatVersion,
    resourceRoot,
    hasWxRequire: typeof root.wxRequire === "function",
    hasPromiseRejectCallback: typeof root.__tgjsSetPromiseRejectCallback === "function",
  });

  emitRuntimeLog("info", "jsbradge-minigame-compat-installed", root.__jsbradgeMiniGameCompat);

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
    const logger = root.__jsbradgeEmitRuntimeLog || root.__jsbradgeRecordRuntimeLog;
    if (typeof logger === "function") {
      logger(level, source, detail);
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
