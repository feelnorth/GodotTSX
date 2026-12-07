#pragma once

#include <cstdint>

extern "C" {

int32_t godottsx_hotupdate_tvm_reset();
int32_t godottsx_hotupdate_tvm_load_raw(const uint8_t *tvm_bytes, uint32_t tvm_len);
uintptr_t godottsx_hotupdate_tvm_bind_instance(
    int32_t inst_id,
    uint32_t runtime_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    uint32_t field_count);
uintptr_t godottsx_hotupdate_tvm_fields_ptr(int32_t inst_id);
double godottsx_hotupdate_tvm_call_f64(
    uint32_t func_id,
    int32_t self_inst_id,
    double a0,
    double a1,
    double a2,
    double a3,
    uint32_t argc);
int32_t godottsx_hotupdate_tvm_call_buf(
    uint32_t func_id,
    int32_t self_inst_id,
    uint8_t *buf_ptr,
    uint32_t buf_byte_len,
    int32_t i_arg,
    double f_arg0,
    double f_arg1,
    double *out_f64);
int32_t godottsx_hotupdate_tvm_tick_batch(
    const int32_t *inst_ids_ptr,
    uint32_t count,
    uint32_t func_id,
    double delta);
int32_t godottsx_hotupdate_tvm_last_trap(uint32_t *out_u32_4);

}
