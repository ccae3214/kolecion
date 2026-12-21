"use client";

// 清單搜尋／篩選記憶（第三輪第 12 項）：每個清單一份 sessionStorage，
// 重新整理保留、關分頁清除；不同清單用不同 key，互不干擾
// （名冊雇主／工作者子分頁各自獨立就是靠 key 分開）。
import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'hr-list-memory:';

function defaultStorage() {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}

export function readListMemory(key, fallback, storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    // 型別和預設值對不上（舊版格式／被改過）就退回預設，不讓清單壞掉。
    if (typeof parsed !== typeof fallback) return fallback;
    if (fallback && typeof fallback === 'object' && (parsed === null || Array.isArray(parsed) !== Array.isArray(fallback))) return fallback;
    return parsed;
  } catch { return fallback; }
}

export function writeListMemory(key, value, storage = defaultStorage()) {
  try { storage?.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* 隱私模式等寫不進去就只留 state */ }
}

// useState 的記憶版：掛載後讀 sessionStorage 套回（不在初始 render 讀，
// 免得伺服器與瀏覽器第一次畫面不一致），每次變更寫回。
// key 固定不變（一個清單一個 key）；要換清單就換元件或 key。
export function useListMemoryState(key, initial) {
  const [value, setValueState] = useState(initial);
  useEffect(() => {
    const stored = readListMemory(key, initial);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載後與 sessionStorage 同步
    if (stored !== initial) setValueState(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在掛載時讀一次
  }, [key]);
  const setValue = useCallback(next => {
    setValueState(previous => {
      const resolved = typeof next === 'function' ? next(previous) : next;
      writeListMemory(key, resolved);
      return resolved;
    });
  }, [key]);
  return [value, setValue];
}
