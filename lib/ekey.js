import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AbortError, runProcess, sleep } from './process.js';

const SCANNER_SCRIPT = fileURLToPath(new URL('../scripts/read-authst.ps1', import.meta.url));
const API_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const AUTH_CACHE_MS = 10 * 60 * 1000;
let authCache = { value: '', at: 0 };
let candidateCache = { value: [], at: 0 };

/**
 * Parse all authst candidates printed by the scanner. QQ Music can keep an
 * old or unrelated authst-looking value in memory before the live one, so the
 * Node side keeps every candidate and tries them against the official API.
 * Longer candidates come first; the working one is cached after a successful
 * ekey response.
 */
export function normalizeAuthstCandidates(text) {
  const tokens = [];
  const seen = new Set();
  for (const line of String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const token = line.trim();
    if (token.length > 20 && /^[A-Za-z0-9+/=_-]+$/.test(token) && !seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  tokens.sort((a, b) => b.length - a.length);
  return tokens;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function powershellPath() {
  const root = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const full = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

function findQQMusicExecutable(config) {
  const candidates = [];
  if (config?.qqmusicPath && String(config.qqmusicPath).trim()) {
    candidates.push(path.resolve(String(config.qqmusicPath).trim()));
  }
  if (process.env.QQMUSIC_PATH) candidates.push(path.resolve(process.env.QQMUSIC_PATH));
  if (process.env['ProgramFiles(x86)']) {
    candidates.push(path.join(process.env['ProgramFiles(x86)'], 'Tencent', 'QQMusic', 'QQMusic.exe'));
  }
  if (process.env.ProgramFiles) {
    candidates.push(path.join(process.env.ProgramFiles, 'Tencent', 'QQMusic', 'QQMusic.exe'));
  }
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'QQMusic', 'QQMusic.exe'));
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch { /* try next */ }
  }
  return null;
}

async function scanAuthstCandidates(signal) {
  if (process.platform !== 'win32') {
    throw new Error('自动读取 QQ 音乐登录状态只支持 Windows。');
  }
  const result = await runProcess(powershellPath(), [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCANNER_SCRIPT,
  ], { signal, timeoutMs: 60000 });
  if (result.code === 0) {
    const tokens = normalizeAuthstCandidates(result.stdout.toString('utf8'));
    if (tokens.length) return tokens;
    throw new Error('读取 QQ 音乐登录状态时得到意外结果，请重试。');
  }
  if (result.code === 2) return [];
  const detail = result.stderr.toString('utf8').trim();
  if (result.code === 4) {
    throw new Error(`无法读取 QQ 音乐进程内存（权限不足）。请让 QQ 音乐和 DSH 使用相同的权限级别运行。${detail ? `（${detail}）` : ''}`);
  }
  throw new Error(`读取 QQ 音乐登录状态失败${detail ? `：${detail.slice(-400)}` : ''}`);
}

async function isQQMusicRunning(signal) {
  try {
    const result = await runProcess('tasklist.exe', ['/FO', 'CSV', '/NH'], { signal, timeoutMs: 15000 });
    if (result.code !== 0) return false;
    return /"qqmusic[^"]*\.exe"/i.test(result.stdout.toString('utf8'));
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return false;
  }
}

function launchQQMusic(executable) {
  let spawnError = null;
  const child = spawn(executable, [], {
    cwd: path.dirname(executable),
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.on('error', (error) => { spawnError = error; });
  child.unref();
  return () => spawnError;
}

/** Get all QQ Music login token candidates, optionally starting the client. */
export async function getAuthstCandidates(config = {}, signal) {
  if (candidateCache.value.length && Date.now() - candidateCache.at < AUTH_CACHE_MS) return candidateCache.value;
  if (process.platform !== 'win32') {
    throw new Error('自动获取 ekey 需要 Windows 上已登录的 QQ 音乐客户端；也可以通过环境变量 DSH_QQMUSIC_EKEY 提供 ekey。');
  }
  let tokens = await scanAuthstCandidates(signal);
  if (!tokens.length) {
    let running = await isQQMusicRunning(signal);
    let launched = false;
    let launchError = null;
    if (!running && config.autoStartQQMusic !== false) {
      const executable = findQQMusicExecutable(config);
      if (!executable) {
        throw new Error('QQ 音乐没有运行，也没有找到 QQMusic.exe。请先启动并登录 QQ 音乐，或在插件配置中设置 qqmusicPath。');
      }
      const getLaunchError = launchQQMusic(executable);
      running = true;
      launched = true;
      launchError = getLaunchError;
      await sleep(3500, signal);
      if (launchError()) {
        throw new Error(`无法启动 QQ 音乐（${executable}）：${launchError().message}`);
      }
    }
    if (!running) {
      throw new Error('QQ 音乐没有运行。请先启动并登录 QQ 音乐，然后重试。');
    }
    const configuredWait = clampNumber(config.authWaitMs, 1500, 120000, 30000);
    const waitMs = launched ? configuredWait : Math.min(configuredWait, 10000);
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      tokens = await scanAuthstCandidates(signal);
      if (tokens.length) break;
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(2500, remaining), signal);
    }
  }
  if (!tokens.length) {
    throw new Error('未能读取 QQ 音乐登录状态。请确认 QQ 音乐已登录（刚启动时请稍等片刻）并保持运行，然后重试。');
  }
  candidateCache = { value: tokens, at: Date.now() };
  return tokens;
}

