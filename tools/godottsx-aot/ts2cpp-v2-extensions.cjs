"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const VALUE_STRUCT_TYPES = new Set(["Vector2", "Vector3", "Vector4", "Color"]);

function formatHexU64(bigVal) {
  return `0x${(BigInt(bigVal) & 0xffffffffffffffffn).toString(16).padStart(16, "0")}ull`;
}

function formatHexU32(u32Val) {
  return `0x${(u32Val >>> 0).toString(16).padStart(8, "0")}u`;
}

function createDeterministicPrng(seedBuffer) {
  const seed = Buffer.isBuffer(seedBuffer) && seedBuffer.length >= 16
    ? Buffer.from(seedBuffer)
    : crypto.createHash("sha256").update(String(seedBuffer || "godottsx-ts2cpp-v2")).digest();
  let counter = 0;
  let pool = Buffer.alloc(0);
  let offset = 0;

  function nextU32() {
    if (offset + 4 > pool.length) {
      const h = crypto.createHmac("sha256", seed);
      const ctrBuf = Buffer.alloc(4);
      ctrBuf.writeUInt32LE(counter >>> 0, 0);
      counter = (counter + 1) >>> 0;
      pool = h.update(ctrBuf).digest();
      offset = 0;
    }
    const val = pool.readUInt32LE(offset);
    offset += 4;
    return val >>> 0;
  }

  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = nextU32() % (i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  return { nextU32, shuffleInPlace };
}

// ============================================================================
// 1. 单包私钥随机洗牌裸 GDExtensionMethodBindPtr 槽位表生成器 (.rdata 零引擎英文名)
// ============================================================================
function createShuffledEngineSlotCollector(seedBytes) {
  const prng = createDeterministicPrng(seedBytes || crypto.randomBytes(32));
  const methodKeyToRecord = new Map(); // "Class::method::hash" -> { declaringClass, methodName, hash }
  const classNameSet = new Set();
  let finalized = null;

  function registerEngineMethod(declaringClass, methodName, compatibilityHash) {
    const key = `${declaringClass}::${methodName}::${compatibilityHash}`;
    classNameSet.add(declaringClass);
    if (!methodKeyToRecord.has(key)) {
      methodKeyToRecord.set(key, {
        key,
        declaringClass,
        methodName,
        hash: Number(compatibilityHash),
      });
    }
    return key;
  }

  function registerEngineClass(className) {
    classNameSet.add(className);
    return className;
  }

  function finalizeAndEmitCpp() {
    if (finalized) return finalized;

    const classList = prng.shuffleInPlace(Array.from(classNameSet));
    const classSlotByName = new Map();
    classList.forEach((cls, idx) => classSlotByName.set(cls, idx));

    const methodList = prng.shuffleInPlace(Array.from(methodKeyToRecord.values()));
    const methodSlotByKey = new Map();
    methodList.forEach((rec, idx) => methodSlotByKey.set(rec.key, idx));

    // 将所有类名与方法名加密进单一滚动异或字节池，确保编译后 PE/ELF .rdata 中 0 明文英文 API 名
    const encPoolBytes = [];
    const stringSlices = new Map(); // plainStr -> { offset, length, key0, key1 }

    function encodePlainString(plain) {
      if (stringSlices.has(plain)) return stringSlices.get(plain);
      const utf8 = Buffer.from(String(plain), "utf8");
      const offset = encPoolBytes.length;
      const length = utf8.length;
      const key0 = (prng.nextU32() | 1) >>> 0;
      const key1 = (prng.nextU32() | 7) >>> 0;
      let s = key0;
      for (let i = 0; i < length; i += 1) {
        s = (Math.imul(s, 0x9e3779b1) + key1 + i) >>> 0;
        const mask = ((s >>> 15) ^ (s >>> 6) ^ s) & 0xff;
        encPoolBytes.push((utf8[i] ^ mask) & 0xff);
      }
      const meta = { offset, length, key0, key1 };
      stringSlices.set(plain, meta);
      return meta;
    }

    const classDescs = classList.map((cls) => encodePlainString(cls));
    const hashXorKey = ((prng.nextU32() << 1) | 1) >>> 0;
    const hashXorKeyHi = prng.nextU32() >>> 0;
    const hashMask64 = (BigInt(hashXorKeyHi) << 32n) | BigInt(hashXorKey);

    const methodDescs = methodList.map((rec) => {
      const clsSlot = classSlotByName.get(rec.declaringClass);
      const mSlice = encodePlainString(rec.methodName);
      const maskedHash64 = BigInt.asUintN(64, BigInt.asIntN(64, BigInt(rec.hash)) ^ hashMask64);
      return {
        clsSlot,
        mSlice,
        maskedHash64,
      };
    });

    const poolLen = Math.max(1, encPoolBytes.length);
    const poolHex = encPoolBytes.length > 0
      ? encPoolBytes.map((b) => `0x${b.toString(16).padStart(2, "0")}`).join(", ")
      : "0x00";

    const cppLines = [
      "#include <godot_cpp/core/engine_ptrcall.hpp>",
      "#include <godot_cpp/core/method_ptrcall.hpp>",
      "#include <atomic>",
      "namespace {",
      "struct GtxEncSliceDesc { uint32_t offset; uint16_t length; uint32_t k0; uint32_t k1; };",
      "struct GtxEncMbDesc { uint16_t cls_slot; GtxEncSliceDesc method_str; uint64_t masked_hash; };",
      `static constexpr uint8_t kGtxShuffledStrPool[${poolLen}] = { ${poolHex} };`,
      `static volatile uint64_t g_gtx_mb_hash_mask = ${formatHexU64(hashMask64)};`,
    ];

    if (classDescs.length > 0) {
      cppLines.push(
        `static constexpr GtxEncSliceDesc kGtxShuffledClasses[${classDescs.length}] = {`,
        ...classDescs.map(
          (c) => `  { ${c.offset}u, ${c.length}u, ${formatHexU32(c.key0)}, ${formatHexU32(c.key1)} },`,
        ),
        "};",
        `static std::atomic<void *> g_gtx_cls_tags[${classDescs.length}]{};`,
      );
    } else {
      cppLines.push(
        "static constexpr GtxEncSliceDesc kGtxShuffledClasses[1] = { { 0u, 0u, 1u, 1u } };",
        "static std::atomic<void *> g_gtx_cls_tags[1]{};",
      );
    }

    if (methodDescs.length > 0) {
      cppLines.push(
        `static constexpr GtxEncMbDesc kGtxShuffledMethods[${methodDescs.length}] = {`,
        ...methodDescs.map(
          (m) =>
            `  { ${m.clsSlot}u, { ${m.mSlice.offset}u, ${m.mSlice.length}u, ${formatHexU32(m.mSlice.key0)}, ${formatHexU32(m.mSlice.key1)} }, ${formatHexU64(m.maskedHash64)} },`,
        ),
        "};",
        `static std::atomic<GDExtensionMethodBindPtr> g_gtx_mb_table[${methodDescs.length}]{};`,
      );
    } else {
      cppLines.push(
        "static constexpr GtxEncMbDesc kGtxShuffledMethods[1] = { { 0u, { 0u, 0u, 1u, 1u }, 0ull } };",
        "static std::atomic<GDExtensionMethodBindPtr> g_gtx_mb_table[1]{};",
      );
    }

    cppLines.push(
      "static ::godot::StringName gtx_decrypt_slice_sn(const GtxEncSliceDesc &d) noexcept {",
      "  char stack_buf[128];",
      "  const size_t n = d.length < 127u ? static_cast<size_t>(d.length) : 127u;",
      "  uint32_t s = d.k0;",
      "  for (size_t i = 0; i < n; ++i) {",
      "    s = static_cast<uint32_t>(uint64_t(s) * 0x9e3779b1ull + uint64_t(d.k1) + uint64_t(i));",
      "    const uint8_t m = static_cast<uint8_t>(((s >> 15u) ^ (s >> 6u) ^ s) & 0xffu);",
      "    stack_buf[i] = static_cast<char>(kGtxShuffledStrPool[d.offset + i] ^ m);",
      "  }",
      "  stack_buf[n] = '\\0';",
      "  ::godot::StringName sn(stack_buf);",
      "  ::godot::godottsx_secure_zero_memory(stack_buf, sizeof(stack_buf));",
      "  return sn;",
      "}",
      "static void *gtx_resolve_cls_tag_slot(uint32_t cls_slot) noexcept {",
      "  void *cached = g_gtx_cls_tags[cls_slot].load(std::memory_order_acquire);",
      "  if (cached != nullptr) return cached;",
      "  ::godot::StringName cls_sn = gtx_decrypt_slice_sn(kGtxShuffledClasses[cls_slot]);",
      "  void *tag = ::godot::gdextension_interface::classdb_get_class_tag(cls_sn._native_ptr());",
      "  g_gtx_cls_tags[cls_slot].store(tag, std::memory_order_release);",
      "  return tag;",
      "}",
      "static GDExtensionMethodBindPtr gtx_resolve_mb_slot(uint32_t mb_slot) noexcept {",
      "  GDExtensionMethodBindPtr cached = g_gtx_mb_table[mb_slot].load(std::memory_order_acquire);",
      "  if (cached != nullptr) return cached;",
      "  const GtxEncMbDesc &desc = kGtxShuffledMethods[mb_slot];",
      "  ::godot::StringName cls_sn = gtx_decrypt_slice_sn(kGtxShuffledClasses[desc.cls_slot]);",
      "  ::godot::StringName m_sn = gtx_decrypt_slice_sn(desc.method_str);",
      "  const int64_t compat_hash = static_cast<int64_t>(desc.masked_hash ^ g_gtx_mb_hash_mask);",
      "  GDExtensionMethodBindPtr mb = ::godot::gdextension_interface::classdb_get_method_bind(cls_sn._native_ptr(), m_sn._native_ptr(), compat_hash);",
      "  g_gtx_mb_table[mb_slot].store(mb, std::memory_order_release);",
      "  return mb;",
      "}",
      "inline void *gtx_extract_checked_godot_owner(::godot::Object *obj, uint32_t cls_slot, bool guaranteed_owner) noexcept {",
      "  if (obj == nullptr) return nullptr;",
      "  void *raw_owner = nullptr;",
      "  ::godot::PtrToArg<::godot::Object *>::encode(obj, &raw_owner);",
      "  if (raw_owner == nullptr) return nullptr;",
      "  if (guaranteed_owner) return raw_owner;",
      "  void *tag = gtx_resolve_cls_tag_slot(cls_slot);",
      "  return tag != nullptr ? ::godot::gdextension_interface::object_cast_to(raw_owner, tag) : nullptr;",
      "}",
      "inline GtxAotObj gtx_instantiate_cls_slot(uint32_t cls_slot) noexcept {",
      "  ::godot::StringName cls_sn = gtx_decrypt_slice_sn(kGtxShuffledClasses[cls_slot]);",
      "  return gtx_aot_instantiate(cls_sn);",
      "}",
      "} // namespace",
      "",
    );

    finalized = {
      methodSlotCount: methodList.length,
      classSlotCount: classList.length,
      classSlotByName,
      methodSlotByKey,
      cppPreamble: cppLines.join("\n"),
    };
    return finalized;
  }

  return {
    registerEngineMethod,
    registerEngineClass,
    finalizeAndEmitCpp,
  };
}

// 生成 TS2CPP v2 容器（Map/Set/UserClass）与跨 @gdclass 原生实例直调表 C++20 底座
function buildTs2CppV2ContainersPreambleCpp() {
  return [
    "#include <memory>",
    "#include <mutex>",
    "#include <unordered_map>",
    "#include <unordered_set>",
    "#include <utility>",
    "namespace {",
    "struct GtxMapHash final {",
    "  size_t operator()(double v) const noexcept {",
    "    if (v == 0.0) return 0u;",
    "    uint64_t bits = 0;",
    "    std::memcpy(&bits, &v, sizeof(double));",
    "    return static_cast<size_t>(bits ^ (bits >> 32u));",
    "  }",
    "  size_t operator()(const ::godot::String &s) const noexcept {",
    "    return static_cast<size_t>(s.hash());",
    "  }",
    "};",
    "struct GtxMapEq final {",
    "  bool operator()(double a, double b) const noexcept { return a == b; }",
    "  bool operator()(const ::godot::String &a, const ::godot::String &b) const noexcept { return a == b; }",
    "};",
    "template <typename K, typename V>",
    "using GtxAotMap = std::shared_ptr<std::unordered_map<K, V, GtxMapHash, GtxMapEq>>;",
    "template <typename K, typename V>",
    "inline GtxAotMap<K, V> gtx_make_map() { return std::make_shared<std::unordered_map<K, V, GtxMapHash, GtxMapEq>>(); }",
    "template <typename K, typename V>",
    "inline GtxAotMap<K, V> gtx_map_set(const GtxAotMap<K, V> &m, const K &k, const V &v) {",
    "  if (m) (*m)[k] = v;",
    "  return m;",
    "}",
    "template <typename K, typename V>",
    "inline bool gtx_map_has(const GtxAotMap<K, V> &m, const K &k) noexcept {",
    "  return m && m->find(k) != m->end();",
    "}",
    "template <typename K, typename V>",
    "inline bool gtx_map_del(const GtxAotMap<K, V> &m, const K &k) noexcept {",
    "  return m ? (m->erase(k) > 0u) : false;",
    "}",
    "template <typename K, typename V>",
    "inline void gtx_map_clear(const GtxAotMap<K, V> &m) noexcept {",
    "  if (m) m->clear();",
    "}",
    "template <typename K, typename V>",
    "inline double gtx_map_size(const GtxAotMap<K, V> &m) noexcept {",
    "  return m ? static_cast<double>(m->size()) : 0.0;",
    "}",
    "template <typename K, typename V, typename FallbackFn>",
    "inline V gtx_map_get_or(const GtxAotMap<K, V> &m, const K &k, FallbackFn &&fb) {",
    "  if (m) {",
    "    auto it = m->find(k);",
    "    if (it != m->end()) return it->second;",
    "  }",
    "  return fb();",
    "}",
    "template <typename T>",
    "using GtxAotSet = std::shared_ptr<std::unordered_set<T, GtxMapHash, GtxMapEq>>;",
    "template <typename T>",
    "inline GtxAotSet<T> gtx_make_set() { return std::make_shared<std::unordered_set<T, GtxMapHash, GtxMapEq>>(); }",
    "template <typename T>",
    "inline GtxAotSet<T> gtx_set_add(const GtxAotSet<T> &s, const T &v) {",
    "  if (s) s->insert(v);",
    "  return s;",
    "}",
    "template <typename T>",
    "inline bool gtx_set_has(const GtxAotSet<T> &s, const T &v) noexcept {",
    "  return s && s->find(v) != s->end();",
    "}",
    "template <typename T>",
    "inline bool gtx_set_del(const GtxAotSet<T> &s, const T &v) noexcept {",
    "  return s ? (s->erase(v) > 0u) : false;",
    "}",
    "template <typename T>",
    "inline void gtx_set_clear(const GtxAotSet<T> &s) noexcept {",
    "  if (s) s->clear();",
    "}",
    "template <typename T>",
    "inline double gtx_set_size(const GtxAotSet<T> &s) noexcept {",
    "  return s ? static_cast<double>(s->size()) : 0.0;",
    "}",
    "template <typename T>",
    "inline bool gtx_vec_includes(const std::vector<T> &v, const T &needle) noexcept {",
    "  for (const auto &item : v) { if (item == needle) return true; }",
    "  return false;",
    "}",
    "template <typename T>",
    "inline double gtx_vec_index_of(const std::vector<T> &v, const T &needle) noexcept {",
    "  for (size_t i = 0; i < v.size(); ++i) { if (v[i] == needle) return static_cast<double>(i); }",
    "  return -1.0;",
    "}",
    "} // namespace",
    "",
  ].join("\n");
}

// ============================================================================
// 2. 纯 Node.js COFF (.obj) 与 ELF64 (.o) 函数符号提取与确定性随机混排 (/ORDER & --symbol-ordering-file)
// ============================================================================
function extractCoffExternalFunctionSymbols(objFilePath) {
  let buf;
  try {
    buf = fs.readFileSync(objFilePath);
  } catch {
    return [];
  }
  if (buf.length < 20) return [];
  const machine = buf.readUInt16LE(0);
  // 排除匿名 LTCG/import object (0x0000 / 0xffff)
  if (machine !== 0x8664 && machine !== 0xaa64 && machine !== 0x014c) return [];
  const ptrToSymbolTable = buf.readUInt32LE(8);
  const numberOfSymbols = buf.readUInt32LE(12);
  if (ptrToSymbolTable === 0 || numberOfSymbols === 0) return [];
  const symTableEnd = ptrToSymbolTable + numberOfSymbols * 18;
  if (symTableEnd + 4 > buf.length) return [];
  const stringTableOffset = symTableEnd;
  const stringTableSize = buf.readUInt32LE(stringTableOffset);

  const symbols = [];
  let idx = 0;
  while (idx < numberOfSymbols) {
    const entryOff = ptrToSymbolTable + idx * 18;
    const sectionNumber = buf.readInt16LE(entryOff + 12);
    const type = buf.readUInt16LE(entryOff + 14);
    const storageClass = buf[entryOff + 16];
    const numAux = buf[entryOff + 17];

    // SectionNumber > 0 表示当前 .obj 定义的符号；type === 0x20 表示函数 (DT_FUNCTION)；storageClass === 2 为 IMAGE_SYM_CLASS_EXTERNAL
    if (sectionNumber > 0 && type === 0x20 && storageClass === 2) {
      let name = "";
      const zeroes = buf.readUInt32LE(entryOff);
      if (zeroes === 0) {
        const strOff = buf.readUInt32LE(entryOff + 4);
        if (strOff >= 4 && strOff < stringTableSize && stringTableOffset + strOff < buf.length) {
          let end = stringTableOffset + strOff;
          while (end < buf.length && buf[end] !== 0) end += 1;
          name = buf.subarray(stringTableOffset + strOff, end).toString("utf8");
        }
      } else {
        let end = entryOff;
        while (end < entryOff + 8 && buf[end] !== 0) end += 1;
        name = buf.subarray(entryOff, end).toString("utf8");
      }
      if (name && !/[\r\n\s]/.test(name)) {
        symbols.push(name);
      }
    }
    idx += 1 + numAux;
  }
  return symbols;
}

function extractElf64DefinedFunctionSymbols(objFilePath) {
  let buf;
  try {
    buf = fs.readFileSync(objFilePath);
  } catch {
    return [];
  }
  // ELF64 little-endian magic: 0x7f 'E' 'L' 'F', class=2 (64-bit), data=1 (LE)
  if (
    buf.length < 64 ||
    buf[0] !== 0x7f ||
    buf[1] !== 0x45 ||
    buf[2] !== 0x4c ||
    buf[3] !== 0x46 ||
    buf[4] !== 2 ||
    buf[5] !== 1
  ) {
    return [];
  }
  const shoff = Number(buf.readBigUInt64LE(40));
  const shentsize = buf.readUInt16LE(58);
  const shnum = buf.readUInt16LE(60);
  if (!shoff || !shentsize || !shnum || shoff + shnum * shentsize > buf.length) return [];

  const symbols = [];
  for (let s = 0; s < shnum; s += 1) {
    const sh = shoff + s * shentsize;
    const shType = buf.readUInt32LE(sh + 4);
    // SHT_SYMTAB === 2
    if (shType !== 2) continue;
    const symOffset = Number(buf.readBigUInt64LE(sh + 24));
    const symSize = Number(buf.readBigUInt64LE(sh + 32));
    const strTabIdx = buf.readUInt32LE(sh + 40);
    const symEntSize = Number(buf.readBigUInt64LE(sh + 56)) || 24;
    if (strTabIdx >= shnum || symOffset + symSize > buf.length) continue;

    const strSh = shoff + strTabIdx * shentsize;
    const strOffset = Number(buf.readBigUInt64LE(strSh + 24));
    const strSize = Number(buf.readBigUInt64LE(strSh + 32));
    if (strOffset + strSize > buf.length) continue;

    const count = Math.floor(symSize / symEntSize);
    for (let i = 1; i < count; i += 1) {
      const ent = symOffset + i * symEntSize;
      const stName = buf.readUInt32LE(ent);
      const stInfo = buf[ent + 4];
      const stShndx = buf.readUInt16LE(ent + 6);
      const stType = stInfo & 0x0f;
      // STT_FUNC === 2, SHN_UNDEF === 0
      if (stType === 2 && stShndx !== 0 && stName > 0 && stName < strSize) {
        let end = strOffset + stName;
        while (end < strOffset + strSize && buf[end] !== 0) end += 1;
        const symName = buf.subarray(strOffset + stName, end).toString("utf8");
        if (symName && !symName.startsWith("$") && !/[\r\n\s]/.test(symName)) {
          symbols.push(symName);
        }
      }
    }
  }
  return symbols;
}

function buildShuffledLinkerPlan({ platform, objectPaths, seedBuffer }) {
  const prng = createDeterministicPrng(
    crypto
      .createHash("sha256")
      .update(seedBuffer || Buffer.from("godottsx-link-order-v2"))
      .update(platform || "windows")
      .digest(),
  );

  // 1. 随机混排输入目标文件顺序（打散各编译单元静态/内部段物理排列）
  const shuffledObjects = prng.shuffleInPlace(objectPaths.slice());

  // 2. 提取全部已定义函数符号并全量随机洗牌（生成 MSVC /ORDER 与 LLVM --symbol-ordering-file）
  const seen = new Set();
  const allFuncSymbols = [];
  for (const obj of shuffledObjects) {
    const extracted =
      platform === "windows"
        ? extractCoffExternalFunctionSymbols(obj)
        : extractElf64DefinedFunctionSymbols(obj);
    for (const sym of extracted) {
      if (!seen.has(sym)) {
        seen.add(sym);
        allFuncSymbols.push(sym);
      }
    }
  }
  prng.shuffleInPlace(allFuncSymbols);

  return {
    shuffledObjects,
    orderedFunctionSymbols: allFuncSymbols,
  };
}

// ============================================================================
// 3. TS2CPP v2 静态枚举、常量与强类型辅助数据类 / 模块全程序预分析器
// ============================================================================
function countSourceLines(text) {
  const s = String(text || "");
  if (!s.trim()) return 0;
  return s.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    return t.length > 0 && !t.startsWith("//");
  }).length;
}

