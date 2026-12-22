"use client";

// 文件舊版本按需載入（第四輪第 14 項）：主 payload 每份文件要求只帶最新幾版，
// 更舊版本點「載入更舊版本」才用 view=submissions 分頁抓回來，併回該份的歷史清單。
// 三處文件清單（管理員、仲介工作區、會員端）共用同一份邏輯。
import { useCallback, useState } from 'react';
import { fetchHrJson } from '@/lib/hr-fetch';
import { hasOlderSubmissions, mergeSubmissions, olderSubmissionsUrl } from '@/lib/hr-payload-split';

export function useOlderSubmissions() {
  const [olderByRequirement, setOlderByRequirement] = useState({});
  const [loadingRequirementId, setLoadingRequirementId] = useState(null);

  const historyFor = useCallback((requirement, submissions) => mergeSubmissions(
    (submissions || []).filter(sub => Number(sub.requirement_id) === Number(requirement?.id)),
    olderByRequirement[requirement?.id] || [],
  ), [olderByRequirement]);

  const loadOlder = useCallback(async (requirement, loadedHistory) => {
    if (!requirement?.id || loadingRequirementId != null) return;
    const oldest = (loadedHistory || []).reduce(
      (min, sub) => (min == null || Number(sub.id) < min ? Number(sub.id) : min), null);
    setLoadingRequirementId(requirement.id);
    try {
      const { body, response } = await fetchHrJson(olderSubmissionsUrl(requirement.id, oldest));
      if (!response.ok) return;
      const rows = body?.submissions || [];
      if (rows.length) {
        setOlderByRequirement(current => ({
          ...current,
          [requirement.id]: mergeSubmissions(current[requirement.id] || [], rows),
        }));
      }
    } catch { /* 載入失敗就維持現有版本，下次再按 */ }
    finally { setLoadingRequirementId(null); }
  }, [loadingRequirementId]);

  return {
    historyFor,
    loadOlder,
    loadingRequirementId,
    hasOlder: (requirement, loadedCount) => hasOlderSubmissions(requirement, loadedCount),
  };
}
