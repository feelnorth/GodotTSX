#pragma once

// OpenHarmony NDK <ark_runtime/jsvm.h> 宿主离线语法与类型校验桩头文件。
// 在真实 HarmonyOS NEXT (aarch64-linux-ohos / x86_64-linux-ohos) 编译环境下直接走系统 <ark_runtime/jsvm.h>；
// 在 Windows/Linux 开发机做离线 Clang C++20 -Wall -Wextra -Werror 静态门禁时启用本精确 C ABI 声明。

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  JSVM_OK = 0,
  JSVM_INVALID_ARG = 1,
  JSVM_OBJECT_EXPECTED = 2,
  JSVM_STRING_EXPECTED = 3,
  JSVM_NAME_EXPECTED = 4,
  JSVM_FUNCTION_EXPECTED = 5,
  JSVM_NUMBER_EXPECTED = 6,
  JSVM_BOOLEAN_EXPECTED = 7,
  JSVM_ARRAY_EXPECTED = 8,
  JSVM_GENERIC_FAILURE = 9,
  JSVM_PENDING_EXCEPTION = 10,
  JSVM_CANCELLED = 11,
  JSVM_ESCAPE_CALLED_TWICE = 12,
  JSVM_HANDLE_SCOPE_MISMATCH = 13,
  JSVM_CALLBACK_SCOPE_MISMATCH = 14,
  JSVM_QUEUE_FULL = 15,
  JSVM_CLOSING = 16,
  JSVM_BIGINT_EXPECTED = 17,
  JSVM_DATE_EXPECTED = 18,
  JSVM_ARRAYBUFFER_EXPECTED = 19,
  JSVM_DETACHABLE_ARRAYBUFFER_EXPECTED = 20,
  JSVM_WOULD_DEADLOCK = 21,
  JSVM_NO_EXTERNAL_BUFFERS_ALLOWED = 22,
  JSVM_CANNOT_RUN_JS = 23,
  JSVM_JIT_MODE_EXPECTED = 24
} JSVM_Status;

typedef enum {
  JSVM_DEFAULT = 0,
  JSVM_WRITABLE = 1 << 0,
  JSVM_ENUMERABLE = 1 << 1,
  JSVM_CONFIGURABLE = 1 << 2
} JSVM_PropertyAttributes;

typedef enum {
  JSVM_INT8_ARRAY = 0,
  JSVM_UINT8_ARRAY = 1,
  JSVM_UINT8_CLAMPED_ARRAY = 2,
  JSVM_INT16_ARRAY = 3,
  JSVM_UINT16_ARRAY = 4,
  JSVM_INT32_ARRAY = 5,
  JSVM_UINT32_ARRAY = 6,
  JSVM_FLOAT32_ARRAY = 7,
  JSVM_FLOAT64_ARRAY = 8,
  JSVM_BIGINT64_ARRAY = 9,
  JSVM_BIGUINT64_ARRAY = 10
} JSVM_TypedarrayType;

typedef struct JSVM_VM__* JSVM_VM;
typedef struct JSVM_VMScope__* JSVM_VMScope;
typedef struct JSVM_Env__* JSVM_Env;
typedef struct JSVM_EnvScope__* JSVM_EnvScope;
typedef struct JSVM_Value__* JSVM_Value;
typedef struct JSVM_Script__* JSVM_Script;
typedef struct JSVM_HandleScope__* JSVM_HandleScope;
typedef struct JSVM_CallbackInfo__* JSVM_CallbackInfo;

typedef struct {
  int* argc;
  char** argv;
  bool removeFlags;
  bool ignoreUnrecognizedFlags;
} JSVM_InitOptions;

typedef struct {
  size_t maxOldGenerationSize;
  size_t maxYoungGenerationSize;
  size_t initialOldGenerationSize;
  size_t initialYoungGenerationSize;
  const char* snapshotBlobData;
  size_t snapshotBlobSize;
  bool isForSnapshotting;
} JSVM_CreateVMOptions;

typedef struct {
  JSVM_Value (*callback)(JSVM_Env env, JSVM_CallbackInfo info);
  void* data;
} JSVM_CallbackStruct;

typedef JSVM_CallbackStruct* JSVM_Callback;

