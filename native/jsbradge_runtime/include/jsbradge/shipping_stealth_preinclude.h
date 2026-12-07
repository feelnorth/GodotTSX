#pragma once

#if defined(JSBRADGE_SHIPPING) && JSBRADGE_SHIPPING
#ifdef __cplusplus
#include <godot_cpp/core/error_macros.hpp>
#ifdef FUNCTION_STR
#undef FUNCTION_STR
#endif
#define FUNCTION_STR ""

#define JsBradgeRuntime GdNativeCoreNode
#define JsBradgeScript GdNativeScriptRes
#define JsBradgeScriptLanguage GdNativeScriptLang
#define JsBradgeScriptResourceLoader GdNativeResLoader
#define JsBradgeScriptResourceSaver GdNativeResSaver
#define JsBradgeScriptInstance GdNativeScriptInst
#endif
#endif
