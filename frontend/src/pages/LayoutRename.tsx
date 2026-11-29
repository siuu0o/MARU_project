import { useState, type FormEvent } from 'react';
import type { Layout } from '../lib/api/generated/contract';
import { api, errorMessage } from '../lib/api/client';
import { Dialog } from '../components/ui';

export function LayoutRename({ layout, editable, updated }: { layout: Layout; editable: boolean; updated: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!name.trim() || !editable || busy) return;
    setBusy(true); setError('');
    try { await api.call('patch_api_layouts_id', { params: { id: layout.id }, body: { name: name.trim() } }); await updated(); setOpen(false); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  return <><button className="button light" type="button" disabled={!editable || busy} onClick={() => { setName(layout.name); setError(''); setOpen(true); }}>시안 이름 변경</button>
    {open && <Dialog title="시안 이름 변경" close={() => !busy && setOpen(false)}><form className="v3-form" onSubmit={event => void submit(event)}><label>새 시안 이름<input value={name} maxLength={40} required disabled={busy} onChange={event => setName(event.target.value)} /></label><p className="hint">이름만 바꿉니다. 작품 배치와 시안 버전은 유지됩니다.</p>{error && <p role="alert">{error}</p>}<button className="button" disabled={!editable || busy || !name.trim()}>{busy ? '변경 중…' : '이름 저장'}</button></form></Dialog>}
  </>;
}
