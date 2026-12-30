using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Windows.Media;
using Windows.Media.Playback;
using Windows.Storage.Streams;

namespace MotifMedia;

/// <summary>
/// Motify 的 Windows 系统媒体控件（SMTC）助手：
/// Electron 主进程通过 stdin/stdout 行分隔 JSON 与它通信，它负责把当前歌曲信息、播放状态、
/// 时间轴上报给 Windows 11 媒体面板 / 任务栏媒体浮窗 / 锁屏，并把面板上的播放、暂停、
/// 上一首、下一首、停止、拖动进度等操作回传给主进程。
/// </summary>
internal static class Program
{
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    private static readonly object WriteLock = new();

    private static void Emit(object payload)
    {
        try
        {
            var json = JsonSerializer.Serialize(payload);
            lock (WriteLock)
            {
                Console.WriteLine(json);
                Console.Out.Flush();
            }
        }
        catch
        {
            /* ignore */
        }
    }

    private sealed class SmtcSession : ApplicationContext
    {
        private readonly Form _pump;
        private MediaPlayer _player;
        private SystemMediaTransportControls _smtc;

        public SmtcSession()
        {
            // 隐藏窗口本身不显示，只用来给 STA 线程提供 Win32 消息循环：
            // MediaPlayer / SMTC 的 ButtonPressed 等 WinRT 事件需要消息泵才会派发。
            _pump = new Form
            {
                ShowInTaskbar = false,
                FormBorderStyle = FormBorderStyle.None,
                StartPosition = FormStartPosition.Manual,
                Location = new System.Drawing.Point(-32000, -32000),
                Size = new System.Drawing.Size(1, 1),
                Visible = false,
            };
            _pump.CreateControl();
            // 强制创建 Win32 句柄：BeginInvoke 需要句柄已存在（窗口本身保持不可见）
            _ = _pump.Handle;

            try
            {
                _player = new MediaPlayer();
                _smtc = _player.SystemMediaTransportControls;
                _smtc.IsEnabled = true;
                _smtc.IsPlayEnabled = true;
                _smtc.IsPauseEnabled = true;
                _smtc.IsNextEnabled = true;
                _smtc.IsPreviousEnabled = true;
                _smtc.IsStopEnabled = true;
                _smtc.PlaybackStatus = MediaPlaybackStatus.Stopped;

                _smtc.ButtonPressed += (_, e) =>
                {
                    Emit(new { type = "button", button = e.Button.ToString() });
                };
                try
                {
                    _smtc.PlaybackPositionChangeRequested += (_, e) =>
                    {
                        Emit(new { type = "seek", position = e.RequestedPlaybackPosition.TotalSeconds });
                    };
                }
                catch
                {
                    /* 旧系统可能不支持拖动进度 */
                }

                Emit(new { type = "ready" });
            }
            catch (Exception ex)
            {
                Emit(new { type = "error", msg = ex.Message });
                Environment.Exit(1);
                return;
            }

            var reader = new Thread(ReadLoop) { IsBackground = true, Name = "smtc-stdin" };
            reader.Start();
        }

        private void ReadLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    var text = line.Trim();
                    if (text.Length == 0) continue;
                    _pump.BeginInvoke(new Action(() => HandleLine(text)));
                }
            }
            catch
            {
                /* stdin 关闭：主进程退出，助手随之结束 */
            }
            try
            {
                _pump.BeginInvoke(new Action(() => ExitThread()));
            }
            catch
            {
                /* ignore */
            }
        }

        private void HandleLine(string line)
        {
            try
            {
                using var doc = JsonDocument.Parse(line);
                var root = doc.RootElement;
                var type = root.TryGetProperty("type", out var tEl) ? tEl.GetString() : "";
                switch (type)
                {
                    case "meta":
                    {
                        var title = root.TryGetProperty("title", out var a) ? a.GetString() ?? "" : "";
                        var artist = root.TryGetProperty("artist", out var b) ? b.GetString() ?? "" : "";
                        var album = root.TryGetProperty("album", out var c) ? c.GetString() ?? "" : "";
                        var cover = root.TryGetProperty("cover", out var d) ? d.GetString() ?? "" : "";
                        var updater = _smtc.DisplayUpdater;
                        updater.Type = MediaPlaybackType.Music;
                        updater.MusicProperties.Title = title;
                        updater.MusicProperties.Artist = artist;
                        updater.MusicProperties.AlbumTitle = album;
                        if (!string.IsNullOrEmpty(cover) && Uri.TryCreate(cover, UriKind.Absolute, out var uri))
                        {
                            try
                            {
                                updater.Thumbnail = RandomAccessStreamReference.CreateFromUri(uri);
                            }
                            catch
                            {
                                updater.Thumbnail = null;
                            }
                        }
                        else
                        {
                            updater.Thumbnail = null;
                        }
                        updater.Update();
                        break;
                    }
                    case "status":
                    {
                        var status = root.TryGetProperty("status", out var s) ? s.GetString() : "paused";
                        _smtc.PlaybackStatus = status switch
                        {
                            "playing" => MediaPlaybackStatus.Playing,
                            "paused" => MediaPlaybackStatus.Paused,
                            _ => MediaPlaybackStatus.Stopped,
                        };
                        break;
                    }
                    case "timeline":
                    {
                        var end = root.TryGetProperty("end", out var e1) ? e1.GetDouble() : 0;
                        var pos = root.TryGetProperty("position", out var e2) ? e2.GetDouble() : 0;
                        if (end > 0)
                        {
                            var tl = new SystemMediaTransportControlsTimelineProperties
                            {
                                StartTime = TimeSpan.Zero,
                                MinSeekTime = TimeSpan.Zero,
                                MaxSeekTime = TimeSpan.FromSeconds(end),
                                EndTime = TimeSpan.FromSeconds(end),
                                Position = TimeSpan.FromSeconds(Math.Min(Math.Max(0, pos), end)),
                            };
                            _smtc.UpdateTimelineProperties(tl);
                        }
                        break;
                    }
                    case "quit":
                        ExitThread();
                        break;
                }
            }
            catch (Exception ex)
            {
                Emit(new { type = "warn", msg = ex.Message });
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try
                {
                    _smtc.IsEnabled = false;
                }
                catch
                {
                    /* ignore */
                }
                try
                {
                    _player?.Dispose();
                }
                catch
                {
                    /* ignore */
                }
                try
                {
                    _pump.Dispose();
                }
                catch
                {
                    /* ignore */
                }
            }
            base.Dispose(disposing);
        }
    }

    [STAThread]
    private static int Main()
    {
        // 与 Electron 主进程之间统一使用 UTF-8 行分隔 JSON（避免中文歌名按控制台代码页乱码）
        try
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
        }
        catch
        {
            /* ignore */
        }
        try
        {
            SetCurrentProcessExplicitAppUserModelID("com.motif.player");
        }
        catch
        {
            /* ignore */
        }

        try
        {
            Application.SetHighDpiMode(HighDpiMode.SystemAware);
            var session = new SmtcSession();
            Application.Run(session);
        }
        catch (Exception ex)
        {
            Emit(new { type = "error", msg = ex.Message });
            return 1;
        }
        return 0;
    }
}
