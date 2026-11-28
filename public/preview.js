// 카메라 무빙 미리보기 엔진
// 여러 겹(하늘·구름·산·마을·인물·전경·창틀)으로 된 미니 장면을 가상 카메라로 촬영한다.
// 카메라 위치(x,y,z)·회전(yaw,pitch,roll)·줌·초점을 시간 함수로 정의하면, 각 레이어의 깊이에 따라
// 원근 시차(parallax)·확대·피사계심도·모션블러를 계산해 Web Animations 키프레임으로 재생한다.
// 그래서 "돌리 인(카메라 이동)"과 "줌(렌즈)"처럼 비슷해 보이는 무빙의 차이가 눈에 보인다.

const SVGNS = 'http://www.w3.org/2000/svg';
const W = 800, H = 200, P = 160;                 // 레이어 좌표계: 무대(화면)는 x 320..480, y 50..150
const HORIZON = 112;
const DEPTH = { sky: 60, clouds: 30, far: 12, mid: 5, boom: 6, subj: 2.5, fg: 1.2, frame: 1.0 };
const PANMULT = { sky: 1, clouds: 1, far: 1, mid: 2, fg: 3 };   // 오빗/트래킹 시 반복 배경이 흐르는 배수
const LAYERS = ['sky', 'clouds', 'far', 'mid', 'boom', 'subj', 'fg', 'frame'];
const K = 40;

