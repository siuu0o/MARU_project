import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Expand / collapse corners, drawn inline so no icon file is needed. */
export function FullscreenIcon({ exit = false }: { exit?: boolean }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {exit ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
  </svg>;
}

type KeyboardLock = { lock?: (codes?: string[]) => Promise<void>; unlock?: () => void };
const keyboardLock = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

/**
 * Full-screen frame of the eye-level exhibition view, shared by the visitor visit and the editors' preview:
 * it asks the browser for full screen as soon as it opens (falling back to filling the window when that is refused),
 * covers the scene with a loading screen until the 3D view is ready, then shows a short controls guide that goes away
 * once the visitor starts moving or looking around.
 * Esc belongs to the mouse view: while in full screen the stage takes the Escape key (Keyboard Lock, Chromium) so a short
 * press only releases the mouse and full screen ends from the icon or by holding Esc, instead of both ending at once.
 */
export function ImmersiveStage({ label, kicker, title, subtitle, poster, ready, active, exitLabel, onExit, exitDisabled, hud, actions, notices, children, className = '' }: {
  label: string; kicker: string; title: string; subtitle: string; poster?: string;
  /** The 3D view can be used: hides the loading screen. */ ready: boolean;
  /** The viewer has moved or looked around: hides the controls guide. */ active: boolean;
  exitLabel: string; onExit: () => void; exitDisabled?: boolean;
  hud?: ReactNode; actions?: ReactNode; notices?: ReactNode; children: ReactNode; className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false), [fullscreenError, setFullscreenError] = useState('');
  const [loading, setLoading] = useState(true), [guideClosed, setGuideClosed] = useState(false), [escapeHeld, setEscapeHeld] = useState(false);
  useEffect(() => {
    const box = frame.current;
    let alive = true;
    const changed = () => {
      const on = !!box && document.fullscreenElement === box;
      setFullscreen(on);
      const keyboard = keyboardLock();
      if (!on) { keyboard?.unlock?.(); setEscapeHeld(false); return; }
      if (keyboard?.lock) void keyboard.lock(['Escape']).then(() => { if (alive && document.fullscreenElement === box) setEscapeHeld(true); }, () => setEscapeHeld(false));
    };
    document.addEventListener('fullscreenchange', changed);
    // Opening is a click (enter / 3D 전시 보기), so the browser usually still allows full screen here; if not, the frame fills the window.
    if (box && !document.fullscreenElement && box.requestFullscreen) void box.requestFullscreen().catch(() => {});
    return () => {
      alive = false;
      document.removeEventListener('fullscreenchange', changed);
      keyboardLock()?.unlock?.();
      if (box && document.fullscreenElement === box) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  // Let the loading screen fade instead of vanishing.
  useEffect(() => { if (!ready) { setLoading(true); return; } const timer = window.setTimeout(() => setLoading(false), 500); return () => window.clearTimeout(timer); }, [ready]);
  const toggle = async () => {
    setFullscreenError('');
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await frame.current?.requestFullscreen(); }
    catch { setFullscreenError('이 브라우저에서는 전체 화면을 켤 수 없습니다. 창 크기로 계속 볼 수 있습니다.'); }
  };
  const guide = ready && !active && !guideClosed;
  const fullscreenLabel = fullscreen ? `전체 화면 끝내기${escapeHeld ? ' (ESC 길게 누르기)' : ''}` : '전체 화면';
  return <section ref={frame} className={`v3-immersive ${className}`} aria-label={label}>
    <div className="v3-immersive-viewport">{children}</div>
    <div className="v3-immersive-hud"><span className="v3-immersive-kicker">{kicker}</span><strong>{title}</strong>{hud}</div>
    <div className="v3-immersive-actions">
      {actions}
      <button type="button" className="v3-immersive-icon" aria-label={fullscreen ? '전체 화면 끝내기' : '전체 화면'} title={fullscreenLabel} aria-pressed={fullscreen} onClick={() => void toggle()}><FullscreenIcon exit={fullscreen} /></button>
      <button type="button" className="v3-immersive-exit" disabled={exitDisabled} onClick={onExit}><span aria-hidden="true">✕</span>{exitLabel}</button>
    </div>
    {(notices || fullscreenError) && <div className="v3-immersive-notices">{fullscreenError && <p className="notice" role="alert">{fullscreenError}</p>}{notices}</div>}
    {guide && <aside className="v3-immersive-guide" aria-label="조작 방법">
      <header><b>조작 방법</b><button type="button" aria-label="조작 방법 닫기" onClick={() => setGuideClosed(true)}>×</button></header>
      <dl>
        <div><dt>둘러보기</dt><dd>아래 <b>마우스 시점 시작</b>을 누른 뒤 마우스를 움직이세요</dd></div>
        <div><dt>이동</dt><dd><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 또는 방향키 · <kbd>Shift</kbd> 달리기</dd></div>
        <div><dt>점프·낮추기</dt><dd><kbd>Space</kbd> 점프 · <kbd>Ctrl</kbd> 낮추기</dd></div>
        <div><dt>작품 정보</dt><dd>작품을 클릭하거나 아래 <b>작품 선택</b>에서 고르세요</dd></div>
        <div><dt>마우스 풀기</dt><dd><kbd>ESC</kbd> · 터치 화면은 <b>터치 조작 켜기</b></dd></div>
        {fullscreen && <div><dt>전체 화면 끝내기</dt><dd>오른쪽 위 <b>전체 화면 끝내기</b> 버튼{escapeHeld && <> · <kbd>ESC</kbd> 길게 누르기</>}</dd></div>}
      </dl>
      <p>움직이기 시작하면 이 안내는 사라집니다.</p>
    </aside>}
    {loading && <div className={`v3-immersive-loading${ready ? ' is-done' : ''}`} aria-hidden={ready || undefined}>
      {poster && <div className="v3-immersive-poster" style={{ backgroundImage: `url(${JSON.stringify(poster)})` }} />}
      <div className="v3-immersive-intro">
        <span className="v3-immersive-kicker">{kicker}</span>
        <h1>{title}</h1>
        <p>{subtitle}</p>
        <p className="v3-immersive-progress" role={ready ? undefined : 'status'}><span aria-hidden="true" />전시장을 불러오는 중…</p>
      </div>
    </div>}
  </section>;
}
