// 共用的 PDF 履歷匯入：PDF 交給伺服器端 Rust 解析器（文字層、掃描檔 OCR、照片），這裡負責欄位辨識。
// 工作者頁面、管理者與仲介編輯工作者履歷時共用，確保解析結果一致。
import { pickLang } from '@/lib/language';
export const WORKER_RESUME_YES_NO = new Set(['hasTattoo','smokes','drinksAlcohol','willingToWorkWithPets','seriousIllness','operationLast12Months','allergies','dayOffChores','finishChoresBeforeOuting','returnBy8PM','makeupAtWork','workOnDaysOff','workedAbroad']);
const RESUME_IMPORT_LABELS = [
  ['referenceNo',['resume reference number','reference no','resume no','履歷編號']],['birthDate',['date of birth','birth date','出生日期']],['gender',['sex','gender','性別']],['birthplace',['place of birth','birthplace','出生地']],['address',['address','present address','地址']],['height',['height','身高']],['weight',['weight','體重']],['skinComplexion',['complexion','skin complex','膚色']],['maritalStatus',['marital status','婚姻狀況']],['religion',['religion','宗教']],['hobby',['hobbies','hobby','興趣']],
  ['spouseName',['spouse name','husband/wife','配偶姓名']],['spouseOccupation',['spouse occupation','配偶職業']],['spouseAge',['spouse age','配偶年齡']],['numberOfChildren',['number of children','no. of children','子女人數']],['childrenAges',['children ages','ages of children','子女年齡']],['fatherName',['father name','父親姓名']],['fatherOccupation',['father occupation','父親職業']],['fatherBirthDate',['father date of birth','father birth date','父親出生日期']],['motherName',['mother name','母親姓名']],['motherOccupation',['mother occupation','母親職業']],['motherBirthDate',['mother date of birth','mother birth date','母親出生日期']],['brotherCount',['number of brothers','兄弟人數']],['brotherAges',['brothers ages','兄弟年齡']],['sisterCount',['number of sisters','姊妹人數']],['sisterAges',['sisters ages','姊妹年齡']],['familyRank',['birth order','家中排行']],['caregiverDuringOverseas',['child caregiver while abroad','出國工作期間子女照顧者']],['education',['education','educational attainment','教育背景']],['coursesCompleted',['course completed','courses completed','courses attended','training completed','完成課程']],['languages',['language','languages','language proficiency','語言能力']],['cookingSkills',['cooking skills','烹飪技能']],['applianceSkills',['home electrical appliance operation','appliances operated','home appliances','家電操作']],['childcareSkills',['childcare skills','嬰幼兒照護技能']],['experienceNewborn',['newborn experience','newborn care experience','新生兒照護經驗']],['experienceChildren',['childcare experience','children care experience','兒童照護經驗']],['experienceElderly',['elderly care experience','elder care experience','長者照護經驗']],['experienceDisabled',['disabled care experience','身心障礙者照護經驗']],['hasTattoo',['tattoo','do you have a tattoo','是否有刺青']],['smokes',['smoking','do you smoke','是否吸菸']],['drinksAlcohol',['drinking alcohol','do you drink alcohol','是否飲酒']],['petExperience',['pet care experience','pets experience','寵物照護經驗與種類']],['willingToWorkWithPets',['willing to work with pets','是否願意在有寵物的家庭工作']],['seriousIllness',['serious illness','是否曾有重大疾病']],['operationLast12Months',['operation in the last 12 months','surgery in the last 12 months','過去 12 個月是否接受手術']],['allergies',['allergies','do you have allergies','是否有過敏']],['dayOffChores',['chores on day off','休假日是否願意完成家務']],['finishChoresBeforeOuting',['finish chores before going out','外出前是否完成家務']],['returnBy8PM',['return home by 8 pm','休假日是否可於晚上 8 點前返家']],['makeupAtWork',['makeup at work','工作時是否化妝']],['workOnDaysOff',['work on days off','休假日是否願意加班']],['workedAbroad',['worked abroad','是否曾在海外工作']],['employmentHistory',['employment history','work experience','工作經歷']],['overseasWorkDetails',['overseas work details','overseas employment','海外工作地點與期間']],['remarks',['remarks','additional information','其他說明']],
];
function extractResumeFields(text) {
  const fields={};
  for(const rawLine of text.split(/\r?\n/)){
    const line=normalizeResumeLine(rawLine);if(!line)continue;
    for(const [field,aliases] of RESUME_IMPORT_LABELS){
      const escaped=aliases.map(alias=>alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
      const match=line.match(new RegExp(`(?:^|\\s)(?:${escaped})(?:\\s*[:：\\-]\\s*|\\s+)(.+)$`,'i'));
      if(match&&match[1].trim()&&match[1].trim().length<2000&&!fields[field])fields[field]=stripRepeatedResumeLabel(trimAtNextResumeLabel(match[1]),aliases).replace(/^[=:：\-–—\s]+/,'');
    }
  }
  return fields;
}
const QUESTIONNAIRE_YES_NO_LABELS = {
  hasTattoo:['Do you have a tattoo','Do you have tattoos','Have you ever had a tattoo','Tattoo','是否有刺青','是否有紋身'],
  smokes:['Do you smoke','Smoking','是否吸菸','是否抽菸'],
  drinksAlcohol:['Do you drink alcohol','Drinking alcohol','Alcohol','是否飲酒','是否喝酒'],
  willingToWorkWithPets:['Willing to work with pets','Willing to work in a home with pets','是否願意在有寵物的家庭工作'],
  seriousIllness:['Have you ever had a serious illness','Serious illness','是否曾有重大疾病','是否有重大疾病'],
  operationLast12Months:['Have you had surgery in the last 12 months','Surgery in the last 12 months','Operation in the last 12 months','過去 12 個月是否接受手術'],
  allergies:['Do you have allergies','Allergies','是否有過敏','是否有任何過敏'],
  dayOffChores:['Willing to do household chores on your day off','Chores on day off','是否願意於休假日做家務','休假日是否願意完成家務'],
  finishChoresBeforeOuting:['Will you finish your chores before going out','Finish chores before going out','外出前是否完成家務'],
  returnBy8PM:['Can you return home by 8 pm','Return home by 8 pm','休假日是否可於晚上 8 點前返家'],
  makeupAtWork:['Do you wear makeup at work','Makeup at work','工作時是否化妝'],
  workOnDaysOff:['Willing to work on your day off','Work on days off','休假日是否願意加班'],
  workedAbroad:['Have you ever worked abroad','Worked abroad','是否曾在海外工作'],
};
function extractQuestionnaireAnswers(text) {
  const lines=String(text||'').split(/\r?\n/).map(normalizeResumeLine).filter(Boolean);
  const allLabels=Object.values(QUESTIONNAIRE_YES_NO_LABELS).flat().map(label=>label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
  const questionPattern=new RegExp(`(?:${allLabels})`,'i');
  const checkedMarker='(?:☑|☒|✓|✔|√|\\[\\s*[xX✓✔]\\s*\\]|\\(\\s*[xX✓✔]\\s*\\))';
  const anyMarker='(?:☑|☒|✓|✔|√|☐|□|\\[\\s*[xX✓✔ ]\\s*\\]|\\(\\s*[xX✓✔ ]\\s*\\))';
  const answers={};
  for(const [field,labels] of Object.entries(QUESTIONNAIRE_YES_NO_LABELS)){
    const escaped=labels.map(label=>label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).sort((a,b)=>b.length-a.length).join('|');
    const labelPattern=new RegExp(escaped,'i');
    for(let index=0;index<lines.length;index++){
      const match=labelPattern.exec(lines[index]);
      if(!match)continue;
      const nearby=[lines[index].slice(match.index+match[0].length),...lines.slice(index+1,index+4)];
      const answerText=[];
      for(const line of nearby){
        const nextQuestion=line.search(questionPattern);
        answerText.push(nextQuestion>=0?line.slice(0,nextQuestion):line);
        if(nextQuestion>=0)break;
      }
      const answer=answerText.join(' ');
      const options=[...answer.matchAll(/(?:yes|no|是|否)(?![\w])/ig)].map(match=>({value:/^(?:yes|是)$/i.test(match[0])?'是':'否',start:match.index,end:match.index+match[0].length}));
      const markers=[...answer.matchAll(new RegExp(anyMarker,'ig'))].map(match=>({text:match[0],start:match.index,end:match.index+match[0].length,checked:new RegExp(`^${checkedMarker}$`,'i').test(match[0])}));
      let markPlacement='before';
      if(markers.length&&options.length){
        if(markers[0].end<=options[0].start)markPlacement='before';
        else if(markers[markers.length-1].start>=options[options.length-1].end)markPlacement='after';
      }
      const selected=markers.filter(marker=>marker.checked).map(marker=>{
        const target=markPlacement==='before'
          ?options.find(option=>option.start>=marker.end)
          :options.slice().reverse().find(option=>option.end<=marker.start);
        const distance=target?(markPlacement==='before'?target.start-marker.end:marker.start-target.end):Infinity;
        return distance<=12?target.value:'';
      }).filter(Boolean);
      if(selected.length===1){answers[field]=selected[0];break;}
      const explicit=answer.match(/^[\s:：?？-]*(yes|no|是|否)(?![\w])/i);
      if(!markers.length&&explicit&&!/(?:\byes\b|\bno\b|是|否).*(?:\byes\b|\bno\b|是|否)/i.test(answer)){
        answers[field]=/^(?:yes|是)$/i.test(explicit[1])?'是':'否';
        break;
      }
    }
  }
  return answers;
}
function captureResumeSection(text, startPattern, endPattern) {
  const lines=String(text||'').split(/\r?\n/).map(normalizeResumeLine),start=lines.findIndex(line=>startPattern.test(line));
  if(start<0)return '';
  const selected=[];
  for(let index=start;index<lines.length;index++){if(index>start&&endPattern.test(lines[index]))break;if(lines[index])selected.push(lines[index]);}
  return selected.join('\n').slice(0,5000);
}
function stripRepeatedResumeLabel(value, aliases) {
  let result=normalizeResumeLine(value);
  const escaped=[...aliases].sort((a,b)=>b.length-a.length).map(alias=>alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
  const repeatedLabel=new RegExp(`^(?:${escaped})(?:\\s*[:：\\-]\\s*|\\s+)(?=\\S)`,'i');
  for(let count=0;count<8&&repeatedLabel.test(result);count++)result=result.replace(repeatedLabel,'').trim();
  return result;
}
function stripRepeatedPatternLabel(value, labels) {
  let result=normalizeResumeLine(value);
  const repeatedLabel=new RegExp(`^(?:${labels.join('|')})(?:\\s*[:：\\-]\\s*|\\s+)(?=\\S)`,'i');
  for(let count=0;count<8&&repeatedLabel.test(result);count++)result=result.replace(repeatedLabel,'').trim();
  return result;
}
function normalizeResumeLine(value) {
  return String(value||'').replace(/\s+/g,' ').replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'').trim();
}
function trimAtNextResumeLabel(value) {
  const text=normalizeResumeLine(value);
  const patterns=[
    /\b(?:CONTACT\s*(?:NO\.?|NUMBER)|PHONE(?:\s*NO\.?)?|MOBILE(?:\s*NO\.?)?|TELEPHONE(?:\s*NO\.?)?|E-?MAIL|NATIONALITY|DATE\s+OF\s+BIRTH|BIRTH\s+DATE|GENDER|SEX|RELIGION|ADDRESS|HEIGHT|WEIGHT|MARITAL\s+STATUS|EDUCATION|LANGUAGES?|HOBBIES?|POSITION\s+APPLIED|JOB\s+PREFERENCE)(?=\s|[:：]|$)/ig,
    /(?:姓名|聯絡電話|联系电\s*话|電話|电话|國籍|国籍|出生日期|性別|性别|宗教|地址|身高|體重|体重|婚姻狀況|婚姻状况|教育背景|語言能力|语言能力)\s*[:：]/g,
  ];
  let end=text.length;
  for(const pattern of patterns){pattern.lastIndex=0;let match;while((match=pattern.exec(text))){if(match.index>0){end=Math.min(end,match.index);break;}if(match[0].length===0)pattern.lastIndex++;}}
  return text.slice(0,end).replace(/[\s:：,;|–—-]+$/,'').trim();
}

// 把 "April 1, 1987"、"1 April 1987"、"1987/4/1"、"04/01/1987"（菲律賓慣用月/日/年）轉成 YYYY-MM-DD。
// 不經過 Date／toISOString，避免台灣時區（UTC+8）把日期往前推一天；無法辨識時回傳空字串。
const RESUME_MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function toIsoDate(value) {
  const text=normalizeResumeLine(value);
  const build=(year,month,day)=>{const date=new Date(Date.UTC(year,month-1,day));return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`:'';};
  let match=text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if(match){const month=RESUME_MONTHS.indexOf(match[1].slice(0,3).toLowerCase());if(month>=0)return build(Number(match[3]),month+1,Number(match[2]));}
  match=text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/);
  if(match){const month=RESUME_MONTHS.indexOf(match[2].slice(0,3).toLowerCase());if(month>=0)return build(Number(match[3]),month+1,Number(match[1]));}
  match=text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if(match)return build(Number(match[1]),Number(match[2]),Number(match[3]));
  match=text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
  if(match)return build(Number(match[3]),Number(match[1]),Number(match[2]));
  return '';
}
// 雙語履歷的值常以中文標籤開頭（例如「住址 : P1 block 46」），把這段標籤拿掉。
function stripLeadingCjkLabel(value) {
  return String(value||'').replace(/^[\u3400-\u9fff()（）\s]+[:：]\s*(?=\S)/,'').trim();
}
// OCR 常把標籤讀成亂碼（例如「|i\/jj: FILIPINO」）；冒號前很短且含非字母符號時，只保留冒號後的值。
function stripOcrNoisePrefix(value) {
  const text=String(value||''),match=text.match(/^([^:：]{1,12})[:：]\s*(\S.*)$/);
  return match&&/[^A-Za-z\s]/.test(match[1])?match[2].trim():text.trim();
}
function extractPhoneNumber(value) {
  const text=String(value||'');
  return (text.match(/\+?\d[\d\s()-]{6,}\d/)?.[0]||text).replace(/\s+/g,' ').trim();
}
// 勾選記號：文字層只認 ✓✔☑；OCR 常把打勾讀成 Y、V、¥、/，所以掃描檔放寬。
const RESUME_CHECK_TEXT = '(?:✓|✔|☑)';
const RESUME_CHECK_OCR = '(?:✓|✔|☑|√|¥|(?<![A-Za-z])[VvYy]{1,2}(?![A-Za-z])|/)';
const RESUME_LANGUAGE_RATING = /\b(native|good|fair|poor)\b/ig;

// 匯入失敗時丟出的錯誤；code 對應 resumeImportErrorText 的中英文訊息。
export class ResumeImportError extends Error {
  constructor(code) { super(code); this.name = 'ResumeImportError'; this.code = code; }
}
export function resumeImportErrorText(error, lang = 'zh') {
  const code = error?.code;
  switch (code) {
    case 'not_pdf': return pickLang(lang, '請選擇 PDF 履歷檔。', 'Please choose a PDF resume file.');
    case 'too_large': return pickLang(lang, 'PDF 檔案需小於 15 MB。', 'The PDF must be smaller than 15 MB.');
    case 'too_many_pages': return pickLang(lang, '履歷 PDF 最多可有 20 頁。', 'A resume PDF can have at most 20 pages.');
    case 'encrypted': return pickLang(lang, '此 PDF 有密碼保護，請先移除密碼再上傳。', 'This PDF is password-protected. Please remove the password and upload it again.');
    case 'no_text': return pickLang(lang, '這份 PDF 讀不到文字，連掃描辨識（OCR）也無法讀出內容；請改用較清晰的檔案，或直接填寫欄位。', 'No text could be read from this PDF, even with scan recognition (OCR). Please use a clearer file, or fill in the fields manually.');
    case 'ocr_unavailable': return pickLang(lang, '這份 PDF 是掃描影像，但伺服器尚未安裝文字辨識（OCR）元件；請改用可選取文字的 PDF，或直接填寫欄位。', 'This PDF is a scanned image, but text recognition (OCR) is not installed on the server. Please use a PDF with selectable text, or fill in the fields manually.');
    case 'busy': return pickLang(lang, '目前有太多履歷正在解析，請稍候再試一次。', 'Too many resumes are being processed right now. Please try again in a moment.');
    case 'timeout': return pickLang(lang, '解析履歷花太久時間而中止，請改用較小或較清晰的檔案再試。', 'Reading the resume took too long and was stopped. Please try a smaller or clearer file.');
    case 'parser_unavailable': return pickLang(lang, '履歷解析服務暫時無法使用，請稍後再試或直接填寫欄位。', 'The resume reader is temporarily unavailable. Please try again later or fill in the fields manually.');
    case 'network': return pickLang(lang, '無法連線到伺服器，請檢查網路後再試一次。', 'Could not reach the server. Please check your connection and try again.');
    case 'auth': return pickLang(lang, '登入已過期，請重新登入後再試。', 'Your session has expired. Please sign in again.');
    default: return pickLang(lang, '無法讀取此 PDF，請確認檔案未加密且格式正確。', 'Could not read this PDF. Please make sure it is not encrypted and is a valid PDF.');
  }
}
// 匯入成功後顯示的提示；掃描檔（OCR）會多提醒要仔細核對。
export function resumeImportDoneText({ importedPhoto = '', textSource = 'text-layer' } = {}, lang = 'zh') {
  const base = importedPhoto
    ? pickLang(lang, '已讀取履歷文字並自動擷取照片；請檢查資料與照片後再儲存。', 'Resume text was read and the photo was extracted automatically. Please check the data and photo before saving.')
    : pickLang(lang, '已讀取履歷文字並填入可辨識欄位；未找到可用照片，請確認並手動上傳。', 'Resume text was read and recognizable fields were filled in. No usable photo was found; please check and upload one manually.');
  if (textSource === 'text-layer') return base;
  return base + pickLang(lang, '此檔含掃描影像，已用文字辨識（OCR）讀取，請特別仔細核對內容。', ' This file contains scanned pages read with text recognition (OCR); please double-check the content carefully.');
}

// 讀取 PDF 履歷，回傳 { topLevel, parsed, importedPhoto, textSource }；失敗時丟出 ResumeImportError（用 resumeImportErrorText 轉成訊息）。
export async function parseResumePdf(file) {
  if(!file||(file.type!=='application/pdf'&&!String(file.name||'').toLowerCase().endsWith('.pdf')))throw new ResumeImportError('not_pdf');
  if(file.size>15*1024*1024)throw new ResumeImportError('too_large');
  const body=new FormData();body.append('file',file);
  let response;try{response=await fetch('/api/hr/resume-import',{method:'POST',body,cache:'no-store'});}catch{throw new ResumeImportError('network');}
  let result={};try{result=await response.json();}catch{}
  if(response.status===401||response.status===403)throw new ResumeImportError('auth');
  if(!response.ok||!result.ok)throw new ResumeImportError(result.code||'invalid_pdf');
  {
      const extracted=String(result.text||''),importedPhoto=typeof result.photoDataUrl==='string'?result.photoDataUrl:'';
      const checkMarker=!result.textSource||result.textSource==='text-layer'?RESUME_CHECK_TEXT:RESUME_CHECK_OCR;
      const parsed=extractResumeFields(extracted);Object.assign(parsed,extractQuestionnaireAnswers(extracted));delete parsed.remarks;
      for(const key of Object.keys(parsed))if(typeof parsed[key]==='string')parsed[key]=stripLeadingCjkLabel(parsed[key]);
      if(importedPhoto)parsed.photoDataUrl=importedPhoto;
      const educationSection=captureResumeSection(extracted,/EDUCATIONAL\s+BACK(?:GROUND|ROUND)|教育背景/i,/COURSE\s+COMPLETED|完成課程/i);
      const languageSection=captureResumeSection(extracted,/\bLANGUAGE\b|語言/i,/COOKING\s+SKILLS|烹飪/i);
      const cookingSection=captureResumeSection(extracted,/COOKING\s+SKILLS|烹飪/i,/HOME\s+ELECTRICAL\s+APPLIANCE\s+OPERATION|家電操作/i);
      const applianceSection=captureResumeSection(extracted,/HOME\s+ELECTRICAL\s+APPLIANCE\s+OPERATION|家電操作/i,/BABY\s+SITTING|嬰兒及兒童護理|嬰幼兒/i);
      if(educationSection){parsed.education=educationSection;parsed.educationLevels=/doctor|\bph\.?\s?d\b|\bed\.?\s?d\b|博士/i.test(educationSection)?'博士學位':/master|\bmba\b|post.?graduate|研究所|碩士/i.test(educationSection)?'碩士學位':/associate|專科|副學士/i.test(educationSection)&&!/university|bachelor|大學|學士/i.test(educationSection)?'副學士 / 專科學位':/college|university|bachelor|大學|學士/i.test(educationSection)?'學士學位（大學畢業）':/senior\s*high|\bshs\b|grade\s*12|高中畢業|vocational|職業培訓/i.test(educationSection)?'高中畢業':/high\s*school|secondary|高中/i.test(educationSection)?'高中':'';}
      if(languageSection){
        const languageNames=[['English','English|英語'],['Tagalog','Tagalog|Filipino|菲語|塔加洛語'],['Cantonese','Cantonese|廣東話|粵語'],['Mandarin','Mandarin|Chinese|國語|中文']];
        parsed.languageOptions=languageNames.filter(([,pattern])=>new RegExp(pattern,'i').test(languageSection)).map(([name])=>name);
        const languageLines=languageSection.split(/\r?\n/).map(normalizeResumeLine),speakingLine=languageLines.find(line=>/speaking|講/i.test(line)&&/\b(good|fair|poor|native)\b/i.test(line));const ratingLines=speakingLine?[speakingLine]:languageLines.filter(line=>/\b(good|fair|poor|native)\b/i.test(line)&&!/state if|speaking|writing|reading/i.test(line));
        const levels={};for(const [index,name] of parsed.languageOptions.entries()){const ratings=ratingLines.map(line=>line.match(RESUME_LANGUAGE_RATING)||[]).flat().map(value=>value.toLowerCase());const rating=ratings[index];levels[name]=rating==='native'?'native':rating==='good'?'medium':'basic';}
        parsed.languages=JSON.stringify(levels);
      }
      if(cookingSection){const cookingMap=[['台灣','Taiwanese|Taiwan|台灣'],['廣東','Cantonese|廣東|粵菜'],['中國','Chinese Food|Chinese cuisine|中國菜|中菜'],['日本','Japanese|Japan|日本'],['泰國','Thai Food|Thai cuisine|Thai|泰國|泰菜'],['印度','Indian Food|Indian cuisine|Indian|印度'],['韓國','Korean|Korea|韓國|韓菜'],['菲律賓','Filipino Food|Filipino cuisine|Filipino|菲律賓|菲菜']];parsed.cookingSkills=cookingMap.filter(([,pattern])=>new RegExp(`${checkMarker}\\s*(?:${pattern})`,'i').test(cookingSection)).map(([label])=>label).join('、');}
      if(applianceSection){parsed.applianceSkills=applianceSection;parsed.applianceOptions=[['Washing Machine|洗衣機','Washing Machine'],['Oven|烤箱|電焗爐','Oven'],['Vacuum Cleaner|吸塵器','Vacuum Cleaner'],['Microwave Oven|微波爐','Microwave Oven'],['Dish Washer|Dishwasher|洗碗機','Dish Washer'],['Others|其他','Others']].filter(([pattern])=>new RegExp(`${checkMarker}\\s*(?:${pattern})`,'i').test(applianceSection)).map(([,label])=>label);}
      const childcareSection=captureResumeSection(extracted,/BABY\s+SITTING\s+AND\s+CHILDREN\s+CARE|嬰兒及兒童護理/i,/PERSONAL\s+EXPERIENCE|個人經驗/i);
      if(childcareSection){const skills=[['Bathing','Bathing|洗澡'],['Changing diapers','Changing diapers|Change diaper|換尿布'],['Sterilizing utensils','Sterilizing utensils|Sterilize utensils|消毒'],['Feeding','Feeding|餵食'],['Taking temperature','Taking temperature|取體溫'],['Others','Others|其他']];parsed.childcareSkills=skills.filter(([label,pattern])=>new RegExp(`${checkMarker}\\s*(?:${pattern})`,'i').test(childcareSection)).map(([label])=>label).join('、');}
      const experienceText=(start,end)=>captureResumeSection(extracted,start,end).split('\n').slice(1).join(' ').replace(/^Age\s*[^:：]{0,12}[:：]\s*/i,'').replace(/^Age\s*[\u3400-\u9fff]{1,4}\s*/i,'').trim();
      for(const [field,start,end] of [['experienceNewborn',/taking care of newborn|照顧嬰兒經驗/i,/taking care of children|照顧兒童經驗/i],['experienceChildren',/taking care of children|照顧兒童經驗/i,/taking care of aged|照顧(?:老人|長者)/i],['experienceElderly',/taking care of aged|照顧(?:老人|長者)/i,/taking care of disabled|照顧傷殘|身心障礙/i],['experienceDisabled',/taking care of disabled|照顧傷殘|身心障礙/i,/PERSONAL\s+INFORMATION|個人資料/i]]){
        const value=experienceText(start,end);
        if(value&&!/^(?:n\/?a|none|無)$/i.test(value)&&!parsed[field])parsed[field]=value;
      }
      if(parsed.skinComplexion){const tone=parsed.skinComplexion.toLowerCase();parsed.skinComplexion=/brown|morena|kayumanggi|medium|tan|棕/i.test(tone)?'棕':/white|fair|light|白/i.test(tone)?'白':/black|dark|黑/i.test(tone)?'黑':parsed.skinComplexion;}
      if(parsed.height){const numeric=Number(parsed.height.match(/\d{2,3}/)?.[0]);parsed.height=!Number.isFinite(numeric)?'':numeric<145?'145以下':numeric>180?'181以上':String(numeric);}
      if(parsed.weight){const numeric=Number(parsed.weight.match(/\d{2,3}/)?.[0]);parsed.weight=!Number.isFinite(numeric)?'':numeric<40?'39以下':numeric>70?'71以上':String(numeric);}
      if(parsed.maritalStatus){const status=parsed.maritalStatus.toLowerCase();parsed.maritalStatus=/married|結婚/i.test(status)?'已結婚':/partner|relationship|伴侶/i.test(status)?'有伴侶':/single|未婚|單身/i.test(status)?'單身':parsed.maritalStatus;}
      for(const field of ['numberOfChildren','brotherCount','sisterCount'])if(parsed[field]){const value=parsed[field].toLowerCase();parsed[field]=/none|no children|無|沒有/.test(value)?'0':parsed[field].match(/\d{1,2}/)?.[0]||parsed[field];}
      const topLevel={};
      const textLines=extracted.split(/\r?\n/).map(normalizeResumeLine).filter(Boolean);
      const findLabeled=(labels)=>{for(const line of textLines){for(const label of labels){const match=line.match(new RegExp(`(?:^|\\s)${label}\\s*[:：\\-]?\\s*(.+)$`,'i'));if(match&&match[1].trim())return stripRepeatedPatternLabel(trimAtNextResumeLabel(match[1]),labels);}}return '';};
      const name=findLabeled(['Name','Full Name','Applicant Name','姓名']);
      const nationality=findLabeled(['Nationality','國籍']);
      const phone=findLabeled(['Mobile','Mobile No\\.?','Telephone','Phone','Contact No\\.?','聯絡電話','電話']);
      const email=findLabeled(['Email','E-mail']);
      const jobPreference=findLabeled(['Position Applied','Job Preference','Preferred Position','工作意向']);
      if(name)topLevel.name=name;if(nationality)topLevel.nationality=stripOcrNoisePrefix(stripLeadingCjkLabel(nationality));if(phone)topLevel.phone=extractPhoneNumber(stripLeadingCjkLabel(phone));if(email)topLevel.email=email;
      if(jobPreference){const normalized=jobPreference.toLowerCase();topLevel.jobPreference=/helper|domestic|housemaid/.test(normalized)?'家庭幫傭':/institution|facility|caregiver|caregiving/.test(normalized)?'機構看護工':/home care|caretaker|care worker|care assistant/.test(normalized)?'家庭看護':/factory|technical/.test(normalized)?'工廠技術工':/farmer|farm worker|agricultur/.test(normalized)?'農工':jobPreference;}
      if(parsed.gender)parsed.gender=/female|\bf\b|女性|女/i.test(parsed.gender)?'female':/male|\bm\b|男性|男/i.test(parsed.gender)?'male':parsed.gender;
      if(parsed.religion){const religion=parsed.religion.trim();parsed.religion=/catholic|天主教/i.test(religion)?'天主教':/christian|基督教|基督徒/i.test(religion)?'基督教':`其他：${religion}`;}
      for(const field of WORKER_RESUME_YES_NO){const value=parsed[field];if(value){if(/^(yes|y|true)$/i.test(value))parsed[field]='是';else if(/^(no|n|false)$/i.test(value))parsed[field]='否';else if(value!=='是'&&value!=='否')delete parsed[field];}}
      if(parsed.birthDate&&!/^\d{4}-\d{2}-\d{2}$/.test(parsed.birthDate)){const iso=toIsoDate(parsed.birthDate);if(iso)parsed.birthDate=iso;else delete parsed.birthDate;}
    return {topLevel,parsed,importedPhoto,textSource:result.textSource||'text-layer'};
  }
}
