import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { User } from '../lib/api/generated/contract';
import { errorMessage } from '../lib/api/client';

export const UiContext = createContext<{ user: User | null; notify: (message: string) => void; login: () => void }>({ user: null, notify: () => {}, login: () => {} });
export const useUi = () => useContext(UiContext);

export function Dialog({ title, close, children, variant = 'modal' }: { title: string; close: () => void; children: ReactNode; variant?: 'modal' | 'bottom-sheet' }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { previous?.focus(); };
  }, []);
  return <dialog ref={ref} className={`v3-dialog ${variant === 'bottom-sheet' ? 'v3-bottom-sheet' : ''}`} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    {variant === 'bottom-sheet' && <div className="v3-sheet-handle" aria-hidden="true" />}
    <div className="topbar"><h2>{title}</h2><button className="button light" aria-label="닫기" type="button" onClick={close}>×</button></div>{children}
  </dialog>;
}

export function QueryError({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="notice" role="alert">{errorMessage(error)} {retry && <button className="button secondary" onClick={retry}>다시 불러오기</button>}</div>;
}

export function NumberField({ label, value, change, min, max, disabled }: { label: string; value: number; change: (value: number) => void; min?: number; max?: number; disabled?: boolean }) {
  return <label className="v3-field">{label}<input type="number" step="any" value={Number.isNaN(value) ? '' : value} min={min} max={max} disabled={disabled} required onChange={e => change(e.target.valueAsNumber)} /></label>;
}
