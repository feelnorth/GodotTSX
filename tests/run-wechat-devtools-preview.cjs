const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const { resolveWechatDevToolsCli } = require("../tools/wechat-devtools/resolve-wechat-devtools.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const outputDir = path.join(root, ".generated-checks");
const qrOutputPath = path.join(outputDir, "wechat-preview-qr.txt");
const infoOutputPath = path.join(outputDir, "wechat-preview-info.json");
const resultOutputPath = path.join(outputDir, "wechat-devtools-preview.json");

function main() {
  const appid = resolveRequiredMiniGameAppId();
  assertPackageReady(appid);
  assertPackageWithinPreviewLimit();
  fs.mkdirSync(outputDir, { recursive: true });
  removeStaleOutput(qrOutputPath);
  removeStaleOutput(infoOutputPath);
  removeStaleOutput(resultOutputPath);

  const { cliPath, candidates } = resolveWechatDevToolsCli();
  const islogin = runCli(cliPath, ["islogin", "--lang", "zh"], { timeoutMs: 60000 });
  assert.match(islogin.output, /"login"\s*:\s*true/, "WeChat DevTools is not logged in.");

  let preview = null;
  let quit = null;
  try {
    preview = runCli(
      cliPath,
      [
        "preview",
        "--project",
        packageDir,
        "--lang",
        "zh",
        "--qr-format",
        "base64",
        "--qr-output",
        qrOutputPath,
        "--info-output",
        infoOutputPath,
      ],
      { timeoutMs: 300000 },
    );
    assertPreviewSucceeded(preview.output);
    const previewOutputs = assertPreviewOutputs();

    if (process.env.WECHAT_DEVTOOLS_KEEP_OPEN !== "1") {
      quit = runCli(cliPath, ["quit", "--lang", "zh"], { timeoutMs: 120000 });
      assert.match(quit.output, /quit/i);
    }

    const result = {
      cliPath,
      packageDir,
      appid,
      checkedCandidates: candidates,
      verified: {
        islogin: true,
        preview: true,
        qrOutput: true,
        infoOutput: true,
        quit: Boolean(quit),
      },
      outputs: {
        qrOutputPath,
        infoOutputPath,
        resultOutputPath,
        qrBase64Length: previewOutputs.qrBase64Length,
        previewInfoKeys: Object.keys(previewOutputs.info),
      },
      boundary:
        "WeChat DevTools preview only; upload, review, device runtime, WebGL, audio, input, file-system compatibility, and performance are not covered.",
      previewOutput: trimOutput(preview.output),
      quitOutput: quit ? trimOutput(quit.output) : [],
    };
    fs.writeFileSync(resultOutputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");

    console.log(`WeChat DevTools preview validation passed: ${packageDir}`);
  } catch (error) {
    if (process.env.WECHAT_DEVTOOLS_KEEP_OPEN !== "1") {
      try {
        runCli(cliPath, ["quit", "--lang", "zh"], { timeoutMs: 120000 });
      } catch {
        // Keep the original preview failure as the actionable error.
      }
    }
    if (preview && preview.output) {
      error.message = `${error.message}\n\nWeChat DevTools preview output:\n${preview.output}`;
    }
    throw error;
  }
}

function resolveRequiredMiniGameAppId() {
  const appid = (process.env.WECHAT_MINIGAME_APPID || "").trim();
  if (!appid || appid === "touristappid") {
    throw new Error(
      "WECHAT_MINIGAME_APPID is required for DevTools preview. Set it to a real WeChat mini-game AppID and rerun this test.",
    );
  }
  if (!/^wx[a-zA-Z0-9]{16}$/.test(appid)) {
    throw new Error(`Invalid WECHAT_MINIGAME_APPID format: ${appid}`);
  }
  return appid;
}

function assertPackageReady(appid) {
  const manifest = readJson(path.join(packageDir, "godottsx.package.json"));
  assert.ok(manifest.releaseProfile, "Commercial package manifest must include releaseProfile before preview.");
  assert.ok(manifest.renderStrategy, "Commercial package manifest must include renderStrategy before preview.");
  assert.doesNotMatch(JSON.stringify(manifest), /wechat-canvas-visual-ready|marker-fallback/i);
  const remoteMode = manifest.assets.some(asset => asset.packaging === "remote");
  const requiredFiles = [
    "game.js",
    "game.json",
    "project.config.json",
    "adapter/wechat-godot-adapter.js",
    "godot/index.js",
  ];
  if (!remoteMode) {
    requiredFiles.push("godot/index.wasm", "godot/index.pck");
  }
  for (const relative of requiredFiles) {
    const filePath = path.join(packageDir, relative);
    assert.ok(fs.existsSync(filePath), `Missing generated WeChat mini-game file: ${relative}`);
    assert.ok(fs.statSync(filePath).size > 0, `Generated WeChat mini-game file is empty: ${relative}`);
  }
  if (remoteMode) {
    const remoteTargets = manifest.assets.filter(asset => asset.packaging === "remote").map(asset => asset.target).sort();
    const expectedRemoteTargets = ["godot/index.pck"];
    if (manifest.wechat && manifest.wechat.remoteWasmEnabled) {
      expectedRemoteTargets.push("godot/index.wasm");
    }
    assert.deepStrictEqual(remoteTargets, expectedRemoteTargets.sort());
    assert.ok(manifest.wechat.remoteAssetBaseUrl, "Remote asset mode requires manifest.wechat.remoteAssetBaseUrl.");
  }

  const projectConfig = readJson(path.join(packageDir, "project.config.json"));
  assert.strictEqual(
    projectConfig.appid,
    appid,
    "Generated project.config.json appid does not match WECHAT_MINIGAME_APPID. Rerun npm run package:wechat-minigame with the env var set.",
  );
  assert.strictEqual(projectConfig.compileType, "game");
}

function assertPackageWithinPreviewLimit() {
  const maxSourceSize = 4 * 1024 * 1024;
  const sourceSize = sumFiles(packageDir);
  if (sourceSize > maxSourceSize) {
    throw new Error(
      [
        `Generated WeChat mini-game package is ${(sourceSize / 1024 / 1024).toFixed(2)} MB, above the 4 MB DevTools preview source limit.`,
        "Set WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL to an HTTPS directory for Godot .wasm/.pck assets, then rerun npm run package:wechat-minigame or npm run test:wechat-devtools-preview.",
      ].join("\n"),
    );
  }
}

function assertPreviewSucceeded(output) {
  const errorReason = detectCliError(output);
  if (errorReason) {
    throw new Error(`WeChat DevTools preview reported an error: ${errorReason}`);
  }
}

function detectCliError(output) {
  if (/\[error\]/i.test(output)) {
    return "CLI output contains [error].";
  }
  if (/^\s*[×x]\s+/im.test(output)) {
    return "CLI output contains a failed step marker.";
  }
  if (/\bcode:\s*(?!0\b)\d+/i.test(output)) {
    return "CLI output contains a non-zero error code.";
  }
  if (/project\.type[\s\S]*appid/i.test(output)) {
    return "CLI rejected project type and appid combination.";
  }
  if (/appid[\s\S]*(?:小程序|不是小游戏|无权限|没有权限|not\s+authorized|permission)/i.test(output)) {
    return "CLI rejected the mini-game AppID or current account permission.";
  }
  if (/(?:preview|compile|编译|预览)[\s\S]*(?:fail|failed|失败)/i.test(output)) {
    return "CLI reported preview or compile failure.";
  }
  return "";
}

function assertPreviewOutputs() {
  const qrBase64 = readNonEmptyText(qrOutputPath, "preview QR code");
  const normalizedQr = qrBase64.replace(/\s+/g, "");
  assert.ok(normalizedQr.length > 100, "Preview QR base64 output is unexpectedly short.");
  assert.match(normalizedQr, /^[A-Za-z0-9+/=]+$/, "Preview QR output is not base64 text.");

  const infoRaw = stripBom(readNonEmptyText(infoOutputPath, "preview info"));
  const info = JSON.parse(infoRaw);
  assert.ok(info && typeof info === "object" && !Array.isArray(info), "Preview info must be a JSON object.");

  return {
    qrBase64Length: normalizedQr.length,
    info,
  };
}

function runCli(cliPath, args, options = {}) {
  const command = createCommand(cliPath, args);
  const result = childProcess.spawnSync(command.file, command.args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    timeout: options.timeoutMs || 120000,
    windowsHide: false,
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`WeChat DevTools CLI failed (${result.status}): ${formatCommand(command)}\n${output}`);
  }
  return {
    status: result.status,
    output,
  };
}

function createCommand(cliPath, args) {
  if (process.platform === "win32" && /\.bat$/i.test(cliPath)) {
    const devtoolsRoot = path.dirname(cliPath);
    const nodePath = path.join(devtoolsRoot, "node.exe");
    const cliJsPath = path.join(devtoolsRoot, "cli.js");
    if (fs.existsSync(nodePath) && fs.existsSync(cliJsPath)) {
      return {
        file: nodePath,
        args: [cliJsPath, ...args],
      };
    }
  }
  return {
    file: cliPath,
    args,
  };
}

function formatCommand(command) {
  return [command.file, ...command.args].map(part => JSON.stringify(part)).join(" ");
}

function trimOutput(output) {
  return output.split(/\r?\n/).filter(Boolean).slice(-20);
}

function readJson(filePath) {
  return JSON.parse(stripBom(fs.readFileSync(filePath, "utf8")));
}

function readNonEmptyText(filePath, label) {
  assert.ok(fs.existsSync(filePath), `Missing ${label} output: ${filePath}`);
  const content = fs.readFileSync(filePath, "utf8");
  assert.ok(content.trim().length > 0, `${label} output is empty: ${filePath}`);
  return content;
}

function stripBom(text) {
  return text.replace(/^\uFEFF/, "");
}

function removeStaleOutput(filePath) {
  fs.rmSync(filePath, { force: true });
}

function sumFiles(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += sumFiles(fullPath);
    } else {
      total += fs.statSync(fullPath).size;
    }
  }
  return total;
}

main();
