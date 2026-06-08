"use strict";

function parseAdbDevicesOutput(output) {
  return String(output || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith("List of devices"))
    .map(line => {
      const [serial, state] = line.split(/\s+/);
      return {
        serial: serial || "",
        state: state || "",
        raw: line,
      };
    })
    .filter(device => device.serial && device.state);
}

function summarizeAdbDeviceState(result) {
  const command = result.command || "adb";
  if (result.ok !== true) {
    return {
      adbAvailable: false,
      command,
      status: "adb-unavailable",
      authorizedDevices: [],
      unauthorizedDevices: [],
      offlineDevices: [],
      otherDevices: [],
      rawOutput: `${result.stdout || ""}${result.stderr || ""}`,
      error: result.stderr || result.error || "",
      recommendation: "安装 Android platform-tools，或设置 ADB_BIN 指向可执行 adb 后重新运行 V8 Android target evidence 采集。",
    };
  }

  const rawOutput = result.stdout || "";
  const devices = parseAdbDevicesOutput(rawOutput);
  const authorizedDevices = devices.filter(device => device.state === "device").map(device => device.serial);
  const unauthorizedDevices = devices.filter(device => device.state === "unauthorized").map(device => device.serial);
  const offlineDevices = devices.filter(device => device.state === "offline").map(device => device.serial);
  const otherDevices = devices
    .filter(device => !["device", "unauthorized", "offline"].includes(device.state))
    .map(device => ({ serial: device.serial, state: device.state }));

  return {
    adbAvailable: true,
    command,
    status: determineStatus({ authorizedDevices, unauthorizedDevices, offlineDevices, otherDevices }),
    authorizedDevices,
    unauthorizedDevices,
    offlineDevices,
    otherDevices,
    rawOutput,
    error: result.stderr || "",
    recommendation: createRecommendation({ authorizedDevices, unauthorizedDevices, offlineDevices, otherDevices }),
  };
}

function determineStatus(state) {
  if (state.authorizedDevices.length > 0) return "authorized";
  if (state.unauthorizedDevices.length > 0) return "unauthorized";
  if (state.offlineDevices.length > 0) return "offline";
  if (state.otherDevices.length > 0) return "other-state";
  return "no-devices";
}

function createRecommendation(state) {
  if (state.authorizedDevices.length > 0) {
    return "已发现授权 Android 设备；可运行 collect:native-v8-android-device-evidence 采集 V8 Android target evidence。";
  }
  if (state.unauthorizedDevices.length > 0) {
    return "Android 设备已连接但未授权；请在设备上确认 USB 调试授权后重新运行 V8 Android target evidence 采集。";
  }
  if (state.offlineDevices.length > 0) {
    return "Android 设备处于 offline；请重新插拔设备、重启 adb server 或确认设备调试状态后重新采集。";
  }
  if (state.otherDevices.length > 0) {
    return "Android 设备处于非授权运行状态；请切换到正常 device 状态后重新采集。";
  }
  return "连接 Android 设备，开启 USB 调试并完成授权后重新运行 V8 Android target evidence 采集。";
}

module.exports = {
  parseAdbDevicesOutput,
  summarizeAdbDeviceState,
};
