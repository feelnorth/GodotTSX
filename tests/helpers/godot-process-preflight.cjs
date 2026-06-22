const { spawnSync } = require("node:child_process");

function assertNoRunningGodotEditor({ projectPath, taskLabel = "Godot 导出验收" } = {}) {
  if (process.platform !== "win32") {
    return;
  }

  const editors = findRunningGodotEditors();
  if (editors.length === 0) {
    return;
  }

  const projectHint = projectPath ? `\n当前项目：${projectPath}` : "";
  console.error([
    `检测到 Godot 编辑器仍在运行，已停止 ${taskLabel}。`,
    "请先关闭 Godot 编辑器窗口，再重新执行验收命令。",
    "原因：Windows 会锁住已加载的 GDExtension DLL；编辑器打开时导出可能触发 jsbradge_runtime.dll 热加载失败。",
    projectHint,
    "检测到的 Godot 进程：",
    ...editors.map(editor => `- pid=${editor.pid} name=${editor.name} command=${editor.commandLine || "-"}`),
  ].filter(Boolean).join("\n"));
  process.exit(1);
}

function findRunningGodotEditors() {
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$items = Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'Godot*.exe' -or $_.Name -like 'godot*.exe' } | Where-Object {",
    "  $cmd = [string]$_.CommandLine",
    "  -not ($cmd -match '--headless' -or $cmd -match '--export')",
    "} | ForEach-Object {",
    "  [PSCustomObject]@{ pid = $_.ProcessId; name = $_.Name; commandLine = [string]$_.CommandLine }",
    "}",
    "$items | ConvertTo-Json -Compress",
  ].join("; ");

  const result = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(result.stdout);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

module.exports = {
  assertNoRunningGodotEditor,
  findRunningGodotEditors,
};
