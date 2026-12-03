#include <windows.h>
#include <dbghelp.h>
#include <cstdio>
#include <string>
#include <map>
#include <vector>
#include <algorithm>

struct ImageUnwind { DWORD size = 0; std::vector<RUNTIME_FUNCTION> functions; };
static std::map<DWORD64, ImageUnwind> images;
static DWORD64 CALLBACK image_base(HANDLE, DWORD64 pc) {
  auto it = images.upper_bound(pc);
  if (it == images.begin()) return 0;
  --it;
  return pc - it->first < it->second.size ? it->first : 0;
}
static PVOID CALLBACK function_table(HANDLE process, DWORD64 pc) {
  auto base = image_base(process, pc);
  if (!base) return nullptr;
  auto &functions = images[base].functions;
  auto it = std::upper_bound(functions.begin(), functions.end(), pc - base,
      [](DWORD64 rva, const RUNTIME_FUNCTION &f) { return rva < f.BeginAddress; });
  if (it == functions.begin()) return nullptr;
  --it;
  return pc - base < it->EndAddress ? &*it : nullptr;
}

// A bounded debugger for this validation child only. No Runtime/engine edits,
// sampling, symbol-server requests or attachments to existing user processes.
int wmain(int argc, wchar_t **argv) {
  if (argc != 4) return 2;
  std::wstring command = L"\"" + std::wstring(argv[1]) +
      L"\" --headless --disable-crash-handler --path \"" + argv[2] +
      L"\" --script res://tests/headless_engine_object_host_arena.gd";
  STARTUPINFOW si{sizeof(si)}; PROCESS_INFORMATION pi{};
  SetErrorMode(SEM_NOGPFAULTERRORBOX | SEM_FAILCRITICALERRORS);
  if (!CreateProcessW(nullptr, command.data(), nullptr, nullptr, FALSE,
      DEBUG_ONLY_THIS_PROCESS | CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) return 3;
  std::printf("child=%lu\n", pi.dwProcessId);
  SymSetOptions(SYMOPT_UNDNAME | SYMOPT_DEFERRED_LOADS | SYMOPT_FAIL_CRITICAL_ERRORS | SYMOPT_NO_PROMPTS);
  SymInitialize(pi.hProcess, "C:\\__jsbradge_no_remote_symbols__", FALSE);
  std::map<DWORD64, std::wstring> modules;
  auto load = [&](HANDLE file, LPVOID base) {
    wchar_t name[32768]{};
    if (file) GetFinalPathNameByHandleW(file, name, 32768, 0);
    DWORD64 address = reinterpret_cast<DWORD64>(base);
    modules[address] = name;
    IMAGE_DOS_HEADER dos{}; IMAGE_NT_HEADERS64 nt{};
    if (ReadProcessMemory(pi.hProcess, base, &dos, sizeof(dos), nullptr) &&
        ReadProcessMemory(pi.hProcess, reinterpret_cast<void *>(address + dos.e_lfanew), &nt, sizeof(nt), nullptr)) {
      auto &image = images[address]; image.size = nt.OptionalHeader.SizeOfImage;
      const auto &directory = nt.OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXCEPTION];
      if (directory.VirtualAddress && directory.Size) {
        image.functions.resize(directory.Size / sizeof(RUNTIME_FUNCTION));
        ReadProcessMemory(pi.hProcess, reinterpret_cast<void *>(address + directory.VirtualAddress),
            image.functions.data(), directory.Size, nullptr);
      }
    }
    SymLoadModuleExW(pi.hProcess, file, name[0] ? name : nullptr, nullptr, address, 0, nullptr, 0);
    std::printf("module=%llx ", address); std::wprintf(L"%ls\n", name); std::fflush(stdout);
    if (file) CloseHandle(file);
  };
  // Debug events add startup overhead. This debugger has its own 120 s cap;
  // the original 60 s correctness oracle is unchanged.
  const ULONGLONG deadline = GetTickCount64() + 120000;
  int result = 4;
  bool finished = false;
  while (!finished && GetTickCount64() < deadline) {
    DEBUG_EVENT event{};
    if (!WaitForDebugEvent(&event, 100)) continue;
    DWORD action = DBG_CONTINUE;
    if (event.dwDebugEventCode == CREATE_PROCESS_DEBUG_EVENT)
      load(event.u.CreateProcessInfo.hFile, event.u.CreateProcessInfo.lpBaseOfImage);
    else if (event.dwDebugEventCode == LOAD_DLL_DEBUG_EVENT)
      load(event.u.LoadDll.hFile, event.u.LoadDll.lpBaseOfDll);
    else if (event.dwDebugEventCode == EXCEPTION_DEBUG_EVENT) {
      const auto &exception = event.u.Exception;
      if (exception.ExceptionRecord.ExceptionCode != EXCEPTION_BREAKPOINT) action = DBG_EXCEPTION_NOT_HANDLED;
      std::printf("event-exception=%08lx first=%lu address=%p\n", exception.ExceptionRecord.ExceptionCode,
          exception.dwFirstChance, exception.ExceptionRecord.ExceptionAddress); std::fflush(stdout);
      if (!exception.dwFirstChance || exception.ExceptionRecord.ExceptionCode == EXCEPTION_ACCESS_VIOLATION) {
        HANDLE thread = OpenThread(THREAD_GET_CONTEXT | THREAD_QUERY_INFORMATION, FALSE, event.dwThreadId);
        CONTEXT context{}; context.ContextFlags = CONTEXT_ALL;
        GetThreadContext(thread, &context);
        std::printf("exception=%08lx address=%p operation=%llu operand=%llx thread=%lu\n",
            exception.ExceptionRecord.ExceptionCode, exception.ExceptionRecord.ExceptionAddress,
            exception.ExceptionRecord.ExceptionInformation[0], exception.ExceptionRecord.ExceptionInformation[1], event.dwThreadId);
        std::printf("rip=%llx rsp=%llx rbp=%llx rax=%llx rcx=%llx rdx=%llx r8=%llx r9=%llx\n",
            context.Rip, context.Rsp, context.Rbp, context.Rax, context.Rcx, context.Rdx, context.R8, context.R9);
        EXCEPTION_RECORD record = exception.ExceptionRecord;
        EXCEPTION_POINTERS pointers{&record, &context};
        MINIDUMP_EXCEPTION_INFORMATION info{event.dwThreadId, &pointers, FALSE};
        HANDLE dump = CreateFileW(argv[3], GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (dump != INVALID_HANDLE_VALUE) {
          const bool dumped = MiniDumpWriteDump(pi.hProcess, pi.dwProcessId, dump,
              MINIDUMP_TYPE(MiniDumpNormal | MiniDumpWithThreadInfo | MiniDumpWithUnloadedModules), &info, nullptr, nullptr) != 0;
          std::printf("minidump=%d error=%lu\n", dumped, GetLastError()); CloseHandle(dump);
        }
        STACKFRAME64 frame{};
        frame.AddrPC.Offset = context.Rip; frame.AddrPC.Mode = AddrModeFlat;
        frame.AddrStack.Offset = context.Rsp; frame.AddrStack.Mode = AddrModeFlat;
        frame.AddrFrame.Offset = context.Rbp; frame.AddrFrame.Mode = AddrModeFlat;
        for (int i = 0; i < 80 && frame.AddrPC.Offset; ++i) {
          DWORD64 base = image_base(pi.hProcess, frame.AddrPC.Offset);
          char symbol_buffer[sizeof(SYMBOL_INFO) + 2048]{};
          auto *symbol = reinterpret_cast<SYMBOL_INFO *>(symbol_buffer);
          symbol->SizeOfStruct = sizeof(SYMBOL_INFO); symbol->MaxNameLen = 2047;
          DWORD64 delta = 0;
          bool named = SymFromAddr(pi.hProcess, frame.AddrPC.Offset, &delta, symbol) != 0;
          std::printf("frame=%d pc=%llx base=%llx rva=%llx symbol=%s+%llx module=", i,
              frame.AddrPC.Offset, base, frame.AddrPC.Offset-base, named ? symbol->Name : "?", delta);
          std::wprintf(L"%ls\n", modules[base].c_str());
          if (!StackWalk64(IMAGE_FILE_MACHINE_AMD64, pi.hProcess, thread, &frame, &context,
              nullptr, function_table, image_base, nullptr)) break;
        }
        std::fflush(stdout); CloseHandle(thread);
        result = 0; finished = true; TerminateProcess(pi.hProcess, 99);
      }
    } else if (event.dwDebugEventCode == EXIT_PROCESS_DEBUG_EVENT) {
      std::printf("exit=%lu\n", event.u.ExitProcess.dwExitCode);
      result = event.u.ExitProcess.dwExitCode == 0 ? 5 : 6; finished = true;
    }
    ContinueDebugEvent(event.dwProcessId, event.dwThreadId, action);
  }
  if (!finished) {std::printf("timeout=120000\n"); TerminateProcess(pi.hProcess, 98);}
  SymCleanup(pi.hProcess); CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
  return result;
}
