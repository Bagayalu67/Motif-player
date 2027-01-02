# Motify — 酷狗概念版桌面端（Windows 11）

基于 Electron + React + TypeScript 的第三方酷狗概念版播放器。
近黑底 + 暗梅紫角落氛围背景、深色半透明圆角面板（侧栏 / 主内容 / 悬浮播放条）、三张「为你精选」大卡 + 标题叠字的横排推荐卡、逐字流光歌词。

## 更新日志（v0.23.20）

> v0.23.20 改动（**后端模块化 · 下载/本地音乐状态一致 · 前端做减法**）：
> - **后端模块化重构**：`electron/main.cjs` 3324 → 636 行，按领域拆为 `windows/`（歌词/迷你/状态栏窗口）、`system/`（托盘/SMTC/任务栏）、`ipc/`（人声/云盘/酷狗/杂项/下载）、`lib/`（Range/CUE/窗口 bounds/文件工具）等独立模块；IPC 通道名逐一比对保持不变；
> - **性能与健壮性**：本地音乐扫描异步化 + 缓存原子写；localmedia/kgmedia 音频改流式返回（不再整首读入内存）；人声缓存 40MB+ 改异步写盘 + 异步 LRU；接口桥接 api-cache 原子写、`/user/verify` 失败短缓存；
> - **下载 ↔ 本地音乐状态一致**：下载完成主动触发静默重扫（600ms 防抖合并），不再依赖 Windows `fs.watch` 对新建/重命名事件的可靠性；
> - **前端做减法**：删 `crossfade.ts` 三个零引用死函数（`fadeOut`/`fadeIn`/`setVolumeImmediate`）；`SongContextMenu` 复用通用 `ContextMenu` 删除约 70 行重复定位/焦点逻辑；`kugou.ts` 抽 `pickCover` 收敛 11 处封面字段重复样板；App.tsx 抽 `useAppTheme`/`viewTransition`/`lyricWrap`/`reorder` 纯逻辑模块；
> - **工程质量**：新增 ESLint 9 + vitest 单测（前端 28 + 后端 22 例，总 63 passed）；`npm run check` 一条命令跑 tsc + eslint + vitest；
> - 验证：`npm run check` 通过；预览验证歌词/迷你/状态栏窗口、下载联动、本地音乐 Range/HEAD 响应、右键菜单与封面加载均正常。

## 更新日志（v0.23.19）

> v0.23.19 改动（**歌词点击跳句修复 · 人声分轨 GPU 加速**）：
> - **全屏歌词点击跳句**：修复歌词浮层根节点过早 `setPointerCapture` 吞掉点击事件的问题，指针捕获改为下拉超过 10px 后才设置，点击任意歌词句即可跳转，下拉关闭手势正常；
> - **AI 纯人声 / 纯伴奏提速**：推理优先走 DirectML 显卡加速（失败自动回退 CPU），启动预热提前编译 GPU 着色器；分离循环双缓冲，显卡计算与 JS 端 STFT/iSTFT 重叠流水线；
> - 实测 RTX 5060：20 秒音频 45 秒 → 2.0 秒（约 23 倍），4 分钟歌曲约 20 秒（原约 7 分钟），输出与 CPU 结果一致性 0.999999999；
> - 验证：`npx tsc --noEmit` 通过；预览验证歌词跳转与分轨速度，CPU 回退路径复测正常。

## 更新日志（v0.23.18）

> v0.23.18 改动（**云盘删除歌曲 · 歌词页播放队列 · 扫把清空图标 · 侧栏图标加粗**）：
> - **云盘歌曲右键删除**：云盘歌曲右键菜单新增「删除歌曲」，确认后调用 `user/cloud/del` 同步删除酷狗云端歌曲，并从列表与云盘缓存中移除；
> - **歌词页「播放队列」**：全屏歌词三点菜单新增「播放队列」，点击弹出播放队列面板（`z-[70]` 覆盖歌词层）；
> - **清空队列换扫把图标**：播放队列清空按钮的垃圾桶改为扫把图标；
> - **侧栏图标加粗**：首页 / 搜索 / 一起听图标线宽 2.1 → 2.4（选中与未选中同步）；
> - 验证：`npx tsc --noEmit`、dev 预览验证扫把图标 / 侧栏线宽 / 歌词页打开播放队列；云盘删除需登录态实测（接口 502 未真机点击）。

