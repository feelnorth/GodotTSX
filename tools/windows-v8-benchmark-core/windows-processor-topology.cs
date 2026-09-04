using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;

namespace JsBradge.WindowsBenchmark
{
    public static class WindowsProcessorTopology
    {
        private const int RelationProcessorCore = 0;
        private const int ErrorInsufficientBuffer = 122;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetLogicalProcessorInformationEx(
            int relationshipType,
            IntPtr buffer,
            ref int returnedLength);

        public static string[] ReadPrimaryGroupPhysicalCoreMasks()
        {
            if (IntPtr.Size != 8)
            {
                throw new PlatformNotSupportedException(
                    "Windows benchmark topology requires a 64-bit process.");
            }

            int returnedLength = 0;
            if (GetLogicalProcessorInformationEx(
                    RelationProcessorCore,
                    IntPtr.Zero,
                    ref returnedLength) ||
                Marshal.GetLastWin32Error() != ErrorInsufficientBuffer ||
                returnedLength <= 0)
            {
                throw new Win32Exception(
                    Marshal.GetLastWin32Error(),
                    "Cannot query the Windows processor topology size.");
            }

            IntPtr buffer = Marshal.AllocHGlobal(returnedLength);
            try
            {
                if (!GetLogicalProcessorInformationEx(
                        RelationProcessorCore,
                        buffer,
                        ref returnedLength))
                {
                    throw new Win32Exception(
                        Marshal.GetLastWin32Error(),
                        "Cannot query the Windows processor topology.");
                }

                var masks = new List<ulong>();
                int offset = 0;
                while (offset < returnedLength)
                {
                    IntPtr record = IntPtr.Add(buffer, offset);
                    int relationship = Marshal.ReadInt32(record, 0);
                    int size = Marshal.ReadInt32(record, 4);
                    if (size < 8 || offset + size > returnedLength)
                    {
                        throw new InvalidOperationException(
                            "Windows returned a malformed processor topology record.");
                    }

                    if (relationship == RelationProcessorCore)
                    {
                        ushort groupCount = unchecked((ushort)Marshal.ReadInt16(record, 30));
                        const int firstGroupAffinityOffset = 32;
                        const int groupAffinitySize = 16;
                        for (int groupIndex = 0; groupIndex < groupCount; groupIndex += 1)
                        {
                            int groupOffset = firstGroupAffinityOffset +
                                groupIndex * groupAffinitySize;
                            if (groupOffset + groupAffinitySize > size)
                            {
                                throw new InvalidOperationException(
                                    "Windows returned a truncated processor group affinity.");
                            }
                            ushort group = unchecked((ushort)Marshal.ReadInt16(
                                record,
                                groupOffset + 8));
                            if (group != 0)
                            {
                                continue;
                            }
                            ulong mask = unchecked((ulong)Marshal.ReadInt64(
                                record,
                                groupOffset));
                            if (mask != 0)
                            {
                                masks.Add(mask);
                            }
                        }
                    }
                    offset += size;
                }

                if (masks.Count < 2)
                {
                    throw new InvalidOperationException(
                        "At least two physical cores in processor group 0 are required.");
                }
                masks.Sort();
                var result = new string[masks.Count];
                for (int index = 0; index < masks.Count; index += 1)
                {
                    result[index] = "0x" + masks[index].ToString("x");
                }
                return result;
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }
    }
}
