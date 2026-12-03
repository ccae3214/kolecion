"use client";

import { useEffect, useRef } from 'react';
// 雇主補充資料、家庭成員、被照顧人的共用表單欄位與唯讀摘要。
// 會員工作區（HrMemberPortal）與管理端（HrManagement）共用；版面差異用 cls 傳入。
// 顯示文字都是中文，英文由 hr-translations-employer.js 依文字節點自動對照。

import {
  CARE_RECIPIENT_CONTEXT_KEYS, CARE_RELATION_OPTIONS, DORM_OPTIONS, WORK_DAYS_MAX, WORK_MONTHS_MAX, EMPTY_CARE_RECIPIENT, FAMILY_RELATION_OPTIONS, GENDER_OPTIONS,
  HEALTH_CONDITION_OPTIONS, REQUIRED_CARE_STATUS_KEYS, MAX_FAMILY_MEMBERS, cleanCareRecipient, cleanEmployerProfile, isHomeEmployer,
} from '@/lib/hr-employer-profile';

// 會員工作區的預設樣式。管理端傳入自己的 CSS module 類別。
const PORTAL_CLASSES = { field: '', button: '', actions: 'candidate-actions' };
const WIDE = { gridColumn: '1 / -1' };
const FIELDSET_STYLE = { ...WIDE, margin: 0, padding: 12, border: '1px solid #d8dee4', borderRadius: 10, minWidth: 0, display: 'grid', gap: 10 };
const ROW_STYLE = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8, alignItems: 'end' };
const CHECK_STYLE = { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400 };
const CHECK_INPUT_STYLE = { width: 'auto', margin: 0 };
const HINT_STYLE = { ...WIDE, margin: 0, fontSize: 13.5, opacity: 0.75 };
const INVALID_FIELDSET_STYLE = { borderColor: '#b3261e', borderWidth: 2, background: '#fdf2f1' };
const INVALID_TEXT_STYLE = { margin: 0, color: '#b3261e', fontSize: 13.5, fontWeight: 600 };
const MEMBER_DIVIDER = { borderTop: '1px dashed #d8dee4', paddingTop: 10 };

const labelOf = (options, key) => options.find(([value]) => value === key)?.[1] || '';

function TextInput({ cls, label, value, onChange, wide, ...rest }) {
  return <label className={cls.field || undefined} style={wide ? WIDE : undefined}>{label}<input value={value ?? ''} onChange={event => onChange(event.target.value)} {...rest} /></label>;
}

function SelectInput({ cls, label, value, onChange, options, wide, ...rest }) {
  return <label className={cls.field || undefined} style={wide ? WIDE : undefined}>{label}<select value={value ?? ''} onChange={event => onChange(event.target.value)} {...rest}><option value="">請選擇</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}

function CheckInput({ label, checked, onChange }) {
  return <label style={CHECK_STYLE}><input type="checkbox" style={CHECK_INPUT_STYLE} checked={checked} onChange={event => onChange(event.target.checked)} />{label}</label>;
}

function FamilyMembersEditor({ value, set, cls }) {
  const members = value.familyMembers || [];
  const update = (index, patch) => set({ familyMembers: members.map((member, i) => (i === index ? { ...member, ...patch } : member)) });
  return <fieldset style={FIELDSET_STYLE}>
    <legend>家庭成員</legend>
    <p style={{ margin: 0, fontSize: 13.5, opacity: 0.75 }}>家庭看護與家庭幫傭雇主必填，請列出同住或需要照顧的家人。</p>
    <CheckInput label="無其他同住家人（獨居）" checked={Boolean(value.livesAlone)} onChange={livesAlone => set({ livesAlone, familyMembers: livesAlone ? [] : members })} />
    {!value.livesAlone && <>
      {members.map((member, index) => <div style={index ? { ...ROW_STYLE, ...MEMBER_DIVIDER } : ROW_STYLE} key={index}>
        <SelectInput cls={cls} label="關係" value={member.relation} options={FAMILY_RELATION_OPTIONS} required onChange={relation => update(index, { relation })} />
        <TextInput cls={cls} label="年齡" type="number" min="0" max="120" inputMode="numeric" required value={member.age} onChange={age => update(index, { age })} />
        <SelectInput cls={cls} label="性別" value={member.gender} options={GENDER_OPTIONS} required onChange={gender => update(index, { gender })} />
        <CheckInput label="同住" checked={member.livesTogether !== false} onChange={livesTogether => update(index, { livesTogether })} />
        <div className={cls.actions}><button type="button" className={cls.button} onClick={() => set({ familyMembers: members.filter((_, i) => i !== index) })}>移除</button></div>
      </div>)}
      {members.length < MAX_FAMILY_MEMBERS && <div className={cls.actions}><button type="button" className={cls.button} onClick={() => set({ familyMembers: [...members, { relation: '', age: '', gender: '', livesTogether: true }] })}>新增家庭成員</button></div>}
    </>}
  </fieldset>;
}

