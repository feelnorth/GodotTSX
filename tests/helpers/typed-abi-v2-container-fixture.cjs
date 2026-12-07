"use strict";

function createTypedAbiV2ContainerFixture(sdk, options = {}) {
  const runtimeId = Number(options.runtimeId || 71) >>> 0;
  const memory = new WebAssembly.Memory({ initial: 16 });
  const stores = new Map();
  const allocator = createLinearAllocator(memory);
  let nextSlot = 1;
  let failNextMutation = false;
  const stats = {
    binaryDispatchCount: 0,
    handleCreateCount: 0,
    genericCreateCount: 0,
    compatibilityCreatePackedCount: 0,
    releaseCount: 0,
    get createCount() {
      return this.handleCreateCount;
    },
    get liveHandleCount() {
      return stores.size;
    },
  };

  const module = {
    runtimeId,
    wasmMemory: memory,
    get HEAPU8() {
      return new Uint8Array(memory.buffer);
    },
    _malloc: allocator.allocate,
    _free: allocator.release,
    godottsx_typed_abi_version: () => 2,
    godottsx_typed_abi_capabilities: () => 0xff,
    godottsx_typed_abi_runtime_id: () => runtimeId,
    godottsx_typed_abi_dispatch_v2(_runtimeId, _requestPointer, _requestSize, responsePointer) {
      const view = new DataView(memory.buffer);
      writeResponse(view, responsePointer, [null]);
      return 0;
    },
    godottsx_typed_abi_resume_v2: () => 0,
    godottsx_typed_abi_discard_v2: () => 0,
    godottsx_typed_container_batch_read(callRuntimeId, requestPointer, requestSize, responsePointer) {
      return processContainerBatch(false, callRuntimeId, requestPointer, requestSize, responsePointer);
    },
    godottsx_typed_container_batch_write(callRuntimeId, requestPointer, requestSize, responsePointer) {
      return processContainerBatch(true, callRuntimeId, requestPointer, requestSize, responsePointer);
    },
  };

  function processContainerBatch(write, callRuntimeId, requestPointer, requestSize, responsePointer) {
    stats.binaryDispatchCount += 1;
    if ((callRuntimeId >>> 0) !== runtimeId) return -6;
    const view = new DataView(memory.buffer);
    if (view.getUint32(requestPointer, true) !== 0x3242534a || view.getUint32(requestPointer + 4, true) !== 2) return -4;
    if (view.getUint32(requestPointer + 8, true) !== runtimeId) return -6;
    const count = view.getUint32(requestPointer + 12, true);
    const operationsOffset = view.getUint32(requestPointer + 16, true);
    if (count < 1 || count > 1024) return -7;
    if (operationsOffset + count * 152 > requestSize) return -2;

    const results = [];
    for (let index = 0; index < count; index += 1) {
      const operationPointer = requestPointer + operationsOffset + index * 152;
      const operation = view.getUint32(operationPointer, true);
      const resultIndex = view.getUint32(operationPointer + 4, true);
      const key = readDescriptor(view, requestPointer, operationPointer + 24);
      const input = readDescriptor(view, requestPointer, operationPointer + 88);

      if (operation === sdk.CONTAINER_OPERATION.CREATE_CONTAINER) {
        if (!write) return -8;
        const created = createEmptyStore(resultIndex);
        if (!created) return -8;
        stats.genericCreateCount += 1;
        results.push(created.handle);
        continue;
      }
      if (operation === sdk.CONTAINER_OPERATION.CREATE_PACKED) {
        if (!write || resultIndex < 37 || resultIndex > 46) return -8;
        const created = createStore(4, resultIndex, Array.from(input || []));
        stats.compatibilityCreatePackedCount += 1;
        results.push(created.handle);
        continue;
      }

      const handle = {
        runtimeId: view.getUint32(operationPointer + 8, true),
        slot: view.getUint32(operationPointer + 12, true),
        generation: view.getUint32(operationPointer + 16, true),
        kind: view.getUint32(operationPointer + 20, true),
      };
      const store = stores.get(handle.slot);
      if (!store || handle.runtimeId !== runtimeId || handle.generation !== store.handle.generation || handle.kind !== store.handle.kind) return -6;
      if (store.handle.kind === 4 && resultIndex !== store.wireKind) return -8;
      if (operation === sdk.CONTAINER_OPERATION.RELEASE) {
        if (!write) return -8;
        stores.delete(handle.slot);
        stats.releaseCount += 1;
        results.push(true);
        continue;
      }
      if (failNextMutation && write) {
        failNextMutation = false;
        return -11;
      }

      const result = executeOperation(write, operation, store, key, input);
      if (result && result.__fixtureError) return result.status;
      results.push(result);
    }
    writeResponse(view, responsePointer, results);
    return 0;
  }

  function createEmptyStore(containerKind) {
    if (containerKind === 2) return createStore(2, 0, []);
    if (containerKind === 3) return createStore(3, 0, new Map());
    if (containerKind >= 37 && containerKind <= 46) return createStore(4, containerKind, []);
    return null;
  }

  function createStore(kind, wireKind, value) {
    const slot = nextSlot++;
    const handle = Object.freeze({ runtimeId, slot, generation: 1, kind });
    const store = { handle, wireKind, value };
    stores.set(slot, store);
    stats.handleCreateCount += 1;
    return store;
  }

  function executeOperation(write, operation, store, key, input) {
    const value = store.value;
    if (operation === sdk.CONTAINER_OPERATION.SIZE) return store.handle.kind === 3 ? value.size : value.length;
    if (operation === sdk.CONTAINER_OPERATION.DUPLICATE) {
      const clone = store.handle.kind === 3
        ? new Map(Array.from(value, ([entryKey, entryValue]) => [cloneValue(entryKey), cloneValue(entryValue)]))
        : value.map(cloneValue);
      return createStore(store.handle.kind, store.wireKind, clone).handle;
    }
    if (operation === sdk.CONTAINER_OPERATION.CLEAR) {
      if (!write) return fixtureError(-8);
      if (store.handle.kind === 3) value.clear();
      else value.length = 0;
      return true;
    }
    if (store.handle.kind === 2 || store.handle.kind === 4) {
      const index = Number(key);
      if (operation === sdk.CONTAINER_OPERATION.GET_INDEX) {
        if (!Number.isInteger(index) || index < 0 || index >= value.length) return fixtureError(-2);
        return cloneValue(value[index]);
      }
      if (operation === sdk.CONTAINER_OPERATION.SET_INDEX) {
        if (!write || !Number.isInteger(index) || index < 0 || index >= value.length) return fixtureError(-2);
        value[index] = cloneValue(input);
        return true;
      }
      if (operation === sdk.CONTAINER_OPERATION.PUSH) {
        if (!write) return fixtureError(-8);
        value.push(cloneValue(input));
        return value.length;
      }
      if (operation === sdk.CONTAINER_OPERATION.ERASE && store.handle.kind === 2) {
        if (!write) return fixtureError(-8);
        const found = value.findIndex((entry) => Object.is(entry, input));
        if (found >= 0) value.splice(found, 1);
        return found >= 0;
      }
      return fixtureError(-1);
    }
    if (store.handle.kind === 3) {
      if (operation === sdk.CONTAINER_OPERATION.GET_KEY) return value.has(key) ? cloneValue(value.get(key)) : null;
      if (operation === sdk.CONTAINER_OPERATION.HAS_KEY) return value.has(key);
      if (operation === sdk.CONTAINER_OPERATION.SET_KEY) {
        if (!write) return fixtureError(-8);
        value.set(cloneValue(key), cloneValue(input));
        return true;
      }
      if (operation === sdk.CONTAINER_OPERATION.ERASE) {
        if (!write) return fixtureError(-8);
        return value.delete(key);
      }
      if (operation === sdk.CONTAINER_OPERATION.ITERATE) {
        const entry = Array.from(value.entries())[Number(key)];
        if (!entry) return null;
        return createStore(2, 0, [cloneValue(entry[0]), cloneValue(entry[1])]).handle;
      }
    }
    return fixtureError(-1);
  }

  function readDescriptor(view, requestPointer, descriptorPointer) {
    const kind = view.getUint32(descriptorPointer, true);
    const payloadOffset = view.getUint32(descriptorPointer + 8, true);
    const payloadSize = view.getUint32(descriptorPointer + 12, true);
    if (kind === 0) return undefined;
    if (kind === 1) return view.getFloat64(descriptorPointer + 32, true) !== 0;
    if (kind === 2) {
      const low = BigInt(view.getUint32(descriptorPointer + 16, true));
      const high = BigInt(view.getUint32(descriptorPointer + 20, true));
      const signed = BigInt.asIntN(64, low | (high << 32n));
      return signed >= BigInt(Number.MIN_SAFE_INTEGER) && signed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(signed) : signed;
    }
    if (kind === 3) return view.getFloat64(descriptorPointer + 32, true);
    if (kind === 4) return new TextDecoder().decode(new Uint8Array(memory.buffer, requestPointer + payloadOffset, payloadSize));
    if (kind === 19) return { x: scalar(0), y: scalar(1) };
    if (kind === 20) return { x: scalar(0), y: scalar(1), z: scalar(2) };
    if (kind === 21) return { r: scalar(0), g: scalar(1), b: scalar(2), a: scalar(3) };
    if (kind === 22) return { x: scalar(0), y: scalar(1), z: scalar(2), w: scalar(3) };
    if (kind === 37) return Array.from(new Uint8Array(memory.buffer, requestPointer + payloadOffset, payloadSize));
    if (kind === 38) return readTypedPayload(payloadOffset, payloadSize, 4, (offset) => view.getInt32(requestPointer + offset, true));
    if (kind === 39) return readTypedPayload(payloadOffset, payloadSize, 8, (offset) => view.getBigInt64(requestPointer + offset, true));
    if (kind === 40) return readTypedPayload(payloadOffset, payloadSize, 4, (offset) => view.getFloat32(requestPointer + offset, true));
    if (kind === 41) return readTypedPayload(payloadOffset, payloadSize, 8, (offset) => view.getFloat64(requestPointer + offset, true));
    if (kind === 64) {
      const slot = view.getUint32(descriptorPointer + 20, true);
      return stores.get(slot)?.value;
    }
    return undefined;

    function scalar(index) {
      return view.getFloat64(descriptorPointer + 32 + index * 8, true);
    }
  }

  function readTypedPayload(payloadOffset, payloadSize, bytes, read) {
    const values = [];
    for (let offset = payloadOffset; offset < payloadOffset + payloadSize; offset += bytes) values.push(read(offset));
    return values;
  }

  function writeResponse(view, responsePointer, values) {
    const descriptorOffset = 32;
    let payloadCursor = descriptorOffset + values.length * 64;
    for (let index = 0; index < values.length; index += 1) {
      const descriptorPointer = responsePointer + descriptorOffset + index * 64;
      new Uint8Array(memory.buffer, descriptorPointer, 64).fill(0);
      payloadCursor = writeDescriptor(view, responsePointer, descriptorPointer, values[index], payloadCursor);
    }
    view.setUint32(responsePointer, 0x3242534a, true);
    view.setUint32(responsePointer + 4, 2, true);
    view.setInt32(responsePointer + 8, 0, true);
    view.setUint32(responsePointer + 16, descriptorOffset, true);
    view.setUint32(responsePointer + 20, values.length, true);
    view.setUint32(responsePointer + 24, descriptorOffset, true);
    view.setUint32(responsePointer + 28, payloadCursor, true);
  }

  function writeDescriptor(view, responsePointer, descriptorPointer, value, payloadCursor) {
    if (value === undefined || value === null) {
      view.setUint32(descriptorPointer, 0, true);
      return payloadCursor;
    }
    if (isFixtureHandle(value)) {
      const store = stores.get(value.slot);
      view.setUint32(descriptorPointer, 64, true);
      view.setUint32(descriptorPointer + 4, 4, true);
      view.setUint32(descriptorPointer + 16, value.runtimeId, true);
      view.setUint32(descriptorPointer + 20, value.slot, true);
      view.setUint32(descriptorPointer + 24, value.generation, true);
      view.setUint32(descriptorPointer + 28, value.kind, true);
      view.setFloat64(descriptorPointer + 32, store?.wireKind || 0, true);
      return payloadCursor;
    }
    if (typeof value === "boolean") {
      view.setUint32(descriptorPointer, 1, true);
      view.setFloat64(descriptorPointer + 32, value ? 1 : 0, true);
      return payloadCursor;
    }
    if (typeof value === "bigint" || Number.isInteger(value)) {
      const integer = BigInt.asUintN(64, typeof value === "bigint" ? value : BigInt(value));
      view.setUint32(descriptorPointer, 2, true);
      view.setUint32(descriptorPointer + 16, Number(integer & 0xffffffffn), true);
      view.setUint32(descriptorPointer + 20, Number((integer >> 32n) & 0xffffffffn), true);
      return payloadCursor;
    }
    if (typeof value === "number") {
      view.setUint32(descriptorPointer, 3, true);
      view.setFloat64(descriptorPointer + 32, value, true);
      return payloadCursor;
    }
    if (typeof value === "string") {
      const encoded = new TextEncoder().encode(value);
      view.setUint32(descriptorPointer, 4, true);
      view.setUint32(descriptorPointer + 8, payloadCursor, true);
      view.setUint32(descriptorPointer + 12, encoded.length, true);
      new Uint8Array(memory.buffer, responsePointer + payloadCursor, encoded.length).set(encoded);
      return payloadCursor + encoded.length;
    }
    const keys = Object.prototype.hasOwnProperty.call(value, "r")
      ? ["r", "g", "b", "a"]
      : Object.prototype.hasOwnProperty.call(value, "w")
        ? ["x", "y", "z", "w"]
        : Object.prototype.hasOwnProperty.call(value, "z")
          ? ["x", "y", "z"]
          : ["x", "y"];
    view.setUint32(descriptorPointer, keys[0] === "r" ? 21 : keys.length === 4 ? 22 : keys.length === 3 ? 20 : 19, true);
    keys.forEach((key, index) => view.setFloat64(descriptorPointer + 32 + index * 8, value[key], true));
    return payloadCursor;
  }

  return {
    module,
    stats,
    failNextMutation() {
      failNextMutation = true;
    },
  };
}

function createLinearAllocator(memory) {
  let cursor = 1024;
  const active = new Map();
  const free = [];
  return {
    allocate(size) {
      const alignedSize = (Number(size) + 7) & ~7;
      free.sort((left, right) => left.size - right.size);
      const index = free.findIndex((block) => block.size >= alignedSize);
      if (index >= 0) {
        const block = free.splice(index, 1)[0];
        active.set(block.pointer, block.size);
        return block.pointer;
      }
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + alignedSize;
      const neededPages = Math.ceil((cursor - memory.buffer.byteLength) / 65536);
      if (neededPages > 0) memory.grow(neededPages);
      active.set(pointer, alignedSize);
      return pointer;
    },
    release(pointer) {
      const size = active.get(pointer);
      if (size === undefined) return;
      active.delete(pointer);
      free.push({ pointer, size });
    },
  };
}

function cloneValue(value) {
  if (value === undefined || value === null || typeof value !== "object") return value;
  return structuredClone(value);
}

function isFixtureHandle(value) {
  return value && typeof value === "object" && Number.isInteger(value.slot) && Number.isInteger(value.kind);
}

function fixtureError(status) {
  return { __fixtureError: true, status };
}

module.exports = { createTypedAbiV2ContainerFixture };
