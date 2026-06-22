# JsBradge 原生平台

## Windows

Windows 支持 QuickJS-ng 默认运行时和 V8 可选运行时。V8 目标证据必须来自 Windows x64 构建产物与启动日志，不能用 Android 或模拟器证据替代。

## Android

Android 支持 QuickJS-ng 默认包和 V8 可选包。V8 目标闭环要求 APK 真实运行、`runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 与 APK/runtime artifact hash 匹配；目标可以是真机，也可以是 `primaryAbi=x86_64` 的同构模拟器。

## iOS

iOS 方向使用 JavaScriptCore。最终商业闭环需要 iOS 设备导出、启动、日志诊断、TS dispatch smoke 和 typed binding smoke 证据。

## macOS

macOS 方向使用 JavaScriptCore 或 QuickJS-ng 目标包。最终商业闭环需要 macOS runner 或目标机器完成导出、启动和 smoke 验证。
