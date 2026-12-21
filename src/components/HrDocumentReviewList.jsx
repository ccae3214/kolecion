"use client";

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { WORKER_STAGES, DOCUMENT_STATUS_FILTERS, documentGroup, stageOfRequirement } from '@/lib/hr-worker-stages';

// 仲介／雇主查看多位工作者的必要文件（UI 第二輪第 12 項壓平）。
// 「待審核」篩選（有待審時的預設）直接平列每一份待審文件，核准／退回不用再展開
// 工作者→階段→文件三層；列上保留工作者名與 A–G 階段資訊。其他篩選維持原本的
// 工作者 tile＋階段摺疊（查全部文件時才需要分組）。
// focusWorkerId／focusFilter／focusKey：外部清單列（今天要推、待處理佇列）帶定位
// 進來時套用篩選、展開該工作者並捲到他的文件；focusKey 每次遞增才重套用，
// 使用者之後手動改篩選／收合不會被拉回。
// 卡片內容由 renderItem 提供（沿用工作者頁面的文件卡片，審核動作與權限不變）。

const STATUS_ORDER = { submitted: 0, returned: 1, missing: 2, approved: 3, na: 4 };

// 排序用的快照：工作者與文件的先後順序只在畫面開啟、或使用者切換篩選時決定一次。
// 如果跟著資料即時排序，上傳／審核後那位工作者會因為「待審數增加」被排到最上面、
// 該文件也會被移到階段最前面，使用者正在看的位置就被推走。
// 顯示的數字與狀態仍然是即時的，只有順序被固定。
function takeOrderSnapshot(summaries) {
  const workers = new Map();
  const items = new Map();
  for (const { person, rows, counts } of summaries) {
    workers.set(person.id, [counts.submitted, counts.returned, counts.missing]);
    for (const item of rows) items.set(item.id, STATUS_ORDER[documentGroup(item)]);
  }
  return { workers, items };
}

// 展開狀態由上層控制（一次只展開一個階段），預設全部收起。
function StageGroup({ stage, items, approved, applicable, pending, open, onToggle, renderItem }) {
  return <section className={`doc-stage${pending === 0 ? ' doc-stage-done' : ''}`}>
    <button type="button" className="doc-stage-toggle" aria-expanded={open} onClick={onToggle}>
      <span className="stage-badge">{stage.key}</span>
      <span className="doc-stage-title">{stage.title}</span>
      <span className="doc-stage-count" title="已核准／適用文件">{approved}/{applicable}</span>
      <ChevronDown size={16} aria-hidden="true" className="doc-stage-chevron" />
    </button>
    {open&&<div className="doc-stage-body">{items.map(item => renderItem(item))}</div>}
  </section>;
}

