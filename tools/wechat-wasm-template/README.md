# 微信小游戏 Godot Web 模板兼容

当前 `D:\soft\Godot_v4.6.2` 对应的官方 Web export templates 生成的 `index.wasm` 包含 WebAssembly exception handling section 13。微信开发者工具模拟器中的 `WXWebAssembly` 会报：

```text
WebAssembly.instantiate(): unexpected section <Exception> (enable with --experimental-wasm-eh)
```

## 诊断

```powershell
npm run diagnose:wechat-wasm
```

报告输出：

```text
.generated-checks/wechat-wasm-compatibility.json
```

## 当前结论

- `.wasm` 默认必须保留在微信小游戏代码包内；`WXWebAssembly.instantiate` 不接受 `http:` 或 `wxfile:` 路径。
- `.pck` 可以通过 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 做远程资源。
- Godot 4.6.2 官方 Web 模板含 Wasm EH section，当前微信 DevTools 不接受，需要自定义 Web export template。

## 候选自定义模板路线

需要安装 Emscripten 4.x 与 SCons 后，在 Godot 4.6.2 源码中应用：

```text
tools/wechat-wasm-template/godot-4.6.2-web-longjmp-emscripten.patch
```

同时必须保留 Godot Web `JavaScriptBridge`，并补齐 `JavaScriptObjectImpl::_callback` 的返回值转发：

```cpp
Variant ret = obj->_callable.call(arg);
```

如果仍使用丢弃返回值的官方实现，微信侧 `__jsbradgeDispatchJson(...)` 会收到 `null`，`papi.*` 同步 ABI 调用无法成立。

候选构建命令：

```powershell
git clone --branch 4.6.2-stable --depth 1 https://github.com/godotengine/godot.git .tools\godot-4.6.2-src
python -m pip install scons

# 安装并激活 emsdk 4.x 后执行：
scons platform=web target=template_release threads=no dlink_enabled=no wasm_simd=no javascript_eval=yes
```

产物需要重新打包为 Godot 识别的 `web_nothreads_release.zip`，安装到：

```text
%APPDATA%\Godot\export_templates\4.6.2.stable\
```

完成后必须重新运行：

```powershell
npm run test:godot-web-export
npm run diagnose:wechat-wasm -- --strict
$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; npm run test:wechat-devtools-runtime-log
```
