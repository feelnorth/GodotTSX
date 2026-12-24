#!/usr/bin/env python3
"""
Portable semantic, differential, and diagnostic path-verification suite for the
unified colocated QuickJS `emitSignal` fast-path guards covering the three
pre-existing branches (`zero_arg`, `null_arg`, `direct_obj_arg`)
(B5-P32B-EMIT-GUARD/R3).

Reuses the portable bundle compiler, HTTP harness, browser client wrapper, and
diag counter schema from `tests/run-minigame-p3-2-signal-baseline.py` without
modifying P3.2a.

Coverage summary (real Godot nodes + full compiled SDK):
  - G0: Clean baseline emit on all 3 branches (`Timer.timeout`,
        `Area3D.body_entered(null)`, `Area3D.body_entered(body)`).
  - G1: All 12 R2 §3 cases (`next_throw`, `next_getter`, `next_forward`,
        `subclass_callDirectTypedMethod` across `zero_arg`, `null_arg`, and
        `direct_obj_arg`, plus `direct_obj_arg` `next_forward` with callback
        `getInstanceId()` matching R2 §3 verbatim).
  - G2: Comprehensive guard perturbation matrix across all 3 branches
        (`next_deleted`, `array_map_override`, `array_iterator_override`,
        `array_constructor_override`, `array_species_override`,
        `typed_godot_object_hasInstance_override`, `vector2_hasInstance_override`,
        `vector3_hasInstance_override`, `color_hasInstance_override`,
        `ctor_proto_chain_override`, `own_callDirectTypedMethod_replace`,
        `proto_TypedGodotObject_callDirectTypedMethod_replace`,
        `own_getDirectNativeObject_replace`, `proto_getDirectNativeObject_replace`,
        `own_nativeObject_throwing_getter`, `own_callById_replace`,
        `proto_callById_replace`, `typed_godot_object_proto_reparent`,
        `proxy_receiver`, `proxy_in_proto_chain`, `non_direct_wrapper_receiver`,
        `disposed_receiver_clean`, `disposed_receiver_with_next_throw`) with
        per-subcase post-restore recovery (`qjsFastEmitSignalFallback == 0` in diag).
  - G3: `direct_obj_arg`-specific argument perturbations
        (`arg_own_toNativeTypedObject_override`,
        `arg_proto_toNativeTypedObject_override`,
        `arg_own_nativeObject_throwing_getter`,
        `arg_proxy_in_proto_chain`,
        `arg_reparented_not_instanceof_tgo`,
        `disposed_arg_clean`,
        `disposed_arg_with_next_throw`) with per-subcase post-restore recovery.
  - G4: Same-VM hot-reload (Generation 2) on all 3 branches (`split` retains
        fast paths; `single` conservatively latches `numeric_emit_tainted = true`
        and falls back cleanly on all 3 branches).
  - G5: Isolated fresh-VM post-init repeat calls to `registerMathPrototypes` and
        `installDirectClassPrototypes` proving all 3 existing branches stay
        tainted (never adopt script objects as originals) with all 13 cleanup
        diag keys == 0.
  - Strict `--compare-ref-json` differential check against a locked pure-SDK
    (`coloc_qjs_fast_path=0`) reference payload.

When no explicit fixture is provided via CLI args / environment variables, this
script reports SKIPPED (exit 0, or exit 2 when `--require-fixture` is set).
"""

