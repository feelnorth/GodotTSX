#!/usr/bin/env python
import hashlib
import struct
import sys


def recompute_pe_checksum(buf: bytearray, checksum_offset: int) -> int:
    struct.pack_into("<I", buf, checksum_offset, 0)
    length = len(buf)
    acc = 0
    full_len = length & ~1
    # Sum 16-bit little-endian words in chunks for speed on ~60MB DLLs
    mv = memoryview(buf)
    chunk_size = 65536
    for pos in range(0, full_len, chunk_size):
        end = min(pos + chunk_size, full_len)
        words = struct.unpack_from(f"<{(end - pos) // 2}H", mv, pos)
        acc += sum(words)
        acc = (acc & 0xFFFFFFFF) + (acc >> 32)
    if length & 1:
        acc += buf[length - 1]
    while acc >> 16:
        acc = (acc & 0xFFFF) + (acc >> 16)
    return (acc + length) & 0xFFFFFFFF


def strip_pe_exports_keep_only(dll_path: str, keep_symbol: str) -> None:
    with open(dll_path, "rb") as f:
        buf = bytearray(f.read())

    if len(buf) < 512 or buf[0:2] != b"MZ":
        raise RuntimeError(f"Invalid DOS header in {dll_path}")

    pe_off = struct.unpack_from("<I", buf, 0x3C)[0]
    if buf[pe_off : pe_off + 4] != b"PE\x00\x00":
        raise RuntimeError(f"Invalid NT signature in {dll_path}")

    num_sections = struct.unpack_from("<H", buf, pe_off + 6)[0]
    opt_hdr_size = struct.unpack_from("<H", buf, pe_off + 20)[0]
    opt_off = pe_off + 24
    opt_magic = struct.unpack_from("<H", buf, opt_off)[0]
    if opt_magic != 0x020B:
        raise RuntimeError(f"Expected PE32+ (0x020B) in {dll_path}, got {hex(opt_magic)}")

    # Scrub PE TimeDateStamp in COFF header as well
    struct.pack_into("<I", buf, pe_off + 8, 0)

    sections = []
    rdata_ranges = []
    sec_table_off = opt_off + opt_hdr_size
    for i in range(num_sections):
        so = sec_table_off + i * 40
        sec_name = bytes(buf[so : so + 8]).rstrip(b"\x00")
        vsize, va, rsize, raw_ptr = struct.unpack_from("<IIII", buf, so + 8)
        chars = struct.unpack_from("<I", buf, so + 36)[0]
        sections.append((va, vsize, raw_ptr, rsize))
        # Scrub non-executable data sections (.rdata and .data) so both V8::version_string_ and snapshot_blob stay in sync
        if sec_name in (b".rdata", b".data") and (chars & 0x20000000) == 0:
            if raw_ptr > 0 and rsize > 0 and raw_ptr + rsize <= len(buf):
                rdata_ranges.append((raw_ptr, raw_ptr + rsize))

    def rva_to_off(rva: int):
        for va, vsize, raw_ptr, rsize in sections:
            span = max(vsize, rsize)
            if va <= rva < va + span:
                off = raw_ptr + (rva - va)
                if off < raw_ptr + rsize:
                    return off, raw_ptr + rsize
        raise RuntimeError(f"Cannot map RVA {hex(rva)} to raw offset in {dll_path}")

    exp_dir_entry_off = opt_off + 112
    exp_rva, exp_size = struct.unpack_from("<II", buf, exp_dir_entry_off)
    if exp_rva == 0 or exp_size < 40:
        raise RuntimeError(f"Missing export directory in {dll_path}")

    eo, sec_end = rva_to_off(exp_rva)
    if eo + exp_size > sec_end or exp_size < 128:
        raise RuntimeError(f"Export directory bounds invalid in {dll_path}")

    n_funcs, n_names, funcs_rva, names_rva, ords_rva = struct.unpack_from("<IIIII", buf, eo + 20)
    fo, _ = rva_to_off(funcs_rva)
    no, _ = rva_to_off(names_rva)
    oo, _ = rva_to_off(ords_rva)

    keep_bytes = keep_symbol.encode("ascii")
    target_func_rva = None
    serializer_rvas_to_destroy = []

    for i in range(n_names):
        name_rva = struct.unpack_from("<I", buf, no + i * 4)[0]
        so, s_end = rva_to_off(name_rva)
        end = buf.find(0, so, s_end)
        if end < 0:
            continue
        sym_raw = bytes(buf[so:end])
        if sym_raw == keep_bytes:
            ord_idx = struct.unpack_from("<H", buf, oo + i * 2)[0]
            if ord_idx >= n_funcs:
                raise RuntimeError(f"Ordinal index out of range for {keep_symbol}")
            target_func_rva = struct.unpack_from("<I", buf, fo + ord_idx * 4)[0]
        elif b"CreateCodeCache" in sym_raw:
            ord_idx = struct.unpack_from("<H", buf, oo + i * 2)[0]
            if ord_idx < n_funcs:
                fn_rva = struct.unpack_from("<I", buf, fo + ord_idx * 4)[0]
                if fn_rva != 0 and not (exp_rva <= fn_rva < exp_rva + exp_size):
                    serializer_rvas_to_destroy.append(fn_rva)

    if target_func_rva is None or target_func_rva == 0:
        raise RuntimeError(f"Required export '{keep_symbol}' not found in {dll_path}")
    if exp_rva <= target_func_rva < exp_rva + exp_size:
        raise RuntimeError(f"Export '{keep_symbol}' is a forwarder RVA, unsupported")

    # Physically annihilate V8 bytecode serializers (CreateCodeCache*) in .text with ud2 traps (0F 0B)
    # so shipping gd_native_core.dll can NEVER be hijacked via LoadLibraryW to forge .v8bc payloads
    for fn_rva in set(serializer_rvas_to_destroy):
        fn_off, fn_sec_end = rva_to_off(fn_rva)
        if fn_off + 8 <= fn_sec_end:
            buf[fn_off : fn_off + 8] = b"\x0f\x0b" * 4

    # Wipe the entire original export directory (erasing all leaked V8 mangled symbols)
    buf[eo : eo + exp_size] = b"\x00" * exp_size

    dll_internal_name = b"godottsx_runtime.dll\x00"
    sym_bytes = keep_bytes + b"\x00"

    eat_off = 40
    ent_off = 44
    eot_off = 48
    dll_name_off = 52
    sym_name_off = dll_name_off + len(dll_internal_name)
    # 4-byte align total size; reserve up to 128 zeroed bytes if original export dir allowed it
    raw_exp_size = (sym_name_off + len(sym_bytes) + 3) & ~3
    new_exp_size = min(exp_size, max(raw_exp_size, 128))
    if raw_exp_size > exp_size:
        raise RuntimeError("Rebuilt minimal export table exceeds original export directory size")

    # IMAGE_EXPORT_DIRECTORY (40 bytes)
    struct.pack_into(
        "<IIHHIIIIIII",
        buf,
        eo,
        0,  # Characteristics
        0,  # TimeDateStamp
        0,  # MajorVersion
        0,  # MinorVersion
        exp_rva + dll_name_off,  # Name
        1,  # Base
        1,  # NumberOfFunctions
        1,  # NumberOfNames
        exp_rva + eat_off,  # AddressOfFunctions
        exp_rva + ent_off,  # AddressOfNames
        exp_rva + eot_off,  # AddressOfNameOrdinals
    )
    struct.pack_into("<I", buf, eo + eat_off, target_func_rva)
    struct.pack_into("<I", buf, eo + ent_off, exp_rva + sym_name_off)
    struct.pack_into("<H", buf, eo + eot_off, 0)
    buf[eo + dll_name_off : eo + dll_name_off + len(dll_internal_name)] = dll_internal_name
    buf[eo + sym_name_off : eo + sym_name_off + len(sym_bytes)] = sym_bytes

    # Update DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT].Size
    struct.pack_into("<I", buf, exp_dir_entry_off + 4, new_exp_size)

    # Also zero Rich header / Debug directory if any RVA remained
    dbg_dir_off = opt_off + 144
    struct.pack_into("<II", buf, dbg_dir_off, 0, 0)

    # Scrub static V8 version & compiler trace beacons inside .rdata
    # Note: V8 Snapshot::CheckVersion compares Version::GetVersion() ("%d.%d.%d.%d%s%s")
    # against the 64-byte version header in snapshot_blob ("13.6.233.17"). Rewriting both
    # to "0.0.0.0" preserves Snapshot::CheckVersion AND Version::Hash() while erasing "13.6.233.17".
    v8_rdata_replacements = [
        (b"v8::ScriptCompiler::CompileUnboundScript", b"\x00" * 40),
        (b"v8::ScriptCompiler::CompileFunction", b"\x00" * 35),
        (b"v8::ScriptCompiler::CreateCodeCache", b"\x00" * 35),
        (b"ScriptCompiler::CreateCodeCache", b"\x00" * 31),
        (b"v8::ScriptCompiler::Compile", b"\x00" * 27),
        (b"%d.%d.%d.%d%s%s\x00", b"0.0.0.0" + (b"\x00" * 9)),
        (b"13.6.233.17", b"0.0.0.0\x00\x00\x00\x00"),
    ]
    for r_start, r_end in rdata_ranges:
        for pat, repl in v8_rdata_replacements:
            if len(pat) != len(repl):
                raise RuntimeError(f"Replacement length mismatch for {pat!r}")
            plen = len(pat)
            pos = r_start
            while True:
                idx = buf.find(pat, pos, r_end)
                if idx < 0:
                    break
                buf[idx : idx + plen] = repl
                pos = idx + plen

    # Scrub static-lib source file paths (libgodot-cpp __FILE__) and any residual C++ RTTI / template signatures
    cstr_beacons = (
        b".tools\\godot-cpp",
        b".tools/godot-cpp",
        b"godot_cpp/core/",
        b"godot_cpp/classes/",
        b"godot_cpp/templates/",
        b"godot_cpp/variant/",
        b"gdextension_interface_loader.cpp",
        b"workspace\\godot\\GodotTSX",
        b"workspace/godot/JsBradge",
        b"GodotTSXTyped",
        b"GodotTSXMethodBind",
        b"GodotTSXBoundNative",
        b"GodotTSXValidatedObject",
        b"GodotTSXRuntimePayload",
        b"GodotTSXVariantCell",
        b"GodotTSXScript",
        b"GODOTTSX_TYPED_MAX_ARGS",
        b"GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS",
        b"GODOTTSX_V8_STRONG_NON_REF_WRAPPERS",
        b"VariantCell",
        b"runtime-pointer-map",
        b"PREDELETE",
    )
    rtti_prefixes = (
        b".?AV",
        b".?AU",
    )
    exp_raw_start = eo
    exp_raw_end = eo + new_exp_size
    rtti_map = {}
    used_rtti_names = set()
    rtti_sensitive_tokens = (
        b"godot@@",
        b"GodotTSX",
        b"godottsx",
        b"GdNative",
        b"V8",
    )

    for r_start, r_end in rdata_ranges:
        for rtti_pat in rtti_prefixes:
            pos = r_start
            while True:
                idx = buf.find(rtti_pat, pos, r_end)
                if idx < 0:
                    break
                s_end = idx + len(rtti_pat)
                while s_end < r_end and 0x21 <= buf[s_end] <= 0x7E:
                    s_end += 1
                orig_len = s_end - idx
                if s_end < r_end and buf[s_end] == 0 and 12 <= orig_len <= 1024:
                    span_bytes = bytes(buf[idx:s_end])
                    if span_bytes.endswith(b"@@") and any(
                        tok in span_bytes for tok in rtti_sensitive_tokens
                    ):
                        anon = rtti_map.get(span_bytes)
                        if anon is None:
                            avail = min(16, orig_len - 6)
                            nonce = 0
                            while True:
                                digest = (
                                    hashlib.sha256(
                                        f"jsb-rtti:{nonce}:".encode("ascii") + span_bytes
                                    )
                                    .hexdigest()
                                    .encode("ascii")
                                )
                                candidate = rtti_pat + b"_" + digest[: avail - 1] + b"@@"
                                if candidate not in used_rtti_names:
                                    anon = candidate
                                    used_rtti_names.add(anon)
                                    rtti_map[span_bytes] = anon
                                    break
                                nonce += 1
                        buf[idx:s_end] = anon.ljust(orig_len, b"\x00")
                pos = s_end + 1

        for beacon in cstr_beacons:
            pos = r_start
            while True:
                idx = buf.find(beacon, pos, r_end)
                if idx < 0:
                    break
                if exp_raw_start <= idx < exp_raw_end:
                    pos = idx + len(beacon)
                    continue
                s_start = idx
                while s_start > r_start and (0x20 <= buf[s_start - 1] <= 0x7E or buf[s_start - 1] >= 0x80):
                    s_start -= 1
                s_end = idx + len(beacon)
                while s_end < r_end and (0x20 <= buf[s_end] <= 0x7E or buf[s_end] >= 0x80):
                    s_end += 1
                if s_end < r_end and buf[s_end] == 0 and (s_end - s_start) <= 2048:
                    buf[s_start:s_end] = b"\x00" * (s_end - s_start)
                pos = s_end + 1

    checksum_off = opt_off + 64
    new_csum = recompute_pe_checksum(buf, checksum_off)
    struct.pack_into("<I", buf, checksum_off, new_csum)

    with open(dll_path, "wb") as f:
        f.write(buf)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.stderr.write("Usage: strip_pe_exports.py <dll_path> <keep_symbol>\n")
        sys.exit(2)
    strip_pe_exports_keep_only(sys.argv[1], sys.argv[2])