function evaluateStaticEnumDeclaration(ts, enumDecl) {
  const members = new Map();
  let nextNumeric = 0;
  for (const m of enumDecl.members) {
    const mName = ts.isIdentifier(m.name) || ts.isStringLiteral(m.name) ? m.name.text : "";
    if (!mName) return null;
    if (!m.initializer) {
      if (nextNumeric === null) return null;
      members.set(mName, { kind: "number", value: nextNumeric });
      nextNumeric += 1;
      continue;
    }
    const init = m.initializer;
    if (ts.isNumericLiteral(init)) {
      const v = Number(init.text);
      members.set(mName, { kind: "number", value: v });
      nextNumeric = v + 1;
      continue;
    }
    if (
      ts.isPrefixUnaryExpression(init) &&
      init.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(init.operand)
    ) {
      const v = -Number(init.operand.text);
      members.set(mName, { kind: "number", value: v });
      nextNumeric = v + 1;
      continue;
    }
    if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
      members.set(mName, { kind: "string", value: init.text });
      nextNumeric = null;
      continue;
    }
    // 支持简单位运算枚举 (1 << 2)
    if (
      ts.isBinaryExpression(init) &&
      init.operatorToken.kind === ts.SyntaxKind.LessThanLessThanToken &&
      ts.isNumericLiteral(init.left) &&
      ts.isNumericLiteral(init.right)
    ) {
      const v = (Number(init.left.text) | 0) << (Number(init.right.text) & 31);
      members.set(mName, { kind: "number", value: v });
      nextNumeric = v + 1;
      continue;
    }
    return null;
  }
  const hasString = Array.from(members.values()).some((v) => v.kind === "string");
  const hasNumber = Array.from(members.values()).some((v) => v.kind === "number");
  if (hasString && hasNumber) return null; // 混合异构 enum 保持回退 V8
  return {
    name: enumDecl.name.text,
    valueKind: hasString ? "string" : "number",
    members,
  };
}

