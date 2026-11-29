import { useState } from 'react';

const defaults = { ambient: 1.4, intensity: 2, color: '#ffffff', x: 4, y: 12, z: 3 };
export function useLighting() { return useState(defaults); }
type Settings = typeof defaults;
export function SceneLighting({ settings }: { settings: Settings }) {
  return <><ambientLight intensity={settings.ambient} /><directionalLight color={settings.color} position={[settings.x, settings.y, settings.z]} intensity={settings.intensity} /></>;
}
export function LightingControls({ settings, change }: { settings: Settings; change: (settings: Settings) => void }) {
  return <details className="v3-lighting"><summary>조명 미리보기</summary><p className="hint">이 화면에서만 적용됩니다. 전시 저장값·다른 참여자의 조명은 바뀌지 않습니다.</p>
    <label>조명 색상<input type="color" value={settings.color} onChange={event => change({ ...settings, color: event.target.value })} /></label>
    {([['ambient', '주변광 밝기', 0, 3], ['intensity', '주광 밝기', 0, 5], ['x', '주광 가로 위치', -20, 20], ['y', '주광 높이', .5, 20], ['z', '주광 깊이 위치', -20, 20]] as const).map(([key, label, min, max]) => <label key={key}>{label} ({settings[key]})<input aria-label={label} type="range" min={min} max={max} step="0.1" value={settings[key]} onChange={event => change({ ...settings, [key]: Number(event.target.value) })} /></label>)}
    <button className="button secondary" type="button" onClick={() => change(defaults)}>기본 조명 복원</button>
  </details>;
}
