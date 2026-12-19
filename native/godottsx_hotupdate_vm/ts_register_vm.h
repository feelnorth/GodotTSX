#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

#if defined(__wasm_simd128__)
#include <wasm_simd128.h>
#endif

namespace godottsx::hotupdate {

// Fixed 64-bit register instruction format:
// bits [0..7]   : op (uint8_t)
// bits [8..15]  : r0 (uint8_t) - dst or lhs
// bits [16..23] : r1 (uint8_t) - src1
// bits [24..31] : r2 (uint8_t) - src2
// bits [32..63] : imm32 (int32_t) - immediate, const pool index, branch target PC, or packed (r3 | (r4 << 8))
enum TvOpcode : uint8_t {
  TV_OP_NOP = 0,
  TV_OP_MOV_F64 = 1,
  TV_OP_MOV_I32 = 2,
  TV_OP_CONST_F64 = 3,
  TV_OP_CONST_I32 = 4,
  TV_OP_F64_TO_I32 = 5,
  TV_OP_I32_TO_F64 = 6,
  TV_OP_U32_TO_F64 = 7,

  // Scalar f64 arithmetic & math intrinsics
  TV_OP_F64_ADD = 10,
  TV_OP_F64_SUB = 11,
  TV_OP_F64_MUL = 12,
  TV_OP_F64_DIV = 13,
  TV_OP_F64_MOD = 14,
  TV_OP_F64_NEG = 15,
  TV_OP_F64_ABS = 16,
  TV_OP_F64_SQRT = 17,
  TV_OP_F64_FLOOR = 18,
  TV_OP_F64_CEIL = 19,
  TV_OP_F64_ROUND = 20,
  TV_OP_F64_TRUNC = 21,
  TV_OP_F64_MIN = 22,
  TV_OP_F64_MAX = 23,
  TV_OP_F64_SIN = 24,
  TV_OP_F64_COS = 25,
  TV_OP_F64_ATAN2 = 26,
  TV_OP_F64_POW = 27,

  // Fused f64 superinstructions (1 dispatch instead of 3-4)
  TV_OP_F64_FMA = 28,   // f64[r0] = f64[r1] + f64[r2] * f64[imm32 & 0xff]
  TV_OP_F64_FMS = 29,   // f64[r0] = f64[r1] - f64[r2] * f64[imm32 & 0xff]
  TV_OP_F64_CLAMP = 30, // f64[r0] = clamp(f64[r1], f64[r2], f64[imm32 & 0xff])

  // Scalar i32 arithmetic, bitwise, and hash superinstructions
  TV_OP_I32_ADD = 40,
  TV_OP_I32_SUB = 41,
  TV_OP_I32_IMUL = 42,
  TV_OP_I32_DIV = 43,
  TV_OP_I32_REM = 44,
  TV_OP_I32_NEG = 45,
  TV_OP_I32_AND = 46,
  TV_OP_I32_OR = 47,
  TV_OP_I32_XOR = 48,
  TV_OP_I32_SHL = 49,
  TV_OP_I32_SHR = 50,
  TV_OP_I32_USHR = 51,
  TV_OP_I32_NOT = 52,
  TV_OP_I32_BNOT = 53,
  TV_OP_I32_ROTL = 54,     // i32[r0] = rotl32(i32[r1], imm32 & 31)
  TV_OP_I32_ADD_IMM = 55,  // i32[r0] = i32[r1] + imm32
  TV_OP_I32_IMUL_IMM = 56, // i32[r0] = i32[r1] * imm32
  TV_OP_I32_IMUL_ROTL = 57,// i32[r0] = rotl32(i32[r1] * imm32, r2 & 31)

