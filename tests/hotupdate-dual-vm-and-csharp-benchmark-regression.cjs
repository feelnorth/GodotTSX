#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { performance } = require("node:perf_hooks");

const root = path.resolve(__dirname, "..");
const { buildHotUpdateWasmArtifacts } = require("../tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs");
const {
  compileProjectMinigameHotUpdateJse,
  createWasmStandAloneImports,
} = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");
const {
  FastContractViolationError,
  compileProjectTypedTsBytecode,
} = require("../tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs");
const { symbolicateHotUpdateCrash } = require("../tools/godottsx-hotupdate/symbolicate-hotupdate-error.cjs");
const {
  MiniGameDualHotUpdateVm,
  MiniGameCoLinearHotUpdateKernel,
  createStandaloneWasmImports,
} = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");
const { runHotUpdateBuild } = require("../tools/godottsx-cli/godottsx-cli.cjs");

function instantiateSideModuleForCoLinearTest(wasmBytes, sharedMemory) {
  const table = new WebAssembly.Table({ initial: 4096, element: "anyfunc" });
  let bumpHeap = 2 * 1024 * 1024;
  while (sharedMemory.buffer.byteLength < 8 * 1024 * 1024) {
    sharedMemory.grow(64);
  }
  const allocSizes = new Map();
  const allocInSharedHeap = (size) => {
    const requested = Math.max(8, size >>> 0);
    const aligned = (requested + 15) & ~15;
    while (bumpHeap + aligned > sharedMemory.buffer.byteLength) {
      sharedMemory.grow(16);
    }
    const ptr = bumpHeap;
    bumpHeap += aligned;
    allocSizes.set(ptr, aligned);
    return ptr;
  };
  const wasmModule = new WebAssembly.Module(wasmBytes);
  const imports = {};
  for (const imp of WebAssembly.Module.imports(wasmModule)) {
    if (!imports[imp.module]) imports[imp.module] = {};
    if (imp.kind === "memory") imports[imp.module][imp.name] = sharedMemory;
    else if (imp.kind === "table") imports[imp.module][imp.name] = table;
    else if (imp.kind === "global") {
      if (imp.name === "__memory_base") imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: false }, 16384);
      else if (imp.name === "__table_base") imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: false }, 1);
      else if (imp.name === "__stack_pointer") imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: true }, 1024 * 1024);
      else if (imp.module === "GOT.mem") imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: true }, allocInSharedHeap(64));
      else imports[imp.module][imp.name] = new WebAssembly.Global({ value: "i32", mutable: true }, 0);
    } else if (imp.kind === "function") {
      if (imp.name === "malloc" || imp.name === "_malloc" || imp.name === "_Znwm" || imp.name === "_Znam") {
        imports[imp.module][imp.name] = (n) => allocInSharedHeap(n);
      } else if (imp.name === "realloc") {
        imports[imp.module][imp.name] = (ptr, newSize) => {
          const next = allocInSharedHeap(newSize);
          if (ptr && newSize > 0) {
            const oldSize = allocSizes.get(ptr >>> 0) || (newSize >>> 0);
            const copyLen = Math.min(oldSize, newSize >>> 0);
            new Uint8Array(sharedMemory.buffer, next, copyLen).set(
              new Uint8Array(sharedMemory.buffer, ptr >>> 0, copyLen),
            );
          }
          return next;
        };
      } else if (
        imp.name === "free" ||
        imp.name === "_free" ||
        imp.name === "_ZdlPv" ||
        imp.name === "_ZdlPvm" ||
        imp.name === "_ZdaPv"
      ) {
        imports[imp.module][imp.name] = () => {};
      } else if (imp.name === "memcmp") {
        imports[imp.module][imp.name] = (a, b, n) => {
          const u = new Uint8Array(sharedMemory.buffer);
          for (let i = 0; i < (n >>> 0); i++) {
            const d = u[(a >>> 0) + i] - u[(b >>> 0) + i];
            if (d !== 0) return d;
          }
          return 0;
        };
      } else if (imp.name === "emscripten_get_heap_size") {
        imports[imp.module][imp.name] = () => sharedMemory.buffer.byteLength;
      } else if (imp.name === "abort" || imp.name === "_ZSt9terminatev") {
        imports[imp.module][imp.name] = () => {
          throw new Error(`SIDE_MODULE runtime abort (${imp.name})`);
        };
      } else if (imp.name === "sin") imports[imp.module][imp.name] = Math.sin;
      else if (imp.name === "cos") imports[imp.module][imp.name] = Math.cos;
      else if (imp.name === "pow") imports[imp.module][imp.name] = Math.pow;
      else if (imp.name === "atan2") imports[imp.module][imp.name] = Math.atan2;
      else if (imp.name === "fmod") imports[imp.module][imp.name] = (x, y) => x % y;
      else imports[imp.module][imp.name] = () => 0;
    }
  }
  const instance = new WebAssembly.Instance(wasmModule, imports);
  if (typeof instance.exports.__wasm_apply_data_relocs === "function") {
    instance.exports.__wasm_apply_data_relocs();
  }
  if (typeof instance.exports.__wasm_call_ctors === "function") {
    instance.exports.__wasm_call_ctors();
  }
  return { instance, allocInSharedHeap };
}

