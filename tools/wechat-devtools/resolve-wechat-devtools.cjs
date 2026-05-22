const fs = require("fs");
const path = require("path");

function resolveWechatDevToolsCli(env = process.env) {
  const candidates = createWechatDevToolsCliCandidates(env);
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return {
        cliPath: path.resolve(candidate),
        candidates,
      };
    }
  }

  throw new Error(
    [
      "WeChat DevTools CLI was not found.",
      "Set WECHAT_DEVTOOLS_CLI to the full path of cli.bat, or install WeChat Developer Tools.",
      "Checked:",
      ...candidates.map(candidate => `- ${candidate}`),
    ].join("\n"),
  );
}

function createWechatDevToolsCliCandidates(env = process.env) {
  return unique([
    env.WECHAT_DEVTOOLS_CLI,
    env.WX_DEVTOOLS_CLI,
    path.join("D:\\soft", "\u5fae\u4fe1\u5f00\u53d1\u5de5\u5177", "\u5fae\u4fe1web\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
    path.join(env.LOCALAPPDATA || "", "\u5fae\u4fe1\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
    path.join(env.PROGRAMFILES || "C:\\Program Files", "Tencent", "\u5fae\u4fe1web\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
    path.join(env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Tencent", "\u5fae\u4fe1web\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
    path.join(env.PROGRAMFILES || "C:\\Program Files", "Tencent", "\u5fae\u4fe1\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
    path.join(env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Tencent", "\u5fae\u4fe1\u5f00\u53d1\u8005\u5de5\u5177", "cli.bat"),
  ]);
}

function unique(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

module.exports = {
  createWechatDevToolsCliCandidates,
  resolveWechatDevToolsCli,
};
