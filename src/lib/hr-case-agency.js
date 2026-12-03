// 案件的「負責台灣仲介」：由需求單面試錄用建立的案件，以該需求單派送的台灣仲介為準；
// 管理者直接建立、沒有需求單的案件，才用雇主目前所屬的台灣仲介。
// 這樣雇主換仲介之後，新仲介看不到、也不能操作前仲介辦理中的案件（與聊天室 case 房間的規則一致，見 hr-chat-room-access.js）。
// 回傳 SQL 片段；caseAlias／employerAlias 是查詢中 hr_cases 與 hr_employers 的別名，只接受固定的英數字別名。
const ALIAS = /^[a-z_][a-z0-9_]*$/i;

export function caseTaiwanAgencySql(caseAlias = 'c', employerAlias = 'e') {
  if (!ALIAS.test(caseAlias) || !ALIAS.test(employerAlias)) throw new Error('invalid SQL alias');
  return `COALESCE((SELECT ja.taiwan_agency_id FROM hr_job_order_candidates jc JOIN hr_job_order_routes jr ON jr.id=jc.route_id JOIN hr_job_order_agencies ja ON ja.id=jr.order_agency_id WHERE jc.case_id=${caseAlias}.id ORDER BY jc.id LIMIT 1),${employerAlias}.agency_id)`;
}

// 前端／純函式用：案件列有 case_taiwan_agency_id 就用它，舊資料沒有時才退回雇主所屬仲介。
export function caseTaiwanAgencyId(row) {
  return row?.case_taiwan_agency_id ?? row?.employer_agency_id ?? null;
}
