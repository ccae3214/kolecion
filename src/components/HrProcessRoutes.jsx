"use client";

// 來台程序步驟的共用實作（第二輪第 16 項）：仲介成員端、管理員代入版與
// 非仲介會員的來台程序頁共用同一份路線摺疊＋步驟編輯，不再各寫一份。
// 能不能編輯哪一步由父層的 canEditStep 決定（成員端依 STEP_OWNERS 分工、
// 管理員代入版全部可編輯，API 端 canManageStep 對 admin 本來就全開）；
// 儲存走父層 onSave（兩邊都是既有的 application-step API）。

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { SINGLE_DATE_STEPS, STEP_DATE_LABELS, PROCESS_ROUTES, routeOfStep } from '@/lib/hr-worker-progress';
import { OWNER_LABELS, STEP_OWNERS } from '@/lib/hr-case-flow';

// 赴台申請程序的單一步驟：預設只顯示一行（步驟、備註、日期、狀態），點開才出現日期與備註的編輯欄位。
function ApplicationStepRow({ step, canEdit, saving, onSave }) {
  const [open, setOpen] = useState(false);
  const singleDate = SINGLE_DATE_STEPS.has(step.step_key);
  const day = value => (value ? String(value).slice(0, 10) : '');
  const state = step.completed_on ? 'approved' : step.started_on ? 'submitted' : 'missing';
  const statusText = step.completed_on ? '已完成' : step.started_on ? '進行中' : '尚未開始';
  const when = day(step.completed_on) || day(step.started_on);
  const owner = STEP_OWNERS[step.step_key];
  const training = step.step_key === 'training';
  return <div className={`step-compact${open ? ' is-open' : ''}`}>
    <button type="button" className="step-compact-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span className="step-compact-name">{step.label}{owner&&<small> · {`${OWNER_LABELS[owner]}辦理`}</small>}</span>
      {step.note&&<span className="step-compact-note">{step.note}</span>}
      {when&&<time>{when}</time>}
      <span className={`doc-status doc-${state}`}>{statusText}</span>
      <ChevronDown size={16} aria-hidden="true" className="step-compact-chevron" />
    </button>
    {open&&<form className="step-compact-form" onSubmit={onSave}>
      {singleDate
        ? <label>{STEP_DATE_LABELS[step.step_key]||'辦理日期'}<input type="date" name="completedOn" defaultValue={day(step.completed_on)} disabled={!canEdit}/></label>
        : <>
          <label>{training?'訓練開始日':'辦件／開始日'}<input type="date" name="startedOn" defaultValue={day(step.started_on)} disabled={!canEdit}/></label>
          <label>{training?'訓練完成日':'完成／出件日'}<input type="date" name="completedOn" defaultValue={day(step.completed_on)} disabled={!canEdit}/></label>
        </>}
      <input className="step-compact-note-input" name="note" placeholder="狀態／備註" defaultValue={step.note||''} disabled={!canEdit}/>
      {canEdit&&<button disabled={saving}>{saving?'儲存中…':'儲存'}</button>}
    </form>}
  </div>;
}

// 申請程序依 VISA／OEC 兩條路線分組（前置與入境後各一組）；預設只展開目前進行到的那一組，其餘收合並顯示完成進度。
export default function HrProcessRoutes({ steps, canEditStep, stepSaving, onSave }) {
  const groups = PROCESS_ROUTES.map(route => {
    const items = steps.filter(step => routeOfStep(step.step_key) === route.key);
    return { route, items, done: items.filter(step => step.completed_on).length };
  }).filter(group => group.items.length);
  const currentKey = (groups.find(group => group.done < group.items.length) || {}).route?.key || '';
  const [initialKey] = useState(currentKey);
  const [toggled, setToggled] = useState({});
  return <div className="route-list">
    {groups.map(({ route, items, done }) => {
      const isOpen = route.key in toggled ? toggled[route.key] : route.key === initialKey;
      return <section key={route.key} className={`route-card route-${route.key}${done === items.length ? ' route-done' : ''}`}>
        <button type="button" className="route-toggle" aria-expanded={isOpen} onClick={() => setToggled(current => ({ ...current, [route.key]: !isOpen }))}>
          <span className="route-badge">{route.badge}</span>
          <strong className="route-heading">{route.title}</strong>
          <span className="route-count" title="已完成">{done}/{items.length}</span>
          <ChevronDown size={16} aria-hidden="true" className="route-chevron" />
        </button>
        {isOpen&&<div className="route-body">
          <p className="route-summary">{route.summary}</p>
          {items.map(step => <ApplicationStepRow key={step.id} step={step} canEdit={canEditStep(step)} saving={stepSaving === `${step.case_id}:${step.step_key}`} onSave={event => onSave(event, step)} />)}
        </div>}
      </section>;
    })}
  </div>;
}
