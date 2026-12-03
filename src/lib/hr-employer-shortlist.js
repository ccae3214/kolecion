// Browser-only decisions. Nothing here grants eligibility or persists a recommendation.
export function shortlistExperience(profile = {}) {
  const rows = [...(Array.isArray(profile.employmentExperiences) ? profile.employmentExperiences : []), ...(Array.isArray(profile.overseasExperiences) ? profile.overseasExperiences : [])];
  const text = rows.filter(row => row && typeof row === 'object').map(row => [row.workplace, row.period, row.title, row.content].filter(value => typeof value === 'string' && value.trim()).join(' / ')).filter(Boolean).join('\n');
  return text || profile.employmentHistory || profile.overseasWorkDetails || '';
}
export function swipeDecision(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.4) return null;
  return dx > 0 ? 'keep' : 'skip';
}
export function shortlistView(workers, history) {
  const byId = new Map(workers.map(worker => [String(worker.id), worker]));
  const valid = history.filter(item => byId.has(item.id));
  const visited = new Set(valid.map(item => item.id));
  return { history: valid, current: workers.find(worker => !visited.has(String(worker.id))) || null,
    selected: valid.filter(item => item.decision === 'keep').map(item => byId.get(item.id)),
    remaining: workers.filter(worker => !visited.has(String(worker.id))).length };
}
export function decideWorker(history, workers, id, decision) {
  if (!['keep', 'skip'].includes(decision) || !workers.some(worker => String(worker.id) === String(id))) return history;
  return [...history.filter(item => item.id !== String(id)), { id: String(id), decision }];
}

// 初選暫存在這支手機的瀏覽器裡（只存人選編號與「加入／略過」，不含履歷內容），避免來電或切換 App 後重來。
// 超過保存天數就丟掉；確認挑選前什麼都不會送出。
export const SHORTLIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const shortlistStorageKey = orderId => `kolecion:shortlist:v1:${orderId}`;
export function serializeShortlist(history, now = Date.now()) {
  const rows = (Array.isArray(history) ? history : []).filter(item => item && typeof item.id === 'string' && ['keep', 'skip'].includes(item.decision));
  return rows.length ? JSON.stringify({ savedAt: now, history: rows.map(({ id, decision }) => ({ id, decision })) }) : null;
}
export function restoreShortlist(raw, now = Date.now(), ttl = SHORTLIST_TTL_MS) {
  try {
    const saved = typeof raw === 'string' ? JSON.parse(raw) : null;
    if (!saved || !Array.isArray(saved.history) || !Number.isFinite(saved.savedAt) || now - saved.savedAt > ttl || saved.savedAt - now > 60 * 1000) return [];
    const seen = new Set();
    return saved.history.filter(item => item && typeof item.id === 'string' && ['keep', 'skip'].includes(item.decision) && !seen.has(item.id) && seen.add(item.id))
      .map(({ id, decision }) => ({ id, decision }));
  } catch { return []; }
}
