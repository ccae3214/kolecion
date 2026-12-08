// LINE 機器人只處理「指令」；會員一般的聊天回覆（例如「好的，我已經登入了」）不再被當成指令。
// 以前用「句子裡包含關鍵字」判斷，結果只要訊息裡有「登入」「網站」「案件」「status」等字，
// 就會回覆登入／驗證或案件資料，會員只是想回訊息卻一直收到身分驗證。
// 這個檔案不引用 '@/…'，方便 node --test 直接載入測試。

// 整句就是這些字（可加「我的」「my」前綴、結尾問號）才算指令。
const COMMAND_WORDS = [
  // 說明／測試
  '說明', 'help', '測試', 'test', 'ping',
  // 網站／登入／註冊
  '會員網站', '人力網站', '網站', '登入', '註冊', '加入會員', 'website', 'register', 'sign ?in', 'portal',
  // 會員類型／選單
  '會員類型', '會員身分', '會員身份', '類型', 'member type', 'membership type', 'role', 'rich menu', '圖文選單', '選單', 'menu',
  // 文件
  '文件', '護照', 'psa', '出生證明', 'documents?', 'passport', 'birth certificate', 'dokumento', 'pasaporte',
  // 待辦
  '待辦', '待辦事項', '待處理', '工作事項', 'tasks?', 'to-?do(?: list)?', 'pending work', 'gawain', 'nakabinbin',
  // 體檢／訓練
  '體檢', '訓練', '體檢[／/]訓練', 'medical', 'training', 'medical ?[／/] ?training', 'kalusugan', 'pagsasanay',
  // 案件
  '仲介', '雇主', '案件', '進度', '狀態', '案件進度', '工作者', '工人', 'agency', 'employer', 'cases?', 'progress', 'status',
  'workers?', 'ahensya', 'manggagawa', 'kaso', 'progreso',
];
const COMMAND_PATTERN = new RegExp(`^(?:我的|my |aking )?(?:${COMMAND_WORDS.join('|')})[?？!！。.]?$`, 'i');

// 沒有綁定會員的人：只有打招呼或明確要註冊／說明時，才回註冊引導。
const GUEST_PATTERN = /^(?:hi|hello|hey|哈囉|你好|您好|嗨|說明|help|測試|test|ping|開始|start)[?？!！。.]?$/i;

const normalize = text => String(text ?? '').trim().replace(/\s+/g, ' ');

// 圖文選單送出的固定文字（任何語言）一律是指令；其餘需整句符合指令字詞。
export function isLineCommand(text, menuCommandTexts = new Set()) {
  const value = normalize(text);
  if (!value) return false;
  if (menuCommandTexts.has(value)) return true;
  const lower = value.toLowerCase();
  for (const command of menuCommandTexts) if (String(command).toLowerCase() === lower) return true;
  return COMMAND_PATTERN.test(value);
}

export function isGuestPrompt(text, menuCommandTexts = new Set()) {
  return GUEST_PATTERN.test(normalize(text)) || isLineCommand(text, menuCommandTexts);
}
