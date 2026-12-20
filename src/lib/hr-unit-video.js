// 中文 A1 單元講解影片：菲律賓語講解，檔案放 public/videos/unit01.mp4 … unit23.mp4。
// 影片檔由管理者本機放入 repo 後 commit（檔案大，不進程式 PR）；
// 檔案不存在時播放器自動隱藏，不影響單元頁其他功能。
export const UNIT_VIDEO_COUNT = 23;

export function unitVideoSrc(unitIndex, isMandarinA1Course) {
  if (!isMandarinA1Course) return null;
  const position = Number(unitIndex) + 1;
  if (!Number.isInteger(position) || position < 1 || position > UNIT_VIDEO_COUNT) return null;
  return `/videos/unit${String(position).padStart(2, '0')}.mp4`;
}
