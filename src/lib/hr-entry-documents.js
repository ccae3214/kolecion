// 「工作者入境文件」打包清單（純函式，不碰資料庫）。
// 入境時要帶齊的六項：護照、簽證、OEC、照片 2x2、外國人入國工作費用及工資切結書、台灣 SIM 卡號碼。
// 前五項是工作者文件（以 type_key 對應，顯示名稱改字也不受影響），SIM 號碼是工作者欄位資料。

export const ENTRY_DOCUMENT_ITEMS = [
  { key: 'passport_new', label: '護照', documentName: '新護照' },
  { key: 'visa', label: '簽證', documentName: '簽證 Visa' },
  { key: 'oec', label: 'OEC', documentName: 'OEC 出國認證' },
  { key: 'photos', label: '照片2x2', documentName: '照片（2x2 16張及護照尺寸2張）' },
  { key: 'wage_affidavit', label: '外國人入國工作費用及工資切結書', documentName: '外國人入國工作費用及工資切結書' },
];

export const ENTRY_SIM_LABEL = '台灣SIM卡號碼';

const STATUS_TEXT = { approved: '已核准', submitted: '待審核', returned: '退件待修正', missing: '待收件' };

// documents: [{ type_key, name, status, applicable }]；回傳每項的狀態與缺件清單。
export function entryDocumentChecklist(documents, taiwanSimNumber) {
  const byKey = new Map((documents || []).filter(doc => doc.type_key).map(doc => [doc.type_key, doc]));
  const byName = new Map((documents || []).map(doc => [doc.name, doc]));
  const items = ENTRY_DOCUMENT_ITEMS.map(item => {
    const doc = byKey.get(item.key) || byName.get(item.documentName) || null;
    const ready = Boolean(doc && doc.applicable !== false && doc.status === 'approved');
    return { ...item, document: doc, ready, statusText: doc ? (STATUS_TEXT[doc.status] || doc.status) : '尚無文件列' };
  });
  const sim = String(taiwanSimNumber || '').trim();
  const missing = items.filter(item => !item.ready).map(item => `${item.label}（${item.statusText}）`);
  if (!sim) missing.push(`${ENTRY_SIM_LABEL}（尚未登錄）`);
  return { items, sim, missing };
}

// ZIP 內的入境文件清單（中英文），缺件逐項標示，方便入境前核對補齊。
export function entryDocumentsManifest(workerName, checklist, generatedAt = new Date()) {
  const lines = [
    'Entry documents / 工作者入境文件',
    `Worker / 工作者: ${workerName}`,
    `Generated / 產生時間: ${generatedAt.toISOString()}`,
    '',
    ...checklist.items.map(item => `${item.ready ? '[v]' : '[ ]'} ${item.label}：${item.statusText}`),
    `${checklist.sim ? '[v]' : '[ ]'} ${ENTRY_SIM_LABEL}：${checklist.sim || '尚未登錄'}`,
    '',
    checklist.missing.length ? `Missing / 缺件：${checklist.missing.join('、')}` : 'All entry documents ready / 入境文件齊全',
    '',
  ];
  return lines.join('\r\n');
}

export function taiwanSimText(workerName, taiwanSimNumber) {
  return [`台灣 SIM 卡號碼 / Taiwan SIM number`, `工作者 / Worker: ${workerName}`, `號碼 / Number: ${taiwanSimNumber}`, ''].join('\r\n');
}
