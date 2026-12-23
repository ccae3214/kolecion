// 已簽署同意書的 PDF 副本（第四輪第 5 項，瀏覽器端產生）：工作者下載自己簽過的同意書留存。
// 沿用履歷 PDF 作法（canvas 繪製 → JPEG → 手刻 PDF 物件，見 hr-resume-pdf-client），A4 直式多頁。
// 內容是簽署時存下的資料＋表單中英對照內文＋手寫簽名圖，與畫面 ConsentDocument 同一份來源。
import { CONSENT_SECTIONS, CONSENT_TEXT, COURSE_LABELS, FORM_CODE, FORM_EFFECTIVE_DATE, FORM_VERSION, isSignatureImage, normalizeSignatureImage } from './hr-student-consent.js';

const safeFilePart = value => String(value || '').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) || 'consent';

export function consentPdfFileName(record) {
  return `Student-Registration-and-Consent-${safeFilePart(record?.data?.fullName || record?.signature_name)}-${FORM_CODE}.pdf`;
}

// 把已簽署紀錄攤成 PDF 行清單（純函式，方便測試）：{ kind: 'title'|'heading'|'field'|'text'|'small', text }
export function consentPdfLines(record) {
  const data = record?.data || {};
  const lines = [
    { kind: 'title', text: 'Student Registration and Consent Form' },
    { kind: 'title', text: '學員報名及同意書' },
    { kind: 'small', text: `Document No. / 文件編號: ${record?.form_code || FORM_CODE} · Version / 版本: ${record?.form_version || FORM_VERSION} · Effective date / 生效日期: ${FORM_EFFECTIVE_DATE}` },
    { kind: 'heading', text: '1. Student Information / 學員基本資料' },
  ];
  const fields = [
    ['Full name (as in passport) / 姓名（與護照相同）', data.fullName],
    ['Passport No. / ARC No. / 護照號碼／居留證號碼', data.passportNo],
    ['Gender / 性別', data.gender === 'male' ? 'Male / 男' : data.gender === 'female' ? 'Female / 女' : data.gender],
    ['Date of birth / 出生日期', data.birthDate],
    ['Mobile number / 手機號碼', data.mobile],
    ['Email address / 電子郵件', data.email],
    ['Address / 地址', data.address],
    ['Emergency contact person / 緊急聯絡人', data.emergencyName],
    ['Emergency contact number / 緊急聯絡電話', data.emergencyPhone],
    ['Course / 課程類別', (data.courses || []).map(key => {
      const label = COURSE_LABELS[key];
      const base = label ? `${label.en} / ${label.zh}` : key;
      return key === 'other' && data.courseOther ? `${base}: ${data.courseOther}` : base;
    }).join('; ')],
  ];
  for (const [label, value] of fields) lines.push({ kind: 'field', text: `${label}: ${value || '—'}` });
  CONSENT_SECTIONS.forEach((id, index) => {
    const section = CONSENT_TEXT[id];
    lines.push({ kind: 'heading', text: `${index + 2}. ${section.title.en} / ${section.title.zh}` });
    if (section.lead) lines.push({ kind: 'text', text: section.lead.en }, { kind: 'text', text: section.lead.zh });
    for (const paragraph of section.paragraphs || []) {
      lines.push({ kind: 'text', text: paragraph.en }, { kind: 'text', text: paragraph.zh });
    }
    (section.items || []).forEach((item, itemIndex) => {
      lines.push({ kind: 'text', text: `${itemIndex + 1}. ${item.en}` }, { kind: 'text', text: `${itemIndex + 1}. ${item.zh}` });
    });
    for (const item of section.numbered || []) {
      lines.push({ kind: 'text', text: `${item.number}. ${item.title.en}` }, { kind: 'text', text: item.en });
      lines.push({ kind: 'text', text: `${item.number}. ${item.title.zh}` }, { kind: 'text', text: item.zh });
    }
    lines.push({ kind: 'small', text: '☑ I have read and agree to the above / 我已閱讀並同意以上內容' });
  });
  lines.push({ kind: 'heading', text: '6. Signature / 簽名' });
  lines.push({ kind: 'text', text: CONSENT_TEXT.signature.en }, { kind: 'text', text: CONSENT_TEXT.signature.zh });
  lines.push({ kind: 'field', text: `Signature / 簽名: ${record?.signature_name || data.fullName || ''}` });
  const signedDate = record?.signed_at ? new Date(record.signed_at) : null;
  lines.push({
    kind: 'field',
    text: `Date / 日期: ${signedDate && !Number.isNaN(signedDate.getTime()) ? signedDate.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }) : ''}`,
  });
  return lines;
}