// ============================================================================
// Helper: Compile an honest C++ C#-equivalent Static-Typed MSIL Interpreter to WASM
// with the exact same `.tools/emsdk` `-O3` compiler for apples-to-apples benchmarking!
// ============================================================================
function buildCSharpIlInterpreterReferenceWasm(tmpDir, hostBridge = {}) {
  const cppCode = `
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>

// In-test synthetic static-typed IL bytecode interpreter model in WASM (not a real external runtime):
// Every instruction is statically typed (no JSValue tag checks, no GC), executing standard
// stack-IL opcodes (ldloc, stloc, ldc, add, sub, mul, div, shl, shr, xor, blt, call, host pos3d write).
enum IlOp : uint8_t {
  IL_NOP = 0,
  IL_LDC_I4 = 1,
  IL_LDC_R8 = 2,
  IL_LDLOC_I4 = 3,
  IL_STLOC_I4 = 4,
  IL_LDLOC_R8 = 5,
  IL_STLOC_R8 = 6,
  IL_ADD_I4 = 7,
  IL_SUB_I4 = 8,
  IL_MUL_I4 = 9,
  IL_AND_I4 = 10,
  IL_OR_I4 = 11,
  IL_XOR_I4 = 12,
  IL_SHL_I4 = 13,
  IL_USHR_I4 = 14,
  IL_ADD_R8 = 15,
  IL_SUB_R8 = 16,
  IL_MUL_R8 = 17,
  IL_DIV_R8 = 18,
  IL_CONV_R8_I4 = 19,
  IL_CONV_I4_R8 = 20,
  IL_LDELEM_R4 = 21,
  IL_STELEM_R4 = 22,
  IL_BLT_I4 = 23,
  IL_BGE_I4 = 24,
  IL_BLT_R8 = 25,
  IL_BGT_R8 = 26,
  IL_BR = 27,
  IL_ROUND_R8 = 28,
  IL_PINVOKE_SET_POS3D = 29,
  IL_RET_R8 = 30,
  IL_RET_I4 = 31,
  IL_RET_VOID = 32,
};

struct IlInst {
  uint8_t op;
  uint8_t a;
  int16_t imm16;
  int32_t imm32;
};

extern "C" {
__attribute__((import_module("env"), import_name("jb_host_gd_set_pos3d")))
extern void jb_host_gd_set_pos3d(int32_t handle, float x, float y, float z);
}

static float g_cs_pos_table[16384 * 3];

__attribute__((noinline))
void cs_pinvoke_marshal_set_pos3d(int32_t gchandle, double x, double y, double z) {
  const uint32_t idx = static_cast<uint32_t>(gchandle) & 16383u;
  const float fx = static_cast<float>(x);
  const float fy = static_cast<float>(y);
  const float fz = static_cast<float>(z);
  g_cs_pos_table[idx * 3 + 0] = fx;
  g_cs_pos_table[idx * 3 + 1] = fy;
  g_cs_pos_table[idx * 3 + 2] = fz;
  jb_host_gd_set_pos3d(gchandle, fx, fy, fz);
}

__attribute__((noinline))
double run_il_method(
    const IlInst *code,
    int32_t code_len,
    const double *k_r8,
    float *arr_r4,
    int32_t arg_i0,
    int32_t arg_i1,
    double arg_f0,
    double arg_f1,
    double *obj_fields) {
  double eval_r8[32];
  int32_t eval_i4[32];
  double loc_r8[32];
  int32_t loc_i4[32];
  loc_i4[0] = arg_i0;
  loc_i4[1] = arg_i1;
  loc_r8[0] = arg_f0;
  loc_r8[1] = arg_f1;
  if (obj_fields) {
    loc_r8[2] = obj_fields[0];
    loc_r8[3] = obj_fields[1];
    loc_r8[4] = obj_fields[2];
  }
  int sp_r8 = 0;
  int sp_i4 = 0;
  int32_t pc = 0;

  while (pc < code_len) {
    const IlInst &in = code[pc++];
    switch (in.op) {
      case IL_LDC_I4: eval_i4[sp_i4++] = in.imm32; break;
      case IL_LDC_R8: eval_r8[sp_r8++] = k_r8[in.imm32]; break;
      case IL_LDLOC_I4: eval_i4[sp_i4++] = loc_i4[in.a]; break;
      case IL_STLOC_I4: loc_i4[in.a] = eval_i4[--sp_i4]; break;
      case IL_LDLOC_R8: eval_r8[sp_r8++] = loc_r8[in.a]; break;
      case IL_STLOC_R8: loc_r8[in.a] = eval_r8[--sp_r8]; break;
      case IL_ADD_I4: { int32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] += b; break; }
      case IL_SUB_I4: { int32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] -= b; break; }
      case IL_MUL_I4: { uint32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] = int32_t(uint32_t(eval_i4[sp_i4 - 1]) * b); break; }
      case IL_AND_I4: { int32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] &= b; break; }
      case IL_OR_I4:  { int32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] |= b; break; }
      case IL_XOR_I4: { int32_t b = eval_i4[--sp_i4]; eval_i4[sp_i4 - 1] ^= b; break; }
      case IL_SHL_I4: { int32_t s = eval_i4[--sp_i4] & 31; eval_i4[sp_i4 - 1] = int32_t(uint32_t(eval_i4[sp_i4 - 1]) << s); break; }
      case IL_USHR_I4:{ int32_t s = eval_i4[--sp_i4] & 31; eval_i4[sp_i4 - 1] = int32_t(uint32_t(eval_i4[sp_i4 - 1]) >> s); break; }
      case IL_ADD_R8: { double b = eval_r8[--sp_r8]; eval_r8[sp_r8 - 1] += b; break; }
      case IL_SUB_R8: { double b = eval_r8[--sp_r8]; eval_r8[sp_r8 - 1] -= b; break; }
      case IL_MUL_R8: { double b = eval_r8[--sp_r8]; eval_r8[sp_r8 - 1] *= b; break; }
      case IL_DIV_R8: { double b = eval_r8[--sp_r8]; eval_r8[sp_r8 - 1] /= b; break; }
      case IL_CONV_R8_I4: eval_r8[sp_r8++] = double(uint32_t(eval_i4[--sp_i4])); break;
      case IL_CONV_I4_R8: eval_i4[sp_i4++] = int32_t(eval_r8[--sp_r8]); break;
      case IL_LDELEM_R4: { int32_t idx = eval_i4[--sp_i4]; eval_r8[sp_r8++] = double(arr_r4[idx]); break; }
      case IL_STELEM_R4: { double v = eval_r8[--sp_r8]; int32_t idx = eval_i4[--sp_i4]; arr_r4[idx] = float(v); break; }
      case IL_BLT_I4: { int32_t b = eval_i4[--sp_i4]; int32_t a = eval_i4[--sp_i4]; if (a < b) pc = in.imm32; break; }
      case IL_BGE_I4: { int32_t b = eval_i4[--sp_i4]; int32_t a = eval_i4[--sp_i4]; if (a >= b) pc = in.imm32; break; }
      case IL_BLT_R8: { double b = eval_r8[--sp_r8]; double a = eval_r8[--sp_r8]; if (a < b) pc = in.imm32; break; }
      case IL_BGT_R8: { double b = eval_r8[--sp_r8]; double a = eval_r8[--sp_r8]; if (a > b) pc = in.imm32; break; }
      case IL_BR: pc = in.imm32; break;
      case IL_ROUND_R8: eval_r8[sp_r8 - 1] = std::floor(eval_r8[sp_r8 - 1] + 0.5); break;
      case IL_PINVOKE_SET_POS3D: {
        double z = eval_r8[--sp_r8];
        double y = eval_r8[--sp_r8];
        double x = eval_r8[--sp_r8];
        int32_t h = eval_i4[--sp_i4];
        cs_pinvoke_marshal_set_pos3d(h, x, y, z);
        break;
      }
      case IL_RET_R8:
        if (obj_fields) { obj_fields[0] = loc_r8[2]; obj_fields[1] = loc_r8[3]; obj_fields[2] = loc_r8[4]; }
        return eval_r8[--sp_r8];
      case IL_RET_I4:
        return double(uint32_t(eval_i4[--sp_i4]));
      case IL_RET_VOID:
        if (obj_fields) { obj_fields[0] = loc_r8[2]; obj_fields[1] = loc_r8[3]; obj_fields[2] = loc_r8[4]; }
        return 0.0;
    }
  }
  return 0.0;
}

extern "C" {

float *cs_get_pos_table() {
  return g_cs_pos_table;
}

float *cs_alloc_f32(int32_t n) {
  return static_cast<float *>(std::malloc(size_t(n) * 4u));
}

// Workload 1 in C# MSIL Interpreter: 2,000 bullets stride-4 step (for (int i=0; i<count; i++))
void cs_il_bench_bullets_2d(float *buf, int32_t count, double dt, int32_t frames) {
  static const IlInst prog[] = {
    {IL_LDC_I4, 0, 0, 0}, {IL_STLOC_I4, 2, 0, 0}, // i = 0 (pc 0..1)
    {IL_BR, 0, 0, 29},                            // goto cond (pc 2)
    // loop body (pc 3): o = i * 4
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDC_I4, 0, 0, 4}, {IL_MUL_I4, 0, 0, 0}, {IL_STLOC_I4, 3, 0, 0},
    // buf[o] = buf[o] + buf[o+2] * dt (pc 7..16)
    {IL_LDLOC_I4, 3, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDELEM_R4, 0, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 2}, {IL_ADD_I4, 0, 0, 0}, {IL_LDELEM_R4, 0, 0, 0},
    {IL_LDLOC_R8, 0, 0, 0}, {IL_MUL_R8, 0, 0, 0}, {IL_ADD_R8, 0, 0, 0},
    {IL_STELEM_R4, 0, 0, 0},
    // buf[o+1] = buf[o+1] + buf[o+3] * dt (pc 18..29)
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 1}, {IL_ADD_I4, 0, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 1}, {IL_ADD_I4, 0, 0, 0}, {IL_LDELEM_R4, 0, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 3}, {IL_ADD_I4, 0, 0, 0}, {IL_LDELEM_R4, 0, 0, 0},
    {IL_LDLOC_R8, 0, 0, 0}, {IL_MUL_R8, 0, 0, 0}, {IL_ADD_R8, 0, 0, 0},
    {IL_STELEM_R4, 0, 0, 0},
    // i++ (pc 33..36)
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDC_I4, 0, 0, 1}, {IL_ADD_I4, 0, 0, 0}, {IL_STLOC_I4, 2, 0, 0},
    // cond: i < count (pc 37..39)
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDLOC_I4, 0, 0, 0}, {IL_BLT_I4, 0, 0, 3},
    {IL_RET_VOID, 0, 0, 0}
  };
  // Fix branch target to cond = 37
  IlInst fixed_prog[sizeof(prog)/sizeof(prog[0])];
  std::memcpy(fixed_prog, prog, sizeof(prog));
  fixed_prog[2].imm32 = 37;
  for (int32_t f = 0; f < frames; ++f) {
    (void)run_il_method(fixed_prog, int32_t(sizeof(prog)/sizeof(prog[0])), nullptr, buf, count, 0, dt, 0.0, nullptr);
  }
}

// Workload 2 in C# MSIL Interpreter: Ballistic Solver + Murmur3 Hash Loop
double cs_il_bench_ballistics_hash(int32_t iterations) {
  static const double kr8[] = {0.05, 1.0, 0.78, 0.5692, 10000.0, 0.0725, 0.5, 9.81};
  // Computes ballistic flightTime + impulseX + impulseY + 24-round Murmur3 hash mix in MSIL
  static const IlInst prog[] = {
    // clamped = clamp(power, 0.05, 1.0); flightT = round((0.78 + clamped * 0.5692) * 10000) / 10000
    {IL_LDLOC_R8, 0, 0, 0}, {IL_STLOC_R8, 2, 0, 0},
    {IL_LDC_R8, 0, 0, 2}, {IL_LDLOC_R8, 2, 0, 0}, {IL_LDC_R8, 0, 0, 3}, {IL_MUL_R8, 0, 0, 0}, {IL_ADD_R8, 0, 0, 0},
    {IL_LDC_R8, 0, 0, 4}, {IL_MUL_R8, 0, 0, 0}, {IL_ROUND_R8, 0, 0, 0}, {IL_LDC_R8, 0, 0, 4}, {IL_DIV_R8, 0, 0, 0},
    {IL_STLOC_R8, 3, 0, 0}, // flightT
    // vy = dy / flightT + 0.5 * 9.81 * flightT
    {IL_LDLOC_R8, 1, 0, 0}, {IL_LDLOC_R8, 3, 0, 0}, {IL_DIV_R8, 0, 0, 0},
    {IL_LDC_R8, 0, 0, 6}, {IL_LDC_R8, 0, 0, 7}, {IL_MUL_R8, 0, 0, 0}, {IL_LDLOC_R8, 3, 0, 0}, {IL_MUL_R8, 0, 0, 0},
    {IL_ADD_R8, 0, 0, 0}, {IL_STLOC_R8, 4, 0, 0},
    // 24-iteration Murmur3 hash loop in IL: h = 0x7f4a7c15; for (i=0; i<24; i++) { ... }
    {IL_LDC_I4, 0, 0, 0x7f4a7c15}, {IL_STLOC_I4, 2, 0, 0},
    {IL_LDC_I4, 0, 0, 0}, {IL_STLOC_I4, 3, 0, 0},
    // loop start = pc 27:
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDLOC_I4, 0, 0, 0}, {IL_ADD_I4, 0, 0, 0},
    {IL_LDC_I4, 0, 0, int32_t(0xcc9e2d51u)}, {IL_MUL_I4, 0, 0, 0}, {IL_STLOC_I4, 4, 0, 0},
    {IL_LDLOC_I4, 4, 0, 0}, {IL_LDC_I4, 0, 0, 15}, {IL_SHL_I4, 0, 0, 0},
    {IL_LDLOC_I4, 4, 0, 0}, {IL_LDC_I4, 0, 0, 17}, {IL_USHR_I4, 0, 0, 0},
    {IL_OR_I4, 0, 0, 0}, {IL_LDC_I4, 0, 0, 0x1b873593}, {IL_MUL_I4, 0, 0, 0},
    {IL_LDLOC_I4, 2, 0, 0}, {IL_XOR_I4, 0, 0, 0}, {IL_STLOC_I4, 2, 0, 0},
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDC_I4, 0, 0, 13}, {IL_SHL_I4, 0, 0, 0},
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDC_I4, 0, 0, 19}, {IL_USHR_I4, 0, 0, 0},
    {IL_OR_I4, 0, 0, 0},
    // + h * 4 - 0x19ab949c (exact Murmur3 round matching probe_ballistics.ts mix32!)
    {IL_LDLOC_I4, 2, 0, 0}, {IL_LDC_I4, 0, 0, 4}, {IL_MUL_I4, 0, 0, 0}, {IL_ADD_I4, 0, 0, 0},
    {IL_LDC_I4, 0, 0, 0x19ab949c}, {IL_SUB_I4, 0, 0, 0},
    {IL_STLOC_I4, 2, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 1}, {IL_ADD_I4, 0, 0, 0}, {IL_STLOC_I4, 3, 0, 0},
    {IL_LDLOC_I4, 3, 0, 0}, {IL_LDC_I4, 0, 0, 27}, {IL_BLT_I4, 0, 0, 27},
    {IL_LDLOC_I4, 2, 0, 0}, {IL_CONV_R8_I4, 0, 0, 0}, {IL_LDLOC_R8, 4, 0, 0}, {IL_ADD_R8, 0, 0, 0},
    {IL_RET_R8, 0, 0, 0}
  };
  double acc = 0.0;
  for (int32_t i = 0; i < iterations; ++i) {
    acc += run_il_method(prog, int32_t(sizeof(prog)/sizeof(prog[0])), kr8, nullptr, i, 0, 0.65, 1.18, nullptr);
  }
  return acc;
}

// Workload 3 in in-test synthetic IL model: _process(delta) + staging write + synchronous host set_pos3d
double cs_il_bench_entity_ticks(int32_t ticks, double delta) {
  static const double kr8[] = {180.0, 0.5, 9.81};
  static const IlInst prog[] = {
    // this.x += speed * delta; this.y += 0.5 * delta; this.z -= 9.81 * delta; set_pos3d(handle=3, x, y, z)
    {IL_LDLOC_R8, 2, 0, 0}, {IL_LDC_R8, 0, 0, 0}, {IL_LDLOC_R8, 0, 0, 0}, {IL_MUL_R8, 0, 0, 0}, {IL_ADD_R8, 0, 0, 0}, {IL_STLOC_R8, 2, 0, 0},
    {IL_LDLOC_R8, 3, 0, 0}, {IL_LDC_R8, 0, 0, 1}, {IL_LDLOC_R8, 0, 0, 0}, {IL_MUL_R8, 0, 0, 0}, {IL_ADD_R8, 0, 0, 0}, {IL_STLOC_R8, 3, 0, 0},
    {IL_LDLOC_R8, 4, 0, 0}, {IL_LDC_R8, 0, 0, 2}, {IL_LDLOC_R8, 0, 0, 0}, {IL_MUL_R8, 0, 0, 0}, {IL_SUB_R8, 0, 0, 0}, {IL_STLOC_R8, 4, 0, 0},
    {IL_LDLOC_I4, 0, 0, 0}, {IL_LDLOC_R8, 2, 0, 0}, {IL_LDLOC_R8, 3, 0, 0}, {IL_LDLOC_R8, 4, 0, 0},
    {IL_PINVOKE_SET_POS3D, 0, 0, 0},
    {IL_RET_VOID, 0, 0, 0}
  };
  double fields[3] = {1.0, 2.0, 3.0};
  for (int32_t t = 0; t < ticks; ++t) {
    (void)run_il_method(prog, int32_t(sizeof(prog)/sizeof(prog[0])), kr8, nullptr, 3, 0, delta, 0.0, fields);
  }
  return fields[0] + fields[1] + fields[2];
}

}
`;

  const cppPath = path.join(tmpDir, "csharp_il_bench.cpp");
  const wasmPath = path.join(tmpDir, "csharp_il_bench.wasm");
  fs.writeFileSync(cppPath, cppCode, "utf8");

  const emsdkRoot = path.join(root, ".tools", "emsdk");
  const envScript = path.join(emsdkRoot, "emsdk_env.bat");
  const cmdRes = childProcess.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/q"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, EMSDK_QUIET: "1" },
    input: `@call "${envScript}" >nul\r\n@set\r\n@exit /b\r\n`,
  });
  const env = { ...process.env };
  for (const line of String(cmdRes.stdout || "").split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) env[line.slice(0, eq)] = line.slice(eq + 1);
  }
  const pyExe = env.EMSDK_PYTHON || path.join(emsdkRoot, "python", "3.13.3_64bit", "python.exe");
  const emppPy = path.join(emsdkRoot, "upstream", "emscripten", "em++.py");

  const buildRes = childProcess.spawnSync(
    pyExe,
    [
      "-E",
      emppPy,
      "-O3",
      "-std=c++20",
      "-fno-exceptions",
      "-fno-rtti",
      "-sSTANDALONE_WASM=1",
      "--no-entry",
      "-sALLOW_MEMORY_GROWTH=1",
      "-sEXPORTED_FUNCTIONS=['_cs_get_pos_table','_cs_alloc_f32','_cs_il_bench_bullets_2d','_cs_il_bench_ballistics_hash','_cs_il_bench_entity_ticks']",
      cppPath,
      "-o",
      wasmPath,
    ],
    { cwd: root, env, encoding: "utf8", windowsHide: true },
  );
  if (buildRes.status !== 0) {
    throw new Error(`Failed to compile synthetic IL reference benchmark WASM: ${buildRes.stderr || buildRes.stdout}`);
  }

  let instRef = null;
  const mod = new WebAssembly.Module(fs.readFileSync(wasmPath));
  const refImports = WebAssembly.Module.imports(mod);
  assert.ok(
    refImports.some((imp) => imp.module === "env" && imp.name === "jb_host_gd_set_pos3d" && imp.kind === "function"),
    "Synthetic IL reference WASM must import env.jb_host_gd_set_pos3d for synchronous write parity",
  );
  const inst = new WebAssembly.Instance(
    mod,
    createStandaloneWasmImports(() => (instRef ? instRef.exports.memory : null), hostBridge),
  );
  instRef = inst;
  if (typeof inst.exports._initialize === "function") inst.exports._initialize();
  return inst;
}

