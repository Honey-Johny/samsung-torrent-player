using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Security.Cryptography;

namespace TorrStreamTorrServer
{
    public partial class HttpApi
    {
        readonly object pairLock = new object();
        string code, pending;
        DateTime expires;
        int misses;
        static bool SameDevice(TcpClient client)
        {
            var src = ((IPEndPoint)client.Client.RemoteEndPoint).Address;
            var dst = ((IPEndPoint)client.Client.LocalEndPoint).Address;
            return IPAddress.IsLoopback(src) || src.Equals(dst);
        }
        static readonly Lazy<string> ExpiredPage = new Lazy<string>(() =>
            PhonePage.Replace("data-screen=\"send\"", "data-screen=\"expired\""));
        bool ValidCode(string path)
        {
            if (code != null && DateTime.UtcNow <= expires && path == "/send/" + code) return true;
            if (path.StartsWith("/send/") && ++misses >= 15) code = null;
            return false;
        }
        bool Pair(Stream stream, Request req, bool local)
        {
            if (req.Method == "GET" && req.Path.StartsWith("/send/"))
            {
                bool valid;
                lock (pairLock) valid = ValidCode(req.Path);
                return Send(stream, req, valid ? 200 : 404, "text/html; charset=utf-8",
                    valid ? PhonePage : ExpiredPage.Value);
            }
            lock (pairLock)
            {
                if (req.Path == "/pair" && local && req.Method == "POST")
                {
                    // Show a new code after use or expiry. Renew while the foreground UI is listening.
                    if (code == null || DateTime.UtcNow > expires)
                    {
                        byte[] bytes = new byte[4];
                        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
                        code = (BitConverter.ToUInt32(bytes, 0) % 100000000).ToString("D8");
                        misses = 0;
                    }
                    expires = DateTime.UtcNow.AddSeconds(20);
                    string input = pending ?? "";
                    pending = null;
                    var json = new JsonWriter().Obj().Prop("code", code).Prop("input", input).EndObj().ToString();
                    return SendJson(stream, req, json);
                }
                if (!ValidCode(req.Path)) return SendText(stream, req, 404, "Ссылка истекла. Откройте код на ТВ.");
                if (req.Method != "POST" || req.Body.Length == 0 || req.Body.Length > 2*1024*1024)
                    return SendText(stream, req, 400, "Файл пуст или больше 2 МиБ");
                if (req.Body[0] == (byte)'d')
                {
                    try { MonoTorrent.Torrent.Load(req.Body); }
                    catch { return SendText(stream, req, 400, "Некорректный .torrent"); }
                    pending = "torrent64:" + Convert.ToBase64String(req.Body);
                }
                else if (req.Body.Length < 16000 && req.BodyText.StartsWith("magnet:?", StringComparison.OrdinalIgnoreCase))
                    pending = req.BodyText;
                else return SendText(stream, req, 400, "Выберите файл .torrent или magnet-ссылку");
                code = null;
                return SendText(stream, req, 200, "Передано на телевизор. Эту страницу можно закрыть.");
            }
        }
    }
}
