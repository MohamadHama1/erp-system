// `pnpm dev`: runs the API server and the Vite dev server together, with live reload.
// Uses Node's own TypeScript support and --watch, so no extra tools are needed.
import { spawn, type ChildProcess } from 'node:child_process';

const node = process.execPath;

const children: ChildProcess[] = [
  spawn(node, ['--env-file-if-exists=.env', '--watch', 'src/server/index.ts'], {
    stdio: 'inherit',
    // Port 3000 always: Vite's /api proxy points there (vite.config.ts). A PORT set for the whole
    // command, such as a preview tool's 5173, is Vite's port, not the API server's.
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'development', PORT: '3000' },
  }),
  spawn(node, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
];

let stopping = false;
function stopAll(exitCode: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = exitCode;
}

for (const child of children) child.on('exit', (code) => stopAll(code ?? 0));
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