async function main() {
  const prebuiltWasm = path.join(root, "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm");
  const prebuiltBr = path.join(root, "tools/godottsx-hotupdate/bin/godottsx_hotupdate_vm.wasm.br");
  const vmArtifacts = fs.existsSync(prebuiltWasm) && fs.existsSync(prebuiltBr)
    ? {
        shippingWasmPath: prebuiltWasm,
        shippingBrotliPath: prebuiltBr,
        shippingSizeBytes: fs.statSync(prebuiltWasm).size,
        shippingBrotliBytes: fs.statSync(prebuiltBr).size,
      }
    : buildHotUpdateWasmArtifacts({ root });
  assert.ok(
    vmArtifacts.shippingBrotliBytes < 260 * 1024,
    `Shipping Dual-Tier WASM VM Brotli size must stay compact (<260 KiB), actual=${vmArtifacts.shippingBrotliBytes}`,
  );

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jb-hotupdate-dual-vm-test-"));
  try {
    // ========================================================================
    // PART 1: Zero-Intrusion Full-Logic Hot-_process (`v1.0.0` -> `v1.1.0`) + npm Ecosystem + Rollback
    // ========================================================================
    const projDir = path.join(tmpRoot, "game-proj");
    fs.mkdirSync(path.join(projDir, "scripts/ts"), { recursive: true });
    fs.mkdirSync(path.join(projDir, "node_modules/tiny-packet-codec"), { recursive: true });

    // Install a real CommonJS npm package in node_modules/
    fs.writeFileSync(
      path.join(projDir, "node_modules/tiny-packet-codec/package.json"),
      JSON.stringify({ name: "tiny-packet-codec", version: "1.0.0", main: "index.js" }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, "node_modules/tiny-packet-codec/index.js"),
      `"use strict";
exports.encodeBattleReport = function(hero, score, sigHex) {
  const payload = JSON.stringify({ h: hero, s: score, k: sigHex });
  let checksum = 5381;
  for (let i = 0; i < payload.length; i++) {
    checksum = (((checksum << 5) + checksum) ^ payload.charCodeAt(i)) >>> 0;
  }
  return { ver: 1, len: payload.length, crc: checksum.toString(16), raw: payload };
};
`,
      "utf8",
    );

    // Copy unmodified standard `probe_ballistics.ts` directly from demo project (+ outer loop driver matching C# bench 1:1)!
    const ballisticsSrc = fs.readFileSync(
      path.join(root, "godot-js-bridge-demo/scripts/ts/probe_ballistics.ts"),
      "utf8",
    );
    const ballisticsWithLoopDriver = `${ballisticsSrc}

export function runBallisticsAndHashLoop(iterations: int): number {
  let acc = 0.0;
  for (let i = 0; i < iterations; i++) {
    const ft = solveBallisticFlightTime(0.65);
    const vy = solveShotImpulseY(1.18, ft, 9.81);
    let h = 0x7f4a7c15;
    for (let r = 0; r < 27; r++) {
      h = mix32(h, i + r);
    }
    acc += vy + (h >>> 0);
  }
  return acc;
}
`;
    fs.writeFileSync(path.join(projDir, "scripts/ts/probe_ballistics.ts"), ballisticsWithLoopDriver, "utf8");

    // Bullet swarm physics module (zero special annotations — pure standard TypeScript!)
    fs.writeFileSync(
      path.join(projDir, "scripts/ts/bullet_swarm.ts"),
      `export function stepBullets2D(buf: Float32Array, count: number, dt: number): void {
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    buf[o] += buf[o + 2] * dt;
    buf[o + 1] += buf[o + 3] * dt;
  }
}

export function stepBulletsPureJsFallback(buf: Float32Array, count: number, dt: number): string {
  // Uses string return so it stays in QuickJS Tier 1 as baseline reference!
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    buf[o] += buf[o + 2] * dt;
    buf[o + 1] += buf[o + 3] * dt;
  }
  return "ok";
}
`,
      "utf8",
    );

    // v1.0.0 `@gdclass` Gameplay Controller (uses Vector3, npm package, async/await, and Godot Node3D transform!)
    fs.writeFileSync(
      path.join(projDir, "scripts/ts/BattleController.ts"),
      `import { GodotBehaviour, Vector3, gdclass, gdexport } from "godottsx/godot";
import { computeShotAwardPoints, signScoreboardState, solveBallisticFlightTime, solveShotImpulseX, solveShotImpulseY } from "./probe_ballistics";
const codec = require("tiny-packet-codec");

@gdclass({ name: "BattleController", base: "Node3D" })
export class BattleController extends GodotBehaviour {
  @gdexport("float")
  speed = 180;

  @gdexport("string")
  heroName = "StarterHero";

  posX = 1.0;
  posY = 2.0;
  posZ = 3.0;
  score = 0;

  _process(delta: number): void {
    this.posX += 180.0 * delta;
    this.posY += 0.5 * delta;
    this.posZ -= 9.81 * delta;
    __jb_gd_set_pos3d(this.__nodeHandle, this.posX, this.posY, this.posZ);
  }

  UpdateSlowJsRef(delta: number): string {
    this.posX += 180.0 * delta;
    this.posY += 0.5 * delta;
    this.posZ -= 9.81 * delta;
    __jb_gd_set_pos3d(this.__nodeHandle, this.posX, this.posY, this.posZ);
    return "js";
  }

  async settleMatchAsync(streak: number, shotIdx: number): Promise<object> {
    const award = await Promise.resolve(computeShotAwardPoints(streak, shotIdx, true));
    this.score += award;
    const sig = signScoreboardState(this.score, streak, shotIdx) >>> 0;
    const ft = solveBallisticFlightTime(0.65);
    const vx = solveShotImpulseX(2.74, ft, 0.65);
    const vy = solveShotImpulseY(1.18, ft, 9.81);
    const dir = new Vector3(vx, vy, 0).normalized();
    const packet = codec.encodeBattleReport(this.heroName, this.score, sig.toString(16));
    return { score: this.score, sig, dirX: +dir.x.toFixed(4), packet };
  }
}
`,
      "utf8",
    );

    const cliSummaryV1 = await runHotUpdateBuild(projDir, {
      version: "1.0.0",
      target: "minigame",
      silent: true,
    });
    assert.equal(cliSummaryV1.ok, true);
    assert.ok(cliSummaryV1.outputs.minigame.typedAcceleratedCount >= 7, "Expected >=7 functions/methods auto-promoted to Tier-2 TVM");
    assert.ok(
      cliSummaryV1.outputs.minigame.npmBundledModules.some((m) => m.includes("tiny-packet-codec")),
      "Expected npm package tiny-packet-codec automatically bundled into .jse",
    );

    const jseV1Bytes = fs.readFileSync(cliSummaryV1.outputs.minigame.jsePath);
    const keyHexText = fs.readFileSync(path.join(projDir, ".godottsx/windows-release.key"), "utf8").trim();
    const keyBytes = Buffer.from(keyHexText, "hex");
    assert.equal(keyBytes.length, 32);

    // Security audit: 0 plaintext symbols or secret salt inside .jse!
    for (const secretProbe of [
      "AOT_HOOP_KERNEL_9527_SIG",
      "solveBallisticFlightTime",
      "encodeBattleReport",
      "StarterHero",
    ]) {
      assert.equal(
        jseV1Bytes.indexOf(Buffer.from(secretProbe, "utf8")),
        -1,
        `.jse must contain zero plaintext trace of ${secretProbe}`,
      );
    }

    // Boot Dual-Tier WASM VM (simulating WeChat/Douyin base package) with shared zero-allocation host callback
    const shippingWasmBytes = fs.readFileSync(vmArtifacts.shippingWasmPath);
    const shippingModImports = WebAssembly.Module.imports(new WebAssembly.Module(shippingWasmBytes));
    assert.ok(
      shippingModImports.some((imp) => imp.module === "env" && imp.name === "jb_host_gd_set_pos3d" && imp.kind === "function"),
      "Shipping standalone hot-update VM WASM must import env.jb_host_gd_set_pos3d for synchronous write parity",
    );
    const workload3LastWrite = new Float32Array(4);
    let workload3Trace = null;
    let workload3HostCalls = 0;
    const workload3HostBridge = {
      onSetNodePosition3D(handle, x, y, z) {
        workload3LastWrite[0] = handle;
        workload3LastWrite[1] = x;
        workload3LastWrite[2] = y;
        workload3LastWrite[3] = z;
        if (workload3Trace !== null) {
          const base = workload3HostCalls * 4;
          workload3Trace[base] = handle;
          workload3Trace[base + 1] = x;
          workload3Trace[base + 2] = y;
          workload3Trace[base + 3] = z;
        }
        workload3HostCalls += 1;
      },
    };
    const vm = await MiniGameDualHotUpdateVm.instantiate({
      wasmSource: shippingWasmBytes,
      hostBridge: workload3HostBridge,
    });

    // Verify wrong key & tampered ciphertext are strictly rejected
    const wrongKey = Buffer.alloc(32, 0xaa);
    vm.setMasterKey(wrongKey);
    assert.throws(() => vm.loadJseBundle(jseV1Bytes), /E_JSE_HEADER_AUTH_FAILED/);

    vm.setMasterKey(keyBytes);
    const tampered = Buffer.from(jseV1Bytes);
    tampered[tampered.length - 5] ^= 0x01;
    assert.throws(() => vm.loadJseBundle(tampered), /E_JSE_AEAD_AUTH_FAILED/);

    // Load authentic v1.0.0 .jse
    const metaV1 = vm.loadJseBundle(jseV1Bytes);
    assert.ok(metaV1["res://scripts/ts/BattleController.ts"], "Metadata for BattleController must be decoded");

    const ctrlId = vm.instantiateClass("BattleController", 7, { heroName: "Jordan_V1" });
    vm.tickInstance(ctrlId, 0.016);
    const posView = vm.getNodePosition3DView(16);
    assert.ok(Math.abs(posView[7 * 3 + 0] - (1.0 + 180.0 * 0.016)) < 1e-4, "Node3D X position must update via Tier-2 GD_SET_POS3D");

    const matchV1 = vm.callInstanceMethod(ctrlId, "settleMatchAsync", [4, 7]);
    assert.equal(matchV1.score, 22);
    assert.equal(matchV1.packet.ver, 1);
    assert.ok(matchV1.packet.raw.includes("Jordan_V1"));

    // Verify exact bit-level parity of `signScoreboardState` between Node V8 and WASM Dual-Tier VM!
    const ts = require(path.join(root, "node_modules/typescript"));
    const nodeBallisticsMod = {};
    new Function("exports", ts.transpileModule(ballisticsSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(nodeBallisticsMod);
    const expectedSig = nodeBallisticsMod.signScoreboardState(22, 4, 7) >>> 0;
    assert.equal(matchV1.sig >>> 0, expectedSig, "Tier-2 Murmur3 signature must match Node V8 bit-for-bit!");

    // Now simulate Live Full-Business Hot-Update to `v1.1.0` (new `@gdclass` SeasonBoss + updated combat rules)
    // WITHOUT touching or recompiling `godottsx_hotupdate_vm.wasm`!
    fs.writeFileSync(
      path.join(projDir, "scripts/ts/SeasonBoss.ts"),
      `import { GodotBehaviour, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "SeasonBoss", base: "Node3D" })
export class SeasonBoss extends GodotBehaviour {
  @gdexport("int")
  bossHp = 5000;

  computeEnrageDamage(baseDmg: number, phase: number): number {
    let total = baseDmg;
    for (let i = 0; i < phase; i++) {
      total = total * 1.25 + 15;
    }
    return Math.round(total);
  }
}
`,
      "utf8",
    );

    const cliSummaryV2 = await runHotUpdateBuild(projDir, {
      version: "1.1.0",
      target: "minigame",
      silent: true,
    });
    const jseV2Bytes = fs.readFileSync(cliSummaryV2.outputs.minigame.jsePath);

    // Exercise `dist/js-core/hot-update.js` HotUpdateManager A/B slot + crash rollback!
    const hotUpdateSdk = await import(
      new URL("../dist/js-core/hot-update.js", `file://${__filename.replace(/\\/g, "/")}`).href
    );
    const mgr = new hotUpdateSdk.HotUpdateManager();
    const updRes1 = await mgr.checkAndUpdate({
      manifest: { version: "1.0.0", jseUrl: "cdn://v1.0.0.jse", jseBytes: jseV1Bytes.length },
      fetchBytes: async () => new Uint8Array(jseV1Bytes),
    });
    assert.equal(updRes1.activeSlot, "slot_a");
    mgr.markBootHealthy();

    const updRes2 = await mgr.checkAndUpdate({
      manifest: { version: "1.1.0", jseUrl: "cdn://v1.1.0.jse", jseBytes: jseV2Bytes.length, entryScene: "res://scenes/boss_raid.tscn" },
      fetchBytes: async () => new Uint8Array(jseV2Bytes),
    });
    assert.equal(updRes2.updated, true);
    assert.equal(updRes2.activeSlot, "slot_b");
    assert.equal(updRes2.entryScene, "res://scenes/boss_raid.tscn");

    // Hot-swap `v1.1.0` .jse into the exact same live WASM VM!
    const metaV2 = vm.loadJseBundle(jseV2Bytes);
    assert.ok(metaV2["res://scripts/ts/SeasonBoss.ts"], "Newly hot-updated SeasonBoss @gdclass metadata must be live!");
    const bossId = vm.instantiateClass("SeasonBoss", 12, { bossHp: 9999 });
    const bossDmg = vm.callInstanceMethod(bossId, "computeEnrageDamage", [100, 3]);
    assert.equal(bossDmg, 253); // round(((100*1.25+15)*1.25+15)*1.25+15) = round(252.5) = 253

    // Simulate 2 consecutive boot crashes on `slot_b` -> verify automatic anti-brick rollback to `slot_a`!
    mgr.beginBootAttempt(); // crash #1 (failCount -> 1)
    mgr.beginBootAttempt(); // crash #2 (failCount -> 2)
    const rolledState = mgr.beginBootAttempt(); // threshold reached -> auto-rollback to slot_a!
    assert.equal(rolledState.activeSlot, "slot_a", "Must auto-rollback to previous healthy slot_a after 2 boot crashes!");

    // ========================================================================
    // PART 2: Head-to-Head WASM Performance Benchmark
    //   1. Pure QuickJS-ng WASM Bytecode (Dynamic JS VM baseline)
    //   2. C# Static-Typed MSIL Interpreter in WASM (same Emscripten -O3 compiler!)
    //   3. GodotTSX Dual-Tier Hot-Update WASM VM (Typed-TS Register + Superinstructions + WASM SIMD)
    // ========================================================================
    const csWasm = buildCSharpIlInterpreterReferenceWasm(tmpRoot, workload3HostBridge);

    const mgManifestV2 = JSON.parse(
      fs.readFileSync(cliSummaryV2.outputs.minigame.manifestPath, "utf8"),
    );
    const accelSymbols = mgManifestV2.typedAcceleratedSymbols;
    const stepBulletsSlot = accelSymbols.find((s) => s.symbol === "stepBullets2D").slotId;
    const benchLoopSlot = accelSymbols.find((s) => s.symbol === "runBallisticsAndHashLoop").slotId;

    // --- Benchmark 1: 2,000 Bullets 2D Kinematics × 400 Frames (800,000 entity updates) ---
    const bulletCount = 2000;
    const bulletFrames = 400;
    const wasmBulletPtr = vm.exports.jb_hu_alloc(bulletCount * 16);
    const csBulletPtr = csWasm.exports.cs_alloc_f32(bulletCount * 4);
    new Float32Array(vm.exports.memory.buffer, wasmBulletPtr, bulletCount * 4).fill(1.25);
    new Float32Array(csWasm.exports.memory.buffer, csBulletPtr, bulletCount * 4).fill(1.25);

    // Warmup
    for (let w = 0; w < 10; w++) {
      vm.exports.jb_hu_call_tvm_buf_step(stepBulletsSlot, wasmBulletPtr, bulletCount * 16, bulletCount, 0.016, 0);
    }
    csWasm.exports.cs_il_bench_bullets_2d(csBulletPtr, bulletCount, 0.016, 10);

    const tCsBullets0 = performance.now();
    csWasm.exports.cs_il_bench_bullets_2d(csBulletPtr, bulletCount, 0.016, bulletFrames);
    const csBulletsMs = performance.now() - tCsBullets0;

    const tJbBullets0 = performance.now();
    for (let f = 0; f < bulletFrames; f++) {
      vm.exports.jb_hu_call_tvm_buf_step(stepBulletsSlot, wasmBulletPtr, bulletCount * 16, bulletCount, 0.016, 0);
    }
    const jbBulletsMs = performance.now() - tJbBullets0;
    vm.exports.jb_hu_free(wasmBulletPtr);

    // --- Benchmark 2: 3D Ballistics + 27-Round Murmur3 Anti-Cheat Hash × 40,000 Iterations ---
    // Exact 1:1 apples-to-apples: BOTH execute the 40,000 loop inside their WASM bytecode interpreters!
    const hashIters = 40000;
    csWasm.exports.cs_il_bench_ballistics_hash(500);
    vm.exports.jb_hu_call_tvm_f64(benchLoopSlot, 500, 0, 0, 0, 1);

    const tCsHash0 = performance.now();
    const csHashSink = csWasm.exports.cs_il_bench_ballistics_hash(hashIters);
    const csHashMs = performance.now() - tCsHash0;

    const tJbHash0 = performance.now();
    const jbHashSink = vm.exports.jb_hu_call_tvm_f64(benchLoopSlot, hashIters, 0, 0, 0, 1);
    const jbHashMs = performance.now() - tJbHash0;

    // Also measure QuickJS pure JS bytecode on 4,000 iterations (scaled ×10)
    const qjsSampleIters = 4000;
    const tQjsHash0 = performance.now();
    for (let i = 0; i < qjsSampleIters; i++) {
      vm.callModuleExport("scripts/ts/probe_ballistics.js", "signScoreboardState", [i, 4, 7]);
    }
    const qjsHashEstimatedMs = (performance.now() - tQjsHash0) * (hashIters / qjsSampleIters);

    // --- Benchmark 3: `@gdclass` Entity `_process(delta)` + Synchronous `Node3D.set_Position` × 80,000 Ticks ---
    // Exact 1:1 equal-work parity against in-test synthetic IL model:
    //   - Same arithmetic (x+=180*dt, y+=0.5*dt, z-=9.81*dt), same delta=0.016, initial (1,2,3), handle=3, 80,000 ticks
    //   - Both write float32 staging table AND synchronously invoke env.jb_host_gd_set_pos3d(i32,f32,f32,f32)
    //     through the exact same createStandaloneWasmImports adapter and zero-allocation host callback
    //   - Step 1 (non-timed): verify all 80,000 ordered writes (handle + float32 xyz), return codes, and final staging
    //   - Step 2 (separate warmup): 1 equal-length 80,000-tick warmup per side on independent throwaway state
    //   - Step 3 (timed): fixed 8 independent alternating pairs (even=ref-first, odd=dualvm-first), full 8-round medians
    const entityTicks = 80000;
    const entityDelta = 0.016;
    const entityHandle = 3;
    const entityRounds = 8;

    const expectedEntityWrites = new Float32Array(4 * entityTicks);
    let expX = 1.0;
    let expY = 2.0;
    let expZ = 3.0;
    for (let i = 0; i < entityTicks; i++) {
      expX += 180.0 * entityDelta;
      expY += 0.5 * entityDelta;
      expZ -= 9.81 * entityDelta;
      const off = i * 4;
      expectedEntityWrites[off] = entityHandle;
      expectedEntityWrites[off + 1] = expX;
      expectedEntityWrites[off + 2] = expY;
      expectedEntityWrites[off + 3] = expZ;
    }
    const expectedEntitySum = expX + expY + expZ;
    const expectedEntityLast4 = expectedEntityWrites.slice(-4);
    const expectedEntityLast3 = expectedEntityWrites.slice(-3);

    const getRefStagingView = () =>
      new Float32Array(csWasm.exports.memory.buffer, csWasm.exports.cs_get_pos_table(), (entityHandle + 1) * 3);

    const runWorkload3Once = (side, captureTrace) => {
      const roundEntityId = side === "dualvm" ? vm.instantiateClass("BattleController", entityHandle, {}) : -1;
      const stagingBefore = side === "ref" ? getRefStagingView() : vm.getNodePosition3DView(entityHandle + 1);
      stagingBefore[entityHandle * 3 + 0] = 0;
      stagingBefore[entityHandle * 3 + 1] = 0;
      stagingBefore[entityHandle * 3 + 2] = 0;

      workload3HostCalls = 0;
      workload3LastWrite.fill(0);
      workload3Trace = captureTrace ? new Float32Array(4 * entityTicks) : null;

      const t0 = performance.now();
      const ret =
        side === "ref"
          ? csWasm.exports.cs_il_bench_entity_ticks(entityTicks, entityDelta)
          : vm.exports.jb_hu_tick_instance_n(roundEntityId, entityDelta, entityTicks);
      const elapsedMs = performance.now() - t0;

      const trace = workload3Trace;
      workload3Trace = null;

      if (side === "dualvm") {
        assert.strictEqual(ret, 0, `Dual-VM jb_hu_tick_instance_n must return 0, got ${ret}`);
      } else {
        assert.strictEqual(ret, expectedEntitySum, `Synthetic IL reference sum mismatch: ${ret} vs ${expectedEntitySum}`);
      }
      assert.strictEqual(
        workload3HostCalls,
        entityTicks,
        `${side}: expected exactly ${entityTicks} synchronous host writes, got ${workload3HostCalls}`,
      );
      assert.deepStrictEqual(
        workload3LastWrite,
        expectedEntityLast4,
        `${side}: final host callback (handle, x, y, z) mismatch`,
      );
      const stagingAfter = side === "ref" ? getRefStagingView() : vm.getNodePosition3DView(entityHandle + 1);
      const finalPos3 = stagingAfter.slice(entityHandle * 3, entityHandle * 3 + 3);
      assert.deepStrictEqual(
        finalPos3,
        expectedEntityLast3,
        `${side}: final staging table float32 position mismatch`,
      );
      if (trace !== null) {
        assert.deepStrictEqual(
          trace,
          expectedEntityWrites,
          `${side}: per-tick 80,000-write (handle, x, y, z) sequence mismatch`,
        );
      }
      return { elapsedMs, finalPos3 };
    };

    // Phase 1 (non-timed): exhaustive 80,000-write sequence & final staging verification on both sides
    const verifyRefW3 = runWorkload3Once("ref", true);
    const verifyDualW3 = runWorkload3Once("dualvm", true);
    assert.deepStrictEqual(
      verifyDualW3.finalPos3,
      verifyRefW3.finalPos3,
      "Dual-VM and synthetic IL reference must end with identical float32 staging coordinates",
    );

    // Phase 2 (separate warmup): equal-length 80,000-tick warmup per side; state is discarded before timed rounds
    runWorkload3Once("ref", false);
    runWorkload3Once("dualvm", false);

    // Phase 3 (fixed 8 independent alternating pairs, no retries or cherry-picking)
    const csEntitySamples = [];
    const jbEntitySamples = [];
    for (let round = 0; round < entityRounds; round++) {
      if (round % 2 === 0) {
        csEntitySamples.push(runWorkload3Once("ref", false).elapsedMs);
        jbEntitySamples.push(runWorkload3Once("dualvm", false).elapsedMs);
      } else {
        jbEntitySamples.push(runWorkload3Once("dualvm", false).elapsedMs);
        csEntitySamples.push(runWorkload3Once("ref", false).elapsedMs);
      }
    }
    const medianOf = (arr) => {
      const sorted = arr.slice().sort((a, b) => a - b);
      const mid = sorted.length >> 1;
      return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    };
    const csEntityMs = medianOf(csEntitySamples);
    const jbEntityMs = medianOf(jbEntitySamples);
    const pairedEntityRatios = csEntitySamples.map((c, i) => +(c / jbEntitySamples[i]).toFixed(4));
    const pairedEntityRatioMedian = +medianOf(pairedEntityRatios).toFixed(4);
    const dualVmWinsOf8 = csEntitySamples.filter((c, i) => jbEntitySamples[i] < c).length;
    const csSorted = csEntitySamples.slice().sort((a, b) => a - b);
    const jbSorted = jbEntitySamples.slice().sort((a, b) => a - b);

    // Phase 4 (separate slow-path QuickJS estimate on independent instance & handle; informational only, not primary gate)
    const qjsEntitySample = 8000;
    const qjsBenchEntityId = vm.instantiateClass("BattleController", 4, {});
    workload3HostCalls = 0;
    workload3Trace = null;
    const tQjsEntity0 = performance.now();
    for (let t = 0; t < qjsEntitySample; t++) {
      vm.callInstanceMethod(qjsBenchEntityId, "UpdateSlowJsRef", [entityDelta]);
    }
    const qjsEntityEstimatedMs = (performance.now() - tQjsEntity0) * (entityTicks / qjsEntitySample);
    assert.strictEqual(
      workload3HostCalls,
      qjsEntitySample,
      `QuickJS slow-path estimate expected ${qjsEntitySample} host writes, got ${workload3HostCalls}`,
    );

    assert.ok(
      Math.abs(csHashSink - jbHashSink) / Math.max(1, Math.abs(jbHashSink)) < 1e-9,
      `Synthetic IL reference (${csHashSink}) and GodotTSX Dual-VM (${jbHashSink}) must compute identical numerical output!`,
    );

    const benchReport = {
      vmFootprint: {
        rawWasmKiB: +(vmArtifacts.shippingSizeBytes / 1024).toFixed(2),
        brotliWasmKiB: +(vmArtifacts.shippingBrotliBytes / 1024).toFixed(2),
      },
      workload1_2000Bullets_400Frames: {
        csharpIlWasmMs: +csBulletsMs.toFixed(2),
        godottsxDualVmMs: +jbBulletsMs.toFixed(2),
        speedupVsCSharpIl: `${(csBulletsMs / jbBulletsMs).toFixed(2)}x`,
      },
      workload2_BallisticsAndMurmurHash_40k: {
        plainQuickJsWasmMs: +qjsHashEstimatedMs.toFixed(2),
        csharpIlWasmMs: +csHashMs.toFixed(2),
        godottsxDualVmMs: +jbHashMs.toFixed(2),
        speedupVsPlainQuickJs: `${(qjsHashEstimatedMs / jbHashMs).toFixed(2)}x`,
        speedupVsCSharpIl: `${(csHashMs / jbHashMs).toFixed(2)}x`,
      },
      workload3_GdClassEntityUpdateAndSetPos3D_80k: {
        methodology: "sync-host-write-parity-8x-alternating-median",
        referenceModelNote: "in-test-synthetic-il-model-not-real-runtime",
        ticksPerRound: entityTicks,
        delta: entityDelta,
        nodeHandle: entityHandle,
        initialPos: [1, 2, 3],
        rounds: entityRounds,
        alternatingOrder: "even=ref-first,odd=dualvm-first",
        verifiedAll80kWritesBeforeTiming: true,
        plainQuickJsEstimateOnly: true,
        plainQuickJsSampleTicks: qjsEntitySample,
        plainQuickJsWasmMs: +qjsEntityEstimatedMs.toFixed(2),
        csharpIlWasmMs: +csEntityMs.toFixed(4),
        godottsxDualVmMs: +jbEntityMs.toFixed(4),
        speedupVsPlainQuickJs: `${(qjsEntityEstimatedMs / jbEntityMs).toFixed(2)}x`,
        speedupVsCSharpIl: `${(csEntityMs / jbEntityMs).toFixed(4)}x`,
        refSamplesMs: csEntitySamples.map((v) => +v.toFixed(4)),
        dualVmSamplesMs: jbEntitySamples.map((v) => +v.toFixed(4)),
        pairedRatios: pairedEntityRatios,
        pairedRatioMedian: pairedEntityRatioMedian,
        refMinMaxMs: [+csSorted[0].toFixed(4), +csSorted[csSorted.length - 1].toFixed(4)],
        dualVmMinMaxMs: [+jbSorted[0].toFixed(4), +jbSorted[jbSorted.length - 1].toFixed(4)],
        dualVmWinsOf8,
      },
      timingComparisons: {
        reportOnly: true,
        workload1_2000Bullets_400Frames: {
          dualVmFasterThanRef: jbBulletsMs < csBulletsMs,
          godottsxDualVmMs: +jbBulletsMs.toFixed(2),
          csharpIlWasmMs: +csBulletsMs.toFixed(2),
          speedupVsCSharpIl: `${(csBulletsMs / jbBulletsMs).toFixed(2)}x`,
        },
        workload2_BallisticsAndMurmurHash_40k: {
          dualVmFasterThanRef: jbHashMs < csHashMs,
          godottsxDualVmMs: +jbHashMs.toFixed(2),
          csharpIlWasmMs: +csHashMs.toFixed(2),
          speedupVsCSharpIl: `${(csHashMs / jbHashMs).toFixed(2)}x`,
        },
        workload3_GdClassEntityUpdateAndSetPos3D_80k: {
          dualVmFasterThanRef: jbEntityMs < csEntityMs,
          godottsxDualVmMs: +jbEntityMs.toFixed(4),
          csharpIlWasmMs: +csEntityMs.toFixed(4),
          speedupVsCSharpIl: `${(csEntityMs / jbEntityMs).toFixed(4)}x`,
        },
      },
    };

    console.log(JSON.stringify(benchReport, null, 2));
    console.log(
      `[hotupdate-dual-vm] timing comparisons (report-only): ` +
        `bullets=${jbBulletsMs.toFixed(2)}ms vs ${csBulletsMs.toFixed(2)}ms (${jbBulletsMs < csBulletsMs ? "faster" : "slower"}), ` +
        `hash=${jbHashMs.toFixed(2)}ms vs ${csHashMs.toFixed(2)}ms (${jbHashMs < csHashMs ? "faster" : "slower"}), ` +
        `entity80k=${jbEntityMs.toFixed(4)}ms vs ${csEntityMs.toFixed(4)}ms (${jbEntityMs < csEntityMs ? "faster" : "slower"})`,
    );

    // ========================================================================
    // PART 3: Verify All 4 Next-Gen Optimizations (P0 + P1 + P2)
    // ========================================================================

    // --- [P0-2] `@fast` Hard Contract Gate & Hotspot Cliff Radar ---
    assert.throws(
      () =>
        compileProjectTypedTsBytecode({
          repoRoot: root,
          tsFiles: [
            {
              relPath: "scripts/ts/BadFastUnit.ts",
              sourceText: `import { GodotBehaviour, gdclass, fast } from "godottsx/godot";
@gdclass("BadFastUnit")
export class BadFastUnit extends GodotBehaviour {
  @fast
  _process(dt: number): void {
    const dyn: any = {};
    const leak = dyn["dynamicKey"];
  }
}`,
            },
          ],
        }),
      (err) => {
        assert.equal(err instanceof FastContractViolationError, true);
        assert.equal(err.code, "E_FAST_CONTRACT_VIOLATION");
        assert.match(err.message, /BadFastUnit\.ts:6:/);
        assert.match(err.message, /BadFastUnit\._process/);
        return true;
      },
      "Expected @fast decorator on method with dynamic object allocation/lookup to fail at compile time!",
    );

    // Undecorated `Update` with dynamic syntax safely falls back to QuickJS AND populates `fallbackWarnings`!
    const radarRes = compileProjectTypedTsBytecode({
      repoRoot: root,
      tsFiles: [
        {
          relPath: "scripts/ts/MixedRadar.ts",
          sourceText: `import { GodotBehaviour, gdclass } from "godottsx/godot";
@gdclass("SlowFallbackUnit")
export class SlowFallbackUnit extends GodotBehaviour {
  _process(dt: number): void {
    const bag: any = {};
    void bag;
  }
}
@gdclass("CleanFastUnit")
export class CleanFastUnit extends GodotBehaviour {
  x = 0;
  _process(dt: number): void {
    this.x += 10 * dt;
  }
}`,
        },
      ],
    });
    assert.equal(radarRes.hotspotDiagnostics.fallbackWarnings.length, 1);
    assert.equal(radarRes.hotspotDiagnostics.fallbackWarnings[0].symbol, "SlowFallbackUnit._process");
    assert.equal(radarRes.hotspotDiagnostics.fallbackWarnings[0].line, 5);
    assert.equal(radarRes.hotspotDiagnostics.acceleratedHotspots.length, 1);
    assert.equal(radarRes.hotspotDiagnostics.acceleratedHotspots[0].symbol, "CleanFastUnit._process");

    // --- [P1] StructView Zero-Copy + Cross-Object `Monster[]` + `enum`/`switch` + Multi-Level Inheritance ---
    fs.writeFileSync(
      path.join(projDir, "scripts/ts/RaidHierarchy.ts"),
      `import { GodotBehaviour, gdclass, gdexport, fast, defineStruct, assertFast } from "godottsx/godot";

export enum CombatPhase {
  Warmup = 1,
  Frenzy = 2,
  Execute = 4,
}

export const ProjectileStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
  team: "u8",
});

/** @fast */
export function stepProjectilesStruct(view: StructArrayView<typeof ProjectileStruct>, count: int, dt: number): number {
  const c = view.cursor();
  const n: int = count > 0 ? count : view.length;
  let activeCount: int = 0;
  for (let i = 0; i < n; i++) {
    c.bind(i);
    if (c.hp > 0) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.hp = (c.hp - 1) | 0;
      activeCount = (activeCount + 1) | 0;
    }
  }
  return activeCount;
}

@gdclass("BaseCombatUnit")
export class BaseCombatUnit extends GodotBehaviour {
  @gdexport("float")
  hp = 200;
  @gdexport("float")
  armor = 15;
  @gdexport("float")
  x = 0;
  @gdexport("float")
  vx = 5;

  registerUnitSlot(slot: number): void {
    const g = globalThis as any;
    if (!g.__jb_units) g.__jb_units = {};
    g.__jb_units[slot] = this;
  }

  computeMitigated(rawDmg: number, mult: number): number {
    return Math.max(1, rawDmg * mult - this.armor * 0.5);
  }
}

@gdclass("RaidMonster")
export class RaidMonster extends BaseCombatUnit {
  @gdexport("float")
  rage = 0;
}

@gdclass("RaidBoss")
export class RaidBoss extends BaseCombatUnit {
  @gdexport("float")
  baseAtk = 40;

  @fast
  cleaveWave(monsters: RaidMonster[], phase: CombatPhase, dt: number): number {
    let mult = 1.0;
    switch (phase) {
      case CombatPhase.Warmup:
        mult = 1.0;
        break;
      case CombatPhase.Frenzy:
        mult = 1.5;
        break;
      case CombatPhase.Execute:
        mult = 2.5;
        break;
    }
    const hitDmg = this.computeMitigated(this.baseAtk, mult);
    let survivors: int = 0;
    for (let i = 0; i < monsters.length; i++) {
      const m = monsters[i];
      m.x += m.vx * dt;
      m.hp = Math.max(0, m.hp - hitDmg);
      if (m.hp > 0) {
        survivors = (survivors + 1) | 0;
      }
    }
    return survivors;
  }

  @fast
  validateBossIntegrity(stamina: number): number {
    assertFast(stamina >= 0, 9527);
    return stamina * 2;
  }

  executeRaidTurn(): object {
    const g = globalThis as any;
    const m1: RaidMonster = g.__jb_units[1];
    const m2: RaidMonster = g.__jb_units[2];
    const survivors = this.cleaveWave([m1, m2], CombatPhase.Frenzy, 0.5);
    const projView = ProjectileStruct.allocate(4);
    for (let i = 0; i < 4; i++) {
      projView.setField(i, "x", 10);
      projView.setField(i, "vx", 20);
      projView.setField(i, "hp", i === 3 ? 0 : 5);
    }
    const activeProj = stepProjectilesStruct(projView, 4, 0.25);
    return {
      survivors,
      m1Hp: m1.hp,
      m1X: m1.x,
      m2Hp: m2.hp,
      m2X: m2.x,
      activeProj,
      proj0X: projView.getField(0, "x"),
      proj0Hp: projView.getField(0, "hp"),
    };
  }
}
`,
      "utf8",
    );

    const cliSummaryV3 = await runHotUpdateBuild(projDir, {
      version: "1.2.0",
      target: "minigame",
      silent: true,
    });
    assert.equal(cliSummaryV3.ok, true);
    assert.ok(fs.existsSync(cliSummaryV3.outputs.minigame.vendorJsePath), "Expected vendor.jse emitted");
    assert.ok(fs.existsSync(cliSummaryV3.outputs.minigame.logicJsePath), "Expected logic.jse emitted");
    assert.ok(fs.existsSync(cliSummaryV3.outputs.minigame.symPath), "Expected offline .jse.sym.json emitted");

    // --- [P2-1] Verify `vendor.jse` + `logic.jse` Split Incremental Caching (0 vendor bytes redownloaded!) ---
    assert.equal(
      cliSummaryV2.outputs.minigame.vendorContentId,
      cliSummaryV3.outputs.minigame.vendorContentId,
      "Unchanged node_modules across v1.1.0 -> v1.2.0 must produce identical deterministic vendorContentId!",
    );
    const vendorBytesV2 = fs.readFileSync(cliSummaryV2.outputs.minigame.vendorJsePath);
    const logicBytesV2 = fs.readFileSync(cliSummaryV2.outputs.minigame.logicJsePath);
    const logicBytesV3 = fs.readFileSync(cliSummaryV3.outputs.minigame.logicJsePath);

    let vendorFetchCalls = 0;
    const splitMgr = new hotUpdateSdk.HotUpdateManager();
    const splitUpd1 = await splitMgr.checkAndUpdate({
      manifest: {
        version: "1.1.0",
        vendorUrl: "cdn://vendor.jse",
        vendorContentId: cliSummaryV2.outputs.minigame.vendorContentId,
        vendorBytes: vendorBytesV2.length,
        logicUrl: "cdn://v1.1.0.logic.jse",
        logicBytes: logicBytesV2.length,
      },
      fetchBytes: async (url) => {
        if (url.includes("vendor")) {
          vendorFetchCalls += 1;
          return new Uint8Array(vendorBytesV2);
        }
        return new Uint8Array(logicBytesV2);
      },
    });
    assert.equal(splitUpd1.skippedCachedVendor, false);
    assert.equal(vendorFetchCalls, 1);

    const splitUpd2 = await splitMgr.checkAndUpdate({
      manifest: {
        version: "1.2.0",
        vendorUrl: "cdn://vendor.jse",
        vendorContentId: cliSummaryV3.outputs.minigame.vendorContentId,
        vendorBytes: vendorBytesV2.length,
        logicUrl: "cdn://v1.2.0.logic.jse",
        logicBytes: logicBytesV3.length,
      },
      fetchBytes: async (url) => {
        if (url.includes("vendor")) {
          vendorFetchCalls += 1;
          return new Uint8Array(vendorBytesV2);
        }
        return new Uint8Array(logicBytesV3);
      },
    });
    assert.equal(splitUpd2.skippedCachedVendor, true, "v1.2.0 must skip cached vendor.jse download!");
    assert.equal(vendorFetchCalls, 1, "vendor.jse must NOT be downloaded a second time!");
    assert.equal(splitUpd2.downloadedPayloadBytes, logicBytesV3.length, "Only logic.jse bytes should be downloaded!");

    // Boot v1.2.0 using Split `vendor.jse` + `logic.jse` inside the live WASM VM!
    vm.loadVendorJseBundle(vendorBytesV2);
    vm.loadJseBundle(logicBytesV3);

    // Verify npm `tiny-packet-codec` from cached `vendor.jse` STILL works with `logic.jse`!
    const ctrlSplitId = vm.instantiateClass("BattleController", 5, { heroName: "SplitVendorHero" });
    const splitMatch = vm.callInstanceMethod(ctrlSplitId, "settleMatchAsync", [2, 3]);
    assert.ok(splitMatch.packet.raw.includes("SplitVendorHero"), "Vendor npm module must resolve seamlessly from cached vendor.jse!");

    // Instantiate RaidBoss & RaidMonsters and verify P1 cross-instance + StructView + enum + inheritance!
    const rBossId = vm.instantiateClass("RaidBoss", 20, { baseAtk: 40, armor: 10 });
    const m1Id = vm.instantiateClass("RaidMonster", 21, { hp: 100, vx: 12, x: 0 });
    const m2Id = vm.instantiateClass("RaidMonster", 22, { hp: 40, vx: 8, x: 0 });
    vm.callInstanceMethod(m1Id, "registerUnitSlot", [1]);
    vm.callInstanceMethod(m2Id, "registerUnitSlot", [2]);

    const raidTurn = vm.callInstanceMethod(rBossId, "executeRaidTurn", []);
    // hitDmg = max(1, 40 * 1.5 - 10 * 0.5) = 55
    // m1: hp 100 -> 45, x 0 -> 6; m2: hp 40 -> 0, x 0 -> 4; survivors = 1
    assert.equal(raidTurn.survivors, 1, "Expected 1 surviving RaidMonster after Frenzy cleave!");
    assert.equal(raidTurn.m1Hp, 45, "Expected m1.hp synced to 45 via cross-instance fast_fields!");
    assert.equal(raidTurn.m1X, 6, "Expected m1.x advanced to 6 via fused OBJ_FMA_F64!");
    assert.equal(raidTurn.m2Hp, 0, "Expected m2.hp clamped to 0!");
    assert.equal(raidTurn.m2X, 4, "Expected m2.x advanced to 4!");
    assert.equal(raidTurn.activeProj, 3, "Expected 3 active projectiles in StructView!");
    assert.ok(Math.abs(raidTurn.proj0X - 15.0) < 1e-5, "Expected StructView f32 x = 15.0 via JS->Tier2 trampoline!");
    assert.equal(raidTurn.proj0Hp, 4, "Expected StructView i32 hp = 4 via JS->Tier2 trampoline!");

    const projSdk = await import(new URL("../dist/js-core/index.js", `file://${__filename.replace(/\\/g, "/")}`).href);
    const hostProjStruct = projSdk.defineStruct({
      x: "f32",
      y: "f32",
      vx: "f32",
      vy: "f32",
      hp: "i32",
      team: "u8",
    });
    assert.equal(hostProjStruct.byteStride, 24);

    // Direct C++ Tier-2 call on StructView linear buffer inside WASM!
    const mgManifestV3 = JSON.parse(fs.readFileSync(cliSummaryV3.outputs.minigame.manifestPath, "utf8"));
    const stepProjSlot = mgManifestV3.typedAcceleratedSymbols.find((s) => s.symbol === "stepProjectilesStruct").slotId;
    const cleaveSlot = mgManifestV3.typedAcceleratedSymbols.find((s) => s.symbol === "RaidBoss.cleaveWave").slotId;
    assert.ok(stepProjSlot >= 0 && cleaveSlot >= 0, "Expected both stepProjectilesStruct and RaidBoss.cleaveWave in Tier-2!");

    const projCount = 4;
    const wasmProjPtr = vm.exports.jb_hu_alloc(projCount * hostProjStruct.byteStride);
    const wasmProjView = hostProjStruct.over(
      new Uint8Array(vm.exports.memory.buffer, wasmProjPtr, projCount * hostProjStruct.byteStride),
      projCount,
    );
    for (let i = 0; i < projCount; i++) {
      wasmProjView.setField(i, "x", 10);
      wasmProjView.setField(i, "vx", 20);
      wasmProjView.setField(i, "hp", i === 3 ? 0 : 5);
    }
    const stepRc = vm.exports.jb_hu_call_tvm_buf_step(
      stepProjSlot,
      wasmProjPtr,
      projCount * hostProjStruct.byteStride,
      projCount,
      0.25,
      0,
    );
    assert.equal(stepRc, 0);
    assert.ok(Math.abs(wasmProjView.getField(0, "x") - 15.0) < 1e-5, "StructView f32 x must advance 10 + 20*0.25 = 15 in Tier-2!");
    assert.equal(wasmProjView.getField(0, "hp"), 4, "StructView i32 hp must decrement 5 -> 4 in Tier-2!");
    assert.equal(wasmProjView.getField(3, "x"), 10, "Dead projectile (hp=0) must not move!");
    vm.exports.jb_hu_free(wasmProjPtr);

    // --- [P2-2] Verify `.jse.sym.json` Offline Crash Symbolication (`JB_TVM_TRAP` -> exact `.ts:line:col`) ---
    assert.equal(
      logicBytesV3.indexOf(Buffer.from("RaidHierarchy.ts", "utf8")),
      -1,
      "Client logic.jse must NOT leak source file symbol map!",
    );
    let caughtTrapErr = "";
    try {
      vm.callInstanceMethod(rBossId, "validateBossIntegrity", [-5]);
    } catch (trapErr) {
      caughtTrapErr = String(trapErr && trapErr.message ? trapErr.message : trapErr);
    }
    assert.match(caughtTrapErr, /JB_TVM_TRAP:fn=\d+:pc=\d+:op=169:code=9527/);
    const symResult = symbolicateHotUpdateCrash({
      symMapOrPath: cliSummaryV3.outputs.minigame.symPath,
      crashText: caughtTrapErr,
    });
    assert.equal(symResult.ok, true);
    assert.equal(symResult.frames.length, 1);
    assert.equal(symResult.frames[0].matched, true);
    assert.equal(symResult.frames[0].file, "scripts/ts/RaidHierarchy.ts");
    assert.equal(symResult.frames[0].symbol, "RaidBoss.validateBossIntegrity");
    assert.equal(symResult.frames[0].trapCode, 9527);
    assert.match(symResult.frames[0].snippet, /assertFast/);

    // --- [P0-1] Verify Co-Linear Memory Unification inside `godottsx_runtime.wasm` (Single Shared Heap!) ---
    const sideWasmPath = path.join(
      root,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
    );
    const sideWasmBytes = fs.readFileSync(sideWasmPath);
    const godotSharedMemory = new WebAssembly.Memory({ initial: 128 }); // Single unified Godot WASM heap!
    const { instance: sideInst } = instantiateSideModuleForCoLinearTest(sideWasmBytes, godotSharedMemory);
    const coKernel = new MiniGameCoLinearHotUpdateKernel(sideInst.exports, godotSharedMemory);

    const coCompiled = compileProjectMinigameHotUpdateJse({
      repoRoot: root,
      projectDir: projDir,
      masterKey32: keyBytes,
      version: "1.2.0",
    });
    const loadedFnCount = coKernel.loadRawTvmBytecode(coCompiled.tvmBinary);
    assert.ok(loadedFnCount >= 9, `Expected >=9 TVM functions loaded into godottsx_runtime.wasm, got ${loadedFnCount}`);

    // Bind 50 entities directly inside Godot's single `WebAssembly.Memory` (0 extra WASM heap!)
    const entityUpdateSlot = coCompiled.tvmStats.acceleratedDetails.find(
      (s) => s.symbol === "BattleController._process",
    ).slotId;
    const entityIds = new Int32Array(50);
    const boundViews = [];
    for (let i = 0; i < 50; i++) {
      entityIds[i] = i + 1;
      const b = coKernel.bindInstance(i + 1, coCompiled.symbolMap.atoms.length);
      const fv = b.getFieldsView();
      const posXIdx = coCompiled.symbolMap.atoms.indexOf("posX");
      const posZIdx = coCompiled.symbolMap.atoms.indexOf("posZ");
      fv[posXIdx] = 10.0 + i;
      fv[posZIdx] = 3.0;
      boundViews.push({ fv, posXIdx, posZIdx });
    }
    coKernel.tickBatch(entityIds, entityUpdateSlot, 0.5);
    assert.ok(
      Math.abs(boundViews[0].fv[boundViews[0].posXIdx] - (10.0 + 180.0 * 0.5)) < 1e-6 &&
        Math.abs(boundViews[0].fv[boundViews[0].posZIdx] - (3.0 - 9.81 * 0.5)) < 1e-6,
      "Co-linear batch tick inside godottsx_runtime.wasm must mutate shared Float64Array in-place with 0 copies!",
    );
    assert.ok(
      Math.abs(boundViews[49].fv[boundViews[49].posXIdx] - (59.0 + 180.0 * 0.5)) < 1e-6,
      "50th entity in co-linear batch tick must update accurately on the single Godot WebAssembly.Memory!",
    );

    // Also verify co-linear 128-bit SIMD buffer step (`stepBullets2D`) directly on `godotSharedMemory`!
    const coStepBulletsSlot = coCompiled.tvmStats.acceleratedDetails.find(
      (s) => s.symbol === "stepBullets2D",
    ).slotId;
    const coBulletPtr = coKernel.alloc(16 * 4 * 4);
    const coBullets = new Float32Array(godotSharedMemory.buffer, coBulletPtr, 16 * 4);
    for (let i = 0; i < 16; i++) {
      coBullets[i * 4 + 0] = i;
      coBullets[i * 4 + 1] = i * 2;
      coBullets[i * 4 + 2] = 10;
      coBullets[i * 4 + 3] = -4;
    }
    coKernel.callLinearBuffer(coStepBulletsSlot, coBulletPtr, coBullets.byteLength, 16, 0.25, 0);
    assert.ok(Math.abs(coBullets[0] - 2.5) < 1e-5 && Math.abs(coBullets[15 * 4 + 1] - (30 - 1)) < 1e-5);

    // --- [Batch 3 §0.3 / §0.4] Verify Standalone VM TVM GD_SET_POS3D reaches engine on EVERY write in order ---
    const freshVmDir = path.join(tmpRoot, "fresh-standalone-vm-sec0");
    const freshVmArtifacts = buildHotUpdateWasmArtifacts({ root, outDir: freshVmDir });
    const freshWasmBytes = fs.readFileSync(freshVmArtifacts.shippingWasmPath);
    const posProjDir = path.join(tmpRoot, "pos-writes-proj");
    fs.mkdirSync(path.join(posProjDir, "scripts/ts"), { recursive: true });
    fs.writeFileSync(
      path.join(posProjDir, "scripts/ts/PosWriteProbe.ts"),
      `import { fast } from "godottsx/godot";
declare function __jb_gd_set_pos3d(handle: number, x: number, y: number, z: number): void;

@fast
export function writePositionsInOrder(baseX: number): number {
  __jb_gd_set_pos3d(7, baseX + 1.0, 2.0, 3.0);
  __jb_gd_set_pos3d(3, baseX + 4.0, 5.0, 6.0);
  __jb_gd_set_pos3d(7, baseX + 7.0, 8.0, 9.0);
  __jb_gd_set_pos3d(11, baseX + 10.0, 11.0, 12.0);
  return baseX + 10.0;
}
`,
      "utf8",
    );
    const posCompiled = compileProjectMinigameHotUpdateJse({
      repoRoot: root,
      projectDir: posProjDir,
      masterKey32: keyBytes,
      version: "1.0.0",
    });
    const recordedEngineWrites = [];
    const freshVm = await MiniGameDualHotUpdateVm.instantiate({
      wasmSource: freshWasmBytes,
      hostBridge: {
        onSetNodePosition3D(handle, x, y, z) {
          recordedEngineWrites.push({ handle, x, y, z });
        },
      },
    });
    freshVm.setMasterKey(keyBytes);
    freshVm.loadJseBundle(posCompiled.jseBuffer);
    const writeRet = freshVm.callModuleExport("scripts/ts/PosWriteProbe.js", "writePositionsInOrder", [100]);
    assert.equal(writeRet, 110);
    assert.equal(
      recordedEngineWrites.length,
      4,
      `独立 VM 的 TVM 位置写入必须逐次到达引擎（期望 4 次，实际 ${recordedEngineWrites.length} 次）`,
    );
    assert.deepEqual(recordedEngineWrites, [
      { handle: 7, x: 101, y: 2, z: 3 },
      { handle: 3, x: 104, y: 5, z: 6 },
      { handle: 7, x: 107, y: 8, z: 9 },
      { handle: 11, x: 110, y: 11, z: 12 },
    ]);
    // Staging view still reflects latest position for backward compatibility
    const freshPosView = freshVm.getNodePosition3DView(16);
    assert.equal(freshPosView[7 * 3 + 0], 107);
    assert.equal(freshPosView[11 * 3 + 2], 12);
    freshVm.dispose();

    vm.dispose();
    console.log("全平台零侵入双核热更新（QuickJS-ng 生态底座 + Typed-TS SIMD 超指令核）与 C# 解释器对标验证通过。");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