// 雇主補充資料：性別、年齡、家庭成員（家庭類）、公司資料（工廠）。
// 電話與地址是雇主資料表原有欄位，仍由呼叫端的表單負責。放在 CSS grid 容器內使用。
export function EmployerProfileFields({ employerType, value, onChange, cls = PORTAL_CLASSES }) {
  const profile = value || {};
  const set = patch => onChange({ ...profile, ...patch });
  const home = isHomeEmployer(employerType);
  return <>
    <SelectInput cls={cls} label="性別" value={profile.gender} options={GENDER_OPTIONS} required={home} onChange={gender => set({ gender })} />
    <TextInput cls={cls} label="年齡" type="number" min="18" max="120" inputMode="numeric" required={home} value={profile.age} onChange={age => set({ age })} />
    {!home && <p style={HINT_STYLE}>公司或機構請填負責人的性別與年齡。</p>}
    {home && <FamilyMembersEditor value={profile} set={set} cls={cls} />}
    {employerType === 'factory' && <>
      <TextInput cls={cls} label="統一編號" required maxLength={20} value={profile.companyRegNo} onChange={companyRegNo => set({ companyRegNo })} />
      <TextInput cls={cls} label="負責人姓名" required maxLength={120} value={profile.responsiblePerson} onChange={responsiblePerson => set({ responsiblePerson })} />
      <TextInput cls={cls} label="工廠登記證號" maxLength={40} value={profile.factoryRegNo} onChange={factoryRegNo => set({ factoryRegNo })} />
      <TextInput cls={cls} label="工作地點地址" maxLength={300} value={profile.workAddress} onChange={workAddress => set({ workAddress })} />
      <SelectInput cls={cls} label="是否提供宿舍" value={profile.dormProvided} options={DORM_OPTIONS} onChange={dormProvided => set({ dormProvided })} />
      {profile.dormProvided === 'yes' && <TextInput cls={cls} label="宿舍地址" maxLength={300} value={profile.dormAddress} onChange={dormAddress => set({ dormAddress })} />}
    </>}
  </>;
}

