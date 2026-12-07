const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const { resolveWechatDevToolsCli } = require("../tools/wechat-devtools/resolve-wechat-devtools.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const outputDir = path.join(root, ".generated-checks");
const outputPath = path.join(outputDir, "wechat-devtools-open.json");

function main() {
  assertPackageReady();
  const { cliPath, candidates } = resolveWechatDevToolsCli();

  const help = runCli(cliPath, ["--help"], { timeoutMs: 60000 });
  assert.match(help.output, /open/);
  assert.match(help.output, /close/);

  const open = runCli(cliPath, ["open", "--project", packageDir, "--lang", "zh", "--disable-gpu"], { timeoutMs: 180000 });
  assert.match(open.output, /open/i);

  const close = runCli(cliPath, ["close", "--project", packageDir, "--lang", "zh"], { timeoutMs: 120000 });
  assert.match(close.output, /close/i);

  let quit = null;
  if (process.env.WECHAT_DEVTOOLS_KEEP_OPEN !== "1") {
    quit = runCli(cliPath, ["quit", "--lang", "zh"], { timeoutMs: 120000 });
    assert.match(quit.output, /quit/i);
  }

  const result = {
    cliPath,
    packageDir,
    checkedCandidates: candidates,
    loginRequiredForThisTest: false,
    verified: {
      help: true,
      open: true,
      close: true,
      quit: Boolean(quit),
    },
    boundary: "DevTools CLI open/close smoke only; preview, upload, device runtime, login, WebGL, audio, input, and file-system runtime compatibility are not covered.",
    openOutput: trimOutput(open.output),
    closeOutput: trimOutput(close.output),
    quitOutput: quit ? trimOutput(quit.output) : [],
  };
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");

  console.log(`WeChat DevTools open smoke validation passed: ${packageDir}`);
}

function assertPackageReady() {
  const manifest = readJson(path.join(packageDir, "godottsx.package.json"));
  const pckAsset = Array.isArray(manifest.assets)
    ? manifest.assets.find(asset => asset.target === "godot/index.pck")
    : null;
  assert.ok(pckAsset, "Generated package manifest is missing godot/index.pck.");
  assert.strictEqual(
    pckAsset.packaging,
    "remote",
    "DevTools manual/runtime open requires remote godot/index.pck. Run npm run test:wechat-remote-assets first.",
  );
  assert.ok(pckAsset.remoteUrl, "Remote godot/index.pck asset is missing remoteUrl.");
  assert.ok(
    manifest.wechat && manifest.wechat.remoteAssetBaseUrl,
    "Remote godot/index.pck package is missing manifest.wechat.remoteAssetBaseUrl.",
  );
  const requiredFiles = [
    "game.js",
    "game.json",
    "project.config.json",
    "adapter/wechat-godot-adapter.js",
    "godot/index.js",
    "godot/index.wasm",
  ];
  for (const relative of requiredFiles) {
    const filePath = path.join(packageDir, relative);
    assert.ok(fs.existsSync(filePath), `Missing generated WeChat mini-game file: ${relative}`);
    assert.ok(fs.statSync(filePath).size > 0, `Generated WeChat mini-game file is empty: ${relative}`);
  }
  assert.ok(!fs.existsSync(path.join(packageDir, "godot/index.pck")), "Remote godot/index.pck must not be copied into the mini-game package.");
  const gameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
  assert.match(gameJs, /__godottsxRemoteGodotAssets/);
  assert.ok(gameJs.includes(pckAsset.remoteUrl), "game.js does not include the remote godot/index.pck URL.");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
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
    throw new Error(`WeChat DevTools CLI failed (${result.status}): ${command.file} ${command.args.join(" ")}\n${output}`);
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

function trimOutput(output) {
  return output.split(/\r?\n/).filter(Boolean).slice(-12);
}

main();
