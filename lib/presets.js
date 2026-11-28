// 카메라 무빙 · 비주얼 이펙트 · 스타일 프리셋.
// Higgsfield 의 핵심인 "원클릭 카메라 컨트롤"을 프롬프트 지시문으로 구현한다.
// OpenRouter 의 영상 모델들은 별도 카메라 파라미터가 없으므로, 모델이 잘 따르는
// 촬영 용어로 프롬프트에 주입한다. anim 은 UI 미리보기 카드의 CSS 애니메이션 이름.

export const CAMERA_MOTIONS = [
  { id: 'static', label: '고정 샷', anim: 'static', prompt: 'Locked-off static camera on a tripod, no camera movement.' },
  { id: 'dolly_in', label: '돌리 인', anim: 'zoom-in', prompt: 'Smooth slow dolly-in, the camera glides steadily toward the subject.' },
  { id: 'dolly_out', label: '돌리 아웃', anim: 'zoom-out', prompt: 'Smooth dolly-out, the camera pulls back steadily away from the subject, revealing the surroundings.' },
  { id: 'crash_zoom_in', label: '크래시 줌 인', anim: 'crash-in', prompt: 'Sudden aggressive crash zoom in onto the subject\'s face, fast and punchy.' },
  { id: 'crash_zoom_out', label: '크래시 줌 아웃', anim: 'crash-out', prompt: 'Sudden fast crash zoom out from close-up to a wide shot.' },
  { id: 'dolly_zoom', label: '돌리 줌 (버티고)', anim: 'vertigo', prompt: 'Dolly zoom (vertigo effect): the camera moves toward the subject while zooming out, background warps and stretches while the subject stays the same size.' },
  { id: 'orbit_360', label: '360° 오빗', anim: 'orbit', prompt: 'The camera orbits a full 360 degrees around the subject in one continuous smooth move.' },
  { id: 'arc_left', label: '아크 좌', anim: 'arc-left', prompt: 'The camera arcs smoothly to the left around the subject, keeping it centered.' },
  { id: 'arc_right', label: '아크 우', anim: 'arc-right', prompt: 'The camera arcs smoothly to the right around the subject, keeping it centered.' },
  { id: 'crane_up', label: '크레인 업', anim: 'rise', prompt: 'Crane up: the camera rises vertically and tilts down, revealing the scene from above.' },
  { id: 'crane_down', label: '크레인 다운', anim: 'fall', prompt: 'Crane down: the camera descends from high above down to eye level with the subject.' },
  { id: 'tilt_up', label: '틸트 업', anim: 'tilt-up', prompt: 'Slow tilt up from the ground to the subject, revealing them dramatically.' },
  { id: 'pan_left', label: '팬 좌', anim: 'pan-left', prompt: 'Slow cinematic pan to the left across the scene.' },
  { id: 'pan_right', label: '팬 우', anim: 'pan-right', prompt: 'Slow cinematic pan to the right across the scene.' },
  { id: 'whip_pan', label: '휩 팬', anim: 'whip', prompt: 'Fast whip pan with strong motion blur, snapping onto the subject.' },
  { id: 'fpv_drone', label: 'FPV 드론', anim: 'fpv', prompt: 'High-speed FPV drone shot, diving and weaving dynamically through the environment toward the subject.' },
  { id: 'aerial_pullback', label: '에어리얼 풀백', anim: 'zoom-out', prompt: 'Aerial drone pullback, the camera rises and flies backward revealing a vast landscape.' },
  { id: 'bullet_time', label: '불릿 타임', anim: 'orbit', prompt: 'Bullet time: action frozen in extreme slow motion while the camera sweeps around the subject.' },
  { id: 'handheld', label: '핸드헬드', anim: 'shake', prompt: 'Handheld documentary camera with natural subtle shake and breathing movement.' },
  { id: 'snorricam', label: '스노리캠', anim: 'static', prompt: 'Snorricam rig: the camera is fixed to the subject\'s body, the subject stays locked in frame while the world moves around them.' },
  { id: 'low_angle_hero', label: '로우 앵글 히어로', anim: 'rise', prompt: 'Heroic low-angle shot looking up at the subject, slow push-in.' },
  { id: 'top_down', label: '탑다운', anim: 'rotate', prompt: 'Overhead top-down bird\'s-eye view, the camera slowly rotates above the subject.' },
  { id: 'lens_fly_through', label: '플라이 스루', anim: 'crash-in', prompt: 'The camera flies straight through an object or opening into the scene in one continuous move.' },
  { id: 'rack_focus', label: '랙 포커스', anim: 'focus', prompt: 'Rack focus: shallow depth of field, focus shifts from the foreground to the subject.' },
  { id: 'robo_arm', label: '로보 암', anim: 'arc-right', prompt: 'Fast precise motion-control robotic arm camera move, swooping around the subject like a high-end commercial.' },
  { id: 'tracking', label: '트래킹 샷', anim: 'pan-right', prompt: 'Side tracking shot, the camera moves alongside the subject at the same speed.' },
  { id: 'follow', label: '팔로우 샷', anim: 'zoom-in', prompt: 'Follow shot from behind, the camera tracks the subject as they move forward.' },
];