// ------------------------------------------------------------------ 보조 함수
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const E = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);    // ease-in-out cubic
const hold = (t, end = 0.8) => clamp(t / end);                                 // 끝에서 잠깐 멈춤
const seg = (t, a, b) => clamp((t - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const wob = (t, f, ph) => Math.sin(TAU * f * t + ph);

// ------------------------------------------------------------------ 무빙 정의 (t: 0→1)
export const MOTIONS = {
  static: { dur: 3200, fn: (t) => ({ subjYaw: wob(t, 1, 0) * 22, subjY: Math.abs(wob(t, 1, 0)) * 0.03 }) },
  dolly_in: { dur: 3200, fn: (t) => ({ z: 1.35 * E(hold(t)) }) },
  dolly_out: { dur: 3200, fn: (t) => ({ z: -1.3 * E(hold(t)) }) },
  crash_zoom_in: { dur: 2200, fn: (t) => ({ zoom: 1 + 1.9 * E(seg(t, 0.28, 0.42)) }) },
  crash_zoom_out: { dur: 2200, fn: (t) => ({ zoom: 2.9 - 1.9 * E(seg(t, 0.28, 0.42)) }) },
  dolly_zoom: { dur: 3600, fn: (t) => { const z = 1.6 * E(hold(t)); return { z, zoom: (2.5 - z) / 2.5 }; } },
  orbit_360: { dur: 4800, fn: (t) => ({ pan: t, subjYaw: -360 * t }) },
  arc_left: { dur: 3200, fn: (t) => { const a = E(hold(t)); return { pan: -0.22 * a, subjYaw: 55 * a }; } },
  arc_right: { dur: 3200, fn: (t) => { const a = E(hold(t)); return { pan: 0.22 * a, subjYaw: -55 * a }; } },
  crane_up: { dur: 3400, fn: (t) => { const a = E(hold(t)); return { y: 1.7 * a, pitch: -10 * a }; } },
  crane_down: { dur: 3400, fn: (t) => { const a = 1 - E(hold(t)); return { y: 1.7 * a, pitch: -10 * a }; } },
  tilt_up: { dur: 3200, fn: (t) => ({ pitch: -30 * (1 - E(hold(t))) }) },
  pan_left: { dur: 3400, fn: (t) => ({ yaw: lerp(55, -55, E(hold(t))) }) },
  pan_right: { dur: 3400, fn: (t) => ({ yaw: lerp(-55, 55, E(hold(t))) }) },
  whip_pan: { dur: 2200, fn: (t) => ({ yaw: 160 * (1 - E(seg(t, 0.3, 0.48))) }) },
  fpv_drone: { dur: 2600, fn: (t) => ({ z: 2.05 * t, x: wob(t, 1, 0) * 0.55, y: -0.15 + 0.22 * wob(t, 1.5, 1), roll: -wob(t, 1, 0) * 16 }) },
  aerial_pullback: { dur: 3800, fn: (t) => { const a = E(hold(t)); return { z: -2.3 * a, y: 1.5 * a, pitch: -12 * a }; } },
  bullet_time: { dur: 4200, fn: (t) => { const a = E(hold(t, 0.9)); return { pan: lerp(-0.16, 0.16, a), subjYaw: lerp(60, -60, a), freeze: true }; } },
  handheld: { dur: 3000, fn: (t) => ({ x: 0.05 * wob(t, 2, 0) + 0.03 * wob(t, 5, 1), y: 0.05 * wob(t, 3, 2) + 0.02 * wob(t, 7, 0), roll: 1.4 * wob(t, 2, 1) + 0.6 * wob(t, 5, 3) }) },
  snorricam: { dur: 2400, fn: (t) => ({ lockSubj: true, x: 0.4 * wob(t, 1, 0), y: 0.18 * Math.abs(wob(t, 2, 0)), roll: 8 * wob(t, 1, 0.5) }) },
  low_angle_hero: { dur: 3400, fn: (t) => { const a = E(hold(t)); return { y: -0.75, pitch: 20, z: 0.75 * a }; } },
  top_down: { dur: 4200, fn: (t) => { const a = E(hold(t, 0.9)); return { y: 2.4 * a, pitch: -30 * a, roll: 16 * a, zoom: 1 + 0.15 * a }; } },
  lens_fly_through: { dur: 3200, fn: (t) => ({ frame: true, z: 1.75 * E(hold(t)) }) },
  rack_focus: { dur: 3000, fn: (t) => ({ focus: lerp(1.2, 2.5, E(seg(t, 0.3, 0.6))), dof: 9 }) },
  robo_arm: { dur: 2800, fn: (t) => { const a = E(seg(t, 0.05, 0.6)); return { pan: 0.26 * a, subjYaw: -75 * a, z: 0.85 * a, y: lerp(0.7, -0.3, a), pitch: lerp(-8, 8, a) }; } },
  tracking: { dur: 3600, fn: (t) => ({ pan: t, walk: t }) },
  follow: { dur: 3200, fn: (t) => { const z = 0.95 * t; return { z, subjZ: z, walk: t, subjYaw: 180 }; } },
};

function camAt(fn, t) {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, zoom: 1, focus: null, dof: 2.2, pan: 0, subjX: 0, subjY: 0, subjZ: 0, subjYaw: 0, lockSubj: false, frame: false, walk: null, ...fn(t) };
}

function layerState(name, c) {
  const isS = name === 'subj';
  if (isS && c.lockSubj) return { tx: 0, ty: 0, s: 1, roll: 0, yaw: c.subjYaw, op: 1, blur: 0, u: null };
  const d = DEPTH[name];
  const D = Math.max(0.12, d + (isS ? c.subjZ : 0) - c.z);
  const s = c.zoom * (d / D);
  let subjY = isS ? c.subjY : 0;
  if (isS && c.walk != null) subjY += Math.abs(Math.sin(c.walk * TAU * 4)) * 0.045;
  const tx = c.zoom * ((isS ? c.subjX : 0) - c.x) * K / D - c.zoom * c.yaw;
  const ty = c.zoom * (c.y - subjY) * K / D + c.zoom * c.pitch;
  const f = c.focus ?? Math.max(0.3, 2.5 - c.z);
  const far = name === 'sky' || name === 'clouds';
  const blur = Math.min(7, Math.abs(1 / D - 1 / f) * c.dof * (far ? 0.4 : 1));
  let op = name === 'fg' || isS || name === 'frame' ? clamp((D - 0.12) / 0.3) : 1;
  if (name === 'frame' && !c.frame) op = 0;
  return { tx, ty, s, roll: c.roll, yaw: isS ? c.subjYaw : 0, op, blur, u: PANMULT[name] ? c.pan * PANMULT[name] : null };
}

/** 무빙 목록(순서대로 이어 붙임) → 레이어별 키프레임 */
export function buildKeyframes(ids) {
  const segs = ids.map((id) => MOTIONS[id] || MOTIONS.static);
  const total = segs.reduce((a, s) => a + s.dur, 0);
  const out = Object.fromEntries(LAYERS.map((n) => [n, []]));
  let start = 0;
  for (const sg of segs) {
    const N = Math.max(16, Math.round(sg.dur / 45));
    const dt = sg.dur / N;
    const prev = {};
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const c = camAt(sg.fn, t);
      const offset = (start + t * sg.dur) / total;
      for (const name of LAYERS) {
        const st = layerState(name, c);
        const p = prev[name];
        // 모션 블러: 화면상 이동 속도에 비례
        let mb = 0;
        if (p) {
          const dx = st.tx - p.tx + (st.u != null ? -(st.u - p.u) * P : 0);
          const v = Math.hypot(dx, st.ty - p.ty) / dt + Math.abs(st.s - p.s) / dt * 60;
          mb = Math.min(7, Math.max(0, v * 6 - 0.15));
        }
        st.mb = mb;
        // 반복 배경 경계를 넘으면 같은 시점에 두 프레임을 넣어 이음매 없이 순환
        if (p && st.u != null && Math.floor(st.u) !== Math.floor(p.u)) {
          const up = st.u > p.u;
          const b = up ? Math.floor(st.u) : Math.floor(p.u);
          const a = (b - p.u) / (st.u - p.u);
          const mid = interp(p, st, a);
          const o = lerp(p.offset, offset, a);
          out[name].push(frame(name, { ...mid, frac: up ? 1 : 0 }, o));
          out[name].push(frame(name, { ...mid, frac: up ? 0 : 1 }, o));
        }
        st.offset = offset;
        out[name].push(frame(name, { ...st, frac: st.u != null ? st.u - Math.floor(st.u) : 0 }, offset));
        prev[name] = st;
      }
    }
    start += sg.dur;
  }
  return { frames: out, duration: total };
}
function interp(a, b, t) {
  const o = {};
  for (const k of ['tx', 'ty', 's', 'roll', 'yaw', 'op', 'blur', 'mb']) o[k] = lerp(a[k], b[k], t);
  return o;
}
function frame(name, st, offset) {
  const tx = st.tx - st.frac * P;
  const f = {
    offset,
    transform: `translate(${(tx / W * 100).toFixed(3)}%, ${(st.ty / H * 100).toFixed(3)}%) scale(${st.s.toFixed(4)}) rotate(${st.roll.toFixed(2)}deg)` + (name === 'subj' ? ` rotateY(${st.yaw.toFixed(1)}deg)` : ''),
    filter: `blur(${(st.blur + st.mb).toFixed(2)}px)`,
    opacity: st.op.toFixed(3),
  };
  if (name === 'boom') delete f.filter;
  return f;
}

