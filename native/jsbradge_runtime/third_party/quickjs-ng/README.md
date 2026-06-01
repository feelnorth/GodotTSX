# QuickJS-ng

本目录放置来自 https://github.com/quickjs-ng/quickjs 的 QuickJS-ng 源码。

首个原生后端需要以下文件：

- `quickjs.c`
- `quickjs.h`
- `quickjs-libc.c`
- `quickjs-libc.h`
- `libregexp.c`
- `libregexp.h`
- `libregexp-opcode.h`
- `libunicode.c`
- `libunicode.h`
- `libunicode-table.h`
- `cutils.h`
- `list.h`
- `dtoa.c`
- `dtoa.h`
- `quickjs-atom.h`
- `quickjs-c-atomics.h`
- `quickjs-opcode.h`
- `builtin-array-fromasync.h`
- `builtin-iterator-zip.h`
- `builtin-iterator-zip-keyed.h`
- `LICENSE`

当前实现先固定接入 QuickJS-ng。首阶段 GDExtension 只链接核心 `quickjs.c`、正则、Unicode 和数字转换源码，用于 `JS_Eval` 执行；`quickjs-libc.*` 随源码保留，但不会先把 QuickJS 的 OS/libc 模块暴露给 Godot。V8 和 JavaScriptCore 属于后续独立后端任务。
