// ShotForge — OpenRouter 기반 AI 영상 스튜디오 서버 (의존성 없음)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, buildVideoBody, parseDataUrl, TERMINAL_FAIL } from './lib/openrouter.js';
import { createStore, newId } from './lib/store.js';
import { composePrompt, ENHANCE_SYSTEM_PROMPT, CAMERA_MOTIONS, EFFECTS, STYLES } from './lib/presets.js';
import { estimateCost } from './lib/pricing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const POLL_MS = Number(process.env.POLL_MS || 5000);
const MAX_JOB_MS = Number(process.env.MAX_JOB_MS || 30 * 60 * 1000);
const MAX_BODY = 100 * 1024 * 1024;
const DEFAULT_ENHANCER = 'openai/gpt-5-mini';

const store = createStore(DATA_DIR);
const apiKey = () => store.config.api_key || process.env.OPENROUTER_API_KEY || '';
const baseUrl = () => store.config.base_url || process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const or = createClient({ getApiKey: apiKey, getBaseUrl: baseUrl });

// ---------------------------------------------------------------- 모델 캐시
const cache = new Map();
async function cached(key, ttl, fn, refresh) {
  const hit = cache.get(key);
  if (!refresh && hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}
const videoModels = (refresh) => cached('video', 10 * 60e3, () => or.listVideoModels(), refresh);
const imageModels = (refresh) => cached('image', 10 * 60e3, () => or.listImageModels(), refresh);

// ---------------------------------------------------------------- 입력 미디어 처리
// 클라이언트는 data URL, 기존 결과물(/media/xxx), 또는 공개 URL 을 보낼 수 있다.
function ingest(value, prefix) {
  if (!value) return null;
  if (value.startsWith('data:')) {
    const { buffer, mime } = parseDataUrl(value);
    if (buffer.length > 40 * 1024 * 1024) throw httpError(413, '파일이 너무 큽니다 (최대 40MB).');
    return { file: store.saveMedia(buffer, mime, prefix) };
  }
  if (value.startsWith('/media/')) {
    const file = path.basename(value);
    if (!fs.existsSync(store.mediaPath(file))) throw httpError(400, `입력 파일이 없습니다: ${file}`);
    return { file };
  }
  if (/^https?:\/\//.test(value)) return { url: value };
  throw httpError(400, '지원하지 않는 입력 형식입니다.');
}
function toProviderUrl(ref) {
  if (!ref) return undefined;
  if (ref.url) return ref.url;
  const buf = fs.readFileSync(store.mediaPath(ref.file));
  return `data:${store.mimeOf(ref.file)};base64,${buf.toString('base64')}`;
}
const publicRef = (ref) => (ref ? (ref.file ? `/media/${ref.file}` : ref.url) : null);

// ---------------------------------------------------------------- 작업 실행
async function submitVideoJob(job) {
  store.updateJob(job.id, { status: 'submitting', error: null });
  try {
    const i = job.inputs;
    const body = buildVideoBody({
      ...job.params,
      prompt: job.final_prompt,
      first_frame: toProviderUrl(i.first_frame),
      last_frame: toProviderUrl(i.last_frame),
      references: (i.references || []).map(toProviderUrl),
      audio_reference: toProviderUrl(i.audio_reference),
    });
    const r = await or.submitVideo(body);
    store.updateJob(job.id, {
      status: r.status === 'completed' ? 'in_progress' : r.status || 'pending',
      or_id: r.id,
      polling_url: r.polling_url,
      submitted_at: Date.now(),
      next_poll: Date.now() + POLL_MS,
    });
  } catch (e) {
    store.updateJob(job.id, { status: 'failed', error: e.message });
  }
}

const polling = new Set();
async function pollJob(job) {
  if (polling.has(job.id)) return;
  polling.add(job.id);
  try {
    const s = await or.getVideoJob(job.or_id, job.polling_url);
    const status = String(s.status || '').toLowerCase();
    if (status === 'completed') {
      const { buffer, contentType } = await or.downloadVideo(job.or_id, 0);
      const file = store.saveMedia(buffer, contentType.split(';')[0] || 'video/mp4', 'vid');
      store.updateJob(job.id, {
        status: 'completed',
        output: { file, content_type: contentType },
        cost: s.usage?.cost ?? null,
        generation_id: s.generation_id || null,
        completed_at: Date.now(),
      });
    } else if (TERMINAL_FAIL.has(status)) {
      const err = typeof s.error === 'string' ? s.error : s.error?.message || status;
      store.updateJob(job.id, { status: 'failed', error: `영상 생성 실패: ${err}` });
    } else if (Date.now() - (job.submitted_at || job.created_at) > MAX_JOB_MS) {
      store.updateJob(job.id, { status: 'failed', error: '시간 초과 (OpenRouter 작업이 너무 오래 걸립니다). 나중에 "다시 확인"을 눌러보세요.', timed_out: true });
    } else {
      store.updateJob(job.id, { status: status || 'in_progress', progress: s.progress ?? null, next_poll: Date.now() + POLL_MS, poll_errors: 0 });
    }
  } catch (e) {
    const n = (job.poll_errors || 0) + 1;
    if (n >= 6 && (e.status === 404 || e.status === 401 || e.status === 403)) {
      store.updateJob(job.id, { status: 'failed', error: e.message });
    } else {
      store.updateJob(job.id, { poll_errors: n, last_poll_error: e.message, next_poll: Date.now() + POLL_MS * Math.min(n, 6) });
    }
  } finally {
    polling.delete(job.id);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const j of store.jobs()) {
    if (j.kind !== 'video' || !j.or_id) continue;
    if (j.status === 'pending' || j.status === 'in_progress' || j.status === 'queued') {
      if (!j.next_poll || j.next_poll <= now) pollJob(j);
    }
  }
}, 1000).unref();

// 서버가 재시작되면 제출 도중 끊긴 작업은 실패로 표시 (OpenRouter 작업 ID 가 있는 건 계속 폴링)
for (const j of store.jobs()) {
  if (j.status === 'submitting' || (j.kind === 'image' && j.status === 'in_progress')) {
    store.updateJob(j.id, { status: 'failed', error: '서버 재시작으로 중단되었습니다. 재시도를 눌러주세요.' });
  }
}

async function runImageJob(job) {
  store.updateJob(job.id, { status: 'in_progress', error: null });
  try {
    const r = await or.generateImage({
      model: job.params.model,
      prompt: job.final_prompt,
      aspect_ratio: job.params.aspect_ratio,
      resolution: job.params.resolution,
      references: (job.inputs.references || []).map(toProviderUrl),
    });
    const file = store.saveMedia(r.buffer, r.contentType, 'img');
    store.updateJob(job.id, { status: 'completed', output: { file, content_type: r.contentType }, cost: r.cost ?? null, completed_at: Date.now() });
  } catch (e) {
    store.updateJob(job.id, { status: 'failed', error: e.message });
  }
}

// ---------------------------------------------------------------- 라우트
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

route('GET', /^\/api\/status$/, () => ({
  has_key: !!apiKey(),
  key_source: store.config.api_key ? 'settings' : process.env.OPENROUTER_API_KEY ? 'env' : null,
  key_hint: apiKey() ? `${apiKey().slice(0, 8)}…${apiKey().slice(-4)}` : null,
  base_url: baseUrl(),
  enhancer_model: store.config.enhancer_model || DEFAULT_ENHANCER,
}));

route('POST', /^\/api\/settings$/, async (req) => {
  const b = await readJson(req);
  const patch = {};
  if ('api_key' in b) patch.api_key = b.api_key ? String(b.api_key).trim() : null;
  if ('base_url' in b) patch.base_url = b.base_url ? String(b.base_url).trim() : null;
  if ('enhancer_model' in b) patch.enhancer_model = b.enhancer_model ? String(b.enhancer_model).trim() : null;
  store.setConfig(patch);
  cache.clear();
  return { ok: true };
});

route('GET', /^\/api\/presets$/, () => ({ camera: CAMERA_MOTIONS, effects: EFFECTS, styles: STYLES }));

route('GET', /^\/api\/models\/video$/, async (req, url) => ({ data: await videoModels(url.searchParams.has('refresh')) }));
route('GET', /^\/api\/models\/image$/, async (req, url) => ({ data: await imageModels(url.searchParams.has('refresh')) }));

route('POST', /^\/api\/enhance$/, async (req) => {
  const b = await readJson(req);
  const draft = composePrompt(b);
  if (!draft.trim()) throw httpError(400, '프롬프트를 입력하세요.');
  const out = await or.chat({
    model: store.config.enhancer_model || DEFAULT_ENHANCER,
    messages: [
      { role: 'system', content: ENHANCE_SYSTEM_PROMPT + (b.kind === 'image' ? '\nThis is for a still IMAGE, not a video: describe a single frozen moment, no camera movement.' : '') },
      { role: 'user', content: draft },
    ],
  });
  return { prompt: out.trim() };
});

route('POST', /^\/api\/videos$/, async (req) => {
  const b = await readJson(req);
  if (!b.model) throw httpError(400, '모델을 선택하세요.');
  if (!b.prompt?.trim() && !b.first_frame) throw httpError(400, '프롬프트 또는 시작 프레임이 필요합니다.');
  if (!apiKey()) throw httpError(401, 'OpenRouter API 키를 먼저 설정하세요.');
  const final_prompt = b.raw_prompt ? b.prompt.trim() : composePrompt(b);
  const inputs = {
    first_frame: ingest(b.first_frame, 'in'),
    last_frame: ingest(b.last_frame, 'in'),
    references: (b.references || []).slice(0, 4).map((r) => ingest(r, 'ref')),
    audio_reference: ingest(b.audio_reference, 'aud'),
  };
  const params = {
    model: b.model,
    duration: b.duration ? Number(b.duration) : undefined,
    resolution: b.resolution || undefined,
    aspect_ratio: b.aspect_ratio || undefined,
    generate_audio: typeof b.generate_audio === 'boolean' ? b.generate_audio : undefined,
    seed: b.seed === '' || b.seed == null ? undefined : Number(b.seed),
    negative_prompt: b.negative_prompt || undefined,
  };
  let estimate = null;
  try {
    const m = (await videoModels()).find((x) => x.id === b.model);
    estimate = estimateCost(m?.pricing_skus, params);
  } catch {}
  const n = Math.max(1, Math.min(4, Number(b.variations) || 1));
  const batch_id = newId();
  const jobs = [];
  for (let k = 0; k < n; k++) {
    const job = store.addJob({
      id: newId(), batch_id, kind: 'video', mode: b.mode || 'video', status: 'queued',
      prompt: b.prompt || '', final_prompt,
      ui: { camera: b.camera || [], effects: b.effects || [], style: b.style || 'none', raw_prompt: !!b.raw_prompt },
      params: n > 1 && params.seed !== undefined ? { ...params, seed: params.seed + k } : params,
      inputs, estimate, created_at: Date.now(), updated_at: Date.now(),
    });
    jobs.push(job);
    submitVideoJob(job);
  }
  return { jobs: jobs.map(view) };
});

route('POST', /^\/api\/images$/, async (req) => {
  const b = await readJson(req);
  if (!b.model) throw httpError(400, '이미지 모델을 선택하세요.');
  if (!b.prompt?.trim()) throw httpError(400, '프롬프트를 입력하세요.');
  if (!apiKey()) throw httpError(401, 'OpenRouter API 키를 먼저 설정하세요.');
  const final_prompt = b.raw_prompt ? b.prompt.trim() : composePrompt({ prompt: b.prompt, style: b.style });
  const inputs = { references: (b.references || []).slice(0, 4).map((r) => ingest(r, 'ref')) };
  const n = Math.max(1, Math.min(4, Number(b.count) || 1));
  const batch_id = newId();
  const jobs = [];
  for (let k = 0; k < n; k++) {
    const job = store.addJob({
      id: newId(), batch_id, kind: 'image', mode: 'image', status: 'queued', prompt: b.prompt, final_prompt,
      ui: { style: b.style || 'none', raw_prompt: !!b.raw_prompt },
      params: { model: b.model, aspect_ratio: b.aspect_ratio || undefined, resolution: b.resolution || undefined },
      inputs, created_at: Date.now(), updated_at: Date.now(),
    });
    jobs.push(job);
    runImageJob(job);
  }
  return { jobs: jobs.map(view) };
});

route('GET', /^\/api\/jobs$/, () => ({ data: store.jobs().map(view) }));

route('POST', /^\/api\/jobs\/([\w-]+)\/retry$/, (req, url, [, id]) => {
  const j = store.getJob(id);
  if (!j) throw httpError(404, '작업이 없습니다.');
  if (j.kind === 'video' && j.timed_out && j.or_id) {
    store.updateJob(id, { status: 'in_progress', error: null, timed_out: false, submitted_at: Date.now(), next_poll: 0 });
  } else if (j.kind === 'video') {
    store.updateJob(id, { or_id: null, polling_url: null, output: null, poll_errors: 0 });
    submitVideoJob(j);
  } else {
    runImageJob(j);
  }
  return { job: view(store.getJob(id)) };
});

route('PATCH', /^\/api\/jobs\/([\w-]+)$/, async (req, url, [, id]) => {
  const b = await readJson(req);
  const j = store.getJob(id);
  if (!j) throw httpError(404, '작업이 없습니다.');
  const patch = {};
  if ('favorite' in b) patch.favorite = !!b.favorite;
  return { job: view(store.updateJob(id, patch)) };
});

route('DELETE', /^\/api\/jobs\/([\w-]+)$/, (req, url, [, id]) => {
  const j = store.removeJob(id);
  if (!j) throw httpError(404, '작업이 없습니다.');
  // 다른 작업이 공유하지 않는 파일만 삭제
  const used = new Set();
  for (const o of store.jobs()) for (const f of filesOf(o)) used.add(f);
  for (const f of filesOf(j)) if (!used.has(f)) store.deleteMedia(f);
  return { ok: true };
});

function filesOf(j) {
  const i = j.inputs || {};
  return [j.output?.file, i.first_frame?.file, i.last_frame?.file, i.audio_reference?.file, ...(i.references || []).map((r) => r?.file)].filter(Boolean);
}

function view(j) {
  const i = j.inputs || {};
  return {
    id: j.id, batch_id: j.batch_id, kind: j.kind, mode: j.mode, status: j.status, error: j.error || null,
    prompt: j.prompt, final_prompt: j.final_prompt, params: j.params, ui: j.ui || {},
    favorite: !!j.favorite, estimate: j.estimate || null, cost: j.cost ?? null,
    output: j.output ? `/media/${j.output.file}` : null,
    inputs: {
      first_frame: publicRef(i.first_frame), last_frame: publicRef(i.last_frame),
      references: (i.references || []).map(publicRef), audio_reference: publicRef(i.audio_reference),
    },
    or_id: j.or_id || null, timed_out: !!j.timed_out, last_poll_error: j.last_poll_error || null,
    created_at: j.created_at, completed_at: j.completed_at || null,
  };
}

// ---------------------------------------------------------------- HTTP
const PUBLIC = path.join(__dirname, 'public');
const SHARED = { '/shared/presets.js': 'lib/presets.js', '/shared/pricing.js': 'lib/pricing.js' };
const STATIC_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        const m = r.method === req.method && r.pattern.exec(url.pathname);
        if (m) return sendJson(res, 200, await r.handler(req, url, m));
      }
      return sendJson(res, 404, { error: '없는 API 입니다.' });
    }
    if (url.pathname.startsWith('/media/')) return sendMedia(req, res, decodeURIComponent(url.pathname.slice(7)));
    if (SHARED[url.pathname]) return sendFile(res, path.join(__dirname, SHARED[url.pathname]));
    const p = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!p.startsWith(PUBLIC)) return sendJson(res, 403, { error: 'forbidden' });
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return sendFile(res, p);
    return sendFile(res, path.join(PUBLIC, 'index.html'));
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) console.error(e);
    return sendJson(res, status, { error: e.message || String(e) });
  }
});

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendFile(res, p) {
  res.writeHead(200, { 'Content-Type': STATIC_MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(p).pipe(res);
}
function sendMedia(req, res, name) {
  const p = store.mediaPath(name);
  if (!fs.existsSync(p)) return sendJson(res, 404, { error: 'not found' });
  const size = fs.statSync(p).size;
  const type = store.mimeOf(name);
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable' };
  if (url_download(req)) headers['Content-Disposition'] = `attachment; filename="${path.basename(p)}"`;
  if (range) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    if (!range[1]) end = size - 1;
    if (start >= size || start < 0 || end < start) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    end = Math.min(end, size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(p).pipe(res);
}
const url_download = (req) => /[?&]download=1/.test(req.url);

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(httpError(413, '요청이 너무 큽니다.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(httpError(400, 'JSON 형식 오류'));
      }
    });
    req.on('error', reject);
  });
}
function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

server.listen(PORT, HOST, () => {
  console.log(`🎬 ShotForge → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`   OpenRouter: ${baseUrl()}  ·  API 키: ${apiKey() ? '설정됨' : '없음 (UI 설정에서 입력)'}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { store.flush(); process.exit(0); });
export { server };
