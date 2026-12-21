"use client";

// 會員端共用搜尋欄（第三輪第 12 項）：放大鏡＋清除 X，各清單同一副樣子，
// 手機不用長按全選刪字。管理端沿用 HrManagement 內的 SearchBar（樣式屬管理主題）。
import { Search, X } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { pickLang } from '@/lib/language';

export default function HrSearchBar({ value, onChange, placeholder, ariaLabel, style }) {
  const { lang } = useLanguage();
  const clearLabel = pickLang(lang, '清除搜尋', 'Clear search', 'I-clear ang paghahanap');
  return <label role="search" style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 40, padding: '0 8px 0 12px', borderRadius: 10, border: '1px solid var(--line,#dce6df)', background: '#fff', boxSizing: 'border-box', ...style }}>
    <Search size={15} aria-hidden="true" style={{ flexShrink: 0, color: '#65746c' }} />
    <input type="search" value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} aria-label={ariaLabel || placeholder}
      style={{ flex: 1, minWidth: 0, border: 0, outline: 'none', background: 'transparent', font: 'inherit', fontSize: '13.5px', padding: '8px 0' }} />
    {value && <button type="button" onClick={() => onChange('')} aria-label={clearLabel} title={clearLabel}
      style={{ flexShrink: 0, display: 'grid', placeItems: 'center', width: 28, height: 28, border: 0, borderRadius: 999, background: '#eef3f0', color: '#52675b', cursor: 'pointer' }}>
      <X size={14} aria-hidden="true" />
    </button>}
  </label>;
}