  // Comparisons -> i32 (0 or 1)
  TV_OP_CMP_F64_LT = 60,
  TV_OP_CMP_F64_LE = 61,
  TV_OP_CMP_F64_GT = 62,
  TV_OP_CMP_F64_GE = 63,
  TV_OP_CMP_F64_EQ = 64,
  TV_OP_CMP_F64_NE = 65,
  TV_OP_CMP_I32_LT = 66,
  TV_OP_CMP_I32_LE = 67,
  TV_OP_CMP_I32_GT = 68,
  TV_OP_CMP_I32_GE = 69,
  TV_OP_CMP_I32_EQ = 70,
  TV_OP_CMP_I32_NE = 71,

  // Control flow & fused loop superinstructions
  TV_OP_JMP = 80,
  TV_OP_JMP_TRUE = 81,
  TV_OP_JMP_FALSE = 82,
  TV_OP_BR_F64_LT = 83,
  TV_OP_BR_F64_LE = 84,
  TV_OP_BR_F64_GT = 85,
  TV_OP_BR_F64_GE = 86,
  TV_OP_BR_I32_LT = 87,
  TV_OP_BR_I32_LE = 88,
  TV_OP_BR_I32_GT = 89,
  TV_OP_BR_I32_GE = 90,
  TV_OP_BR_I32_EQ = 91,
  TV_OP_BR_I32_NE = 92,
  TV_OP_FOR_INC_LT_I32 = 93, // i32[r0] += r2_step; if (i32[r0] < i32[r1]) pc = imm32

  // Zero-copy TypedArray & String byte views
  TV_OP_BUF_LEN_ELEMS = 100, // i32[r0] = bufs[r1].byte_len >> r2_shift
  TV_OP_F32_LOAD = 101,      // f64[r0] = ((float*)bufs[r1])[i32[r2]]
  TV_OP_F32_STORE = 102,     // ((float*)bufs[r0])[i32[r1]] = (float)f64[r2]
  TV_OP_F64_LOAD = 103,      // f64[r0] = ((double*)bufs[r1])[i32[r2]]
  TV_OP_F64_STORE = 104,     // ((double*)bufs[r0])[i32[r1]] = f64[r2]
  TV_OP_I32_LOAD = 105,      // i32[r0] = ((int32_t*)bufs[r1])[i32[r2]]
  TV_OP_I32_STORE = 106,     // ((int32_t*)bufs[r0])[i32[r1]] = i32[r2]
  TV_OP_U8_LOAD = 107,       // i32[r0] = bufs[r1][i32[r2]]
  TV_OP_U8_STORE = 108,      // bufs[r0][i32[r1]] = (uint8_t)i32[r2]
  TV_OP_CONST_STR_LEN = 109, // i32[r0] = str_pool[imm32].size()
  TV_OP_CONST_STR_CHAR = 110,// i32[r0] = (uint8_t)str_pool[imm32][i32[r1]]

  // Zero-copy C-ABI StructView byte-offset loads/stores (`bufs[r1]`, base byte offset `i32[r2] + imm32`)
  TV_OP_BYTE_LOAD_F32 = 111, // f64[r0] = *(float*)(bufs[r1] + i32[r2] + imm32)
  TV_OP_BYTE_STORE_F32 = 112,// *(float*)(bufs[r1] + i32[r2] + imm32) = (float)f64[r0]
  TV_OP_BYTE_LOAD_F64 = 113, // f64[r0] = *(double*)(bufs[r1] + i32[r2] + imm32)
  TV_OP_BYTE_STORE_F64 = 114,// *(double*)(bufs[r1] + i32[r2] + imm32) = f64[r0]
  TV_OP_BYTE_LOAD_I32 = 115, // i32[r0] = *(int32_t*)(bufs[r1] + i32[r2] + imm32)
  TV_OP_BYTE_STORE_I32 = 116,// *(int32_t*)(bufs[r1] + i32[r2] + imm32) = i32[r0]
  TV_OP_BYTE_LOAD_U8 = 117,  // i32[r0] = *(uint8_t*)(bufs[r1] + i32[r2] + imm32)
  TV_OP_BYTE_STORE_U8 = 118, // *(uint8_t*)(bufs[r1] + i32[r2] + imm32) = (uint8_t)i32[r0]
  TV_OP_BUF_LEN_STRIDE = 119,// i32[r0] = bufs[r1].byte_length / (uint32_t)imm32

