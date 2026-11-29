import { useState } from 'react';
import type { Layout, Operations } from '../lib/api/generated/contract';
import { api, errorMessage } from '../lib/api/client';
import { PrintReport } from './PrintReport';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ExportPanel({ layouts, layoutId, selectLayout, finalLayoutId, runId = '' }: { layouts: Layout[]; layoutId: string; selectLayout: (id: string) => void; finalLayoutId: string | null; runId?: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [summary, setSummary] = useState<Operations['get_api_layouts_id_summary_json']['response'] | null>(null);
  const [printLayout, setPrintLayout] = useState('');
  const [pdfRun, setPdfRun] = useState(runId);
  const selected = layouts.find(layout => layout.id === layoutId);
  const exportFile = async (format: 'csv' | 'json' | 'pdf') => {
    if (!selected || busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const filename = `maru-${selected.name.replace(/[\\/:*?"<>|]/g, '_')}-${selected.id}.${format}`;
      if (format === 'csv') download(await api.call('get_api_layouts_id_export_csv', { params: { id: selected.id } }), filename);
      else if (format === 'pdf') download(await api.call('get_api_layouts_id_report_pdf', { params: { id: selected.id }, query: pdfRun.trim() ? { runId: pdfRun.trim() } : undefined, signal: AbortSignal.timeout(60000) }), filename);
      else {
        const data = await api.call('get_api_layouts_id_summary_json', { params: { id: selected.id } });
        setSummary(data); download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), filename);
      }
      setMessage(`${selected.name} 시안의 ${format.toUpperCase()} 파일을 내려받았습니다.`);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  return <section className="panel v3-section v3-form"><h3>설치안 출력</h3><p className="hint">선택한 시안의 서버 저장값을 내려받습니다. 공개 확정 시안을 바꾸지 않습니다. 편집 중 초안은 저장 후 출력하세요.</p>
    <label>출력 시안<select value={selected?.id ?? ''} disabled={busy} onChange={event => { selectLayout(event.target.value); setSummary(null); setMessage(''); }}>{layouts.map(layout => <option key={layout.id} value={layout.id}>{layout.name}{layout.id === finalLayoutId ? ' · 공개 확정 시안' : ''}</option>)}</select></label>
    {selected && <p>선택: {selected.name} · 시안 버전 {selected.version}</p>}
    <div className="v3-actions"><button className="button" disabled={!selected || busy} onClick={() => void exportFile('csv')}>CSV 다운로드</button><button className="button secondary" disabled={!selected || busy} onClick={() => void exportFile('json')}>JSON 다운로드</button></div>
    {busy && <p role="status">서버에서 출력 파일 준비 중…</p>}{message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    {summary && summary.layoutId === selected?.id && <p className="hint">공간 버전 {summary.geometryVersion} · 시안 버전 {summary.layoutVersion} · 작품 {summary.artworks.length}개 · 생성 {summary.exportedAt}</p>}
    <button className="button secondary" disabled={!selected || busy} onClick={() => selected && setPrintLayout(selected.id)}>설치안 인쇄 / PDF 저장</button>
    <label>PDF에 포함할 시뮬레이션 실행 ID (선택)<input value={pdfRun} disabled={busy} onChange={event => setPdfRun(event.target.value)} /></label><p className="hint">비워 두면 현재 평면도와 배치표를 출력합니다. 완료된 실행 ID를 입력하면 해당 시안의 실제 결과를 포함합니다.</p>
    <button className="button" disabled={!selected || busy} onClick={() => void exportFile('pdf')}>서버 PDF 다운로드</button>
    {printLayout && <PrintReport layoutId={printLayout} close={() => setPrintLayout('')} />}
  </section>;
}