/**
 * Compatibility helper returning one candidate. ekey fetching uses the full
 * candidate list and validates it against the API.
 */
export async function getAuthst(config = {}, signal) {
  if (authCache.value && Date.now() - authCache.at < AUTH_CACHE_MS) return authCache.value;
  const tokens = await getAuthstCandidates(config, signal);
  return tokens[0];
}

function readUin() {
  const appdata = process.env.APPDATA;
  if (!appdata) throw new Error('找不到 APPDATA 环境变量。');
  const configPath = path.join(appdata, 'Tencent', 'QQMusic', 'QQMusicServiceConfig.ini');
  let text;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch {
    throw new Error('未找到 QQ 音乐登录配置。请先启动并登录 QQ 音乐桌面客户端。');
  }
  const match = text.match(/^\s*Uin\s*=\s*(\d+)\s*$/m);
  if (!match) throw new Error('QQ 音乐登录配置中没有 Uin。请先登录 QQ 音乐桌面客户端。');
  return match[1];
}

async function postJson(payload, signal, timeoutMs = 30000) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new AbortError();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'QQMusic/20 QMUnlock',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let json = null;
    try {
      json = await response.json();
    } catch {
      throw new Error(`QQ 音乐接口返回了无法解析的响应（HTTP ${response.status}）`);
    }
    return { status: response.status, ok: response.ok, json };
  } catch (error) {
    if (signal?.aborted) throw new AbortError();
    if (timedOut) throw new Error('请求 QQ 音乐接口超时');
    throw error;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Ask QQ Music's API for the per-file ekey.
 * Automatic retrieval requires a logged-in Windows QQ Music client. An ekey
 * can also be supplied through DSH_QQMUSIC_EKEY for troubleshooting.
 */
export async function fetchEkey({ mid, filename, config = {}, signal }) {
  if (process.env.DSH_QQMUSIC_EKEY && process.env.DSH_QQMUSIC_EKEY.trim()) {
    return process.env.DSH_QQMUSIC_EKEY.trim();
  }
  if (process.platform !== 'win32') {
    throw new Error('自动获取 ekey 需要 Windows 上已登录的 QQ 音乐客户端；也可以通过环境变量 DSH_QQMUSIC_EKEY 提供 ekey。');
  }
  if (!mid || !filename) throw new Error('文件缺少歌曲 MID 或资源文件名，无法获取 ekey。');
  const uin = readUin();
  const platform = '27';
  const candidates = [];
  const seen = new Set();
  const addCandidate = (token) => {
    if (token && !seen.has(token)) {
      seen.add(token);
      candidates.push(token);
    }
  };
  if (authCache.value && Date.now() - authCache.at < AUTH_CACHE_MS) addCandidate(authCache.value);
  const scanned = await getAuthstCandidates(config, signal);
  for (const token of scanned) addCandidate(token);

  let lastDiagnostic = '';
  for (const authst of candidates) {
    for (const loginType of ['3', '1']) {
      const payload = {
        comm: { authst, ct: '19', cv: '1859', uin, tmeLoginType: loginType },
        req_1: {
          module: 'music.vkey.GetEVkey',
          method: 'CgiGetEVkey',
          param: {
            filename: [filename],
            guid: '10000',
            songmid: [mid],
            songtype: [1],
            uin,
            loginflag: 1,
            platform,
            ctx: 1,
          },
        },
      };
      let response;
      try {
        response = await postJson(payload, signal);
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new Error(`QQ 音乐接口请求失败：${error?.message || error}`);
      }
      if (!response.ok) {
        lastDiagnostic = `HTTP ${response.status}`;
        continue;
      }
      const request = response.json?.req_1 || {};
      const info = request.data?.midurlinfo?.[0] || {};
      if (info.ekey) {
        authCache = { value: authst, at: Date.now() };
        return info.ekey;
      }
      const requestCode = request.code ?? '?';
      const itemCode = request.data?.retcode ?? '?';
      const resultCode = info.result ?? info.errcode ?? '?';
      lastDiagnostic = `请求状态 ${requestCode}，曲目状态 ${itemCode}，结果码 ${resultCode}`;
    }
  }
  // Force a fresh memory scan on the next attempt in case every cached login
  // token was rotated or expired.
  authCache = { value: '', at: 0 };
  candidateCache = { value: [], at: 0 };
  throw new Error(`QQ 音乐未返回 ekey（${lastDiagnostic || '无详情'}）。请确认 QQ 音乐已登录且该曲目对当前账号可用，然后重试。`);
}
