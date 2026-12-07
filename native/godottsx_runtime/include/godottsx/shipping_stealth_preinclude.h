#pragma once

#if defined(GODOTTSX_SHIPPING) && GODOTTSX_SHIPPING
#ifdef __cplusplus
#include <godot_cpp/core/error_macros.hpp>
#ifdef FUNCTION_STR
#undef FUNCTION_STR
#endif
#define FUNCTION_STR ""

#define GodotTSXRuntime GdNativeCoreNode
#define GodotTSXScript GdNativeScriptRes
#define GodotTSXScriptLanguage GdNativeScriptLang
#define GodotTSXScriptResourceLoader GdNativeResLoader
#define GodotTSXScriptResourceSaver GdNativeResSaver
#define GodotTSXScriptInstance GdNativeScriptInst
#endif
#endif
