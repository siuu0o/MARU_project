import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { Artwork } from '../../lib/api/generated/contract';
import { Dialog, useUi } from '../../components/ui';

export function ArtworkActions({ artwork, disabled, changed }: { artwork: Artwork; disabled: boolean; changed: (deleted: boolean) => Promise<void> }) {
  const menu = useRef<HTMLDetailsElement>(null), cache = useQueryClient(), { notify } = useUi();
  const [open, setOpen] = useState(false), [action, setAction] = useState<'edit' | 'delete' | null>(null);
  const [title, setTitle] = useState(artwork.title), [description, setDescription] = useState(artwork.description ?? '');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const closeMenu = (focus = false) => { if (menu.current) { menu.current.open = false; if (focus) menu.current.querySelector('summary')?.focus(); } };
  const closeDialog = () => { setAction(null); requestAnimationFrame(() => menu.current?.querySelector('summary')?.focus()); };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) closeMenu(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  useEffect(() => { if (disabled) closeMenu(); }, [disabled]);
  const choose = (next: 'edit' | 'delete') => { closeMenu(); if (!disabled) { setTitle(artwork.title); setDescription(artwork.description ?? ''); setError(''); setAction(next); } };
  const submit = async () => {
    if (busy || disabled || !action || action === 'edit' && !title.trim()) return;
    setBusy(true); setError('');
    const deleted = action === 'delete';
    try {
      const params = { id: artwork.exhibitionId, artworkId: artwork.id };
      if (deleted) await api.call('delete_api_exhibitions_id_artworks_artworkid', { params });
      else {
        // ADR-0009: send description only when it changed, so title-only edits keep working on servers without description yet.
        const nextDescription = description.trim();
        await api.call('patch_api_exhibitions_id_artworks_artworkid', { params, body: { title: title.trim(), ...(nextDescription !== (artwork.description ?? '') ? { description: nextDescription } : {}) } });
      }
      closeDialog();
      try { await changed(deleted); }
      catch { notify('서버에 반영했지만 목록 갱신에 실패했습니다. 화면을 다시 불러와 주세요.'); return; }
      notify(deleted ? '작품을 삭제했습니다.' : '작품 정보를 수정했습니다.');
    } catch (cause) {
      setError(cause instanceof ContractError && cause.code === 'ARTWORK_PLACED'
        ? '다른 시안을 포함해 모든 시안에서 이 작품의 배치를 먼저 제거해 주세요. 작품 선택 후 ‘배치만 제거’를 사용할 수 있습니다.' : errorMessage(cause));
      if (cause instanceof ContractError && [401, 403, 404, 409].includes(cause.status)) {
        void cache.invalidateQueries({ queryKey: ['auth'] });
        void changed(false).catch(() => {});
      }
    } finally { setBusy(false); }
  };
  return <>
    <details ref={menu} className="v3-artwork-actions" onToggle={event => {
      const details = event.currentTarget; setOpen(details.open);
      // The catalogue scrolls inside its block: bring an opened menu near the bottom into view.
      if (details.open) requestAnimationFrame(() => details.querySelector('.v3-artwork-menu')?.scrollIntoView({ block: 'nearest' }));
    }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); } }}>
      <summary role="button" aria-label="작품 더보기" aria-description={artwork.title} aria-expanded={open} aria-disabled={disabled} onClick={event => { if (disabled) event.preventDefault(); }}><span aria-hidden="true">⋮</span></summary>
      <div className="v3-artwork-menu" role="group" aria-label={`${artwork.title} 작업`}><button type="button" disabled={disabled} onClick={() => choose('edit')}>작품 수정</button><button type="button" className="danger" disabled={disabled} onClick={() => choose('delete')}>작품 삭제</button></div>
    </details>
    {action && <Dialog title={action === 'edit' ? '작품 수정' : '작품 삭제'} close={() => !busy && closeDialog()}>
      <form className="v3-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
        {action === 'edit' ? <><label>작품 제목<input autoFocus value={title} maxLength={120} required disabled={disabled || busy} onChange={event => setTitle(event.target.value)} /></label><label>작품 설명<textarea value={description} maxLength={400} rows={5} disabled={disabled || busy} onChange={event => setDescription(event.target.value)} /></label><p className="hint">작품 제목과 설명을 변경합니다. 설명은 최대 400자입니다. 위치·크기·회전은 작품을 선택한 뒤 작품 속성에서 조절하세요.</p></>
          : <><p><strong>{artwork.title}</strong> 작품을 카탈로그에서 삭제할까요?</p><p className="hint">되돌릴 수 없습니다. 다른 시안을 포함해 모든 시안에서 미배치 상태여야 삭제할 수 있습니다.</p></>}
        {disabled && <p role="status">편집 권한·공개 상태·실시간 연결을 확인해 주세요.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="v3-actions"><button className={`button ${action === 'delete' ? 'danger' : ''}`} disabled={disabled || busy || action === 'edit' && !title.trim()}>{busy ? '처리 중…' : action === 'edit' ? '저장' : '작품 삭제 확인'}</button><button className="button secondary" type="button" disabled={busy} onClick={closeDialog}>취소</button></div>
      </form>
    </Dialog>}
  </>;
}
