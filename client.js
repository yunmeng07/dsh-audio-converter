(() => {
  const MODULE_URL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  window.__ModuleLoader__.load({
  id: 'dsh-audio-converter',
  factory(require) {
    const React = require('react');
    const { useState, useRef, useEffect } = React;
    const h = React.createElement;
    const NS = 'plugin.audio-converter';

    const zh = {
      panelLabel: '音频转换',
      title: '音频格式转换',
      description: '把 QQ 音乐、网易云音乐、酷狗音乐、酷我音乐、虾米音乐、喜马拉雅、咪咕音乐和 JOOX 的加密音频解密并转换为可播放的音频文件，也支持普通音频在 MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA、AIFF、APE、WavPack 等常见格式之间相互转换。只有 QQ 音乐 musicex 格式需要 Windows 上已登录的 QQ 音乐客户端并请求官方 ekey；JOOX .ofl_en 需要安装 UUID；音频文件不会上传。',
      inputLabel: '文件或文件夹路径（批量转换选文件夹）',
      inputPlaceholder: '例如 D:\\qq音乐\\VipSongsDownload\\歌曲.mflac',
      inputHint: '粘贴本机完整路径（Windows“复制文件地址”带出的引号可以直接保留）。文件夹会处理受支持的加密文件和普通音频（MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA、AIFF、APE、WavPack）；已经是目标格式的普通音频会直接复制进输出目录，不会重复编码。加密后缀包括 .mflac、.mgg、.mmp4、.qmc*、.tkm、.ncm、.uc、.kwm、.kgm、.kgma、.vpr、.xm、.x2m、.x3m、.mg3d、.ofl_en。输出不会覆盖原文件或已有文件；QQ 音乐 musicex 需要时自动启动客户端。',
      formatLabel: '输出格式',
      'format.mp3': 'MP3（车载兼容最佳）',
      'format.flac': 'FLAC（无损）',
      'format.wav': 'WAV（无损 PCM）',
      'format.m4a': 'M4A（AAC）',
      'format.aac': 'AAC（ADTS）',
      'format.ogg': 'OGG（Vorbis）',
      'format.opus': 'Opus（高压缩）',
      'format.wma': 'WMA（Windows Media）',
      'format.original': '原始格式（不转码）',
      formatHint: 'MP3 默认 44.1 kHz 立体声 CBR，适合老车机；M4A、AAC、OGG、Opus、WMA 等有损格式可调码率；“原始格式”不重新编码：加密文件只解密，普通音频原样复制或原地复用。',
      bitrateLabel: '码率',
      'bitrate.320': '320 kbps（推荐）',
      'bitrate.256': '256 kbps',
      'bitrate.192': '192 kbps',
      'bitrate.128': '128 kbps',
      losslessRate: '无损格式不使用码率选项',
      outputDirLabel: '输出文件夹（可选）',
      outputDirPlaceholder: '留空则输出到源文件旁边',
      jooxUuidLabel: 'JOOX 安装 UUID（仅 .ofl_en 需要）',
      jooxUuidPlaceholder: '32 位 JOOX UUID，其他格式留空',
      jooxUuidHint: '仅转换 JOOX .ofl_en 时填写；也可以设置环境变量 DSH_JOOX_UUID 或插件配置 jooxUuid。',
      convertButton: '开始转换',
      converting: '转换中…',
      cancelButton: '取消',
      convertingHint: '正在逐个解密并转码，完成后会自动完整解码校验。首次处理 QQ 音乐 musicex 文件时可能需要等待 QQ 音乐启动；批量转换可随时取消。',
      resultsTitle: '转换结果',
      statusDone: '转换完成',
      statusFailed: '转换失败',
      resultOk: '校验通过',
      resultFailed: '失败',
      tryListen: '试听（来自本机输出文件）',
      audioPreviewLabel: '试听转换结果',
      errorInputRequired: '请先填写文件或文件夹路径。',
      errorNetwork: '转换请求失败：',
      errorCancelled: '已取消转换；已经完成的文件会保留在输出目录。',
    };

    const en = {
      panelLabel: 'Audio converter',
      title: 'Audio format converter',
      description: 'Decrypt encrypted audio from QQ Music, NetEase Cloud Music, Kugou Music, Kuwo Music, Xiami, Ximalaya, Migu Music, and JOOX and convert it into playable files. Ordinary audio can also be converted between MP3, FLAC, WAV, M4A, AAC, OGG, Opus, WMA, AIFF, APE, and WavPack. Only QQ Music musicex needs a logged-in Windows QQ Music client to request an ekey; JOOX .ofl_en needs its install UUID; audio files are never uploaded.',
      inputLabel: 'File or folder path (use a folder for batch conversion)',
      inputPlaceholder: 'e.g. D:\\qqmusic\\VipSongsDownload\\song.mflac',
      inputHint: 'Paste a full local path (quotes copied with “Copy as path” in Windows Explorer are fine). Folders process supported encrypted files and ordinary audio files (MP3, FLAC, WAV, M4A, AAC, OGG, Opus, WMA, AIFF, APE, WavPack); ordinary audio already in the target format is copied into the output folder without re-encoding. Encrypted extensions include .mflac, .mgg, .mmp4, .qmc*, .tkm, .ncm, .uc, .kwm, .kgm, .kgma, .vpr, .xm, .x2m, .x3m, .mg3d, .ofl_en. Outputs never overwrite sources or existing files. QQ Music starts automatically when a musicex file needs it.',
      formatLabel: 'Output format',
      'format.mp3': 'MP3 (best car compatibility)',
      'format.flac': 'FLAC (lossless)',
      'format.wav': 'WAV (lossless PCM)',
      'format.m4a': 'M4A (AAC)',
      'format.aac': 'AAC (ADTS)',
      'format.ogg': 'OGG (Vorbis)',
      'format.opus': 'Opus (high compression)',
      'format.wma': 'WMA (Windows Media)',
      'format.original': 'Original format (no transcoding)',
      formatHint: 'MP3 uses 44.1 kHz stereo CBR for older car stereos; M4A, AAC, OGG, Opus, and WMA are lossy formats with a bitrate option; “Original format” re-encodes nothing: encrypted files are decrypted and ordinary files are copied or reused unchanged.',
      bitrateLabel: 'Bitrate',
      'bitrate.320': '320 kbps (recommended)',
      'bitrate.256': '256 kbps',
      'bitrate.192': '192 kbps',
      'bitrate.128': '128 kbps',
      losslessRate: 'Lossless formats ignore bitrate',
      outputDirLabel: 'Output folder (optional)',
      outputDirPlaceholder: 'Leave empty to write beside each source file',
      jooxUuidLabel: 'JOOX install UUID (.ofl_en only)',
      jooxUuidPlaceholder: '32-character JOOX UUID; leave empty for other formats',
      jooxUuidHint: 'Only needed for JOOX .ofl_en files. Also supported via DSH_JOOX_UUID or plugin config jooxUuid.',
      convertButton: 'Convert',
      converting: 'Converting…',
      cancelButton: 'Cancel',
      convertingHint: 'Decrypting and transcoding file by file, then fully decoding each result to verify it plays. The first QQ Music musicex file may wait for QQ Music to start; a batch can be cancelled at any time.',
      resultsTitle: 'Results',
      statusDone: 'Conversion finished',
      statusFailed: 'Conversion failed',
      resultOk: 'Verified',
      resultFailed: 'Failed',
      tryListen: 'Preview (local output file)',
      audioPreviewLabel: 'Preview converted audio',
      errorInputRequired: 'Enter a file or folder path first.',
      errorNetwork: 'Conversion request failed: ',
      errorCancelled: 'Conversion cancelled; files that already finished remain in the output folder.',
    };

    const css = `
.dac-page { height: 100%; overflow: auto; box-sizing: border-box; color: var(--dsw-alias-label-primary); font-family: inherit; }
.dac-wrap { max-width: 760px; margin: 0 auto; padding: 28px 24px 48px; display: flex; flex-direction: column; gap: 18px; box-sizing: border-box; }
.dac-header { display: flex; flex-direction: column; gap: 6px; }
.dac-title { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: .01em; }
.dac-desc { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13.5px; line-height: 1.65; }
.dac-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); padding: 18px; display: flex; flex-direction: column; gap: 14px; box-sizing: border-box; }
.dac-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dac-label { font-size: 12.5px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dac-input, .dac-select { box-sizing: border-box; width: 100%; height: 36px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.dac-input:hover, .dac-select:hover { border-color: var(--dsw-alias-label-secondary); }
.dac-input:focus-visible, .dac-select:focus-visible, .dac-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 2px; }
.dac-input:disabled, .dac-select:disabled { opacity: .55; cursor: not-allowed; }
.dac-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
.dac-row > .dac-field { flex: 1 1 220px; }
.dac-hint { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.dac-warning { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-primary); border-left: 2px solid var(--dsw-alias-label-primary); padding-left: 8px; }
.dac-actions { display: flex; align-items: center; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
.dac-button { appearance: none; border: 1px solid transparent; border-radius: 8px; min-height: 36px; padding: 0 18px; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.dac-button:hover:not(:disabled) { opacity: .86; }
.dac-button:disabled { opacity: .45; cursor: not-allowed; }
.dac-button-secondary { background: transparent; color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l1); font-weight: 500; }
.dac-error { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 10px 12px; font-size: 13px; line-height: 1.55; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.dac-status { font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dac-results { display: flex; flex-direction: column; gap: 10px; }
.dac-results-title { margin: 0; font-size: 13px; font-weight: 600; }
.dac-result { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dac-result.is-failed { background: var(--dsw-alias-bg-layer-2); }
.dac-result-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dac-badge { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.dac-result-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.dac-result-path { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.dac-result-meta { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dac-audio { width: 100%; height: 36px; display: block; margin-top: 2px; }
@media (max-width: 600px) {
  .dac-wrap { padding: 20px 14px 36px; }
  .dac-actions { justify-content: stretch; }
  .dac-button { width: 100%; }
}
`;

    function apiUrl(relativePath) {
      try {
        const page = new URL(window.location.href);
        let base = new URL(document.baseURI || `${page.origin}/`, page);
        if (MODULE_URL) {
          const moduleUrl = new URL(MODULE_URL, page);
          const marker = moduleUrl.pathname.indexOf('/plugins/');
          if (moduleUrl.origin === page.origin && marker >= 0) {
            base = new URL(moduleUrl.pathname.slice(0, marker + 1), page);
          }
        }
        if (!base.pathname.endsWith('/')) base.pathname += '/';
        base.search = '';
        base.hash = '';
        return new URL(String(relativePath).replace(/^\/+/, ''), base).href;
      } catch {
        return relativePath;
      }
    }

    function normalizeInputPath(value) {
      let text = String(value || '').trim();
      if (text.length >= 2) {
        const first = text[0];
        const last = text[text.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
          text = text.slice(1, -1).trim();
        }
      }
      return text;
    }

    function basename(filePath) {
      const parts = String(filePath || '').split(/[\\/]/);
      return parts[parts.length - 1] || String(filePath || '');
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return '';
      return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    }

    function formatDuration(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0) return '';
      const total = Math.round(seconds);
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }

    function resultMeta(result) {
      const parts = [];
      if (result.format) {
        const upper = result.format.toUpperCase();
        parts.push(result.format === 'original' && result.sourceFormat
          ? `${result.sourceFormat.toUpperCase()}`
          : (result.bitrateKbps ? `${upper} ${result.bitrateKbps} kbps` : upper));
      }
      const duration = formatDuration(result.durationSec);
      if (duration) parts.push(duration);
      const size = formatBytes(result.sizeBytes);
      if (size) parts.push(size);
      return parts.join(' · ');
    }

    function AudioIcon({ size = 18 } = {}) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 36 36', fill: 'none',
        'aria-hidden': true, focusable: 'false', style: { display: 'block' },
      },
      h('path', { d: 'M7.66 14.24A11 11 0 0 1 28.34 14.24', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
      h('path', { d: 'M24.2 10.7 28.9 14.2 24.7 18', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M28.34 21.76A11 11 0 0 1 7.66 21.76', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
      h('path', { d: 'M11.8 18 7.1 21.8 11.3 25.6', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M15.5 12.8 24 18 15.5 23.2Z', fill: 'currentColor' }));
    }

    function AudioConverterPage({ t }) {
      const [input, setInput] = useState('');
      const [format, setFormat] = useState('mp3');
      const [bitrate, setBitrate] = useState('320');
      const [outputDir, setOutputDir] = useState('');
      const [jooxUuid, setJooxUuid] = useState('');
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [results, setResults] = useState([]);
      const abortRef = useRef(null);
      useEffect(() => () => {
        if (abortRef.current) abortRef.current.abort();
      }, []);
      const lossy = ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma'].includes(format);
      const normalizedInput = normalizeInputPath(input);

      function handleCancel() {
        if (abortRef.current) abortRef.current.abort();
      }

      async function handleConvert(event) {
        event.preventDefault();
        if (busy) return;
        const wanted = normalizeInputPath(input);
        if (!wanted) {
          setError(t('errorInputRequired'));
          return;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        setBusy(true);
        setError('');
        setResults([]);
        try {
          const body = {
            input: wanted,
            output_format: format,
          };
          if (lossy) body.bitrate_kbps = Number(bitrate);
          if (outputDir.trim()) body.output_dir = normalizeInputPath(outputDir);
          if (jooxUuid.trim()) body.joox_uuid = normalizeInputPath(jooxUuid);
          let response;
          try {
            response = await fetch(apiUrl('/audio-converter/convert'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-DSH-Audio-Converter': '1',
              },
              body: JSON.stringify(body),
              signal: controller.signal,
            });
          } catch (networkError) {
            if (networkError && networkError.name === 'AbortError') throw networkError;
            throw new Error(t('errorNetwork') + (networkError && networkError.message ? networkError.message : String(networkError)));
          }
          const text = await response.text().catch(() => '');
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            throw new Error(text || `HTTP ${response.status}`);
          }
          if (data && Array.isArray(data.results)) setResults(data.results);
          if (!response.ok || !data || (!data.ok && !data.partial)) {
            throw new Error((data && data.error) || `HTTP ${response.status}`);
          }
        } catch (conversionError) {
          if (conversionError && conversionError.name === 'AbortError') setError(t('errorCancelled'));
          else setError(conversionError && conversionError.message ? conversionError.message : String(conversionError));
        } finally {
          if (abortRef.current === controller) abortRef.current = null;
          setBusy(false);
        }
      }

      const formatOptions = ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'original'].map((value) =>
        h('option', { key: value, value }, t(`format.${value}`)));
      const bitrateOptions = ['320', '256', '192', '128'].map((value) =>
        h('option', { key: value, value }, t(`bitrate.${value}`)));

      const resultNodes = results.map((result, index) => {
        const ok = Boolean(result.ok);
        return h('div', { key: `${result.output || result.input}-${index}`, className: `dac-result${ok ? '' : ' is-failed'}` },
          h('div', { className: 'dac-result-head' },
            h('span', { className: 'dac-badge' }, ok ? t('resultOk') : t('resultFailed')),
            h('span', { className: 'dac-result-name' }, basename(ok ? result.output : result.input))),
          h('div', { className: 'dac-result-path' }, ok ? result.output : result.input),
          ok ? h('div', { className: 'dac-result-meta' }, resultMeta(result)) : null,
          !ok ? h('div', { className: 'dac-result-meta' }, result.error) : null,
          ok && result.playId ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('div', { className: 'dac-result-meta' }, t('tryListen')),
            h('audio', {
              className: 'dac-audio',
              controls: true,
              preload: 'metadata',
              'aria-label': `${t('audioPreviewLabel')}: ${basename(result.output)}`,
              src: apiUrl(`/audio-converter/play?id=${encodeURIComponent(result.playId)}`),
            })) : null);
      });
      const successCount = results.filter((result) => result.ok).length;
      const summaryLabel = successCount === 0 ? t('statusFailed') : t('statusDone');
      const formatDescribedBy = 'dac-format-hint';

      return h('div', { className: 'dac-page' },
        h('style', null, css),
        h('div', { className: 'dac-wrap' },
          h('div', { className: 'dac-header' },
            h('h1', { className: 'dac-title' }, t('title')),
            h('p', { className: 'dac-desc' }, t('description'))),
          h('form', { className: 'dac-card', onSubmit: handleConvert, noValidate: true, 'aria-busy': busy ? 'true' : 'false' },
            h('div', { className: 'dac-field' },
              h('label', { className: 'dac-label', htmlFor: 'dac-input-path' }, t('inputLabel')),
              h('input', {
                id: 'dac-input-path', className: 'dac-input', type: 'text', value: input,
                onChange: (event) => setInput(event.target.value),
                placeholder: t('inputPlaceholder'), disabled: busy,
                spellCheck: false, autoComplete: 'off', 'aria-describedby': 'dac-input-hint',
              }),
              h('div', { className: 'dac-hint', id: 'dac-input-hint' }, t('inputHint'))),
            h('div', { className: 'dac-row' },
              h('div', { className: 'dac-field' },
                h('label', { className: 'dac-label', htmlFor: 'dac-format' }, t('formatLabel')),
                h('select', {
                  id: 'dac-format', className: 'dac-select', value: format,
                  onChange: (event) => setFormat(event.target.value), disabled: busy,
                  'aria-describedby': formatDescribedBy,
                }, formatOptions),
                h('div', { className: 'dac-hint', id: 'dac-format-hint' }, t('formatHint'))),
              h('div', { className: 'dac-field' },
                h('label', { className: 'dac-label', htmlFor: 'dac-bitrate' }, t('bitrateLabel')),
                h('select', {
                  id: 'dac-bitrate', className: 'dac-select', value: bitrate,
                  onChange: (event) => setBitrate(event.target.value),
                  disabled: busy || !lossy,
                  'aria-describedby': lossy ? undefined : 'dac-lossless-hint',
                }, bitrateOptions),
                lossy ? null : h('div', { className: 'dac-hint', id: 'dac-lossless-hint' }, t('losslessRate')))),
            h('div', { className: 'dac-field' },
              h('label', { className: 'dac-label', htmlFor: 'dac-output-dir' }, t('outputDirLabel')),
              h('input', {
                id: 'dac-output-dir', className: 'dac-input', type: 'text', value: outputDir,
                onChange: (event) => setOutputDir(event.target.value),
                placeholder: t('outputDirPlaceholder'), disabled: busy,
                spellCheck: false, autoComplete: 'off',
              })),
            h('div', { className: 'dac-field' },
              h('label', { className: 'dac-label', htmlFor: 'dac-joox-uuid' }, t('jooxUuidLabel')),
              h('input', {
                id: 'dac-joox-uuid', className: 'dac-input', type: 'text', value: jooxUuid,
                onChange: (event) => setJooxUuid(event.target.value),
                placeholder: t('jooxUuidPlaceholder'), disabled: busy,
                spellCheck: false, autoComplete: 'off', 'aria-describedby': 'dac-joox-hint',
              }),
              h('div', { className: 'dac-hint', id: 'dac-joox-hint' }, t('jooxUuidHint'))),
            h('div', { className: 'dac-actions' },
              busy ? h('button', {
                type: 'button', className: 'dac-button dac-button-secondary', onClick: handleCancel,
              }, t('cancelButton')) : null,
              h('button', {
                type: 'submit', className: 'dac-button', disabled: busy || !normalizedInput,
              }, busy ? t('converting') : t('convertButton')))),
          error ? h('div', { className: 'dac-error', role: 'alert' }, error) : null,
          busy ? h('div', { className: 'dac-status', role: 'status' }, t('convertingHint')) : null,
          results.length > 0 ? h('div', { className: 'dac-status', role: 'status', 'aria-live': 'polite' },
            `${summaryLabel} (${successCount}/${results.length})`) : null,
          results.length > 0 ? h('div', { className: 'dac-results' },
            h('h2', { className: 'dac-results-title' }, t('resultsTitle')),
            ...resultNodes) : null));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'audio-converter locale');
      const t = ctx.locale.bind(NS);
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'audio-converter',
        order: 35,
        label: t('panelLabel'),
      }, AudioIcon));
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'audio-converter',
        inject: () => ({ t }),
      }, AudioConverterPage));
    }

    return { inject: ['slots', 'locale'], apply };
  },
  });
})();
