#!/usr/bin/env node
"use strict";

const net = require("net");
const path = require("path");
const { pathToFileURL } = require("url");

let nextMessageId = 1;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.bundle) {
    throw new Error("--bundle is required");
  }

  const bundle = await loadBundle(options.bundle);
  if (!bundle || typeof bundle.createGodotJsBehaviourHost !== "function") {
    throw new Error("Bundle must export createGodotJsBehaviourHost");
  }

  const server = net.createServer(socket => {
    handleConnection(socket, bundle.createGodotJsBehaviourHost);
  });

  server.on("error", error => {
    throw error;
  });

  server.listen(options.port, options.host, () => {
    console.log(`editor-ts-host-listening ${options.host}:${options.port}`);
  });
}

function parseArgs(args) {
  const options = {
    host: "127.0.0.1",
    port: 19080,
    bundle: "",
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--bundle") {
      options.bundle = requireValue(args, index);
      index += 1;
    } else if (arg === "--host") {
      options.host = requireValue(args, index);
      index += 1;
    } else if (arg === "--port") {
      options.port = Number(requireValue(args, index));
      if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65535) {
        throw new Error("--port must be a TCP port number");
      }
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function requireValue(args, index) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${args[index]} requires a value`);
  }
  return value;
}

async function loadBundle(bundlePath) {
  const absolutePath = path.resolve(bundlePath);
  try {
    return require(absolutePath);
  } catch (error) {
    if (error && error.code !== "ERR_REQUIRE_ESM") {
      throw error;
    }
    return import(pathToFileURL(absolutePath).href);
  }
}

function handleConnection(socket, createGodotJsBehaviourHost) {
  const pending = new Map();
  const bridge = {
    call(op, params) {
      return sendApiCall(socket, pending, op, params);
    },
  };
  const context = {
    bridge,
    input: {
      mouseDown: false,
      mouseUp: false,
      touchCount: 0,
    },
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    recordEvent(type, detail) {
      writeMessage(socket, createMessage("runtime_log", {
        level: "info",
        event: type,
        detail,
      }));
    },
  };
  const host = createGodotJsBehaviourHost(bridge, context);
  let buffer = "";

  socket.setEncoding("utf8");
  socket.on("data", chunk => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line.length > 0) {
        handleLine(line, socket, host, pending);
      }
      newlineIndex = buffer.indexOf("\n");
    }
  });

  socket.on("close", () => {
    for (const waiter of pending.values()) {
      waiter.reject(new Error("editor_ts_host_socket_closed"));
    }
    pending.clear();
  });

  socket.on("error", error => {
    for (const waiter of pending.values()) {
      waiter.reject(error);
    }
    pending.clear();
  });
}

function sendApiCall(socket, pending, op, params) {
  const message = createMessage("api_call", {
    op,
    params: params && typeof params === "object" && !Array.isArray(params) ? params : {},
  });

  return new Promise((resolve, reject) => {
    pending.set(message.id, { resolve, reject });
    writeMessage(socket, message);
  });
}

async function handleLine(line, socket, host, pending) {
  try {
    const message = JSON.parse(line);
    const errors = validateIncomingMessage(message);
    if (errors.length > 0) {
      writeFatal(socket, new Error(errors.join("; ")), { line });
      return;
    }

    if (message.type === "api_result") {
      handleApiResult(message, pending);
      return;
    }

    if (message.type === "behaviour_event") {
      const result = await host.dispatchEvent(message.payload.event);
      writeMessage(socket, createMessage("runtime_log", {
        level: "debug",
        event: "behaviour-event-dispatched",
        detail: result,
      }, `${message.id}:result`));
    }
  } catch (error) {
    writeFatal(socket, error, { line });
  }
}

function handleApiResult(message, pending) {
  const requestId = message.payload.requestId;
  const waiter = pending.get(requestId);
  if (!waiter) {
    return;
  }
  pending.delete(requestId);
  if (message.payload.ok) {
    waiter.resolve(message.payload.value);
    return;
  }

  const error = new Error(message.payload.error || "api_result_failed");
  error.code = message.payload.errorCode;
  error.details = message.payload.details;
  waiter.reject(error);
}

function validateIncomingMessage(message) {
  const errors = [];
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return ["message must be an object"];
  }
  if (typeof message.id !== "string" || message.id.length === 0) {
    errors.push("message.id is required");
  }
  if (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp)) {
    errors.push("message.timestamp must be a finite number");
  }
  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    errors.push("message.payload must be an object");
    return errors;
  }
  if (message.type === "behaviour_event") {
    if (!message.payload.event || typeof message.payload.event !== "object" || Array.isArray(message.payload.event)) {
      errors.push("payload.event must be an object");
    } else if (typeof message.payload.event.type !== "string" || message.payload.event.type.length === 0) {
      errors.push("payload.event.type is required");
    }
    return errors;
  }
  if (message.type === "api_result") {
    if (typeof message.payload.requestId !== "string" || message.payload.requestId.length === 0) {
      errors.push("payload.requestId is required");
    }
    if (typeof message.payload.ok !== "boolean") {
      errors.push("payload.ok is required");
    }
    if (message.payload.ok === false) {
      if (typeof message.payload.errorCode !== "string" || message.payload.errorCode.length === 0) {
        errors.push("payload.errorCode is required when ok is false");
      }
      if (typeof message.payload.error !== "string" || message.payload.error.length === 0) {
        errors.push("payload.error is required when ok is false");
      }
    }
    return errors;
  }
  errors.push("message.type is invalid");
  return errors;
}

function createMessage(type, payload, id) {
  return {
    id: id || `editor-ts-host-${nextMessageId++}`,
    type,
    timestamp: Date.now(),
    payload,
  };
}

function writeFatal(socket, error, detail) {
  writeMessage(socket, createMessage("fatal", {
    message: error && error.message ? error.message : String(error),
    stack: error && error.stack ? error.stack : undefined,
    detail,
  }));
}

function writeMessage(socket, message) {
  if (!socket.destroyed) {
    socket.write(`${JSON.stringify(message)}\n`);
  }
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