import argparse
import http.server
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def _load_p32a_helpers():
    p32a_path = REPO_ROOT / "tests" / "run-minigame-p3-2-signal-baseline.py"
    spec = importlib.util.spec_from_file_location("_p32a_emit_guard_helpers", str(p32a_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Failed to load helper module from {p32a_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


P32A = _load_p32a_helpers()
COMPILE_DRIVER_JS = P32A.COMPILE_DRIVER_JS
DIAG_COUNTER_KEYS = P32A.DIAG_COUNTER_KEYS
CLEANUP_DIAG_KEYS = P32A.CLEANUP_DIAG_KEYS
file_sha256 = P32A.file_sha256
build_client_browser_js = P32A.build_client_browser_js
make_handler = P32A.make_handler
require = P32A.require
is_exact_int = P32A.is_exact_int
require_diag_dict = P32A.require_diag_dict

BRANCHES = ("zero_arg", "null_arg", "direct_obj_arg")

COMMON_SUBCASES = (
    # R2 §3 core 4 cases (x 3 branches = 12 cases)
    "next_throw",
    "next_getter",
    "next_forward",
    "subclass_callDirectTypedMethod",
    # Extended guard coverage
    "next_deleted",
    "array_map_override",
    "array_iterator_override",
    "array_constructor_override",
    "array_species_override",
    "typed_godot_object_hasInstance_override",
    "vector2_hasInstance_override",
    "vector3_hasInstance_override",
    "color_hasInstance_override",
    "ctor_proto_chain_override",
    "own_callDirectTypedMethod_replace",
    "proto_TypedGodotObject_callDirectTypedMethod_replace",
    "own_getDirectNativeObject_replace",
    "proto_getDirectNativeObject_replace",
    "own_nativeObject_throwing_getter",
    "own_callById_replace",
    "proto_callById_replace",
    "typed_godot_object_proto_reparent",
    "proxy_receiver",
    "proxy_in_proto_chain",
    "non_direct_wrapper_receiver",
    "disposed_receiver_clean",
    "disposed_receiver_with_next_throw",
)

DIRECT_OBJ_EXTRA_SUBCASES = (
    "next_forward_cb_getInstanceId",
    "arg_own_toNativeTypedObject_override",
    "arg_proto_toNativeTypedObject_override",
    "arg_own_nativeObject_throwing_getter",
    "arg_proxy_in_proto_chain",
    "arg_reparented_not_instanceof_tgo",
    "disposed_arg_clean",
    "disposed_arg_with_next_throw",
)

SUITE_TS = r"""
import {
  Area3D,
  Color,
  Node3D,
  Timer,
  TypedGodotObject,
  Vector2,
  Vector3,
  registerTypedSignalCallback,
  unregisterTypedSignalCallback,
} from "godottsx/godot";
import { GODOT_TYPED_SIGNAL_IDS } from "godottsx/generated/godot.typed.ids";

type BranchName = "zero_arg" | "null_arg" | "direct_obj_arg";

const g: any = globalThis;

function normalizeErr(err: any): { name: string; code: string; message: string } {
  const name = err && err.name ? String(err.name) : typeof err;
  const msg = err && err.message ? String(err.message) : String(err);
  const m = msg.match(/(JSB_[A-Z0-9_]+|GODOTTSX_[A-Z0-9_]+|P32B_GUARD_[A-Z0-9_]+)/g);
  return {
    name,
    code: m && m.length > 0 ? m.join(":") : "",
    message: msg.slice(0, 180),
  };
}

function findProtoHolder(sampleObj: any, propName: string): { holder: any; desc: PropertyDescriptor } {
  let cur = Object.getPrototypeOf(sampleObj);
  while (cur) {
    const desc = Object.getOwnPropertyDescriptor(cur, propName);
    if (desc) {
      return { holder: cur, desc };
    }
    cur = Object.getPrototypeOf(cur);
  }
  throw new Error("Property descriptor not found on prototype chain: " + propName);
}

interface BranchContext {
  branch: BranchName;
  receiver: any;
  subProto: any;
  body: Node3D | null;
  body2: Node3D | null;
  emitOn: (recv: any, overrideArg?: any) => any;
  getHits: () => number;
  getSeen: () => string[];
  markReceiverDisposed: () => void;
  markBodyDisposed: () => void;
}

function withBranch<T>(
  branch: BranchName,
  fn: (ctx: BranchContext) => T,
  opts?: { cbCallGetInstanceId?: boolean }
): T {
  const useGetId = Boolean(opts && opts.cbCallGetInstanceId);
  let hits = 0;
  const seen: string[] = [];

  if (branch === "zero_arg") {
    const timer = new Timer();
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
    let recvDisposed = false;
    const cb = registerTypedSignalCallback(() => {
      hits += 1;
      seen.push("timeout");
    });
    timer.connectTimeout(cb);
    try {
      return fn({
        branch,
        receiver: timer,
        subProto: Timer.prototype,
        body: null,
        body2: null,
        emitOn: (recv: any) => recv.emitSignal("timeout"),
        getHits: () => hits,
        getSeen: () => seen.slice(),
        markReceiverDisposed: () => {
          recvDisposed = true;
        },
        markBodyDisposed: () => {},
      });
    } finally {
      if (!recvDisposed) {
        try {
          (timer.toNativeTypedObject() as any).disconnectSignal(sigId, cb);
        } catch (_e) {}
      }
      unregisterTypedSignalCallback(cb);
      if (!recvDisposed) {
        try {
          timer.free();
        } catch (_e) {}
      }
    }
  }

  const area = new Area3D();
  const body = branch === "direct_obj_arg" ? new Node3D() : null;
  const body2 = branch === "direct_obj_arg" ? new Node3D() : null;
  if (body) body.name = "GuardBody1";
  if (body2) body2.name = "GuardBody2";
  const bodyId = body ? String(body.getInstanceId()) : "";
  const body2Id = body2 ? String(body2.getInstanceId()) : "";
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
  let recvDisposed = false;
  let bodyDisposed = false;
  const rawReceived: any[] = [];
  const cb = registerTypedSignalCallback((arg: any) => {
    hits += 1;
    if (useGetId) {
      if (arg === null || arg === undefined) {
        seen.push("null");
      } else {
        const id = String(arg.getInstanceId());
        seen.push(id === bodyId ? "body1_id" : id === body2Id ? "body2_id" : "other_id");
      }
    } else {
      rawReceived.push(arg);
    }
  });
  const resolveSeen = (): string[] => {
    if (useGetId) {
      return seen.slice();
    }
    return rawReceived.map((arg: any) => {
      if (arg === null || arg === undefined) {
        return "null";
      }
      if (arg && typeof arg.getInstanceId === "function") {
        const id = String(arg.getInstanceId());
        return id === bodyId ? "body1" : id === body2Id ? "body2" : "other_obj";
      }
      return typeof arg + ":" + String(arg && arg.tag ? arg.tag : "other");
    });
  };
  area.connectBodyEntered(cb);
  try {
    return fn({
      branch,
      receiver: area,
      subProto: Area3D.prototype,
      body,
      body2,
      emitOn: (recv: any, overrideArg?: any) => {
        if (branch === "null_arg") {
          return recv.emitSignal("body_entered", null as any);
        }
        return recv.emitSignal("body_entered", overrideArg !== undefined ? overrideArg : body);
      },
      getHits: () => hits,
      getSeen: resolveSeen,
      markReceiverDisposed: () => {
        recvDisposed = true;
      },
      markBodyDisposed: () => {
        bodyDisposed = true;
      },
    });
  } finally {
    if (!recvDisposed) {
      try {
        (area.toNativeTypedObject() as any).disconnectSignal(sigId, cb);
      } catch (_e) {}
    }
    unregisterTypedSignalCallback(cb);
    if (body && !bodyDisposed) {
      try {
        body.free();
      } catch (_e) {}
    }
    if (body2) {
      try {
        body2.free();
      } catch (_e) {}
    }
    if (!recvDisposed) {
      try {
        area.free();
      } catch (_e) {}
    }
  }
}

export function runCleanEmit(branch: BranchName): Record<string, any> {
  return withBranch(branch, (ctx) => {
    const rc = Number(ctx.emitOn(ctx.receiver));
    return {
      branch,
      rc,
      cbHits: ctx.getHits(),
      seen: ctx.getSeen(),
    };
  });
}

export function runCleanEmitAllThree(): Record<string, any> {
  return {
    zero_arg: runCleanEmit("zero_arg"),
    null_arg: runCleanEmit("null_arg"),
    direct_obj_arg: runCleanEmit("direct_obj_arg"),
  };
}

export function runSubcase(branch: BranchName, subName: string): Record<string, any> {
  if (subName === "next_throw" || subName === "next_getter" || subName === "next_forward" || subName === "next_forward_cb_getInstanceId") {
    const useGetId = subName === "next_forward_cb_getInstanceId";
    return withBranch(
      branch,
      (ctx) => {
        const iterProto = Object.getPrototypeOf([][Symbol.iterator]());
        const origDesc = Object.getOwnPropertyDescriptor(iterProto, "next")!;
        const fault = new Error("P32B_GUARD_NEXT_" + subName.toUpperCase());
        let calls = 0;
        let caught: any = null;
        let rc: any = null;
        const hook = function (this: any) {
          calls += 1;
          if (subName === "next_forward" || subName === "next_forward_cb_getInstanceId") {
            return (origDesc.value as Function).call(this);
          }
          throw fault;
        };
        Object.defineProperty(
          iterProto,
          "next",
          subName === "next_getter"
            ? { configurable: true, get: hook }
            : { configurable: true, writable: true, value: hook }
        );
        try {
          rc = Number(ctx.emitOn(ctx.receiver));
        } catch (err) {
          caught = err;
        } finally {
          Object.defineProperty(iterProto, "next", origDesc);
        }
        return {
          rc,
          calls,
          threw: caught !== null,
          sameError: caught === fault,
          err: caught !== null ? normalizeErr(caught) : null,
          cbHits: ctx.getHits(),
          seen: ctx.getSeen(),
        };
      },
      { cbCallGetInstanceId: useGetId }
    );
  }

  if (subName === "next_deleted") {
    return withBranch(branch, (ctx) => {
      const iterProto = Object.getPrototypeOf([][Symbol.iterator]());
      const origDesc = Object.getOwnPropertyDescriptor(iterProto, "next")!;
      const parentProto = Object.getPrototypeOf(iterProto);
      const origParentDesc = Object.getOwnPropertyDescriptor(parentProto, "next");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      delete (iterProto as any).next;
      Object.defineProperty(parentProto, "next", {
        configurable: true,
        writable: true,
        value: function (this: any) {
          calls += 1;
          return (origDesc.value as Function).call(this);
        },
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        if (origParentDesc) {
          Object.defineProperty(parentProto, "next", origParentDesc);
        } else {
          delete (parentProto as any).next;
        }
        Object.defineProperty(iterProto, "next", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "subclass_callDirectTypedMethod") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(ctx.subProto, "callDirectTypedMethod");
      let calls = 0;
      let seenName = "";
      let seenArgLen = -1;
      Object.defineProperty(ctx.subProto, "callDirectTypedMethod", {
        configurable: true,
        writable: true,
        value(name: string, _id: number, args: any[]) {
          calls += 1;
          seenName = name;
          seenArgLen = Array.isArray(args) ? args.length : -1;
          return 901;
        },
      });
      try {
        const rc = Number(ctx.emitOn(ctx.receiver));
        return { rc, calls, seenName, seenArgLen, cbHits: ctx.getHits(), seen: ctx.getSeen() };
      } finally {
        if (origDesc) {
          Object.defineProperty(ctx.subProto, "callDirectTypedMethod", origDesc);
        } else {
          delete (ctx.subProto as any).callDirectTypedMethod;
        }
      }
    });
  }

  if (subName === "array_map_override") {
    return withBranch(branch, (ctx) => {
      const origMap = Array.prototype.map;
      let mapCalls = 0;
      let rc = -999;
      try {
        (Array.prototype as any).map = function (this: any, fn: any, thisArg: any) {
          mapCalls += 1;
          return origMap.call(this, fn, thisArg);
        };
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        (Array.prototype as any).map = origMap;
      }
      return { rc, mapCalls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "array_iterator_override") {
    return withBranch(branch, (ctx) => {
      const origIter = Array.prototype[Symbol.iterator];
      let iterCalls = 0;
      let rc = -999;
      try {
        (Array.prototype as any)[Symbol.iterator] = function (this: any) {
          iterCalls += 1;
          return origIter.call(this);
        };
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        (Array.prototype as any)[Symbol.iterator] = origIter;
      }
      return { rc, iterCalls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "array_constructor_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(Array.prototype, "constructor")!;
      const fault = new Error("P32B_GUARD_ARR_CTOR");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const FakeArray: any = function () {
        calls += 1;
        throw fault;
      };
      FakeArray[Symbol.species] = FakeArray;
      Object.defineProperty(Array.prototype, "constructor", {
        configurable: true,
        writable: true,
        value: FakeArray,
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.defineProperty(Array.prototype, "constructor", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "array_species_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(Array, Symbol.species)!;
      const fault = new Error("P32B_GUARD_ARR_SPECIES");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(Array, Symbol.species, {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.defineProperty(Array, Symbol.species, origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "typed_godot_object_hasInstance_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(TypedGodotObject, Symbol.hasInstance);
      const defaultHasInst = Function.prototype[Symbol.hasInstance];
      let hasInstCalls = 0;
      const seenTypes: string[] = [];
      let rc = -999;
      try {
        Object.defineProperty(TypedGodotObject, Symbol.hasInstance, {
          configurable: true,
          value(this: any, inst: any) {
            if (this === TypedGodotObject) {
              hasInstCalls += 1;
              seenTypes.push(inst === null ? "null" : typeof inst);
            }
            return defaultHasInst.call(this, inst);
          },
        });
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        if (origDesc) {
          Object.defineProperty(TypedGodotObject, Symbol.hasInstance, origDesc);
        } else {
          delete (TypedGodotObject as any)[Symbol.hasInstance];
        }
      }
      return { rc, hasInstCalls, seenTypes, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "vector2_hasInstance_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(Vector2, Symbol.hasInstance);
      let hasInstCalls = 0;
      const seenTypes: string[] = [];
      let rc = -999;
      try {
        Object.defineProperty(Vector2, Symbol.hasInstance, {
          configurable: true,
          value(inst: any) {
            hasInstCalls += 1;
            seenTypes.push(inst === null ? "null" : typeof inst);
            return false;
          },
        });
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        if (origDesc) {
          Object.defineProperty(Vector2, Symbol.hasInstance, origDesc);
        } else {
          delete (Vector2 as any)[Symbol.hasInstance];
        }
      }
      return { rc, hasInstCalls, seenTypes, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "vector3_hasInstance_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(Vector3, Symbol.hasInstance);
      const fault = new Error("P32B_GUARD_VEC3_HASINST");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(Vector3, Symbol.hasInstance, {
        configurable: true,
        value(_inst: any) {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        if (origDesc) {
          Object.defineProperty(Vector3, Symbol.hasInstance, origDesc);
        } else {
          delete (Vector3 as any)[Symbol.hasInstance];
        }
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "color_hasInstance_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(Color, Symbol.hasInstance);
      let calls = 0;
      const seenTypes: string[] = [];
      Object.defineProperty(Color, Symbol.hasInstance, {
        configurable: true,
        value(inst: any) {
          calls += 1;
          seenTypes.push(inst === null ? "null" : typeof inst);
          return false;
        },
      });
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        if (origDesc) {
          Object.defineProperty(Color, Symbol.hasInstance, origDesc);
        } else {
          delete (Color as any)[Symbol.hasInstance];
        }
      }
      return { rc, calls, seenTypes, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "ctor_proto_chain_override") {
    return withBranch(branch, (ctx) => {
      const origCtorProto = Object.getPrototypeOf(Vector2);
      const fault = new Error("P32B_GUARD_CTOR_PROTO");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const customProto = Object.create(origCtorProto);
      Object.defineProperty(customProto, Symbol.hasInstance, {
        configurable: true,
        value(_inst: any) {
          calls += 1;
          throw fault;
        },
      });
      Object.setPrototypeOf(Vector2, customProto);
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.setPrototypeOf(Vector2, origCtorProto);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "own_callDirectTypedMethod_replace") {
    return withBranch(branch, (ctx) => {
      let calls = 0;
      Object.defineProperty(ctx.receiver, "callDirectTypedMethod", {
        configurable: true,
        writable: true,
        value(_name: string, _id: number, _args: any[]) {
          calls += 1;
          return 902;
        },
      });
      const rc = Number(ctx.emitOn(ctx.receiver));
      return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "proto_TypedGodotObject_callDirectTypedMethod_replace") {
    return withBranch(branch, (ctx) => {
      const { holder, desc } = findProtoHolder(ctx.receiver, "callDirectTypedMethod");
      let calls = 0;
      try {
        Object.defineProperty(holder, "callDirectTypedMethod", {
          configurable: true,
          writable: true,
          value(_name: string, _id: number, _args: any[]) {
            calls += 1;
            return 903;
          },
        });
        const rc = Number(ctx.emitOn(ctx.receiver));
        return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
      } finally {
        Object.defineProperty(holder, "callDirectTypedMethod", desc);
      }
    });
  }

  if (subName === "own_getDirectNativeObject_replace") {
    return withBranch(branch, (ctx) => {
      let calls = 0;
      let fakeEmitCalls = 0;
      Object.defineProperty(ctx.receiver, "getDirectNativeObject", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          return {
            emitSignal() {
              fakeEmitCalls += 1;
              return 904;
            },
          };
        },
      });
      const rc = Number(ctx.emitOn(ctx.receiver));
      return { rc, calls, fakeEmitCalls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "proto_getDirectNativeObject_replace") {
    return withBranch(branch, (ctx) => {
      const { holder, desc } = findProtoHolder(ctx.receiver, "getDirectNativeObject");
      let calls = 0;
      try {
        Object.defineProperty(holder, "getDirectNativeObject", {
          configurable: true,
          writable: true,
          value() {
            calls += 1;
            return {
              emitSignal() {
                return 905;
              },
            };
          },
        });
        const rc = Number(ctx.emitOn(ctx.receiver));
        return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
      } finally {
        Object.defineProperty(holder, "getDirectNativeObject", desc);
      }
    });
  }

  if (subName === "own_nativeObject_throwing_getter") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(ctx.receiver, "nativeObject");
      let getterHits = 0;
      const fault = new Error("P32B_GUARD_NATIVE_GETTER");
      Object.defineProperty(ctx.receiver, "nativeObject", {
        configurable: true,
        get() {
          getterHits += 1;
          throw fault;
        },
      });
      let caught: any = null;
      let rc: any = null;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        if (origDesc) {
          Object.defineProperty(ctx.receiver, "nativeObject", origDesc);
        } else {
          delete (ctx.receiver as any).nativeObject;
        }
      }
      return {
        rc,
        getterHits,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "own_callById_replace") {
    return withBranch(branch, (ctx) => {
      const nativeTarget = ctx.receiver.nativeObject;
      const origDesc = Object.getOwnPropertyDescriptor(nativeTarget, "__godottsxCallById");
      let calls = 0;
      Object.defineProperty(nativeTarget, "__godottsxCallById", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          return 906;
        },
      });
      try {
        const rc = Number(ctx.emitOn(ctx.receiver));
        return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
      } finally {
        if (origDesc) {
          Object.defineProperty(nativeTarget, "__godottsxCallById", origDesc);
        } else {
          delete (nativeTarget as any).__godottsxCallById;
        }
      }
    });
  }

  if (subName === "proto_callById_replace") {
    return withBranch(branch, (ctx) => {
      const nativeTarget = ctx.receiver.nativeObject;
      const { holder, desc } = findProtoHolder(nativeTarget, "__godottsxCallById");
      let calls = 0;
      try {
        Object.defineProperty(holder, "__godottsxCallById", {
          configurable: true,
          writable: true,
          value() {
            calls += 1;
            return 907;
          },
        });
        const rc = Number(ctx.emitOn(ctx.receiver));
        return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
      } finally {
        Object.defineProperty(holder, "__godottsxCallById", desc);
      }
    });
  }

  if (subName === "typed_godot_object_proto_reparent") {
    return withBranch(branch, (ctx) => {
      const directMode = Boolean(g.__godottsxTypedGodot && g.__godottsxTypedGodot.directNativeObjectInstances === true);
      if (!directMode) {
        return { directModeOnly: true, skipped: true };
      }
      const tgoProto = TypedGodotObject.prototype;
      const origNativeProto = Object.getPrototypeOf(tgoProto);
      const fault = new Error("P32B_GUARD_TGO_REPARENT");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const fakeNativeProto = Object.create(origNativeProto);
      Object.defineProperty(fakeNativeProto, "nativeObject", {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      Object.setPrototypeOf(tgoProto, fakeNativeProto);
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.setPrototypeOf(tgoProto, origNativeProto);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "proxy_receiver") {
    return withBranch(branch, (ctx) => {
      const trapProps: string[] = [];
      const proxy = new Proxy(ctx.receiver, {
        get(target, prop, _receiver) {
          trapProps.push(String(prop));
          return Reflect.get(target, prop, target);
        },
      });
      const rc = Number(ctx.emitOn(proxy));
      return { rc, trapProps, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "proxy_in_proto_chain") {
    return withBranch(branch, (ctx) => {
      const origProto = Object.getPrototypeOf(ctx.receiver);
      const trapProps: string[] = [];
      const proxyProto = new Proxy(origProto, {
        get(target, prop, receiver) {
          trapProps.push(String(prop));
          return Reflect.get(target, prop, receiver);
        },
      });
      Object.setPrototypeOf(ctx.receiver, proxyProto);
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        Object.setPrototypeOf(ctx.receiver, origProto);
      }
      return { rc, trapProps, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "non_direct_wrapper_receiver") {
    return withBranch(branch, (ctx) => {
      let nativeGetterHits = 0;
      const wrapper: any = Object.create(ctx.subProto);
      Object.defineProperty(wrapper, "nativeObject", {
        configurable: true,
        get() {
          nativeGetterHits += 1;
          return ctx.receiver;
        },
      });
      const rc = Number(ctx.emitOn(wrapper));
      return { rc, nativeGetterHits, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (subName === "disposed_receiver_clean") {
    return withBranch(branch, (ctx) => {
      ctx.receiver.free();
      ctx.markReceiverDisposed();
      let caught: any = null;
      let rc: any = null;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      }
      return {
        rc,
        threw: caught !== null,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (subName === "disposed_receiver_with_next_throw") {
    return withBranch(branch, (ctx) => {
      ctx.receiver.free();
      ctx.markReceiverDisposed();
      const iterProto = Object.getPrototypeOf([][Symbol.iterator]());
      const origDesc = Object.getOwnPropertyDescriptor(iterProto, "next")!;
      const fault = new Error("P32B_GUARD_DISPOSED_RECV_NEXT");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(iterProto, "next", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.defineProperty(iterProto, "next", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  // direct_obj_arg-specific argument perturbations
  if (branch === "direct_obj_arg" && subName === "arg_own_toNativeTypedObject_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(ctx.body, "toNativeTypedObject");
      let calls = 0;
      Object.defineProperty(ctx.body, "toNativeTypedObject", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          return ctx.body2!.nativeObject;
        },
      });
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        if (origDesc) {
          Object.defineProperty(ctx.body, "toNativeTypedObject", origDesc);
        } else {
          delete (ctx.body as any).toNativeTypedObject;
        }
      }
      return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (branch === "direct_obj_arg" && subName === "arg_proto_toNativeTypedObject_override") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(TypedGodotObject.prototype, "toNativeTypedObject")!;
      let calls = 0;
      Object.defineProperty(TypedGodotObject.prototype, "toNativeTypedObject", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          return ctx.body2!.nativeObject;
        },
      });
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        Object.defineProperty(TypedGodotObject.prototype, "toNativeTypedObject", origDesc);
      }
      return { rc, calls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (branch === "direct_obj_arg" && subName === "arg_own_nativeObject_throwing_getter") {
    return withBranch(branch, (ctx) => {
      const origDesc = Object.getOwnPropertyDescriptor(ctx.body, "nativeObject");
      const fault = new Error("P32B_GUARD_ARG_NATIVE_GETTER");
      let getterHits = 0;
      Object.defineProperty(ctx.body, "nativeObject", {
        configurable: true,
        get() {
          getterHits += 1;
          throw fault;
        },
      });
      let caught: any = null;
      let rc: any = null;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        if (origDesc) {
          Object.defineProperty(ctx.body, "nativeObject", origDesc);
        } else {
          delete (ctx.body as any).nativeObject;
        }
      }
      return {
        rc,
        getterHits,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (branch === "direct_obj_arg" && subName === "arg_proxy_in_proto_chain") {
    return withBranch(branch, (ctx) => {
      const origProto = Object.getPrototypeOf(ctx.body);
      const trapProps: string[] = [];
      const proxyProto = new Proxy(origProto, {
        get(target, prop, receiver) {
          trapProps.push(String(prop));
          return Reflect.get(target, prop, receiver);
        },
      });
      Object.setPrototypeOf(ctx.body, proxyProto);
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        Object.setPrototypeOf(ctx.body, origProto);
      }
      return { rc, trapProps, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (branch === "direct_obj_arg" && subName === "arg_reparented_not_instanceof_tgo") {
    return withBranch(branch, (ctx) => {
      const origProto = Object.getPrototypeOf(ctx.body);
      let encCalls = 0;
      const customProto = Object.create(Object.prototype);
      customProto.toGodotVariant = function () {
        encCalls += 1;
        return ctx.body2!.nativeObject;
      };
      Object.setPrototypeOf(ctx.body, customProto);
      let rc = -999;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } finally {
        Object.setPrototypeOf(ctx.body, origProto);
      }
      return { rc, encCalls, cbHits: ctx.getHits(), seen: ctx.getSeen() };
    });
  }

  if (branch === "direct_obj_arg" && subName === "disposed_arg_clean") {
    return withBranch(branch, (ctx) => {
      ctx.body!.free();
      ctx.markBodyDisposed();
      let caught: any = null;
      let rc: any = null;
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      }
      return {
        rc,
        threw: caught !== null,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  if (branch === "direct_obj_arg" && subName === "disposed_arg_with_next_throw") {
    return withBranch(branch, (ctx) => {
      ctx.body!.free();
      ctx.markBodyDisposed();
      const iterProto = Object.getPrototypeOf([][Symbol.iterator]());
      const origDesc = Object.getOwnPropertyDescriptor(iterProto, "next")!;
      const fault = new Error("P32B_GUARD_DISPOSED_ARG_NEXT");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(iterProto, "next", {
        configurable: true,
        writable: true,
        value() {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(ctx.emitOn(ctx.receiver));
      } catch (err) {
        caught = err;
      } finally {
        Object.defineProperty(iterProto, "next", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: ctx.getHits(),
        seen: ctx.getSeen(),
      };
    });
  }

  throw new Error("Unknown guard subcase: " + branch + "/" + subName);
}

export function runG5RepeatRegisterMathPrototypes(): Record<string, any> {
  const ns = g.__godottsxTypedGodot;
  const fakeV2Proto = { constructor: function FakeV2() {} };
  const fakeV3Proto = { constructor: function FakeV3() {} };
  const fakeColorProto = { constructor: function FakeColor() {} };
  if (ns && typeof ns.registerMathPrototypes === "function") {
    ns.registerMathPrototypes(fakeV2Proto, fakeV3Proto, fakeColorProto);
  }
  return {
    zero_arg: runCleanEmit("zero_arg"),
    null_arg: runCleanEmit("null_arg"),
    direct_obj_arg: runCleanEmit("direct_obj_arg"),
    nextThrowZero: runSubcase("zero_arg", "next_throw"),
  };
}

export function runG5RepeatInstallDirectClassPrototypes(): Record<string, any> {
  const ns = g.__godottsxTypedGodot;
  if (!ns || typeof ns.installDirectClassPrototypes !== "function") {
    return { directModeOnly: true, skipped: true, installed: false };
  }
  return withBranch("zero_arg", (zCtx) =>
    withBranch("null_arg", (nCtx) =>
      withBranch("direct_obj_arg", (oCtx) => {
        const fault = new Error("P32B_GUARD_REPEAT_INSTALL");
        let fakeCalls = 0;
        class FakeObject extends TypedGodotObject {
          emitSignal() {
            fakeCalls += 1;
            throw fault;
          }
        }
        const installed = Boolean(
          ns.installDirectClassPrototypes(
            (cid: number) => (cid === 1000 ? FakeObject : null),
            TypedGodotObject.prototype
          )
        );
        const invokeBranch = (ctx: BranchContext) => {
          const beforeCalls = fakeCalls;
          let caught: any = null;
          let rc: any = null;
          try {
            rc = Number(ctx.emitOn(ctx.receiver));
          } catch (err) {
            caught = err;
          }
          return {
            rc,
            calls: fakeCalls - beforeCalls,
            threw: caught !== null,
            sameError: caught === fault,
            cbHits: ctx.getHits(),
            seen: ctx.getSeen(),
          };
        };
        return {
          installed,
          zero_arg: invokeBranch(zCtx),
          null_arg: invokeBranch(nCtx),
          direct_obj_arg: invokeBranch(oCtx),
        };
      })
    )
  );
}
"""


def run_browser_session(page, base: str, pack_mode: str, diag_mode: bool) -> dict:
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    page.goto(f"{base}/index.html", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function(
        """() => {
            const m = globalThis.__godottsxGodotWasmModule || globalThis.__godottsxGodotModule;
            const exp = m && m.__godottsxStaticWasmExports;
            if (!exp || typeof exp.jb_hu_init !== "function") return false;
            const ridFn = exp.godottsx_typed_abi_runtime_id || exp._godottsx_typed_abi_runtime_id;
            return typeof ridFn === "function" ? (ridFn() >>> 0) > 0 : true;
        }""",
        timeout=90000,
    )
    page.add_script_tag(url=f"{base}/__client/hotupdate-wasm-client.browser.js")

    result = page.evaluate(
        """async ({ packMode, diagMode, branches, commonSubcases, directObjExtraSubcases }) => {
            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
            const load = async (suffix) => {
                const r = await fetch(`/__suite/p32b_guard.${suffix}`);
                if (!r.ok) throw new Error("fetch " + suffix + " -> " + r.status);
                return new Uint8Array(await r.arrayBuffer());
            };
            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
            if (!vm.isColocated()) {
                throw new Error("NOT_COLOCATED_VM: fixture did not instantiate colocated dual VM");
            }
            const exp = vm.exports;
            const mod = globalThis.__godottsxGodotWasmModule || globalThis.__godottsxGodotModule;
            const rawExp = (mod && mod.__godottsxStaticWasmExports) || exp;
            const dec = new TextDecoder("utf-8");
            const readCStr = (ptr) => {
                if (!ptr) return "";
                const u8 = new Uint8Array((rawExp.memory || exp.memory).buffer);
                let end = ptr >>> 0;
                while (end < u8.length && u8[end] !== 0) end++;
                return dec.decode(u8.subarray(ptr >>> 0, end));
            };
            const diagCtrl = rawExp.jb_hu_p3_diag_control || rawExp._jb_hu_p3_diag_control;
            const diagJson = rawExp.jb_hu_p3_diag_json || rawExp._jb_hu_p3_diag_json;
            const hasDiagCtrl = typeof diagCtrl === "function";
            const hasDiagJson = typeof diagJson === "function";
            const hasAnyDiag = hasDiagCtrl || hasDiagJson;
            const hasDiag = hasDiagCtrl && hasDiagJson;
            if (diagMode && !hasDiag) {
                throw new Error("DIAG_EXPORTS_MISSING: --diag-mode requested on non-diag fixture");
            }
            if (!diagMode && hasAnyDiag) {
                throw new Error("UNEXPECTED_DIAG_EXPORTS: release mode refuses instrumented diag fixture");
            }
            const pickDiag = (raw) => {
                if (!raw) return null;
                return {
                    moduleExportCalls: raw.moduleExportCalls,
                    instanceTickCalls: raw.instanceTickCalls,
                    instanceTickRequestedTicks: raw.instanceTickRequestedTicks,
                    instanceTickTvmDirectTicks: raw.instanceTickTvmDirectTicks,
                    instanceTickQjsTicks: raw.instanceTickQjsTicks,
                    instanceTickGuardFallbacks: raw.instanceTickGuardFallbacks,
                    instanceTickQjsExceptions: raw.instanceTickQjsExceptions,
                    directLifecycleTicks: raw.directLifecycleTicks,
                    tvmGdCall1Num: raw.tvmGdCall1Num,
                    qjsFastEmitSignal: raw.qjsFastEmitSignal,
                    qjsFastEmitSignalFallback: raw.qjsFastEmitSignalFallback,
                    qjsTypedMethodCall: raw.qjsTypedMethodCall,
                    qjsSignalDispatch: raw.qjsSignalDispatch,
                    qjsFastPropGet: raw.qjsFastPropGet,
                    qjsFastPropSet: raw.qjsFastPropSet,
                    qjsTypedPropGet: raw.qjsTypedPropGet,
                    qjsTypedPropSet: raw.qjsTypedPropSet,
                };
            };
            const pickCleanupDiag = (raw) => {
                if (!raw) return null;
                return {
                    colocatedSignalHandlerCount: raw.colocatedSignalHandlerCount,
                    sdkSignalCallbackIds: raw.sdkSignalCallbackIds,
                    sdkSignalTrackedCallbackCount: raw.sdkSignalTrackedCallbackCount,
                    sdkSignalTrackedConnCount: raw.sdkSignalTrackedConnCount,
                    sdkSignalTrackedObjectCount: raw.sdkSignalTrackedObjectCount,
                    sdkSignalCachedNumFnCount: raw.sdkSignalCachedNumFnCount,
                    sdkSignalCachedStrFnCount: raw.sdkSignalCachedStrFnCount,
                    sdkSignalHostConnCount: raw.sdkSignalHostConnCount,
                    sdkSignalHostObjectCount: raw.sdkSignalHostObjectCount,
                    sdkSignalPendingHostCleanupCount: raw.sdkSignalPendingHostCleanupCount,
                    sdkSignalResidualHostConnCount: raw.sdkSignalResidualHostConnCount,
                    sdkSignalCallableLiveCount: raw.sdkSignalCallableLiveCount,
                    sdkSignalCleanupFailureCount: raw.sdkSignalCleanupFailureCount,
                };
            };
            const diagBegin = () => {
                if (!diagMode) return;
                diagCtrl(3);
                diagCtrl(1);
            };
            const diagEnd = () => {
                if (!diagMode) return null;
                diagCtrl(0);
                return pickDiag(JSON.parse(readCStr(diagJson())));
            };
            const diagSnapshotCleanup = () => {
                if (!diagMode) return null;
                const gcFn = rawExp.jb_hu_run_gc || exp.jb_hu_run_gc;
                if (typeof gcFn === "function") gcFn();
                return pickCleanupDiag(JSON.parse(readCStr(diagJson())));
            };

            const key = await load("key");
            const singleBuf = packMode === "single" ? await load("single.jse") : null;
            const vendorBuf = packMode === "split" ? await load("vendor.jse") : null;
            const logicBuf = packMode === "split" ? await load("logic.jse") : null;

            const MOD = "scripts/ts/01_emit_guard.js";
            const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

            let vendorLoaded = false;
            const loadGeneration = () => {
                if (packMode === "single") {
                    vm.loadJseBundle(singleBuf);
                } else {
                    if (!vendorLoaded) {
                        vm.loadVendorJseBundle(vendorBuf);
                        vendorLoaded = true;
                    }
                    vm.loadJseBundle(logicBuf);
                }
            };

            try {
                vm.setMasterKey(key);
                loadGeneration();
                const cases = {};

                // G0: clean baseline emit on each branch
                for (const b of branches) {
                    diagBegin();
                    const res = call("runCleanEmit", [b]);
                    const d = diagEnd();
                    cases["G0_clean_" + b] = { ...res, diag: d };
                }

                // G1 + G2 + G3: all perturbations + per-subcase post-restore recovery
                for (const b of branches) {
                    const subs = b === "direct_obj_arg"
                        ? [...commonSubcases, ...directObjExtraSubcases]
                        : [...commonSubcases];
                    for (const sub of subs) {
                        const keyName = `G_${b}__${sub}`;
                        diagBegin();
                        const res = call("runSubcase", [b, sub]);
                        const d = diagEnd();
                        cases[keyName] = { ...res, diag: d };

                        diagBegin();
                        const rec = call("runCleanEmit", [b]);
                        const recD = diagEnd();
                        cases[keyName + "__recovery"] = { ...rec, diag: recD };
                    }
                }

                // G4: Same-VM hot-reload (Generation 2)
                loadGeneration();
                {
                    diagBegin();
                    const cleanAll = call("runCleanEmitAllThree");
                    const cleanD = diagEnd();
                    cases.G4_hot_reload_clean_all = { ...cleanAll, diag: cleanD };

                    for (const b of branches) {
                        diagBegin();
                        const nt = call("runSubcase", [b, "next_throw"]);
                        const ntD = diagEnd();
                        cases["G4_hot_reload_next_throw_" + b] = { ...nt, diag: ntD };
                    }
                }

                const cleanupDiagPrimary = diagSnapshotCleanup();
                const colocated = vm.isColocated();
                vm.dispose();

                // G5: Fresh-VM repeat registerMathPrototypes & installDirectClassPrototypes
                const runFreshVmCase = async (exportFnName) => {
                    const vmIso = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                    try {
                        vmIso.setMasterKey(key);
                        if (packMode === "single") {
                            vmIso.loadJseBundle(singleBuf);
                        } else {
                            vmIso.loadVendorJseBundle(vendorBuf);
                            vmIso.loadJseBundle(logicBuf);
                        }
                        diagBegin();
                        const r = vmIso.callModuleExport(MOD, exportFnName, []);
                        const d = diagEnd();
                        const cdiag = diagSnapshotCleanup();
                        return { ...r, diag: d, cleanupDiagAfterCase: cdiag };
                    } finally {
                        vmIso.dispose();
                    }
                };
                cases.G5_repeat_registerMathPrototypes_taint = await runFreshVmCase("runG5RepeatRegisterMathPrototypes");
                cases.G5_repeat_installDirectClassPrototypes_taint = await runFreshVmCase("runG5RepeatInstallDirectClassPrototypes");

                const cleanupDiag = diagSnapshotCleanup();
                return {
                    colocated,
                    hasDiag,
                    cases,
                    cleanupDiagPrimary,
                    cleanupDiag,
                };
            } finally {
                try {
                    vm.dispose();
                } catch (_e) {}
            }
        }""",
        {
            "packMode": pack_mode,
            "diagMode": diag_mode,
            "branches": list(BRANCHES),
            "commonSubcases": list(COMMON_SUBCASES),
            "directObjExtraSubcases": list(DIRECT_OBJ_EXTRA_SUBCASES),
        },
    )
    result["pageErrors"] = page_errors
    return result


def assert_clean_branch(tag: str, label: str, branch: str, obj: dict) -> None:
    expected_seen = {"zero_arg": ["timeout"], "null_arg": ["null"], "direct_obj_arg": ["body1"]}[branch]
    require(
        obj.get("rc") == 0 and obj.get("cbHits") == 1 and obj.get("seen") == expected_seen,
        f"{tag} {label} expected clean emit rc=0/cbHits=1/seen={expected_seen}, got {obj}",
    )


def assert_session_results(
    engine: str,
    pack_mode: str,
    diag_mode: bool,
    expect_fast: str,
    res: dict,
) -> None:
    tag = f"[{engine}/{pack_mode}{'/diag' if diag_mode else ''}]"
    require(res.get("colocated") is True, f"{tag} expected colocated VM")
    require(res.get("pageErrors") == [], f"{tag} unexpected pageErrors: {res.get('pageErrors')}")
    if diag_mode:
        require(res.get("hasDiag") is True, f"{tag} diag mode expected hasDiag=True")
    else:
        require(res.get("hasDiag") is False, f"{tag} release mode expected hasDiag=False")
        require(res.get("cleanupDiag") is None, f"{tag} release mode expected cleanupDiag=None")

    c = res["cases"]
    expect_on = expect_fast == "on"

    # G0 clean baseline
    for b in BRANCHES:
        assert_clean_branch(tag, f"G0_clean_{b}", b, c[f"G0_clean_{b}"])

    expected_next_calls = {"zero_arg": 3, "null_arg": 5, "direct_obj_arg": 5}
    expected_tgo_types = {
        "zero_arg": ["string"],
        "null_arg": ["string", "null"],
        "direct_obj_arg": ["string", "object"],
    }
    expected_math_types = {
        "zero_arg": ["string"],
        "null_arg": ["string", "null"],
        "direct_obj_arg": ["string"],  # body returns early at instanceof TypedGodotObject
    }

    for b in BRANCHES:
        subs = list(COMMON_SUBCASES) + (list(DIRECT_OBJ_EXTRA_SUBCASES) if b == "direct_obj_arg" else [])
        for sub in subs:
            k = f"G_{b}__{sub}"
            r = c[k]
            if sub in (
                "next_throw",
                "next_getter",
                "array_constructor_override",
                "array_species_override",
                "vector3_hasInstance_override",
                "ctor_proto_chain_override",
                "disposed_receiver_with_next_throw",
                "disposed_arg_with_next_throw",
            ):
                require(
                    r["rc"] is None
                    and r["calls"] == 1
                    and r["threw"] is True
                    and r["sameError"] is True
                    and r["cbHits"] == 0
                    and r["seen"] == [],
                    f"{tag} {k}: {r}",
                )
            elif sub in ("next_forward", "next_deleted"):
                assert_clean_branch(tag, k, b, r)
                require(
                    r["threw"] is False and r["calls"] == expected_next_calls[b],
                    f"{tag} {k} expected calls={expected_next_calls[b]}: {r}",
                )
            elif sub == "next_forward_cb_getInstanceId":
                exp_calls = 6 if expect_on else 5
                require(
                    r["rc"] == 0
                    and r["threw"] is False
                    and r["cbHits"] == 1
                    and r["seen"] == ["body1_id"]
                    and r["calls"] == exp_calls,
                    f"{tag} {k} expected calls={exp_calls} (5 in emitSignal + {'1' if expect_on else '0'} in direct/wrapper cb.getInstanceId): {r}",
                )
            elif sub == "subclass_callDirectTypedMethod":
                exp_len = 1 if b == "zero_arg" else 2
                require(
                    r["rc"] == 901
                    and r["calls"] == 1
                    and r["seenName"] == "emitSignal"
                    and r["seenArgLen"] == exp_len
                    and r["cbHits"] == 0
                    and r["seen"] == [],
                    f"{tag} {k}: {r}",
                )
            elif sub == "array_map_override":
                assert_clean_branch(tag, k, b, r)
                require(r["mapCalls"] == 1, f"{tag} {k}: {r}")
            elif sub == "array_iterator_override":
                assert_clean_branch(tag, k, b, r)
                require(r["iterCalls"] == 2, f"{tag} {k}: {r}")
            elif sub == "typed_godot_object_hasInstance_override":
                assert_clean_branch(tag, k, b, r)
                require(
                    r["hasInstCalls"] == len(expected_tgo_types[b])
                    and r["seenTypes"] == expected_tgo_types[b],
                    f"{tag} {k}: {r}",
                )
            elif sub == "vector2_hasInstance_override":
                assert_clean_branch(tag, k, b, r)
                require(
                    r["hasInstCalls"] == len(expected_math_types[b])
                    and r["seenTypes"] == expected_math_types[b],
                    f"{tag} {k}: {r}",
                )
            elif sub == "color_hasInstance_override":
                assert_clean_branch(tag, k, b, r)
                require(
                    r["calls"] == len(expected_math_types[b])
                    and r["seenTypes"] == expected_math_types[b],
                    f"{tag} {k}: {r}",
                )
            elif sub == "own_callDirectTypedMethod_replace":
                require(r["rc"] == 902 and r["calls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub == "proto_TypedGodotObject_callDirectTypedMethod_replace":
                require(r["rc"] == 903 and r["calls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub == "own_getDirectNativeObject_replace":
                require(r["rc"] == 904 and r["calls"] == 1 and r["fakeEmitCalls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub == "proto_getDirectNativeObject_replace":
                require(r["rc"] == 905 and r["calls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub in ("own_nativeObject_throwing_getter", "arg_own_nativeObject_throwing_getter"):
                require(
                    r["rc"] is None
                    and r["getterHits"] == 1
                    and r["threw"] is True
                    and r["sameError"] is True
                    and r["cbHits"] == 0
                    and r["seen"] == [],
                    f"{tag} {k}: {r}",
                )
            elif sub == "own_callById_replace":
                require(r["rc"] == 906 and r["calls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub == "proto_callById_replace":
                require(r["rc"] == 907 and r["calls"] == 1 and r["cbHits"] == 0, f"{tag} {k}: {r}")
            elif sub == "typed_godot_object_proto_reparent":
                if not expect_on:
                    require(r.get("directModeOnly") is True and r.get("skipped") is True, f"{tag} {k}: {r}")
                else:
                    require(
                        r["rc"] is None
                        and r["calls"] == 1
                        and r["threw"] is True
                        and r["sameError"] is True
                        and r["cbHits"] == 0
                        and r["seen"] == [],
                        f"{tag} {k}: {r}",
                    )
            elif sub == "proxy_receiver":
                assert_clean_branch(tag, k, b, r)
                if expect_on:
                    require(
                        r["trapProps"] == ["emitSignal", "getDirectNativeObject", "nativeObject", "nativeObject"],
                        f"{tag} {k}: {r}",
                    )
                else:
                    require(
                        r["trapProps"][:4] == ["emitSignal", "getDirectNativeObject", "nativeObject", "nativeObject"],
                        f"{tag} {k}: {r}",
                    )
            elif sub == "proxy_in_proto_chain":
                assert_clean_branch(tag, k, b, r)
                if expect_on:
                    require(
                        r["trapProps"] == [
                            "emitSignal",
                            "getDirectNativeObject",
                            "nativeObject",
                            "callDirectTypedMethod",
                            "nativeObject",
                            "nativeObject",
                            "__godottsxCallById",
                        ],
                        f"{tag} {k}: {r}",
                    )
                else:
                    require(
                        r["trapProps"] == ["emitSignal", "getDirectNativeObject", "callDirectTypedMethod"],
                        f"{tag} {k}: {r}",
                    )
            elif sub == "non_direct_wrapper_receiver":
                assert_clean_branch(tag, k, b, r)
                require(r["nativeGetterHits"] == 2, f"{tag} {k}: {r}")
            elif sub in ("disposed_receiver_clean", "disposed_arg_clean"):
                require(
                    r["rc"] is None
                    and r["threw"] is True
                    and "JSB_OBJECT_DISPOSED" in r["err"]["code"]
                    and r["cbHits"] == 0,
                    f"{tag} {k}: {r}",
                )
            elif sub in ("arg_own_toNativeTypedObject_override", "arg_proto_toNativeTypedObject_override"):
                require(
                    r["rc"] == 0 and r["calls"] == 1 and r["cbHits"] == 1 and r["seen"] == ["body2"],
                    f"{tag} {k}: {r}",
                )
            elif sub == "arg_proxy_in_proto_chain":
                assert_clean_branch(tag, k, b, r)
                if expect_on:
                    require(r["trapProps"] == ["toNativeTypedObject", "nativeObject"], f"{tag} {k}: {r}")
                else:
                    require(r["trapProps"] == ["toNativeTypedObject"], f"{tag} {k}: {r}")
            elif sub == "arg_reparented_not_instanceof_tgo":
                require(
                    r["rc"] == 0 and r["encCalls"] == 1 and r["cbHits"] == 1 and r["seen"] == ["body2"],
                    f"{tag} {k}: {r}",
                )
            else:
                raise AssertionError(f"{tag} unhandled subcase assertion: {k}")

            # Per-subcase post-restore recovery
            assert_clean_branch(tag, k + "__recovery", b, c[k + "__recovery"])

    # G4 hot reload (Generation 2)
    g4_clean = c["G4_hot_reload_clean_all"]
    for b in BRANCHES:
        if (not expect_on) and pack_mode == "single" and b == "direct_obj_arg":
            # Pre-existing coloc_qjs_fast_path=0 single-bundle reload limitation:
            # Gen-1 cached godot-typed-api.js materialization token differs from Gen-2 generated ctor,
            # so wrapTypedGodotObject constructs a fresh Node3D wrapper during signal delivery.
            require(
                g4_clean[b].get("rc") == 0 and g4_clean[b].get("cbHits") == 1,
                f"{tag} G4_clean_{b} (fast_path=0 single): {g4_clean[b]}",
            )
        else:
            assert_clean_branch(tag, f"G4_clean_{b}", b, g4_clean[b])
        nt = c[f"G4_hot_reload_next_throw_{b}"]
        require(
            nt["rc"] is None and nt["calls"] == 1 and nt["threw"] is True and nt["sameError"] is True and nt["cbHits"] == 0,
            f"{tag} G4_next_throw_{b}: {nt}",
        )

    # G5 fresh-VM taint
    g5_math = c["G5_repeat_registerMathPrototypes_taint"]
    for b in BRANCHES:
        assert_clean_branch(tag, f"G5_math_{b}", b, g5_math[b])
    require(
        g5_math["nextThrowZero"]["threw"] is True and g5_math["nextThrowZero"]["sameError"] is True and g5_math["nextThrowZero"]["calls"] == 1,
        f"{tag} G5_math nextThrowZero: {g5_math['nextThrowZero']}",
    )
    g5_inst = c["G5_repeat_installDirectClassPrototypes_taint"]
    if not expect_on:
        require(g5_inst.get("directModeOnly") is True and g5_inst.get("skipped") is True, f"{tag} G5_inst: {g5_inst}")
    else:
        require(g5_inst["installed"] is True, f"{tag} G5_inst installed=False: {g5_inst}")
        for b in BRANCHES:
            br = g5_inst[b]
            require(
                br["rc"] is None
                and br["calls"] == 1
                and br["threw"] is True
                and br["sameError"] is True
                and br["cbHits"] == 0
                and br["seen"] == [],
                f"{tag} G5_inst_{b} expected tainted fallback throwing FakeObject fault: {br}",
            )

    if diag_mode:
        for cname, cobj in c.items():
            require_diag_dict(cobj.get("diag"), f"{tag} {cname}.diag")

        if expect_on:
            # G0 clean emits MUST hit fast paths with fallback=0
            for b in BRANCHES:
                d = c[f"G0_clean_{b}"]["diag"]
                require(
                    d["qjsFastEmitSignal"] == 1
                    and d["qjsFastEmitSignalFallback"] == 0
                    and d["qjsSignalDispatch"] == 1,
                    f"{tag} G0_clean_{b} diag: {d}",
                )

            # Every perturbation MUST fall back; every clean recovery MUST hit fast path (fallback=0)
            for b in BRANCHES:
                subs = list(COMMON_SUBCASES) + (list(DIRECT_OBJ_EXTRA_SUBCASES) if b == "direct_obj_arg" else [])
                for sub in subs:
                    k = f"G_{b}__{sub}"
                    d = c[k]["diag"]
                    if sub in ("proxy_receiver", "non_direct_wrapper_receiver"):
                        # Outer non-direct call falls back (1), inner direct call hits fast path (0)
                        require(
                            d["qjsFastEmitSignal"] == 2 and d["qjsFastEmitSignalFallback"] == 1,
                            f"{tag} {k} diag: {d}",
                        )
                    elif sub in ("disposed_receiver_clean", "disposed_arg_clean"):
                        # Clean disposed receiver/arg passes guard and throws JSB_OBJECT_DISPOSED directly on fast path
                        require(
                            d["qjsFastEmitSignal"] == 1 and d["qjsFastEmitSignalFallback"] == 0,
                            f"{tag} {k} diag: {d}",
                        )
                    else:
                        require(
                            d["qjsFastEmitSignal"] == 1 and d["qjsFastEmitSignalFallback"] == 1,
                            f"{tag} {k} diag (must fallback=1): {d}",
                        )

                    rd = c[k + "__recovery"]["diag"]
                    require(
                        rd["qjsFastEmitSignal"] == 1
                        and rd["qjsFastEmitSignalFallback"] == 0
                        and rd["qjsSignalDispatch"] == 1,
                        f"{tag} {k}__recovery diag (must re-hit fast path): {rd}",
                    )

            # G4 hot reload: split keeps fast paths (fallback=0), single conservatively taints (fallback=3)
            exp_g4_fb = 0 if pack_mode == "split" else 3
            require(
                g4_clean["diag"]["qjsFastEmitSignal"] == 3
                and g4_clean["diag"]["qjsFastEmitSignalFallback"] == exp_g4_fb
                and g4_clean["diag"]["qjsSignalDispatch"] == 3,
                f"{tag} G4_hot_reload_clean_all diag (pack={pack_mode}): {g4_clean['diag']}",
            )
            for b in BRANCHES:
                ntd = c[f"G4_hot_reload_next_throw_{b}"]["diag"]
                require(
                    ntd["qjsFastEmitSignal"] == 1 and ntd["qjsFastEmitSignalFallback"] == 1,
                    f"{tag} G4_hot_reload_next_throw_{b} diag: {ntd}",
                )

            # G5 fresh-VM taint: repeat registerMathPrototypes (4 emits: 3 clean + 1 next_throw)
            # and repeat installDirectClassPrototypes (3 emits: zero/null/direct_obj) MUST ALL fallback
            require(
                g5_math["diag"]["qjsFastEmitSignal"] == 4 and g5_math["diag"]["qjsFastEmitSignalFallback"] == 4,
                f"{tag} G5_repeat_registerMathPrototypes diag: {g5_math['diag']}",
            )
            require(
                g5_inst["diag"]["qjsFastEmitSignal"] == 3 and g5_inst["diag"]["qjsFastEmitSignalFallback"] == 3,
                f"{tag} G5_repeat_installDirectClassPrototypes diag: {g5_inst['diag']}",
            )

        # Post-cleanup all 13 keys == 0
        for cd_name, cd in (
            ("cleanupDiagPrimary", res.get("cleanupDiagPrimary")),
            ("cleanupDiag", res.get("cleanupDiag")),
            ("G5_math.cleanupDiagAfterCase", g5_math.get("cleanupDiagAfterCase")),
            ("G5_inst.cleanupDiagAfterCase", g5_inst.get("cleanupDiagAfterCase")),
        ):
            require(isinstance(cd, dict), f"{tag} missing {cd_name} dict: {cd!r}")
            for k in CLEANUP_DIAG_KEYS:
                require(k in cd, f"{tag} missing {cd_name} key {k!r}: {cd}")
                require(is_exact_int(cd[k]) and cd[k] == 0, f"{tag} {cd_name} non-zero {k}={cd[k]!r}: {cd}")


def _is_hex64(val) -> bool:
    return isinstance(val, str) and len(val) == 64 and all(ch in "0123456789abcdef" for ch in val)


def _validate_payload_identity(data: dict, label: str) -> dict:
    require(isinstance(data, dict), f"{label}: JSON payload must be an object")
    ident = data.get("identity")
    require(isinstance(ident, dict), f"{label}: missing required 'identity' object")
    require(ident.get("schemaVersion") == 2, f"{label}: unsupported identity.schemaVersion={ident.get('schemaVersion')!r}")
    require(ident.get("suite") == "run-minigame-p3-2b-emit-guard", f"{label}: invalid identity.suite={ident.get('suite')!r}")
    require(_is_hex64(ident.get("suiteSha256")), f"{label}: invalid identity.suiteSha256={ident.get('suiteSha256')!r}")
    bmode = ident.get("buildMode")
    dmode = ident.get("diagMode")
    require(bmode in ("release", "diag"), f"{label}: invalid identity.buildMode={bmode!r}")
    require(isinstance(dmode, bool) and dmode == (bmode == "diag"), f"{label}: identity.diagMode/buildMode mismatch")
    exp_fp = ident.get("expectedFastPath")
    require(exp_fp in ("off", "on"), f"{label}: invalid identity.expectedFastPath={exp_fp!r}")
    w_sha = ident.get("wasmSha256")
    j_sha = ident.get("jsSha256")
    require(_is_hex64(w_sha), f"{label}: invalid identity.wasmSha256={w_sha!r}")
    require(_is_hex64(j_sha), f"{label}: invalid identity.jsSha256={j_sha!r}")
    fix = data.get("fixture")
    require(isinstance(fix, dict), f"{label}: missing required 'fixture' object")
    require(fix.get("wasmSha256") == w_sha and fix.get("jsSha256") == j_sha, f"{label}: fixture/identity sha mismatch")
    sessions = data.get("sessions")
    require(isinstance(sessions, dict) and len(sessions) > 0, f"{label}: missing or empty 'sessions'")
    return ident


def strip_diag_for_semantic_diff(cases: dict) -> dict:
    out = {}
    for k, v in cases.items():
        if isinstance(v, dict):
            out[k] = {fk: fv for fk, fv in v.items() if fk not in ("diag", "cleanupDiagAfterCase")}
        else:
            out[k] = v
    return out


def compare_against_ref_json(
    ref_path: Path,
    payload: dict,
    expected_ref_wasm_sha: str,
    expected_ref_js_sha: str,
    expected_suite_sha: str = "",
) -> None:
    want_ref_wasm = (expected_ref_wasm_sha or "").strip().lower()
    want_ref_js = (expected_ref_js_sha or "").strip().lower()
    require(
        _is_hex64(want_ref_wasm) and _is_hex64(want_ref_js),
        "--compare-ref-json requires valid 64-hex --compare-ref-wasm-sha and --compare-ref-js-sha locked on CLI",
    )
    require(ref_path.exists() and ref_path.is_file(), f"--compare-ref-json file not found: {ref_path}")
    ref_data = json.loads(ref_path.read_text(encoding="utf-8"))
    ref_id = _validate_payload_identity(ref_data, "pure-SDK reference JSON")
    cur_id = _validate_payload_identity(payload, "current guarded payload")

    suite_sha = expected_suite_sha or file_sha256(Path(__file__).resolve())
    require(
        ref_id["suiteSha256"] == suite_sha and cur_id["suiteSha256"] == suite_sha,
        f"--compare-ref-json suite SHA mismatch: ref={ref_id['suiteSha256']} cur={cur_id['suiteSha256']} expected={suite_sha}",
    )
    require(
        ref_id["wasmSha256"] == want_ref_wasm and ref_id["jsSha256"] == want_ref_js,
        f"--compare-ref-json digest mismatch vs CLI lock: ref=({ref_id['wasmSha256']}, {ref_id['jsSha256']}) != locked=({want_ref_wasm}, {want_ref_js})",
    )
    require(
        ref_id["expectedFastPath"] == "off",
        f"--compare-ref-json reference must be expectedFastPath='off' (pure SDK), got {ref_id['expectedFastPath']!r}",
    )
    require(
        cur_id["expectedFastPath"] == "on",
        f"--compare-ref-json current build must be expectedFastPath='on', got {cur_id['expectedFastPath']!r}",
    )
    require(
        ref_id["wasmSha256"] != cur_id["wasmSha256"],
        f"--compare-ref-json self-comparison rejected: identical wasmSha256={cur_id['wasmSha256']}",
    )

    # Cases whose exact shape depends on directNativeObjectInstances (true in fast_path=1 vs false in fast_path=0)
    direct_mode_only_keys = {
        "G_zero_arg__typed_godot_object_proto_reparent",
        "G_null_arg__typed_godot_object_proto_reparent",
        "G_direct_obj_arg__typed_godot_object_proto_reparent",
        "G_zero_arg__proxy_receiver",
        "G_null_arg__proxy_receiver",
        "G_direct_obj_arg__proxy_receiver",
        "G_direct_obj_arg__next_forward_cb_getInstanceId",
        "G5_repeat_installDirectClassPrototypes_taint",
    }
    ref_sessions = ref_data["sessions"]
    cur_sessions = payload["sessions"]
    for sess_key, sess in cur_sessions.items():
        require(sess_key in ref_sessions, f"--compare-ref-json missing session {sess_key!r}")
        ref_sem = {
            k: v
            for k, v in strip_diag_for_semantic_diff(ref_sessions[sess_key]["cases"]).items()
            if k not in direct_mode_only_keys
        }
        cur_sem = {
            k: v
            for k, v in strip_diag_for_semantic_diff(sess["cases"]).items()
            if k not in direct_mode_only_keys
        }
        # Normalize only the inherited-vs-own nativeObject/__godottsxCallById trap difference on proxy_in_proto_chain
        # (in direct mode those live on GodotTSXTypedGodotObject.prototype behind the Proxy; in wrapper mode
        # nativeObject is an own property on the JS wrapper). All other fields & trap sequences are compared verbatim.
        for sem in (ref_sem, cur_sem):
            for pk in (
                "G_zero_arg__proxy_in_proto_chain",
                "G_null_arg__proxy_in_proto_chain",
                "G_direct_obj_arg__proxy_in_proto_chain",
                "G_direct_obj_arg__arg_proxy_in_proto_chain",
            ):
                if isinstance(sem.get(pk), dict) and isinstance(sem[pk].get("trapProps"), list):
                    sem[pk] = {
                        **sem[pk],
                        "trapProps": [
                            tp for tp in sem[pk]["trapProps"] if tp not in ("nativeObject", "__godottsxCallById")
                        ],
                    }
        if sess_key.endswith("_single"):
            # On fast_path=0 single-bundle Gen-2 reload, direct_obj_arg signal delivery hits the
            # Gen-1/Gen-2 wrapper materialization token mismatch; still compare zero_arg & null_arg.
            for sem in (ref_sem, cur_sem):
                if isinstance(sem.get("G4_hot_reload_clean_all"), dict):
                    sem["G4_hot_reload_clean_all"] = {
                        bk: bv
                        for bk, bv in sem["G4_hot_reload_clean_all"].items()
                        if bk != "direct_obj_arg"
                    }
        require(
            cur_sem == ref_sem,
            f"Semantic diff vs pure-SDK reference in {sess_key}:\n"
            + "\n".join(
                f"  case {ck}: cur={cur_sem.get(ck)!r} != ref={ref_sem.get(ck)!r}"
                for ck in sorted(set(cur_sem) | set(ref_sem))
                if cur_sem.get(ck) != ref_sem.get(ck)
            ),
        )


def main() -> int:
    require(sys.flags.optimize == 0, "Refusing to run under Python -O / -OO optimization")

    ap = argparse.ArgumentParser(description="Portable colocated QuickJS emitSignal unified guard regression suite")
    ap.add_argument("--wasm", default=os.environ.get("GODOTTSX_P32B_WASM", ""))
    ap.add_argument("--js", default=os.environ.get("GODOTTSX_P32B_JS", ""))
    ap.add_argument("--wasm-sha", default=os.environ.get("GODOTTSX_P32B_WASM_SHA", ""))
    ap.add_argument("--js-sha", default=os.environ.get("GODOTTSX_P32B_JS_SHA", ""))
    ap.add_argument("--web-h5-dir", default=os.environ.get("GODOTTSX_P32B_WEB_H5_DIR", ""))
    ap.add_argument("--chrome-exe", default=os.environ.get("GODOTTSX_P32B_CHROME_EXE", ""))
    ap.add_argument("--engines", default="chrome,webkit")
    ap.add_argument("--packs", default="single,split")
    ap.add_argument("--require-fixture", action="store_true")
    ap.add_argument("--diag-mode", action="store_true")
    ap.add_argument("--expect-fast-path", choices=("off", "on"), default="on")
    ap.add_argument("--compare-ref-json", default="")
    ap.add_argument("--compare-ref-wasm-sha", default="")
    ap.add_argument("--compare-ref-js-sha", default="")
    ap.add_argument("--json-out", default="")
    args = ap.parse_args()

    if not args.wasm or not args.js or not args.web_h5_dir:
        msg = (
            "[SKIPPED] run-minigame-p3-2b-emit-guard.py: explicit fixture required "
            "(--wasm, --js, --web-h5-dir or GODOTTSX_P32B_* env vars)."
        )
        print(msg)
        return 2 if args.require_fixture else 0

    wasm_path = Path(args.wasm).resolve()
    js_path = Path(args.js).resolve()
    web_h5_dir = Path(args.web_h5_dir).resolve()
    for label, p in (("wasm", wasm_path), ("js", js_path), ("web-h5-dir", web_h5_dir)):
        if not p.exists():
            print(f"[FAIL] Missing {label}: {p}", file=sys.stderr)
            return 2

    actual_wasm_sha = file_sha256(wasm_path)
    actual_js_sha = file_sha256(js_path)
    if args.wasm_sha:
        require(actual_wasm_sha == args.wasm_sha.strip().lower(), f"wasm SHA mismatch: {actual_wasm_sha} != {args.wasm_sha}")
    if args.js_sha:
        require(actual_js_sha == args.js_sha.strip().lower(), f"js SHA mismatch: {actual_js_sha} != {args.js_sha}")

    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        print(f"[FAIL] Playwright import failed: {exc}", file=sys.stderr)
        return 2

    engines = [e.strip().lower() for e in args.engines.split(",") if e.strip()]
    packs = [p.strip().lower() for p in args.packs.split(",") if p.strip()]
    for e in engines:
        require(e in ("chrome", "webkit"), f"Unsupported engine: {e}")
    for p in packs:
        require(p in ("single", "split"), f"Unsupported pack mode: {p}")

    client_bytes = build_client_browser_js()
    suite_sha = file_sha256(Path(__file__).resolve())

    payload = {
        "suite": "run-minigame-p3-2b-emit-guard",
        "diagMode": bool(args.diag_mode),
        "expectFastPath": args.expect_fast_path,
        "identity": {
            "schemaVersion": 2,
            "suite": "run-minigame-p3-2b-emit-guard",
            "suiteSha256": suite_sha,
            "buildMode": "diag" if args.diag_mode else "release",
            "diagMode": bool(args.diag_mode),
            "expectedFastPath": args.expect_fast_path,
            "wasmSha256": actual_wasm_sha,
            "jsSha256": actual_js_sha,
        },
        "fixture": {
            "wasmName": wasm_path.name,
            "wasmBytes": wasm_path.stat().st_size,
            "wasmSha256": actual_wasm_sha,
            "jsName": js_path.name,
            "jsBytes": js_path.stat().st_size,
            "jsSha256": actual_js_sha,
            "shaVerifiedByCli": bool(args.wasm_sha and args.js_sha),
        },
        "compiler": None,
        "sessions": {},
    }

    with tempfile.TemporaryDirectory(prefix="godottsx-p32b-emit-guard-") as scratch:
        suite_dir = Path(scratch)
        proj = suite_dir / "proj_p32b_guard"
        (proj / "scripts" / "ts").mkdir(parents=True)
        (proj / "project.godot").write_text(
            'config_version=5\n[application]\nconfig/name="p3_2b_emit_guard"\n',
            encoding="utf-8",
        )
        (proj / "scripts" / "ts" / "01_emit_guard.ts").write_text(SUITE_TS, encoding="utf-8")

        cp = subprocess.run(
            ["node", "-e", COMPILE_DRIVER_JS, str(proj), str(suite_dir / "p32b_guard")],
            cwd=str(REPO_ROOT),
            capture_output=True,
            check=False,
        )
        stdout_text = cp.stdout.decode("utf-8", errors="strict")
        stderr_text = cp.stderr.decode("utf-8", errors="strict")
        if cp.returncode != 0:
            print(f"[FAIL] Suite bundle compilation failed:\n{stderr_text}\n{stdout_text}", file=sys.stderr)
            return 1
        lines = [ln for ln in stdout_text.splitlines() if ln.strip()]
        if not lines:
            print(f"[FAIL] Suite bundle compilation produced empty stdout (stderr={stderr_text!r})", file=sys.stderr)
            return 1
        payload["compiler"] = json.loads(lines[-1])

        handler = make_handler(wasm_path, js_path, web_h5_dir, suite_dir, client_bytes)
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://127.0.0.1:{server.server_port}"
            try:
                with sync_playwright() as p:
                    for engine in engines:
                        if engine == "chrome":
                            launch_kwargs = {
                                "headless": True,
                                "args": [
                                    "--enable-webgl",
                                    "--ignore-gpu-blocklist",
                                    "--use-angle=swiftshader",
                                    "--enable-unsafe-swiftshader",
                                ],
                            }
                            if args.chrome_exe and Path(args.chrome_exe).exists():
                                launch_kwargs["executable_path"] = args.chrome_exe
                            browser = p.chromium.launch(**launch_kwargs)
                        else:
                            browser = p.webkit.launch(headless=True)
                        try:
                            bver = browser.version
                            for pack_mode in packs:
                                ctx = browser.new_context(viewport={"width": 640, "height": 480})
                                page = ctx.new_page()
                                try:
                                    res = run_browser_session(page, base, pack_mode, args.diag_mode)
                                finally:
                                    ctx.close()
                                res["engine"] = engine
                                res["packMode"] = pack_mode
                                res["browserVersion"] = bver
                                assert_session_results(engine, pack_mode, args.diag_mode, args.expect_fast_path, res)
                                payload["sessions"][f"{engine}_{pack_mode}"] = res
                                print(
                                    f"[PASS] {engine}/{pack_mode} ({'diag' if args.diag_mode else 'release'}, "
                                    f"expect_fast={args.expect_fast_path}, cases={len(res['cases'])}, browser={bver})",
                                    flush=True,
                                )
                        finally:
                            browser.close()
            finally:
                server.shutdown()

    if args.compare_ref_json:
        compare_against_ref_json(
            Path(args.compare_ref_json),
            payload,
            args.compare_ref_wasm_sha,
            args.compare_ref_js_sha,
            expected_suite_sha=suite_sha,
        )
        print(f"[PASS] Semantic differential check vs pure-SDK ref JSON passed: {Path(args.compare_ref_json).name}")

    if args.json_out:
        out_path = Path(args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    print(
        f"[PASS] run-minigame-p3-2b-emit-guard.py: {len(payload['sessions'])} session(s) passed "
        f"(diag={args.diag_mode}, expect_fast={args.expect_fast_path})."
    )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)