export async function downloadConsentPdf(record) {
  const logicalWidth = 794, logicalHeight = 1123, scale = 1.5, pages = [];
  const ink = '#23352e', muted = '#66776e', green = '#176b54', line = '#dce6e1';
  const font = (weight, size) => `${weight} ${size}px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  let canvas, ctx, y;
  const newPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = logicalWidth * scale; canvas.height = logicalHeight * scale;
    ctx = canvas.getContext('2d'); ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, logicalWidth, logicalHeight);
    ctx.fillStyle = green; ctx.fillRect(0, 0, logicalWidth, 10);
    y = 56;
    pages.push(canvas);
  };
  const wrap = (text, maxWidth, textFont) => {
    ctx.font = textFont;
    const wrapped = [];
    for (const paragraph of String(text || '').split(/\r?\n/)) {
      if (!paragraph) { wrapped.push(''); continue; }
      let current = '';
      for (const char of paragraph) {
        const candidate = current + char;
        if (current && ctx.measureText(candidate).width > maxWidth) { wrapped.push(current); current = char; }
        else current = candidate;
      }
      wrapped.push(current);
    }
    return wrapped;
  };
  const ensureSpace = height => { if (y + height > logicalHeight - 58) newPage(); };
  const drawLines = (text, textFont, color, lineHeight, indent = 0) => {
    for (const wrapped of wrap(text, logicalWidth - 96 - indent, textFont)) {
      ensureSpace(lineHeight);
      ctx.font = textFont; ctx.fillStyle = color;
      ctx.fillText(wrapped, 48 + indent, y);
      y += lineHeight;
    }
  };
  newPage();
  for (const item of consentPdfLines(record)) {
    if (item.kind === 'title') { y += 6; drawLines(item.text, font(700, 22), ink, 30); }
    else if (item.kind === 'heading') { y += 14; ensureSpace(34); drawLines(item.text, font(700, 15), green, 22); ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(48, y - 14); ctx.lineTo(logicalWidth - 48, y - 14); ctx.stroke(); y += 4; }
    else if (item.kind === 'field') drawLines(item.text, font(400, 13), ink, 20, 8);
    else if (item.kind === 'small') drawLines(item.text, font(400, 11), muted, 17, 8);
    else drawLines(item.text, font(400, 12), ink, 18, 8);
  }
  // 手寫簽名圖接在簽名欄之後。
  const signatureSrc = normalizeSignatureImage(record?.signature_image);
  if (signatureSrc) {
    try {
      const image = new Image();
      image.src = signatureSrc;
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
      const width = Math.min(320, image.width || 320);
      const height = Math.min(140, width * ((image.height || 140) / (image.width || 320)));
      ensureSpace(height + 16);
      ctx.drawImage(image, 56, y, width, height);
      y += height + 12;
    } catch { /* 簽名圖載入失敗時 PDF 仍有打字簽名姓名與日期 */ }
  }
  pages.forEach((page, index) => {
    const pctx = page.getContext('2d');
    pctx.save(); pctx.scale(scale, scale);
    pctx.strokeStyle = line; pctx.beginPath(); pctx.moveTo(44, logicalHeight - 42); pctx.lineTo(logicalWidth - 44, logicalHeight - 42); pctx.stroke();
    pctx.font = font(400, 10); pctx.fillStyle = muted;
    pctx.fillText(`KOLECION · ${FORM_CODE} · Student Registration and Consent Form`, 48, logicalHeight - 23);
    pctx.textAlign = 'right';
    pctx.fillText(`${index + 1} / ${pages.length}`, logicalWidth - 48, logicalHeight - 23);
    pctx.restore();
  });
  const encoder = new TextEncoder(), objects = [], offsets = [0];
  let length = 0;
  const push = bytes => { objects.push(bytes); length += bytes.length; };
  const addText = text => encoder.encode(text);
  const concatBytes = (...parts) => {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  };
  push(addText('%PDF-1.4\n%KOLECION\n'));
  const pageIds = pages.map((_, index) => 3 + index * 3);
  const kids = pageIds.map(id => `${id} 0 R`).join(' ');
  const definitions = [
    [1, addText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')],
    [2, addText(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`)],
  ];
  for (let index = 0; index < pages.length; index++) {
    const pageId = pageIds[index], contentId = pageId + 1, imageId = pageId + 2, canvasPage = pages[index];
    const jpeg = Uint8Array.from(atob(canvasPage.toDataURL('image/jpeg', 0.94).split(',')[1]), char => char.charCodeAt(0));
    definitions.push([pageId, addText(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im${index + 1} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`)]);
    const content = `q\n595.28 0 0 841.89 0 0 cm\n/Im${index + 1} Do\nQ\n`, contentBytes = addText(content);
    definitions.push([contentId, concatBytes(addText(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`), contentBytes, addText('endstream\nendobj\n'))]);
    definitions.push([imageId, concatBytes(addText(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvasPage.width} /Height ${canvasPage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, addText('\nendstream\nendobj\n'))]);
  }
  definitions.sort((a, b) => a[0] - b[0]);
  for (const [id, bytes] of definitions) { offsets[id] = length; push(bytes); }
  const xrefOffset = length, maxId = definitions.at(-1)[0];
  let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(addText(`${xref}trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));
  const blob = new Blob(objects, { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = consentPdfFileName(record);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
