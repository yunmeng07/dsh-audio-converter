param(
    [int]$TargetPid = 0,
    [string]$ProcessName = ''
)

# Read QQ Music's current in-memory authst token without writing it to disk.
# Success: prints only the token to stdout and exits 0.
# No matching process / token: exits 2. Access denied: exits 4. Other: exits 3.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class QQMusicAuthScanner
{
    private const uint PROCESS_VM_READ = 0x0010;
    private const uint PROCESS_QUERY_INFORMATION = 0x0400;
    private const uint MEM_COMMIT = 0x1000;
    private const uint PAGE_NOACCESS = 0x01;
    private const uint PAGE_GUARD = 0x100;
    private const int CHUNK = 1024 * 1024;

    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORY_BASIC_INFORMATION
    {
        public IntPtr BaseAddress;
        public IntPtr AllocationBase;
        public uint AllocationProtect;
        public ushort PartitionId;
        public UIntPtr RegionSize;
        public uint State;
        public uint Protect;
        public uint Type;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UIntPtr VirtualQueryEx(IntPtr hProcess, IntPtr lpAddress, out MEMORY_BASIC_INFORMATION lpBuffer, UIntPtr dwLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, UIntPtr dwSize, out UIntPtr lpNumberOfBytesRead);

    private static readonly byte[][] patterns = new byte[][]
    {
        Encoding.ASCII.GetBytes("\"authst\""),
        Encoding.ASCII.GetBytes("\\\"authst\\\""),
        Encoding.ASCII.GetBytes("authst="),
        Encoding.Unicode.GetBytes("authst")
    };

    public static string ScanProcesses(string filter)
    {
        Process[] procs;
        try { procs = Process.GetProcesses(); }
        catch (Exception ex) { throw new InvalidOperationException("Cannot enumerate processes: " + ex.Message); }

        List<Process> candidates = new List<Process>();
        foreach (Process p in procs)
        {
            try
            {
                string name = p.ProcessName.ToLowerInvariant();
                bool match;
                if (!String.IsNullOrEmpty(filter))
                {
                    string wanted = filter.ToLowerInvariant();
                    if (wanted.EndsWith(".exe")) wanted = wanted.Substring(0, wanted.Length - 4);
                    match = name == wanted || name.StartsWith(wanted);
                }
                else
                {
                    match = name == "qqmusic" || name.StartsWith("qqmusic");
                }
                if (match) candidates.Add(p);
                else p.Dispose();
            }
            catch { try { p.Dispose(); } catch { } }
        }

        candidates.Sort(delegate(Process a, Process b)
        {
            int an = a.ProcessName.ToLowerInvariant() == "qqmusic" ? 0 : 1;
            int bn = b.ProcessName.ToLowerInvariant() == "qqmusic" ? 0 : 1;
            if (an != bn) return an.CompareTo(bn);
            return a.Id.CompareTo(b.Id);
        });

        if (candidates.Count == 0) return null;
        List<string> failures = new List<string>();
        foreach (Process p in candidates)
        {
            try
            {
                string token = ScanPidInternal(p.Id);
                if (token != null) return token;
            }
            catch (Exception ex)
            {
                failures.Add("PID " + p.Id + ": " + ex.Message);
            }
        }
        if (failures.Count == candidates.Count)
        {
            throw new UnauthorizedAccessException(String.Join(" | ", failures.ToArray()));
        }
        return null;
    }

    public static string ScanPid(int pid)
    {
        return ScanPidInternal(pid);
    }

    private static string ScanPidInternal(int pid)
    {
        IntPtr h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid);
        if (h == IntPtr.Zero)
        {
            int err = Marshal.GetLastWin32Error();
            throw new UnauthorizedAccessException("OpenProcess failed for PID " + pid + " (Win32 error " + err + ")");
        }
        try
        {
            ulong addr = 0;
            const ulong max = 0x7FFFFFFFFFFFUL;
            byte[] carry = new byte[0];
            UIntPtr mbiSize = (UIntPtr)(uint)Marshal.SizeOf(typeof(MEMORY_BASIC_INFORMATION));

            while (addr < max)
            {
                MEMORY_BASIC_INFORMATION mbi;
                UIntPtr got = VirtualQueryEx(h, new IntPtr(unchecked((long)addr)), out mbi, mbiSize);
                if (got == UIntPtr.Zero) break;
                ulong baseAddr = unchecked((ulong)mbi.BaseAddress.ToInt64());
                ulong regionSize = mbi.RegionSize.ToUInt64();
                ulong next = baseAddr + regionSize;

                if (mbi.State == MEM_COMMIT && regionSize > 0 &&
                    (mbi.Protect & PAGE_NOACCESS) == 0 && (mbi.Protect & PAGE_GUARD) == 0)
                {
                    ulong offset = 0;
                    while (offset < regionSize)
                    {
                        int count = (int)Math.Min((ulong)CHUNK, regionSize - offset);
                        byte[] buffer = new byte[count];
                        UIntPtr read;
                        bool ok = ReadProcessMemory(h, new IntPtr(unchecked((long)(baseAddr + offset))), buffer, (UIntPtr)(uint)count, out read);
                        if (ok && read.ToUInt64() > 0)
                        {
                            int n = (int)Math.Min((ulong)count, read.ToUInt64());
                            byte[] joined = new byte[carry.Length + n];
                            Buffer.BlockCopy(carry, 0, joined, 0, carry.Length);
                            Buffer.BlockCopy(buffer, 0, joined, carry.Length, n);
                            string token = Extract(joined);
                            if (token != null) return token;
                            int keep = Math.Min(4096, joined.Length);
                            carry = new byte[keep];
                            Buffer.BlockCopy(joined, joined.Length - keep, carry, 0, keep);
                        }
                        offset += (ulong)count;
                    }
                }
                if (next <= addr) break;
                addr = next;
            }
            return null;
        }
        finally
        {
            CloseHandle(h);
        }
    }

    private static string Extract(byte[] data)
    {
        for (int pi = 0; pi < 3; pi++)
        {
            byte[] pat = patterns[pi];
            int pos = 0;
            while ((pos = IndexOf(data, pat, pos)) >= 0)
            {
                string tok = TokenAfterBytes(data, pos + pat.Length);
                if (tok != null) return tok;
                pos++;
            }
        }
        byte[] u16 = patterns[3];
        int upos = 0;
        while ((upos = IndexOf(data, u16, upos)) >= 0)
        {
            int n = Math.Min(2048, data.Length - upos);
            string text = Encoding.Unicode.GetString(data, upos, n);
            int at = text.IndexOf("authst", StringComparison.Ordinal);
            if (at >= 0)
            {
                string tok = TokenAfterString(text, at + 6);
                if (tok != null) return tok;
            }
            upos += 2;
        }
        return null;
    }

    private static string TokenAfterBytes(byte[] data, int start)
    {
        int i = start;
        while (i < data.Length)
        {
            byte b = data[i];
            if (b == ':' || b == '=' || b == ' ' || b == '\t' || b == '\\' || b == '"') i++;
            else break;
        }
        int s = i;
        while (i < data.Length && IsTokenByte(data[i])) i++;
        if (i - s > 20) return Encoding.ASCII.GetString(data, s, i - s);
        return null;
    }

    private static string TokenAfterString(string text, int start)
    {
        int i = start;
        while (i < text.Length)
        {
            char c = text[i];
            if (c == ':' || c == '=' || c == ' ' || c == '\t' || c == '\\' || c == '"') i++;
            else break;
        }
        int s = i;
        while (i < text.Length && IsTokenChar(text[i])) i++;
        if (i - s > 20) return text.Substring(s, i - s);
        return null;
    }

    private static bool IsTokenByte(byte b)
    {
        return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '-' || b == '_' || b == '=';
    }

    private static bool IsTokenChar(char c)
    {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '=';
    }

    private static int IndexOf(byte[] haystack, byte[] needle, int start)
    {
        if (start < 0) start = 0;
        int limit = haystack.Length - needle.Length;
        for (int i = start; i <= limit; i++)
        {
            int j = 0;
            while (j < needle.Length && haystack[i + j] == needle[j]) j++;
            if (j == needle.Length) return i;
        }
        return -1;
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp

try {
    if ($TargetPid -gt 0) {
        $token = [QQMusicAuthScanner]::ScanPid($TargetPid)
    } else {
        $token = [QQMusicAuthScanner]::ScanProcesses($ProcessName)
    }
    if ([string]::IsNullOrEmpty($token)) { exit 2 }
    [Console]::Out.WriteLine($token)
    exit 0
} catch [System.UnauthorizedAccessException] {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 4
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 3
}