  // Hardware 128-bit WASM SIMD Vector3 / Vector4 & Batch Superinstructions (Zero-GC!)
  TV_OP_VEC3_SET = 120,       // v128[r0] = {f64[r1], f64[r2], f64[imm32 & 0xff], 0.0f}
  TV_OP_VEC3_UNPACK = 121,    // f64[r0]=x, f64[r1]=y, f64[r2]=z from v128[imm32 & 0xff]
  TV_OP_VEC3_ADD = 122,       // v128[r0] = v128[r1] + v128[r2]
  TV_OP_VEC3_SUB = 123,       // v128[r0] = v128[r1] - v128[r2]
  TV_OP_VEC3_SCALE = 124,     // v128[r0] = v128[r1] * splat((float)f64[r2])
  TV_OP_VEC3_MAD = 125,       // v128[r0] = v128[r1] + v128[r2] * splat((float)f64[imm32 & 0xff])
  TV_OP_VEC3_DOT = 126,       // f64[r0] = dot3(v128[r1], v128[r2])
  TV_OP_VEC3_LEN_SQ = 127,    // f64[r0] = dot3(v128[r1], v128[r1])
  TV_OP_VEC3_LEN = 128,       // f64[r0] = sqrt(dot3(v128[r1], v128[r1]))
  TV_OP_VEC3_DIST_SQ = 129,   // f64[r0] = len_sq(v128[r1] - v128[r2])
  TV_OP_VEC3_NORMALIZE = 130, // v128[r0] = normalize3(v128[r1])
  TV_OP_SIMD_STEP_2D_STRIDE4 = 131, // Batch SIMD 2D kinematics: buf[r0], count=i32[r1], dt=f64[r2]
  TV_OP_SIMD_STEP_3D_STRIDE6 = 132, // Batch SIMD 3D kinematics + gravity: buf[r0], count=i32[r1], dt=f64[r2], grav=f64[imm32 & 0xff]

  // Intra-VM direct calls, `this` field fast sync, & Direct Godot Engine ABI calls
  TV_OP_CALL_TVM = 140,       // Call another TvFunction without boxing: r0=dst, r1=arg_base, r2=argc, imm32=callee_id
  TV_OP_THIS_GET_F64 = 141,   // f64[r0] = host->get_this_f64(atom_slot=imm32)
  TV_OP_THIS_SET_F64 = 142,   // host->set_this_f64(atom_slot=imm32, f64[r0])
  TV_OP_THIS_GET_I32 = 143,   // i32[r0] = host->get_this_i32(atom_slot=imm32)
  TV_OP_THIS_SET_I32 = 144,   // host->set_this_i32(atom_slot=imm32, i32[r0])
  TV_OP_GD_SET_POS3D = 145,   // Direct Godot Node3D::set_position(handle=i32[r0], x=f64[r1], y=f64[r2], z=f64[imm32&0xff])
  TV_OP_GD_GET_POS3D = 146,   // Direct Godot Node3D::get_position -> f64[r0], f64[r1], f64[r2] from handle=i32[imm32&0xff]
  TV_OP_GD_CALL_VOID_F64 = 147, // Direct Godot 1-scalar method call(handle=i32[r0], method_id=imm32, arg=f64[r1])
  TV_OP_THIS_FMA_F64 = 148,   // fast_this[imm32] -> rf64[r0] = fast_this[imm32] + rf64[r1] * rf64[r2]
  TV_OP_THIS_FMS_F64 = 149,   // fast_this[imm32] -> rf64[r0] = fast_this[imm32] - rf64[r1] * rf64[r2]

  // Return instructions
  TV_OP_RET_VOID = 150,
  TV_OP_RET_F64 = 151,
  TV_OP_RET_I32 = 152,
  TV_OP_RET_U32 = 153,
  TV_OP_RET_BOOL = 154,