## 更新日志（v0.23.17）

> v0.23.17 改动（**浅色头图白角修复 · 头图清晰度提升 · 推荐歌单去重**）：
> - **浅色模式头图白角**：默认收藏、云盘歌曲头图图标重做，透明圆角处用边缘色填平，容器圆角改为 22%，浅色下不再露白角；
> - **头图清晰度**：两枚图标由 160×160 提升至 512×512（1024 原图生成），侧栏同步变清晰；
> - **推荐歌单去重**：「推荐歌单」网格排除已放进「为你精选」的歌单，不再重复出现同一个歌单。

## 更新日志（v0.23.16）

> v0.23.16 改动（**封面返回飞错位置修复 · 默认收藏 / 云盘歌曲页头图标**）：
> - **封面返回不再飞错位置**：「为你精选」顶部大卡与「推荐歌单」下排卡共用一个歌单的共享过渡标识，从下排点开再关闭时封面误飞到顶部大卡；现改为进入时记录实际点中的卡、返回时精确回原位；
> - **默认收藏 / 云盘歌曲页头图标**：这两个集合页头图从渐变占位改为侧栏同款自定义图标（`默认收藏.png` / `我的云盘.png`，裁透明边 160×160），侧栏同步更新；
> - 验证：`npx tsc --noEmit`、`npm run build:web` 通过；真机视觉验收需登录态（当前预览未登录、酷狗接口 502）。

## 更新日志（v0.23.15）

> v0.23.15 改动（**歌单打开不闪 · 歌单缓存 · 返回恢复滚动位置 · 记住窗口位置和大小 · 推荐歌单页头去图标**）：
> - **打开歌单不再白闪**：进入歌单页的视图转场旧 / 新整页快照改用普通淡入叠加（`mix-blend-mode: normal`），不再因默认加色混合让深色界面亮度翻倍发白；
> - **歌单再次打开不重载**：本次运行期间打开过的歌单按 `kind:id` 缓存曲目与已加载分页（最多 40 条），换去别的歌单再回来直接显示上次内容；
> - **返回恢复滚动位置**：页面 / 歌单离开时记录滚动位置，返回 / 前进时回到原位置，不再跳回顶部；
> - **记住窗口位置和大小**：设置 → 桌面集成新增开关（默认开启），退出 / 调整窗口时保存位置、大小与最大化状态，下次启动按上次状态恢复；关闭后使用默认窗口；
> - **推荐歌单页头去图标**：「全部推荐歌单」页头只保留标题与副标题；
> - 验证：dev 预览实测返回主页精确恢复 `scrollTop`、转场逐帧亮度无发白、窗口移到 `(140,90)` / `1180×780` 重启可恢复、关闭选项后恢复默认并保持关闭；`npx tsc --noEmit`、`npm run build:web` 通过。

## 更新日志（v0.23.14）

> v0.23.14 改动（**应用 / 侧栏 / 页头新图标 · 吸顶标题纯文字 · 卡片白边修复 · 菜单改字**）：
> - **应用图标换新**：`build/icon.png` 与多尺寸 `build/icon.ico` 换成新的 Motify 图标（安装包、exe、窗口与任务栏随之更新），旧 `build/icon.svg` 删除；
> - **侧栏图标换新**：我喜欢、默认收藏、资料库、云盘歌曲、本地音乐 5 枚侧栏图标换新（`src/assets/icons/`，34px 圆角 8）；
> - **左上角品牌图标同步**：侧栏菜单按钮、「Motify 菜单」头部、设置底部品牌行统一换成新应用图标，设置里的版本号改为自动读取 `package.json`；
> - **页头大图标与侧栏统一**：`PageHeader` 支持 `iconSrc` 传入图片，我喜欢 / 资料库 / 本地音乐三页页头改用侧栏同款新图标，保留 48px 尺寸与收伞动画；
> - **吸顶标题只保留文字**：滚下去后的顶栏吸顶标题不再显示图标，所有页面与合集 / 资料库均只显示标题文字；
> - **下载中心去图标**：页头去掉大图标徽章，只留标题与动态副标题；
> - **菜单标题改字**：侧栏左上角浮层标题「MOTIF 菜单」改为「Motify 菜单」；
> - **首页卡片角落白边修复**：给被圆角裁切的图层（`AlbumArt` 根节点、首页特征卡与 `MediaCard` 的渐变遮罩）加 GPU 图层（`transform-gpu`），150% 显示缩放下的边缘亮线消失；
> - 验证：150% 缩放预览逐页截图（新图标生效、吸顶标题纯文字、下载中心无图标、菜单文字正确），真实抓屏对比卡片角落最高亮度和 158 → 115；`npx tsc --noEmit`、`npm run build:web` 通过。

