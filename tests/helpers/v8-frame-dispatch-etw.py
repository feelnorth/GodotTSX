"""Resolve release runtime stacks from xperf and the existing MSVC build objects."""

import argparse
import bisect
import collections
import csv
import hashlib
import json
import os
import pathlib
import struct
import subprocess


def uint32(data, offset):
    return struct.unpack_from("<I", data, offset)[0]


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class RuntimeImage:
    def __init__(self, path):
        self.data = data = path.read_bytes()
        pe = uint32(data, 60)
        assert data[pe:pe + 4] == b"PE\0\0"
        optional = pe + 24
        assert struct.unpack_from("<H", data, optional)[0] == 0x20B
        table = optional + struct.unpack_from("<H", data, pe + 20)[0]
        self.sections = []
        for i in range(struct.unpack_from("<H", data, pe + 6)[0]):
            _, start, size, raw = struct.unpack_from("<4I", data, table + i * 40 + 8)
            self.sections.append((start, start + size, raw))
        pdata, size = struct.unpack_from("<II", data, optional + 112 + 3 * 8)
        offset = self.offset(pdata)
        self.functions = [(a, b) for a, b, _ in struct.iter_unpack("<III", data[offset:offset + size]) if a < b]
        self.starts = [a for a, _ in self.functions]
        assert self.starts == sorted(self.starts)

    def offset(self, rva):
        for lo, hi, raw in self.sections:
            if lo <= rva < hi:
                return raw + rva - lo
        raise ValueError(f"RVA outside PE sections: {rva:#x}")

    def function(self, rva):
        index = bisect.bisect_right(self.starts, rva) - 1
        if index >= 0 and rva < self.functions[index][1]:
            return self.functions[index]
        return None


def sampled_stacks(trace, pid, host_name):
    # The event timestamp and TID join a sampled PC to all frames in its stack.
    process = f"({pid})"
    samples = []
    stacks = collections.defaultdict(list)
    main_threads = set()
    base = None
    with trace.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            line = line.lstrip()
            if process in line and line.startswith("I-DCStart,"):
                fields = next(csv.reader([line], skipinitialspace=True))
                if pathlib.Path(fields[8]).name.lower() == "godottsx_runtime.dll":
                    base = int(fields[3], 16)
            elif process in line and line.startswith("SampledProfile,"):
                _, timestamp, _, tid, pc, _, entry, image, *_ = line.split(",")
                if entry.strip().lower().startswith(host_name.lower() + "!"):
                    main_threads.add(int(tid))
                samples.append((int(timestamp), int(tid), int(pc, 16), image.strip()))
            elif line.startswith("Stack,") and "godottsx_runtime.dll!" in line:
                _, timestamp, tid, _, pc, _ = line.split(",", 5)
                stacks[(int(timestamp), int(tid))].append(int(pc, 16))
    assert len(main_threads) == 1 and base is not None, "Missing unique main thread or runtime image"
    main = main_threads.pop()
    return base, main, [(ts, pc, module, stacks[(ts, tid)]) for ts, tid, pc, module in samples if tid == main]


