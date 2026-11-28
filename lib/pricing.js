// /videos/models 의 pricing_skus 로 예상 비용 계산.
// SKU 예시 (google/veo-3.1-fast):
//   duration_seconds_with_audio: "0.12", duration_seconds_with_audio_4k: "0.30",
//   duration_seconds_without_audio_720p: "0.08" ...   (USD / 초)
//   cents_per_*  → 센트 단위,  video_tokens_* → 토큰 단가 (계산 불가 → null)

export function estimateCost(skus, { duration, resolution, generate_audio }) {
  if (!skus || !duration) return null;
  const entries = Object.entries(skus)
    .map(([k, v]) => [k, Number(v)])
    .filter(([, v]) => Number.isFinite(v));

  const perSecond = entries
    .map(([k, v]) => {
      if (k.startsWith('duration_seconds')) return { key: k, usd: v };
      if (k.startsWith('cents_per_second') || k.startsWith('cents_per_video_second')) return { key: k, usd: v / 100 };
      return null;
    })
    .filter(Boolean);
  if (!perSecond.length) return null;

  const wantAudio = generate_audio !== false;
  const res = String(resolution || '').toLowerCase().replace(/^(\d+)x(\d+)$/, (_, w, h) => `${Math.min(w, h)}p`);

  const score = ({ key }) => {
    let s = 0;
    const k = key.toLowerCase();
    if (wantAudio && /with_audio/.test(k)) s += 4;
    if (!wantAudio && /without_audio/.test(k)) s += 4;
    if (wantAudio && /without_audio/.test(k)) s -= 6;
    if (!wantAudio && /with_audio/.test(k) && !/without/.test(k)) s -= 6;
    const resMatch = /_(\d{3,4}p|4k|2k)$/.exec(k);
    if (res && resMatch && resMatch[1] === res) s += 3;
    else if (resMatch) s -= 2; // 다른 해상도 전용 SKU
    if (/input_video|reference|image_to_video/.test(k)) s -= 1;
    return s;
  };
  perSecond.sort((a, b) => score(b) - score(a));
  const best = perSecond[0];
  return { usd: +(best.usd * Number(duration)).toFixed(4), per_second: best.usd, sku: best.key };
}
