using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;

// Читаем значки локальных EXE без запуска самих программ.
internal static class AppIcons {
    internal static void WriteBatch() {
        Console.InputEncoding = new UTF8Encoding(false);
        string file;
        while ((file = Console.ReadLine()) != null) {
            string result = "";
            try {
                if (file.Length > 3 && file[1] == ':' && file[2] == '\\' &&
                    file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(file)) {
                    using (var icon = Icon.ExtractAssociatedIcon(file))
                    using (var image = icon.ToBitmap())
                    using (var buffer = new MemoryStream()) {
                        image.Save(buffer, ImageFormat.Png);
                        result = Convert.ToBase64String(buffer.ToArray());
                    }
                }
            } catch (Exception) { }
            Console.WriteLine(result);
        }
    }
}
