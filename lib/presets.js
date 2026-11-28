// 카메라 무빙 · 비주얼 이펙트 · 스타일 프리셋.
// Higgsfield 의 핵심인 "원클릭 카메라 컨트롤"을 프롬프트 지시문으로 구현한다.
// OpenRouter 의 영상 모델들은 별도 카메라 파라미터가 없으므로, 모델이 잘 따르는
// 촬영 용어로 프롬프트에 주입한다. anim 은 UI 미리보기 카드의 CSS 애니메이션 이름.

export const CAMERA_MOTIONS = [
  { id: 'static', desc: "카메라는 완전히 멈추고 피사체만 움직여요. 인터뷰·제품 샷에 안정감.", label: '고정 샷', anim: 'static', prompt: 'Locked-off static camera on a tripod, no camera movement.' },
  { id: 'dolly_in', desc: "카메라가 피사체 쪽으로 천천히 다가가요. 앞쪽 사물이 더 빨리 커져 입체감이 생겨요. 감정 고조.", label: '돌리 인', anim: 'zoom-in', prompt: 'Smooth slow dolly-in, the camera glides steadily toward the subject.' },
  { id: 'dolly_out', desc: "카메라가 뒤로 물러나며 주변을 드러내요. 고립감·엔딩 연출.", label: '돌리 아웃', anim: 'zoom-out', prompt: 'Smooth dolly-out, the camera pulls back steadily away from the subject, revealing the surroundings.' },
  { id: 'crash_zoom_in', desc: "렌즈를 순간적으로 확 당겨 얼굴로 돌진. 코믹·충격 강조.", label: '크래시 줌 인', anim: 'crash-in', prompt: 'Sudden aggressive crash zoom in onto the subject\'s face, fast and punchy.' },
  { id: 'crash_zoom_out', desc: "클로즈업에서 순식간에 와이드로 튕겨 나가요. 상황 반전 공개.", label: '크래시 줌 아웃', anim: 'crash-out', prompt: 'Sudden fast crash zoom out from close-up to a wide shot.' },
  { id: 'dolly_zoom', desc: "카메라는 다가가고 렌즈는 줌아웃. 인물 크기는 그대로인데 배경만 쭉 늘어나는 현기증 효과.", label: '돌리 줌 (버티고)', anim: 'vertigo', prompt: 'Dolly zoom (vertigo effect): the camera moves toward the subject while zooming out, background warps and stretches while the subject stays the same size.' },
  { id: 'orbit_360', desc: "피사체를 중심으로 카메라가 한 바퀴 빙 돌아요. 배경이 반대로 흘러가요.", label: '360° 오빗', anim: 'orbit', prompt: 'The camera orbits a full 360 degrees around the subject in one continuous smooth move.' },
  { id: 'arc_left', desc: "피사체를 바라본 채 왼쪽으로 반원을 그리며 돌아요.", label: '아크 좌', anim: 'arc-left', prompt: 'The camera arcs smoothly to the left around the subject, keeping it centered.' },
  { id: 'arc_right', desc: "피사체를 바라본 채 오른쪽으로 반원을 그리며 돌아요.", label: '아크 우', anim: 'arc-right', prompt: 'The camera arcs smoothly to the right around the subject, keeping it centered.' },
  { id: 'crane_up', desc: "카메라가 위로 솟아오르며 내려다봐요. 장소 전체를 드러낼 때.", label: '크레인 업', anim: 'rise', prompt: 'Crane up: the camera rises vertically and tilts down, revealing the scene from above.' },
  { id: 'crane_down', desc: "높은 곳에서 내려와 인물 눈높이에 안착해요. 오프닝 샷.", label: '크레인 다운', anim: 'fall', prompt: 'Crane down: the camera descends from high above down to eye level with the subject.' },
  { id: 'tilt_up', desc: "카메라는 제자리, 고개만 아래에서 위로 들어 인물을 드러내요.", label: '틸트 업', anim: 'tilt-up', prompt: 'Slow tilt up from the ground to the subject, revealing them dramatically.' },
  { id: 'pan_left', desc: "카메라는 제자리, 고개를 왼쪽으로 돌려 풍경을 훑어요. 원근 차이 없이 화면 전체가 흘러가요.", label: '팬 좌', anim: 'pan-left', prompt: 'Slow cinematic pan to the left across the scene.' },
  { id: 'pan_right', desc: "카메라는 제자리, 고개를 오른쪽으로 돌려 풍경을 훑어요.", label: '팬 우', anim: 'pan-right', prompt: 'Slow cinematic pan to the right across the scene.' },
  { id: 'whip_pan', desc: "모션 블러가 생길 만큼 빠르게 휙 돌려 피사체에 꽂혀요. 장면 전환용.", label: '휩 팬', anim: 'whip', prompt: 'Fast whip pan with strong motion blur, snapping onto the subject.' },
  { id: 'fpv_drone', desc: "레이싱 드론처럼 기울며 빠르게 돌진해요. 속도감·액션.", label: 'FPV 드론', anim: 'fpv', prompt: 'High-speed FPV drone shot, diving and weaving dynamically through the environment toward the subject.' },
  { id: 'aerial_pullback', desc: "드론이 뒤로 날며 상승, 거대한 풍경을 드러내요. 서사적 엔딩.", label: '에어리얼 풀백', anim: 'zoom-out', prompt: 'Aerial drone pullback, the camera rises and flies backward revealing a vast landscape.' },
  { id: 'bullet_time', desc: "시간은 거의 멈추고 카메라만 피사체 주위를 돌아요. 매트릭스식 액션.", label: '불릿 타임', anim: 'orbit', prompt: 'Bullet time: action frozen in extreme slow motion while the camera sweeps around the subject.' },
  { id: 'handheld', desc: "손으로 든 듯 미세하게 흔들려요. 다큐·현장감.", label: '핸드헬드', anim: 'shake', prompt: 'Handheld documentary camera with natural subtle shake and breathing movement.' },
  { id: 'snorricam', desc: "카메라가 인물 몸에 고정돼 인물은 그대로, 세상만 출렁여요. 혼란·취기.", label: '스노리캠', anim: 'static', prompt: 'Snorricam rig: the camera is fixed to the subject\'s body, the subject stays locked in frame while the world moves around them.' },
  { id: 'low_angle_hero', desc: "아래에서 올려다보며 다가가요. 인물이 크고 강해 보여요.", label: '로우 앵글 히어로', anim: 'rise', prompt: 'Heroic low-angle shot looking up at the subject, slow push-in.' },
  { id: 'top_down', desc: "바로 위에서 내려다보며 천천히 회전해요. 그래픽한 구도.", label: '탑다운', anim: 'rotate', prompt: 'Overhead top-down bird\'s-eye view, the camera slowly rotates above the subject.' },
  { id: 'lens_fly_through', desc: "창문·틈 같은 앞의 사물을 통과해 장면 안으로 들어가요.", label: '플라이 스루', anim: 'crash-in', prompt: 'The camera flies straight through an object or opening into the scene in one continuous move.' },
  { id: 'rack_focus', desc: "초점이 앞 사물에서 인물로 넘어가요. 시선 유도.", label: '랙 포커스', anim: 'focus', prompt: 'Rack focus: shallow depth of field, focus shifts from the foreground to the subject.' },
  { id: 'robo_arm', desc: "모션컨트롤 로봇팔처럼 빠르고 정확하게 휘감아요. 고급 광고 느낌.", label: '로보 암', anim: 'arc-right', prompt: 'Fast precise motion-control robotic arm camera move, swooping around the subject like a high-end commercial.' },
  { id: 'tracking', desc: "인물 옆에서 같은 속도로 나란히 이동해요. 인물은 화면 고정, 배경만 흘러요.", label: '트래킹 샷', anim: 'pan-right', prompt: 'Side tracking shot, the camera moves alongside the subject at the same speed.' },
  { id: 'follow', desc: "인물 뒤를 따라가며 함께 전진해요. 게임·브이로그 시점.", label: '팔로우 샷', anim: 'zoom-in', prompt: 'Follow shot from behind, the camera tracks the subject as they move forward.' },
];

