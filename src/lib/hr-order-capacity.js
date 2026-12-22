// 需求單名額與狀態驗證（第四輪第 11 項）：名額不得小於已錄用人數、
// 已額滿不可改回 open 繼續挑人、挑選前先看已錄用人數。純函式，可單獨測試。

export const ORDER_CAPACITY_ERRORS = {
  headcountBelowHired: '需求人數不能少於已錄用人數，請先撤銷錄用或調高需求人數。',
  filledReopen: '此需求單已額滿，不能改回開放繼續挑人；如需增額請先調高需求人數。',
  cancelledReopen: '此需求單已取消，不能改回開放；請建立新的需求單。',
  noSlots: '此需求單的錄用人數已達需求人數，無法再挑選或指定人選。',
};

// 編輯需求單（管理員改狀態／名額）前的檢查。回傳錯誤字串或 null。
// hiredCount：這張單已錄用（passed）的人數。
export function validateOrderEdit({ currentStatus, nextStatus, headcount, hiredCount = 0 }) {
  const hired = Number(hiredCount) || 0;
  if (Number.isInteger(headcount) && headcount < hired) return ORDER_CAPACITY_ERRORS.headcountBelowHired;
  if (nextStatus === 'open' && currentStatus === 'filled') {
    // 只有先調高名額（headcount > 已錄用）才准重開；名額沒變大就是繞過額滿。
    if (!(Number.isInteger(headcount) && headcount > hired)) return ORDER_CAPACITY_ERRORS.filledReopen;
  }
  if (nextStatus === 'open' && currentStatus === 'cancelled') return ORDER_CAPACITY_ERRORS.cancelledReopen;
  return null;
}

// 還能不能再挑／指定人選：狀態 open 且已錄用人數未達名額。
export function canPickMore({ status, headcount, hiredCount = 0 }) {
  return status === 'open' && (Number(hiredCount) || 0) < (Number(headcount) || 0);
}
