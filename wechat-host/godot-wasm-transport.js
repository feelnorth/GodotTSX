export class WeChatGodotWasmBridgeTransport {
  constructor(options = {}) {
    this.wx = options.wx ?? null;
    this.module = options.module ?? null;
    this.dispatcher = options.dispatcher ?? null;
    this.dispatchFunctionName = options.dispatchFunctionName ?? "jsbradge_dispatch_json";
    this.queueBeforeReady = options.queueBeforeReady ?? true;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.pending = [];
    this.events = [];
    this.eventListeners = new Set();
    this.readyWaiters = [];
    this.ready = options.ready ?? Boolean(this.dispatcher || this.module);

    if (typeof options.onEvent === "function") {
      this.eventListeners.add(options.onEvent);
    }
  }

  send(command) {
    const json = JSON.stringify(command);
    const dispatched = this.dispatchJson(json, command.id);
    if (dispatched) {
      return dispatched;
    }

    this.persistPending(json);
    if (!this.queueBeforeReady) {
      return this.bridgeFail(command.id, "bridge_dispatcher_not_attached", "bridge_dispatcher_not_attached");
    }

    return this.enqueuePending(command, json);
  }

  attachDispatcher(dispatcher, options = {}) {
    this.dispatcher = dispatcher;
    this.ready = true;
    this.resolveReadyWaiters();
    return options.flush === false ? [] : this.flushPending();
  }

  attachModule(module, options = {}) {
    this.module = module;
    this.ready = true;
    this.resolveReadyWaiters();
    return options.flush === false ? [] : this.flushPending();
  }

  setReady(ready) {
    this.ready = Boolean(ready);
    if (!this.ready) {
      return [];
    }
    this.resolveReadyWaiters();
    return this.flushPending();
  }

  isReady() {
    return this.ready && Boolean(this.dispatcher || this.module);
  }

  waitUntilReady(timeoutMs = this.timeoutMs) {
    if (this.isReady()) {
      return Promise.resolve(true);
    }

    return new Promise(resolve => {
      const waiter = { resolve, timeoutHandle: undefined };
      if (timeoutMs > 0 && typeof globalThis.setTimeout === "function") {
        waiter.timeoutHandle = globalThis.setTimeout(() => {
          this.readyWaiters = this.readyWaiters.filter(item => item !== waiter);
          resolve(false);
        }, timeoutMs);
      }
      this.readyWaiters.push(waiter);
    });
  }

  pendingCount() {
    return this.pending.length;
  }

  flushPending() {
    if (!this.isReady()) {
      return Promise.resolve([]);
    }

    const pending = this.pending.splice(0, this.pending.length);
    const results = pending.map(async entry => {
      this.clearPendingTimeout(entry);
      const result =
        (await this.dispatchJson(entry.json, entry.command.id)) ??
        this.bridgeFail(entry.command.id, "bridge_dispatcher_not_attached", "bridge_dispatcher_not_attached");
      entry.resolve(result);
      return result;
    });
    return Promise.all(results);
  }

  addEventListener(listener) {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  installGlobalEventReceiver(root = globalThis, name = "__jsbradgeReceiveGodotEvent") {
    if (!root || typeof root !== "object") {
      return () => {};
    }
    const previous = root[name];
    root[name] = event => this.receiveEvent(event);
    return () => {
      if (previous === undefined) {
        delete root[name];
      } else {
        root[name] = previous;
      }
    };
  }

  receiveEvent(event) {
    const normalized = this.normalizeEvent(event);
    this.events.push(normalized);
    for (const listener of this.eventListeners) {
      listener(normalized);
    }
    return normalized;
  }

  takeEvents() {
    return this.events.splice(0, this.events.length);
  }

  debugSnapshot() {
    return {
      ready: this.ready,
      isReady: this.isReady(),
      pendingCount: this.pending.length,
      eventCount: this.events.length,
      hasDispatcher: Boolean(this.dispatcher),
      hasModule: Boolean(this.module),
      dispatchFunctionName: this.dispatchFunctionName,
    };
  }

  resolveAssetPath(path) {
    if (!this.wx || !this.wx.env || !this.wx.env.USER_DATA_PATH) {
      return path;
    }
    if (path.startsWith("user://")) {
      return `${this.wx.env.USER_DATA_PATH}/${path.slice("user://".length)}`;
    }
    return path;
  }

  dispatchJson(json, commandId) {
    try {
      if (this.dispatcher && typeof this.dispatcher.dispatchJson === "function") {
        return this.normalizeDispatchResult(this.dispatcher.dispatchJson(json), commandId);
      }

      if (this.module && typeof this.module[this.dispatchFunctionName] === "function") {
        return this.normalizeDispatchResult(this.module[this.dispatchFunctionName](json), commandId);
      }

      if (this.module && typeof this.module.ccall === "function") {
        return this.normalizeDispatchResult(
          this.module.ccall(this.dispatchFunctionName, "string", ["string"], [json]),
          commandId,
        );
      }
    } catch (error) {
      return this.bridgeFail(commandId, error instanceof Error ? error.message : String(error), "bridge_dispatch_failed");
    }

    return null;
  }

  normalizeDispatchResult(raw, commandId) {
    if (raw && typeof raw.then === "function") {
      return raw
        .then(value => this.normalizeDispatchResult(value, commandId))
        .catch(error => this.bridgeFail(commandId, error instanceof Error ? error.message : String(error), "bridge_dispatch_failed"));
    }

    try {
      const value = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (value && typeof value === "object" && "ok" in value && "commandId" in value) {
        return value;
      }
      return { ok: true, commandId, value: value ?? null };
    } catch (error) {
      return this.bridgeFail(commandId, error instanceof Error ? error.message : String(error), "bridge_result_parse_failed");
    }
  }

  enqueuePending(command, json) {
    return new Promise(resolve => {
      const entry = { command, json, resolve, timeoutHandle: undefined };
      if (this.timeoutMs > 0 && typeof globalThis.setTimeout === "function") {
        entry.timeoutHandle = globalThis.setTimeout(() => {
          this.pending = this.pending.filter(item => item !== entry);
          resolve(this.bridgeFail(command.id, "bridge_dispatcher_not_attached", "bridge_dispatch_timeout"));
        }, this.timeoutMs);
      }
      this.pending.push(entry);
    });
  }

  normalizeEvent(event) {
    const parsed = typeof event === "string" ? JSON.parse(event) : event;
    if (!parsed || typeof parsed !== "object") {
      return { type: "godot.event", payload: { value: parsed }, timestamp: Date.now() };
    }
    return {
      type: parsed.type ?? "godot.event",
      payload: parsed.payload && typeof parsed.payload === "object" ? parsed.payload : {},
      timestamp: parsed.timestamp ?? Date.now(),
    };
  }

  persistPending(json) {
    if (this.wx && typeof this.wx.setStorageSync === "function") {
      this.wx.setStorageSync("jsbradge:lastPendingCommand", json);
      this.wx.setStorageSync("jsbradge:pendingCount", this.pending.length + 1);
    }
  }

  resolveReadyWaiters() {
    const waiters = this.readyWaiters.splice(0, this.readyWaiters.length);
    for (const waiter of waiters) {
      if (waiter.timeoutHandle !== undefined && typeof globalThis.clearTimeout === "function") {
        globalThis.clearTimeout(waiter.timeoutHandle);
      }
      waiter.resolve(this.isReady());
    }
  }

  clearPendingTimeout(entry) {
    if (entry.timeoutHandle !== undefined && typeof globalThis.clearTimeout === "function") {
      globalThis.clearTimeout(entry.timeoutHandle);
    }
  }

  bridgeFail(commandId, error, errorCode) {
    return {
      ok: false,
      commandId,
      error,
      errorCode,
    };
  }
}
