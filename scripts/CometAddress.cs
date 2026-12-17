using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;

// Отдельный процесс, чтобы зависшее окно браузера не блокировало трекер.
public static class CometAddress {
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr handle, out int pid);
    static IntPtr previous;
    static AutomationElement address;

    // В полноэкранном режиме панель браузера скрыта. Проверяем URL
    // видимого документа, не используя заголовок и текст страницы.
    static string FullscreenYouTube(IntPtr window) {
        var root = AutomationElement.FromHandle(window);
        var doc = root.FindFirst(TreeScope.Descendants, new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document),
            new PropertyCondition(AutomationElement.IsOffscreenProperty, false)));
        object pattern;
        if (doc == null || !doc.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) return "";
        string url = ((ValuePattern)pattern).Current.Value;
        if (!url.StartsWith("https://") && !url.StartsWith("http://")) return "";
        string host = Domain(url);
        return host == "youtube.com" || host.EndsWith(".youtube.com") ? host : "";
    }

    public static string Domain(string value) {
        if (String.IsNullOrWhiteSpace(value)) return "";
        string url = value.Trim();
        if (!System.Text.RegularExpressions.Regex.IsMatch(url, @"^[a-zA-Z][a-zA-Z0-9+.-]*://")) url = "https://" + url;
        Uri parsed;
        if (!Uri.TryCreate(url, UriKind.Absolute, out parsed) ||
            (parsed.Scheme != "https" && parsed.Scheme != "http") ||
            parsed.HostNameType != UriHostNameType.Dns) return "";
        string host = new System.Globalization.IdnMapping().GetAscii(parsed.Host.TrimEnd('.')).ToLowerInvariant();
        if (host.StartsWith("www.")) host = host.Substring(4);
        return host.Contains(".") && Uri.CheckHostName(host) == UriHostNameType.Dns ? host : "";
    }

    public static string Read(IntPtr window) {
        if (previous != window || address == null) {
            previous = window;
            var root = AutomationElement.FromHandle(window);
            var toolbar = root.FindFirst(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ClassNameProperty, "ToolbarView"));
            if (toolbar == null) return FullscreenYouTube(window);
            address = toolbar.FindFirst(TreeScope.Descendants, new AndCondition(
                new PropertyCondition(AutomationElement.ClassNameProperty, "OmniboxViewViews"),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit)));
        }
        if (address == null || address.Current.IsOffscreen) return FullscreenYouTube(window);
        if (address.Current.HasKeyboardFocus) return "";
        var pattern = (ValuePattern)address.GetCurrentPattern(ValuePattern.Pattern);
        string domain = Domain(pattern.Current.Value);
        return address.Current.HasKeyboardFocus ? "" : domain;
    }

    static string Sample(int expected) {
        IntPtr window = GetForegroundWindow();
        int pid;
        if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0 || pid != expected) return "";
        using (var process = Process.GetProcessById(pid)) {
            if (!String.Equals(process.ProcessName, "comet", StringComparison.OrdinalIgnoreCase)) return "";
        }
        string domain = Read(window);
        return GetForegroundWindow() == window ? domain : "";
    }

    [MTAThread]
    public static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--icons") {
            AppIcons.WriteBatch();
            return;
        }
        string line;
        while ((line = Console.ReadLine()) != null) {
            string domain = "";
            try { domain = Sample(Int32.Parse(line)); }
            catch (Exception) { address = null; }
            Console.WriteLine(domain);
        }
    }
}
