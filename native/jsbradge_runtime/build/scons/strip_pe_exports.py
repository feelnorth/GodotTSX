#!/usr/bin/env python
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
    sec_table_off = opt_off + opt_hdr_size
    for i in range(num_sections):
        so = sec_table_off + i * 40
        vsize, va, rsize, raw_ptr = struct.unpack_from("<IIII", buf, so + 8)
        sections.append((va, vsize, raw_ptr, rsize))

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

    for i in range(n_names):
        name_rva = struct.unpack_from("<I", buf, no + i * 4)[0]
        so, s_end = rva_to_off(name_rva)
        end = buf.find(0, so, s_end)
        if end < 0:
            continue
        if bytes(buf[so:end]) == keep_bytes:
            ord_idx = struct.unpack_from("<H", buf, oo + i * 2)[0]
            if ord_idx >= n_funcs:
                raise RuntimeError(f"Ordinal index out of range for {keep_symbol}")
            target_func_rva = struct.unpack_from("<I", buf, fo + ord_idx * 4)[0]
            break

    if target_func_rva is None or target_func_rva == 0:
        raise RuntimeError(f"Required export '{keep_symbol}' not found in {dll_path}")
    if exp_rva <= target_func_rva < exp_rva + exp_size:
        raise RuntimeError(f"Export '{keep_symbol}' is a forwarder RVA, unsupported")

    # Wipe the entire original export directory (erasing all leaked V8 mangled symbols)
    buf[eo : eo + exp_size] = b"\x00" * exp_size

    dll_internal_name = b"jsbradge_runtime.dll\x00"
    sym_bytes = keep_bytes + b"\x00"

    eat_off = 40
    ent_off = 44
    eot_off = 48
    dll_name_off = 52
    sym_name_off = dll_name_off + len(dll_internal_name)
    # 4-byte align total size
    new_exp_size = (sym_name_off + len(sym_bytes) + 3) & ~3
    if new_exp_size > exp_size:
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
