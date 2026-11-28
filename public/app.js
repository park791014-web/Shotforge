import { composePrompt } from '/shared/presets.js';
import { estimateCost } from '/shared/pricing.js';
import { createPreview, installFilters } from '/preview.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
};

const state = {
  view: 'video',
  status: null,
  presets: { camera: [], effects: [], styles: [] },
  videoModels: [],
  imageModels: [],
  jobs: [],
  tab: 'camera',
  video: { camera: [], effects: [], style: 'none', first: null, last: null, refs: [] },
  image: { refs: [] },
  lipsync: { portrait: null, audio: null, audioName: '' },
  lib: { filter: 'all', q: '' },
};

// ------------------------------------------------------------------ API
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `요청 실패 (${res.status})`);
  return j;
}

function toast(msg, type = 'info') {
  const t = h('div', { class: `toast ${type}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), type === 'error' ? 8000 : 3500);
}

// ------------------------------------------------------------------ 네비게이션
function show(view) {
  state.view = view;
  $$('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach((v) => (v.hidden = v.id !== `view-${view}`));
  renderFeeds();
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
}
$$('nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
$('#key-status').addEventListener('click', () => show('settings'));

// ------------------------------------------------------------------ 파일 입력
async function fileToDataUrl(file, maxSide = 2048) {
  const raw = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return raw;
  const img = await loadImage(raw);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && file.size < 6 * 1024 * 1024) return raw;
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
}
const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

/** 영상의 특정 지점(기본: 마지막) 프레임을 캡처 → data URL */
function captureFrame(src, at = 'end') {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = src; v.crossOrigin = 'anonymous';
    v.addEventListener('loadedmetadata', () => {
      v.currentTime = at === 'end' ? Math.max(0, v.duration - 0.05) : Number(at) || 0;
    });
    v.addEventListener('seeked', () => {
      const c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      resolve(c.toDataURL('image/jpeg', 0.92));
    }, { once: true });
    v.addEventListener('error', () => reject(new Error('영상 프레임을 읽을 수 없습니다.')));
  });
}

function setupDrop(el, onFile) {
  const input = $('input[type=file]', el);
  el.addEventListener('click', (e) => { if (!e.target.closest('.x')) input.click(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault(); el.classList.remove('over');
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  });
  input.addEventListener('change', () => { if (input.files[0]) onFile(input.files[0]); input.value = ''; });
}

function paintDrop(el, value, onClear, { audioName } = {}) {
  $$('img, video, .x, .audio-name', el).forEach((n) => n.remove());
  $('.drop-empty', el).hidden = !!value;
  if (!value) return;
  if (el.classList.contains('audio')) el.append(h('div', { class: 'audio-name' }, '🎵 ', audioName || '오디오 파일'));
  else el.append(h('img', { src: value, alt: '' }));
  el.append(h('button', { type: 'button', class: 'x', title: '제거', onclick: (e) => { e.stopPropagation(); onClear(); } }, '✕'));
}

function renderRefs(container, arr, rerender) {
  container.replaceChildren();
  arr.forEach((src, i) => {
    container.append(h('div', { class: 'ref' }, h('img', { src, alt: '' }),
      h('button', { type: 'button', class: 'x', onclick: () => { arr.splice(i, 1); rerender(); } }, '✕')));
  });
  if (arr.length < 4) {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    input.addEventListener('change', async () => {
      for (const f of [...input.files].slice(0, 4 - arr.length)) arr.push(await fileToDataUrl(f));
      rerender();
    });
    container.append(h('div', { class: 'ref', title: '추가', onclick: () => input.click() }, '+', input));
  }
}

// ------------------------------------------------------------------ 모델 선택 공통
function fillSelect(sel, values, { auto = '자동', fmt = (v) => v, keep = true } = {}) {
  const prev = sel.value;
  sel.replaceChildren(h('option', { value: '' }, auto), ...values.map((v) => h('option', { value: v }, fmt(v))));
  if (keep && values.map(String).includes(prev)) sel.value = prev;
  else if (values.length) sel.value = String(values[0]);
}
const DEF_DUR = [4, 5, 6, 8, 10];
const DEF_RES = ['480p', '720p', '1080p'];
const DEF_AR = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];

function modelOptions(sel, models, filter = () => true) {
  const prev = sel.value || localStorage.getItem('sf.' + sel.id) || '';
  const list = models.filter(filter);
  sel.replaceChildren(...list.map((m) => h('option', { value: m.id }, m.name)));
  if (!list.length) sel.append(h('option', { value: '' }, state.status?.has_key ? '사용 가능한 모델 없음' : '모델 목록을 불러오지 못함'));
  if (list.some((m) => m.id === prev)) sel.value = prev;
  sel.onchange = () => { try { localStorage.setItem('sf.' + sel.id, sel.value); } catch {} sel.dispatchEvent(new Event('model-changed')); };
}

function applyVideoModel(prefix) {
  const m = state.videoModels.find((x) => x.id === $(`#${prefix}-model`).value);
  fillSelect($(`#${prefix}-duration`), m?.supported_durations?.length ? m.supported_durations : DEF_DUR, { fmt: (v) => `${v}초` });
  fillSelect($(`#${prefix}-resolution`), m?.supported_resolutions?.length ? m.supported_resolutions : m?.supported_sizes?.length ? m.supported_sizes : DEF_RES);
  fillSelect($(`#${prefix}-aspect`), m?.supported_aspect_ratios?.length ? m.supported_aspect_ratios : DEF_AR);
  return m;
}

// ------------------------------------------------------------------ 영상 스튜디오
const vForm = $('#video-form');
const v = state.video;

// 프리셋 카드: 마우스를 올리면(터치 기기에선 선택하면) 미니 장면이 해당 무빙으로 재생된다
const tilePreviews = new Set();
function presetTile(p, kind) {
  const list = kind === 'camera' ? v.camera : kind === 'effects' ? v.effects : null;
  const selected = kind === 'styles' ? v.style === p.id : list.includes(p.id);
  const pv = createPreview();
  tilePreviews.add(pv);
  const motion = kind === 'camera' ? [p.id] : ['static'];
  if (kind === 'effects') pv.setEffects([p.id]);
  if (kind === 'styles') pv.setStyle(p.id);
  const stage = h('div', { class: 'stage' }, pv.el, h('span', { class: 'play-hint' }, '▶ 미리보기'));
  const tile = h('button', { type: 'button', class: `preset ${selected ? 'selected' : ''}`, title: `${p.label}\n${p.desc}\n\n프롬프트에 들어가는 문장:\n${p.prompt || '(없음)'}`, 'aria-pressed': selected ? 'true' : 'false' },
    stage, h('div', { class: 'name' }, p.label), h('div', { class: 'desc' }, p.desc || ''));
  if (kind === 'camera' && selected) tile.append(h('span', { class: 'order' }, v.camera.indexOf(p.id) + 1));
  if (selected) pv.play(motion); else pv.still(motion);
  const start = () => pv.play(motion);
  const end = () => { if (!tile.classList.contains('selected')) pv.still(motion); };
  tile.addEventListener('mouseenter', start);
  tile.addEventListener('focus', start);
  tile.addEventListener('mouseleave', end);
  tile.addEventListener('blur', end);
  tile.addEventListener('click', () => {
    if (kind === 'styles') v.style = v.style === p.id ? 'none' : p.id;
    else if (list.includes(p.id)) list.splice(list.indexOf(p.id), 1);
    else {
      if (kind === 'camera' && list.length >= 2) list.shift();
      if (kind === 'effects' && list.length >= 3) list.shift();
      list.push(p.id);
    }
    renderPresets();
    updateVideoSummary();
  });
  return tile;
}

function renderPresets() {
  const grid = $('#preset-grid');
  const kind = state.tab;
  const list = kind === 'camera' ? state.presets.camera : kind === 'effects' ? state.presets.effects : state.presets.styles;
  for (const pv of tilePreviews) pv.stop();
  tilePreviews.clear();
  const focusedIdx = [...grid.children].indexOf(document.activeElement);
  grid.replaceChildren(...list.map((p) => presetTile(p, kind)));
  if (focusedIdx >= 0) grid.children[focusedIdx]?.focus({ preventScroll: true });
  $('#tab-hint').textContent = {
    camera: '카드에 마우스를 올리면 그 무빙을 미니 장면으로 보여줘요. 최대 2개까지 순서대로 이어집니다.',
    effects: '카드에 마우스를 올리면 이펙트를 미리 볼 수 있어요. 최대 3개까지 겹칠 수 있어요.',
    styles: '룩(Look)을 하나 고르세요. 카드 색감이 실제 톤의 대략적인 느낌이에요.',
  }[kind];
}

// 큰 미리보기: 지금 고른 카메라 무빙(순서대로) + 이펙트 + 스타일 조합
let hero = null;
function updateHero() {
  if (!hero) {
    hero = createPreview();
    $('#hero-stage').append(hero.el);
  }
  const find = (arr, id) => arr.find((x) => x.id === id);
  const cams = v.camera.map((id) => find(state.presets.camera, id)).filter(Boolean);
  const fx = v.effects.map((id) => find(state.presets.effects, id)).filter(Boolean);
  const st = v.style !== 'none' ? find(state.presets.styles, v.style) : null;
  const key = JSON.stringify([v.camera, v.effects, v.style]);
  if (hero.key !== key) {
    hero.key = key;
    hero.setEffects(v.effects);
    hero.setStyle(v.style);
    hero.play(v.camera.length ? v.camera : ['static']);
  }
  const parts = [cams.map((c) => c.label).join(' → '), fx.map((f) => f.label).join(' + '), st?.label].filter(Boolean);
  $('#hero-title').textContent = parts.length ? parts.join('  ·  ') : '고정 샷 (프리셋을 고르면 여기서 조합을 미리 볼 수 있어요)';
  $('#hero-desc').textContent = cams.length ? cams.map((c) => c.desc).join(' 이어서 ') : fx[0]?.desc || st?.desc || '아래 카메라 무빙 · 이펙트 · 스타일 카드에 마우스를 올려보세요.';
}

$$('#preset-tabs button').forEach((b) => b.addEventListener('click', () => {
  state.tab = b.dataset.tab;
  $$('#preset-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  renderPresets();
}));

function updateVideoSummary() {
  const sel = $('#v-selected');
  const label = (arr, id) => arr.find((x) => x.id === id)?.label || id;
  const chips = [
    ...v.camera.map((id, i) => ['🎥 ' + (i + 1) + '. ' + label(state.presets.camera, id), () => v.camera.splice(v.camera.indexOf(id), 1)]),
    ...v.effects.map((id) => ['💥 ' + label(state.presets.effects, id), () => v.effects.splice(v.effects.indexOf(id), 1)]),
    ...(v.style !== 'none' ? [['🎨 ' + label(state.presets.styles, v.style), () => (v.style = 'none')]] : []),
  ];
  sel.replaceChildren(...chips.map(([t, rm]) => h('span', { class: 'chip' }, t, h('button', { type: 'button', onclick: () => { rm(); renderPresets(); updateVideoSummary(); } }, '✕'))));
  $('#v-final').textContent = finalVideoPrompt() || '(프롬프트를 입력하세요)';
  if (state.presets.camera.length) updateHero();
  const m = state.videoModels.find((x) => x.id === $('#v-model').value);
  const est = estimateCost(m?.pricing_skus, { duration: $('#v-duration').value, resolution: $('#v-resolution').value, generate_audio: $('#v-audio').value === 'false' ? false : true });
  const n = Number($('#v-variations').value) || 1;
  $('#v-estimate').innerHTML = est ? `예상 비용 <b>$${(est.usd * n).toFixed(2)}</b> <small>($${est.per_second}/초)</small>` : m ? '예상 비용: 정보 없음' : '';
  const hint = [];
  if (v.last && !v.first) hint.push('끝 프레임만 쓰려면 시작 프레임도 넣는 걸 권장해요.');
  if (m?.description) hint.push(m.description.slice(0, 140));
  $('#v-model-hint').textContent = hint.join(' ');
}
function finalVideoPrompt() {
  const prompt = $('#v-prompt').value;
  if ($('#v-raw').checked) return prompt.trim();
  return composePrompt({ prompt, camera: v.camera, effects: v.effects, style: v.style });
}

function paintVideoFrames() {
  paintDrop($('#video-form .drop[data-slot=first]'), v.first, () => { v.first = null; paintVideoFrames(); });
  paintDrop($('#video-form .drop[data-slot=last]'), v.last, () => { v.last = null; paintVideoFrames(); });
  renderRefs($('#v-refs'), v.refs, paintVideoFrames);
  updateVideoSummary();
}
setupDrop($('#video-form .drop[data-slot=first]'), async (f) => { v.first = await fileToDataUrl(f); paintVideoFrames(); });
setupDrop($('#video-form .drop[data-slot=last]'), async (f) => { v.last = await fileToDataUrl(f); paintVideoFrames(); });
['input', 'change'].forEach((ev) => vForm.addEventListener(ev, updateVideoSummary));
$('#v-model').addEventListener('model-changed', () => { applyVideoModel('v'); updateVideoSummary(); });

async function enhance(btn, textarea, extra) {
  if (!textarea.value.trim()) return toast('먼저 아이디어를 적어주세요.', 'error');
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = '✨ 다듬는 중…';
  try {
    const r = await api('/api/enhance', { method: 'POST', body: { prompt: textarea.value, ...extra } });
    textarea.value = r.prompt;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    if (extra.camera) $('#v-raw').checked = true; // 강화된 프롬프트에 프리셋이 이미 녹아 있음
    updateVideoSummary();
    toast('프롬프트를 강화했어요. 프리셋 내용이 포함되어 "프리셋 무시"가 켜졌습니다.');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}
$('#v-enhance').addEventListener('click', (e) => enhance(e.currentTarget, $('#v-prompt'), { kind: 'video', camera: v.camera, effects: v.effects, style: v.style }));

vForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(vForm);
  const btn = $('#v-submit');
  btn.disabled = true;
  try {
    const audio = fd.get('generate_audio');
    const r = await api('/api/videos', {
      method: 'POST',
      body: {
        mode: v.first && v.last ? 'start-end' : v.first ? 'image-to-video' : 'text-to-video',
        model: fd.get('model'), prompt: fd.get('prompt'), raw_prompt: $('#v-raw').checked,
        camera: v.camera, effects: v.effects, style: v.style,
        duration: fd.get('duration'), resolution: fd.get('resolution'), aspect_ratio: fd.get('aspect_ratio'),
        generate_audio: audio === '' ? undefined : audio === 'true', seed: fd.get('seed'), variations: fd.get('variations'),
        first_frame: v.first, last_frame: v.last, references: v.refs,
      },
    });
    mergeJobs(r.jobs);
    toast(`${r.jobs.length}개 영상 생성을 시작했어요. 보통 1~5분 걸립니다.`);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// ------------------------------------------------------------------ 이미지 스튜디오
const iForm = $('#image-form');
function applyImageModel() {
  const m = state.imageModels.find((x) => x.id === $('#i-model').value);
  fillSelect($('#i-aspect'), m?.supported_aspect_ratios?.length ? m.supported_aspect_ratios : DEF_AR);
  fillSelect($('#i-resolution'), m?.supported_resolutions || [], { auto: '기본' });
  $('#i-resolution').value = '';
}
$('#i-model').addEventListener('model-changed', applyImageModel);
$('#i-enhance').addEventListener('click', (e) => enhance(e.currentTarget, $('#i-prompt'), { kind: 'image', style: $('#i-style').value }));
const paintImageRefs = () => renderRefs($('#i-refs'), state.image.refs, paintImageRefs);
iForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(iForm);
  const btn = $('button[type=submit]', iForm);
  btn.disabled = true;
  try {
    const r = await api('/api/images', {
      method: 'POST',
      body: { model: fd.get('model'), prompt: fd.get('prompt'), style: fd.get('style'), aspect_ratio: fd.get('aspect_ratio'), resolution: fd.get('resolution'), count: fd.get('count'), references: state.image.refs },
    });
    mergeJobs(r.jobs);
    toast('이미지를 생성하고 있어요.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// ------------------------------------------------------------------ 립싱크
const lForm = $('#lipsync-form');
const L = state.lipsync;
function paintLipsync() {
  paintDrop($('#lipsync-form .drop[data-slot=portrait]'), L.portrait, () => { L.portrait = null; paintLipsync(); });
  paintDrop($('#lipsync-form .drop[data-slot=audio]'), L.audio, () => { L.audio = null; paintLipsync(); }, { audioName: L.audioName });
  const m = state.videoModels.find((x) => x.id === $('#l-model').value);
  const est = estimateCost(m?.pricing_skus, { duration: $('#l-duration').value, resolution: $('#l-resolution').value, generate_audio: true });
  $('#l-estimate').innerHTML = est ? `예상 비용 <b>$${est.usd.toFixed(2)}</b>` : '';
}
setupDrop($('#lipsync-form .drop[data-slot=portrait]'), async (f) => { L.portrait = await fileToDataUrl(f); paintLipsync(); });
setupDrop($('#lipsync-form .drop[data-slot=audio]'), async (f) => {
  if (f.size > 25 * 1024 * 1024) return toast('음성 파일은 25MB 이하로 올려주세요.', 'error');
  L.audio = await fileToDataUrl(f); L.audioName = f.name; paintLipsync();
});
$('#l-model').addEventListener('model-changed', () => { applyVideoModel('l'); paintLipsync(); });
lForm.addEventListener('change', paintLipsync);
lForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!L.portrait || !L.audio) return toast('인물 사진과 음성 파일을 모두 넣어주세요.', 'error');
  const fd = new FormData(lForm);
  const btn = $('button[type=submit]', lForm);
  btn.disabled = true;
  try {
    const prompt = (fd.get('prompt') || '').trim() || 'The person speaks naturally to the camera.';
    const r = await api('/api/videos', {
      method: 'POST',
      body: {
        mode: 'lipsync', model: fd.get('model'), raw_prompt: true,
        prompt: `${prompt}\nThe person's lips are perfectly synchronized with the provided audio track. Natural facial expressions, subtle head movement.`,
        duration: fd.get('duration'), resolution: fd.get('resolution'), aspect_ratio: fd.get('aspect_ratio'), generate_audio: true,
        first_frame: L.portrait, audio_reference: L.audio,
      },
    });
    mergeJobs(r.jobs);
    toast('토킹 영상 생성을 시작했어요.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// ------------------------------------------------------------------ 결과 카드
function mergeJobs(list) {
  for (const j of list) {
    const i = state.jobs.findIndex((x) => x.id === j.id);
    if (i >= 0) state.jobs[i] = j;
    else state.jobs.unshift(j);
  }
  renderFeeds();
  schedulePoll();
}
const isActive = (j) => ['queued', 'submitting', 'pending', 'in_progress'].includes(j.status);
const STATUS_KO = { queued: '대기', submitting: '제출 중', pending: '대기열', in_progress: '생성 중', completed: '완료', failed: '실패' };
const MODE_KO = { 'text-to-video': '텍스트→영상', 'image-to-video': '이미지→영상', 'start-end': '시작·끝 프레임', lipsync: '립싱크', image: '이미지', video: '영상' };

function card(j) {
  const media = h('div', { class: 'media' });
  if (j.status === 'completed' && j.output) {
    if (j.kind === 'video') {
      const vid = h('video', { src: j.output, muted: true, loop: true, playsinline: true, preload: 'metadata' });
      media.addEventListener('mouseenter', () => vid.play().catch(() => {}));
      media.addEventListener('mouseleave', () => vid.pause());
      media.append(vid);
    } else media.append(h('img', { src: j.output, alt: j.prompt || '', loading: 'lazy' }));
    media.addEventListener('click', () => openViewer(j));
  } else if (isActive(j)) {
    const elapsed = Math.round((Date.now() - j.created_at) / 1000);
    media.append(h('div', { class: 'shimmer' }), h('div', { class: 'pending' }, h('div', { class: 'spinner' }), `${STATUS_KO[j.status]} · ${fmtSec(elapsed)}`));
  } else {
    const thumb = j.inputs?.first_frame;
    if (thumb) media.append(h('img', { src: thumb, alt: '', style: 'opacity:.35' }));
    media.append(h('div', { class: 'pending', style: 'position:absolute' }, '⚠️ 실패'));
  }
  media.append(h('span', { class: 'badge' }, MODE_KO[j.mode] || j.kind));
  if (j.favorite) media.append(h('span', { class: 'fav' }, '★'));

  const p = j.params || {};
  const meta = [shortModel(p.model), p.duration && `${p.duration}s`, p.resolution, p.aspect_ratio,
    j.cost != null ? `$${Number(j.cost).toFixed(3)}` : j.estimate ? `≈$${j.estimate.usd.toFixed(2)}` : null,
    new Date(j.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })].filter(Boolean);

  const actions = h('div', { class: 'actions' });
  if (j.status === 'completed' && j.output) {
    actions.append(h('a', { href: j.output + '?download=1', download: '' }, '⬇ 다운로드'));
    if (j.kind === 'video') {
      actions.append(h('button', { type: 'button', title: '마지막 프레임을 다음 샷의 시작 프레임으로', onclick: () => continueFrom(j) }, '⏭ 이어서 만들기'));
    } else {
      actions.append(h('button', { type: 'button', onclick: () => animate(j) }, '🎬 영상으로 만들기'));
      actions.append(h('button', { type: 'button', onclick: () => useAsRef(j) }, '＋ 레퍼런스'));
    }
  }
  actions.append(h('button', { type: 'button', onclick: () => remix(j) }, '♻ 리믹스'));
  if (j.status === 'failed') actions.append(h('button', { type: 'button', onclick: () => retry(j) }, j.timed_out ? '↻ 다시 확인' : '↻ 재시도'));
  actions.append(h('button', { type: 'button', onclick: () => toggleFav(j) }, j.favorite ? '★' : '☆'));
  if (!isActive(j)) actions.append(h('button', { type: 'button', class: 'danger', onclick: () => del(j) }, '삭제'));

  return h('article', { class: 'card', 'data-id': j.id },
    media,
    h('div', { class: 'body' },
      h('div', { class: 'prompt', title: j.final_prompt }, j.prompt || j.final_prompt || '(프롬프트 없음)'),
      h('div', { class: 'meta' }, ...meta.map((m) => h('span', {}, m))),
      j.error ? h('div', { class: 'err' }, j.error) : null,
      j.last_poll_error && isActive(j) ? h('div', { class: 'hint' }, '상태 확인 재시도 중: ' + j.last_poll_error.slice(0, 120)) : null,
      actions));
}
const shortModel = (id) => (id || '').split('/').pop();
const fmtSec = (s) => (s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`);

function renderFeeds() {
  const jobs = state.jobs;
  const put = (el, list) => {
    // 재생 중인 비디오가 끊기지 않도록 변하지 않은 카드는 유지
    const sig = (j) => [j.id, j.status, j.favorite, j.error, isActive(j) ? Math.floor((Date.now() - j.created_at) / 5000) : 0].join('|');
    const old = new Map($$(':scope > .card', el).map((c) => [c.dataset.id, c]));
    const next = list.map((j) => {
      const c = old.get(j.id);
      if (c && c.dataset.sig === sig(j)) return c;
      const n = card(j);
      n.dataset.sig = sig(j);
      return n;
    });
    el.replaceChildren(...next);
  };
  if (state.view === 'video') put($('#video-feed'), jobs.filter((j) => j.kind === 'video' && j.mode !== 'lipsync').slice(0, 12));
  if (state.view === 'image') put($('#image-feed'), jobs.filter((j) => j.kind === 'image').slice(0, 12));
  if (state.view === 'lipsync') put($('#lipsync-feed'), jobs.filter((j) => j.mode === 'lipsync').slice(0, 12));
  if (state.view === 'library') {
    const { filter, q } = state.lib;
    const list = jobs.filter((j) =>
      (filter === 'all' || (filter === 'video' && j.kind === 'video') || (filter === 'image' && j.kind === 'image') || (filter === 'active' && isActive(j)) || (filter === 'fav' && j.favorite)) &&
      (!q || (j.prompt + ' ' + j.final_prompt).toLowerCase().includes(q.toLowerCase())));
    put($('#library-feed'), list);
    const total = jobs.reduce((s, j) => s + (Number(j.cost) || 0), 0);
    $('#lib-total').textContent = `${list.length}개 · 누적 비용 $${total.toFixed(2)}`;
  }
  const n = jobs.filter(isActive).length;
  $('#active-count').hidden = !n;
  $('#active-count').textContent = n;
}
$$('#lib-filters button').forEach((b) => b.addEventListener('click', () => {
  state.lib.filter = b.dataset.f;
  $$('#lib-filters button').forEach((x) => x.classList.toggle('active', x === b));
  renderFeeds();
}));
$('#lib-search').addEventListener('input', (e) => { state.lib.q = e.target.value; renderFeeds(); });

function openViewer(j) {
  const body = $('#viewer .viewer-body');
  body.replaceChildren(
    j.kind === 'video' ? h('video', { src: j.output, controls: true, autoplay: true, loop: true, playsinline: true }) : h('img', { src: j.output, alt: '' }),
    h('div', { class: 'vp' }, j.final_prompt));
  $('#viewer').showModal();
}
$('#viewer').addEventListener('close', () => $('#viewer .viewer-body').replaceChildren());

async function continueFrom(j) {
  try {
    v.first = await captureFrame(j.output, 'end');
    v.last = null;
    paintVideoFrames();
    show('video');
    $('#v-prompt').focus();
    toast('마지막 프레임을 시작 프레임으로 넣었어요. 다음 장면을 적어보세요.');
  } catch (e) {
    toast(e.message, 'error');
  }
}
function animate(j) {
  v.first = j.output;
  paintVideoFrames();
  show('video');
  if (!$('#v-prompt').value.trim()) $('#v-prompt').value = j.prompt || '';
  updateVideoSummary();
  toast('이미지를 시작 프레임으로 넣었어요. 카메라 무빙을 골라 영상을 만들어보세요.');
}
function useAsRef(j) {
  if (v.refs.length >= 4) return toast('레퍼런스는 최대 4장입니다.', 'error');
  v.refs.push(j.output);
  paintVideoFrames();
  toast('영상 레퍼런스에 추가했어요.');
}
function remix(j) {
  const p = j.params || {};
  if (j.kind === 'image') {
    show('image');
    $('#i-model').value = p.model; applyImageModel();
    $('#i-prompt').value = j.prompt;
    $('#i-style').value = j.ui?.style || 'none';
    if (p.aspect_ratio) $('#i-aspect').value = p.aspect_ratio;
    state.image.refs = (j.inputs.references || []).filter(Boolean);
    paintImageRefs();
    return;
  }
  if (j.mode === 'lipsync') {
    show('lipsync');
    if (p.model) { $('#l-model').value = p.model; applyVideoModel('l'); }
    L.portrait = j.inputs.first_frame; L.audio = j.inputs.audio_reference; L.audioName = '이전 음성';
    $('#l-prompt').value = (j.prompt || '').split('\n')[0];
    paintLipsync();
    return;
  }
  show('video');
  if (p.model) { $('#v-model').value = p.model; applyVideoModel('v'); }
  $('#v-prompt').value = j.prompt;
  $('#v-raw').checked = !!j.ui?.raw_prompt;
  v.camera = [...(j.ui?.camera || [])]; v.effects = [...(j.ui?.effects || [])]; v.style = j.ui?.style || 'none';
  v.first = j.inputs.first_frame; v.last = j.inputs.last_frame; v.refs = (j.inputs.references || []).filter(Boolean);
  for (const [k, id] of [['duration', '#v-duration'], ['resolution', '#v-resolution'], ['aspect_ratio', '#v-aspect']]) if (p[k] != null) $(id).value = String(p[k]);
  $('#v-audio').value = p.generate_audio == null ? '' : String(p.generate_audio);
  $('#v-seed').value = p.seed ?? '';
  renderPresets();
  paintVideoFrames();
  toast('설정을 불러왔어요.');
}
async function retry(j) {
  try { mergeJobs([(await api(`/api/jobs/${j.id}/retry`, { method: 'POST' })).job]); } catch (e) { toast(e.message, 'error'); }
}
async function toggleFav(j) {
  try { mergeJobs([(await api(`/api/jobs/${j.id}`, { method: 'PATCH', body: { favorite: !j.favorite } })).job]); } catch (e) { toast(e.message, 'error'); }
}
async function del(j) {
  if (!confirm('이 결과를 삭제할까요? 파일도 함께 지워집니다.')) return;
  try {
    await api(`/api/jobs/${j.id}`, { method: 'DELETE' });
    state.jobs = state.jobs.filter((x) => x.id !== j.id);
    renderFeeds();
  } catch (e) { toast(e.message, 'error'); }
}

// ------------------------------------------------------------------ 폴링
let pollTimer = null;
function schedulePoll() {
  clearTimeout(pollTimer);
  const active = state.jobs.some(isActive);
  pollTimer = setTimeout(refreshJobs, active ? 3000 : 30000);
}
async function refreshJobs() {
  try {
    const before = new Map(state.jobs.map((j) => [j.id, j.status]));
    state.jobs = (await api('/api/jobs')).data;
    for (const j of state.jobs) {
      const was = before.get(j.id);
      if (was && was !== j.status && j.status === 'completed') toast(`✅ ${j.kind === 'video' ? '영상' : '이미지'} 완성: ${(j.prompt || '').slice(0, 40)}`);
      if (was && was !== j.status && j.status === 'failed') toast(`❌ 실패: ${j.error || ''}`.slice(0, 200), 'error');
    }
    renderFeeds();
  } catch {}
  schedulePoll();
}

// ------------------------------------------------------------------ 설정
async function loadStatus() {
  state.status = await api('/api/status');
  const s = state.status;
  const el = $('#key-status');
  el.className = 'key-status ' + (s.has_key ? 'ok' : 'bad');
  el.textContent = s.has_key ? `API 키 연결됨 (${s.key_source === 'env' ? '.env' : '설정'})` : 'API 키 없음 — 클릭해서 설정';
  $('#s-key-hint').textContent = s.has_key ? `현재: ${s.key_hint} (${s.key_source === 'env' ? '.env 에서' : '설정에서'})` : '아직 키가 없습니다.';
  $('#s-base').value = s.base_url;
  $('#s-enhancer').value = s.enhancer_model;
}
$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { base_url: $('#s-base').value, enhancer_model: $('#s-enhancer').value };
  if ($('#s-key').value.trim()) body.api_key = $('#s-key').value.trim();
  try {
    await api('/api/settings', { method: 'POST', body });
    $('#s-key').value = '';
    await loadStatus();
    await loadModels(true);
    toast('저장했어요.');
  } catch (err) { toast(err.message, 'error'); }
});
$('#s-clear-key').addEventListener('click', async () => {
  await api('/api/settings', { method: 'POST', body: { api_key: null } });
  await loadStatus();
  toast('저장된 키를 삭제했어요. (.env 의 키는 남아있을 수 있음)');
});
$('#s-refresh').addEventListener('click', async () => { await loadModels(true); toast(`영상 모델 ${state.videoModels.length}개 · 이미지 모델 ${state.imageModels.length}개`); });

async function loadModels(refresh = false) {
  const q = refresh ? '?refresh=1' : '';
  const [vm, im] = await Promise.allSettled([api('/api/models/video' + q), api('/api/models/image' + q)]);
  state.videoModels = vm.status === 'fulfilled' ? vm.value.data : [];
  state.imageModels = im.status === 'fulfilled' ? im.value.data : [];
  if (vm.status === 'rejected') toast('영상 모델 목록 실패: ' + vm.reason.message, 'error');
  modelOptions($('#v-model'), state.videoModels);
  modelOptions($('#l-model'), state.videoModels, (m) => m.supports_audio_reference);
  modelOptions($('#i-model'), state.imageModels);
  applyVideoModel('v');
  applyVideoModel('l');
  applyImageModel();
  updateVideoSummary();
  paintLipsync();
}

// ------------------------------------------------------------------ 시작
(async function init() {
  try {
    installFilters();
    state.presets = await api('/api/presets');
    $('#i-style').replaceChildren(...state.presets.styles.map((s) => h('option', { value: s.id }, s.label)));
    renderPresets();
    paintVideoFrames();
    paintImageRefs();
    await loadStatus();
    await loadModels();
    state.jobs = (await api('/api/jobs')).data;
    const initial = location.hash.slice(1);
    show(['video', 'image', 'lipsync', 'library', 'settings'].includes(initial) ? initial : state.status.has_key ? 'video' : 'settings');
    schedulePoll();
  } catch (e) {
    toast('초기화 실패: ' + e.message, 'error');
  }
})();
