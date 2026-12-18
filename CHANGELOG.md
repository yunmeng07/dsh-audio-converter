# Changelog

All notable changes to this plugin are documented here.

## [1.3.1] - 2026-12-18

### Fixed

- Added correct preview MIME types for AAC, Opus, AIFF, APE, and WavPack outputs (previously AAC and Opus previews were served as `application/octet-stream`).
- Removed the arbitrary 10-level folder recursion limit so deeply nested audio is included.
- Hardened `POST /audio-converter/convert`: it now requires an `X-DSH-Audio-Converter: 1` request marker and `application/json`, blocking simple cross-site, `sendBeacon`, and opaque-origin iframe CSRF attempts.
- Oversized convert requests now return a JSON 413 response instead of destroying the request socket before the error can be delivered.

### Tests

- Added JOOX multi-block (more than 1 MiB) decryption coverage.
- Added deeply nested folder conversion coverage.
- Added AIFF, WavPack, AAC, Opus, and WMA input conversion coverage.
- Added preview MIME and CSRF-header/content-type route coverage.
- Added malformed-JSON (400) and oversized-body (413) route coverage.

## [1.3.0] - 2026-12-18

### Added

- Folder batches now include ordinary (unencrypted) audio in addition to encrypted files. Supported ordinary inputs: MP3, FLAC, WAV, M4A, AAC, OGG, Opus, WMA, AIFF/AIF, APE, and WavPack (`.wv`).
- New output formats: AAC (ADTS `.aac`), Ogg Opus (`.opus`), and WMA (`.wma`).
- Plain audio files that already match the requested output format are copied byte-for-byte into the output folder instead of being re-encoded; with an in-place output path the existing verified file is reused.
- Nested output folders are excluded from the next folder scan to prevent re-converting previous results.
- Audio-format detection now covers AAC ADTS, Monkey's Audio (APE), AIFF, and WavPack.
- The page title/description now reflect ordinary audio conversion as well as encrypted conversion.

### Notes

- `original` performs no transcoding: encrypted files are decrypted, while ordinary files are copied to the output folder or reused in place.

## [1.2.0] - 2026-12-18

### Added

- NetEase Cloud Music `.uc` PC-cache restore (XOR `0xA3`).
- Xiami Music `.xm` decryption (`ifmt` header).
- Ximalaya `.x2m` / `.x3m` Android download decryption (generated scramble table + content key).
- Migu Music `.mg3d` keyless decryption (key recovery by frequency analysis).
- JOOX `.ofl_en` (`E!04` V4) decryption via AES-128-ECB + PBKDF2-HMAC-SHA1; requires the 32-character JOOX install UUID (`joox_uuid`, config `jooxUuid`, or `DSH_JOOX_UUID`).
- QQ Music QMC1 extensions `.qmc4`, `.qmc6`, `.qmc8`, and `.tkm`; `.kgg.flac` folder detection.
- Regression tests with Xiami and Migu reference fixtures and a JOOX reference vector.

### Notes

- Spotify, Apple Music, YouTube, Amazon Music, Tidal, Deezer, and KKBOX are account-bound DRM/streaming services; their protected streams are not fixed local encrypted-file formats and are not decoded by this plugin. JOOX is the supported international local-download format.

## [1.1.1] - 2026-12-18

### Fixed

- QQ Music ekey retrieval now collects every authst-looking token from the QQ Music process and tries them against the official API until one returns a valid ekey. This fixes batch conversions failing with `QQ 音乐未返回 ekey（请求状态 0，曲目状态 0）` when an old or unrelated token appears before the live token in process memory.
- Failure diagnostics now include the API result code (for example `104003`) so unavailable tracks and login problems are easier to distinguish.

## [1.1.0] - 2026-12-18

### Added

- NetEase Cloud Music `.ncm` decryption (AES-protected stream key + 256-byte keystream).
- Kugou Music `.kgm` / `.kgma` / `.vpr` decryption for encryption versions 1–4:
  T2, T3, and public-key table schemes, with VPR post-mask.
- Kuwo Music `.kwm` decryption for magic-header key files and the legacy recovered-key layout.
- Bundled Kugou public-key asset (Brotli-compressed) and support for multi-dot names such as `.kgm.flac` / `.vpr.flac`.
- Tests for NCM, KGM/KGMA/VPR, and KWM fixtures; GitHub-ready READMEs, CI, release workflow, issue template, security and contributing notes.

### Known limitations

- Kugou KGG / encryption version 5 requires the Kugou client key database and is not decrypted offline.
- QQ Music musicex key retrieval remains Windows-only.

## [1.0.0] - 2026-12-18

### Added

- DeepSeek Harness bundle with a sidebar **Audio converter** page and the
  `convert_encrypted_audio` agent tool.
- QQ Music musicex/QMC2 (`.mflac`, `.mgg`, `.mmp4`), legacy QTag / QMC2-v1,
  and QMC1 (`.qmc*`) decryption.
- Output formats: MP3, FLAC, WAV, M4A, OGG, and decrypt-only original codec.
- Automatic ekey retrieval on Windows by scanning a logged-in QQ Music client
  and calling QQ Music's `GetEVkey` API, with optional `DSH_QQMUSIC_EKEY`
  fallback.
- Full FFmpeg decode verification, atomic output writes, no-overwrite naming,
  in-page preview with Range support, and cancellation.
- Portable tests, CI, release packaging with bundled FFmpeg, bilingual README,
  and security notes.
