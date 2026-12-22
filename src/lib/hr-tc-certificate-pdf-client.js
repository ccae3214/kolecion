// 結業證書 PDF（第 16 項，瀏覽器端產生）：沿用履歷 PDF 的作法
// （canvas 繪製 → JPEG → 手刻 PDF 物件下載，見 hr-resume-pdf-client），橫式 A4 一頁。
// 中心工作區與學員端共用；資料是發證時快照（姓名／課程／班別日期／中心／編號）。
import { pickLang } from '@/lib/language';

const safeFilePart = value => String(value || '').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) || 'certificate';

// certificate：{ studentName, courseName, certificationName, className, centerName,
//   trainingStartDate, trainingEndDate, certificateNo, batchCertificateNo, issuedAt }
// 結業證書非 NC2 聲明（第二輪第 13 項）：PDF 上明標，避免被當成 TESDA NC2 本身。
export function completionCertificateDisclaimer(lang = 'zh') {
  return pickLang(lang,
    '本結業證書由訓練中心核發，證明完成訓練課程，非 TESDA NC2 證照。',
    'This certificate of completion is issued by the training center for completing the training course. It is not a TESDA NC2 certificate.',
    'Ang sertipiko ng pagtatapos na ito ay inisyu ng training center para sa pagtatapos ng kurso. Hindi ito TESDA NC2 certificate.');
}

export function completionCertificateFileName(certificate, lang = 'zh') {
  const title = pickLang(lang, '結業證書', 'Certificate of Completion', 'Sertipiko ng Pagtatapos');
  return `${title}-${safeFilePart(certificate?.studentName)}-${safeFilePart(certificate?.certificateNo)}.pdf`;
}

export async function downloadCompletionCertificatePdf(certificate, lang = 'zh') {
  const width = 1123, height = 794, scale = 1.5;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const ink = '#23352e', muted = '#66776e', green = '#176b54', gold = '#b8912f', line = '#dce6e1';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  // 雙框邊飾
  ctx.strokeStyle = green;
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1;
  ctx.strokeRect(48, 48, width - 96, height - 96);
  const center = (text, y, font, color = ink) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(String(text || ''), width / 2, y, width - 200);
  };
  const font = (weight, size) => `${weight} ${size}px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  center(certificate.centerName || 'KOLECION', 128, font(700, 20), green);
  center(pickLang(lang, '結 業 證 書', 'CERTIFICATE OF COMPLETION', 'SERTIPIKO NG PAGTATAPOS'), 196, font(700, 44));
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 120, 222);
  ctx.lineTo(width / 2 + 120, 222);
  ctx.stroke();
  center(pickLang(lang, '茲證明', 'This is to certify that', 'Ito ay nagpapatunay na si'), 278, font(400, 17), muted);
  center(certificate.studentName, 338, font(700, 40));
  const courseLine = [certificate.certificationName, certificate.courseName].filter(Boolean).join(' · ');
  center(pickLang(lang,
    `已完成 ${courseLine} 課程訓練${certificate.className ? `（${certificate.className}）` : ''}`,
    `has completed the ${courseLine} training course${certificate.className ? ` (${certificate.className})` : ''}`,
    `ay nakatapos ng kursong pagsasanay na ${courseLine}${certificate.className ? ` (${certificate.className})` : ''}`), 396, font(400, 19));
  const period = [certificate.trainingStartDate, certificate.trainingEndDate].filter(Boolean).join(' ～ ');
  if (period) {
    center(pickLang(lang, `訓練期間：${period}`, `Training period: ${period}`, `Panahon ng pagsasanay: ${period}`), 436, font(400, 16), muted);
  }
  // 左下編號、右下發證單位與日期
  ctx.textAlign = 'left';
  ctx.font = font(400, 14);
  ctx.fillStyle = muted;
  ctx.fillText(`${pickLang(lang, '證書編號', 'Certificate No.', 'Numero ng Sertipiko')}：${certificate.certificateNo || ''}`, 96, height - 150);
  if (certificate.batchCertificateNo) {
    ctx.fillText(`${pickLang(lang, '證照編號', 'Certification No.', 'Numero ng Sertipikasyon')}：${certificate.batchCertificateNo}`, 96, height - 124);
  }
  const issuedDate = certificate.issuedAt ? String(certificate.issuedAt).slice(0, 10) : '';
  if (issuedDate) {
    ctx.fillText(`${pickLang(lang, '發證日期', 'Date issued', 'Petsa ng pag-isyu')}：${issuedDate}`, 96, height - 98);
  }
  ctx.textAlign = 'right';
  ctx.font = font(700, 17);
  ctx.fillStyle = ink;
  ctx.fillText(String(certificate.centerName || ''), width - 96, height - 124, 420);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width - 396, height - 146);
  ctx.lineTo(width - 96, height - 146);
  ctx.stroke();
  ctx.font = font(400, 13);
  ctx.fillStyle = muted;
  ctx.fillText(pickLang(lang, '訓練中心', 'Training Center', 'Training Center'), width - 96, height - 98);
  // 非 NC2 聲明置於證書下方中央（第二輪第 13 項）。
  center(completionCertificateDisclaimer(lang), height - 72, font(400, 12), muted);

  // canvas → JPEG → 單頁 PDF（與履歷 PDF 相同的手刻組裝，MediaBox 橫式 A4）。
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.94).split(',')[1]), char => char.charCodeAt(0));
  const encoder = new TextEncoder();
  const text = value => encoder.encode(value);
  const concat = (...parts) => {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  };
  const content = 'q\n841.89 0 0 595.28 0 0 cm\n/Im1 Do\nQ\n';
  const definitions = [
    [1, text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')],
    [2, text('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')],
    [3, text('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n')],
    [4, concat(text(`4 0 obj\n<< /Length ${content.length} >>\nstream\n`), text(content), text('endstream\nendobj\n'))],
    [5, concat(text(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, text('\nendstream\nendobj\n'))],
  ];
  const objects = [text('%PDF-1.4\n%KOLECION\n')];
  const offsets = [0];
  let length = objects[0].length;
  for (const [id, bytes] of definitions) { offsets[id] = length; objects.push(bytes); length += bytes.length; }
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let id = 1; id <= 5; id += 1) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  objects.push(text(`${xref}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`));
  const blob = new Blob(objects, { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = completionCertificateFileName(certificate, lang);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
