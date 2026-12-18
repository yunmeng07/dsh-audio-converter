import { spawn } from 'node:child_process';

export class AbortError extends Error {
  constructor(message = '操作已取消') {
    super(message);
    this.name = 'AbortError';
  }
}

/**
 * Run a child process, collect bounded stdout/stderr, and honor an AbortSignal.
 * Resolves with { code, stdout, stderr } for every non-spawn failure as well.
 */
export function runProcess(file, args, options = {}) {
  const { timeoutMs = 15 * 60 * 1000, signal, maxOutputBytes = 1024 * 1024 } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortError());
      return;
    }
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = [];
    let stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timer;
    let abortListener;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal && abortListener) signal.removeEventListener('abort', abortListener);
      fn(value);
    };
    const terminate = () => {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill(); } catch { /* already gone */ }
      }
    };
    abortListener = () => {
      terminate();
      finish(reject, new AbortError());
    };
    if (signal) signal.addEventListener('abort', abortListener, { once: true });
    timer = setTimeout(() => {
      terminate();
      finish(reject, new Error(`进程超时（${Math.round(timeoutMs / 1000)} 秒）`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    child.stdout.on('data', (chunk) => {
      if (stdoutBytes < maxOutputBytes) {
        stdout.push(chunk);
        stdoutBytes += chunk.length;
      }
    });
    child.stderr.on('data', (chunk) => {
      if (stderrBytes < maxOutputBytes) {
        stderr.push(chunk);
        stderrBytes += chunk.length;
      }
    });
    child.on('error', (error) => finish(reject, error));
    child.on('close', (code, childSignal) => {
      finish(resolve, {
        code: code === null ? -1 : code,
        signal: childSignal,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr),
      });
    });
  });
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortError());
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}
