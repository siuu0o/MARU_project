// Final-layout approval request helpers (A, ADR-0010/0011).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMeters, formatPercent, formatSeconds, latestOwnForLayout, needsPolling, pendingForLayout, reportLabel, sortRequests } from '../../src/features/finalRequest/requests.ts';

const report = (status, source = null) => ({ status, source, summary: '', highlights: [], concerns: [], facts: null, includedChat: false, generatedAt: null });
const request = (id, layoutId, status, createdAt, userId = 'user-2', reportStatus = 'ready') => ({
  id, exhibitionId: 'ex-1', layoutId, layoutName: layoutId, layoutVersion: 1, requestedBy: { userId, name: userId }, message: '', status,
  decisionNote: null, decidedBy: null, createdAt, decidedAt: null, report: report(reportStatus, reportStatus === 'ready' ? 'rule' : null),
});

test('requests are listed newest first', () => {
  const items = [request('a', 'lay-A', 'rejected', '2026-12-18T01:00:00Z'), request('b', 'lay-B', 'pending', '2026-12-19T01:00:00Z')];
  assert.deepEqual(sortRequests(items).map(item => item.id), ['b', 'a']);
});

test('the list is polled only while an open request still waits for its report', () => {
  assert.equal(needsPolling([request('a', 'lay-A', 'pending', '2026-12-19T01:00:00Z', 'user-2', 'queued')]), true);
  assert.equal(needsPolling([request('a', 'lay-A', 'pending', '2026-12-19T01:00:00Z', 'user-2', 'running')]), true);
  assert.equal(needsPolling([request('a', 'lay-A', 'pending', '2026-12-19T01:00:00Z')]), false);
  assert.equal(needsPolling([request('a', 'lay-A', 'withdrawn', '2026-12-19T01:00:00Z', 'user-2', 'queued')]), false);
  assert.equal(needsPolling([]), false);
});

test('pending and own requests are found per layout', () => {
  const items = [
    request('old', 'lay-A', 'rejected', '2026-12-18T01:00:00Z'),
    request('new', 'lay-A', 'withdrawn', '2026-12-19T01:00:00Z'),
    request('other', 'lay-B', 'pending', '2026-12-19T02:00:00Z', 'user-3'),
  ];
  assert.equal(pendingForLayout(items, 'lay-A'), undefined);
  assert.equal(pendingForLayout(items, 'lay-B')?.id, 'other');
  assert.equal(latestOwnForLayout(items, 'lay-A', 'user-2')?.id, 'new');
  assert.equal(latestOwnForLayout(items, 'lay-B', 'user-2'), undefined);
});

test('report label tells AI and rule summaries apart and shows progress', () => {
  assert.equal(reportLabel(report('queued')), '보고서 만드는 중');
  assert.equal(reportLabel(report('running')), '보고서 만드는 중');
  assert.equal(reportLabel(report('failed')), '보고서를 만들지 못했습니다');
  assert.equal(reportLabel(report('ready', 'ai')), 'AI 요약');
  assert.equal(reportLabel(report('ready', 'rule')), '기본 요약');
});

test('numbers are formatted for people', () => {
  assert.equal(formatSeconds(45.4), '45초');
  assert.equal(formatSeconds(120), '2분');
  assert.equal(formatSeconds(135.6), '2분 16초');
  assert.equal(formatSeconds(-3), '0초');
  assert.equal(formatPercent(0.734), '73%');
  assert.equal(formatPercent(1.2), '100%');
  assert.equal(formatMeters(42.36), '42.4 m');
});
