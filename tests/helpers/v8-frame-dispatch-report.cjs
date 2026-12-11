"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");

const modes = {
  editor: "官方编辑器开发包",
  template: "官方模板 release",
  shipping: "官方模板 shipping",
  common: "E1 共同宿主开发包",
};
const layers = {
  empty: "空函数",
  increment: "字段加一",
  native: "getNativeNode",
  query: "getProcessPriority2",
  gdscript: "GDScript 对照",
};
const percentile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1];
const sorted = values => values.slice().sort((a, b) => a - b);

function distribution(values, divisor) {
  if (!values.length) return "缺测";
  const points = sorted(values);
  return [0.5, 0.95].map(p => (percentile(points, p) / divisor).toFixed(3)).join(" / ");
}

function generate(input, reportFile, rawFile) {
  const records = fs.readFileSync(path.join(input, "processes.jsonl"), "utf8").trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(input, "completed.json"))),
    { processes:327, pilot:false, failures:records.filter(row => row.failure).length });
  assert.equal(records.length, 327);
  const additional = path.join(input, "supplementary/processes.jsonl");
  const supplements = fs.existsSync(additional)
    ? fs.readFileSync(additional, "utf8").trimEnd().split("\n").map(line => JSON.parse(line))
    : [];
  const attempts = [...records, ...supplements];
  const failures = attempts.filter(s => s.failure);
  const selected = records.slice();
  for (const attempt of supplements) {
    const index = attempt.supplements - 1;
    const first = records[index];
    assert.ok(first?.failure && selected[index] === first);
    for (const key of ["profile", "mode", "layer", "nodes", "round", "enabled", "hostSha256", "runtimeSha256", "baseRuntimeSha256", "packedSha256"]) {
      assert.equal(attempt[key], first[key], key);
    }
    selected[index] = attempt;
  }
  function group(profile, mode, layer, nodes, enabled) {
    const samples = selected.filter(s => s.profile === profile && s.mode === mode && s.layer === layer && s.nodes === nodes && s.enabled === enabled);
    assert.deepEqual(samples.map(s => s.round), [0, 1, 2]);
    for (const s of samples) {
      if (s.failure) continue;
      assert.ok(Number.isInteger(s.pid) && s.pid > 0, "Missing child PID");
      assert.equal(s.raw.layer, layer);
      assert.equal(s.raw.nodes, nodes);
      assert.equal(s.raw.frames, 240);
      assert.equal(s.raw.headlessSleepUsec, 0);
      assert.equal(s.raw.callbackUsec.length, 180);
      assert.equal(s.raw.intervals.length, 180);
    }
    return samples;
  }
  const raw = zlib.gzipSync(attempts.map(s => JSON.stringify(s)).join("\n") + "\n", {level:9});
  fs.writeFileSync(rawFile, raw);
  const sha = crypto.createHash("sha256").update(raw).digest("hex");
  const lines = ["# P7 与 E7 逐帧测量", "",
    "每种组合依次启动 3 个独立进程，第二轮逆序。成功进程预热 60 帧，记录随后 180 帧。主指标从 Main 的帧起点计至 Finish 进入回调，辅助指标取相邻两帧的 Main 起点之差。P50、P95 按该组合实际取得的帧数计算最近秩分位数。每节点耗时由回调区间除以场景节点数得到。",
    "", "原计划启动 327 个进程。失败位置另有 " + supplements.length + " 次补测。原始记录共 " + attempts.length + " 行，失败 " + failures.length +
    " 行。成功行附 PID、构建哈希、原始 180 对微秒读数及业务校验。补测行以 supplements 标出对应的原次序号。SHA256 为 `" + sha + "`。[原始读数](" + path.basename(rawFile) + ")", "",
    "## P7 帧间隔复测", "",
    "1,000 个节点各调用一次标量查询。每个开关状态共 3 个进程。“开”与“关”相邻执行，第二轮颠倒开关顺序。单位为毫秒。", "",
    "| 构建 | 开关 | 成功进程 | 回调 P50 / P95 | 帧间隔 P50 / P95 |",
    "| --- | --- | ---: | ---: | ---: |"];
  for (const profile of ["compact", "speed"]) for (const mode of ["editor", "shipping"]) {
    for (const enabled of [0, 1]) {
      const values = group(profile, mode, "query", 1000, enabled).filter(s => !s.failure);
      lines.push("| " + [profile + " " + modes[mode], enabled ? "开" : "关", values.length + "/3",
        distribution(values.flatMap(s => s.raw.callbackUsec), 1000), distribution(values.flatMap(s => s.raw.intervals), 1000)].join(" | ") + " |");
    }
  }
  lines.push("", "## E7 分层复测", "",
    "Fast API 关闭。三个进程的回调 P50 按实际运行轮次排列。除每节点列使用微秒外，其余时间列使用毫秒。", "");
  for (const nodes of [100, 1000, 4000]) {
    lines.push("### " + nodes + " 个节点", "", "| 配置 | 运行方式 | 节点实现 | 进程 1 / 2 / 3 回调 P50 | 回调 P50 / P95 | µs/节点 P50 / P95 | 帧间隔 P50 / P95 |",
      "| --- | --- | --- | ---: | ---: | ---: | ---: |");
    for (const profile of ["compact", "speed"]) for (const mode of Object.keys(modes)) {
      if (mode === "common" && profile !== "speed") continue;
      for (const [layer, label] of Object.entries(layers)) {
        const records = group(profile, mode, layer, nodes, 0);
        const success = records.filter(s => !s.failure);
        const work = success.flatMap(s => s.raw.callbackUsec);
        const processP50 = records.map(s => s.failure ? "缺测" : (percentile(sorted(s.raw.callbackUsec), 0.5) / 1000).toFixed(3));
        lines.push("| " + [profile, modes[mode], label, processP50.join(" / "), distribution(work, 1000),
          distribution(work, nodes), distribution(success.flatMap(s => s.raw.intervals), 1000)].join(" | ") + " |");
      }
    }
    lines.push("");
  }
  if (failures.length) {
    lines.push("## 进程退出记录", "", "| 配置及运行方式 | 场景 | 节点数 | 轮次 | 退出码 | 输出 |",
      "| --- | --- | ---: | ---: | ---: | --- |");
    for (const s of failures) {
      const last = s.failure.log.trim().split(/\r?\n/).at(-1);
      lines.push("| " + [s.profile + " " + modes[s.mode], layers[s.layer], s.nodes, s.round + 1, s.failure.exitCode,
        last || s.failure.error || "无输出"].join(" | ") + " |");
    }
    lines.push("");
  }
  lines.push("## 启动产物", "", "| 配置 | 运行方式 | 宿主 SHA256 | 实际运行库 SHA256 | 基础运行库 SHA256 | PCK SHA256 |",
    "| --- | --- | --- | --- | --- | --- |");
  for (const profile of ["compact", "speed"]) for (const mode of Object.keys(modes)) {
    const rows = records.filter(s => s.profile === profile && s.mode === mode);
    if (!rows.length) continue;
    const digests = rows.map(s => [s.hostSha256, s.runtimeSha256, s.baseRuntimeSha256, s.packedSha256]);
    assert.equal(new Set(digests.map(d => JSON.stringify(d))).size, 1);
    lines.push("| " + [profile, modes[mode], ...digests[0].map(h => h ? "`" + h + "`" : "直接运行")].join(" | ") + " |");
  }
  fs.writeFileSync(reportFile, lines.join("\n") + "\n");
  const missing = selected.filter(row => row.failure);
  assert.equal(missing.length, 0, missing.length + " scheduled observations still lack a successful process. See the exit records in " + reportFile);
}

if (require.main === module) {
  assert.equal(process.argv.length, 5, "Usage: node v8-frame-dispatch-report.cjs <measurement-dir> <report.md> <raw.jsonl.gz>");
  generate(...process.argv.slice(2));
}
