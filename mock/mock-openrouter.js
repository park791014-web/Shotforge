// 오프라인 개발·테스트용 가짜 OpenRouter 서버.
// 실제 API 와 같은 경로/응답 형태를 흉내낸다 (비용 0, 키 아무거나).
//   node mock/mock-openrouter.js   →  http://127.0.0.1:4010/api/v1
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.MOCK_PORT || 4010);
const POLLS_TO_COMPLETE = Number(process.env.MOCK_POLLS || 2);

function sampleVideo() {
  const out = path.join(os.tmpdir(), 'shotforge-mock-sample.mp4');
  if (fs.existsSync(out)) return fs.readFileSync(out);
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=3',
      '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', '+faststart', out]);
    return fs.readFileSync(out);
  } catch {
    return Buffer.from('not-a-real-video');
  }
}
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const VIDEO_MODELS = [
  {
    id: 'google/veo-3.1-fast', name: 'Google: Veo 3.1 Fast',
    supported_resolutions: ['720p', '1080p', '4k'], supported_aspect_ratios: ['16:9', '9:16'], supported_durations: [4, 6, 8],
    pricing_skus: { duration_seconds_with_audio: '0.12', duration_seconds_with_audio_4k: '0.30', duration_seconds_without_audio: '0.10', duration_seconds_with_audio_720p: '0.10', duration_seconds_without_audio_4k: '0.25', duration_seconds_without_audio_720p: '0.08' },
  },
  {
    id: 'bytedance/seedance-2.0', name: 'ByteDance: Seedance 2.0',
    supported_resolutions: ['480p', '720p', '1080p'], supported_aspect_ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'], supported_durations: [5, 10],
    pricing_skus: { duration_seconds_with_audio: '0.14', duration_seconds_with_audio_1080p: '0.30' },
  },
  { id: 'x-ai/grok-imagine-video', name: 'xAI: Grok Imagine Video', supported_resolutions: ['480p', '720p'], supported_aspect_ratios: ['16:9', '9:16', '1:1'], supported_durations: [6] },
];
const IMAGE_MODELS = [
  { id: 'google/gemini-3-pro-image', name: 'Nano Banana Pro', supported_parameters: { aspect_ratio: { values: ['1:1', '16:9', '9:16', '4:3', '3:4'] }, input_references: { type: 'array' } } },
  { id: 'black-forest-labs/flux.2-pro', name: 'FLUX.2 Pro', supported_parameters: { aspect_ratio: { values: ['1:1', '16:9', '9:16'] }, resolution: { values: ['1K', '2K'] } } },
];

const jobs = new Map();
export const requests = [];

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

export function startMock(port = PORT) {
  const video = sampleVideo();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const p = url.pathname.replace(/^\/api\/v1/, '');
      const json = body ? JSON.parse(body) : undefined;
      requests.push({ method: req.method, path: p, body: json, auth: req.headers.authorization });
      const authed = /^Bearer .+/.test(req.headers.authorization || '');

      if (req.method === 'GET' && p === '/videos/models') return send(res, 200, { data: VIDEO_MODELS });
      if (req.method === 'GET' && p === '/images/models') return send(res, 200, { data: IMAGE_MODELS });
      if (!authed) return send(res, 401, { error: { message: 'No auth credentials found' } });

      if (req.method === 'POST' && p === '/videos') {
        if (!json?.model || !json?.prompt) return send(res, 400, { error: { message: 'model and prompt are required' } });
        if (/fail/i.test(json.prompt)) {
          const id = crypto.randomUUID();
          jobs.set(id, { polls: 0, fail: true });
          return send(res, 202, { id, polling_url: `http://127.0.0.1:${port}/api/v1/videos/${id}`, status: 'pending' });
        }
        const id = crypto.randomUUID();
        jobs.set(id, { polls: 0, body: json });
        return send(res, 202, { id, polling_url: `http://127.0.0.1:${port}/api/v1/videos/${id}`, status: 'pending' });
      }
      let m = /^\/videos\/([\w-]+)$/.exec(p);
      if (req.method === 'GET' && m) {
        const j = jobs.get(m[1]);
        if (!j) return send(res, 404, { error: { message: 'Job not found' } });
        j.polls++;
        if (j.fail) return send(res, 200, { id: m[1], status: 'failed', error: 'Provider rejected the prompt (mock)' });
        if (j.polls < POLLS_TO_COMPLETE) return send(res, 200, { id: m[1], status: 'in_progress' });
        return send(res, 200, {
          id: m[1], status: 'completed', generation_id: 'gen-mock-' + m[1].slice(0, 8),
          unsigned_urls: [`http://127.0.0.1:${port}/api/v1/videos/${m[1]}/content?index=0`],
          usage: { cost: 0.48, is_byok: false },
        });
      }
      m = /^\/videos\/([\w-]+)\/content$/.exec(p);
      if (req.method === 'GET' && m) return send(res, 200, video, 'video/mp4');

      if (req.method === 'POST' && p === '/images') {
        return send(res, 200, { data: [{ b64_json: PNG.toString('base64') }], usage: { cost: 0.04 } });
      }
      if (req.method === 'POST' && p === '/chat/completions') {
        const user = json.messages?.find((x) => x.role === 'user')?.content || '';
        return send(res, 200, { choices: [{ message: { role: 'assistant', content: `Cinematic shot: ${user.replace(/\n/g, ' ')} Golden hour light, 35mm lens.` } }] });
      }
      send(res, 404, { error: { message: `mock: no route ${req.method} ${p}` } });
    });
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMock().then(() => console.log(`🧪 Mock OpenRouter → http://127.0.0.1:${PORT}/api/v1`));
}
