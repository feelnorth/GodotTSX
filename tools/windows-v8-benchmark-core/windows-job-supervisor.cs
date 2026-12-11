using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Web.Script.Serialization;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace GodotTSX.WindowsBenchmark
{
    public static class WindowsJobSupervisor
    {
        private const uint CreateSuspended = 0x00000004;
        private const uint CreateUnicodeEnvironment = 0x00000400;
        private const uint StartfUseStdHandles = 0x00000100;
        private const uint JobObjectLimitKillOnJobClose = 0x00002000;
        private const uint JobObjectMessageActiveProcessZero = 4;
        private const uint JobObjectMessageNewProcess = 6;
        private const uint StillActive = 259;
        private const int WaitTimeout = 258;
        private const int JobObjectBasicAccountingInformationClass = 1;
        private const int JobObjectAssociateCompletionPortInformationClass = 7;
        private const int JobObjectExtendedLimitInformationClass = 9;
        private const ulong CompletionKeyValue = 0x4a53424aUL;
        private const ulong MaximumPayloadBytes = 64UL * 1024UL * 1024UL;
        private const int PipeBufferBytes = 65536;

        private static readonly byte[] ServerMagic = new byte[]
        {
            (byte)'J', (byte)'S', (byte)'B', (byte)'1'
        };

        private static readonly byte[] ClientMagic = new byte[]
        {
            (byte)'J', (byte)'R', (byte)'A', (byte)'W'
        };

        private static readonly byte[] AcknowledgementMagic = new byte[]
        {
            (byte)'O', (byte)'K', (byte)'A', (byte)'Y'
        };

        [StructLayout(LayoutKind.Sequential)]
        private struct StartupInfo
        {
            public uint cb;
            public IntPtr lpReserved;
            public IntPtr lpDesktop;
            public IntPtr lpTitle;
            public uint dwX;
            public uint dwY;
            public uint dwXSize;
            public uint dwYSize;
            public uint dwXCountChars;
            public uint dwYCountChars;
            public uint dwFillAttribute;
            public uint dwFlags;
            public ushort wShowWindow;
            public ushort cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ProcessInformation
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public uint dwProcessId;
            public uint dwThreadId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IoCounters
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JobObjectBasicLimitInformation
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JobObjectExtendedLimitInformation
        {
            public JobObjectBasicLimitInformation BasicLimitInformation;
            public IoCounters IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JobObjectAssociateCompletionPort
        {
            public IntPtr CompletionKey;
            public IntPtr CompletionPort;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JobObjectBasicAccountingInformationStruct
        {
            public long TotalUserTime;
            public long TotalKernelTime;
            public long ThisPeriodTotalUserTime;
            public long ThisPeriodTotalKernelTime;
            public uint TotalPageFaultCount;
            public uint TotalProcesses;
            public uint ActiveProcesses;
            public uint TotalTerminatedProcesses;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NativeFileTime
        {
            public uint LowDateTime;
            public uint HighDateTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ByHandleFileInformation
        {
            public uint FileAttributes;
            public NativeFileTime CreationTime;
            public NativeFileTime LastAccessTime;
            public NativeFileTime LastWriteTime;
            public uint VolumeSerialNumber;
            public uint FileSizeHigh;
            public uint FileSizeLow;
            public uint NumberOfLinks;
            public uint FileIndexHigh;
            public uint FileIndexLow;
        }

        private sealed class RootIdentity
        {
            public uint ProcessId;
            public string CreationTimeFileTime;
            public string ImagePath;
            public string ImageSha256;
        }

        private sealed class RawArtifact
        {
            public ulong Bytes;
            public string Sha256;
            public string FileId;
            public bool Flushed;
            public string ChallengeSha256;
        }

        private sealed class CompletionDiagnostics
        {
            public readonly HashSet<uint> ObservedNewProcessIds = new HashSet<uint>();
            public bool ObservedActiveProcessZero;
        }

        private sealed class Deadline
        {
            private readonly Stopwatch stopwatch;
            private readonly int timeoutMilliseconds;

            public Deadline(int timeoutMilliseconds)
            {
                if (timeoutMilliseconds <= 0)
                {
                    throw new InvalidDataException("Windows Job supervisor timeout must be positive");
                }

                this.timeoutMilliseconds = timeoutMilliseconds;
                this.stopwatch = Stopwatch.StartNew();
            }

            public int RemainingMilliseconds(string operation)
            {
                long remaining = (long)this.timeoutMilliseconds - this.stopwatch.ElapsedMilliseconds;
                if (remaining <= 0)
                {
                    throw new TimeoutException("Windows Job supervisor timed out during " + operation);
                }

                return remaining > int.MaxValue ? int.MaxValue : (int)remaining;
            }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObjectW(IntPtr securityAttributes, string name);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(
            IntPtr job,
            int informationClass,
            IntPtr information,
            uint informationLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool QueryInformationJobObject(
            IntPtr job,
            int informationClass,
            IntPtr information,
            uint informationLength,
            out uint returnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateJobObject(IntPtr job, uint exitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr CreateIoCompletionPort(
            IntPtr fileHandle,
            IntPtr existingCompletionPort,
            UIntPtr completionKey,
            uint concurrentThreads);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetQueuedCompletionStatus(
            IntPtr completionPort,
            out uint completionCode,
            out UIntPtr completionKey,
            out IntPtr overlapped,
            uint milliseconds);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CreateProcessW(
            string applicationName,
            StringBuilder commandLine,
            IntPtr processAttributes,
            IntPtr threadAttributes,
            bool inheritHandles,
            uint creationFlags,
            IntPtr environment,
            string currentDirectory,
            ref StartupInfo startupInfo,
            out ProcessInformation processInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint ResumeThread(IntPtr thread);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateProcess(IntPtr process, uint exitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetNamedPipeClientProcessId(IntPtr pipe, out uint clientProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetProcessTimes(
            IntPtr process,
            out NativeFileTime creationTime,
            out NativeFileTime exitTime,
            out NativeFileTime kernelTime,
            out NativeFileTime userTime);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool QueryFullProcessImageNameW(
            IntPtr process,
            uint flags,
            StringBuilder executablePath,
            ref uint size);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetFileInformationByHandle(
            IntPtr file,
            out ByHandleFileInformation fileInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int standardHandle);

        public static int Run(
            string commandLine,
            string workingDirectory,
            string evidencePath,
            string evidenceKeyBase64,
            string canonicalRawPath,
            string rawPipeName,
            int timeoutMilliseconds,
            string processObservationFile = null)
        {
            ValidateRunArguments(
                commandLine,
                workingDirectory,
                evidencePath,
                evidenceKeyBase64,
                canonicalRawPath,
                rawPipeName,
                timeoutMilliseconds);

            Deadline deadline = new Deadline(timeoutMilliseconds);
            IntPtr job = IntPtr.Zero;
            IntPtr completionPort = IntPtr.Zero;
            ProcessInformation process = new ProcessInformation();
            bool processCreated = false;
            bool rawPublished = false;
            bool finalEvidencePublished = false;
            string pendingRawPath = CreatePendingRawPath(canonicalRawPath);
            FileStream pendingRaw = null;
            NamedPipeServerStream rawPipe = null;
            IAsyncResult connectionWait = null;
            byte[] challenge = CreateRandomBytes(32);
            CompletionDiagnostics completionDiagnostics = new CompletionDiagnostics();

            try
            {
                pendingRaw = OpenPendingRawFile(pendingRawPath);
                rawPipe = CreateCurrentUserPipe(rawPipeName);
                connectionWait = rawPipe.BeginWaitForConnection(null, null);

                job = CreateJobObjectW(IntPtr.Zero, null);
                if (job == IntPtr.Zero)
                {
                    ThrowLastWin32("CreateJobObjectW");
                }

                ConfigureKillOnClose(job);
                completionPort = CreateIoCompletionPort(
                    new IntPtr(-1),
                    IntPtr.Zero,
                    UIntPtr.Zero,
                    1);
                if (completionPort == IntPtr.Zero)
                {
                    ThrowLastWin32("CreateIoCompletionPort");
                }

                AssociateCompletionPort(job, completionPort);
                process = CreateSuspendedProcess(commandLine, workingDirectory);
                processCreated = true;

                if (!AssignProcessToJobObject(job, process.hProcess))
                {
                    ThrowLastWin32("AssignProcessToJobObject");
                }

                bool belongsToJob;
                if (!IsProcessInJob(process.hProcess, job, out belongsToJob))
                {
                    ThrowLastWin32("IsProcessInJob");
                }

                if (!belongsToJob)
                {
                    throw new InvalidDataException(
                        "Original root process handle is not a member of the supervisor Job Object");
                }

                RootIdentity rootIdentity = CaptureRootIdentity(process);
                WriteSignedEvidence(
                    evidencePath,
                    evidenceKeyBase64,
                    CreateEvidencePayload(
                        false,
                        rootIdentity,
                        false,
                        completionDiagnostics,
                        null));

                if (ResumeThread(process.hThread) == 0xffffffffU)
                {
                    ThrowLastWin32("ResumeThread");
                }

                RawArtifact rawArtifact = ReceiveAndPersistRawArtifact(
                    rawPipe,
                    connectionWait,
                    process.dwProcessId,
                    process.hProcess,
                    challenge,
                    pendingRaw,
                    deadline);

                pendingRaw.Dispose();
                pendingRaw = null;

                WaitForJobToDrain(job, completionPort, completionDiagnostics, deadline);

                uint exitCode;
                if (!GetExitCodeProcess(process.hProcess, out exitCode))
                {
                    ThrowLastWin32("GetExitCodeProcess");
                }

                if (exitCode == StillActive)
                {
                    throw new InvalidDataException(
                        "Job accounting reached zero while the root process is still active");
                }

                if (exitCode != 0)
                {
                    throw new InvalidDataException(
                        "Benchmark root process exited with code " +
                        exitCode.ToString(CultureInfo.InvariantCulture));
                }

                try
                {
                    File.Move(pendingRawPath, canonicalRawPath);
                }
                catch (IOException exception)
                {
                    throw new IOException(
                        "Canonical raw publish failed because the destination already exists or the atomic move was rejected",
                        exception);
                }
                rawPublished = true;

                WriteSignedEvidence(
                    evidencePath,
                    evidenceKeyBase64,
                    CreateEvidencePayload(
                        true,
                        rootIdentity,
                        true,
                        completionDiagnostics,
                        rawArtifact));
                finalEvidencePublished = true;
                return 0;
            }
            catch
            {
                if (job != IntPtr.Zero)
                {
                    TryTerminateJob(job);
                }

                if (processCreated && process.hProcess != IntPtr.Zero)
                {
                    TryTerminateProcess(process.hProcess);
                }

                if (rawPublished && !finalEvidencePublished)
                {
                    TryDeleteFile(canonicalRawPath);
                }

                throw;
            }
            finally
            {
                if (pendingRaw != null)
                {
                    pendingRaw.Dispose();
                }

                if (!rawPublished)
                {
                    TryDeleteFile(pendingRawPath);
                }

                if (rawPipe != null)
                {
                    rawPipe.Dispose();
                }

                if (process.hThread != IntPtr.Zero)
                {
                    CloseHandle(process.hThread);
                }

                if (process.hProcess != IntPtr.Zero)
                {
                    if (!String.IsNullOrEmpty(processObservationFile))
                    {
                        try { WriteProcessObservation(processObservationFile, process); }
                        catch (Exception ex) { Console.Error.WriteLine("Job root exit observation: " + ex.Message); }
                    }
                    CloseHandle(process.hProcess);
                }

                if (completionPort != IntPtr.Zero)
                {
                    CloseHandle(completionPort);
                }

                if (job != IntPtr.Zero)
                {
                    CloseHandle(job);
                }
            }
        }

        private static void ValidateRunArguments(
            string commandLine,
            string workingDirectory,
            string evidencePath,
            string evidenceKeyBase64,
            string canonicalRawPath,
            string rawPipeName,
            int timeoutMilliseconds)
        {
            if (string.IsNullOrWhiteSpace(commandLine) || commandLine.IndexOf('\0') >= 0)
            {
                throw new InvalidDataException("Windows Job command line is invalid");
            }

            if (string.IsNullOrWhiteSpace(workingDirectory) ||
                !Path.IsPathRooted(workingDirectory) ||
                !Directory.Exists(workingDirectory))
            {
                throw new InvalidDataException("Windows Job working directory must exist and be absolute");
            }

            ValidateAbsoluteOutputPath(evidencePath, "Evidence path");
            ValidateAbsoluteOutputPath(canonicalRawPath, "Canonical raw path");
            if (string.Equals(
                Path.GetFullPath(evidencePath),
                Path.GetFullPath(canonicalRawPath),
                StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("Evidence path and canonical raw path must differ");
            }

            if (File.Exists(canonicalRawPath) || Directory.Exists(canonicalRawPath))
            {
                throw new IOException("Refusing to overwrite canonical raw artifact: " + canonicalRawPath);
            }

            if (string.IsNullOrWhiteSpace(evidenceKeyBase64))
            {
                throw new InvalidDataException("Windows Job evidence HMAC key is missing");
            }

            byte[] key;
            try
            {
                key = Convert.FromBase64String(evidenceKeyBase64);
            }
            catch (FormatException exception)
            {
                throw new InvalidDataException("Windows Job evidence HMAC key is not base64", exception);
            }

            if (key.Length < 32)
            {
                throw new InvalidDataException("Windows Job evidence HMAC key must contain at least 256 bits");
            }

            Array.Clear(key, 0, key.Length);

            if (string.IsNullOrWhiteSpace(rawPipeName) ||
                rawPipeName.Length > 240 ||
                rawPipeName.IndexOf('\0') >= 0 ||
                rawPipeName.IndexOf('\\') >= 0 ||
                rawPipeName.IndexOf('/') >= 0)
            {
                throw new InvalidDataException("Windows raw pipe name is invalid");
            }

            if (timeoutMilliseconds <= 0)
            {
                throw new InvalidDataException("Windows Job supervisor timeout must be positive");
            }
        }

        private static void ValidateAbsoluteOutputPath(string value, string label)
        {
            if (string.IsNullOrWhiteSpace(value) ||
                value.IndexOf('\0') >= 0 ||
                !Path.IsPathRooted(value))
            {
                throw new InvalidDataException(label + " must be an absolute file path");
            }

            string directory = Path.GetDirectoryName(Path.GetFullPath(value));
            if (string.IsNullOrWhiteSpace(directory))
            {
                throw new InvalidDataException(label + " does not have a parent directory");
            }

            Directory.CreateDirectory(directory);
        }

        private static string CreatePendingRawPath(string canonicalRawPath)
        {
            string fullPath = Path.GetFullPath(canonicalRawPath);
            string directory = Path.GetDirectoryName(fullPath);
            string name = Path.GetFileName(fullPath);
            return Path.Combine(
                directory,
                "." + name + ".godottsx-" + Guid.NewGuid().ToString("N") + ".pending");
        }

        private static FileStream OpenPendingRawFile(string pendingRawPath)
        {
            return new FileStream(
                pendingRawPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                4096,
                FileOptions.WriteThrough);
        }

        private static NamedPipeServerStream CreateCurrentUserPipe(string pipeName)
        {
            SecurityIdentifier currentUser = WindowsIdentity.GetCurrent().User;
            if (currentUser == null)
            {
                throw new InvalidOperationException("Unable to resolve current Windows user SID");
            }

            PipeSecurity security = new PipeSecurity();
            security.SetAccessRuleProtection(true, false);
            security.SetOwner(currentUser);
            security.AddAccessRule(new PipeAccessRule(
                currentUser,
                PipeAccessRights.ReadWrite | PipeAccessRights.CreateNewInstance,
                AccessControlType.Allow));

            return new NamedPipeServerStream(
                pipeName,
                PipeDirection.InOut,
                1,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous,
                PipeBufferBytes,
                PipeBufferBytes,
                security,
                HandleInheritability.None,
                (PipeAccessRights)0);
        }

        private static ProcessInformation CreateSuspendedProcess(
            string commandLine,
            string workingDirectory)
        {
            StartupInfo startup = new StartupInfo();
            startup.cb = (uint)Marshal.SizeOf(typeof(StartupInfo));
            startup.dwFlags = StartfUseStdHandles;
            startup.hStdInput = GetStdHandle(-10);
            startup.hStdOutput = GetStdHandle(-11);
            startup.hStdError = GetStdHandle(-12);

            ProcessInformation process;
            StringBuilder mutableCommandLine = new StringBuilder(commandLine);
            if (!CreateProcessW(
                null,
                mutableCommandLine,
                IntPtr.Zero,
                IntPtr.Zero,
                true,
                CreateSuspended | CreateUnicodeEnvironment,
                IntPtr.Zero,
                workingDirectory,
                ref startup,
                out process))
            {
                ThrowLastWin32("CreateProcessW");
            }

            return process;
        }

        private static void ConfigureKillOnClose(IntPtr job)
        {
            JobObjectExtendedLimitInformation information =
                new JobObjectExtendedLimitInformation();
            information.BasicLimitInformation.LimitFlags = JobObjectLimitKillOnJobClose;
            SetJobInformation(
                job,
                JobObjectExtendedLimitInformationClass,
                information,
                "SetInformationJobObject(KILL_ON_JOB_CLOSE)");
        }

        private static void AssociateCompletionPort(IntPtr job, IntPtr completionPort)
        {
            JobObjectAssociateCompletionPort association =
                new JobObjectAssociateCompletionPort();
            association.CompletionKey = CompletionKeyPointer();
            association.CompletionPort = completionPort;
            SetJobInformation(
                job,
                JobObjectAssociateCompletionPortInformationClass,
                association,
                "SetInformationJobObject(completion port)");
        }

        private static void SetJobInformation<T>(
            IntPtr job,
            int informationClass,
            T information,
            string operation)
            where T : struct
        {
            int size = Marshal.SizeOf(typeof(T));
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(information, pointer, false);
                if (!SetInformationJobObject(job, informationClass, pointer, (uint)size))
                {
                    ThrowLastWin32(operation);
                }
            }
            finally
            {
                Marshal.FreeHGlobal(pointer);
            }
        }

        // The PowerShell supervisor reports its own failure code. Keep the
        // game's status and timestamps while we still own its original handle.
        private static void WriteProcessObservation(string file, ProcessInformation process)
        {
            using (EventWaitHandle exited = new EventWaitHandle(false, EventResetMode.ManualReset))
            {
                exited.SafeWaitHandle = new SafeWaitHandle(process.hProcess, false);
                if (!exited.WaitOne(5000)) throw new TimeoutException("Root process has not exited");
            }
            uint code;
            NativeFileTime started, ended, kernel, user;
            if (!GetExitCodeProcess(process.hProcess, out code)) ThrowLastWin32("GetExitCodeProcess");
            if (!GetProcessTimes(process.hProcess, out started, out ended, out kernel, out user))
                ThrowLastWin32("GetProcessTimes");
            var observation = new {
                pid = process.dwProcessId, exitCode = code,
                startedAt = DateTime.FromFileTimeUtc((long)CombineFileTime(started)).ToString("o"),
                endedAt = DateTime.FromFileTimeUtc((long)CombineFileTime(ended)).ToString("o")
            };
            using (FileStream stream = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
            using (StreamWriter writer = new StreamWriter(stream, new UTF8Encoding(false)))
                writer.Write(CreateJsonSerializer().Serialize(observation));
        }

        private static RootIdentity CaptureRootIdentity(ProcessInformation process)
        {
            NativeFileTime creationTime;
            NativeFileTime exitTime;
            NativeFileTime kernelTime;
            NativeFileTime userTime;
            if (!GetProcessTimes(
                process.hProcess,
                out creationTime,
                out exitTime,
                out kernelTime,
                out userTime))
            {
                ThrowLastWin32("GetProcessTimes");
            }

            uint capacity = 32768;
            StringBuilder imagePath = new StringBuilder((int)capacity);
            if (!QueryFullProcessImageNameW(process.hProcess, 0, imagePath, ref capacity))
            {
                ThrowLastWin32("QueryFullProcessImageNameW");
            }

            string fullImagePath = Path.GetFullPath(imagePath.ToString());
            RootIdentity identity = new RootIdentity();
            identity.ProcessId = process.dwProcessId;
            identity.CreationTimeFileTime = CombineFileTime(creationTime)
                .ToString(CultureInfo.InvariantCulture);
            identity.ImagePath = fullImagePath;
            identity.ImageSha256 = ComputeFileSha256(fullImagePath);
            return identity;
        }

        private static ulong CombineFileTime(NativeFileTime value)
        {
            return ((ulong)value.HighDateTime << 32) | (ulong)value.LowDateTime;
        }

        private static string ComputeFileSha256(string path)
        {
            using (FileStream stream = new FileStream(
                path,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read | FileShare.Delete))
            using (SHA256 sha256 = SHA256.Create())
            {
                return ToLowerHex(sha256.ComputeHash(stream));
            }
        }

        private static RawArtifact ReceiveAndPersistRawArtifact(
            NamedPipeServerStream pipe,
            IAsyncResult connectionWait,
            uint expectedRootProcessId,
            IntPtr expectedRootProcessHandle,
            byte[] challenge,
            FileStream pendingRaw,
            Deadline deadline)
        {
            WaitForPipeConnection(
                pipe,
                connectionWait,
                expectedRootProcessHandle,
                deadline);

            uint clientProcessId;
            if (!GetNamedPipeClientProcessId(
                pipe.SafePipeHandle.DangerousGetHandle(),
                out clientProcessId))
            {
                ThrowLastWin32("GetNamedPipeClientProcessId");
            }

            if (clientProcessId != expectedRootProcessId)
            {
                throw new InvalidDataException(
                    "Raw pipe client processId " +
                    clientProcessId.ToString(CultureInfo.InvariantCulture) +
                    " does not equal root processId " +
                    expectedRootProcessId.ToString(CultureInfo.InvariantCulture));
            }

            byte[] challengeFrame = new byte[ServerMagic.Length + challenge.Length];
            Buffer.BlockCopy(ServerMagic, 0, challengeFrame, 0, ServerMagic.Length);
            Buffer.BlockCopy(challenge, 0, challengeFrame, ServerMagic.Length, challenge.Length);
            WriteWithDeadline(pipe, challengeFrame, deadline, "raw challenge write");

            byte[] responseHeader = ReadExact(
                pipe,
                ClientMagic.Length + challenge.Length + 8,
                deadline,
                "raw response header");
            AssertBytesEqual(responseHeader, 0, ClientMagic, "Raw response magic mismatch");
            AssertBytesEqual(
                responseHeader,
                ClientMagic.Length,
                challenge,
                "Raw response challenge mismatch");

            ulong payloadLength = ReadUInt64LittleEndian(
                responseHeader,
                ClientMagic.Length + challenge.Length);
            if (payloadLength == 0 || payloadLength > MaximumPayloadBytes)
            {
                throw new InvalidDataException(
                    "Raw payload length must be between 1 and 67108864 bytes");
            }

            byte[] payload = ReadExact(
                pipe,
                checked((int)payloadLength),
                deadline,
                "raw payload");
            ValidateJsonPayload(payload);

            byte[] digest;
            using (SHA256 sha256 = SHA256.Create())
            {
                digest = sha256.ComputeHash(payload);
            }

            pendingRaw.Write(payload, 0, payload.Length);
            pendingRaw.Flush(true);

            ByHandleFileInformation information;
            if (!GetFileInformationByHandle(
                pendingRaw.SafeFileHandle.DangerousGetHandle(),
                out information))
            {
                ThrowLastWin32("GetFileInformationByHandle(raw pending artifact)");
            }

            RawArtifact artifact = new RawArtifact();
            artifact.Bytes = payloadLength;
            artifact.Sha256 = ToLowerHex(digest);
            artifact.FileId = FormatFileId(information);
            artifact.Flushed = true;
            using (SHA256 sha256 = SHA256.Create())
            {
                artifact.ChallengeSha256 = ToLowerHex(sha256.ComputeHash(challenge));
            }
            WriteWithDeadline(
                pipe,
                AcknowledgementMagic,
                deadline,
                "raw acknowledgement write");

            return artifact;
        }

        private static void WaitForPipeConnection(
            NamedPipeServerStream pipe,
            IAsyncResult wait,
            IntPtr rootProcessHandle,
            Deadline deadline)
        {
            int remaining = deadline.RemainingMilliseconds("raw pipe connection");
            using (EventWaitHandle processWait = new EventWaitHandle(
                false,
                EventResetMode.AutoReset))
            {
                processWait.SafeWaitHandle = new SafeWaitHandle(
                    rootProcessHandle,
                    false);
                int signaled = WaitHandle.WaitAny(
                    new WaitHandle[] { wait.AsyncWaitHandle, processWait },
                    remaining);
                if (signaled == WaitHandle.WaitTimeout)
                {
                    throw new TimeoutException(
                        "Timed out waiting for root raw pipe connection");
                }
                if (signaled == 1)
                {
                    uint exitCode;
                    if (!GetExitCodeProcess(rootProcessHandle, out exitCode))
                    {
                        ThrowLastWin32("GetExitCodeProcess before raw pipe connection");
                    }
                    throw new InvalidDataException(
                        "Benchmark root exited before raw publication with exit code " +
                        exitCode.ToString(CultureInfo.InvariantCulture));
                }
            }

            pipe.EndWaitForConnection(wait);
        }

        private static void WriteWithDeadline(
            Stream stream,
            byte[] bytes,
            Deadline deadline,
            string operation)
        {
            IAsyncResult write = stream.BeginWrite(bytes, 0, bytes.Length, null, null);
            int remaining = deadline.RemainingMilliseconds(operation);
            if (!write.AsyncWaitHandle.WaitOne(remaining))
            {
                throw new TimeoutException("Timed out during " + operation);
            }

            stream.EndWrite(write);
            stream.Flush();
        }

        private static byte[] ReadExact(
            Stream stream,
            int byteCount,
            Deadline deadline,
            string operation)
        {
            byte[] result = new byte[byteCount];
            int offset = 0;
            while (offset < byteCount)
            {
                int request = Math.Min(PipeBufferBytes, byteCount - offset);
                IAsyncResult read = stream.BeginRead(result, offset, request, null, null);
                int remaining = deadline.RemainingMilliseconds(operation);
                if (!read.AsyncWaitHandle.WaitOne(remaining))
                {
                    throw new TimeoutException("Timed out during " + operation);
                }

                int count = stream.EndRead(read);
                if (count <= 0)
                {
                    throw new EndOfStreamException(
                        "Raw pipe closed before " + operation + " completed");
                }

                offset += count;
            }

            return result;
        }

        private static void AssertBytesEqual(
            byte[] actual,
            int actualOffset,
            byte[] expected,
            string message)
        {
            for (int index = 0; index < expected.Length; index++)
            {
                if (actual[actualOffset + index] != expected[index])
                {
                    throw new InvalidDataException(message);
                }
            }
        }

        private static ulong ReadUInt64LittleEndian(byte[] bytes, int offset)
        {
            ulong value = 0;
            for (int index = 0; index < 8; index++)
            {
                value |= ((ulong)bytes[offset + index]) << (index * 8);
            }

            return value;
        }

        private static void ValidateJsonPayload(byte[] payload)
        {
            string json;
            try
            {
                json = new UTF8Encoding(false, true).GetString(payload);
            }
            catch (DecoderFallbackException exception)
            {
                throw new InvalidDataException("Raw payload is not valid UTF-8", exception);
            }

            JavaScriptSerializer serializer = CreateJsonSerializer();
            object root;
            try
            {
                root = serializer.DeserializeObject(json);
            }
            catch (Exception exception)
            {
                throw new InvalidDataException("Raw payload is not valid JSON", exception);
            }

            if (!(root is IDictionary<string, object>))
            {
                throw new InvalidDataException("Raw JSON payload root must be an object");
            }
        }

        private static void WaitForJobToDrain(
            IntPtr job,
            IntPtr completionPort,
            CompletionDiagnostics diagnostics,
            Deadline deadline)
        {
            while (true)
            {
                JobObjectBasicAccountingInformationStruct accounting =
                    QueryJobAccounting(job);
                if (accounting.ActiveProcesses == 0)
                {
                    return;
                }

                int remaining = deadline.RemainingMilliseconds("Job drain");
                uint waitMilliseconds = (uint)Math.Min(100, remaining);
                uint completionCode;
                UIntPtr completionKey;
                IntPtr overlapped;
                bool received = GetQueuedCompletionStatus(
                    completionPort,
                    out completionCode,
                    out completionKey,
                    out overlapped,
                    waitMilliseconds);

                if (!received)
                {
                    int error = Marshal.GetLastWin32Error();
                    if (error == WaitTimeout)
                    {
                        continue;
                    }

                    throw new Win32Exception(error, "GetQueuedCompletionStatus failed");
                }

                if (completionKey.ToUInt64() != CompletionKeyValue)
                {
                    throw new InvalidDataException("Windows Job completion key mismatch");
                }

                if (completionCode == JobObjectMessageNewProcess)
                {
                    ulong processIdValue = unchecked((ulong)overlapped.ToInt64());
                    if (processIdValue > 0 && processIdValue <= uint.MaxValue)
                    {
                        diagnostics.ObservedNewProcessIds.Add((uint)processIdValue);
                    }
                }
                else if (completionCode == JobObjectMessageActiveProcessZero)
                {
                    diagnostics.ObservedActiveProcessZero = true;
                }
            }
        }

        private static JobObjectBasicAccountingInformationStruct QueryJobAccounting(IntPtr job)
        {
            int size = Marshal.SizeOf(typeof(JobObjectBasicAccountingInformationStruct));
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                uint returned;
                if (!QueryInformationJobObject(
                    job,
                    JobObjectBasicAccountingInformationClass,
                    pointer,
                    (uint)size,
                    out returned))
                {
                    ThrowLastWin32("QueryInformationJobObject(BasicAccountingInformation)");
                }

                if (returned != 0 && returned < (uint)size)
                {
                    throw new InvalidDataException(
                        "QueryInformationJobObject returned truncated accounting information");
                }

                return (JobObjectBasicAccountingInformationStruct)Marshal.PtrToStructure(
                    pointer,
                    typeof(JobObjectBasicAccountingInformationStruct));
            }
            finally
            {
                Marshal.FreeHGlobal(pointer);
            }
        }

        private static Dictionary<string, object> CreateEvidencePayload(
            bool complete,
            RootIdentity root,
            bool reachedZero,
            CompletionDiagnostics diagnostics,
            RawArtifact rawArtifact)
        {
            Dictionary<string, object> rootObject = new Dictionary<string, object>();
            rootObject.Add("processId", root.ProcessId);
            rootObject.Add("creationTimeFileTime", root.CreationTimeFileTime);
            rootObject.Add("imagePath", root.ImagePath);
            rootObject.Add("imageSha256", root.ImageSha256);

            Dictionary<string, object> membershipProof = new Dictionary<string, object>();
            membershipProof.Add("method", "IsProcessInJob(original-process-handle)");
            membershipProof.Add("verified", true);

            Dictionary<string, object> drain = new Dictionary<string, object>();
            drain.Add("method", "QueryInformationJobObject.ActiveProcesses");
            drain.Add("reachedZero", reachedZero);

            List<uint> observedIds = new List<uint>(diagnostics.ObservedNewProcessIds);
            observedIds.Sort();
            Dictionary<string, object> completion = new Dictionary<string, object>();
            completion.Add("deliveryGuaranteed", false);
            completion.Add("observedNewProcessIds", observedIds.ToArray());
            completion.Add("observedActiveProcessZero", diagnostics.ObservedActiveProcessZero);

            Dictionary<string, object> job = new Dictionary<string, object>();
            job.Add("root", rootObject);
            job.Add("membershipProof", membershipProof);
            job.Add("drain", drain);
            job.Add("completionDiagnostics", completion);

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload.Add("schemaVersion", 3);
            payload.Add("complete", complete);
            payload.Add("job", job);
            payload.Add(
                "rawArtifact",
                rawArtifact == null ? null : CreateRawArtifactEvidence(root, rawArtifact));
            return payload;
        }

        private static Dictionary<string, object> CreateRawArtifactEvidence(
            RootIdentity root,
            RawArtifact rawArtifact)
        {
            Dictionary<string, object> producer = new Dictionary<string, object>();
            producer.Add("processId", root.ProcessId);
            producer.Add("equalsJobRoot", true);

            Dictionary<string, object> writer = new Dictionary<string, object>();
            writer.Add("role", "windows-job-supervisor");

            Dictionary<string, object> transport = new Dictionary<string, object>();
            transport.Add("protocol", "named-pipe-raw-stream-v1");
            transport.Add("challengeSha256", rawArtifact.ChallengeSha256);

            Dictionary<string, object> file = new Dictionary<string, object>();
            file.Add("bytes", checked((long)rawArtifact.Bytes));
            file.Add("sha256", rawArtifact.Sha256);
            file.Add("fileId", rawArtifact.FileId);
            file.Add("flushed", rawArtifact.Flushed);

            Dictionary<string, object> result = new Dictionary<string, object>();
            result.Add("contentProducer", producer);
            result.Add("fileWriter", writer);
            result.Add("transport", transport);
            result.Add("file", file);
            return result;
        }

        private static void WriteSignedEvidence(
            string evidencePath,
            string evidenceKeyBase64,
            Dictionary<string, object> payloadObject)
        {
            JavaScriptSerializer serializer = CreateJsonSerializer();
            string payload = serializer.Serialize(payloadObject);
            byte[] key = Convert.FromBase64String(evidenceKeyBase64);
            string signature;
            try
            {
                using (HMACSHA256 hmac = new HMACSHA256(key))
                {
                    signature = ToLowerHex(hmac.ComputeHash(Encoding.UTF8.GetBytes(payload)));
                }
            }
            finally
            {
                Array.Clear(key, 0, key.Length);
            }

            Dictionary<string, object> wrapper = new Dictionary<string, object>();
            wrapper.Add("payload", payload);
            wrapper.Add("hmacSha256", signature);
            string wrapperJson = serializer.Serialize(wrapper) + "\n";
            PublishEvidenceAtomically(evidencePath, wrapperJson);
        }

        private static void PublishEvidenceAtomically(string evidencePath, string json)
        {
            string fullPath = Path.GetFullPath(evidencePath);
            string directory = Path.GetDirectoryName(fullPath);
            string pendingPath = Path.Combine(
                directory,
                "." + Path.GetFileName(fullPath) + "." +
                Guid.NewGuid().ToString("N") + ".pending");
            bool pendingExists = false;
            try
            {
                byte[] bytes = new UTF8Encoding(false).GetBytes(json);
                using (FileStream stream = new FileStream(
                    pendingPath,
                    FileMode.CreateNew,
                    FileAccess.Write,
                    FileShare.None,
                    4096,
                    FileOptions.WriteThrough))
                {
                    pendingExists = true;
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush(true);
                }

                if (File.Exists(fullPath))
                {
                    File.Replace(pendingPath, fullPath, null, true);
                }
                else
                {
                    File.Move(pendingPath, fullPath);
                }

                pendingExists = false;
            }
            finally
            {
                if (pendingExists)
                {
                    TryDeleteFile(pendingPath);
                }
            }
        }

        private static JavaScriptSerializer CreateJsonSerializer()
        {
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            serializer.MaxJsonLength = int.MaxValue;
            serializer.RecursionLimit = 128;
            return serializer;
        }

        private static string FormatFileId(ByHandleFileInformation information)
        {
            ulong fileIndex = ((ulong)information.FileIndexHigh << 32) |
                (ulong)information.FileIndexLow;
            return information.VolumeSerialNumber.ToString("x8", CultureInfo.InvariantCulture) +
                ":" + fileIndex.ToString("x16", CultureInfo.InvariantCulture);
        }

        private static byte[] CreateRandomBytes(int count)
        {
            byte[] bytes = new byte[count];
            using (RandomNumberGenerator random = RandomNumberGenerator.Create())
            {
                random.GetBytes(bytes);
            }

            return bytes;
        }

        private static string ToLowerHex(byte[] bytes)
        {
            return BitConverter.ToString(bytes).Replace("-", string.Empty).ToLowerInvariant();
        }

        private static IntPtr CompletionKeyPointer()
        {
            if (IntPtr.Size == 4)
            {
                return new IntPtr(unchecked((int)CompletionKeyValue));
            }

            return new IntPtr(unchecked((long)CompletionKeyValue));
        }

        private static void TryTerminateJob(IntPtr job)
        {
            try
            {
                TerminateJobObject(job, 255);
            }
            catch
            {
            }
        }

        private static void TryTerminateProcess(IntPtr process)
        {
            try
            {
                TerminateProcess(process, 255);
            }
            catch
            {
            }
        }

        private static void TryDeleteFile(string path)
        {
            try
            {
                if (!string.IsNullOrWhiteSpace(path) && File.Exists(path))
                {
                    File.Delete(path);
                }
            }
            catch
            {
            }
        }

        private static void ThrowLastWin32(string operation)
        {
            int error = Marshal.GetLastWin32Error();
            throw new Win32Exception(error, operation + " failed");
        }
    }
}