// ------------------------------------------------------------------ 장면 그리기
function periodic(fnPeriod) {
  let s = '';
  for (let k = 0; k < W / P; k++) s += fnPeriod(k * P);
  return s;
}
function ridge(base, amp, parts, phase) {
  let d = `M0,${H}`;
  for (let x = 0; x <= W; x += 4) {
    let y = base;
    parts.forEach(([n, a], i) => (y -= a * Math.sin(TAU * n * x / P + phase + i * 1.7)));
    d += ` L${x},${(y - amp).toFixed(1)}`;
  }
  return d + ` L${W},${H} Z`;
}
const svgOpen = `<svg xmlns="${SVGNS}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;

const ART = {
  sky: `${svgOpen}<defs><linearGradient id="pvsky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0d1430"/><stop offset=".33" stop-color="#2c3470"/><stop offset=".5" stop-color="#9a5a86"/>
      <stop offset=".57" stop-color="#f29a6a"/><stop offset="1" stop-color="#f7c58f"/></linearGradient>
      <radialGradient id="pvsun"><stop offset="0" stop-color="#fff4d6"/><stop offset=".35" stop-color="#ffd59a" stop-opacity=".9"/><stop offset="1" stop-color="#ff9a5c" stop-opacity="0"/></radialGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#pvsky)"/>
      ${periodic((o) => `<circle cx="${o + 112}" cy="${HORIZON - 7}" r="26" fill="url(#pvsun)"/><circle cx="${o + 112}" cy="${HORIZON - 7}" r="6.5" fill="#fff1d0"/>
        ${[[20, 58], [60, 64], [95, 55], [140, 61], [35, 70]].map(([x, y]) => `<circle cx="${o + x}" cy="${y}" r=".5" fill="#fff" opacity=".7"/>`).join('')}`)}</svg>`,
  clouds: `${svgOpen}${periodic((o) => `<g fill="#ffd6c2" opacity=".28"><ellipse cx="${o + 30}" cy="78" rx="18" ry="2.6"/><ellipse cx="${o + 42}" cy="76" rx="10" ry="2.4"/>
      <ellipse cx="${o + 118}" cy="88" rx="22" ry="2.2"/><ellipse cx="${o + 128}" cy="86.5" rx="9" ry="2"/></g>`)}</svg>`,
  far: `${svgOpen}<defs><linearGradient id="pvmtn" x1="0" y1="0" x2="0" y2="1"><stop offset=".4" stop-color="#6b4f8f"/><stop offset=".6" stop-color="#3a2f63"/></linearGradient></defs>
      <path d="${ridge(HORIZON, 9, [[1, 4], [3, 3], [5, 1.5]], 0.3)}" fill="#8a6597" opacity=".55"/>
      <path d="${ridge(HORIZON, 3, [[2, 5], [1, 4], [6, 1.4]], 2.1)}" fill="url(#pvmtn)"/></svg>`,
  mid: `${svgOpen}<defs><linearGradient id="pvgnd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2244"/><stop offset=".25" stop-color="#16122a"/><stop offset="1" stop-color="#0a0812"/></linearGradient></defs>
      <rect x="0" y="${HORIZON}" width="${W}" height="${H - HORIZON}" fill="url(#pvgnd)"/>
      ${periodic((o) => [[8, 9], [20, 13], [27, 8], [52, 11], [128, 15], [137, 10], [150, 12]].map(([x, h]) => `<path d="M${o + x - h * 0.28},${HORIZON + 0.5} L${o + x},${HORIZON - h} L${o + x + h * 0.28},${HORIZON + 0.5}Z" fill="#1c1733"/>`).join('') +
        `<rect x="${o + 64}" y="${HORIZON - 7}" width="11" height="7.5" fill="#211b3a"/><path d="M${o + 63},${HORIZON - 7} L${o + 69.5},${HORIZON - 11.5} L${o + 76},${HORIZON - 7}Z" fill="#211b3a"/>
         <rect x="${o + 66.5}" y="${HORIZON - 5}" width="2" height="2" fill="#ffcf7a"/><rect x="${o + 70.5}" y="${HORIZON - 5}" width="2" height="2" fill="#ffcf7a" opacity=".7"/>
         <rect x="${o + 92}" y="${HORIZON - 14}" width="1" height="14" fill="#1c1733"/><circle cx="${o + 92.5}" cy="${HORIZON - 14}" r="1.6" fill="#ffe2a8"/><circle cx="${o + 92.5}" cy="${HORIZON - 14}" r="5" fill="#ffd28a" opacity=".18"/>
         <path d="M${o + 40},${HORIZON + 6} h28 M${o + 100},${HORIZON + 15} h34 M${o + 10},${HORIZON + 26} h40" stroke="#3b3160" stroke-width=".6" opacity=".6"/>`)}</svg>`,
  boom: `${svgOpen}<defs><radialGradient id="pvboom"><stop offset="0" stop-color="#fff6c8"/><stop offset=".25" stop-color="#ffb347"/><stop offset=".6" stop-color="#ff5a1f" stop-opacity=".8"/><stop offset="1" stop-color="#ff3d00" stop-opacity="0"/></radialGradient></defs>
      <g class="pv-boom"><ellipse cx="${W / 2 + 22}" cy="${HORIZON - 8}" rx="34" ry="30" fill="url(#pvboom)"/></g></svg>`,
  subj: `${svgOpen}<defs><linearGradient id="pvbody" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#cfc6e4"/><stop offset=".65" stop-color="#f6efe8"/><stop offset="1" stop-color="#ffb98a"/></linearGradient>
      <linearGradient id="pvgem" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9fbff"/><stop offset="1" stop-color="#5b7cff"/></linearGradient></defs>
      <ellipse class="pv-shadow" cx="${W / 2}" cy="128.6" rx="9" ry="1.5" fill="#000" opacity=".5"/>
      <g class="pv-figure"><circle cx="${W / 2}" cy="95.3" r="4.3" fill="url(#pvbody)"/>
        <path d="M${W / 2 - 7},104 Q${W / 2},100 ${W / 2 + 7},104 L${W / 2 + 9},117 L${W / 2 + 6.4},117.4 L${W / 2 + 5.2},109 L${W / 2 + 4.4},128 L${W / 2 + 1},128 L${W / 2},117.5 L${W / 2 - 1},128 L${W / 2 - 4.4},128 L${W / 2 - 5.2},109 L${W / 2 - 6.4},117.4 L${W / 2 - 9},117 Z" fill="url(#pvbody)"/></g>
      <g class="pv-figure2" opacity="0"><path d="M${W / 2},90 L${W / 2 + 9},108 L${W / 2},128 L${W / 2 - 9},108 Z" fill="url(#pvgem)"/><path d="M${W / 2},90 L${W / 2 + 3},108 L${W / 2},128 L${W / 2 - 3},108Z" fill="#fff" opacity=".35"/></g></svg>`,
  fg: `${svgOpen}${periodic((o) => `<g fill="#07060c">
      <path d="M${o + 8},152 C${o + 2},134 ${o - 6},124 ${o - 10},116 C${o + 2},126 ${o + 8},136 ${o + 12},150 C${o + 12},132 ${o + 16},118 ${o + 22},108 C${o + 20},124 ${o + 18},138 ${o + 17},151 C${o + 22},138 ${o + 32},130 ${o + 40},126 C${o + 30},136 ${o + 26},144 ${o + 24},152Z"/>
      <ellipse cx="${o + 142}" cy="151" rx="17" ry="9"/><ellipse cx="${o + 128}" cy="153" rx="9" ry="5"/>
      <rect x="${o}" y="148" width="${P}" height="${H - 148}"/>
      ${[50, 58, 63, 90, 97, 110].map((x) => `<path d="M${o + x},149 l1.2,-5 l1,5 l1.4,-3.5 l.8,3.5Z"/>`).join('')}</g>`)}</svg>`,
  frame: `${svgOpen}<path fill-rule="evenodd" fill="#0b0912" d="M0,0 H${W} V${H} H0Z M${W / 2 - 46},68 h92 v66 h-92Z"/>
      <path fill="none" stroke="#3d3456" stroke-width="2" d="M${W / 2 - 46},68 h92 v66 h-92Z"/>
      <path fill="none" stroke="#231d36" stroke-width="5" d="M${W / 2 - 51},63 h102 v76 h-102Z"/></svg>`,
};

let template = null;
function buildTemplate() {
  const root = document.createElement('div');
  root.className = 'pv';
  const cam = document.createElement('div');
  cam.className = 'pv-cam';
  for (const name of LAYERS) {
    const l = document.createElement('div');
    l.className = `pv-layer pv-${name}`;
    l.dataset.layer = name;
    l.innerHTML = ART[name];
    cam.append(l);
  }
  root.append(cam);
  const fx = document.createElement('div');
  fx.className = 'pv-fx';
  for (let i = 0; i < 26; i++) {
    const p = document.createElement('i');
    const r = (n) => ((Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1 + 1) % 1; // 결정적 난수
    p.style.cssText = `--x:${(r(1) * 100).toFixed(1)}%;--y:${(r(2) * 100).toFixed(1)}%;--d:${(-r(3) * 3).toFixed(2)}s;--s:${(0.6 + r(4) * 0.9).toFixed(2)};--a:${(r(5) * 360).toFixed(0)}deg`;
    fx.append(p);
  }
  root.append(fx);
  root.insertAdjacentHTML('beforeend', `<div class="pv-style"><span class="pv-vhs-text">▶ PLAY&nbsp;&nbsp;SP<br>AUG. 14 1998</span><span class="pv-ugc-ui">● 0:07</span></div>
    <div class="pv-hud"><span class="pv-rec">● REC</span><b></b><b></b><b></b><b></b></div>`);
  return root;
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 미리보기 위젯 생성 */
export function createPreview() {
  template ??= buildTemplate();
  const el = template.cloneNode(true);
  const layers = Object.fromEntries([...el.querySelectorAll('.pv-layer')].map((l) => [l.dataset.layer, l]));
  let anims = [];
  let current = null;

  function apply(ids, playing) {
    for (const a of anims) a.cancel();
    anims = [];
    const { frames, duration } = buildKeyframes(ids);
    el.classList.toggle('playing', playing);
    for (const name of LAYERS) {
      const a = layers[name].animate(frames[name], { duration, iterations: playing ? Infinity : 1, fill: 'both', easing: 'linear' });
      if (!playing) { a.pause(); a.currentTime = 0; }
      anims.push(a);
    }
  }
  return {
    el,
    /** 정지 화면 (첫 프레임) */
    still(ids = ['static']) { current = ids; apply(ids, false); },
    play(ids = current || ['static']) {
      current = ids;
      if (reduceMotion()) return apply(ids, false);
      apply(ids, true);
    },
    stop() { apply(current || ['static'], false); },
    setEffects(ids = []) {
      [...el.classList].filter((c) => c.startsWith('fx-')).forEach((c) => el.classList.remove(c));
      for (const id of ids) el.classList.add('fx-' + id);
    },
    setStyle(id = 'none') {
      [...el.classList].filter((c) => c.startsWith('st-')).forEach((c) => el.classList.remove(c));
      if (id && id !== 'none') el.classList.add('st-' + id);
    },
  };
}

/** 녹는 효과용 SVG 필터 (문서에 한 번만 삽입) */
export function installFilters() {
  if (document.getElementById('pv-filters')) return;
  document.body.insertAdjacentHTML('beforeend', `<svg id="pv-filters" width="0" height="0" style="position:absolute">
    <filter id="pv-melt" x="0" y="0" width="100%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.09" numOctaves="2" seed="3"/>
    <feDisplacementMap in="SourceGraphic" scale="0" yChannelSelector="R" xChannelSelector="G"><animate attributeName="scale" values="0;26;0" dur="3s" repeatCount="indefinite"/></feDisplacementMap></filter></svg>`);
}
