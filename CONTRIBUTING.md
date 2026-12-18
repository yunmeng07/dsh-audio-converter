# Contributing

Thanks for helping improve `dsh-audio-converter`.

## Requirements

- Node.js 18 or newer (Node 20 is used in CI).
- DeepSeek Harness 0.2.2-rc.5 was used for verification. The plugin is a plain
  ESM bundle with no runtime npm dependencies.
- Windows is required only for the automatic QQ Music ekey flow. Linux/macOS
  can run the unit tests and conversions that do not need ekey retrieval.

## Local setup

```powershell
git clone <your-fork-url>
cd dsh-audio-converter
npm run fetch:ffmpeg   # downloads bin/ffmpeg.exe via ffmpeg-static; skip if FFmpeg is on PATH
npm test               # node --test
```

`bin/ffmpeg.exe` is intentionally ignored by git. Release archives include it;
from a checkout either run the fetch script or install FFmpeg yourself.

For the installed plugin, use DSH's **Plugins → Add plugin** and select this
checkout directory. Do not hand-edit the profile's `package.json` or
`cordis.patch.yml`; the plugin manager owns those files.

## Test coverage

`npm test` runs:

- `test/qmc.test.mjs`: QMC1/QMC2 primitives, key derivation, and footer
  classification.
- `test/formats.test.mjs`: NCM, KGM/KGMA/VPR (T2/T3/public-key schemes), and
  KWM (header-key/legacy recovered-key) decryption tests.
- `test/authst.test.mjs`: authst candidate parsing/deduplication, ensuring all
  scanned QQ Music tokens are retained and the longest candidates are tried
  first.
- `test/extra-formats.test.mjs`: NetEase UC, Xiami XM, Ximalaya X2M/X3M, Migu
  MG3D, and JOOX OFL_EN decryption, including reference fixtures.
- `test/client.test.mjs`: client module registration, locale keys, and a
  no-DOM render of the converter page.
- `test/integration.test.mjs`: FFmpeg conversion, QMC1 fixture, agent tool
  validation, and HTTP convert/preview routes (skipped when FFmpeg is absent).
- `test/pipeline-formats.test.mjs`: NCM/KGM/VPR/KWM and added-format fixtures
  through the full `runConversion` pipeline, plus ordinary-audio folder batches
  and copy behavior (skipped when FFmpeg is absent).

Automated tests do not sign in to QQ Music, do not include real platform audio,
and do not include private ekeys. If you change the musicex key flow, test it
locally with a logged-in QQ Music client and a file you are allowed to use;
report only the pass/fail result and never paste `authst`, ekey, or full memory
output. To validate a new platform variant, add a synthetic fixture that follows
the documented format or test locally with a file you are allowed to process.

## Code style

- ESM, 2-space indentation, single quotes, semicolons.
- Keep the runtime dependency-free. Use Node built-ins and the bundled FFmpeg.
- Any new network request or credential use must be documented in
  `SECURITY.md` and the READMEs.
- Add tests for new parsers and conversion paths. Avoid absolute paths and
  personal file names in tests.

## Release process

1. Update `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Commit and create a tag such as `v1.0.1`.
3. Push the tag. `.github/workflows/release.yml` fetches FFmpeg, runs tests,
   builds `dist/dsh-audio-converter-<tag>.zip`, and creates a GitHub Release
   with the archive attached.
