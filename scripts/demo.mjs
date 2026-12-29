import { spawn } from 'node:child_process';
import './build.mjs';
const child = spawn(process.execPath, ['dist/server.cjs', '--demo'], {
  stdio: 'inherit',
  env: { PATH: process.env.PATH, DEMO_PORT: process.env.DEMO_PORT || '3471' },
});
for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => child.kill(s));
child.on('exit', (code) => {
  process.exitCode = code || 0;
});
