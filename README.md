<p align="center">
  <img src="resources/icon.png" width="96" alt="万能视频下载器" />
</p>

<h1 align="center">万能视频下载器</h1>

<p align="center">
  <strong>Windows 桌面视频下载器</strong><br/>
  粘贴视频链接，选择格式，下载并保存到本机
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows-blue?logo=windows" />
  <img src="https://img.shields.io/badge/Electron-33-47848F?logo=electron" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript" />
  <img src="https://img.shields.io/badge/yt--dlp-latest-FF0000" />
  <img src="https://img.shields.io/badge/license-MIT-green" />
</p>

---

## 痛点，我们都懂

- 在 B 站追番，却发现**网页版根本没有下载按钮**
- 开了大会员，想把喜欢的视频存下来慢慢看，**下载工具却提示无权限**
- 想用命令行工具，却对着一堆参数**完全不知道怎么用**

**万能视频下载器** 就是为此而生——打开即用，粘贴链接，选画质，点下载。

---

## 功能亮点

- 使用 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 解析单个视频链接。可用站点和画质随源站及账号权限变化。
- 部分站点（例如 YouTube）可能还需要单独安装 yt-dlp 支持的 JavaScript 运行时，例如 Deno。
- 在解析出的画质与音频选项中选择，按需使用 FFmpeg 合并分离的音视频流。
- 下载列表显示进度、合并、失败与取消。确认成品存在后，才记录成功历史。
- Windows x64 安装版和便携版包含媒体工具，启动时检测 yt-dlp 和 FFmpeg。

---

## 截图预览

> 暂无截图，欢迎贡献！

---

## 下载安装

公开版本上传后，可前往 [Releases](../../releases) 下载。

| 安装包 | 说明 |
|--------|------|
| `万能视频下载器 Setup x.x.x.exe` | 标准安装版，可自定义安装目录 |
| `万能视频下载器 x.x.x.exe` | 免安装便携版，下载即用 |

> 打包目标为 Windows x64。Windows 10 的独立兼容性验证待完成。

---

## 导入你自己的登录 Cookie

1. **安装浏览器扩展**
   在 Chrome / Edge 扩展商店搜索 **`get cookies txt`**（开发者：yaagame）并安装

2. **登录 B 站**
   打开 [bilibili.com](https://www.bilibili.com) 并确保已登录**大会员账号**

3. **导出 cookies.txt**
   点击扩展图标 → 选择当前网站 → 点击「Export」→ 保存文件到桌面

4. **导入到本软件**
   在软件左侧「Cookie 来源」选择「导入文件」→ 选择刚才保存的 `cookies.txt`

5. **粘贴视频链接，开始下载**

---

## 本地开发和打包

```powershell
# 克隆项目
git clone https://github.com/goodguy123456789/Video-downloader.git
cd video-downloader

# 安装依赖
npm.cmd ci

# 获取并校验固定版本的 Windows x64 媒体工具
npm.cmd run prepare:media

# 启动开发模式
npm.cmd run dev

# 检查两个 TypeScript 项目并运行下载回归
npm.cmd run verify

# 本地构建安装版和便携版，产物保存到 dist
npm.cmd run build
```

已有同版本文件时，可将本地 `yt-dlp.exe` 和 FFmpeg ZIP 传给准备脚本。脚本会按同样的 SHA-256 校验文件。

```powershell
npm.cmd run prepare:media -- --yt-dlp 'C:\Downloads\yt-dlp.exe' --ffmpeg-zip 'C:\Downloads\ffmpeg-9.0.2-essentials_build.zip'
```

构建使用 [yt-dlp 2026.11.23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) 和 [Gyan FFmpeg 9.0.2 Essentials](https://github.com/GyanD/codexffmpeg/releases/tag/9.0.2)。打包目录内包含 FFmpeg 随附的许可证。发布前应检查对应版本的第三方许可和源码材料。

**技术栈：**
- [Electron](https://electronjs.org/) — 跨平台桌面应用框架
- [React 18](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) — 前端界面
- [Tailwind CSS](https://tailwindcss.com/) — 样式
- [electron-vite](https://evite.netlify.app/) — 构建工具
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — 视频下载引擎

---

## 常见问题

**Q: 提示"无法读取 Cookie"怎么办？**
> Chrome / Edge 新版本加密了 Cookie 数据库，yt-dlp 无法直接读取。请使用扩展导出 `cookies.txt` 文件再导入，详见上方教程。

**Q: 下载速度很慢怎么办？**
> 在软件设置中填写代理地址（支持 HTTP / SOCKS5），可显著提升访问 YouTube 等海外平台的速度。

**Q: 支持 Mac / Linux 吗？**
> 目前仅提供 Windows 构建。代码基于 Electron，理论上可自行编译到其他平台，欢迎 PR。

**Q: 会员视频下载是否违规？**
> 本工具仅供个人存档、离线学习使用。请遵守各平台使用协议，**切勿用于商业传播**。

---

## 贡献

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建你的 feature 分支：`git checkout -b feature/your-feature`
3. 提交改动：`git commit -m 'feat: add some feature'`
4. 推送分支：`git push origin feature/your-feature`
5. 发起 Pull Request

---

## License

[MIT](LICENSE) © 2025 goodguy123456789
