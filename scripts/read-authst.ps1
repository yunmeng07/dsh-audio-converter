param(
    [int]$TargetPid = 0,
    [string]$ProcessName = ''
)

# Read QQ Music's current in-memory authst tokens without writing them to disk.
# QQ Music can keep more than one authst-looking value in memory (including old
# or unrelated values), so print every candidate, one per line. The Node side
# tries the candidates against the official ekey API and caches the one that
# actually works.
# Success: prints candidate tokens to stdout and exits 0.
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
    private const int CARRY = 4096;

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
        Encoding.ASCII.GetBytes("\\\"authst\\\":\\\""),
        Encoding.ASCII.GetBytes("\"authst\":\""),
        Encoding.ASCII.GetBytes("\"authst\": \""),
        Encoding.Unicode.GetBytes("\"authst\":\""),
        Encoding.Unicode.GetBytes("\"authst\": \"")
    };

    public static string[] ScanAllProcesses(string filter)
    {
        var found = new HashSet<string>();
        Process[] procs;
        try { procs = Process.GetProcesses(); }
        catch (Exception ex) { throw new InvalidOperationException("Cannot enumerate processes: " + ex.Message); }

        var candidates = new List<Process>();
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

        if (candidates.Count == 0) return new string[0];
        var failures = new List<string>();
        int opened = 0;
        foreach (Process p in candidates)
        {
            try
            {
                ScanPidInternal(p.Id, found);
                opened++;
            }
            catch (Exception ex)
            {
                failures.Add("PID " + p.Id + ": " + ex.Message);
            }
            finally
            {
                try { p.Dispose(); } catch { }
            }
        }
        if (opened == 0 && failures.Count == candidates.Count)
        {
            throw new UnauthorizedAccessException(String.Join(" | ", failures.ToArray()));
        }
        return ToArray(found);
    }

    public static string[] ScanAllPid(int pid)
    {
        var found = new HashSet<string>();
        ScanPidInternal(pid, found);
        return ToArray(found);
    }

    private static string[] ToArray(HashSet<string> found)
    {
        string[] result = new string[found.Count];
        found.CopyTo(result);
        return result;
    }

    private static void ScanPidInternal(int pid, HashSet<string> found)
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
                            ExtractAll(joined, found);
                            int keep = Math.Min(CARRY, joined.Length);
                            carry = new byte[keep];
                            Buffer.BlockCopy(joined, joined.Length - keep, carry, 0, keep);
                        }
                        offset += (ulong)count;
                    }
                }
                if (next <= addr) break;
                addr = next;
            }
        }
        finally
        {
            CloseHandle(h);
        }
    }

    private static void ExtractAll(byte[] data, HashSet<string> found)
    {
        for (int pi = 0; pi < patterns.Length; pi++)
        {
            byte[] pat = patterns[pi];
            int pos = 0;
            while ((pos = IndexOf(data, pat, pos)) >= 0)
            {
                string tok = pi >= 3 ? TokenAfterUtf16(data, pos + pat.Length) : TokenAfterBytes(data, pos + pat.Length);
                if (tok != null) found.Add(tok);
                pos++;
            }
        }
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

    private static string TokenAfterUtf16(byte[] data, int start)
    {
        int i = start;
        while (i + 1 < data.Length)
        {
            char c = (char)(data[i] | (data[i + 1] << 8));
            if (c == ':' || c == '=' || c == ' ' || c == '\t' || c == '\\' || c == '"') { i += 2; continue; }
            break;
        }
        StringBuilder sb = new StringBuilder();
        while (i + 1 < data.Length)
        {
            char c = (char)(data[i] | (data[i + 1] << 8));
            if (IsTokenChar(c)) { sb.Append(c); i += 2; }
            else break;
        }
        return sb.Length > 20 ? sb.ToString() : null;
    }

    private static bool IsTokenByte(byte b)
    {
        return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') ||
               b == '-' || b == '_' || b == '=' || b == '+' || b == '/';
    }

    private static bool IsTokenChar(char c)
    {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
               c == '-' || c == '_' || c == '=' || c == '+' || c == '/';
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
        $tokens = [QQMusicAuthScanner]::ScanAllPid($TargetPid)
    } else {
        $tokens = [QQMusicAuthScanner]::ScanAllProcesses($ProcessName)
    }
    if ($null -eq $tokens -or $tokens.Count -eq 0) { exit 2 }
    foreach ($token in $tokens) {
        [Console]::Out.WriteLine($token)
    }
    exit 0
} catch [System.UnauthorizedAccessException] {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 4
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 3
}