function evaluateStaticTopLevelConst(ts, varDecl, knownEnumsMap) {
  if (!ts.isIdentifier(varDecl.name) || !varDecl.initializer) return null;
  const init = varDecl.initializer;
  if (ts.isNumericLiteral(init)) {
    return { kind: "number", value: Number(init.text) };
  }
  if (
    ts.isPrefixUnaryExpression(init) &&
    init.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(init.operand)
  ) {
    return { kind: "number", value: -Number(init.operand.text) };
  }
  if (init.kind === ts.SyntaxKind.TrueKeyword) return { kind: "boolean", value: true };
  if (init.kind === ts.SyntaxKind.FalseKeyword) return { kind: "boolean", value: false };
  if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
    return { kind: "string", value: init.text };
  }
  if (
    ts.isPropertyAccessExpression(init) &&
    ts.isIdentifier(init.expression) &&
    knownEnumsMap &&
    knownEnumsMap.has(init.expression.text)
  ) {
    const enumInfo = knownEnumsMap.get(init.expression.text);
    return enumInfo.members.get(init.name.text) || null;
  }
  return null;
}

const VECTOR_STATIC_CONST_CODE = Object.freeze({
  Vector2: {
    ZERO: "::godot::Vector2(0.0f, 0.0f)",
    ONE: "::godot::Vector2(1.0f, 1.0f)",
    UP: "::godot::Vector2(0.0f, -1.0f)",
    DOWN: "::godot::Vector2(0.0f, 1.0f)",
    LEFT: "::godot::Vector2(-1.0f, 0.0f)",
    RIGHT: "::godot::Vector2(1.0f, 0.0f)",
  },
  Vector3: {
    ZERO: "::godot::Vector3(0.0f, 0.0f, 0.0f)",
    ONE: "::godot::Vector3(1.0f, 1.0f, 1.0f)",
    UP: "::godot::Vector3(0.0f, 1.0f, 0.0f)",
    DOWN: "::godot::Vector3(0.0f, -1.0f, 0.0f)",
    LEFT: "::godot::Vector3(-1.0f, 0.0f, 0.0f)",
    RIGHT: "::godot::Vector3(1.0f, 0.0f, 0.0f)",
    FORWARD: "::godot::Vector3(0.0f, 0.0f, -1.0f)",
    BACK: "::godot::Vector3(0.0f, 0.0f, 1.0f)",
  },
  Color: {
    WHITE: "::godot::Color(1.0f, 1.0f, 1.0f, 1.0f)",
    BLACK: "::godot::Color(0.0f, 0.0f, 0.0f, 1.0f)",
    RED: "::godot::Color(1.0f, 0.0f, 0.0f, 1.0f)",
    GREEN: "::godot::Color(0.0f, 1.0f, 0.0f, 1.0f)",
    BLUE: "::godot::Color(0.0f, 0.0f, 1.0f, 1.0f)",
    TRANSPARENT: "::godot::Color(1.0f, 1.0f, 1.0f, 0.0f)",
  },
});

