import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

export async function runNode(script, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: options.cwd ?? process.cwd(),
      env: options.env ?? process.env,
      stdio: options.stdio ?? 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} exited with ${signal ?? code}`));
    });
  });
}

export async function startPlaywrightServices(specs) {
  const children = [];
  let stopped = false;

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    for (const child of [...children].reverse()) {
      if (child.exitCode !== null) continue;
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => child.once('exit', resolve)),
        delay(10_000).then(() => {
          if (child.exitCode === null) child.kill();
        }),
      ]);
    }
  };

  try {
    for (const spec of specs) {
      const child = spawn(process.execPath, spec.args, {
        cwd: spec.cwd ?? process.cwd(),
        env: { ...process.env, ...spec.env },
        stdio: 'ignore',
        windowsHide: true,
      });
      children.push(child);
      let exitInfo = null;
      child.once('error', (error) => { exitInfo = error.message; });
      child.once('exit', (code, signal) => { exitInfo = `exit ${signal ?? code}`; });

      let ready = false;
      const deadline = Date.now() + (spec.timeoutMs ?? 120_000);
      while (Date.now() < deadline) {
        if (exitInfo) throw new Error(`${spec.name} stopped before readiness (${exitInfo}).`);
        try {
          const response = await fetch(spec.url, { signal: AbortSignal.timeout(1500) });
          if (response.ok) { ready = true; break; }
        } catch { /* retry until the isolated local service is healthy */ }
        await delay(200);
      }
      if (!ready) throw new Error(`${spec.name} did not become ready at ${spec.url}.`);
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
