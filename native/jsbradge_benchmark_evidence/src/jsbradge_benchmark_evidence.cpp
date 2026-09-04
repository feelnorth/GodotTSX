#include "jsbradge_benchmark_evidence.h"

#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/char_string.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

#include <cstdint>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include <array>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>
#endif

namespace godot {

namespace {

constexpr const char *kRawStreamProtocol = "named-pipe-raw-stream-v1";
constexpr uint64_t kMaxRawSampleBytes = 64ULL * 1024ULL * 1024ULL;

#if defined(_WIN32)
bool read_exact(HANDLE pipe, uint8_t *target, size_t bytes) {
  size_t offset = 0;
  while (offset < bytes) {
    const size_t remaining = bytes - offset;
    const DWORD request = static_cast<DWORD>(
        remaining > std::numeric_limits<DWORD>::max()
            ? std::numeric_limits<DWORD>::max()
            : remaining);
    DWORD read = 0;
    if (!ReadFile(pipe, target + offset, request, &read, nullptr) || read == 0) {
      return false;
    }
    offset += read;
  }
  return true;
}

bool write_exact(HANDLE pipe, const uint8_t *source, size_t bytes) {
  size_t offset = 0;
  while (offset < bytes) {
    const size_t remaining = bytes - offset;
    const DWORD request = static_cast<DWORD>(
        remaining > std::numeric_limits<DWORD>::max()
            ? std::numeric_limits<DWORD>::max()
            : remaining);
    DWORD written = 0;
    if (!WriteFile(pipe, source + offset, request, &written, nullptr) || written == 0) {
      return false;
    }
    offset += written;
  }
  return true;
}

bool parse_positive_process_id(const String &value, DWORD &result) {
  if (value.is_empty()) {
    return false;
  }
  uint64_t parsed = 0;
  for (int64_t index = 0; index < value.length(); index += 1) {
    const char32_t character = value[index];
    if (character < U'0' || character > U'9') {
      return false;
    }
    parsed = parsed * 10ULL + static_cast<uint64_t>(character - U'0');
    if (parsed > std::numeric_limits<DWORD>::max()) {
      return false;
    }
  }
  if (parsed == 0) {
    return false;
  }
  result = static_cast<DWORD>(parsed);
  return true;
}

void encode_uint64_le(uint64_t value, uint8_t *target) {
  for (size_t index = 0; index < 8; index += 1) {
    target[index] = static_cast<uint8_t>((value >> (index * 8)) & 0xffU);
  }
}
#endif

}  // namespace

void JsBradgeBenchmarkEvidence::_bind_methods() {
  ClassDB::bind_method(
      D_METHOD("publish_raw_sample", "raw_json"),
      &JsBradgeBenchmarkEvidence::publish_raw_sample);
}

bool JsBradgeBenchmarkEvidence::publish_raw_sample(const String &raw_json) {
#if !defined(_WIN32)
  UtilityFunctions::push_error(
      String("JsBradge benchmark evidence is Windows-only: ") +
      String(kRawStreamProtocol));
  return false;
#else
  OS *os = OS::get_singleton();
  const String pipe_name =
      os->get_environment("JSBRADGE_WINDOWS_RAW_STREAM_PIPE_NAME");
  const String supervisor_pid_text =
      os->get_environment("JSBRADGE_WINDOWS_JOB_SUPERVISOR_PID");
  DWORD expected_supervisor_pid = 0;
  if (pipe_name.is_empty() ||
      !parse_positive_process_id(supervisor_pid_text, expected_supervisor_pid)) {
    UtilityFunctions::push_error(
        String("JsBradge raw stream environment is invalid: ") +
        String(kRawStreamProtocol));
    return false;
  }

  const String pipe_path = String("\\\\.\\pipe\\") + pipe_name;
  const Char16String pipe_path_utf16 = pipe_path.utf16();
  const wchar_t *native_pipe_path = reinterpret_cast<const wchar_t *>(
      pipe_path_utf16.get_data());
  if (!WaitNamedPipeW(native_pipe_path, 15000)) {
    UtilityFunctions::push_error(
        String("JsBradge raw stream WaitNamedPipeW failed: ") +
        String::num_int64(GetLastError()));
    return false;
  }
  HANDLE pipe = CreateFileW(
      native_pipe_path,
      GENERIC_READ | GENERIC_WRITE,
      0,
      nullptr,
      OPEN_EXISTING,
      FILE_ATTRIBUTE_NORMAL,
      nullptr);
  if (pipe == INVALID_HANDLE_VALUE) {
    UtilityFunctions::push_error(
        String("JsBradge raw stream CreateFileW failed: ") +
        String::num_int64(GetLastError()));
    return false;
  }

  bool success = false;
  do {
    ULONG server_process_id = 0;
    if (!GetNamedPipeServerProcessId(pipe, &server_process_id)) {
      UtilityFunctions::push_error(
          String("JsBradge raw stream GetNamedPipeServerProcessId failed: ") +
          String::num_int64(GetLastError()));
      break;
    }
    if (server_process_id != expected_supervisor_pid) {
      UtilityFunctions::push_error(
          "JsBradge raw stream server processId does not match the trusted supervisor");
      break;
    }

    std::array<uint8_t, 36> greeting{};
    if (!read_exact(pipe, greeting.data(), greeting.size()) ||
        std::string(reinterpret_cast<const char *>(greeting.data()), 4) != "JSB1") {
      UtilityFunctions::push_error("JsBradge raw stream greeting is invalid");
      break;
    }

    const CharString utf8 = raw_json.utf8();
    const uint64_t raw_bytes = static_cast<uint64_t>(utf8.length());
    if (raw_bytes == 0 || raw_bytes > kMaxRawSampleBytes) {
      UtilityFunctions::push_error("JsBradge raw stream payload size is invalid");
      break;
    }
    std::array<uint8_t, 44> header{};
    header[0] = 'J';
    header[1] = 'R';
    header[2] = 'A';
    header[3] = 'W';
    for (size_t index = 0; index < 32; index += 1) {
      header[4 + index] = greeting[4 + index];
    }
    encode_uint64_le(raw_bytes, header.data() + 36);
    if (!write_exact(pipe, header.data(), header.size()) ||
        !write_exact(
            pipe,
            reinterpret_cast<const uint8_t *>(utf8.get_data()),
            static_cast<size_t>(raw_bytes))) {
      UtilityFunctions::push_error("JsBradge raw stream payload write failed");
      break;
    }

    std::array<uint8_t, 4> acknowledgement{};
    if (!read_exact(pipe, acknowledgement.data(), acknowledgement.size()) ||
        std::string(
            reinterpret_cast<const char *>(acknowledgement.data()),
            acknowledgement.size()) != "OKAY") {
      UtilityFunctions::push_error("JsBradge raw stream acknowledgement is invalid");
      break;
    }
    success = true;
  } while (false);

  CloseHandle(pipe);
  return success;
#endif
}

}  // namespace godot
