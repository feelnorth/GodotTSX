#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const zlib = require("node:zlib");

function createPackagedExecutableEvidence({ platform, artifactPath }) {
  const executable = scanPackagedExecutable(artifactPath, platform);
  if (!executable) {
    throw new Error(`${platform}.artifact must contain an app executable Mach-O entry.`);
  }
  const architectures = readMachOArchitectures(executable.content);
  if (platform === "ios" && !architectures.includes("arm64")) {
    throw new Error("ios.artifact must contain an arm64 Mach-O executable.");
  }
  if (platform === "macos" && (!architectures.includes("x64") || !architectures.includes("arm64"))) {
    throw new Error("macos.artifact must contain a universal x64 + arm64 Mach-O executable.");
  }
  return {
    path: executable.path,
    sha256: sha256Buffer(executable.content),
    sizeBytes: executable.content.length,
    architectures,
  };
}

function validatePackagedExecutableEvidence({ platform, artifactPath, packagedExecutable }) {
  if (!packagedExecutable || typeof packagedExecutable !== "object") {
    throw new Error(`${platform}.packagedExecutable must be provided.`);
  }
  assertRequiredString(packagedExecutable.path, `${platform}.packagedExecutable.path`);
  assertRequiredString(packagedExecutable.sha256, `${platform}.packagedExecutable.sha256`);
  assertSha256(packagedExecutable.sha256, `${platform}.packagedExecutable.sha256`);
  if (!Number.isFinite(Number(packagedExecutable.sizeBytes)) || Number(packagedExecutable.sizeBytes) <= 0) {
    throw new Error(`${platform}.packagedExecutable.sizeBytes must be a positive number.`);
  }
  if (!Array.isArray(packagedExecutable.architectures) || packagedExecutable.architectures.length === 0) {
    throw new Error(`${platform}.packagedExecutable.architectures must be a non-empty array.`);
  }

  const actual = createPackagedExecutableEvidence({ platform, artifactPath });
  assertEqual(packagedExecutable.path, actual.path, `${platform}.packagedExecutable.path`);
  assertEqual(packagedExecutable.sha256, actual.sha256, `${platform}.packagedExecutable.sha256`);
  assertEqual(Number(packagedExecutable.sizeBytes), actual.sizeBytes, `${platform}.packagedExecutable.sizeBytes`);
  assertArrayEqual(packagedExecutable.architectures, actual.architectures, `${platform}.packagedExecutable.architectures`);
  return actual;
}

function scanPackagedExecutable(filePath, platform) {
  const buffer = fs.readFileSync(filePath);
  let offset = 0;

  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) {
      break;
    }

    const compressionMethod = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const fileNameLength = buffer.readUInt16LE(offset + 26);
    const extraFieldLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + fileNameLength;
    if (nameEnd > buffer.length) {
      break;
    }
    const entryName = buffer.toString("utf8", nameStart, nameEnd).replace(/\\/g, "/");
    const dataOffset = nameEnd + extraFieldLength;
    const nextOffset = dataOffset + compressedSize;
    if (nextOffset > buffer.length) {
      break;
    }

    if (isAppExecutableZipEntry(platform, entryName)) {
      return {
        path: entryName,
        content: readZipEntryData(buffer.subarray(dataOffset, nextOffset), compressionMethod),
      };
    }

    offset = nextOffset;
  }

  return null;
}

function isAppExecutableZipEntry(platform, entryName) {
  if (platform === "ios") {
    return /^Payload\/[^/]+\.app\/[^/.][^/]*$/.test(entryName);
  }
  return /^[^/]+\.app\/Contents\/MacOS\/[^/.][^/]*$/.test(entryName);
}

function readZipEntryData(data, compressionMethod) {
  if (compressionMethod === 0) {
    return data;
  }
  if (compressionMethod === 8) {
    return zlib.inflateRawSync(data);
  }
  throw new Error(`unsupported_zip_compression:${compressionMethod}`);
}

function readMachOArchitectures(buffer) {
  if (buffer.length < 8) {
    return [];
  }
  const littleMagic = buffer.readUInt32LE(0);
  const bigMagic = buffer.readUInt32BE(0);
  if (bigMagic === 0xcafebabe || bigMagic === 0xcafebabf) {
    const count = buffer.readUInt32BE(4);
    const architectures = [];
    for (let index = 0; index < count; index += 1) {
      const offset = 8 + index * 20;
      if (offset + 4 > buffer.length) {
        break;
      }
      const architecture = cpuTypeToArchitecture(buffer.readUInt32BE(offset));
      if (architecture && !architectures.includes(architecture)) {
        architectures.push(architecture);
      }
    }
    return architectures;
  }
  if (littleMagic === 0xfeedfacf || littleMagic === 0xfeedface) {
    const architecture = cpuTypeToArchitecture(buffer.readUInt32LE(4));
    return architecture ? [architecture] : [];
  }
  if (bigMagic === 0xfeedfacf || bigMagic === 0xfeedface) {
    const architecture = cpuTypeToArchitecture(buffer.readUInt32BE(4));
    return architecture ? [architecture] : [];
  }
  return [];
}

function cpuTypeToArchitecture(cpuType) {
  if (cpuType === 0x01000007) return "x64";
  if (cpuType === 0x0100000c) return "arm64";
  return "";
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function assertRequiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be provided.`);
  }
}

function assertSha256(value, label) {
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} must be a 64 character SHA256.`);
  }
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertArrayEqual(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((item, index) => item !== expected[index])) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

module.exports = {
  createPackagedExecutableEvidence,
  readMachOArchitectures,
  scanPackagedExecutable,
  validatePackagedExecutableEvidence,
};
