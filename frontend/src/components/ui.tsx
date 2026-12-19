import { Component, createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { User } from '../lib/api/generated/contract';
import { errorMessage } from '../lib/api/client';

export const UiContext = createContext<{ user: User | null; notify: (message: string) => void; login: () => void }>({ user: null, notify: () => {}, login: () => {} });
export const useUi = () => useContext(UiContext);

export class PageErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; resetKey: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <section className="panel v3-section" role="alert"><h3>화면을 표시하지 못했습니다.</h3><p>다시 열어 주세요. 저장하지 않은 편집 내용은 서버에 반영되지 않습니다.</p><button className="button" onClick={() => this.setState({ failed: false })}>화면 다시 열기</button></section>;
    return this.props.children;
  }
}

export function Dialog({ title, subtitle, close, children, variant = 'modal' }: { title: string; subtitle?: string; close: () => void; children: ReactNode; variant?: 'modal' | 'bottom-sheet' }) {
  const ref = useRef<HTMLDialogElement>(null), backdropPress = useRef(false);
  // A bottom sheet closes on a click outside it; the press must also start outside so a text drag that ends outside does not close it.
  const outside = (event: { target: EventTarget; currentTarget: HTMLDialogElement; clientX: number; clientY: number }) => {
    if (event.target !== event.currentTarget) return false;
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { previous?.focus(); };
  }, []);
  return <dialog ref={ref} className={`v3-dialog ${variant === 'bottom-sheet' ? 'v3-bottom-sheet' : ''}`} aria-label={title} onCancel={event => {
      // React re-dispatches a nested dialog's Escape through its parents; only the dialog that received it closes.
      if (event.target !== event.currentTarget) return;
      event.preventDefault(); close();
    }}
    onPointerDown={variant === 'bottom-sheet' ? event => { backdropPress.current = outside(event); } : undefined}
    onClick={variant === 'bottom-sheet' ? event => { if (backdropPress.current && outside(event)) close(); backdropPress.current = false; } : undefined}>
    <div className="topbar">{subtitle ? <div className="v3-dialog-heading"><h2>{title}</h2><p>{subtitle}</p></div> : <h2>{title}</h2>}<button className="button light" aria-label="닫기" type="button" onClick={close}>×</button></div>{variant === 'bottom-sheet' ? <div className="v3-sheet-body">{children}</div> : children}
  </dialog>;
}

export function QueryError({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="notice" role="alert">{errorMessage(error)} {retry && <button className="button secondary" onClick={retry}>다시 불러오기</button>}</div>;
}

export function NumberField({ label, value, change, min, max, disabled }: { label: string; value: number; change: (value: number) => void; min?: number; max?: number; disabled?: boolean }) {
  return <label className="v3-field">{label}<input type="number" step="any" value={Number.isNaN(value) ? '' : value} min={min} max={max} disabled={disabled} required onChange={e => change(e.target.valueAsNumber)} /></label>;
}