def matched_symbols(file, image, candidates):
    data = file.read_bytes()
    big = data[:4] == b"\x00\x00\xff\xff"
    if big:
        sections, symbols, count = struct.unpack_from("<III", data, 44)
        table, width = 56, 20
    else:
        sections = struct.unpack_from("<H", data, 2)[0]
        symbols, count = struct.unpack_from("<II", data, 8)
        table = 20 + struct.unpack_from("<H", data, 16)[0]
        width = 18
    if not count or not symbols:
        return
    sections_with_matches = {}
    for i in range(sections):
        entry = table + 40 * i
        size, raw, reloc = struct.unpack_from("<III", data, entry + 16)
        if size not in candidates or not uint32(data, entry + 36) & 0x20:
            continue
        reloc_count = struct.unpack_from("<H", data, entry + 32)[0]
        ignored = set()
        for pos, _, kind in struct.iter_unpack("<IIH", data[reloc:reloc + 10 * reloc_count]):
            # AMD64 ADDR64 is 8 bytes, SECTION is 2, ADDR32/ADDR32NB/REL32* are 4.
            if kind not in {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}:
                break
            ignored.update(range(pos, pos + {1: 8, 10: 2}.get(kind, 4)))
        else:
            for start, end in candidates[size]:
                length = end - start
                if length - len(ignored) < 12:
                    continue
                offset = image.offset(start)
                if all(data[raw + j] == image.data[offset + j] for j in range(length) if j not in ignored):
                    sections_with_matches.setdefault(i + 1, []).append(start)
    if not sections_with_matches:
        return
    strings = symbols + width * count
    i = 0
    while i < count:
        entry = symbols + width * i
        section = struct.unpack_from("<i" if big else "<h", data, entry + 12)[0]
        kind, storage, aux = struct.unpack_from("<HBB", data, entry + width - 4)
        if section in sections_with_matches and uint32(data, entry + 8) == 0 and kind == 0x20 and storage in (2, 3):
            raw = data[entry:entry + 8]
            if raw[:4] == b"\0" * 4:
                start = strings + uint32(data, entry + 4)
                raw = data[start:data.index(b"\0", start)]
            name = raw.rstrip(b"\0").decode("ascii", errors="replace")
            for start in sections_with_matches[section]:
                yield start, name
        i += 1 + aux


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=pathlib.Path, help="release profile directory with input.json and cpu.etl")
    parser.add_argument("runtime", type=pathlib.Path, help="the release DLL recorded in input.json")
    parser.add_argument("objects", type=pathlib.Path, help="matching runtime object's config directory")
    args = parser.parse_args()
    info = json.loads((args.trace / "input.json").read_text(encoding="utf-8"))
    assert info["mode"] == "editor-release" and digest(args.runtime) == info["runtimeSha256"]
    dump = args.trace / "samples.csv"
    if not dump.exists():
        xperf = pathlib.Path(os.environ["ProgramFiles(x86)"]) / "Windows Kits/10/Windows Performance Toolkit/xperf.exe"
        subprocess.run([xperf, "-i", args.trace / "cpu.etl", "-o", dump, "-a", "dumper"], check=True)
    base, thread, samples = sampled_stacks(dump, info["pid"], "Godot_v4.6.2-stable_win64.exe")
    image = RuntimeImage(args.runtime)
    inclusive, exclusive = collections.Counter(), collections.Counter()
    for _, pc, module, stack in samples:
        if module.lower().startswith("godottsx_runtime.dll!"):
            fn = image.function(pc - base)
            if fn:
                exclusive[fn] += 1
        inclusive.update({fn for address in stack if (fn := image.function(address - base))})
    candidates = collections.defaultdict(list)
    for start, end in inclusive:
        # MSVC can leave up to 15 alignment bytes after the unwind range.
        for size in range(end - start, end - start + 16):
            candidates[size].append((start, end))
    names = collections.defaultdict(set)
    files = sorted(args.objects.rglob("*.obj"))
    assert files, f"No build objects in {args.objects}"
    for obj in files:
        for rva, name in matched_symbols(obj, image, candidates):
            names[rva].add(name)
    rows = [{"rva": hex(a), "end": hex(b), "inclusive": n, "exclusive": exclusive[(a, b)],
             "symbols": sorted(names[a])} for (a, b), n in inclusive.most_common()]
    out = {"pid": info["pid"], "mainThread": thread, "mainThreadSamples": len(samples),
           "etlSha256": digest(args.trace / "cpu.etl"), "runtimeSha256": info["runtimeSha256"], "rows": rows}
    (args.trace / "release-hotspots.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    for row in [r for r in rows if len(r["symbols"]) == 1][:10]:
        print(row["rva"], row["inclusive"], row["symbols"][0])


if __name__ == "__main__":
    main()
