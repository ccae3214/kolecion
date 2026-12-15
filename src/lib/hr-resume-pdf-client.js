// 工作者履歷 PDF（在瀏覽器端產生）。會員工作區（HrMemberPortal）與管理端（HrManagement）共用。
import { pickLang } from '@/lib/language';
import { workerResumeFileName } from '@/lib/hr-resume-filename';
import { readLanguageLevels, resumeChoiceList } from '@/lib/hr-resume-fields';
import { translateHrText } from '@/lib/hr-translations';

export const WORKER_RESUME_GROUPS = [
  { title:'基本資料', fields:[['referenceNo','履歷編號'],['birthDate','出生日期'],['gender','性別'],['birthplace','出生地'],['address','地址'],['height','身高（cm）'],['weight','體重（kg）'],['skinComplexion','膚色'],['maritalStatus','婚姻狀況'],['religion','宗教'],['hobby','興趣']] },
  { title:'家庭資料', fields:[['spouseName','配偶姓名'],['spouseOccupation','配偶職業'],['spouseAge','配偶年齡'],['numberOfChildren','子女人數'],['childrenAges','子女年齡'],['fatherName','父親姓名'],['fatherOccupation','父親職業'],['fatherBirthDate','父親出生日期'],['motherName','母親姓名'],['motherOccupation','母親職業'],['motherBirthDate','母親出生日期'],['brotherCount','兄弟人數'],['brotherAges','兄弟年齡'],['sisterCount','姊妹人數'],['sisterAges','姊妹年齡'],['familyRank','家中排行'],['caregiverDuringOverseas','出國工作期間子女照顧者']] },
  { title:'教育與語言', fields:[['educationLevels','教育程度'],['coursesCompleted','完成課程'],['languages','語言能力']] },
  { title:'技能與照護經驗', fields:[['cookingSkills','烹飪技能'],['applianceOptions','家電操作'],['childcareSkills','嬰幼兒照護技能'],['experienceNewborn','新生兒照護經驗'],['experienceChildren','兒童照護經驗'],['experienceElderly','長者照護經驗'],['experienceDisabled','身心障礙者照護經驗']] },
  { title:'個人資料問答', fields:[['hasTattoo','是否有刺青'],['smokes','是否吸菸'],['drinksAlcohol','是否飲酒'],['petExperience','寵物照護經驗與種類'],['willingToWorkWithPets','是否願意在有寵物的家庭工作'],['seriousIllness','是否曾有重大疾病'],['operationLast12Months','過去 12 個月是否接受手術'],['allergies','是否有過敏'],['dayOffChores','休假日是否願意完成家務'],['finishChoresBeforeOuting','外出前是否完成家務'],['returnBy8PM','休假日是否可於晚上 8 點前返家'],['makeupAtWork','工作時是否化妝'],['workOnDaysOff','是否願意於休假日加班'],['workedAbroad','是否曾在海外工作']] },
  { title:'海外工作經歷', fields:[['overseasExperiences','海外工作地點與期間']] },
  { title:'國內工作經歷', fields:[['employmentExperiences','工作經歷']] },
  { title:'備註', fields:[['remarks','其他說明']] },
];
export function normalizeExperienceRows(profile,field,legacyField) {
  const rows=profile?.[field];
  if(Array.isArray(rows)&&rows.length)return rows.filter(row=>row&&typeof row==='object').map(row=>({workplace:String(row.workplace||''),period:String(row.period||''),title:String(row.title||''),content:String(row.content||'')}));
  const legacy=String(profile?.[legacyField]||'').trim();
  return legacy?legacy.split(/\r?\n/).map(content=>content.trim()).filter(Boolean).map(content=>({workplace:'',period:'',title:'',content})):[];
}
export function experienceRowsText(profile,field,legacyField) {
  return normalizeExperienceRows(profile,field,legacyField).filter(row=>row.workplace||row.period||row.title||row.content).map((row,index)=>[
    `${index+1}. ${row.workplace}`,
    row.period?`Period: ${row.period}`:'',
    row.title?`Position: ${row.title}`:'',
    row.content?`Details: ${row.content}`:'',
  ].filter(Boolean).join('\n')).join('\n\n');
}
export function resumeFieldText(profile,field) {
  if(field==='overseasExperiences')return experienceRowsText(profile,field,'overseasWorkDetails');
  if(field==='employmentExperiences')return experienceRowsText(profile,field,'employmentHistory');
  return String(profile?.[field]||'').trim();
}
const RESUME_LONG_FIELDS = new Set(['address','education','coursesCompleted','languages','cookingSkills','applianceSkills','childcareSkills','experienceNewborn','experienceChildren','experienceElderly','experienceDisabled','petExperience','overseasWorkDetails','employmentHistory','overseasExperiences','employmentExperiences','remarks','caregiverDuringOverseas','childrenAges','brotherAges','sisterAges']);
export async function createWorkerResumePdf(worker, lang='zh') {
  const profile=worker.resume_profile&&typeof worker.resume_profile==='object'?worker.resume_profile:{};
  const logicalWidth=794,logicalHeight=1123,scale=1.5,pages=[];
  const pdfText=value=>lang!=='zh'?translateHrText(value,'en'):value;
  const languageName=value=>lang!=='zh'?translateHrText(value,'en'):({English:'英文',Tagalog:'菲律賓語',Cantonese:'廣東話',Mandarin:'中文',Others:'其他'}[value]||value);
  const pdfLanguageLevels=(options,value)=>{
    const selected=resumeChoiceList(options);
    if(!selected.length)return String(value||'');
    const levels=readLanguageLevels(value,selected),labels=lang!=='zh'?{basic:'Basic',medium:'Intermediate',native:'Native'}:{basic:'基礎',medium:'中等',native:'本地'};
    return selected.map(language=>`${languageName(language)} (${labels[levels[language]]||labels.basic})`).join(pickLang(lang, '、', '; '));
  };
  const pdfLabel=value=>lang!=='zh'?translateHrText(value,'en'):value;
  const pdfValue=(key,value)=>{
    if(lang!=='zh')return value==='是'?'Yes':value==='否'?'No':key==='educationLevels'?translateHrText(String(value),'en'):String(value);
    if(key==='cookingSkills'||key==='applianceOptions'||key==='childcareSkills'){
      const translations={'Washing Machine':'洗衣機',Oven:'烤箱','Vacuum Cleaner':'吸塵器','Microwave Oven':'微波爐','Dish Washer':'洗碗機','Sterilizing utensils':'器具消毒',Feeding:'餵食','Taking temperature':'量體溫',Others:'其他',Bathing:'洗澡','Changing diapers':'更換尿布'};
      return String(value).split(/[,，、;；|]/).map(item=>translations[item.trim()]||item.trim()).join('、');
    }
    return String(value);
  };
  let resumePhoto=null;
  if(profile.photoDataUrl&&/^data:image\/(png|jpeg);base64,/.test(profile.photoDataUrl)){try{resumePhoto=new Image();resumePhoto.src=profile.photoDataUrl;await new Promise((resolve,reject)=>{resumePhoto.onload=resolve;resumePhoto.onerror=reject});}catch{resumePhoto=null;}}
  let canvas,ctx,y;
  const ink='#23352e',muted='#66776e',green='#176b54',line='#dce6e1';
  const newPage=(first=false)=>{
    canvas=document.createElement('canvas');canvas.width=logicalWidth*scale;canvas.height=logicalHeight*scale;ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.fillStyle='#fff';ctx.fillRect(0,0,logicalWidth,logicalHeight);
    ctx.fillStyle=green;ctx.fillRect(0,0,logicalWidth,10);
    if(first){ctx.fillStyle=green;ctx.font='700 13px Arial, sans-serif';ctx.fillText('KOLECION EMPLOYMENT AGENCY',48,48);ctx.fillStyle=ink;ctx.font='700 32px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillText(pickLang(lang, '工作者履歷', 'WORKER RESUME'),48,91);ctx.font='400 15px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=muted;ctx.fillText(pickLang(lang, '工作者履歷', 'Worker resume'),48,119);ctx.font='700 25px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;ctx.fillText(String(worker.name||(pickLang(lang, '工作者', 'Worker'))),48,166);const summary=[worker.nationality,pdfText(worker.job_preference||'')].filter(Boolean).join(' · ');ctx.font='400 14px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=muted;ctx.fillText(summary,48,192);y=232;
      if(resumePhoto){ctx.drawImage(resumePhoto,logicalWidth-145,42,96,124);}
    }else{ctx.fillStyle=ink;ctx.font='700 16px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillText(String(worker.name||(pickLang(lang, '工作者', 'Worker'))),48,48);ctx.font='400 11px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=muted;ctx.fillText(pickLang(lang, '工作者履歷 · 接續', 'WORKER RESUME · CONTINUED'),48,69);y=96;}
    pages.push(canvas);
  };
  const wrap=(text,maxWidth,font)=>{ctx.font=font;const lines=[];for(const paragraph of String(text||'').split(/\r?\n/)){if(!paragraph){lines.push('');continue;}let line='';for(const char of paragraph){const candidate=line+char;if(line&&ctx.measureText(candidate).width>maxWidth){lines.push(line);line=char;}else line=candidate;}lines.push(line);}return lines;};
  const ensureSpace=height=>{if(y+height>logicalHeight-58)newPage(false);};
  newPage(true);
  const contact=(lang!=='zh'?[['Nationality',worker.nationality],['Phone',worker.phone],['Email',worker.email],['Job preference',pdfText(worker.job_preference||'')]]:[['國籍',worker.nationality],['電話',worker.phone],['電子郵件',worker.email],['工作意向',pdfText(worker.job_preference||'')]]).filter(([,value])=>value);
  if(contact.length){ctx.fillStyle='#f3f8f5';ctx.fillRect(40,y-17,logicalWidth-80,Math.ceil(contact.length/2)*49+14);contact.forEach(([label,value],index)=>{const col=index%2,row=Math.floor(index/2),x=56+col*350,top=y+row*49;ctx.font='700 10px Arial, sans-serif';ctx.fillStyle=muted;ctx.fillText(label.toUpperCase(),x,top);ctx.font='400 13px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;ctx.fillText(String(value),x,top+21,320);});y+=Math.ceil(contact.length/2)*49+22;}
  for(const group of WORKER_RESUME_GROUPS){
    const fields=group.fields.filter(([key])=>resumeFieldText(profile,key));if(!fields.length)continue;
    ensureSpace(48);ctx.fillStyle=green;ctx.fillRect(44,y-15,4,25);ctx.font='700 15px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;ctx.fillText(pdfText(group.title),58,y+3);ctx.strokeStyle=line;ctx.beginPath();ctx.moveTo(58,y+12);ctx.lineTo(logicalWidth-48,y+12);ctx.stroke();y+=34;
    let column=0,rowHeight=0;
    for(const [key,label] of fields){
      const rawValue=key==='languages'?pdfLanguageLevels(profile.languageOptions,profile.languages):resumeFieldText(profile,key);
      const value=pdfValue(key,rawValue),wide=RESUME_LONG_FIELDS.has(key);
      if(wide&&column){y+=rowHeight+12;column=0;rowHeight=0;}
      if(wide){
        const lines=wrap(value,logicalWidth-112,'400 12px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif');
        ensureSpace(38);ctx.font='700 10px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=muted;ctx.fillText(pdfLabel(label).toUpperCase(),58,y);y+=19;
        ctx.font='400 12px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;
        for(const text of lines){ensureSpace(19);ctx.fillText(text,58,y);y+=17;}
        y+=8;continue;
      }
      const colWidth=(logicalWidth-120)/2,x=58+column*(colWidth+18),lines=wrap(value,colWidth,'400 12px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif'),h=32+lines.length*16;
      ensureSpace(h+8);ctx.font='700 10px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=muted;ctx.fillText(pdfLabel(label).toUpperCase(),x,y);
      ctx.font='400 12px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;lines.forEach((text,index)=>ctx.fillText(text,x,y+18+index*16));
      rowHeight=Math.max(rowHeight,h);column+=1;if(column===2){y+=rowHeight+12;column=0;rowHeight=0;}
    }
    if(column){y+=rowHeight+12;column=0;rowHeight=0;}y+=5;
  }
  if(worker.notes){ensureSpace(70);ctx.fillStyle=green;ctx.fillRect(44,y-15,4,25);ctx.font='700 15px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';ctx.fillStyle=ink;ctx.fillText(pickLang(lang, '備註', 'NOTES'),58,y+3);y+=28;const lines=wrap(worker.notes,logicalWidth-112,'400 12px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif');lines.forEach(text=>{ensureSpace(18);ctx.fillStyle=ink;ctx.fillText(text,58,y);y+=17;});}
  pages.forEach((page,index)=>{const pctx=page.getContext('2d');pctx.save();pctx.scale(scale,scale);pctx.strokeStyle=line;pctx.beginPath();pctx.moveTo(44,logicalHeight-42);pctx.lineTo(logicalWidth-44,logicalHeight-42);pctx.stroke();pctx.font='400 10px Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif';pctx.fillStyle=muted;pctx.fillText(pickLang(lang, 'KOLECION · 工作者履歷資料', 'KOLECION · CONFIDENTIAL WORKER PROFILE'),48,logicalHeight-23);pctx.textAlign='right';pctx.fillText(`${pickLang(lang, '第', 'PAGE')} ${index+1} / ${pages.length}${pickLang(lang, ' 頁', '')}`,logicalWidth-48,logicalHeight-23);pctx.restore();});
  const encoder=new TextEncoder(),objects=[],offsets=[0];let length=0;
  const push=bytes=>{objects.push(bytes);length+=bytes.length;};
  const addText=text=>encoder.encode(text);
  const concatBytes=(...parts)=>{const total=parts.reduce((sum,part)=>sum+part.length,0),result=new Uint8Array(total);let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length;}return result;};
  push(addText('%PDF-1.4\n%KOLECION\n'));
  const pageIds=pages.map((_,index)=>3+index*3);
  const kids=pageIds.map(id=>`${id} 0 R`).join(' ');
  const definitions=[
    [1,addText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')],
    [2,addText(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`)],
  ];
  for(let index=0;index<pages.length;index++){
    const pageId=pageIds[index],contentId=pageId+1,imageId=pageId+2,canvasPage=pages[index];
    const jpeg=Uint8Array.from(atob(canvasPage.toDataURL('image/jpeg',0.94).split(',')[1]),char=>char.charCodeAt(0));
    definitions.push([pageId,addText(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im${index+1} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`)]);
    const content=`q\n595.28 0 0 841.89 0 0 cm\n/Im${index+1} Do\nQ\n`,contentBytes=addText(content);
    definitions.push([contentId,concatBytes(addText(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`),contentBytes,addText('endstream\nendobj\n'))]);
    definitions.push([imageId,concatBytes(addText(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvasPage.width} /Height ${canvasPage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,addText('\nendstream\nendobj\n'))]);
  }
  definitions.sort((a,b)=>a[0]-b[0]);
  for(const [id,bytes] of definitions){offsets[id]=length;push(bytes);}
  const xrefOffset=length,maxId=definitions.at(-1)[0];let xref=`xref\n0 ${maxId+1}\n0000000000 65535 f \n`;for(let id=1;id<=maxId;id++)xref+=`${String(offsets[id]).padStart(10,'0')} 00000 n \n`;push(addText(`${xref}trailer\n<< /Size ${maxId+1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));
  const blob=new Blob(objects,{type:'application/pdf'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=workerResumeFileName(worker,pickLang(lang, '工作者履歷', 'worker-resume'));document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}

// 下載履歷 PDF：照片不在列表資料裡，要另外向伺服器要（權限由 /api/hr/workers/[id]/resume-photo 檢查）。
export async function downloadWorkerResumePdf(worker, lang = 'zh') {
  let photoDataUrl = '';
  if (worker?.id) {
    const response = await fetch(`/api/hr/workers/${worker.id}/resume-photo`, { cache: 'no-store' });
    if (response.ok) photoDataUrl = (await response.json()).photoDataUrl || '';
  }
  await createWorkerResumePdf({ ...worker, resume_profile: { ...(worker?.resume_profile || {}), photoDataUrl } }, lang);
}
