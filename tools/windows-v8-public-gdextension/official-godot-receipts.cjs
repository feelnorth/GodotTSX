"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {parseArgs} = require("node:util");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "../..");
const tag = "4.6.2-stable";
const baseUrl = "https://github.com/godotengine/godot-builds/releases/download/" + tag + "/";
const receiptDir = path.join(root, ".generated-checks/official-godot-4.6.2");
const standardDir = path.join(root, ".tools/godot-standard-4.6.2");
const standardEditor = path.join(standardDir, "Godot_v4.6.2-stable_win64.exe");
const generator = "node tools/windows-v8-public-gdextension/official-godot-receipts.cjs";
const editors = [
  {
    distribution: "win64", receipt: "official-standard-godot.json",
    archive: path.join(standardDir, "Godot_v4.6.2-stable_win64.exe.zip"),
    member: "Godot_v4.6.2-stable_win64.exe",
    archiveSha512: "01c3bc0ede0f8771e810832fb92ce52a3a4352af7b7ac32a81a8edf05bb30760f56a6ab7e17cebc80b81c4f609a95c24c2fdbbe6929ac4e0285cb8f654b56d78",
    sha256: "975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0",
  },
  {
    distribution: "mono-win64", receipt: "official-godot.json",
    archive: path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64.zip"),
    member: "Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe",
    archiveSha512: "4b99c9a34e585c64a3838f34b0e67e4e029c978ff1ac25d357be2449bd5fafafac068f2a37c0c16a00b771683259cf867bfd027cc1d9814dab631f4516382efd",
    sha256: "9dece0030aca9d4bb0d47f50ae8529cfaec6520eb7b3a7056193fb44e9e2fc27",
  },
];
const template = {
  distribution: "windows-release-x86_64", receipt: "official-export-template.json",
  archive: path.join(standardDir, "Godot_v4.6.2-stable_export_templates.tpz"),
  member: "templates/windows_release_x86_64.exe",
  archiveSha512: "ce6a91e8d86df3183452c5e40d75fa0faf94268257b1d3dc1e4538caa277ca7c0fd3d113f8104a5515c3af84d49c5cefc77d7d1e7847ba422413d5466feb49fd",
  sha256: "3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1",
};
const defaultEditor = () => process.env.GODOTTSX_OFFICIAL_GODOT_BIN || standardEditor;
const defaultTemplate = () => path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe");
const digest = (bytes, algorithm) => crypto.createHash(algorithm).update(bytes).digest("hex");

function installedRelease(component, selected) {
  const requested = path.resolve(root, selected);
  const label = component === "editor" ? "编辑器" : "Windows 模板";
  assert.ok(fs.statSync(requested, {throwIfNoEntry: false})?.isFile(), "缺少官方 Godot 4.6.2 " + label + "：" + requested);
  const binary = fs.realpathSync(requested);
  const sha256 = digest(fs.readFileSync(binary), "sha256");
  const release = (component === "editor" ? editors : [template]).find(item => item.sha256 === sha256);
  assert.ok(release, "官方 Godot 4.6.2 " + label + " SHA256 不匹配：" + binary);
  return {binary, sha256, release};
}

function inspect(component, selected) {
  const {binary, sha256, release} = installedRelease(component, selected);
  const provenancePath = path.join(receiptDir, release.receipt);
  const command = generator + " --" + component + ' "' + binary + '"';
  assert.ok(fs.existsSync(provenancePath), "缺少官方 Godot 回执 " + provenancePath + "\n请在仓库根目录运行 " + command);
  const receipt = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
  const isEditor = component === "editor";
  assert.equal(receipt.kind, isEditor ? "official-godot-release" : "official-godot-export-template-entry", provenancePath);
  assert.equal(receipt.releaseTag, tag, provenancePath);
  assert.equal(receipt.archiveSha512, release.archiveSha512, provenancePath);
  assert.equal(receipt.archiveEntryVerified, true, provenancePath);
  assert.equal(receipt.entry.name, release.member, provenancePath);
  assert.equal(receipt.officialEntrySha256, sha256, provenancePath);
  assert.equal(receipt.artifactSha256, sha256, provenancePath);
  if (!isEditor) {
    assert.equal(receipt.passed, true, provenancePath);
    assert.equal(receipt.installedSha256, sha256, provenancePath);
  }
  return {validationHostKind: "official-gdextension", commonHost: {path: binary, realPath: binary, sha256},
    commonHostProvenance: {...receipt, artifactPath: binary, installedPath: binary}, provenancePath};
}

