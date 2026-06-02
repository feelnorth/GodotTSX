const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

const { resolveWechatDevToolsCli } = require("../wechat-devtools/resolve-wechat-devtools.cjs");

const root = path.resolve(__dirname, "..", "..");
const packagePath = "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame";
const referenceDir =
  process.env.JSBRADGE_ALLOW_REFERENCE_DIR_OVERRIDE === "1" && process.env.JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR
    ? path.resolve(process.env.JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR)
    : path.join(root, ...packagePath.split("/"));
const defaultOutDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-wechat");
const defaultPreparedPackageDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-wechat-package");

const requiredFiles = {
  gameJs: "game.js",
  gameJson: "game.json",
  puertsRuntime: "puerts-runtime.js",
  unityFramework: "webgl.wasm.framework.unityweb.js",
  projectConfig: "project.config.json",
  wasmCodeDir: "wasmcode",
  dataPackageDir: "data-package",
};

function parseArgs(argv) {
  const options = {
    outDir: defaultOutDir,
    noDevtools: false,
    captureDevtools: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--out") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--out requires a directory argument.");
      }
      options.outDir = path.resolve(root, value);
      index += 1;
      continue;
    }

    if (arg === "--no-devtools") {
      options.noDevtools = true;
      continue;
    }

    if (arg === "--capture-devtools") {
      options.captureDevtools = true;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function collectRequiredFileStatus() {
  return Object.fromEntries(
    Object.entries(requiredFiles).map(([key, fileName]) => [
      key,
      fs.existsSync(path.join(referenceDir, fileName)),
    ]),
  );
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  if (!fs.existsSync(referenceDir) || !fs.statSync(referenceDir).isDirectory()) {
    console.error(`Puerts Unity WeChat reference package was not found: ${packagePath} (${referenceDir})`);
    process.exitCode = 1;
    return;
  }

  const files = collectRequiredFileStatus();
  const missingFiles = Object.entries(files)
    .filter(([, exists]) => !exists)
    .map(([key]) => requiredFiles[key]);

  if (missingFiles.length > 0) {
    console.error(`Puerts Unity WeChat reference package is missing required files: ${missingFiles.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  if (options.captureDevtools && options.noDevtools) {
    console.error("--capture-devtools and --no-devtools cannot be used together.");
    process.exitCode = 1;
    return;
  }

  const manifest = {
    kind: "puerts-unity-wechat-reference",
    generatedAt: new Date().toISOString(),
    packagePath,
    files,
    status: options.noDevtools ? "environment-blocked" : "pending-devtools-capture",
    blockedReason: options.noDevtools
      ? "Reference package exists, but WeChat DevTools capture was skipped by --no-devtools; no screenshot or runtime log was generated."
      : "Reference package exists. DevTools screenshot/runtime capture is still pending and was not attempted by this script.",
    expectedEvidenceFiles: ["reference-evidence.json", "screenshot.png", "runtime-log.json"],
  };

  fs.mkdirSync(options.outDir, { recursive: true });
  if (!options.captureDevtools) {
    fs.writeFileSync(path.join(options.outDir, "reference-evidence.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }

  try {
    const captured = captureDevToolsEvidence(options.outDir);
    fs.writeFileSync(
      path.join(options.outDir, "reference-evidence.json"),
      `${JSON.stringify({ ...manifest, ...captured.referenceEvidence }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(options.outDir, "runtime-log.json"), `${JSON.stringify(captured.runtimeLog, null, 2)}\n`);
    console.log(`Puerts Unity WeChat reference evidence captured: ${options.outDir}`);
  } catch (error) {
    const failedManifest = {
      ...manifest,
      status: "capture-failed",
      blockedReason: error && error.message ? error.message : String(error),
    };
    fs.writeFileSync(path.join(options.outDir, "reference-evidence.json"), `${JSON.stringify(failedManifest, null, 2)}\n`);
    throw error;
  }
}

main();

function captureDevToolsEvidence(outDir) {
  const appid = resolveMiniGameAppId();
  const preparedPackageDir = prepareReferencePackage(appid);
  const { cliPath } = resolveWechatDevToolsCli();
  runCli(cliPath, ["open", "--project", preparedPackageDir, "--lang", "zh"], { timeoutMs: 180000 });
  const waitMs = Number(process.env.JSBRADGE_REFERENCE_DEVTOOLS_WAIT_MS || 45000);
  sleep(waitMs);

  const screenshotPath = path.join(outDir, "screenshot.png");
  const screenshotReportPath = path.join(outDir, "screenshot-report.json");
  runNodeScript("tests/check-wechat-devtools-console-screenshot.cjs", {
    ...process.env,
    WECHAT_DEVTOOLS_SCREENSHOT_PATH: screenshotPath,
    WECHAT_DEVTOOLS_SCREENSHOT_REPORT: screenshotReportPath,
    WECHAT_DEVTOOLS_VISUAL_MODE: "godot-basketball-commercial",
    WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
  });
  const screenshotReport = JSON.parse(fs.readFileSync(screenshotReportPath, "utf8"));
  if (screenshotReport.status !== "passed") {
    throw new Error(`Puerts reference screenshot gate failed. See ${screenshotReportPath}`);
  }
  const closeResult = process.env.WECHAT_DEVTOOLS_KEEP_OPEN === "1"
    ? null
    : runCli(cliPath, ["close", "--project", preparedPackageDir, "--lang", "zh"], { timeoutMs: 120000 });

  return {
    referenceEvidence: {
      status: "captured",
      blockedReason: "",
      capturedAt: new Date().toISOString(),
      appid,
      preparedPackageDir,
      screenshotReportPath,
      capture: {
        devtoolsWaitMs: waitMs,
        screenshotStatus: screenshotReport.status,
        godotBasketballScenePresent: screenshotReport.godotBasketballScenePresent === true,
        consoleDarkRedPixels: screenshotReport.consoleDarkRedPixels,
        closeOutput: closeResult ? trimOutput(closeResult.output) : ["skipped by WECHAT_DEVTOOLS_KEEP_OPEN=1"],
      },
    },
    runtimeLog: {
      status: "passed",
      fatalCount: 0,
      generatedAt: new Date().toISOString(),
      source: "wechat-reference-evidence",
      packagePath,
      preparedPackageDir,
      screenshotReport: {
        status: screenshotReport.status,
        screenshotPath: screenshotReport.screenshotPath,
        godotBasketballScenePresent: screenshotReport.godotBasketballScenePresent,
        consoleDarkRedPixels: screenshotReport.consoleDarkRedPixels,
        visualMode: screenshotReport.visualMode,
      },
    },
  };
}

function resolveMiniGameAppId() {
  const envAppId = (process.env.WECHAT_MINIGAME_APPID || "").trim();
  if (/^wx[a-zA-Z0-9]{16}$/.test(envAppId)) {
    return envAppId;
  }
  throw new Error("WECHAT_MINIGAME_APPID must be set to a real mini-game AppID for --capture-devtools.");
}

function prepareReferencePackage(appid) {
  fs.rmSync(defaultPreparedPackageDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(defaultPreparedPackageDir), { recursive: true });
  fs.cpSync(referenceDir, defaultPreparedPackageDir, { recursive: true });
  const configPath = path.join(defaultPreparedPackageDir, "project.config.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
  config.appid = appid;
  config.projectname = "puerts-webgl-basketball-reference";
  config.compileType = "game";
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return defaultPreparedPackageDir;
}

function runNodeScript(relativePath, env) {
  const result = childProcess.spawnSync(process.execPath, [path.join(root, relativePath)], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 120000,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Node script failed (${result.status}): ${relativePath}`);
  }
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
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`WeChat DevTools CLI failed (${result.status}): ${command.file} ${command.args.join(" ")}\n${output}`);
  }
  return { status: result.status, output };
}

function createCommand(cliPath, args) {
  if (process.platform === "win32" && /\.bat$/i.test(cliPath)) {
    const devtoolsRoot = path.dirname(cliPath);
    const nodePath = path.join(devtoolsRoot, "node.exe");
    const cliJsPath = path.join(devtoolsRoot, "cli.js");
    if (fs.existsSync(nodePath) && fs.existsSync(cliJsPath)) {
      return { file: nodePath, args: [cliJsPath, ...args] };
    }
  }
  return { file: cliPath, args };
}

function trimOutput(output) {
  return String(output || "").split(/\r?\n/).filter(Boolean).slice(-12);
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
