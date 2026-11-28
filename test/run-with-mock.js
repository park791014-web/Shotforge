// API 키 없이 UI 전체를 체험: 목 OpenRouter + ShotForge 를 함께 실행
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock } from '../mock/mock-openrouter.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
await startMock(4010);
console.log('🧪 Mock OpenRouter → http://127.0.0.1:4010/api/v1');
const child = spawn(process.execPath, ['server.js'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    OPENROUTER_BASE_URL: 'http://127.0.0.1:4010/api/v1',
    OPENROUTER_API_KEY: 'sk-or-mock',
    DATA_DIR: process.env.DATA_DIR || path.join(root, 'data-mock'),
    POLL_MS: '1500',
  },
});
child.on('exit', (c) => process.exit(c ?? 0));