function zipCrc32(bytes) {
  if (zlib.crc32) return zlib.crc32(bytes);
  // Node 20 predates zlib.crc32.
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function officialZipEntry(size, read, member) {
  // The pinned Windows 4.6.2 archives use classic ZIP and DEFLATE.
  assert.ok(size >= 22 && size < 0xffffffff);
  const tail = await read(Math.max(0, size - 65557), size - 1);
  let end = tail.length - 22;
  while (end >= 0 && !(tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length)) end--;
  assert.ok(end >= 0, "ZIP end record missing");
  const length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16);
  assert.ok(length > 0 && length < 4 * 1024 * 1024 && offset + length <= size);
  const directory = await read(offset, offset + length - 1);
  for (let pos = 0; pos < directory.length;) {
    assert.equal(directory.readUInt32LE(pos), 0x02014b50);
    const nameSize = directory.readUInt16LE(pos + 28);
    const next = pos + 46 + nameSize + directory.readUInt16LE(pos + 30) + directory.readUInt16LE(pos + 32);
    const name = directory.toString("utf8", pos + 46, pos + 46 + nameSize);
    if (name === member) {
      const compressedSize = directory.readUInt32LE(pos + 20), entrySize = directory.readUInt32LE(pos + 24);
      assert.equal(directory.readUInt16LE(pos + 10), 8);
      assert.ok(compressedSize > 0 && compressedSize < 192 * 1024 * 1024 && entrySize < 384 * 1024 * 1024);
      const headerOffset = directory.readUInt32LE(pos + 42);
      const header = await read(headerOffset, headerOffset + 29);
      assert.equal(header.readUInt32LE(0), 0x04034b50);
      const first = headerOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      assert.ok(first + compressedSize <= size);
      const compressed = await read(first, first + compressedSize - 1);
      const bytes = zlib.inflateRawSync(compressed, {maxOutputLength: entrySize});
      assert.equal(bytes.length, entrySize);
      const crc32 = directory.readUInt32LE(pos + 16);
      assert.equal(zipCrc32(bytes), crc32, member);
      return {entry: {name, size: entrySize, compressedSize, method: 8, offset: headerOffset, crc32},
        officialEntrySha256: digest(bytes, "sha256")};
    }
    pos = next;
  }
  throw new Error("官方发行包中缺少 " + member);
}

async function checkArchive(release) {
  const url = baseUrl + path.basename(release.archive);
  if (fs.existsSync(release.archive)) {
    const file = await fs.promises.open(release.archive, "r");
    try {
      const hash = crypto.createHash("sha512");
      for await (const chunk of file.createReadStream({autoClose: false})) hash.update(chunk);
      assert.equal(hash.digest("hex"), release.archiveSha512, release.archive + " SHA512");
      const size = (await file.stat()).size;
      const checked = await officialZipEntry(size, async (first, last) => {
        const data = Buffer.alloc(last - first + 1);
        let used = 0;
        while (used < data.length) {
          const {bytesRead} = await file.read(data, used, data.length - used, first + used);
          assert.ok(bytesRead > 0, release.archive);
          used += bytesRead;
        }
        return data;
      }, release.member);
      return {...checked, url, archivePath: release.archive, archiveBytes: size, archiveFullHashVerified: true};
    } finally {
      await file.close();
    }
  }
  const head = await fetch(url, {method: "HEAD", signal: AbortSignal.timeout(30000)});
  assert.equal(head.status, 200, url);
  const size = Number(head.headers.get("content-length"));
  async function downloadRange(first, last) {
    const response = await fetch(url, {headers: {Range: `bytes=${first}-${last}`, "Accept-Encoding": "identity"}, signal: AbortSignal.timeout(90000)});
    if (response.status !== 206) {
      await response.body?.cancel();
      throw Error("官方发行包未响应范围请求 " + response.status + " " + url);
    }
    assert.equal(response.headers.get("content-range"), `bytes ${first}-${last}/${size}`);
    assert.equal(Number(response.headers.get("content-length")), last - first + 1);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(data.length, last - first + 1);
    return data;
  }
  const checked = await officialZipEntry(size, async (first, last) => {
    const chunkSize = 2 * 1024 * 1024;
    const chunks = [];
    for (let start = first; start <= last;) {
      const group = [];
      for (let slot = 0; slot < 3 && start <= last; slot++, start += chunkSize) {
        group.push(downloadRange(start, Math.min(start + chunkSize - 1, last)));
      }
      chunks.push(...await Promise.all(group));
    }
    return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
  }, release.member);
  return {...checked, url, archiveBytes: size, archiveFullHashVerified: false};
}

async function generate(component, selected) {
  const {binary, sha256, release} = installedRelease(component, selected);
  const archive = await checkArchive(release);
  assert.equal(archive.officialEntrySha256, sha256, binary + " / " + release.member);
  const result = {...archive, passed: true, kind: component === "editor" ? "official-godot-release" : "official-godot-export-template-entry",
    releaseTag: tag, distribution: release.distribution, archiveSha512: release.archiveSha512,
    checksumUrl: baseUrl + "SHA512-SUMS.txt", archiveEntryVerified: true,
    artifactPath: binary, artifactSha256: sha256, installedPath: binary, installedSha256: sha256,
    engineBuilt: false, sharedHost: false, inputFingerprint: null};
  fs.mkdirSync(receiptDir, {recursive: true});
  const target = path.join(receiptDir, release.receipt);
  const pending = target + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(pending, JSON.stringify(result, null, 2) + "\n", {flag: "wx"});
    fs.renameSync(pending, target);
  } finally {
    fs.rmSync(pending, {force: true});
  }
  return target;
}

module.exports = {defaultEditor, defaultTemplate, template, generate, inspect};

if (require.main === module) (async () => {
  const {values} = parseArgs({options: {editor: {type: "string"}, template: {type: "string"}}});
  if (values.editor || !values.template) console.log(await generate("editor", values.editor || defaultEditor()));
  if (values.template || !values.editor) console.log(await generate("template", values.template || defaultTemplate()));
})().catch(error => {console.error(error); process.exitCode = 1;});