// 工作類型為家庭看護、家庭幫傭時，需求單要填的被照顧人資料。放在 CSS grid 容器內使用。
// invalid：送出時缺少的欄位（relation／age／gender／conditions），會標上 aria-invalid 與紅框，並提供 data-care-field 讓表單捲動、聚焦。
export function CareRecipientFields({ value, onChange, cls = PORTAL_CLASSES, invalid = [] }) {
  const bad = key => invalid.includes(key);
  const care = cleanCareRecipient({ ...EMPTY_CARE_RECIPIENT, ...(value || {}) });
  const set = patch => onChange({ ...care, ...patch });
  function toggle(key, checked) {
    let next = new Set(care.conditions);
    if (!checked) next.delete(key);
    else if (key === 'healthy') {
      next = new Set([...next].filter(item => CARE_RECIPIENT_CONTEXT_KEYS.has(item)));
      next.add(key);
    } else if (REQUIRED_CARE_STATUS_KEYS.has(key)) {
      next.delete('healthy');
      next.add(key);
    } else next.add(key);
    set({ conditions: [...next] });
  }
  return <fieldset style={FIELDSET_STYLE}>
    <legend>被照顧人</legend>
    <p style={{ margin: 0, fontSize: 13.5, opacity: 0.75 }}>被照顧人的個人資訊，只供工作者了解被照顧者的身體狀況，以及所屬仲介辦理案件使用。為保護隱私，不需填寫被照顧人的全名或病歷資料。</p>
    <div style={ROW_STYLE}>
      <SelectInput cls={cls} label="被照顧人與雇主的關係" value={care.relation} options={CARE_RELATION_OPTIONS} required data-care-field="relation" aria-invalid={bad('relation') || undefined} onChange={relation => set({ relation })} />
      <TextInput cls={cls} label="被照顧人年紀" type="number" min="0" max="120" inputMode="numeric" required data-care-field="age" aria-invalid={bad('age') || undefined} value={care.age} onChange={age => set({ age })} />
      <label className={cls.field || undefined}>被照顧人月份（選填）
        <select value={care.ageMonths} onChange={event => set({ ageMonths: event.target.value })}>
          <option value="">--</option>{Array.from({ length: 12 }, (_, index) => <option key={index} value={String(index)}>{index}</option>)}
        </select>
        <small>未滿 1 歲請填 0 歲，並選擇月份</small>
      </label>
      <SelectInput cls={cls} label="被照顧人性別" value={care.gender} options={GENDER_OPTIONS} required data-care-field="gender" aria-invalid={bad('gender') || undefined} onChange={gender => set({ gender })} />
    </div>
    <fieldset data-care-field="conditions" aria-invalid={bad('conditions') || undefined} aria-describedby={bad('conditions') ? 'care-conditions-error' : undefined} style={{ ...FIELDSET_STYLE, gridColumn: 'auto', ...(bad('conditions') ? INVALID_FIELDSET_STYLE : null) }}>
      <legend>被照顧人身體狀況（可複選，至少一項）</legend>
      {bad('conditions') && <p id="care-conditions-error" role="alert" style={INVALID_TEXT_STYLE}>請至少勾選一項身體狀況。</p>}
      {HEALTH_CONDITION_OPTIONS.map(([key, text]) => <CheckInput key={key} label={text} checked={care.conditions.includes(key)} onChange={checked => toggle(key, checked)} />)}
    </fieldset>
    <label className={cls.field || undefined}>診斷或身體狀況補充說明<textarea rows="3" maxLength={500} value={care.diagnosis} onChange={event => set({ diagnosis: event.target.value })} /></label>
  </fieldset>;
}

// 需求單上的被照顧人摘要（唯讀）。每個片段各自是一個文字節點，英文才翻得到。
export function CareRecipientSummary({ value }) {
  const care = cleanCareRecipient(value);
  const conditions = Array.isArray(care.conditions) ? care.conditions : [];
  const hasAge = care.age !== '' && care.age !== undefined && care.age !== null;
  if (!care.relation && !hasAge && !care.gender && conditions.length === 0) return null;
  return <div style={{ margin: '8px 0', fontSize: 13.5 }}>
    <strong>被照顧人</strong>
    <p style={{ margin: '4px 0' }}>
      {care.relation && <span>{labelOf(CARE_RELATION_OPTIONS, care.relation)}</span>}
      {hasAge && <span> · {care.age} 歲</span>}
      {hasAge && care.ageMonths !== '' && <span> {care.ageMonths} 個月</span>}
      {care.gender && <span> · {labelOf(GENDER_OPTIONS, care.gender)}</span>}
    </p>
    {conditions.length > 0 && <ul style={{ margin: '4px 0', paddingLeft: 18 }}>{conditions.map(key => <li key={key}>{labelOf(HEALTH_CONDITION_OPTIONS, key)}</li>)}</ul>}
    {care.diagnosis && <p style={{ margin: '4px 0' }}>{care.diagnosis}</p>}
  </div>;
}

// 工作天數：選擇「幾個月 + 幾日」，最多 36 個月 + 0 日（選 36 個月時，日只能是 0）。選填，兩個都留空代表沒填。
export function WorkPeriodFields({ months, days, onChange }) {
  const atMax = String(months) === String(WORK_MONTHS_MAX);
  const monthOptions = Array.from({ length: WORK_MONTHS_MAX + 1 }, (_, index) => index);
  const dayOptions = Array.from({ length: atMax ? 1 : WORK_DAYS_MAX + 1 }, (_, index) => index);
  return <label>工作天數（選填）
    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <select value={months} onChange={event => onChange({ workMonths: event.target.value, workDays: String(event.target.value) === String(WORK_MONTHS_MAX) ? '0' : days })}>
        <option value="">--</option>{monthOptions.map(value => <option key={value} value={String(value)}>{value}</option>)}
      </select><span>個月</span>
      <select value={atMax ? '0' : days} onChange={event => onChange({ workDays: event.target.value })}>
        <option value="">--</option>{dayOptions.map(value => <option key={value} value={String(value)}>{value}</option>)}
      </select><span>日</span>
    </span>
    <small>最多 36 個月 + 0 日</small>
  </label>;
}

