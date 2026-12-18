# Third-party notices

## FFmpeg (bundled Windows binary)

- File: `bin/ffmpeg.exe` (not committed to git; included in release archives)
- Version: `6.1.1-essentials_build-www.gyan.dev` (`ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023 the FFmpeg developers`)
- Project: https://ffmpeg.org/
- Build provider: https://www.gyan.dev/ffmpeg/builds/
- Binary distributor: `ffmpeg-static@5.3.0` (https://github.com/eugeneware/ffmpeg-static), which installs the `b6.1.1` release binary. `scripts/fetch-ffmpeg.ps1` and the release workflow use this package.
- License: GNU GPL v3 or later (the build reports `--enable-gpl`; ffmpeg-static declares `GPL-3.0-or-later`). See `bin/FFmpeg-LICENSE.txt` for the full license text.
- Corresponding source: https://ffmpeg.org/download.html, https://www.gyan.dev/ffmpeg/builds/#sources, and https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1

The binary is redistributed unmodified as a standalone executable.

## Encrypted music format research and data

The implementation in `lib/` is a JavaScript reimplementation from public
format documentation and community research. No third-party project is bundled
as an executable library. References and licences:

- **QQ Music QMC/QMC2**: `QMUnlock` (MIT, https://github.com/mary20050520/qmunlock) and `qmc-decoder` (GPL-3.0, https://github.com/ownlight6/qmc-decoder).
- **NetEase Cloud Music NCM**: `taurusxin/ncmdump` (MIT, https://github.com/taurusxin/ncmdump) and the `unlock-music` community format notes.
- **Kugou KGM/KGMA/VPR**: `HRuiCcc/music-geshizhuanhuan` (MIT, https://github.com/HRuiCcc/music-geshizhuanhuan), `MusicDecrypto` (LGPL-2.1, https://github.com/davidxuang/MusicDecrypto) for the T2/T3 scheme reference, and `OpenConverter` (MIT, https://github.com/nowa277/OpenConverter) for VPR mask validation.
- **Kuwo KWM**: `unlock-music` (MIT, https://github.com/unlock-music) and `HRuiCcc/music-geshizhuanhuan` (MIT) for the header-key and legacy recovered-key layouts.
- **NetEase UC, Xiami XM, Ximalaya X2M/X3M**: `GorhamChan/libparakeet` (MIT, https://github.com/GorhamChan/libparakeet) for the format descriptions and reference algorithms; Ximalaya scramble-table generation and content keys also referenced `AcidYoghurt/unlock-music` (MIT).
- **Migu MG3D**: `GorhamChan/libparakeet` (MIT) for the keyless frequency-analysis algorithm and reference fixtures.
- **JOOX OFL_EN**: `joox-crypto` (MIT, archived in `showhwa/UnlockMusicProject_Archive`, `tmp/joox-crypto`) and `GorhamChan/libparakeet` (MIT) for the V4 AES/PBKDF2 calculation.
- **Test fixtures**: `test/fixtures/test.mg3d` and `test/fixtures/test.xm` are copied from `GorhamChan/libparakeet` (MIT) for regression tests. They are not included in the release archive.
- **Kugou public key table**: `lib/assets/kugou_key.bin.br` is a Brotli-compressed conversion of `assets/kugou_key.xz` from `HRuiCcc/music-geshizhuanhuan` (MIT; public data originating from the `unlock-music` / `um-crypto` community projects). Copyright (c) 2026 music-geshizhuanhuan contributors. The MIT licence text is below.

### MIT licence for the HRuiCcc public key data

Copyright (c) 2026 music-geshizhuanhuan contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
