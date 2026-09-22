// Reproduces Godot's global template before the V8 umbrella header.
// The two declarations must remain distinct; no engine or V8 runtime executes.
#if defined(V8_COMPRESS_POINTERS) || defined(V8_ENABLE_SANDBOX) || !defined(BUILDING_V8_SHARED)
#error Unexpected V8 consumer ABI flags
#endif
template <typename T> class TypedArray {};
#include <v8.h>
#include <type_traits>
static_assert(std::is_class_v<TypedArray<int>>);
static_assert(std::is_class_v<v8::TypedArray>);
static_assert(!std::is_same_v<TypedArray<int>, v8::TypedArray>);
