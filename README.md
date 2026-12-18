# dsh-audio-converter

GitHub: [yunmeng07/dsh-audio-converter](https://github.com/yunmeng07/dsh-audio-converter)

English | [简体中文](README.zh-CN.md)

A DeepSeek Harness plugin that decrypts encrypted audio from QQ Music, NetEase Cloud Music, Kugou Music, Kuwo Music, Xiami, Ximalaya, Migu Music, and JOOX, and also converts ordinary audio between MP3, FLAC, WAV, M4A, AAC, OGG, Opus, and WMA (with AIFF, APE, and WavPack accepted as inputs). Every output is fully decoded with FFmpeg to verify it plays, and the in-app page can preview results directly.

## Install

### Recommended: release package

1. Download the latest `dsh-audio-converter-v*.zip` from the GitHub [Releases](https://github.com/yunmeng07/dsh-audio-converter/releases/latest) page.
2. Extract it to a permanent location. The folder should contain `package.json`, `index.js`, and `bin/ffmpeg.exe`.
3. In DSH, open **Plugins → Add plugin** in the left sidebar and paste the full path of the extracted `dsh-audio-converter` folder into the install input (this is a path input, not a file picker), then click **Install**.

The release package includes a Windows x64 FFmpeg build. After installation, **Audio converter** appears in the left sidebar. Refresh the page or reopen DSH if it does not show up immediately.

### From source

1. Clone the repository.
2. In Windows PowerShell, run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1`. The script fetches FFmpeg into `bin/ffmpeg.exe` through `ffmpeg-static@5.3.0`.
3. In **Plugins → Add plugin**, paste the full repository path into the install input and click **Install**.

If you prefer not to download FFmpeg, install it yourself and put it on `PATH`, or set `ffmpegPath` in the plugin config. Automatic QQ Music key retrieval is currently Windows-only.

## Usage

### Page

1. Open **Audio converter** in the left sidebar.
2. Paste the full path of a local file or folder. Quotes copied with Windows Explorer's "Copy as path" are removed automatically.
3. Choose an output format. MP3, M4A, AAC, OGG, Opus, and WMA also offer a bitrate.
4. Click **Convert** (you can click **Cancel** while it runs). The results show verification status and provide an embedded player for preview.

A folder input processes supported encrypted files and ordinary audio files. Encrypted extensions: `.mflac`, `.mgg`, `.mmp4`, `.qmc*`, `.tkm`, `.ncm`, `.uc`, `.kwm`, `.kgm`, `.kgma`, `.vpr`, `.xm`, `.x2m`, `.x3m`, `.mg3d`, `.ofl_en` (and multi-dot `.kgm.flac` / `.vpr.flac`). Ordinary audio extensions: `.mp3`, `.flac`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.wma`, `.aiff`, `.aif`, `.ape`, `.wv`. **For batch conversion, enter a folder**: every supported file inside is processed recursively (up to 200 files per call) into the same selected output format. Ordinary files already in the target format are copied byte-for-byte into the output folder instead of being re-encoded; if the output folder is the source folder, the existing file is verified and reused. Nested output folders are excluded from the next scan. `original` performs no transcoding: encrypted files are decrypted, and ordinary files are copied or reused unchanged.

### Agent tool

The plugin registers the tool `convert_encrypted_audio`. For example:

> Use the audio converter plugin to convert the encrypted songs in `D:\qqmusic\VipSongsDownload` to MP3 at 320 kbps.

Parameters:

| Parameter | Description |
|---|---|
| `input` | Path to an audio file or folder |
| `output_format` | `mp3`, `flac`, `wav`, `m4a`, `aac`, `ogg`, `opus`, `wma`, or `original` |
| `output_dir` | Optional output folder; defaults to the source file's folder |
| `bitrate_kbps` | Optional 64–320, default 320; affects MP3 / M4A / AAC / OGG / Opus / WMA only |
| `joox_uuid` | Optional 32-character JOOX install UUID, required only for `.ofl_en` |

`original` performs no transcoding: `.mflac` → FLAC, `.mgg` → OGG, `.mmp4` → M4A, legacy `.qmc0`/`.qmc3` → MP3, and ordinary audio keeps its original format (copied or reused in place).

## Supported inputs

| Platform | Extensions | Notes |
|---|---|---|
| QQ Music | `.mflac`, `.mgg`, `.mmp4` | musicex/QMC2; key is fetched from a logged-in QQ Music client |
| QQ Music legacy | `.mflac`, `.mflac0`, `.mflach`, `.mgg`, `.mgg0`, `.mgg1`, `.mggl`, `.mmp4` | QTag / QMC2-v1; key is embedded, offline |
| QQ Music QMC1 | `.qmc0`, `.qmc2`, `.qmc3`, `.qmc4`, `.qmc6`, `.qmc8`, `.qmcogg`, `.qmcflac`, `.tkm` | fixed cipher, offline |
| NetEase Cloud Music | `.ncm`, `.uc` | `.ncm`: AES-protected key + 256-byte stream cipher; `.uc`: PC cache XOR (`0xA3`), offline |
| Kugou Music | `.kgm`, `.kgma`, `.vpr`, `.kgm.flac`, `.vpr.flac` | encryption versions 1–4 (public-key / T2 / T3 schemes), offline |
| Kuwo Music | `.kwm` | header-key format and legacy recovered-key layout; variants not covered by these two layouts are unsupported |
| Xiami Music | `.xm` | `ifmt` header + per-file XOR cipher, offline (Xiami service is discontinued) |
| Ximalaya | `.x2m`, `.x3m` | Android download format: 1024-byte scramble/XOR header, offline |
| Migu Music | `.mg3d` | keyless variant: key recovered from the first 4 KiB by frequency analysis, offline |
| JOOX | `.ofl_en` | `E!04` (V4) AES-128-ECB; needs the 32-character JOOX install UUID |
| Ordinary audio (single file or folder batch) | `.mp3`, `.flac`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.wma`, `.aiff`, `.aif`, `.ape`, `.wv` | converted with FFmpeg; same-format files are copied instead of re-encoded |

### Known limitations

- Kugou **KGG / encryption version 5** is not supported: its key lives in the Kugou client database and is not present in the file.
- QQ Music musicex key retrieval is Windows-only and depends on QQ Music client internals; a client update can break it. `DSH_QQMUSIC_EKEY` is a fallback.
- JOOX support covers the `E!04` (V4) `.ofl_en` layout and requires the 32-character install UUID of the JOOX app that downloaded the file. Other JOOX encryption versions are not covered.
- Migu support covers `.mg3d` keyless files. Files using a key-derived Migu variant need that key and are not covered.
- International streaming services such as Spotify, Apple Music, YouTube Music, Amazon Music, Tidal, Deezer, and KKBOX use account-bound DRM or private streaming caches rather than a fixed local encrypted file format; files they export as ordinary MP3/FLAC/M4A can be converted, while their DRM-protected streams are outside this plugin's format support.
- Kuwo KWM and Kugou KGM have multiple historical variants. The supported variants are validated against fixtures and reference implementations, but a file from a newer client may use an unknown variant and fail with a clear error.
- Separate vendor metadata blocks (for example the NCM JSON metadata/cover block) are not imported; title/artist tags are preserved only when they are already embedded in the decrypted audio stream.

## Output formats

| Format | Encoding | Notes |
|---|---|---|
| `mp3` | LAME CBR, 44.1 kHz stereo | Most compatible with older car stereos; ID3v2.3 tags |
| `flac` | FLAC | Lossless; keeps the source sample rate |
| `wav` | PCM 16-bit | Lossless; keeps the source sample rate |
| `m4a` | AAC in MP4, 44.1 kHz stereo | Newer car stereos and phones |
| `aac` | AAC in ADTS, 44.1 kHz stereo | Plain AAC files |
| `ogg` | Vorbis, 44.1 kHz stereo | Smaller files |
| `opus` | Ogg Opus, 48 kHz stereo | High compression efficiency |
| `wma` | Windows Media Audio 2, 44.1 kHz stereo | Older Windows/car systems |
| `original` | Source codec | No transcoding: encrypted files are decrypted; ordinary files are copied/reused |

## Automatic QQ Music key retrieval

Only QQ Music musicex files need an ekey tied to a QQ Music account. NCM/UC, KGM/KGMA/VPR, KWM, XM, X2M/X3M, MG3D, and legacy QQ Music embedded-key files are decrypted offline.

- Automatic retrieval supports **Windows only** and requires a logged-in QQ Music desktop client.
- The plugin reads QQ Music's current login token candidates from the process memory, tries them against the official API, and asks Tencent's official QQ Music API at `u.y.qq.com` for the ekey of that track.
- If QQ Music is not running, the plugin starts it automatically by default (`autoStartQQMusic: true`) and waits for login state.
- QQ Music and DSH must run at the same privilege level (both normal, or both elevated).
- If the login has expired, sign in to QQ Music again and retry.
- For troubleshooting, the environment variable `DSH_QQMUSIC_EKEY` can supply a matching ekey for the file (it is not written to the session or logs).

## JOOX install UUID

JOOX `.ofl_en` files need the install UUID of the JOOX app that downloaded them:

- Enter the 32-character UUID in the **JOOX install UUID** field on the converter page, or pass `joox_uuid` to the tool.
- It can also be set as `jooxUuid` in the plugin config or as the environment variable `DSH_JOOX_UUID`.
- The UUID is used locally to derive the AES key; it is not sent to any server by this plugin.

## Configuration

Defaults in `cordis.patch.yml`:

```yaml
- insert:
    - id: audio-converter
      name: dsh-audio-converter
      config:
        autoStartQQMusic: true
        authWaitMs: 30000
```

Optional fields:

| Field | Default | Description |
|---|---|---|
| `autoStartQQMusic` | `true` | Start QQ Music when it is not running |
| `authWaitMs` | `30000` | Milliseconds to wait for QQ Music's login state |
| `qqmusicPath` | auto-detected | Full path to `QQMusic.exe` |
| `jooxUuid` | empty | 32-character JOOX install UUID for `.ofl_en` files |
| `ffmpegPath` | bundled / PATH | Custom FFmpeg executable path |

## Verification and privacy

- Every output is fully decoded (`ffmpeg -xerror -f null -`) before being returned; a file that fails verification is not reported as a successful result.
- Outputs use a temporary file and an atomic rename. The source file and existing same-name files are never overwritten.
- Preview uses private local routes with random playback IDs and does not expose arbitrary file paths.
- Login tokens stay in memory only, are never written to disk, and do not appear in the UI or tool results. Audio files are never uploaded.
- Only QQ Music musicex uses the network: when fetching an ekey, the plugin sends the current login token (`authst`), account `uin`, song MID, and resource filename to Tencent's official QQ Music API at `u.y.qq.com` solely to obtain that file's ekey. NCM/UC, KGM/KGMA/VPR, KWM, XM, X2M/X3M, MG3D, JOOX, and embedded-key QQ Music formats are decrypted entirely offline. The JOOX UUID stays local and is never transmitted.
- Automatic key retrieval depends on QQ Music client internals and can break when the client changes. `DSH_QQMUSIC_EKEY` is a fallback.
- Only process local files you have the right to use.

## Local verification status

- Real QQ Music `.mflac` files were tested on Windows through MP3, FLAC, WAV, M4A, OGG, and original output. Every output passed full decode verification, and decryption matched an independent implementation byte for byte.
- Automatic QQ Music ekey retrieval (process-memory scan of a logged-in QQ Music client + official `GetEVkey` API) was verified. A batch of five real musicex tracks was converted after the fix that tries every authst candidate found in memory; all five MP3 outputs passed full-decode verification.
- NCM decryption was verified with the public `test.ncm` fixture from the open-source `ncmdump` project: the decrypted FLAC passed full decode verification.
- KGM/KGMA/VPR versions 2, 3, and 4 (T2, T3, and public-key ciphers) passed generated-fixture tests; the KGM and VPR decryption output was also cross-checked byte for byte against an independent implementation.
- KWM header-key and legacy recovered-key layouts passed generated-fixture tests.
- NetEase UC, Xiami XM, Ximalaya X2M/X3M, Migu MG3D, and JOOX OFL_EN passed unit tests and generated-fixture conversion tests. Xiami and Migu were also checked with public reference fixtures; the decrypted Ogg output passed full FFmpeg decode verification. JOOX was checked with the reference `Hello World` vector.
- Legacy QQ Music QTag, QMC2-v1, QMC1 (including v1 footer), ordinary audio, and folder batches passed fixture tests.
- Mixed-format folder batches (NCM/KGM/VPR/KWM fixtures) passed, and a real-file batch containing QQ Music musicex, NCM, legacy QTag, and QMC1 files converted all four files to MP3 with verification.
- Real folder smoke test: 5 QQ Music musicex `.mflac` files plus one ordinary `.mp3` in the same `VipSongsDownload` folder produced 6 verified MP3 outputs; the ordinary MP3 was copied unchanged.
- Ordinary-audio folder batches passed: WAV and FLAC files converted together, a FLAC file already in the target format was copied byte-for-byte, nested output folders were excluded on the next run, and in-place same-format conversion was verified without creating duplicates.
- MP3, FLAC, WAV, M4A, AAC, OGG, Opus, and WMA outputs all passed FFmpeg full-decode verification in the integration test.
- Host tool registration and the HTTP convert/preview routes passed tests for Range, HEAD, 404, cross-origin rejection, and cancellation.
- **Not yet verified**: real-device NCM/KGM/KGMA/VPR/KWM/UC/XM/X2M/X3M/MG3D/OFL_EN files from every platform variant, real JOOX UUIDs, the installed DSH page rendering, slot registration, light/dark themes, and in-browser preview for every format. Confirm these with files you are allowed to process and in the **Audio converter** page after installation.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security and data-flow notes are in [SECURITY.md](SECURITY.md).

## License

Plugin code is MIT. The bundled FFmpeg binary is GPL-licensed; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `bin/FFmpeg-LICENSE.txt`.