export const EFFECTS = [
  { id: 'slow_motion', desc: "모든 움직임이 120fps 슬로우로 느려져요.", label: '슬로우 모션', prompt: 'Shot in dramatic slow motion at 120fps.' },
  { id: 'hyperlapse', desc: "시간이 빨리 감기듯 구름·사람이 휙휙 지나가요.", label: '하이퍼랩스', prompt: 'Hyperlapse, time moves rapidly, clouds and people streak past.' },
  { id: 'disintegration', desc: "피사체가 빛나는 먼지가 되어 바람에 흩어져요.", label: '분해 (먼지화)', prompt: 'The subject slowly disintegrates into glowing dust particles drifting away in the wind.' },
  { id: 'levitation', desc: "피사체가 중력을 잃고 떠올라요.", label: '공중부양', prompt: 'The subject gently levitates off the ground, floating weightlessly.' },
  { id: 'explosion', desc: "인물 뒤에서 거대한 폭발이 일어나요.", label: '배경 폭발', prompt: 'A massive cinematic explosion erupts in the background while the subject stays calm.' },
  { id: 'melting', desc: "장면이 밀랍처럼 흘러내려요.", label: '녹아내림', prompt: 'The scene surreally melts and drips like liquid wax.' },
  { id: 'glitch', desc: "RGB가 갈라지고 화면이 깨지는 디지털 노이즈.", label: '글리치', prompt: 'Digital glitch effect, RGB split and datamosh distortion flickers through the frame.' },
  { id: 'fire', desc: "불꽃과 불티가 피사체를 감싸요.", label: '불꽃', prompt: 'Flames and embers swirl around the subject, warm firelight on their face.' },
  { id: 'water_splash', desc: "물보라가 고속 촬영처럼 터져요.", label: '물 튀김', prompt: 'Water splashes dramatically around the subject in crisp high-speed detail.' },
  { id: 'neon_glow', desc: "네온 조명이 번쩍이며 젖은 바닥에 반사돼요.", label: '네온 글로우', prompt: 'Vibrant neon lights glow and pulse, reflections on wet surfaces.' },
  { id: 'snow', desc: "눈이 조용히 내려요.", label: '눈', prompt: 'Snow falls softly through the frame.' },
  { id: 'morph', desc: "시작 프레임에서 끝 프레임으로 매끄럽게 변신해요. 끝 프레임과 함께 쓰세요.", label: '모핑 전환', prompt: 'The subject smoothly morphs and transforms into the final frame.' },
  { id: 'freeze', desc: "시간이 멈추고 입자들이 공중에 떠 있어요.", label: '프리즈 프레임', prompt: 'Time freezes mid-action, particles hang suspended in the air.' },
  { id: 'lens_flare', desc: "아나모픽 렌즈 플레어가 화면을 가로질러요.", label: '렌즈 플레어', prompt: 'Anamorphic lens flares streak across the frame.' },
];

