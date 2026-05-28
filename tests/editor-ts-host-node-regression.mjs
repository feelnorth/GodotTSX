import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-editor-ts-host-"));
const bundlePath = path.join(tempDir, "probe-bundle.cjs");

const missingBundleResult = childProcess.spawnSync(process.execPath, ["tools/editor-ts-host/editor-ts-host.cjs"], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingBundleResult.status, 0);
assert.match(missingBundleResult.stderr, /--bundle is required/);

fs.writeFileSync(
  bundlePath,
  `
"use strict";

exports.createGodotJsBehaviourHost = function createGodotJsBehaviourHost(bridge, context) {
  return {
    async dispatchEvent(event) {
      if (event.type !== "godot.behaviour.start") {
        return { status: "ignored" };
      }
      context.recordEvent("probe-started", { handle: event.payload.handle });
      const value = await bridge.call("papi.object.call", {
        target: event.payload.handle,
        method: "ping",
        args: [{ value: 7 }],
      });
      context.recordEvent("probe-api-result", value);
      return { status: "started", handle: event.payload.handle };
    },
  };
};
`,
  "utf8",
);

const port = await getFreePort();
const hostProcess = childProcess.spawn(
  process.execPath,
  [
    "tools/editor-ts-host/editor-ts-host.cjs",
    "--bundle",
    bundlePath,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
);

let stdout = "";
let stderr = "";
let asyncError;
let cleaningUp = false;
let socket;
hostProcess.stdout.on("data", chunk => {
  stdout += chunk;
});
hostProcess.stderr.on("data", chunk => {
  stderr += chunk;
});
hostProcess.once("error", error => {
  captureAsyncError(error);
});
hostProcess.once("exit", (code, signal) => {
  if (!cleaningUp) {
    captureAsyncError(new Error(`Editor TS Host exited unexpectedly with code=${code} signal=${signal}.\nstdout=${stdout}\nstderr=${stderr}`));
  }
});

try {
  await waitFor(() => stdout.includes(`editor-ts-host-listening 127.0.0.1:${port}`), () => {
    return `Editor TS Host did not start.\nstdout=${stdout}\nstderr=${stderr}`;
  });

  socket = net.createConnection({ host: "127.0.0.1", port });
  const messages = [];
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", chunk => {
    try {
      buffer += chunk;
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line.length > 0) {
          const message = JSON.parse(line);
          assert.deepEqual(validateEditorTsHostMessage(message), [], `invalid host message: ${line}`);
          messages.push(message);
          if (message.type === "api_call") {
            assert.equal(message.payload.op, "papi.object.call");
            assert.equal(message.payload.params.target, "probe-node");
            assert.equal(message.payload.params.method, "ping");
            writeMessage(socket, {
              id: "mock-api-result-1",
              type: "api_result",
              timestamp: Date.now(),
              payload: {
                requestId: message.id,
                ok: true,
                value: { pong: true },
              },
            });
          }
        }
        newlineIndex = buffer.indexOf("\n");
      }
    } catch (error) {
      captureAsyncError(error);
    }
  });
  socket.once("error", error => {
    captureAsyncError(error);
  });

  await once(socket, "connect");
  writeMessage(socket, {
    id: "mock-event-1",
    type: "behaviour_event",
    timestamp: Date.now(),
    payload: {
      event: {
        type: "godot.behaviour.start",
        payload: {
          className: "ProbeBehaviour",
          handle: "probe-node",
          object: {
            __godotType: "ObjectRef",
            handle: "probe-node",
            className: "Node",
          },
        },
      },
    },
  });

  await waitFor(() => messages.some(message => message.type === "runtime_log" && message.payload.event === "behaviour-event-dispatched"));

  const runtimeEvents = messages
    .filter(message => message.type === "runtime_log")
    .map(message => message.payload.event);
  assert.ok(runtimeEvents.includes("probe-started"));
  assert.ok(runtimeEvents.includes("probe-api-result"));
  assert.ok(runtimeEvents.includes("behaviour-event-dispatched"));
  assert.equal(messages.filter(message => message.type === "api_call").length, 1);

  socket.end();
  console.log("Editor TS Host node regression passed.");
} finally {
  cleaningUp = true;
  if (socket) {
    socket.destroy();
  }
  hostProcess.kill();
  fs.rmSync(tempDir, { recursive: true, force: true });
}

function captureAsyncError(error) {
  if (!asyncError) {
    asyncError = error instanceof Error ? error : new Error(String(error));
  }
}

function throwAsyncErrorIfAny() {
  if (asyncError) {
    throw asyncError;
  }
}

function writeMessage(socket, message) {
  assert.deepEqual(validateEditorTsHostMessage(message), [], `invalid test message: ${JSON.stringify(message)}`);
  socket.write(`${JSON.stringify(message)}\n`);
}

function validateEditorTsHostMessage(message) {
  const errors = [];
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return ["message must be an object"];
  }
  if (typeof message.id !== "string" || message.id.length === 0) {
    errors.push("message.id is required");
  }
  if (!isMessageType(message.type)) {
    errors.push("message.type is invalid");
  }
  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    errors.push("message.payload must be an object");
  } else {
    validatePayload(message.type, message.payload, errors);
  }
  if (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp)) {
    errors.push("message.timestamp must be a finite number");
  }
  return errors;
}

function validatePayload(type, payload, errors) {
  if (type === "behaviour_event") {
    if (!payload.event || typeof payload.event !== "object" || Array.isArray(payload.event)) {
      errors.push("payload.event must be an object");
    } else if (typeof payload.event.type !== "string" || payload.event.type.length === 0) {
      errors.push("payload.event.type is required");
    }
    return;
  }
  if (type === "api_call") {
    if (typeof payload.op !== "string" || payload.op.length === 0) {
      errors.push("payload.op is required");
    }
    if (!payload.params || typeof payload.params !== "object" || Array.isArray(payload.params)) {
      errors.push("payload.params must be an object");
    }
    return;
  }
  if (type === "api_result") {
    if (typeof payload.requestId !== "string" || payload.requestId.length === 0) {
      errors.push("payload.requestId is required");
    }
    if (typeof payload.ok !== "boolean") {
      errors.push("payload.ok is required");
    }
    if (payload.ok === false) {
      if (typeof payload.errorCode !== "string" || payload.errorCode.length === 0) {
        errors.push("payload.errorCode is required when ok is false");
      }
      if (typeof payload.error !== "string" || payload.error.length === 0) {
        errors.push("payload.error is required when ok is false");
      }
    }
    return;
  }
  if (type === "runtime_log") {
    if (typeof payload.level !== "string" || payload.level.length === 0) {
      errors.push("payload.level is required");
    }
    if (typeof payload.event !== "string" || payload.event.length === 0) {
      errors.push("payload.event is required");
    }
    return;
  }
  if (type === "fatal" && (typeof payload.message !== "string" || payload.message.length === 0)) {
    errors.push("payload.message is required");
  }
}

function isMessageType(type) {
  return (
    type === "behaviour_event" ||
    type === "api_call" ||
    type === "api_batch" ||
    type === "api_result" ||
    type === "godot.signal" ||
    type === "runtime_log" ||
    type === "fatal"
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

function once(emitter, eventName) {
  return new Promise((resolve, reject) => {
    emitter.once(eventName, resolve);
    emitter.once("error", reject);
  });
}

async function waitFor(predicate, describeFailure = () => "Timed out waiting for condition.") {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 5000) {
    throwAsyncErrorIfAny();
    if (predicate()) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throwAsyncErrorIfAny();
  throw new Error(describeFailure());
}
