// Windows x64 전용 Win32 + UI Automation 보조기 C# 소스다.
// 전체 화면 캡처·좌표/전역 마우스·키보드 입력·클립보드·창 포커스 전환은 두지 않고,
// 지정된 단일 top-level 창 HWND의 PrintWindow 캡처와 UIA Button InvokePattern만 수행한다.
export const WIN32_HELPER_SOURCE = String.raw`using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace LophnNativeWindowHelper
{
    internal static class Program
    {
        private const uint DESKTOP_READOBJECTS = 0x0001;
        private const int UOI_NAME = 2;
        private const uint SPI_GETSCREENSAVERRUNNING = 0x0072;
        private const int SM_REMOTESESSION = 0x1000;
        private const int SM_REMOTECONTROL = 0x2001;
        private const uint INVALID_SESSION_ID = 0xFFFFFFFF;
        private const uint GA_ROOT = 2;
        private const uint GW_OWNER = 4;
        private const int GWL_EXSTYLE = -20;
        private const long WS_EX_TOOLWINDOW = 0x00000080L;
        private const long WS_EX_APPWINDOW = 0x00040000L;
        private const int DWMWA_CLOAKED = 14;
        private const uint PW_RENDERFULLCONTENT = 0x00000002;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const uint TOKEN_QUERY = 0x0008;
        private const int TokenElevation = 20;
        private const int TokenIntegrityLevel = 25;
        private const uint SECURITY_MANDATORY_HIGH_RID = 0x3000;
        private const int MAX_WIDTH = 1600;
        private const int MAX_HEIGHT = 1200;
        private const int MAX_PNG_BYTES = 4 * 1024 * 1024;
        private const int MAX_TREE_DEPTH = 32;
        private const int MAX_TREE_NODES = 2000;
        private const int MAX_BUTTONS = 100;

        private static readonly HashSet<string> ExcludedProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            // Browsers, Electron & WebView hosts
            "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc",
            "iexplore", "chromium", "waterfox", "librewolf", "tor", "safari",
            "whale", "yandex", "maxthon", "electron", "lophn",
            "msedgewebview2", "webview2", "applicationframehost", "wwahost",
            // Terminals & shells
            "windowsterminal", "wt", "openconsole", "conhost", "cmd",
            "powershell", "pwsh", "mintty", "wezterm", "wezterm-gui",
            "alacritty", "kitty", "hyper", "tabby", "cmder", "conemu",
            "conemu64", "putty", "mobaxterm", "git-bash", "bash", "wsl",
            "ubuntu", "debian", "kali",
            // Protected / OS shell chrome
            "lockapp", "logonui", "consent", "credentialuibroker",
            "shellexperiencehost", "startmenuexperiencehost", "searchhost",
            "searchapp", "textinputhost", "dwm", "csrss", "winlogon", "wininit",
            "explorer"
        };

        private static readonly HashSet<string> ExcludedClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "ConsoleWindowClass",
            "CASCADIA_HOSTING_WINDOW_CLASS",
            "mintty",
            "VirtualConsoleClass",
            "PuTTY",
            "MozillaWindowClass",
            "IEFrame",
            "Chrome_WidgetWin_0",
            "Chrome_WidgetWin_1",
            "ApplicationFrameWindow",
            "Progman",
            "WorkerW",
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
            "NotifyIconOverflowWindow",
            "Windows.UI.Core.CoreWindow"
        };

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct FILETIME
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct TOKEN_ELEVATION
        {
            public int TokenIsElevated;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SID_AND_ATTRIBUTES
        {
            public IntPtr Sid;
            public uint Attributes;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct TOKEN_MANDATORY_LABEL
        {
            public SID_AND_ATTRIBUTES Label;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool CloseDesktop(IntPtr hDesktop);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, out bool pvParam, uint fWinIni);

        [DllImport("user32.dll")]
        private static extern int GetSystemMetrics(int nIndex);

        [DllImport("kernel32.dll")]
        private static extern uint WTSGetActiveConsoleSessionId();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool ProcessIdToSessionId(uint dwProcessId, out uint pSessionId);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetWindowDisplayAffinity(IntPtr hWnd, out uint dwAffinity);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetProcessTimes(IntPtr hProcess, out FILETIME creation, out FILETIME exit, out FILETIME kernel, out FILETIME user);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, int TokenInformationLength, out int ReturnLength);

        [DllImport("advapi32.dll")]
        private static extern IntPtr GetSidSubAuthorityCount(IntPtr pSid);

        [DllImport("advapi32.dll")]
        private static extern IntPtr GetSidSubAuthority(IntPtr pSid, uint nSubAuthority);

        private sealed class WindowRecord
        {
            public string hwnd;
            public int pid;
            public string process_start_time;
            public string process_name;
            public string app_name;
            public string class_name;
            public string title;
        }

        private sealed class ControlRecord
        {
            public int[] runtime_id;
            public string automation_id;
            public string name;
            public string class_name;
            public int[] tree_path;
        }

        private sealed class ProcessSecurityInfo
        {
            public bool Accessible;
            public bool Elevated;
            public uint IntegrityRid;
            public string ProcessStartTime;
            public string ProcessName;
            public string OriginalFilename;
            public string AppName;
        }

        private static uint _currentIntegrityRid;
        private static bool _invokeEntered;

        public static int Main()
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;
            var serializer = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
            try
            {
                _currentIntegrityRid = GetCurrentProcessIntegrityRid();
                // 첫 줄에서 단일 JSON 요청을 읽는다. invoke 명령은 이후 stdin에서 COMMIT/ABORT 한 줄을 추가로 받는다.
                string raw = Console.In.ReadLine();
                if (string.IsNullOrWhiteSpace(raw))
                {
                    WriteJson(serializer, Fail("invalid_input", "Empty request.", false));
                    return 0;
                }
                var req = serializer.Deserialize<Dictionary<string, object>>(raw);
                if (req == null || !req.ContainsKey("command"))
                {
                    WriteJson(serializer, Fail("invalid_input", "Missing command.", false));
                    return 0;
                }
                string command = Convert.ToString(req["command"]);
                var excludePids = ReadExcludePids(req);
                excludePids.Add(Process.GetCurrentProcess().Id);

                if (command == "list")
                {
                    WriteJson(serializer, HandleList(excludePids));
                    return 0;
                }
                if (command == "observe")
                {
                    var win = ParseWindow(req);
                    if (win == null)
                    {
                        WriteJson(serializer, Fail("invalid_input", "Invalid window identity.", false));
                        return 0;
                    }
                    WriteJson(serializer, HandleObserve(win, excludePids));
                    return 0;
                }
                if (command == "verify" || command == "invoke")
                {
                    var win = ParseWindow(req);
                    var ctrl = ParseControl(req);
                    if (win == null || ctrl == null)
                    {
                        WriteJson(serializer, Fail("invalid_input", "Invalid window or control identity.", false));
                        return 0;
                    }
                    WriteJson(serializer, HandleVerifyOrInvoke(serializer, win, ctrl, excludePids, command == "invoke"));
                    return 0;
                }

                WriteJson(serializer, Fail("invalid_input", "Unknown command.", false));
                return 0;
            }
            catch (Exception ex)
            {
                try
                {
                    WriteJson(
                        serializer,
                        _invokeEntered
                            ? Fail("unavailable", "Windows automation helper failed after invoke started: " + ex.Message, true, "invoke")
                            : Fail("unavailable", "Windows automation helper failed: " + ex.Message, false, "pre_invoke"));
                }
                catch
                {
                    return 1;
                }
                return 0;
            }
        }

        private static void WriteJson(JavaScriptSerializer serializer, object value)
        {
            Console.Out.WriteLine(serializer.Serialize(value));
            Console.Out.Flush();
        }

        private static Dictionary<string, object> Fail(string code, string message, bool dispatched, string stage = "pre_invoke")
        {
            // pattern.Invoke() 진입 이후에는 어떠한 경로에서도 미전달(pre_invoke)로 내려가지 않는다.
            bool effectiveDispatched = dispatched || _invokeEntered;
            string effectiveStage = _invokeEntered ? "invoke" : stage;
            return new Dictionary<string, object>
            {
                { "ok", false },
                { "code", code },
                { "message", message },
                { "dispatched", effectiveDispatched },
                { "stage", effectiveStage }
            };
        }

        private static HashSet<int> ReadExcludePids(Dictionary<string, object> req)
        {
            var result = new HashSet<int>();
            object val;
            if (!req.TryGetValue("exclude_pids", out val) || val == null) return result;
            var arr = val as object[];
            if (arr != null)
            {
                foreach (var item in arr)
                {
                    int pid;
                    if (int.TryParse(Convert.ToString(item), out pid)) result.Add(pid);
                }
                return result;
            }
            var list = val as System.Collections.ArrayList;
            if (list != null)
            {
                foreach (var item in list)
                {
                    int pid;
                    if (int.TryParse(Convert.ToString(item), out pid)) result.Add(pid);
                }
            }
            return result;
        }

        private static WindowRecord ParseWindow(Dictionary<string, object> req)
        {
            object val;
            if (!req.TryGetValue("window", out val)) return null;
            var dict = val as Dictionary<string, object>;
            if (dict == null) return null;
            if (!dict.ContainsKey("hwnd") || !dict.ContainsKey("pid") || !dict.ContainsKey("process_start_time") ||
                !dict.ContainsKey("process_name") || !dict.ContainsKey("class_name"))
            {
                return null;
            }
            return new WindowRecord
            {
                hwnd = Convert.ToString(dict["hwnd"]),
                pid = Convert.ToInt32(dict["pid"]),
                process_start_time = Convert.ToString(dict["process_start_time"]),
                process_name = Convert.ToString(dict["process_name"]),
                app_name = dict.ContainsKey("app_name") ? Convert.ToString(dict["app_name"]) : Convert.ToString(dict["process_name"]),
                class_name = Convert.ToString(dict["class_name"]),
                title = dict.ContainsKey("title") ? Convert.ToString(dict["title"]) : ""
            };
        }

        private static ControlRecord ParseControl(Dictionary<string, object> req)
        {
            object val;
            if (!req.TryGetValue("control", out val)) return null;
            var dict = val as Dictionary<string, object>;
            if (dict == null) return null;
            return new ControlRecord
            {
                runtime_id = ToIntArray(dict.ContainsKey("runtime_id") ? dict["runtime_id"] : null),
                automation_id = dict.ContainsKey("automation_id") ? Convert.ToString(dict["automation_id"]) ?? "" : "",
                name = dict.ContainsKey("name") ? Convert.ToString(dict["name"]) ?? "" : "",
                class_name = dict.ContainsKey("class_name") ? Convert.ToString(dict["class_name"]) ?? "" : "",
                tree_path = ToIntArray(dict.ContainsKey("tree_path") ? dict["tree_path"] : null)
            };
        }

        private static int[] ToIntArray(object val)
        {
            if (val == null) return new int[0];
            var list = new List<int>();
            var arr = val as object[];
            if (arr != null)
            {
                foreach (var item in arr) list.Add(Convert.ToInt32(item));
                return list.ToArray();
            }
            var al = val as System.Collections.ArrayList;
            if (al != null)
            {
                foreach (var item in al) list.Add(Convert.ToInt32(item));
            }
            return list.ToArray();
        }

        private static string CheckDesktopUnlocked(out uint activeConsoleSession)
        {
            activeConsoleSession = INVALID_SESSION_ID;
            if (GetSystemMetrics(SM_REMOTESESSION) != 0 || GetSystemMetrics(SM_REMOTECONTROL) != 0)
            {
                return "Remote Windows desktop sessions are not supported.";
            }
            uint consoleSession = WTSGetActiveConsoleSessionId();
            uint mySession;
            if (consoleSession == INVALID_SESSION_ID ||
                !ProcessIdToSessionId((uint)Process.GetCurrentProcess().Id, out mySession) ||
                mySession != consoleSession)
            {
                return "Native window sharing requires the local active console Windows session.";
            }
            activeConsoleSession = consoleSession;

            IntPtr hDesk = OpenInputDesktop(0, false, DESKTOP_READOBJECTS);
            if (hDesk == IntPtr.Zero)
            {
                return "The Windows desktop is locked or not interactive.";
            }
            try
            {
                int needed;
                var sb = new StringBuilder(256);
                if (!GetUserObjectInformation(hDesk, UOI_NAME, sb, sb.Capacity * 2, out needed))
                {
                    return "Unable to verify active Windows desktop state.";
                }
                string name = sb.ToString();
                if (!string.Equals(name, "Default", StringComparison.OrdinalIgnoreCase))
                {
                    return "The Windows desktop is locked or on a protected screen.";
                }
                bool screenSaverRunning;
                if (!SystemParametersInfo(SPI_GETSCREENSAVERRUNNING, 0, out screenSaverRunning, 0))
                {
                    return "Unable to verify Windows screen saver state.";
                }
                if (screenSaverRunning)
                {
                    return "The Windows screen saver is active.";
                }
                return null;
            }
            finally
            {
                CloseDesktop(hDesk);
            }
        }

        private static uint GetTokenIntegrityRid(IntPtr hToken)
        {
            int length = 0;
            GetTokenInformation(hToken, TokenIntegrityLevel, IntPtr.Zero, 0, out length);
            if (length <= 0) return uint.MaxValue;
            IntPtr buffer = Marshal.AllocHGlobal(length);
            try
            {
                if (!GetTokenInformation(hToken, TokenIntegrityLevel, buffer, length, out length))
                {
                    return uint.MaxValue;
                }
                var tml = (TOKEN_MANDATORY_LABEL)Marshal.PtrToStructure(buffer, typeof(TOKEN_MANDATORY_LABEL));
                IntPtr countPtr = GetSidSubAuthorityCount(tml.Label.Sid);
                if (countPtr == IntPtr.Zero) return uint.MaxValue;
                byte count = Marshal.ReadByte(countPtr);
                if (count == 0) return uint.MaxValue;
                IntPtr ridPtr = GetSidSubAuthority(tml.Label.Sid, (uint)(count - 1));
                if (ridPtr == IntPtr.Zero) return uint.MaxValue;
                return (uint)Marshal.ReadInt32(ridPtr);
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }

        private static uint GetCurrentProcessIntegrityRid()
        {
            IntPtr hToken;
            if (!OpenProcessToken(Process.GetCurrentProcess().Handle, TOKEN_QUERY, out hToken))
            {
                return 0x2000;
            }
            try
            {
                return GetTokenIntegrityRid(hToken);
            }
            finally
            {
                CloseHandle(hToken);
            }
        }

        private static ProcessSecurityInfo InspectProcess(uint pid)
        {
            var info = new ProcessSecurityInfo { Accessible = false, Elevated = true, IntegrityRid = uint.MaxValue };
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return info;
            try
            {
                IntPtr hToken;
                if (!OpenProcessToken(hProc, TOKEN_QUERY, out hToken)) return info;
                try
                {
                    int elevSize = Marshal.SizeOf(typeof(TOKEN_ELEVATION));
                    IntPtr elevPtr = Marshal.AllocHGlobal(elevSize);
                    try
                    {
                        int retLen;
                        if (!GetTokenInformation(hToken, TokenElevation, elevPtr, elevSize, out retLen))
                        {
                            return info;
                        }
                        var elev = (TOKEN_ELEVATION)Marshal.PtrToStructure(elevPtr, typeof(TOKEN_ELEVATION));
                        info.Elevated = elev.TokenIsElevated != 0;
                    }
                    finally
                    {
                        Marshal.FreeHGlobal(elevPtr);
                    }
                    info.IntegrityRid = GetTokenIntegrityRid(hToken);
                }
                finally
                {
                    CloseHandle(hToken);
                }

                FILETIME ct, et, kt, ut;
                if (!GetProcessTimes(hProc, out ct, out et, out kt, out ut)) return info;
                ulong ft = (((ulong)ct.dwHighDateTime) << 32) | ct.dwLowDateTime;
                info.ProcessStartTime = ft.ToString();

                var pathBuf = new StringBuilder(1024);
                int pathLen = pathBuf.Capacity;
                if (!QueryFullProcessImageName(hProc, 0, pathBuf, ref pathLen)) return info;
                string exePath = pathBuf.ToString(0, pathLen);
                string procName = Path.GetFileNameWithoutExtension(exePath);
                if (string.IsNullOrWhiteSpace(procName)) return info;
                string appName = procName;
                string originalFilename = "";
                try
                {
                    var ver = FileVersionInfo.GetVersionInfo(exePath);
                    if (!string.IsNullOrWhiteSpace(ver.OriginalFilename))
                    {
                        originalFilename = Path.GetFileNameWithoutExtension(ver.OriginalFilename.Trim());
                    }
                    if (!string.IsNullOrWhiteSpace(ver.FileDescription)) appName = ver.FileDescription.Trim();
                    else if (!string.IsNullOrWhiteSpace(ver.ProductName)) appName = ver.ProductName.Trim();
                }
                catch { }
                info.ProcessName = procName;
                info.OriginalFilename = originalFilename;
                info.AppName = appName;
                info.Accessible = true;
                return info;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        private static string GetWindowTitle(IntPtr hWnd)
        {
            int len = GetWindowTextLength(hWnd);
            if (len <= 0) return "";
            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static string GetWindowClass(IntPtr hWnd)
        {
            var sb = new StringBuilder(256);
            int len = GetClassName(hWnd, sb, sb.Capacity);
            return len > 0 ? sb.ToString(0, len) : "";
        }

        private static bool IsCloaked(IntPtr hWnd)
        {
            int cloaked;
            int hr = DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int)));
            // DWM 상태를 읽지 못하면 fail closed로 제외한다.
            return hr != 0 || cloaked != 0;
        }

        private static bool IsDisallowedApp(string processName, string originalFilename, string className)
        {
            if (string.IsNullOrWhiteSpace(processName) || string.IsNullOrWhiteSpace(className)) return true;
            if (ExcludedProcesses.Contains(processName)) return true;
            if (!string.IsNullOrWhiteSpace(originalFilename) && ExcludedProcesses.Contains(originalFilename)) return true;
            if (ExcludedClasses.Contains(className)) return true;
            return false;
        }

        private static string FormatHwnd(IntPtr hWnd)
        {
            return "0x" + hWnd.ToInt64().ToString("x");
        }

        private static bool TryParseHwnd(string text, out IntPtr hWnd)
        {
            hWnd = IntPtr.Zero;
            if (string.IsNullOrWhiteSpace(text)) return false;
            try
            {
                long raw = text.StartsWith("0x", StringComparison.OrdinalIgnoreCase)
                    ? Convert.ToInt64(text.Substring(2), 16)
                    : Convert.ToInt64(text, 10);
                if (raw <= 0) return false;
                hWnd = new IntPtr(raw);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static Dictionary<string, object> HandleList(HashSet<int> excludePids)
        {
            uint consoleSession;
            string locked = CheckDesktopUnlocked(out consoleSession);
            if (locked != null)
            {
                return Fail("unavailable", locked, false);
            }

            var windows = new List<WindowRecord>();
            EnumWindows((hWnd, lParam) =>
            {
                if (!IsWindow(hWnd) || !IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
                if (GetAncestor(hWnd, GA_ROOT) != hWnd) return true;
                if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return true;
                if (IsCloaked(hWnd)) return true;

                long exStyle = GetWindowLongPtr(hWnd, GWL_EXSTYLE).ToInt64();
                if ((exStyle & WS_EX_TOOLWINDOW) != 0 && (exStyle & WS_EX_APPWINDOW) == 0) return true;

                string title = GetWindowTitle(hWnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                RECT rect;
                if (!GetWindowRect(hWnd, out rect) || rect.Right - rect.Left <= 0 || rect.Bottom - rect.Top <= 0)
                {
                    return true;
                }

                uint affinity;
                if (!GetWindowDisplayAffinity(hWnd, out affinity) || affinity != 0) return true;

                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid == 0 || excludePids.Contains((int)pid)) return true;

                uint winSession;
                if (!ProcessIdToSessionId(pid, out winSession) || winSession != consoleSession) return true;

                string className = GetWindowClass(hWnd);
                var proc = InspectProcess(pid);
                if (!proc.Accessible || proc.Elevated || proc.IntegrityRid >= SECURITY_MANDATORY_HIGH_RID || proc.IntegrityRid > _currentIntegrityRid)
                {
                    return true;
                }
                if (IsDisallowedApp(proc.ProcessName, proc.OriginalFilename, className)) return true;

                windows.Add(new WindowRecord
                {
                    hwnd = FormatHwnd(hWnd),
                    pid = (int)pid,
                    process_start_time = proc.ProcessStartTime,
                    process_name = proc.ProcessName,
                    app_name = proc.AppName,
                    class_name = className,
                    title = title
                });
                return true;
            }, IntPtr.Zero);

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "windows", windows }
            };
        }

        private static Dictionary<string, object> VerifyWindow(WindowRecord expected, HashSet<int> excludePids, out IntPtr hWnd, out string liveTitle)
        {
            hWnd = IntPtr.Zero;
            liveTitle = "";

            uint consoleSession;
            string locked = CheckDesktopUnlocked(out consoleSession);
            if (locked != null) return Fail("unavailable", locked, false);

            if (!TryParseHwnd(expected.hwnd, out hWnd))
            {
                return Fail("invalid_input", "Invalid window handle.", false);
            }
            if (!IsWindow(hWnd) || !IsWindowVisible(hWnd) || IsCloaked(hWnd))
            {
                return Fail("not_found", "The shared window is closed or no longer visible.", false);
            }
            if (IsIconic(hWnd))
            {
                return Fail("unavailable", "The shared window is minimized and cannot be observed.", false);
            }
            if (GetAncestor(hWnd, GA_ROOT) != hWnd || GetWindow(hWnd, GW_OWNER) != IntPtr.Zero)
            {
                return Fail("conflict", "The shared window is no longer an unowned top-level window.", false);
            }
            long exStyle = GetWindowLongPtr(hWnd, GWL_EXSTYLE).ToInt64();
            if ((exStyle & WS_EX_TOOLWINDOW) != 0 && (exStyle & WS_EX_APPWINDOW) == 0)
            {
                return Fail("forbidden", "Tool windows are not eligible for sharing.", false);
            }

            uint affinity;
            if (!GetWindowDisplayAffinity(hWnd, out affinity) || affinity != 0)
            {
                return Fail("unavailable", "Window capture is restricted for this window.", false);
            }

            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0)
            {
                return Fail("not_found", "The shared window process no longer exists.", false);
            }
            if (excludePids.Contains((int)pid))
            {
                return Fail("forbidden", "This window belongs to an excluded application.", false);
            }
            uint winSession;
            if (!ProcessIdToSessionId(pid, out winSession) || winSession != consoleSession)
            {
                return Fail("unavailable", "The shared window does not belong to the local active console session.", false);
            }

            var proc = InspectProcess(pid);
            if (!proc.Accessible || proc.Elevated || proc.IntegrityRid >= SECURITY_MANDATORY_HIGH_RID || proc.IntegrityRid > _currentIntegrityRid)
            {
                return Fail("unavailable", "Elevated or protected windows are not supported.", false);
            }

            string className = GetWindowClass(hWnd);
            if (IsDisallowedApp(proc.ProcessName, proc.OriginalFilename, className))
            {
                return Fail("forbidden", "Browsers, terminals, and protected system windows are excluded.", false);
            }

            if ((int)pid != expected.pid ||
                !string.Equals(proc.ProcessStartTime, expected.process_start_time, StringComparison.Ordinal) ||
                !string.Equals(proc.ProcessName, expected.process_name, StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(className, expected.class_name, StringComparison.Ordinal))
            {
                return Fail("conflict", "The shared window identity changed.", false);
            }

            liveTitle = GetWindowTitle(hWnd);
            return null;
        }

        private static bool CaptureWindowPng(IntPtr hWnd, out string base64, out string sha256Hex, out string error)
        {
            base64 = null;
            sha256Hex = null;
            error = null;

            RECT rect;
            if (!GetWindowRect(hWnd, out rect))
            {
                error = "Unable to read shared window bounds.";
                return false;
            }
            int width = rect.Right - rect.Left;
            int height = rect.Bottom - rect.Top;
            if (width <= 0 || height <= 0)
            {
                error = "The shared window has empty dimensions.";
                return false;
            }

            using (var rawBmp = new Bitmap(width, height, PixelFormat.Format32bppArgb))
            {
                bool captured;
                using (var g = Graphics.FromImage(rawBmp))
                {
                    g.Clear(Color.Transparent);
                    IntPtr hdc = g.GetHdc();
                    try
                    {
                        captured = PrintWindow(hWnd, hdc, PW_RENDERFULLCONTENT);
                        if (!captured)
                        {
                            captured = PrintWindow(hWnd, hdc, 0);
                        }
                    }
                    finally
                    {
                        g.ReleaseHdc(hdc);
                    }
                }
                if (!captured)
                {
                    error = "Window capture is restricted or unsupported for this window.";
                    return false;
                }

                byte[] pngBytes = EncodeScaledPng(rawBmp, MAX_WIDTH, MAX_HEIGHT);
                if (pngBytes.Length > MAX_PNG_BYTES)
                {
                    pngBytes = EncodeScaledPng(rawBmp, 1024, 768);
                }
                if (pngBytes.Length > MAX_PNG_BYTES)
                {
                    error = "Window screenshot exceeds maximum size.";
                    return false;
                }

                base64 = Convert.ToBase64String(pngBytes);
                using (var sha = SHA256.Create())
                {
                    byte[] hash = sha.ComputeHash(pngBytes);
                    var hex = new StringBuilder(hash.Length * 2);
                    foreach (byte b in hash) hex.Append(b.ToString("x2"));
                    sha256Hex = hex.ToString();
                }
                return true;
            }
        }

        private static byte[] EncodeScaledPng(Bitmap source, int maxW, int maxH)
        {
            double scale = Math.Min(1.0, Math.Min((double)maxW / source.Width, (double)maxH / source.Height));
            if (scale >= 0.999)
            {
                using (var ms = new MemoryStream())
                {
                    source.Save(ms, ImageFormat.Png);
                    return ms.ToArray();
                }
            }
            int w = Math.Max(1, (int)Math.Round(source.Width * scale));
            int h = Math.Max(1, (int)Math.Round(source.Height * scale));
            using (var resized = new Bitmap(w, h, PixelFormat.Format32bppArgb))
            {
                using (var g = Graphics.FromImage(resized))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(source, 0, 0, w, h);
                }
                using (var ms = new MemoryStream())
                {
                    resized.Save(ms, ImageFormat.Png);
                    return ms.ToArray();
                }
            }
        }

        private sealed class WalkedButton
        {
            public AutomationElement Element;
            public ControlRecord Record;
            public bool Invokable;
            public bool Enabled;
            public bool Offscreen;
        }

        private sealed class WalkResult
        {
            public List<WalkedButton> Buttons = new List<WalkedButton>();
            public bool Complete = true;
            public string Error = "";
        }

        private static WalkResult WalkButtonsInWindow(IntPtr rootHwnd, int expectedPid)
        {
            var result = new WalkResult();
            AutomationElement root = null;
            try
            {
                root = AutomationElement.FromHandle(rootHwnd);
            }
            catch (Exception ex)
            {
                result.Complete = false;
                result.Error = "Unable to open window UI tree: " + ex.Message;
                return result;
            }
            if (root == null)
            {
                result.Complete = false;
                result.Error = "Window UI tree root is unavailable.";
                return result;
            }

            var walker = TreeWalker.ControlViewWalker;
            int visited = 0;

            Action<AutomationElement, int, List<int>> visit = null;
            visit = (node, depth, path) =>
            {
                if (visited >= MAX_TREE_NODES || depth > MAX_TREE_DEPTH)
                {
                    result.Complete = false;
                    if (string.IsNullOrEmpty(result.Error))
                    {
                        result.Error = "UI tree exceeded traversal limit.";
                    }
                    return;
                }
                visited++;

                if (depth > 0)
                {
                    int nodeHwndInt = 0;
                    try { nodeHwndInt = node.Current.NativeWindowHandle; }
                    catch (Exception ex)
                    {
                        result.Complete = false;
                        if (string.IsNullOrEmpty(result.Error)) result.Error = "UI node handle check failed: " + ex.Message;
                        return;
                    }
                    if (nodeHwndInt != 0)
                    {
                        var nodeHwnd = new IntPtr(nodeHwndInt);
                        if (GetAncestor(nodeHwnd, GA_ROOT) != rootHwnd)
                        {
                            // 다른 top-level 창이나 새 대화상자 subtree는 절대 탐색하지 않는다.
                            return;
                        }
                    }

                    ControlType ct = null;
                    int nodePid = 0;
                    try
                    {
                        ct = node.Current.ControlType;
                        nodePid = node.Current.ProcessId;
                    }
                    catch (Exception ex)
                    {
                        result.Complete = false;
                        if (string.IsNullOrEmpty(result.Error)) result.Error = "UI node inspection failed: " + ex.Message;
                        return;
                    }

                    if (nodePid != expectedPid) return;
                    if (ct == ControlType.Window) return;

                    if (ct == ControlType.Button)
                    {
                        bool offscreen = true;
                        bool enabled = false;
                        bool invokable = false;
                        int[] runtimeId = new int[0];
                        string autoId = "";
                        string name = "";
                        string className = "";
                        try
                        {
                            offscreen = node.Current.IsOffscreen;
                            enabled = node.Current.IsEnabled;
                            object invObj = node.GetCurrentPropertyValue(AutomationElement.IsInvokePatternAvailableProperty);
                            invokable = invObj is bool && (bool)invObj;
                            runtimeId = node.GetRuntimeId() ?? new int[0];
                            autoId = node.Current.AutomationId ?? "";
                            name = node.Current.Name ?? "";
                            className = node.Current.ClassName ?? "";
                        }
                        catch (Exception ex)
                        {
                            result.Complete = false;
                            if (string.IsNullOrEmpty(result.Error)) result.Error = "UI button inspection failed: " + ex.Message;
                            return;
                        }

                        result.Buttons.Add(new WalkedButton
                        {
                            Element = node,
                            Invokable = invokable,
                            Enabled = enabled,
                            Offscreen = offscreen,
                            Record = new ControlRecord
                            {
                                runtime_id = runtimeId,
                                automation_id = autoId,
                                name = name,
                                class_name = className,
                                tree_path = path.ToArray()
                            }
                        });
                    }
                }

                AutomationElement child = null;
                try { child = walker.GetFirstChild(node); }
                catch (Exception ex)
                {
                    result.Complete = false;
                    if (string.IsNullOrEmpty(result.Error)) result.Error = "UI tree child traversal failed: " + ex.Message;
                    return;
                }
                int childIdx = 0;
                while (child != null)
                {
                    if (visited >= MAX_TREE_NODES)
                    {
                        result.Complete = false;
                        if (string.IsNullOrEmpty(result.Error)) result.Error = "UI tree exceeded traversal limit.";
                        break;
                    }
                    path.Add(childIdx);
                    visit(child, depth + 1, path);
                    path.RemoveAt(path.Count - 1);
                    childIdx++;
                    try { child = walker.GetNextSibling(child); }
                    catch (Exception ex)
                    {
                        result.Complete = false;
                        if (string.IsNullOrEmpty(result.Error)) result.Error = "UI tree sibling traversal failed: " + ex.Message;
                        break;
                    }
                }
            };

            visit(root, 0, new List<int>());
            return result;
        }

        private static bool IntArraysEqual(int[] a, int[] b)
        {
            if (a == null || b == null) return false;
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++)
            {
                if (a[i] != b[i]) return false;
            }
            return true;
        }

        private static Dictionary<string, object> HandleObserve(WindowRecord expected, HashSet<int> excludePids)
        {
            IntPtr hWnd;
            string liveTitle;
            var err = VerifyWindow(expected, excludePids, out hWnd, out liveTitle);
            if (err != null) return err;

            string base64;
            string sha256;
            string capErr;
            if (!CaptureWindowPng(hWnd, out base64, out sha256, out capErr))
            {
                return Fail("unavailable", capErr, false);
            }

            var walk = WalkButtonsInWindow(hWnd, expected.pid);
            if (!walk.Complete && walk.Buttons.Count == 0)
            {
                return Fail("unavailable", string.IsNullOrEmpty(walk.Error) ? "Unable to inspect shared window controls." : walk.Error, false, "pre_invoke");
            }
            var buttons = new List<ControlRecord>();
            int nonInvokable = 0;
            foreach (var item in walk.Buttons)
            {
                if (item.Offscreen) continue;
                if (item.Enabled && item.Invokable && !string.IsNullOrWhiteSpace(item.Record.name))
                {
                    if (buttons.Count < MAX_BUTTONS) buttons.Add(item.Record);
                }
                else
                {
                    nonInvokable++;
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "window_title", liveTitle },
                { "screenshot_png_base64", base64 },
                { "screenshot_sha256", sha256 },
                { "buttons", buttons },
                { "non_invokable_button_count", nonInvokable }
            };
        }

        private static Dictionary<string, object> VerifyLiveControl(
            AutomationElement element,
            IntPtr expectedRootHwnd,
            int expectedPid,
            ControlRecord expectedControl,
            out InvokePattern pattern,
            out string liveControlName)
        {
            pattern = null;
            liveControlName = "";
            try
            {
                int nodeHwndInt = element.Current.NativeWindowHandle;
                if (nodeHwndInt != 0)
                {
                    var nodeHwnd = new IntPtr(nodeHwndInt);
                    if (GetAncestor(nodeHwnd, GA_ROOT) != expectedRootHwnd)
                    {
                        return Fail("conflict", "The target button no longer belongs to the shared window.", false);
                    }
                }
                if (element.Current.ProcessId != expectedPid)
                {
                    return Fail("conflict", "The target button process changed before dispatch.", false);
                }
                if (element.Current.ControlType != ControlType.Button)
                {
                    return Fail("conflict", "The target control is no longer a button.", false);
                }
                int[] liveRuntimeId = element.GetRuntimeId() ?? new int[0];
                string liveName = element.Current.Name ?? "";
                string liveAuto = element.Current.AutomationId ?? "";
                string liveClass = element.Current.ClassName ?? "";
                if (!IntArraysEqual(liveRuntimeId, expectedControl.runtime_id) ||
                    !string.Equals(liveName, expectedControl.name, StringComparison.Ordinal) ||
                    !string.Equals(liveAuto, expectedControl.automation_id, StringComparison.Ordinal) ||
                    !string.Equals(liveClass, expectedControl.class_name, StringComparison.Ordinal))
                {
                    return Fail("conflict", "The target button identity changed before dispatch.", false);
                }
                if (string.IsNullOrWhiteSpace(liveName))
                {
                    return Fail("unavailable", "The target button has no accessible name and cannot be safely approved.", false, "pre_invoke");
                }
                if (element.Current.IsOffscreen)
                {
                    return Fail("conflict", "The target button is no longer visible in the shared window.", false);
                }
                object invObj = element.GetCurrentPropertyValue(AutomationElement.IsInvokePatternAvailableProperty);
                bool invokable = invObj is bool && (bool)invObj;
                if (!element.Current.IsEnabled || !invokable)
                {
                    return Fail("unavailable", "The target button has no available accessible invoke action.", false);
                }
                object patObj;
                if (!element.TryGetCurrentPattern(InvokePattern.Pattern, out patObj) || !(patObj is InvokePattern))
                {
                    return Fail("unavailable", "The target button does not support an accessible invoke action.", false);
                }
                pattern = (InvokePattern)patObj;
                liveControlName = liveName;
                return null;
            }
            catch (ElementNotAvailableException)
            {
                return Fail("not_found", "The target button disappeared before the action could be sent.", false);
            }
            catch (Exception ex)
            {
                return Fail("unavailable", "Unable to verify target button before dispatch: " + ex.Message, false);
            }
        }

        private static int CountSameDisplayNameButtons(List<WalkedButton> walked, string targetName)
        {
            string normalized = (targetName ?? "").Trim();
            if (normalized.Length == 0) return 0;
            int count = 0;
            foreach (var item in walked)
            {
                if (item.Offscreen || !item.Enabled || !item.Invokable) continue;
                if (string.Equals((item.Record.name ?? "").Trim(), normalized, StringComparison.OrdinalIgnoreCase))
                {
                    count++;
                }
            }
            return count;
        }

        private static Dictionary<string, object> SelectUniqueVerifiedTarget(
            WalkResult walk,
            ControlRecord control,
            out WalkedButton selected)
        {
            selected = null;
            if (!walk.Complete)
            {
                return Fail(
                    "unavailable",
                    "Unable to complete UI tree verification before dispatch: " + (string.IsNullOrEmpty(walk.Error) ? "incomplete UIA traversal" : walk.Error),
                    false,
                    "pre_invoke");
            }

            var walked = walk.Buttons;
            var runtimeMatches = new List<WalkedButton>();
            if (control.runtime_id != null && control.runtime_id.Length > 0)
            {
                foreach (var item in walked)
                {
                    if (IntArraysEqual(item.Record.runtime_id, control.runtime_id))
                    {
                        runtimeMatches.Add(item);
                    }
                }
            }

            if (runtimeMatches.Count > 1)
            {
                return Fail("conflict", "The target button is ambiguous in the shared window.", false, "pre_invoke");
            }

            if (runtimeMatches.Count == 0)
            {
                bool replaced = false;
                foreach (var item in walked)
                {
                    if (item.Offscreen) continue;
                    bool samePath = control.tree_path != null && control.tree_path.Length > 0 && IntArraysEqual(item.Record.tree_path, control.tree_path);
                    bool sameAuto = !string.IsNullOrEmpty(control.automation_id) && string.Equals(item.Record.automation_id, control.automation_id, StringComparison.Ordinal);
                    bool sameName = !string.IsNullOrEmpty(control.name) && string.Equals(item.Record.name, control.name, StringComparison.Ordinal);
                    if (samePath || sameAuto || sameName)
                    {
                        replaced = true;
                        break;
                    }
                }
                return replaced
                    ? Fail("conflict", "The target button was replaced since the last observation.", false, "pre_invoke")
                    : Fail("not_found", "The target button no longer exists in the shared window.", false, "pre_invoke");
            }

            var target = runtimeMatches[0];
            if (!string.Equals(target.Record.name, control.name, StringComparison.Ordinal) ||
                !string.Equals(target.Record.automation_id, control.automation_id, StringComparison.Ordinal) ||
                !string.Equals(target.Record.class_name, control.class_name, StringComparison.Ordinal))
            {
                return Fail("conflict", "The target button identity changed since the last observation.", false, "pre_invoke");
            }

            if (target.Offscreen)
            {
                return Fail("conflict", "The target button is no longer visible in the shared window.", false, "pre_invoke");
            }

            if (!target.Enabled || !target.Invokable)
            {
                return Fail("unavailable", "The target button has no available accessible invoke action.", false, "pre_invoke");
            }

            if (string.IsNullOrWhiteSpace(target.Record.name))
            {
                return Fail("unavailable", "The target button has no accessible name and cannot be safely approved.", false, "pre_invoke");
            }

            int sameNameCount = CountSameDisplayNameButtons(walked, target.Record.name);
            if (sameNameCount == 0)
            {
                return Fail("not_found", "The approved target button could not be uniquely confirmed in the shared window.", false, "pre_invoke");
            }
            if (sameNameCount > 1)
            {
                return Fail("conflict", "Multiple buttons share the same display name in the shared window and cannot be safely distinguished for approval.", false, "pre_invoke");
            }

            selected = target;
            return null;
        }

        private static Dictionary<string, object> HandleVerifyOrInvoke(
            JavaScriptSerializer serializer,
            WindowRecord expected,
            ControlRecord control,
            HashSet<int> excludePids,
            bool doInvoke)
        {
            IntPtr hWnd;
            string liveTitle;
            var err = VerifyWindow(expected, excludePids, out hWnd, out liveTitle);
            if (err != null) return err;

            var walk = WalkButtonsInWindow(hWnd, expected.pid);
            WalkedButton target;
            var selectErr = SelectUniqueVerifiedTarget(walk, control, out target);
            if (selectErr != null) return selectErr;

            if (!doInvoke)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "dispatched", false },
                    { "window_title", liveTitle },
                    { "control_name", target.Record.name }
                };
            }

            // 1차 사전 검증을 마친 뒤 호출자(core manager)의 최종 승인/공유/turn/참조 commit 신호를 기다린다.
            WriteJson(serializer, new Dictionary<string, object> { { "phase", "ready_to_invoke" } });
            string commitLine = Console.In.ReadLine();
            if (commitLine == null || !string.Equals(commitLine.Trim(), "COMMIT", StringComparison.Ordinal))
            {
                return Fail("forbidden", "Window button invocation was cancelled before dispatch.", false, "pre_invoke");
            }

            // COMMIT 수신 직후·실제 Invoke 직전에 데스크톱·창·전체 UIA 트리 순회·단일 승인 대상 일치·호출 가능 상태를 끝까지 재확인한다.
            IntPtr hWndFinal;
            string liveTitleFinal;
            var finalWinErr = VerifyWindow(expected, excludePids, out hWndFinal, out liveTitleFinal);
            if (finalWinErr != null) return finalWinErr;
            if (hWndFinal != hWnd)
            {
                return Fail("conflict", "The shared window handle changed before dispatch.", false, "pre_invoke");
            }

            // 마지막 UIA 트리 순회가 불완전하거나 실패하거나 정확히 일치하는 단일 승인 대상을 확인하지 못하면 입력하지 않는다.
            var finalWalk = WalkButtonsInWindow(hWndFinal, expected.pid);
            WalkedButton finalTarget;
            var finalSelectErr = SelectUniqueVerifiedTarget(finalWalk, control, out finalTarget);
            if (finalSelectErr != null) return finalSelectErr;

            // 마지막에 확인한 finalTarget.Element와 실제로 호출할 InvokePattern의 대상이 동일해야 한다.
            InvokePattern pattern;
            string liveControlName;
            var finalCtrlErr = VerifyLiveControl(finalTarget.Element, hWndFinal, expected.pid, control, out pattern, out liveControlName);
            if (finalCtrlErr != null) return finalCtrlErr;

            if (!string.Equals(liveControlName, finalTarget.Record.name, StringComparison.Ordinal) ||
                CountSameDisplayNameButtons(finalWalk.Buttons, liveControlName) != 1)
            {
                return Fail("conflict", "The target button could not be uniquely confirmed immediately before dispatch.", false, "pre_invoke");
            }

            // 실제 pattern.Invoke()에 진입한 뒤 발생하는 모든 예외(직렬화/출력 오류 포함)는 전달 여부를 배제할 수 없으므로
            // 반드시 dispatched: true, stage: "invoke"(uncertain)로 보고한다.
            _invokeEntered = true;
            try
            {
                pattern.Invoke();
            }
            catch (ElementNotEnabledException ex)
            {
                return Fail("unavailable", "The target button invocation outcome is uncertain after invoke started (not enabled): " + ex.Message, true, "invoke");
            }
            catch (ElementNotAvailableException ex)
            {
                return Fail("not_found", "The target button invocation outcome is uncertain after invoke started (element unavailable): " + ex.Message, true, "invoke");
            }
            catch (InvalidOperationException ex)
            {
                return Fail("unavailable", "The target button invocation outcome is uncertain after invoke started: " + ex.Message, true, "invoke");
            }
            catch (Exception ex)
            {
                return Fail("internal", "The button invocation outcome is uncertain: " + ex.Message, true, "invoke");
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "dispatched", true },
                { "window_title", liveTitleFinal },
                { "control_name", liveControlName }
            };
        }
    }
}
`;
