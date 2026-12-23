"use client";

// 會員端共用樣式已搬到 src/app/hr-portal.css，由 layout 載入一次（第一性審查第 13 項）。
// 此元件保留為相容殼：舊引用 <PortalStyles/> 不必逐一改，渲染為 null，不再重複注入整份 CSS。
export function PortalStyles() {
  return null;
}
