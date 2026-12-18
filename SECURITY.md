# Security and privacy

## Reporting a vulnerability

Please use the repository's GitHub **Security → Report a vulnerability** (private
vulnerability reporting) or open a private security advisory. Do not include
QQ Music login tokens, `authst` values, ekeys, cookies, QQ numbers, or full
process memory dumps in a public issue.

## Data flow

- The plugin runs locally inside DeepSeek Harness. It does not include
  telemetry, analytics, or a remote update service.
- Audio files stay on the local machine and are converted with the bundled or
  user-configured FFmpeg. No audio is uploaded.
- For musicex / QMC2 files (`.mflac`, `.mgg`, `.mmp4`), the plugin reads the
  current QQ Music login token (`authst`) from the memory of a locally running
  Windows QQ Music process. The token is kept in memory only and is not written
  to disk or included in UI/tool output.
- To obtain a file's ekey, the plugin sends the current login token, account
  `uin`, song MID, and resource filename to Tencent's official QQ Music API at
  `u.y.qq.com`. This is the same class of request the QQ Music client makes.
  The response ekey is used in memory and is not persisted. Only QQ Music
  musicex files use this network request; NCM/UC, KGM/KGMA/VPR, KWM, XM,
  X2M/X3M, MG3D, JOOX, and QQ Music formats with embedded keys are decrypted
  entirely offline.
- The JOOX install UUID is used locally to derive an AES key. It is never sent
  to a server by this plugin and is not written to plugin logs.
- Users can bypass automatic memory scanning by setting `DSH_QQMUSIC_EKEY` to a
  matching ekey for the file or by using files with embedded keys
  (QTag/QMC2-v1/QMC1).
- Login credentials and ekeys must never be attached to issues, logs, or demo
  repositories.

## Local HTTP routes

The plugin registers two routes on the DSH web server:

| Route | Purpose | Protection |
|---|---|---|
| `POST /audio-converter/convert` | Run a conversion for a local path | Requires `X-DSH-Audio-Converter: 1` and `application/json`; rejects cross-origin requests; request body is bounded; runs the same validation as the agent tool |
| `GET/HEAD /audio-converter/play?id=<random>` | Stream a previously converted output for preview | Random 96-bit ID; only files produced by this plugin process are mapped; bounded registry; no arbitrary paths |

These routes are served by DSH's web server. DSH binds to loopback by default;
if you expose the web server to a network, put it behind an authenticated
reverse proxy and do not expose it to untrusted users.

## File handling

- Outputs are written to a temporary directory inside the target folder, fully
  decoded for verification, then renamed to a non-existing name. Source files
  and existing files are not overwritten.
- Folder inputs pick supported encrypted extensions (QQ Music, NetEase
  NCM/UC, Kugou KGM/KGMA/VPR, Kuwo KWM, Xiami XM, Ximalaya X2M/X3M, Migu MG3D,
  JOOX OFL_EN) and supported ordinary audio files, and are capped at 200 files
  per call. Nested output folders are excluded from later scans. Paths supplied
  by the user are used as local filesystem paths; do not run the plugin with a
  path you do not intend to process.
- The bundled FFmpeg is an external GPL executable, invoked with an argument
  array (not through a shell). Its license is in `bin/FFmpeg-LICENSE.txt`.

## Supported versions

Security fixes target the latest released version of this plugin (currently
1.3.x).
