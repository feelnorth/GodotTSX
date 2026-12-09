"""Compile current arena recycling code against a minimal detached Host."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

tests = Path(__file__).resolve().parent
runtime = tests.parent / "native/godottsx_runtime/backends/v8"


def definition(source, signature):
    start = source.index(signature)
    end = source.index("\n}", start)
    return source[start:end + 2]


def main():
    header = (runtime / "v8_typed_object_arena.h").read_text(encoding="utf-8")
    source = (runtime / "v8_typed_object_arena.cpp").read_text(encoding="utf-8")
    constants = header[header.index("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment"):
                       header.index("bool encode_v8_typed_receiver_uint32")]
    with tempfile.TemporaryDirectory(prefix="arena-recycle-") as dirname:
        work = Path(dirname)
        (work / "recycle-under-test.inc").write_text("\n".join([
            constants, definition(source, "bool advance_generation("),
            definition(source, "void V8TypedObjectArena::recycle_record_on_owner_thread(")
        ]), encoding="utf-8")
        shutil.copyfile(tests / "fixtures/v8-arena-recycle.cpp", work / "recycle.cpp")
        windows = sys.platform == "win32"
        flags = ["/utf-8", "/EHsc", "/std:c++20"] if windows else ["-std=c++20"]
        (work / "SConstruct").write_text(
            f'Environment(CXXFLAGS={flags!r}).Program("recycle.cpp")\n', encoding="utf-8")
        subprocess.run([sys.executable, "-m", "SCons", "-Q"], cwd=work, check=True)
        return subprocess.run([work / ("recycle.exe" if windows else "recycle")], cwd=work).returncode


if __name__ == "__main__":
    sys.exit(main())