export default function HrDocumentReviewList({ workers, requirements, renderItem, focusWorkerId = null, focusFilter = null, focusKey = 0 }) {
  const [filter, setFilter] = useState(null); // null＝尚未手動選擇，改用預設
  const [query, setQuery] = useState('');
  // undefined＝使用者尚未點選，改用預設（只有一位工作者時直接展開）；null＝全部收起。
  const [openId, setOpenId] = useState(undefined);
  const [openStage, setOpenStage] = useState(null); // 目前展開的階段（A–G），同一時間只展開一個；null＝全部收起

  const summaries = useMemo(() => workers.map(person => {
    const rows = requirements.filter(item => Number(item.worker_id) === Number(person.id));
    const counts = { submitted: 0, returned: 0, missing: 0, approved: 0, na: 0 };
    for (const item of rows) counts[documentGroup(item)] = (counts[documentGroup(item)] || 0) + 1;
    return { person, rows, counts, applicable: rows.length - counts.na };
  }), [workers, requirements]);

  // 依「需要處理」排序（待審多的在前），順序用快照固定，見 takeOrderSnapshot。
  const [order, setOrder] = useState(() => takeOrderSnapshot(summaries));
  const sortedSummaries = useMemo(() => {
    const rank = row => order.workers.get(row.person.id) || [row.counts.submitted, row.counts.returned, row.counts.missing];
    return [...summaries].sort((a, b) => {
      const ra = rank(a), rb = rank(b);
      return rb[0] - ra[0] || rb[1] - ra[1] || rb[2] - ra[2]
        || String(a.person.name || '').localeCompare(String(b.person.name || ''), 'zh-Hant');
    });
  }, [summaries, order]);
  const itemRank = item => order.items.get(item.id) ?? STATUS_ORDER[documentGroup(item)];
  function changeFilter(key) { setFilter(key); setOpenStage(null); setOrder(takeOrderSnapshot(summaries)); }

  const totals = summaries.reduce((sum, row) => ({
    submitted: sum.submitted + row.counts.submitted,
    returned: sum.returned + row.counts.returned,
    missing: sum.missing + row.counts.missing,
    approved: sum.approved + row.counts.approved,
  }), { submitted: 0, returned: 0, missing: 0, approved: 0 });

  // 預設：有待審文件就先看待審，否則看全部。
  // 只在畫面剛開啟時決定一次，不能跟著資料即時重算：上傳文件後待審數會從 0 變 1，
  // 預設若跟著從「全部」換成「待審核」，清單會瞬間縮成只剩有待審文件的工作者，
  // 各階段也會被重新建立，畫面就像跳回最上面。使用者按了篩選才會改變。
  const [initialFilter] = useState(() => (totals.submitted > 0 ? 'submitted' : 'all'));
  const activeFilter = filter ?? initialFilter;
  const needle = query.trim().toLowerCase();
  const visible = sortedSummaries.filter(row =>
    (activeFilter === 'all' || row.counts[activeFilter] > 0)
    && (!needle || String(row.person.name || '').toLowerCase().includes(needle)));
  const matchesFilter = item => activeFilter === 'all' || documentGroup(item) === activeFilter;

  // 外部定位：套篩選＋展開該工作者，下一幀捲到他的區塊（平列時捲到第一份文件）。
  useEffect(() => {
    if (!focusKey) return;
    if (focusFilter) { setFilter(focusFilter); setOpenStage(null); }
    if (focusWorkerId != null) setOpenId(focusWorkerId);
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(`doc-focus-${focusWorkerId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在 focusKey 遞增（新的定位請求）時套用
  }, [focusKey]);

  // 待審平列：依工作者排序（同 tile 順序）攤開所有待審文件，保留分組資訊。
  const flatSubmitted = activeFilter === 'submitted'
    ? visible.flatMap(({ person, rows }) => rows
        .filter(item => documentGroup(item) === 'submitted')
        .sort((x, y) => itemRank(x) - itemRank(y))
        .map(item => ({ person, item })))
    : null;

  return <div className="doc-review">
    <div className="doc-filter-bar" role="group" aria-label="文件狀態篩選">
      {DOCUMENT_STATUS_FILTERS.map(([key, label]) => <button type="button" key={key}
        className={`doc-filter${activeFilter === key ? ' is-active' : ''}`}
        aria-pressed={activeFilter === key} onClick={() => changeFilter(key)}>
        <span>{label}</span>{key !== 'all'&&<b>{totals[key]}</b>}
      </button>)}
    </div>
    {summaries.length > 4&&<label className="doc-search">
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜尋工作者" aria-label="搜尋工作者" />
    </label>}
    {visible.length === 0
      ? <p className="doc-review-empty">目前沒有符合的文件。</p>
      : flatSubmitted
      ? <div className="doc-flat-list">{flatSubmitted.map(({ person, item }, index) => {
          const stage = WORKER_STAGES.find(row => row.key === stageOfRequirement(item.name));
          const firstOfWorker = index === 0 || flatSubmitted[index - 1].person.id !== person.id;
          return <section key={item.id} className="doc-flat-item" id={firstOfWorker ? `doc-focus-${person.id}` : undefined}>
            <p className="doc-flat-meta"><strong>{person.name}</strong>{stage&&<span><span className="stage-badge">{stage.key}</span>{stage.title}</span>}</p>
            {renderItem(item)}
          </section>;
        })}</div>
      : <div className="doc-worker-grid">
        {visible.map(({ person, rows, counts, applicable }) => {
          const defaultId = summaries.length === 1 ? summaries[0].person.id : null;
          const expanded = (openId === undefined ? defaultId : openId) === person.id;
          const pending = counts.submitted + counts.returned + counts.missing;
          const stageRows = expanded ? WORKER_STAGES.map(stage => {
            const stageDocs = rows.filter(item => stageOfRequirement(item.name) === stage.key);
            const stageApplicable = stageDocs.filter(item => item.applicable);
            const items = stageDocs.filter(matchesFilter)
              .sort((x, y) => itemRank(x) - itemRank(y) || Number(y.entry_gate) - Number(x.entry_gate));
            return {
              stage, items, applicable: stageApplicable.length,
              approved: stageApplicable.filter(item => item.status === 'approved').length,
              pending: stageApplicable.filter(item => item.status !== 'approved').length,
            };
          }).filter(row => row.items.length) : [];
          return <Fragment key={person.id}>
            <button type="button" id={`doc-focus-${person.id}`} className={`doc-worker-tile${expanded ? ' is-open' : ''}${pending === 0 ? ' is-done' : ''}`}
              aria-expanded={expanded} aria-controls={`doc-worker-panel-${person.id}`}
              onClick={() => { setOpenId(expanded ? null : person.id); setOpenStage(null); }}>
              <span className="doc-worker-name">{person.name}</span>
              <span className="doc-worker-progress" title="已核准／適用文件">{counts.approved}/{applicable}</span>
              <ChevronDown size={16} aria-hidden="true" className="doc-worker-chevron" />
              <span className="doc-worker-badges">
                {counts.submitted > 0&&<span className="doc-badge doc-badge-submitted"><span>待審核</span><b>{counts.submitted}</b></span>}
                {counts.returned > 0&&<span className="doc-badge doc-badge-returned"><span>被退回</span><b>{counts.returned}</b></span>}
                {counts.missing > 0&&<span className="doc-badge doc-badge-missing"><span>待上傳</span><b>{counts.missing}</b></span>}
                {pending === 0&&<span className="doc-badge doc-badge-done"><span>文件齊全</span></span>}
              </span>
            </button>
            {expanded&&<section className="doc-worker-panel doc-worker-body" id={`doc-worker-panel-${person.id}`}>
              <h3 className="doc-worker-panel-title">{person.name}</h3>
              {stageRows.length === 0&&<p className="doc-review-empty">目前沒有符合的文件。</p>}
              {stageRows.map(row => <StageGroup key={row.stage.key} {...row} renderItem={renderItem}
                open={openStage === row.stage.key}
                onToggle={() => setOpenStage(openStage === row.stage.key ? null : row.stage.key)} />)}
            </section>}
          </Fragment>;
        })}
      </div>}
  </div>;
}
