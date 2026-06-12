"use strict";

function renderMacosJscTargetRunnerRequirement() {
  return "macOS JavaScriptCore 证据必须显式绑定 `JSBRADGE_MACOS_JSC_TARGET_RUNNER`，并指向该 JSC zip 产物解包后的实际可执行程序或等价目标 runner，不能依赖默认 `macos-inspect` 路径冒充目标启动证据";
}

function renderMacosNativeTargetRunnerRequirement() {
  return "macOS 默认原生 runtime 证据必须显式绑定 `JSBRADGE_MACOS_TARGET_RUNNER`，并指向该默认原生 runtime zip 产物解包后的实际可执行程序或等价目标 runner，不能依赖默认 `macos-inspect` 路径冒充目标启动证据";
}

module.exports = {
  renderMacosJscTargetRunnerRequirement,
  renderMacosNativeTargetRunnerRequirement,
};