export const STYLES = [
  { id: 'none', desc: "스타일 지정 없이 모델 기본 룩.", label: '없음', prompt: '' },
  { id: 'cinematic', desc: "35mm 아나모픽 필름, 얕은 심도, 영화 같은 색보정.", label: '시네마틱', prompt: 'Cinematic film look, anamorphic 35mm, shallow depth of field, rich color grading, film grain.' },
  { id: 'commercial', desc: "깨끗한 스튜디오 조명의 고급 광고 룩.", label: '광고', prompt: 'High-end commercial look, crisp studio lighting, clean and polished.' },
  { id: 'documentary', desc: "자연광, 사실적인 다큐멘터리 룩.", label: '다큐', prompt: 'Naturalistic documentary look, available light, realistic.' },
  { id: 'anime', desc: "셀 셰이딩, 선명한 색의 일본 애니메이션.", label: '애니메', prompt: 'Japanese anime style, cel shading, vibrant colors.' },
  { id: '3d_animation', desc: "부드러운 조명의 3D 애니메이션 영화 룩.", label: '3D 애니메이션', prompt: 'Stylized 3D animated feature film look, soft global illumination.' },
  { id: 'noir', desc: "강한 명암의 흑백 필름 누아르.", label: '누아르', prompt: 'Black and white film noir, hard shadows, high contrast.' },
  { id: 'vhs', desc: "90년대 캠코더: 스캔라인, 번진 색, 날짜 표시.", label: 'VHS 레트로', prompt: '1990s VHS camcorder footage, scan lines, color bleeding, timestamp overlay.' },
  { id: 'music_video', desc: "과감한 컬러 조명, 에너지 넘치는 뮤비 룩.", label: '뮤직비디오', prompt: 'Stylish music video aesthetic, bold colored lighting, high energy.' },
  { id: 'ugc', desc: "세로 스마트폰 셀카, SNS 느낌.", label: 'UGC / 셀카', prompt: 'Vertical smartphone selfie video, authentic social media UGC style.' },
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
