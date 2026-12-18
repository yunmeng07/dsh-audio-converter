# 加密音频转换（dsh-audio-converter）

GitHub：[yunmeng07/dsh-audio-converter](https://github.com/yunmeng07/dsh-audio-converter)

[English](README.md) | 简体中文

一个 DeepSeek Harness 插件：把 QQ 音乐、网易云音乐、酷狗音乐、酷我音乐、虾米音乐、喜马拉雅、咪咕音乐和 JOOX 的加密音频解密，也支持普通音频在 MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA 之间相互转换（AIFF、APE、WavPack 可作为输入）。每个输出都会用 FFmpeg 完整解码校验；页面里可以直接试听转换结果。

## 安装

### 推荐：下载发布包

1. 在 GitHub 的 [Releases](https://github.com/yunmeng07/dsh-audio-converter/releases/latest) 页面下载最新的 `dsh-audio-converter-v*.zip`。
2. 解压到一个固定位置（目录内应包含 `package.json`、`index.js`、`bin/ffmpeg.exe`）。
3. 在 DSH 左侧栏打开 **插件（Plugins）**，选择 **添加插件（Add plugin）**，把解压后的 `dsh-audio-converter` 目录完整路径粘贴到安装输入框（这里是路径输入框，不是文件选择器），再点击 **安装**。

发布包已经内置 Windows x64 的 FFmpeg，无需另外安装。安装后左侧栏会出现 **音频转换**；如果没有立即出现，刷新页面或重开 DSH。

### 从源码安装

1. 克隆仓库。
2. 在 Windows PowerShell 中运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1`。脚本会通过 `ffmpeg-static@5.3.0` 拉取 FFmpeg 到 `bin/ffmpeg.exe`。
3. 在 **插件 → 添加插件** 中把仓库根目录的完整路径粘贴到安装输入框，再点击 **安装**。

如果不想下载 FFmpeg，也可以自备 FFmpeg 并加入 `PATH`，或在插件配置里设置 `ffmpegPath`。自动读取 QQ 音乐密钥目前仅支持 Windows。

## 使用

### 页面

1. 打开左侧栏的 **音频转换**。
2. 粘贴本机文件或文件夹的完整路径（例如 `D:\qq音乐\VipSongsDownload\歌曲.mflac`）。Windows 资源管理器“复制文件地址”带出的外层引号会自动去掉。
3. 选择输出格式；MP3 / M4A / AAC / OGG / Opus / WMA 还可选码率。
4. 点击 **开始转换**（转换中可点 **取消**）。结果会显示校验状态，并提供内嵌播放器试听。

文件夹输入会处理受支持的加密文件和普通音频。加密后缀包括 `.mflac`、`.mgg`、`.mmp4`、`.qmc*`、`.tkm`、`.ncm`、`.uc`、`.kwm`、`.kgm`、`.kgma`、`.vpr`、`.xm`、`.x2m`、`.x3m`、`.mg3d`、`.ofl_en`（以及多后缀 `.kgm.flac` / `.vpr.flac`）；普通音频包括 `.mp3`、`.flac`、`.wav`、`.m4a`、`.aac`、`.ogg`、`.opus`、`.wma`、`.aiff`、`.aif`、`.ape`、`.wv`。**批量转换直接填文件夹路径**：文件夹内所有受支持的文件都会递归处理（每次最多 200 个），并统一转换成所选的输出格式。普通音频如果已经是目标格式，会直接按字节复制进输出目录，不重新编码；如果输出目录就是源目录，则校验后复用原文件。嵌套在输入目录里的输出目录会在下次扫描时排除。`original` 不做转码：加密文件只解密，普通音频原样复制或原地复用。

### 对话工具

插件还注册了工具 `convert_encrypted_audio`，可以这样让助手调用：

> 用音频转换插件把 `D:\qq音乐\VipSongsDownload` 里的加密歌曲转成 MP3，码率 320。

参数：

| 参数 | 说明 |
|---|---|
| `input` | 音频文件或文件夹的路径 |
| `output_format` | `mp3`、`flac`、`wav`、`m4a`、`aac`、`ogg`、`opus`、`wma` 或 `original` |
| `output_dir` | 可选输出目录；默认写在各源文件旁边 |
| `bitrate_kbps` | 可选 64–320，默认 320；只影响 MP3 / M4A / AAC / OGG / Opus / WMA |
| `joox_uuid` | 可选的 32 位 JOOX 安装 UUID，仅转换 `.ofl_en` 时需要 |

`original` 表示不重新编码：`.mflac` → FLAC，`.mgg` → OGG，`.mmp4` → M4A，旧版 `.qmc0`/`.qmc3` → MP3；普通音频保持原格式（复制到输出目录或原地复用）。

## 支持的输入

| 平台 | 扩展名 | 说明 |
|---|---|---|
| QQ 音乐 | `.mflac`、`.mgg`、`.mmp4` | musicex/QMC2；密钥从已登录的 QQ 音乐客户端获取 |
| QQ 音乐旧版 | `.mflac`、`.mflac0`、`.mflach`、`.mgg`、`.mgg0`、`.mgg1`、`.mggl`、`.mmp4` | QTag / QMC2-v1；密钥内嵌，离线 |
| QQ 音乐 QMC1 | `.qmc0`、`.qmc2`、`.qmc3`、`.qmc4`、`.qmc6`、`.qmc8`、`.qmcogg`、`.qmcflac`、`.tkm` | 固定加密，离线 |
| 网易云音乐 | `.ncm`、`.uc` | `.ncm`：AES 加密的流密钥 + 256 字节流密码；`.uc`：PC 缓存逐字节异或 `0xA3`，离线 |
| 酷狗音乐 | `.kgm`、`.kgma`、`.vpr`、`.kgm.flac`、`.vpr.flac` | 加密版本 1–4（公钥表 / T2 / T3 方案），离线 |
| 酷我音乐 | `.kwm` | Magic 头密钥格式和旧版密钥恢复格式；不在这两种布局内的变体暂不支持 |
| 虾米音乐 | `.xm` | `ifmt` 文件头 + 逐文件异或解密，离线（虾米服务已停止） |
| 喜马拉雅 | `.x2m`、`.x3m` | Android 下载格式：前 1024 字节做置换和异或，离线 |
| 咪咕音乐 | `.mg3d` | keyless 版本的密钥可从前 4 KiB 通过频率分析恢复，离线 |
| JOOX | `.ofl_en` | `E!04`（V4）AES-128-ECB；需要 32 位 JOOX 安装 UUID |
| 普通音频（单文件或文件夹批量） | `.mp3`、`.flac`、`.wav`、`.m4a`、`.aac`、`.ogg`、`.opus`、`.wma`、`.aiff`、`.aif`、`.ape`、`.wv` | 用 FFmpeg 转换；已经是目标格式的文件直接复制，不重复编码 |

### 已知限制

- 酷狗 **KGG / 加密版本 5** 不支持：密钥在酷狗客户端数据库里，文件本身不含可离线解密的材料。
- QQ 音乐 musicex 取密钥仅支持 Windows，且依赖 QQ 音乐客户端内部实现；客户端更新后可能失效，可用 `DSH_QQMUSIC_EKEY` 兜底。
- JOOX 支持 `E!04`（V4）`.ofl_en`，需要产生该文件的 JOOX App 对应的 32 位安装 UUID；其他 JOOX 加密版本未覆盖。
- 咪咕音乐支持 `.mg3d` 的 keyless 版本；需要额外密钥的咪咕变体未覆盖。
- Spotify、Apple Music、YouTube Music、Amazon Music、Tidal、Deezer、KKBOX 这类国际流媒体使用账号绑定的 DRM 或私有流缓存，不是固定的本地加密文件格式；它们若导出为普通 MP3/FLAC/M4A 可以直接转换，DRM 加密流不在本插件的文件格式支持内。
- 酷我 KWM 和酷狗 KGM 有多个历史变体；这里支持的变体已用样本和参考实现验证，但新客户端产生的未知变体可能解密失败，届时会返回明确的错误信息。
- 各平台独立保存在文件头/元数据区的标题、歌手和封面不会单独导入；只有解密后音频流里已经内嵌的标签会保留。

输出格式：

| 格式 | 编码 | 说明 |
|---|---|---|
| `mp3` | LAME CBR，44.1 kHz 立体声 | 老车机最稳妥，ID3v2.3 中文标签 |
| `flac` | FLAC | 无损，保留采样率 |
| `wav` | PCM 16-bit | 无损，保留采样率 |
| `m4a` | MP4 容器 AAC，44.1 kHz 立体声 | 新一些的车机/手机 |
| `aac` | ADTS AAC，44.1 kHz 立体声 | 普通 AAC 文件 |
| `ogg` | Vorbis，44.1 kHz 立体声 | 体积较小 |
| `opus` | Ogg Opus，48 kHz 立体声 | 压缩效率高 |
| `wma` | Windows Media Audio 2，44.1 kHz 立体声 | 老式 Windows/车机 |
| `original` | 源编码 | 不转码：加密文件仅解密，普通音频复制/原地复用 |

## 自动获取 QQ 音乐密钥的前提

只有 QQ 音乐 musicex 文件需要 QQ 音乐账号的 ekey。网易云 NCM/UC、酷狗 KGM/KGMA/VPR、酷我 KWM、虾米 XM、喜马拉雅 X2M/X3M、咪咕 MG3D 以及 QQ 音乐旧版内嵌密钥格式都离线解密，不需要登录。

- 仅支持 **Windows** 自动读取；需要 QQ 音乐桌面客户端已登录。
- 插件会读取 QQ 音乐进程内存中的登录令牌候选，逐一用官方接口验证，并向 QQ 音乐官方接口 `u.y.qq.com` 请求该曲目的 ekey。
- 找不到 QQ 音乐进程时，默认会自动启动客户端（`autoStartQQMusic: true`），然后等待登录状态。
- QQ 音乐和 DSH 需要使用相同权限级别运行（都用普通权限，或都用管理员权限）。
- 登录过期时，重新登录 QQ 音乐后再试。
- 故障排查时可以用环境变量 `DSH_QQMUSIC_EKEY` 传入匹配该文件的 ekey（不会写入会话或日志）。

## JOOX 安装 UUID

JOOX `.ofl_en` 需要产生该文件的 JOOX App 的安装 UUID：

- 在页面上的 **JOOX 安装 UUID** 输入框填写 32 位 UUID，或在工具调用中传入 `joox_uuid`。
- 也可以设置插件配置 `jooxUuid` 或环境变量 `DSH_JOOX_UUID`。
- UUID 只在本机用于派生 AES 密钥，本插件不会将它发送到任何服务器。

## 配置

`cordis.patch.yml` 里的默认配置：

```yaml
- insert:
    - id: audio-converter
      name: dsh-audio-converter
      config:
        autoStartQQMusic: true
        authWaitMs: 30000
```

可选字段：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `autoStartQQMusic` | `true` | 未运行 QQ 音乐时是否自动启动 |
| `authWaitMs` | `30000` | 等待 QQ 音乐登录状态的毫秒数 |
| `qqmusicPath` | 自动查找 | QQMusic.exe 的完整路径 |
| `jooxUuid` | 空 | 用于 `.ofl_en` 的 32 位 JOOX 安装 UUID |
| `ffmpegPath` | 内置/ PATH | 自定义 FFmpeg 可执行文件路径 |

## 校验与安全

- 每个输出在返回前都会执行一次完整音频解码（`ffmpeg -xerror -f null -`），校验不通过的文件不会作为成功结果交付。
- 输出使用临时文件加原子改名，不会覆盖源文件或已有的同名文件。
- 页面试听走本机私有路由，使用随机播放 ID，不暴露任意文件路径。
- 登录令牌只留在内存中，不写入磁盘、不显示在界面或工具结果里；音频文件不会上传到任何服务器。
- 只有 QQ 音乐 musicex 会联网：自动获取 ekey 时会向腾讯 QQ 音乐官方接口 `u.y.qq.com` 发送当前登录令牌（`authst`）、QQ 号（`uin`）以及歌曲 MID 和资源文件名，仅用于换取该文件的解密密钥。网易云 NCM/UC、酷狗 KGM/KGMA/VPR、酷我 KWM、虾米 XM、喜马拉雅 X2M/X3M、咪咕 MG3D、JOOX 以及内嵌密钥的 QQ 音乐格式全部离线解密；JOOX UUID 只在本机使用，不会发送。
- 自动取密钥目前依赖 QQ 音乐客户端内部实现，客户端版本更新后可能失效；用 `DSH_QQMUSIC_EKEY` 可以作为兜底。
- 仅处理你有权使用的本地文件。

## 本地验证状态

- 在 Windows 上用真实单曲完成 `.mflac` → MP3 / FLAC / WAV / M4A / OGG / original 全部格式转换，所有输出都通过完整解码校验；解密结果与独立实现逐字节一致。
- 自动获取 QQ 音乐 ekey（内存读取已登录 QQ 音乐 + 官方 `GetEVkey` 接口）已验证。修复后会尝试内存中找到的多个 authst 候选；用 5 首真实 musicex 歌曲做同目录批量转 MP3，5 首全部通过完整解码校验。
- 网易云 NCM 已用开源 `ncmdump` 项目的公开 `test.ncm` 样本验证：解密出的 FLAC 通过完整解码校验。
- 酷狗 KGM/KGMA/VPR 的加密版本 2、3、4（T2、T3、公钥表方案）通过生成的样本测试；KGM 和 VPR 的输出还与独立实现逐字节对拍一致。
- 酷我 KWM 的 Magic 头格式和旧版密钥恢复格式通过生成的样本测试。
- 网易云 UC、虾米 XM、喜马拉雅 X2M/X3M、咪咕 MG3D、JOOX OFL_EN 的单元测试和生成样本转换测试通过；虾米和咪咕另用公开参考样本验证，解密出的 Ogg 通过 FFmpeg 完整解码校验；JOOX 用参考 `Hello World` 测试向量验证。
- QQ 音乐旧版 QTag、QMC2-v1、QMC1（含 v1 footer）、普通音频、目录批处理均通过样本测试。
- 混合格式目录批量转换（NCM/KGM/VPR/KWM 样本）通过测试；另外用真实 QQ 音乐 musicex、网易云 NCM、QQ 旧版 QTag、QMC1 四个文件做同目录批量转 MP3，全部通过校验。
- 真实目录烟测：`VipSongsDownload` 中 5 个 QQ 音乐 musicex `.mflac` 加 1 个普通 `.mp3` 批量转 MP3，得到 6 个通过校验的输出；普通 MP3 按原字节复制。
- 普通音频目录批处理通过：WAV 和 FLAC 一起转换，已经是目标格式的 FLAC 按字节复制，嵌套输出目录在下一轮扫描中排除，原地转换同格式文件时通过校验且不产生重复文件。
- MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA 输出在集成测试中全部通过 FFmpeg 完整解码校验。
- Host 工具注册、HTTP 转码/试听路由的 Range、HEAD、404、跨源拒绝、取消中止已通过脚本测试。
- **尚未验证**：各大平台各版本的真实设备文件（尤其是酷狗、酷我、虾米、喜马拉雅、咪咕、JOOX 的不同客户端版本）、真实 JOOX UUID、插件安装后在 DSH 页面中的真实渲染、槽位挂载、浅色/深色主题与各格式的浏览器内试听。请用你有权处理的文件和安装后的「音频转换」页面实际确认。
- 仓库自带 `node --test` 自动化测试。测试不包含真实 QQ 音乐账号登录，自动取密钥的真实流程需要本机已登录的 QQ 音乐客户端。

## 参与开发

见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题与数据流说明见 [SECURITY.md](SECURITY.md)。

## 许可

插件自身代码为 MIT。内置的 FFmpeg 为 GPL 构建，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `bin/FFmpeg-LICENSE.txt`。