  // Cross-instance strong-typed `fast_fields` direct C++ slab access (`obj_id = i32[r1]` or `i32[r0]`)
  TV_OP_OBJ_GET_F64 = 160,   // f64[r0] = obj_fast_fields[i32[r1]][imm32]
  TV_OP_OBJ_SET_F64 = 161,   // obj_fast_fields[i32[r1]][imm32] = f64[r0]
  TV_OP_OBJ_FMA_F64 = 162,   // obj_fast_fields[i32[r0]][imm32] += f64[r1] * f64[r2]
  TV_OP_OBJ_FMS_F64 = 163,   // obj_fast_fields[i32[r0]][imm32] -= f64[r1] * f64[r2]

  // Direct Godot C++ GDExtension `ptrcall` superinstructions (`imm32 = class_id | (method_or_prop_id << 16)`)
  TV_OP_GD_PTRCALL_VOID_0 = 164, // gd_ptrcall_void_0(handle=i32[r0], class_id, method_id)
  TV_OP_GD_PTRCALL_F64_1 = 165,  // f64[r0] = gd_ptrcall_f64_1(handle=i32[r1], packed_ids=imm32, arg=f64[r2])
  TV_OP_GD_PTRCALL_VEC3 = 166,   // gd_ptrcall_vec3(handle=i32[r0], packed_ids=imm32, x=f64[r1], y=f64[r2], z=f64[r2+1])
  TV_OP_GD_PROP_SET_F64 = 167,   // gd_prop_set_f64(handle=i32[r0], packed_ids=imm32, val=f64[r1])
  TV_OP_GD_PROP_GET_F64 = 168,   // f64[r0] = gd_prop_get_f64(handle=i32[r1], packed_ids=imm32)

  // Runtime contract / assertion trap with exact PC capture for `.jse.sym.json` symbolication
  TV_OP_TRAP = 169,          // if (r0 == 0 || i32[r1] == 0) record trap(func_id, pc-1, imm32) & return false

  // Direct Godot Node3D rotation opcodes (colocated in-WASM; legacy kept for old .jse compatibility)
  TV_OP_GD_SET_ROT3D = 170,  // Direct Godot Node3D::set_rotation(handle=i32[r0], x=f64[r1], y=f64[r2], z=f64[imm32&0xff])
  TV_OP_GD_GET_ROT3D = 171,  // Direct Godot Node3D::get_rotation -> f64[r0], f64[r1], f64[r2] from handle=i32[imm32&0xff]

