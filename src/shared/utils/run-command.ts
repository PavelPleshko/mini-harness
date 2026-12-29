import { spawn } from 'node:child_process';

type Options = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  maxOutput: number;
  signal?: AbortSignal | undefined;
};
type Result = { outcome: string; output: string };

export function runCommand([program, ...args]: [string, ...string[]], options: Options): Promise<Result> {
  const { cwd, env, timeoutMs, maxOutput, signal: cancelled } = options;

  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let stopReason = '';

    const killGroup = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {}
    };
    const stop = (reason: string) => {
      stopReason ||= reason;
      killGroup();
    };
    const collect = (chunk: string) => {
      output += chunk;
      if (output.length > maxOutput) {
        output = output.slice(0, maxOutput);
        stop('stopped: too much output');
      }
    };
    const timer = setTimeout(() => stop(`stopped after ${timeoutMs / 1000} seconds`), timeoutMs);
    const cancel = () => stop('cancelled by the user');
    const cleanUp = () => {
      cancelled?.removeEventListener('abort', cancel);
      clearTimeout(timer);
      process.off('exit', killGroup);
      killGroup();
    };

    process.once('exit', killGroup);
    cancelled?.addEventListener('abort', cancel);
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);
    child.on('error', (error) => {
      cleanUp();
      reject(error);
    });
    child.on('close', (code, signal) => {
      cleanUp();
      resolve({ outcome: stopReason || (signal ? `killed by ${signal}` : `exit code ${code}`), output });
    });
  });
}
