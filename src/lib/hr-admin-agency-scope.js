// 系統管理員代入仲介工作區看到的案件集合（第四輪第 2 項）：與仲介本人登入時同一口徑。
// 菲律賓仲介看自己所屬工作者的案件；台灣仲介看「案件負責台灣仲介是自己」的案件
// （case_taiwan_agency_id：需求單派送的仲介，沒有需求單才看雇主目前所屬仲介，見 hr-case-agency.js），
// 不用雇主目前所屬仲介判斷——雇主換仲介後，代入新仲介不該看到前仲介的案件，代入前仲介要看得到。
export function adminAgencyCases(cases, { agencyId, agencyType, workerIds } = {}) {
  const ownWorkerIds = workerIds instanceof Set ? workerIds : new Set((workerIds || []).map(Number));
  return (cases || []).filter(item => ownWorkerIds.has(Number(item.worker_id))
    || (agencyType === 'taiwan'
      && Number(item.case_taiwan_agency_id ?? item.employer_agency_id) === Number(agencyId)));
}