## 更新日志（v0.23.13）

> v0.23.13 改动（**深浅圆形切换 · 全面板统一 · 吸顶标题与收伞头图 · 弹簧去末帧跳位 · 文案精简**）：
> - **深浅模式圆形切换**：深色 ↔ 浅色改用 View Transitions 从屏幕中心圆形揭示新主题并铺满窗口（`clip-path: circle()`，0.72s 缓出）；
> - **封面氛围取色重写（OKLCH）**：氛围色固定暗部明度、彩度收敛并设上限（暖色再收一档），刺眼封面色不再变成荧光；换歌时平滑过渡；
> - **菜单 / 弹层表面色统一**：右键菜单、音质、队列、弹窗等改用 `surfaceTint`，与背景同色相族、低彩度；
> - **全站页面统一**：新增共享 `PageHeader` 与 `EmptyState`，所有侧栏页面标题 / 副标题 / 内容起点 / 空状态面板尺寸严格一致；无副标题页面页头自动收紧（100 → 72），右侧操作按钮与标题同行；
> - **吸顶标题与头图收伞**：滚动时标题缩进顶栏并淡入吸顶标题，头图 / 合集封面慢半拍按「收到一半 → 停一下 → 收到底」收拢；
> - **侧栏切页过渡统一**：旧内容快速淡出，新内容从右侧滑入淡入（约 0.32s）；
> - **去掉冗余元素与文案**：首页 / 搜索 / 一起听 / 听歌统计去掉页头大图标；删除本地音乐、我喜欢、一起听、听歌统计与设置里的说明性长句及重复标题；
> - **动画修复**：收紧弹簧落定阈值，消除所有弹簧动画到快到位时末帧跳位；全屏歌词回归整张 sheet 自底向上覆盖；
> - 验证：dev 预览逐页测量（标题 y=10 h=36、无副标题页头 72、操作按钮与标题同行）、滚动收伞曲线、切页过渡与主题圆形切换逐帧采样、空状态间距 16px；`npx tsc --noEmit`、`npm run build:web` 通过。

## 更新日志（v0.23.12）

> v0.23.12 改动（**画报歌词逐字动效 · 换句平滑过渡 · 入场首帧玻璃 · 玻璃通透度 · 菜单分隔线**）：
> - **音乐画报歌词动效对齐全屏歌词**：抽出公共 `src/utils/lyricKaraoke.ts`（逐字时间片 / 连续点亮前沿 / 柔边渐变 / 光晕）与 `src/hooks/useKaraokeLine.ts`（rAF 驱动、换句泛光、暂停 / 拖动 / 切句补画），全屏歌词改为引用同一套纯函数（行为不变）；画报里①底栏左下角单行歌词、②正在播放的大封面歌词面板均接入同一套逐字点亮；
> - **封面歌词面板换句平滑过渡**：改为全量渲染进 `.pw-l-view / .pw-l-track`（固定高度视口 + 上下渐隐遮罩），换句时 `translate3d` 620ms 缓出滚动居中当前句（每帧重测目标，跟随当前句字号过渡），不再用 `key` 重挂整块；旧句清掉内联样式后按 `color / text-shadow .62s` 平滑淡回灰色，新句逐字点亮；悬停才启用逐字 rAF，非悬停直接定位；
> - **修复换句一帧闪现**：旧一帧残留的 rAF 回调若在 React 提交新句后先执行，会用旧句节奏把新句字符整行点亮一帧；`useKaraokeLine` 改为渲染期同步写入 `latestRef`（line / next / lineKey / charSelector），逐字状态记录宿主元素 `host`，任何时刻都按最新句绘制；
> - **画报入场首帧直接呈现液态玻璃**：入场改为纯缩放 / 位移（磁贴始终 `opacity: 1`、去掉模糊滤镜），玻璃引擎头几帧即可取到完整画报，不再冻结画布或退回 CSS 毛玻璃兜底；
> - **画报玻璃更通透**：工具栏 / 底栏 / 音质菜单的着色浓度与背后模糊统一为 `tint 0.18`、`blur 10`，文字与图标清晰可读的同时保留折射与高光；
> - **右键菜单多余分隔线**：歌单右键菜单「音乐画报」与「排序」之间重复出现两条分隔线，现仅保留一条；
> - 验证：dev 预览逐帧（60fps）实测封面歌词换句首帧新句直接 `0.550` 起步、无全亮闪现，旧句 `1.0 → 0.52` 过渡淡回，`.pw-l-track` 位移 `75.2 → 35.0px` 缓出滚动，泛光与逐字点亮正常，底栏逐字前沿与封面一致；`npx tsc -b`、`npm run build:web` 通过。

