"use strict";

const assert = require("node:assert/strict");
const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function connect(port, child) {
  let url;
  for (let i = 0; i < 150 && !url; i++) {
    assert.equal(child.exitCode, null, "Godot exited before starting the inspector");
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list");
      url = (await response.json())[0]?.webSocketDebuggerUrl;
    } catch { /* The runtime may still be starting. */ }
    if (!url) await delay(100);
  }
  assert.ok(url, "Missing V8 inspector endpoint");
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data), job = pending.get(message.id);
    if (!job) return;
    pending.delete(message.id);
    clearTimeout(job.timer);
    if (message.error) job.reject(Error(JSON.stringify(message.error)));
    else job.resolve(message.result);
  };
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(Error("Inspector timeout: " + method)); }, 20000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const reply = await command("Runtime.evaluate", { expression, returnByValue: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || JSON.stringify(reply.exceptionDetails));
    return reply.result.value;
  }
  return { command, evaluate, close: () => socket.close() };
}

// Only count JS functions entered by native value materialization. Nested JS helpers stay inside JS.
async function countNativeValueEntries(command, sources) {
  const { result } = await command("Profiler.takePreciseCoverage");
  const hits = { staged: 0, flat: 0, signal: 0 };
  for (const script of result) {
    for (const fn of script.functions) {
      const range = fn.ranges[0];
      if (!range?.count) continue;
      if (fn.functionName === "materializeNativeValue") hits.staged += range.count;
      else if (fn.functionName === "observeNativeSignal") hits.signal += range.count;
      else if (!script.url) {
        if (!sources.has(script.scriptId)) {
          sources.set(script.scriptId, (await command("Debugger.getScriptSource", { scriptId: script.scriptId })).scriptSource);
        }
        const code = sources.get(script.scriptId).slice(range.startOffset, range.endOffset);
        if (/^function\s*\(\s*\)\s*\{\s*return new (?:V[234]|C4)\(/.test(code)) hits.flat += range.count;
      }
    }
  }
  return hits;
}

module.exports = { freePort, connect, countNativeValueEntries };
