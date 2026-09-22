"use strict";

// 有限状态的设计模型，不加载/模拟 Godot 实现，不计时，不属于性能样本。
// 它检查下面明确给定的协议；不能据此证明当前 C++ 已覆盖所有入口或 Host 交错。
const assert = require("node:assert/strict");

function initialState() {
  return { phase: "ready", epoch: 0, frames: [], host: 0, detached: false, queued: false, payload: true };
}

function canResolve(state, tokenEpoch, unsafeEpoch = false) {
  return state.phase === "ready" && state.payload &&
    (unsafeEpoch || tokenEpoch === state.epoch);
}

function successors(state, unsafeClose = false) {
  const result = [];
  const add = (event, changes) => result.push({ event, state: { ...state, ...changes } });
  const push = (event, kind) => add(event, { frames: [...state.frames, { kind, epoch: state.epoch }] });
  if (state.frames.length < 3 && state.payload) {
    if (state.phase === "ready") push("enter_external_js", "js");
    // internal 是 loader/cleanup 持有的受控 capability，不是来自 JS 的可伪造参数。
    if (["starting", "quiescing"].includes(state.phase)) push("enter_internal_js", "js");
    if (state.frames.length > 0) push("borrow_binding_plan", "native");
  }
  if (state.frames.length > 0) {
    add("return_or_exception_unwind", { frames: state.frames.slice(0, -1) });
  }
  if (state.phase === "ready" && state.frames.length === 0) {
    add("request_close_or_reload", { phase: "quiescing" });
  }
  // 忙时拒绝的自环不改变任何状态，避免把原输入副作用伪装成“拒绝”。
  if (state.phase === "ready" && state.frames.length > 0) {
    add("busy_rejection", {});
    if (unsafeClose) add("unsafe_dispose_while_active", { phase: "closed", payload: false });
  }
  if (state.phase !== "closed" && !state.detached && state.host === 0) {
    add("host_callback_enter", { host: 1 });
  }
  if (state.host === 1) {
    add("host_publish_cleanup", { queued: true });
    add("host_callback_leave", { host: 0 });
  }
  if (state.phase === "quiescing" && state.frames.length === 0) {
    // 假定 P2 的 detach 协议关闭未来生产者；允许已经进入的回调随后退出。
    if (!state.detached) add("detach_producers", { detached: true });
    if (state.detached && state.host === 0 && state.queued) add("drain_completed", { queued: false });
    if (state.detached && state.host === 0 && !state.queued) {
      add("dispose_payload_and_isolate", { phase: "closed", payload: false });
    }
  }
  if (state.phase === "closed" && state.epoch < 2) {
    add("create_fresh_session", {
      phase: "starting", epoch: state.epoch + 1, payload: true,
      frames: [], host: 0, detached: false, queued: false,
    });
  }
  if (state.phase === "starting" && state.frames.length === 0) {
    add("bootstrap_commit", { phase: "ready" });
    // candidate 失败同样先完整关闭；rollback 用新 session，不复活旧 epoch。
    add("bootstrap_failure_cleanup", { phase: "quiescing" });
  }
  return result;
}

function violation(state, unsafeEpoch) {
  if (state.frames.length > 0 && !state.payload) return "active_frame_lost_payload";
  if (state.frames.some(frame => frame.epoch !== state.epoch)) return "active_frame_changed_epoch";
  if (state.phase === "closed" &&
      (state.frames.length !== 0 || state.host !== 0 || !state.detached || state.queued || state.payload)) {
    return "closed_with_live_users_or_producers";
  }
  for (let old = 0; old < state.epoch; old += 1) {
    if (canResolve(state, old, unsafeEpoch)) return "old_token_accepted";
  }
  return null;
}

function explore({ unsafeClose = false, unsafeEpoch = false } = {}) {
  const initial = initialState();
  const nodes = [{ state: initial, trace: [] }];
  const seen = new Set([JSON.stringify(initial)]);
  let transitions = 0;
  let busyRejections = 0;
  for (let cursor = 0; cursor < nodes.length; cursor += 1) {
    const current = nodes[cursor];
    const error = violation(current.state, unsafeEpoch);
    if (error) return { states: seen.size, transitions, counterexample: { error, trace: current.trace } };
    for (const edge of successors(current.state, unsafeClose)) {
      transitions += 1;
      assert.ok(edge.state.epoch >= current.state.epoch);
      if (edge.event === "busy_rejection") {
        assert.deepEqual(edge.state, current.state);
        busyRejections += 1;
      }
      const key = JSON.stringify(edge.state);
      if (!seen.has(key)) {
        seen.add(key);
        nodes.push({ state: edge.state, trace: [...current.trace, edge.event] });
      }
    }
  }
  assert.ok(nodes.some(n => n.state.phase === "ready" && n.state.epoch === 2));
  assert.ok(nodes.some(n => n.state.phase === "quiescing" && n.state.frames.length > 0));
  assert.ok(nodes.some(n => n.state.detached && n.state.host > 0));
  assert.ok(busyRejections > 0);
  return { states: seen.size, transitions, busyRejections, counterexample: null };
}

const guarded = explore();
const missingLease = explore({ unsafeClose: true });
const missingEpoch = explore({ unsafeEpoch: true });
assert.equal(guarded.counterexample, null);
assert.equal(missingLease.counterexample.error, "active_frame_lost_payload");
assert.equal(missingEpoch.counterexample.error, "old_token_accepted");
console.log(JSON.stringify({
  kind: "binding-plan-lifetime-design-model-v1",
  runtimeValidated: false,
  timingClaim: null,
  limits: { maximumNestedFrames: 3, maximumEpoch: 2, epochLabelsAreAbstract: true, maximumHostCallbacksInFlight: 1 },
  assumptions: [
    "所有可执行 JS/V8 入口和 native plan 借用均进入 scope",
    "所有相关 payload/isolate 关闭均经过同一拒绝/排空协议",
    "P2 detach 已真正关闭未来 Host 生产者；drain_completed 代表按合法边界完成清理",
    "epoch 不回绕；模型只检查三个 epoch 的代表性交错",
  ],
  guarded,
  missingLeaseCounterexample: missingLease.counterexample,
  missingEpochCounterexample: missingEpoch.counterexample,
}, null, 2));