  // Generic (class_id, member_id) Godot property & common-signature method opcodes (32-bit IDs via godot_members[])
  TV_OP_GD_PROP_GET_VEC3 = 172,   // f64[r0,r1,r2] = prop_get_vec3(recv=i32[imm&0xff], member_idx=imm>>8)
  TV_OP_GD_PROP_SET_VEC3 = 173,   // prop_set_vec3(recv=i32[imm&0xff], member_idx=imm>>8, f64[r0], f64[r1], f64[r2])
  TV_OP_GD_PROP_GET_VEC2 = 174,   // f64[r0,r1] = prop_get_vec2(recv=i32[r2], member_idx=imm)
  TV_OP_GD_PROP_SET_VEC2 = 175,   // prop_set_vec2(recv=i32[r0], member_idx=imm, f64[r1], f64[r2])
  TV_OP_GD_PROP_GET_F64_EX = 176, // f64[r0] = prop_get_f64(recv=i32[r1], member_idx=imm)
  TV_OP_GD_PROP_SET_F64_EX = 177, // prop_set_f64(recv=i32[r0], member_idx=imm, f64[r1], is_int=(r2!=0))
  TV_OP_GD_PROP_GET_BOOL = 178,   // i32[r0] = prop_get_bool(recv=i32[r1], member_idx=imm)
  TV_OP_GD_PROP_SET_BOOL = 179,   // prop_set_bool(recv=i32[r0], member_idx=imm, i32[r1]!=0)
  TV_OP_GD_PROP_GET_COLOR = 180,  // f64[r0..r0+3] = prop_get_color(recv=i32[r1], member_idx=imm)
  TV_OP_GD_PROP_SET_COLOR = 181,  // prop_set_color(recv=i32[r0], member_idx=imm, f64[r1..r1+3])
  TV_OP_GD_CALL_0_EX = 182,       // call_0(recv=i32[r1], member_idx=imm) -> r2: 0=void,1=f64[r0],2=i32[r0]
  TV_OP_GD_CALL_1_F64_EX = 183,   // call_1_num(recv=i32[r1], member_idx=imm&0xffffff, flags=imm>>24, arg=f64/i32[r2]) -> r0
  TV_OP_GD_CALL_1_VEC3_EX = 184,  // call_1_vec3(recv=i32[imm&0xff], member_idx=imm>>8, f64[r0], f64[r1], f64[r2])
  TV_OP_GD_CALL_1_OBJ_EX = 185,   // call_1_obj(recv=i32[r0], arg=i32[r1], member_idx=imm)
  TV_OP_GD_SELF_HANDLE = 186,     // i32[r0] = host->self_node_handle
  TV_OP_GD_CALL_1_VEC2_EX = 187,  // call_1_vec2_void(recv=i32[r0], member_idx=imm, x=f64[r1], y=f64[r2])
};

enum TvParamKind : uint8_t {
  TV_PARAM_F64 = 0,
  TV_PARAM_I32 = 1,
  TV_PARAM_BOOL = 2,
  TV_PARAM_BUF_VIEW = 3,
  TV_PARAM_OBJ_ID = 4,
  TV_PARAM_OBJ_ARRAY = 5,
};

enum TvReturnKind : uint8_t {
  TV_RET_KIND_VOID = 0,
  TV_RET_KIND_F64 = 1,
  TV_RET_KIND_I32 = 2,
  TV_RET_KIND_U32 = 3,
  TV_RET_KIND_BOOL = 4,
};

inline constexpr uint64_t tv_encode_inst(
    uint8_t op,
    uint8_t r0,
    uint8_t r1,
    uint8_t r2,
    int32_t imm32) noexcept {
  return static_cast<uint64_t>(op) |
      (static_cast<uint64_t>(r0) << 8) |
      (static_cast<uint64_t>(r1) << 16) |
      (static_cast<uint64_t>(r2) << 24) |
      (static_cast<uint64_t>(static_cast<uint32_t>(imm32)) << 32);
}

struct TvBufferView {
  uint8_t *data = nullptr;
  uint32_t byte_length = 0;
};

struct TvCallResult {
  TvReturnKind kind = TV_RET_KIND_VOID;
  double f64_val = 0.0;
  int32_t i32_val = 0;
  uint32_t u32_val = 0;
};

struct TvTrapInfo {
  bool trapped = false;
  uint32_t func_id = 0;
  uint32_t pc = 0;
  uint8_t opcode = 0;
  int32_t trap_code = 0;
};

struct TvGodotMemberRef {
  uint32_t class_id = 0;
  uint32_t member_id = 0;
};

struct TvHostBridge {
  void *opaque_ctx = nullptr;
  void *opaque_this = nullptr;
  int32_t self_node_handle = -1;
  double *fast_this_fields = nullptr;
  uint32_t fast_this_count = 0;
  double **fast_obj_fields_table = nullptr;
  const uint32_t *fast_obj_counts_table = nullptr;
  uint32_t fast_obj_table_cap = 0;
  float *gd_pos3d_table = nullptr;
  uint32_t gd_pos3d_cap = 0;
  double (*get_this_f64)(void *ctx, void *this_obj, uint32_t atom_slot) = nullptr;
  void (*set_this_f64)(void *ctx, void *this_obj, uint32_t atom_slot, double v) = nullptr;
  int32_t (*get_this_i32)(void *ctx, void *this_obj, uint32_t atom_slot) = nullptr;
  void (*set_this_i32)(void *ctx, void *this_obj, uint32_t atom_slot, int32_t v) = nullptr;
  double (*get_obj_f64)(void *ctx, int32_t obj_id, uint32_t atom_slot) = nullptr;
  void (*set_obj_f64)(void *ctx, int32_t obj_id, uint32_t atom_slot, double v) = nullptr;
  void (*gd_set_pos3d)(void *ctx, int32_t node_handle, float x, float y, float z) = nullptr;
  void (*gd_get_pos3d)(void *ctx, int32_t node_handle, float *out_xyz) = nullptr;
  void (*gd_set_rot3d)(void *ctx, int32_t node_handle, float x, float y, float z) = nullptr;
  void (*gd_get_rot3d)(void *ctx, int32_t node_handle, float *out_xyz) = nullptr;
  void (*gd_call_void_f64)(void *ctx, int32_t node_handle, int32_t method_id, double v) = nullptr;
  void (*gd_ptrcall_void_0)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id) = nullptr;
  double (*gd_ptrcall_f64_1)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double a0) = nullptr;
  void (*gd_ptrcall_vec3)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double x, double y, double z) = nullptr;
  void (*gd_prop_set_f64)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double val) = nullptr;
  double (*gd_prop_get_f64)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id) = nullptr;

  // Generic (class_id, member_id) callbacks returning false on disposed/invalid handle or type mismatch
  bool (*gd_generic_prop_get_vec3)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double *out_xyz) = nullptr;
  bool (*gd_generic_prop_set_vec3)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double x, double y, double z) = nullptr;
  bool (*gd_generic_prop_get_vec2)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double *out_xy) = nullptr;
  bool (*gd_generic_prop_set_vec2)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double x, double y) = nullptr;
  bool (*gd_generic_prop_get_f64)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double *out_val) = nullptr;
  bool (*gd_generic_prop_set_f64)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double val, bool is_int) = nullptr;
  bool (*gd_generic_prop_get_bool)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, int32_t *out_val) = nullptr;
  bool (*gd_generic_prop_set_bool)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, bool val) = nullptr;
  bool (*gd_generic_prop_get_color)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double *out_rgba) = nullptr;
  bool (*gd_generic_prop_set_color)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t prop_id, double r, double g, double b, double a) = nullptr;
  bool (*gd_generic_call_0)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double *out_f64, int32_t *out_i32) = nullptr;
  bool (*gd_generic_call_1_num)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double arg, bool is_bool, bool is_int, double *out_f64, int32_t *out_i32) = nullptr;
  bool (*gd_generic_call_1_vec3)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double x, double y, double z) = nullptr;
  bool (*gd_generic_call_1_vec2)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, double x, double y) = nullptr;
  bool (*gd_generic_call_1_obj)(void *ctx, int32_t node_handle, uint32_t class_id, uint32_t method_id, int32_t arg_handle) = nullptr;
};

struct TvFunction {
  uint32_t func_id = 0;
  uint8_t param_count = 0;
  TvReturnKind return_kind = TV_RET_KIND_F64;
  uint8_t param_kinds[16]{};
  uint8_t param_regs[16]{};
  std::vector<double> const_f64;
  std::vector<std::vector<uint8_t>> const_strings;
  std::vector<uint64_t> code;
};

class TvModuleProgram {
 public:
  std::vector<TvFunction> functions;
  std::vector<std::vector<uint8_t>> atom_names;
  std::vector<TvGodotMemberRef> godot_members;
  mutable TvTrapInfo last_trap{};

  void clear() noexcept {
    functions.clear();
    atom_names.clear();
    godot_members.clear();
    last_trap = TvTrapInfo{};
  }

  bool deserialize(const uint8_t *bytes, size_t len);

  bool execute(
      uint32_t func_id,
      const double *arg_f64,
      const int32_t *arg_i32,
      const TvBufferView *arg_bufs,
      uint32_t argc,
      TvHostBridge *host,
      TvCallResult &out_result,
      uint32_t depth = 0) const noexcept;
};

} // namespace godottsx::hotupdate
