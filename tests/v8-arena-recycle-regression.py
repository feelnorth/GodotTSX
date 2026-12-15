"""Compile current arena recycle and JS free/queueFree dispatch with controlled Host calls."""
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


def arena_method_definition(header, source, return_type, name_and_params):
    out_of_line = f"{return_type}V8TypedObjectArena::{name_and_params}"
    if out_of_line in source:
        return definition(source, out_of_line)
    in_class = f"{return_type}{name_and_params}"
    start = header.index(in_class)
    end = header.index("}", start) + 1
    snippet = header[start:end].replace(" const noexcept", " const")
    return snippet.replace(in_class, out_of_line, 1)


def main():
    header = (runtime / "v8_typed_object_arena.h").read_text(encoding="utf-8")
    source = (runtime / "v8_typed_object_arena.cpp").read_text(encoding="utf-8")
    bindings = (runtime / "v8_typed_bindings.cpp").read_text(encoding="utf-8")
    constants = header[header.index("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment"):
                       header.index("bool encode_v8_typed_receiver_uint32")]
    with tempfile.TemporaryDirectory(prefix="arena-recycle-") as dirname:
        work = Path(dirname)
        (work / "recycle-under-test.inc").write_text("\n".join([
            constants, definition(source, "bool advance_generation("),
            definition(source, "void V8TypedObjectArena::recycle_record_on_owner_thread(")
        ]), encoding="utf-8")
        (work / "disposal-result.inc").write_text(
            definition(header, "enum class V8ImmediateDisposalResult") + ";", encoding="utf-8")
        (work / "explicit-free-under-test.inc").write_text("\n".join([
            constants, definition(source, "bool V8TypedObjectArena::allocation_context_valid("),
            definition(source, "bool V8TypedObjectArena::record_context_valid("),
            arena_method_definition(header, source, "GodotTSXTypedBindingRegistry *", "binding_registry("),
            definition(source, "V8ImmediateDisposalResult V8TypedObjectArena::dispose_validated_receiver("),
            definition(bindings, "void throw_invalid_v8_typed_receiver(\n"),
            definition(bindings, "void v8_free_direct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {"),
        ]), encoding="utf-8")
        (work / "queue-free-under-test.inc").write_text(
            definition(bindings, "bool dispatch_v8_generated_destructive_method("), encoding="utf-8")
        start = header.index("bool is_generation_exhausted() const")
        (work / "generation-exhausted-under-test.inc").write_text(
            header[start:header.index("}", start) + 1], encoding="utf-8")
        for name in ("v8-arena-recycle", "v8-arena-explicit-free", "v8-arena-queue-free"):
            shutil.copyfile(tests / f"fixtures/{name}.cpp", work / f"{name}.cpp")
        windows = sys.platform == "win32"
        flags = ["/utf-8", "/EHsc", "/std:c++20"] if windows else ["-std=c++20"]
        (work / "SConstruct").write_text(
            f'env = Environment(CXXFLAGS={flags!r})\n'
            'env.Program("v8-arena-recycle.cpp")\n'
            'for speed in (0, 1):\n'
            '    for entry in ("explicit-free", "queue-free"):\n'
            '        name = entry + "-" + str(speed)\n'
            '        obj = env.Object(name, "v8-arena-" + entry + ".cpp", CPPDEFINES=[("GODOTTSX_NATIVE_CALL_SPEED", speed)])\n'
            '        env.Program(name, obj)\n', encoding="utf-8")
        subprocess.run([sys.executable, "-m", "SCons", "-Q"], cwd=work, check=True)
        results = [subprocess.run([work / (name + (".exe" if windows else ""))], cwd=work).returncode
                   for name in ("v8-arena-recycle", "explicit-free-0", "explicit-free-1", "queue-free-0", "queue-free-1")]
        return int(any(results))


if __name__ == "__main__":
    sys.exit(main())