export const EFFECTS = [
  { id: 'slow_motion', label: '슬로우 모션', prompt: 'Shot in dramatic slow motion at 120fps.' },
  { id: 'hyperlapse', label: '하이퍼랩스', prompt: 'Hyperlapse, time moves rapidly, clouds and people streak past.' },
  { id: 'disintegration', label: '분해 (먼지화)', prompt: 'The subject slowly disintegrates into glowing dust particles drifting away in the wind.' },
  { id: 'levitation', label: '공중부양', prompt: 'The subject gently levitates off the ground, floating weightlessly.' },
  { id: 'explosion', label: '배경 폭발', prompt: 'A massive cinematic explosion erupts in the background while the subject stays calm.' },
  { id: 'melting', label: '녹아내림', prompt: 'The scene surreally melts and drips like liquid wax.' },
  { id: 'glitch', label: '글리치', prompt: 'Digital glitch effect, RGB split and datamosh distortion flickers through the frame.' },
  { id: 'fire', label: '불꽃', prompt: 'Flames and embers swirl around the subject, warm firelight on their face.' },
  { id: 'water_splash', label: '물 튀김', prompt: 'Water splashes dramatically around the subject in crisp high-speed detail.' },
  { id: 'neon_glow', label: '네온 글로우', prompt: 'Vibrant neon lights glow and pulse, reflections on wet surfaces.' },
  { id: 'snow', label: '눈', prompt: 'Snow falls softly through the frame.' },
  { id: 'morph', label: '모핑 전환', prompt: 'The subject smoothly morphs and transforms into the final frame.' },
  { id: 'freeze', label: '프리즈 프레임', prompt: 'Time freezes mid-action, particles hang suspended in the air.' },
  { id: 'lens_flare', label: '렌즈 플레어', prompt: 'Anamorphic lens flares streak across the frame.' },
];

export const STYLES = [
  { id: 'none', label: '없음', prompt: '' },
  { id: 'cinematic', label: '시네마틱', prompt: 'Cinematic film look, anamorphic 35mm, shallow depth of field, rich color grading, film grain.' },
  { id: 'commercial', label: '광고', prompt: 'High-end commercial look, crisp studio lighting, clean and polished.' },
  { id: 'documentary', label: '다큐', prompt: 'Naturalistic documentary look, available light, realistic.' },
  { id: 'anime', label: '애니메', prompt: 'Japanese anime style, cel shading, vibrant colors.' },
  { id: '3d_animation', label: '3D 애니메이션', prompt: 'Stylized 3D animated feature film look, soft global illumination.' },
  { id: 'noir', label: '누아르', prompt: 'Black and white film noir, hard shadows, high contrast.' },
  { id: 'vhs', label: 'VHS 레트로', prompt: '1990s VHS camcorder footage, scan lines, color bleeding, timestamp overlay.' },
  { id: 'music_video', label: '뮤직비디오', prompt: 'Stylish music video aesthetic, bold colored lighting, high energy.' },
  { id: 'ugc', label: 'UGC / 셀카', prompt: 'Vertical smartphone selfie video, authentic social media UGC style.' },
];

export function composePrompt({ prompt = '', camera = [], effects = [], style = 'none', extra = '' }) {
  const parts = [prompt.trim()];
  const cams = camera.map((id) => CAMERA_MOTIONS.find((c) => c.id === id)).filter(Boolean);
  if (cams.length) parts.push(`Camera: ${cams.map((c) => c.prompt).join(' Then ')}`);
  const fx = effects.map((id) => EFFECTS.find((e) => e.id === id)).filter(Boolean);
  if (fx.length) parts.push(fx.map((e) => e.prompt).join(' '));
  const st = STYLES.find((s) => s.id === style);
  if (st?.prompt) parts.push(`Style: ${st.prompt}`);
  if (extra.trim()) parts.push(extra.trim());
  return parts.filter(Boolean).join('\n');
}

export const ENHANCE_SYSTEM_PROMPT = `You are a world-class film director and prompt engineer for AI video models (Veo, Seedance, Kling, Wan, Sora-class models).
Rewrite the user's idea (it may be in Korean or any language) into ONE vivid English video prompt of 60-120 words.
Structure: subject & action → setting → lighting & mood → lens/shot size. Keep any camera / effect / style instructions given, verbatim in meaning.
Describe motion over time concretely. No lists, no quotes, no markdown, no preamble — output only the prompt.`;
