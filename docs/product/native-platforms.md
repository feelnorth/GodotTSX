# JsBradge 原生平台

## Windows

Windows 支持 QuickJS-ng 默认运行时和 V8 可选运行时。V8 目标证据必须来自 Windows x64 构建产物与启动日志，不能用 Android 或模拟器证据替代。

## Android

Android 支持 QuickJS-ng 默认包和 V8 可选包。V8 目标闭环要求 `arm64-v8a` 真机或有效离线证据，`nativeBridge` 必须为空，x86 模拟器不能作为 V8 arm64 发布证据。

## iOS

iOS 方向使用 JavaScriptCore。最终商业闭环需要 iOS 设备导出、启动、日志诊断、TS dispatch smoke 和 PAPI dispatch smoke 证据。

## macOS

macOS 方向使用 JavaScriptCore 或 QuickJS-ng 目标包。最终商业闭环需要 macOS runner 或目标机器完成导出、启动和 smoke 验证。

