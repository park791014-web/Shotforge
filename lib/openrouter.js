// OpenRouter 클라이언트 (의존성 없음, Node 20+ 내장 fetch 사용)
//
// 영상 API 흐름 (참조: sarthakdev14/higgsfield_clone, crmne/ruby_llm, gridaco/grida 의 OpenRouter 구현):
//   1) POST {base}/videos                 → { id, polling_url, status }
//   2) GET  {base}/videos/{id}            → { status: pending|in_progress|completed|failed|cancelled|expired,
//                                             unsigned_urls, usage: { cost }, error }
//   3) GET  {base}/videos/{id}/content?index=0  (인증 필요) → mp4 바이트
// 모델 목록:  GET {base}/videos/models  ·  GET {base}/images/models
// 이미지 생성: POST {base}/images → { data: [{ b64_json | url }], usage: { cost } }

export class OpenRouterError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export const TERMINAL_FAIL = new Set(['failed', 'cancelled', 'canceled', 'expired', 'error']);

export function createClient({ getApiKey, getBaseUrl, fetchImpl = fetch }) {
  const base = () => (getBaseUrl() || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');

  function headers(json = true) {
    const key = getApiKey();
    if (!key) throw new OpenRouterError('OpenRouter API 키가 설정되지 않았습니다. 설정 화면에서 입력하세요.', 401);
    const h = {
      Authorization: `Bearer ${key}`,
      'HTTP-Referer': 'http://localhost/shotforge',
      'X-Title': 'ShotForge',
    };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }

  async function call(path, { method = 'GET', body, auth = true, raw = false } = {}) {
    const url = path.startsWith('http') ? path : `${base()}${path}`;
    const res = await fetchImpl(url, {
      method,
      headers: auth ? headers(body !== undefined) : { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let msg = text;
      try {
        const j = JSON.parse(text);
        msg = j?.error?.message || j?.error || j?.message || text;
      } catch {}
      throw new OpenRouterError(`OpenRouter ${method} ${path} 실패 (${res.status}): ${String(msg).slice(0, 400)}`, res.status, text);
    }
    if (raw) return res;
    return res.json();
  }

  const hasKey = () => !!getApiKey();

  return {
    async listVideoModels() {
      const j = await call('/videos/models', { auth: hasKey() });
      return (j.data || []).map(normalizeVideoModel);
    },

    async listImageModels() {
      const j = await call('/images/models', { auth: hasKey() });
      return (j.data || []).map((m) => ({
        id: m.id,
        name: m.name || m.id,
        description: m.description || '',
        supported_aspect_ratios: m.supported_parameters?.aspect_ratio?.values || m.supported_aspect_ratios || [],
        supported_resolutions: m.supported_parameters?.resolution?.values || m.supported_resolutions || [],
        supports_references: !!(m.supported_parameters?.input_references || m.supports_references),
      }));
    },

    /** 영상 작업 제출. params 는 buildVideoBody() 결과. */
    async submitVideo(body) {
      const j = await call('/videos', { method: 'POST', body });
      const id = j.id || j.request_id;
      if (!id) throw new OpenRouterError('OpenRouter 가 작업 ID 를 반환하지 않았습니다.', 502, JSON.stringify(j));
      return { id, polling_url: j.polling_url, status: j.status || 'pending', raw: j };
    },

    async getVideoJob(id, pollingUrl) {
      // polling_url 은 openrouter 도메인일 때만 신뢰 (키가 다른 호스트로 새지 않도록)
      let path = `/videos/${encodeURIComponent(id)}`;
      if (pollingUrl && sameOrigin(pollingUrl, base())) path = pollingUrl;
      return call(path);
    },

    /** 완성된 영상 바이트 다운로드 (인증된 content 엔드포인트만 사용). */
    async downloadVideo(id, index = 0) {
      const res = await call(`/videos/${encodeURIComponent(id)}/content?index=${index}`, { raw: true });
      const buf = Buffer.from(await res.arrayBuffer());
      return { buffer: buf, contentType: res.headers.get('content-type') || 'video/mp4' };
    },

    async generateImage({ model, prompt, aspect_ratio, resolution, references = [] }) {
      const body = { model, prompt };
      if (aspect_ratio) body.aspect_ratio = aspect_ratio;
      if (resolution) body.resolution = resolution;
      if (references.length) {
        body.input_references = references.map((url) => ({ type: 'image_url', image_url: { url } }));
      }
      const j = await call('/images', { method: 'POST', body });
      const first = j.data?.[0];
      if (first?.b64_json) {
        const buffer = Buffer.from(first.b64_json, 'base64');
        return { buffer, contentType: sniffImage(buffer), cost: j.usage?.cost };
      }
      if (first?.url) {
        if (first.url.startsWith('data:')) {
          const { buffer, mime } = parseDataUrl(first.url);
          return { buffer, contentType: mime, cost: j.usage?.cost };
        }
        const r = await fetchImpl(first.url);
        if (!r.ok) throw new OpenRouterError(`생성된 이미지 다운로드 실패 (${r.status})`, r.status);
        const buffer = Buffer.from(await r.arrayBuffer());
        return { buffer, contentType: r.headers.get('content-type') || sniffImage(buffer), cost: j.usage?.cost };
      }
      const err = typeof j.error === 'string' ? j.error : j.error?.message;
      throw new OpenRouterError(err || '이미지가 반환되지 않았습니다.', 502, JSON.stringify(j).slice(0, 500));
    },

    /** LLM 으로 프롬프트를 시네마틱한 영어 영상 프롬프트로 다듬기. */
    async chat({ model, messages, temperature = 0.7 }) {
      const j = await call('/chat/completions', { method: 'POST', body: { model, messages, temperature } });
      const content = j.choices?.[0]?.message?.content;
      if (Array.isArray(content)) return content.map((c) => c.text || '').join('');
      return content || '';
    },
  };
}

function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/** /videos/models 응답은 모델/시점마다 필드가 조금씩 달라 넓게 받아서 정규화. */
export function normalizeVideoModel(m) {
  const sp = m.supported_parameters || {};
  const vals = (k) => (Array.isArray(m[k]) ? m[k] : sp[k.replace('supported_', '')]?.values || sp[k]?.values || []);
  let durations = m.supported_durations || sp.duration?.values || [];
  if (!durations.length && (m.min_duration || m.max_duration)) {
    const lo = m.min_duration || 1, hi = m.max_duration || lo;
    durations = [];
    for (let d = lo; d <= hi; d++) durations.push(d);
  }
  const skus = m.pricing_skus || m.pricing?.skus || null;
  const audio =
    m.supports_audio ?? m.generate_audio ?? (sp.generate_audio ? true : undefined) ??
    (skus ? Object.keys(skus).some((k) => /with_audio/.test(k)) : undefined);
  return {
    id: m.id,
    name: m.name || m.id,
    description: m.description || '',
    supported_resolutions: vals('supported_resolutions'),
    supported_aspect_ratios: vals('supported_aspect_ratios'),
    supported_sizes: vals('supported_sizes'),
    supported_durations: durations.map(Number).filter((n) => !Number.isNaN(n)),
    supports_audio: audio === undefined ? null : !!audio,
    supports_audio_reference: /seedance-2/i.test(m.id) || !!m.supports_audio_reference,
    supports_last_frame: m.supports_last_frame ?? null,
    pricing_skus: skus,
  };
}

/** UI 요청 → OpenRouter /videos 요청 본문 */
export function buildVideoBody(p) {
  const body = { model: p.model, prompt: p.prompt };
  if (p.duration) body.duration = Number(p.duration);
  if (p.resolution) body.resolution = p.resolution;
  if (p.aspect_ratio) body.aspect_ratio = p.aspect_ratio;
  if (p.size) body.size = p.size;
  if (typeof p.generate_audio === 'boolean') body.generate_audio = p.generate_audio;
  if (p.seed !== undefined && p.seed !== null && p.seed !== '') body.seed = Number(p.seed);
  if (p.negative_prompt) body.negative_prompt = p.negative_prompt;

  const frames = [];
  if (p.first_frame) frames.push({ type: 'image_url', image_url: { url: p.first_frame }, frame_type: 'first_frame' });
  if (p.last_frame) frames.push({ type: 'image_url', image_url: { url: p.last_frame }, frame_type: 'last_frame' });
  if (frames.length) body.frame_images = frames;

  const refs = (p.references || []).map((url) => ({ type: 'image_url', image_url: { url } }));
  if (p.audio_reference) refs.push({ type: 'audio_url', audio_url: { url: p.audio_reference } });
  if (refs.length) body.input_references = refs;
  return body;
}

export function parseDataUrl(dataUrl) {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new Error('잘못된 data URL');
  const buffer = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
  return { mime: m[1], buffer };
}

export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 4 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return 'image/png';
}