function tryCompileStructMethodCall(structName, recvCode, methodName, compiledArgs, coerceToNumberCode) {
  if (!VALUE_STRUCT_TYPES.has(structName)) return null;
  if (methodName === "add" && compiledArgs.length === 1 && compiledArgs[0].desc.structName === structName) {
    return { code: `((${recvCode}) + (${compiledArgs[0].code}))`, desc: { kind: "struct", structName } };
  }
  if (methodName === "sub" && compiledArgs.length === 1 && compiledArgs[0].desc.structName === structName) {
    return { code: `((${recvCode}) - (${compiledArgs[0].code}))`, desc: { kind: "struct", structName } };
  }
  if ((methodName === "scale" || methodName === "mulScalar") && compiledArgs.length === 1) {
    const s = `static_cast<float>(${coerceToNumberCode(compiledArgs[0])})`;
    return { code: `((${recvCode}) * ${s})`, desc: { kind: "struct", structName } };
  }
  if (methodName === "div" && compiledArgs.length === 1 && compiledArgs[0].desc.kind === "number") {
    const s = `static_cast<float>(${coerceToNumberCode(compiledArgs[0])})`;
    return { code: `((${recvCode}) / ${s})`, desc: { kind: "struct", structName } };
  }
  if (methodName === "length" && compiledArgs.length === 0) {
    return { code: `static_cast<double>((${recvCode}).length())`, desc: { kind: "number" } };
  }
  if (
    (methodName === "lengthSquared" || methodName === "length_squared") &&
    compiledArgs.length === 0
  ) {
    return { code: `static_cast<double>((${recvCode}).length_squared())`, desc: { kind: "number" } };
  }
  if (methodName === "normalized" && compiledArgs.length === 0) {
    return { code: `(${recvCode}).normalized()`, desc: { kind: "struct", structName } };
  }
  if (methodName === "abs" && compiledArgs.length === 0 && structName !== "Color") {
    return { code: `(${recvCode}).abs()`, desc: { kind: "struct", structName } };
  }
  if (methodName === "floor" && compiledArgs.length === 0 && structName !== "Color") {
    return { code: `(${recvCode}).floor()`, desc: { kind: "struct", structName } };
  }
  if (methodName === "ceil" && compiledArgs.length === 0 && structName !== "Color") {
    return { code: `(${recvCode}).ceil()`, desc: { kind: "struct", structName } };
  }
  if (methodName === "dot" && compiledArgs.length === 1 && compiledArgs[0].desc.structName === structName) {
    return { code: `static_cast<double>((${recvCode}).dot(${compiledArgs[0].code}))`, desc: { kind: "number" } };
  }
  if (
    methodName === "cross" &&
    structName === "Vector3" &&
    compiledArgs.length === 1 &&
    compiledArgs[0].desc.structName === "Vector3"
  ) {
    return { code: `(${recvCode}).cross(${compiledArgs[0].code})`, desc: { kind: "struct", structName: "Vector3" } };
  }
  if (
    (methodName === "distanceTo" || methodName === "distance_to") &&
    compiledArgs.length === 1 &&
    compiledArgs[0].desc.structName === structName
  ) {
    return {
      code: `static_cast<double>((${recvCode}).distance_to(${compiledArgs[0].code}))`,
      desc: { kind: "number" },
    };
  }
  if (
    (methodName === "distanceSquaredTo" || methodName === "distance_squared_to") &&
    compiledArgs.length === 1 &&
    compiledArgs[0].desc.structName === structName
  ) {
    return {
      code: `static_cast<double>((${recvCode}).distance_squared_to(${compiledArgs[0].code}))`,
      desc: { kind: "number" },
    };
  }
  if (
    methodName === "lerp" &&
    compiledArgs.length === 2 &&
    compiledArgs[0].desc.structName === structName
  ) {
    const t = `static_cast<float>(${coerceToNumberCode(compiledArgs[1])})`;
    return {
      code: `(${recvCode}).lerp(${compiledArgs[0].code}, ${t})`,
      desc: { kind: "struct", structName },
    };
  }
  return null;
}

module.exports = {
  createDeterministicPrng,
  createShuffledEngineSlotCollector,
  buildTs2CppV2ContainersPreambleCpp,
  extractCoffExternalFunctionSymbols,
  extractElf64DefinedFunctionSymbols,
  buildShuffledLinkerPlan,
  countSourceLines,
  evaluateStaticEnumDeclaration,
  evaluateStaticTopLevelConst,
  VECTOR_STATIC_CONST_CODE,
  tryCompileStructMethodCall,
};