// 需求單上的工作天數與發文日摘要（唯讀）。每個片段各自是一個文字節點，英文才翻得到。
export function OrderExtraSummary({ order }) {
  const months = order?.work_months, days = order?.work_days;
  const hasPeriod = (months !== null && months !== undefined) || (days !== null && days !== undefined);
  const issue = order?.issue_date ? String(order.issue_date).slice(0, 10) : '';
  if (!hasPeriod && !issue) return null;
  return <div style={{ margin: '8px 0', fontSize: 13.5 }}>
    {hasPeriod ? <p style={{ margin: '4px 0' }}><span>工作天數：</span><span>{months || 0}</span><span> 個月</span><span> · </span><span>{days || 0}</span><span> 日</span></p> : null}
    {issue ? <p style={{ margin: '4px 0' }}><span>發文日：</span><span>{issue}</span><span> · </span><span>自發文日起 6+3 個月有效期限</span></p> : null}
  </div>;
}

// 「基本資料」頁的雇主欄位（放在 <dl className="workspace-basic-fields"> 裡）。
export function EmployerProfileItems({ employer }) {
  const profile = cleanEmployerProfile(employer?.employer_profile);
  const type = employer?.employer_type;
  const dash = '—';
  const members = profile.familyMembers;
  return <>
    <div><dt>電話</dt><dd>{employer?.phone || dash}</dd></div>
    <div><dt>地址</dt><dd>{employer?.address || dash}</dd></div>
    <div><dt>性別</dt><dd>{profile.gender ? labelOf(GENDER_OPTIONS, profile.gender) : dash}</dd></div>
    <div><dt>年齡</dt><dd>{profile.age ? <>{profile.age} 歲</> : dash}</dd></div>
    {isHomeEmployer(type) && <div><dt>家庭成員</dt><dd>{profile.livesAlone ? '無其他同住家人（獨居）' : members.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{members.map((member, index) => <li key={index}>
      <span>{labelOf(FAMILY_RELATION_OPTIONS, member.relation)}</span><span> · {member.age} 歲</span><span> · {labelOf(GENDER_OPTIONS, member.gender)}</span>{member.livesTogether && <><span> · </span><span>同住</span></>}
    </li>)}</ul> : dash}</dd></div>}
    {type === 'factory' && <>
      <div><dt>統一編號</dt><dd>{profile.companyRegNo || dash}</dd></div>
      <div><dt>負責人姓名</dt><dd>{profile.responsiblePerson || dash}</dd></div>
      <div><dt>工廠登記證號</dt><dd>{profile.factoryRegNo || dash}</dd></div>
      <div><dt>工作地點地址</dt><dd>{profile.workAddress || dash}</dd></div>
      <div><dt>是否提供宿舍</dt><dd>{profile.dormProvided ? labelOf(DORM_OPTIONS, profile.dormProvided) : dash}{profile.dormProvided === 'yes' && profile.dormAddress ? ` · ${profile.dormAddress}` : ''}</dd></div>
    </>}
  </>;
}

// 選填欄位的收合區塊：手機（寬度 700px 以下）第一次顯示時預設收起，避免表單太長；
// 桌機、或裡面已經有資料時預設展開。放在 CSS grid 容器內使用（樣式在 HrMemberPortal 的 PortalStyles）。
export function OptionalFields({ title, hasValue = false, children }) {
  const box = useRef(null);
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current) return;
    decided.current = true;
    if (!hasValue && box.current && window.matchMedia('(max-width: 700px)').matches) box.current.open = false;
  }, [hasValue]);
  return <details ref={box} className="form-wide optional-fields" open>
    <summary>{title}</summary>
    <div className="optional-fields-body">{children}</div>
  </details>;
}