typedef struct {
  const char* utf8name;
  JSVM_Value name;
  JSVM_Callback method;
  JSVM_Callback getter;
  JSVM_Callback setter;
  JSVM_Value value;
  JSVM_PropertyAttributes attributes;
} JSVM_PropertyDescriptor;

#define JSVM_AUTO_LENGTH SIZE_MAX

JSVM_Status OH_JSVM_Init(const JSVM_InitOptions* options);
JSVM_Status OH_JSVM_CreateVm(const JSVM_CreateVMOptions* options, JSVM_VM* result);
JSVM_Status OH_JSVM_DestroyVm(JSVM_VM vm);
JSVM_Status OH_JSVM_OpenVMScope(JSVM_VM vm, JSVM_VMScope* result);
JSVM_Status OH_JSVM_CloseVMScope(JSVM_VM vm, JSVM_VMScope scope);
JSVM_Status OH_JSVM_CreateEnv(JSVM_VM vm, size_t propertyCount, const JSVM_PropertyDescriptor* properties, JSVM_Env* result);
JSVM_Status OH_JSVM_DestroyEnv(JSVM_Env env);
JSVM_Status OH_JSVM_OpenEnvScope(JSVM_Env env, JSVM_EnvScope* result);
JSVM_Status OH_JSVM_CloseEnvScope(JSVM_Env env, JSVM_EnvScope scope);
JSVM_Status OH_JSVM_OpenHandleScope(JSVM_Env env, JSVM_HandleScope* result);
JSVM_Status OH_JSVM_CloseHandleScope(JSVM_Env env, JSVM_HandleScope scope);
JSVM_Status OH_JSVM_GetGlobal(JSVM_Env env, JSVM_Value* result);
JSVM_Status OH_JSVM_CreateObject(JSVM_Env env, JSVM_Value* result);
JSVM_Status OH_JSVM_SetNamedProperty(JSVM_Env env, JSVM_Value object, const char* utf8name, JSVM_Value value);
JSVM_Status OH_JSVM_GetNamedProperty(JSVM_Env env, JSVM_Value object, const char* utf8name, JSVM_Value* result);
JSVM_Status OH_JSVM_CreateFunction(JSVM_Env env, const char* utf8name, size_t length, JSVM_Callback cb, JSVM_Value* result);
JSVM_Status OH_JSVM_GetCbInfo(JSVM_Env env, JSVM_CallbackInfo cbinfo, size_t* argc, JSVM_Value* argv, JSVM_Value* thisArg, void** data);
JSVM_Status OH_JSVM_CreateStringUtf8(JSVM_Env env, const char* str, size_t length, JSVM_Value* result);
JSVM_Status OH_JSVM_GetValueStringUtf8(JSVM_Env env, JSVM_Value value, char* buf, size_t bufsize, size_t* result);
JSVM_Status OH_JSVM_CreateDouble(JSVM_Env env, double value, JSVM_Value* result);
JSVM_Status OH_JSVM_GetValueDouble(JSVM_Env env, JSVM_Value value, double* result);
JSVM_Status OH_JSVM_GetUndefined(JSVM_Env env, JSVM_Value* result);
JSVM_Status OH_JSVM_CoerceToString(JSVM_Env env, JSVM_Value value, JSVM_Value* result);
JSVM_Status OH_JSVM_CompileScript(
    JSVM_Env env,
    JSVM_Value script,
    const uint8_t* cachedData,
    size_t length,
    bool eagerCompile,
    bool* cacheRejected,
    JSVM_Script* result);
JSVM_Status OH_JSVM_CreateCodeCache(JSVM_Env env, JSVM_Script script, const uint8_t** data, size_t* length);
JSVM_Status OH_JSVM_RunScript(JSVM_Env env, JSVM_Script script, JSVM_Value* result);
JSVM_Status OH_JSVM_GetAndClearLastException(JSVM_Env env, JSVM_Value* result);
JSVM_Status OH_JSVM_PerformMicrotaskCheckpoint(JSVM_VM vm);
JSVM_Status OH_JSVM_CreateArraybuffer(JSVM_Env env, size_t byteLength, void** data, JSVM_Value* result);

#ifdef __cplusplus
}
#endif