## 使用说明

1. 从 [GitHub Releases](https://github.com/Bagayalu67/motify/releases) 下载 `Motify.Setup.0.23.17.exe`（安装版）或 `Motify.0.23.17.exe`（便携版，双击即用）。
2. 点击侧栏左上角 **头像** 打开账号与设置菜单，选择 **「登录酷狗概念版」**，在弹窗中任选：**扫码登录**（酷狗概念版 App 扫码）、**验证码登录**（手机号 + 短信验证码）或 **密码登录**（酷狗账号的手机号 / 用户名 / 邮箱 + 密码）。
3. 登录后即可搜索、播放、同步歌单；**播放歌曲需要登录**（与酷狗官方授权接口要求一致）。
4. 版权 / VIP 限制的歌曲：如果账号没有对应权益，接口不会返回播放地址，界面会给出提示；
   此时可在设置中调低音质偏好重试（如切到「标准」）。

> 说明：登录凭证与设备指纹仅保存在本机用户数据目录，不会上传到任何第三方服务器。

## 开发与打包

环境：Node.js 22（项目使用 `D:\nodejs`）、Git。

```powershell
$env:Path = "D:\nodejs;D:\Git\cmd;" + $env:Path
cd D:\Motify\desktop

# 开发预览（Vite + Electron）
npm run dev

# 构建前端
npm run build:web

# 打包 Windows 安装包 + 便携版 exe（输出到 release\）
$env:ELECTRON_BUILDER_CACHE = "D:\electron-builder-cache"
npm run build
```

> 图标 / 版本信息说明：若本机无法从 GitHub 下载 winCodeSign，可保持 `build.win.signAndEditExecutable: false`（否则 rcedit 步骤会报错退出）。
> 需要让 exe 带上 Motif 图标与版本信息时，按以下步骤打包：
> 1. `npx electron-builder --win --dir`
> 2. 用 electron-builder 缓存里的 rcedit 写入图标与版本：`<缓存目录>\winCodeSign\<子目录>\rcedit-x64.exe release\win-unpacked\Motif.exe --set-icon build\icon.ico --set-version-string ProductName Motif --set-version-string FileDescription Motif --set-file-version 0.23.20 --set-product-version 0.23.20`
> 3. `npx electron-builder --win --prepackaged release/win-unpacked`
>
> 图标源文件为 `build/icon.png`（1024×1024 的 Motify 图标），`build/icon.ico` 由它生成多尺寸（16–256）；侧栏 / 页头新图标位于 `desktop/src/assets/icons/`。

## 项目结构

应用源码与工程配置均在 `desktop/` 目录下：

```
electron/
  main.cjs             主进程：无边框窗口与全屏、IPC（kg:invoke）、kgmedia 协议与封面缓存、桌面歌词 / 迷你播放器 / 状态栏歌词窗口、托盘与媒体键、下载与日志、截图调试
  preload.cjs          contextBridge 暴露安全 API
  kugou-bridge.cjs     酷狗接口桥：模块加载、设备指纹、Cookie 合并、取流（auth/merge + 降级）、KRC 歌词解析
  captcha-window.cjs   安全验证窗口：模态窗口内加载酷狗腾讯验证码，返回 ticket / randstr
  captcha.html         安全验证窗口页面（Tencent TCaptcha 封装）
  captcha-preload.cjs  安全验证窗口 preload
server/                内置 KuGouMusicApi 兼容模块（module/ util/ node_modules/），打包时作为 extraResources 放入 resources/server
src/
  App.tsx             页面导航、状态编排、登录 / 播放 / 搜索 / 歌单数据流
  hooks/usePlayer.ts  音频播放内核（URL 解析与缓存、失败代理回退、队列 / 循环 / 随机、倍速、定时关闭、Web Audio 均衡器）
  services/kugou.ts   接口封装与数据规范化（歌曲、歌单、排行榜、歌词、登录、账号）
  services/storage.ts 本地存储（登录 Cookie、喜爱、最近播放、设置、均衡器、倍速）
  components/         Sidebar（含头像二级菜单） / TopBar / PlayerBar / LyricsView / DesktopLyrics / MiniPlayer / TaskbarLyrics / QueuePanel / LoginModal / SettingsModal / SongList / MediaCard / Slider / AlbumArt
  components/lyrics/  MoreMenu / CommentsModal / MvModal / EqualizerModal / AddToPlaylistModal / ShareLyricsModal / SongInfoModal / ModalShell
  utils/              format（时间 / 数量格式化）、clipboard（剪贴板复制）
  assets/fonts/       PingFangSC Regular / Medium / Semibold（woff2）
  pages/              HomePage / SearchPage / FavoritesPage / LibraryPage / ArtistsPage / ArtistAlbumsPage / PlaylistsPage / LocalMusicPage / DownloadsPage / ListenTogetherPage / StatsPage / CollectionView
  index.css           Apple Music 深色设计系统（面板材质、背景、动画、歌词逐字流光）
```

## 技术要点

- **云盘上传（v0.23.0）**：`cloud:pick-files` 弹文件选择框（多选音频，单文件 ≤ 200MB），`cloud:upload-file` 在主进程读取文件与标签后调用 `/user/cloud/upload`，进度通过 `cloud:upload-progress` 推送到上传队列窗口；服务端模块依次完成取授权 → 初始化分片上传（1MB 分片）→ 完成上传 → 匹配曲库 → AES + RSA 加密添加文件到云盘，`upload_id` 为空且返回 `x-bss-hash` 时走秒传分支。
- **本地媒体协议（v0.22.0）**：`localmedia://audio/?path=…` 与 `localmedia://image/?path=…` 只从本机磁盘流式读取（音频仅放行 mp3 / flac / wav / m4a / aac / ogg / opus，图片仅允许 `<userData>/local-music/covers` 目录），支持 Range / 206、HEAD 与 CORS；本地音乐扫描走 `localmusic:scan`（`music-metadata` 读标签、时长与内嵌封面，按 mtime + size 缓存），下载任务与结果通过 `download:progress` 事件同步到下载中心并持久化。
- **取流链路**：`/user/verify` 获取播放授权 `auth` → `/song/url/auth/merge`（`tracker/v5/url`），失败时依次降级到 `/song/url`、`/song/url/new`。
- **音频 / 图片代理**：`kgmedia://audio/?url=...` 与 `kgmedia://image/?url=...` 自定义协议（`corsEnabled`，统一返回 CORS 头），仅放行酷狗相关域名，透传 Range 请求，直连失败时自动回退（图片带磁盘缓存；`net.fetch` 不手动设置 Referer 以避免被 Chromium 拦截）。
- **帧外小窗**：桌面歌词（`?win=lyrics`）、迷你播放器（`?win=mini`）、状态栏歌词（`?win=taskbar`）都是独立透明置顶 `BrowserWindow`，主窗口每 450–500ms 通过 IPC 推送状态；状态栏歌词窗口锚定在显示器底部任务栏条带内，使用 `alwaysOnTop('screen-saver', 1)` 并每 400ms 重新置顶 + `moveTop()`（主窗口失焦时立即复位），确保点击任务栏或开始菜单后仍压在任务栏之上。窗口**必须**保持 `focusable: true`：设为 `false` 会带上 `WS_EX_NOACTIVATE`，当任务栏等置顶窗口处于前台时，系统只投递 `mouseup` 而吞掉 `mousedown`，进度条与所有按钮都不会产生 `click`；`skipTaskbar: true` 仍保证它不出现在任务栏与 Alt+Tab 中。主进程用 `taskbarSuspendedByFullscreen` 记录全屏期间的临时隐藏（`hide()` + 停止置顶守卫），退出全屏时重新定位、显示并恢复守卫。
- **全屏**：透明无边框窗口在 Windows 上原生 `setFullScreen / isFullScreen` 不可靠，主进程自行维护全屏状态：铺满 `display.bounds`（含任务栏区域）+ 临时 `screen-saver` 置顶层级，退出时恢复原 bounds 或最大化状态。
- **均衡器**：首次启用时创建 `AudioContext` + `MediaElementSource` + 5 个 `BiquadFilterNode`（lowshelf / 3× peaking / highshelf），并将音频源切换到 `kgmedia://` 代理以获得 CORS 权限。
- **主进程剪贴板**：`clipboard:write` IPC，供歌词复制 / 分享使用。
- **歌词**：`lyrics.kugou.com/search` 候选匹配 → 下载 KRC → 解码为逐字时间轴（`decodeLyrics`），并解析 `[language:...]` 翻译。
- **歌词流光点亮（v0.7.0）**：词级时间轴均分到每个字符得到字符起止时间 → 由时间求连续的前沿位置 `x(t)`（单位为字符，词间停顿处停在词边界）→ 每个字按 `(x - 索引) / 2.2` 的 smoothstep 计算亮度 → rAF 每帧只给亮度有变化的字符写内联 `color` / `text-shadow`（当前行关闭 CSS 过渡避免拖尾；切出当前行时清空内联样式，由 CSS 过渡在 0.62s 内把光晕退回灰色）。无逐字时间轴的纯 LRC 会按行时长（或与下一句的间隔估算）同样从左到右扫过。
- **歌词列布局与断句换行（v0.7.1）**：隐藏探针 `.ly-probe` 用真实字体逐句测出未折行宽度 → 列宽 = 最长一行（上限 `780px × 字号缩放` 与可用宽度）→ `.lyric-list` 以该宽度居中，两侧留白相等。超过列宽的句子由 `wrapLyricText` 处理：标点/空格后（kind 0，奖励）、`Intl.Segmenter('zh-Hans', { granularity: 'word' })` 中文分词边界（kind 1，轻微惩罚，过滤行首/行尾虚词与“是”字判断句拆分，主谓/分句起头提升为 kind 0）、逐字兜底（kind 2，重罚）；取能放下的最少行数 k，再用 DP 在 k 行内最小化「各行宽度偏离目标宽度的平方 + 断点惩罚」，得到均衡且落在断句处的多行；折行用块级 `.ly-row` 渲染，`.ly-row + .ly-row` 的 `margin-top` 与 `.lyric-list` 的 `gap` 使用同一个 `calc(0.8em * var(--ly-gap, 1))`，所以折行行距与句间距完全一致。逐字点亮仍按 `.ly-char` 的 DOM 顺序一一对应，不受折行影响。
- **登录**：`/captcha/sent` 发送短信验证码 → `/login/cellphone` 手机验证码登录；`/login` 账号密码登录，若返回 `20028` 与 `ssa-code` 则调用 `/get/verify/info` 获取腾讯验证码 `txappid`，在模态窗口完成验证后提交 `/sidedt`（`KGCodeTX|{ticket,randstr,txappid}`）并重试登录；扫码走 `/login/qr/key` → `/login/qr/create` → `/login/qr/check`。

## 免责声明

本项目为**非官方第三方桌面客户端**，仅用于个人学习与研究，与酷狗音乐 / 酷狗概念版官方无任何关联，也不提供任何破解、绕过付费或获取 VIP 权益的功能；所有歌曲、歌词、封面与「蝰蛇音效」名称的版权及商标均归各自权利人所有，请自行遵守相应服务条款与当地法律法规。

仓库内置的 `src/assets/fonts/PingFangSC-*.woff2`（苹方字体）版权归 Apple Inc. 所有，**如需公开分发或商用，请先移除该目录并替换为可自由分发的字体**。
