import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent } from 'react';

export type TouchInput = { x: number; z: number; lookX: number; lookY: number };
export function TouchControls({ input, paused, active }: { input: MutableRefObject<TouchInput>; paused: boolean; active: (moving: boolean) => void }) {
  const held = useRef(new Map<number, { x: number; z: number }>()), look = useRef(new Map<number, { x: number; y: number }>());
  const [pressed, setPressed] = useState({ x: 0, z: 0 });
  const update = () => {
    input.current.x = Math.sign([...held.current.values()].reduce((sum, value) => sum + value.x, 0));
    input.current.z = Math.sign([...held.current.values()].reduce((sum, value) => sum + value.z, 0));
    setPressed({ x: input.current.x, z: input.current.z });
    active(held.current.size > 0 || look.current.size > 0);
  };
  useEffect(() => {
    const clear = () => { held.current.clear(); look.current.clear(); input.current = { x: 0, z: 0, lookX: 0, lookY: 0 }; setPressed({ x: 0, z: 0 }); active(false); };
    if (paused) clear();
    window.addEventListener('blur', clear); document.addEventListener('visibilitychange', clear);
    return () => { window.removeEventListener('blur', clear); document.removeEventListener('visibilitychange', clear); clear(); };
  }, [input, paused, active]);
  const release = (event: PointerEvent) => { held.current.delete(event.pointerId); look.current.delete(event.pointerId); update(); };
  return <div className="v3-touch-controls" aria-label="터치 관람 조작">
    <div className="v3-touch-directions">{[['앞으로 이동', '↑', 0, 1], ['왼쪽으로 이동', '←', -1, 0], ['뒤로 이동', '↓', 0, -1], ['오른쪽으로 이동', '→', 1, 0]].map(([name, icon, x, z]) => <button key={name} type="button" aria-label={String(name)} aria-pressed={Number(x) !== 0 ? pressed.x === Number(x) : pressed.z === Number(z)} disabled={paused}
      onPointerDown={event => { if (paused || event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); held.current.set(event.pointerId, { x: Number(x), z: Number(z) }); update(); }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>{icon}</button>)}</div>
    <div className="v3-touch-look" role="group" aria-label="드래그로 시점 회전" onPointerDown={event => {
      if (paused || event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
      look.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); update();
    }} onPointerMove={event => {
      const previous = look.current.get(event.pointerId); if (!previous || paused) return;
      input.current.lookX += event.clientX - previous.x; input.current.lookY += event.clientY - previous.y;
      look.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>여기를 드래그해 둘러보기</div>
  </div>;
}
