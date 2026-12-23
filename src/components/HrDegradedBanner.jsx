"use client";

// 降級橫幅（系統盲點 7）：payload 帶 degraded 清單時顯示，
// 明說「部分資料讀不到、畫面可能不完整」，不要讓空清單冒充沒資料。
// degraded: [{ section, category, code }]（見 src/lib/hr-error.js createDegradedTracker）
export default function HrDegradedBanner({ degraded }) {
  if (!Array.isArray(degraded) || degraded.length === 0) return null;
  const sections = degraded.map(item => item.section).filter(Boolean).join('、');
  return (
    <p
      role="alert"
      style={{
        margin: '12px 0', padding: '10px 14px', borderRadius: 8,
        background: '#fff4d6', border: '1px solid #e8c96a', color: '#5c4a00',
        fontSize: '.95rem', lineHeight: 1.5,
      }}
    >
      <strong>部分資料暫時讀不到，畫面可能不完整</strong>
      （{degraded.length} 個區塊{sections ? `：${sections}` : ''}）。
      這不代表沒有資料；請稍後重新整理，若持續發生請通知管理員查看伺服器紀錄。
    </p>
  );
}
