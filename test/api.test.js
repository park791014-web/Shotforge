import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock, requests } from '../mock/mock-openrouter.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOCK_PORT = 4310, PORT = 4311;
const base = `http://127.0.0.1:${PORT}`;
let mock, child, dataDir;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const api = async (p, body, method) => {
  const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
};
const waitFor = async (fn, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('timeout');
};

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-test-'));
  mock = await startMock(MOCK_PORT);
  child = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: 'pipe',
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, POLL_MS: '200', OPENROUTER_API_KEY: '', OPENROUTER_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/api/v1` },
  });
  await waitFor(async () => { try { return (await fetch(base + '/api/status')).ok; } catch { return false; } });
});
after(async () => {
  if (child) { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; }
  mock?.close();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('키 없이 생성하면 401', async () => {
  const r = await api('/api/videos', { model: 'google/veo-3.1-fast', prompt: 'x' });
  assert.equal(r.status, 401);
});

test('설정 저장 후 상태에 마스킹된 키만 노출', async () => {
  await api('/api/settings', { api_key: 'sk-or-v1-abcdefghijklmnop' });
  const s = (await api('/api/status')).json;
  assert.equal(s.has_key, true);
  assert.ok(!JSON.stringify(s).includes('abcdefghijklmnop'));
});

test('영상 모델 정규화 + 가격', async () => {
  const { json } = await api('/api/models/video');
  const veo = json.data.find((m) => m.id === 'google/veo-3.1-fast');
  assert.deepEqual(veo.supported_durations, [4, 6, 8]);
  assert.equal(veo.supports_audio, true);
  assert.ok(json.data.find((m) => m.id === 'bytedance/seedance-2.0').supports_audio_reference);
});

test('이미지→영상: 프리셋 합성, frame_images 전송, 완료 후 다운로드', async () => {
  requests.length = 0;
  const r = await api('/api/videos', {
    model: 'google/veo-3.1-fast', prompt: '골목길의 소녀', camera: ['dolly_in', 'orbit_360'], effects: ['slow_motion'], style: 'cinematic',
    duration: 8, resolution: '1080p', aspect_ratio: '16:9', generate_audio: false, first_frame: PNG, last_frame: PNG, references: [PNG], variations: 2, seed: 7,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.jobs.length, 2);
  const ids = r.json.jobs.map((j) => j.id);
  const done = await waitFor(async () => {
    const all = (await api('/api/jobs')).json.data.filter((j) => ids.includes(j.id));
    return all.every((j) => j.status === 'completed') && all;
  });
  const sub = requests.filter((q) => q.method === 'POST' && q.path === '/videos');
  assert.equal(sub.length, 2);
  const b = sub[0].body;
  assert.match(b.prompt, /dolly-in/);
  assert.match(b.prompt, /360 degrees/);
  assert.match(b.prompt, /slow motion/);
  assert.match(b.prompt, /anamorphic/);
  assert.equal(b.duration, 8);
  assert.equal(b.generate_audio, false);
  assert.deepEqual(b.frame_images.map((f) => f.frame_type), ['first_frame', 'last_frame']);
  assert.match(b.frame_images[0].image_url.url, /^data:image\/png;base64,/);
  assert.equal(b.input_references.length, 1);
  assert.deepEqual(sub.map((q) => q.body.seed).sort(), [7, 8]);
  assert.ok(sub.every((q) => q.auth === 'Bearer sk-or-v1-abcdefghijklmnop'));
  assert.ok(requests.some((q) => /\/content$/.test(q.path)));
  const j = done[0];
  assert.equal(j.cost, 0.48);
  assert.equal(j.estimate.per_second, 0.1); // without_audio (1080p 전용 SKU 없음)
  const media = await fetch(base + j.output, { headers: { Range: 'bytes=0-9' } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get('content-type'), 'video/mp4');
});

test('실패한 작업은 에러 메시지와 함께 failed', async () => {
  const r = await api('/api/videos', { model: 'google/veo-3.1-fast', prompt: 'please fail' });
  const id = r.json.jobs[0].id;
  const j = await waitFor(async () => (await api('/api/jobs')).json.data.find((x) => x.id === id && x.status === 'failed'));
  assert.match(j.error, /Provider rejected/);
});

test('립싱크: audio_url 레퍼런스 전송', async () => {
  requests.length = 0;
  const audio = 'data:audio/mpeg;base64,' + Buffer.from('ID3fake').toString('base64');
  const r = await api('/api/videos', { mode: 'lipsync', model: 'bytedance/seedance-2.0', prompt: 'hello', raw_prompt: true, first_frame: PNG, audio_reference: audio });
  assert.equal(r.status, 200);
  await waitFor(() => requests.find((q) => q.path === '/videos' && q.method === 'POST'));
  const b = requests.find((q) => q.path === '/videos').body;
  assert.equal(b.prompt, 'hello');
  assert.deepEqual(b.input_references, [{ type: 'audio_url', audio_url: { url: audio } }]);
});

test('이미지 생성 → 결과를 /media 참조로 영상 시작 프레임에 재사용 → 삭제', async () => {
  const r = await api('/api/images', { model: 'black-forest-labs/flux.2-pro', prompt: 'poster', style: 'noir', aspect_ratio: '16:9' });
  const id = r.json.jobs[0].id;
  const img = await waitFor(async () => (await api('/api/jobs')).json.data.find((x) => x.id === id && x.status === 'completed'));
  assert.match(img.output, /^\/media\/img_.*\.png$/);
  const v = await api('/api/videos', { model: 'google/veo-3.1-fast', prompt: 'animate', first_frame: img.output });
  assert.equal(v.status, 200);
  assert.equal(v.json.jobs[0].inputs.first_frame.startsWith('/media/in_') || v.json.jobs[0].inputs.first_frame === img.output, true);
  const d = await api('/api/jobs/' + id, undefined, 'DELETE');
  assert.equal(d.status, 200);
});

test('프롬프트 강화', async () => {
  const r = await api('/api/enhance', { prompt: '바다', camera: ['fpv_drone'] });
  assert.equal(r.status, 200);
  assert.match(r.json.prompt, /FPV/);
});

test('경로 탈출 차단', async () => {
  const r = await fetch(base + '/media/..%2F..%2Fserver.js');
  assert.notEqual(r.status, 200);
});
