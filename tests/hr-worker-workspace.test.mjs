import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('工作者首頁：履歷按鈕排在必要文件前面', () => {
  const source = read('src/components/HrJourney.jsx');
  assert.ok(source.indexOf("onNavigate('basic')") < source.indexOf('onClick={openTask}'), '履歷按鈕在文件按鈕（捲到文件區塊）前面');
});

test('上傳前先寫明格式與大小，超過 10 MB 在送出前就擋下', () => {
  const source = read('src/components/HrMemberPortal.jsx');
  assert.match(source, /className="upload-hint">PDF、JPG、PNG，每份 10 MB 以內/);
  assert.match(source, /picked\.size > 10 \* 1024 \* 1024/);
});

test('上傳成功訊息帶文件名稱，並有英文翻譯規則', () => {
  assert.match(read('src/components/HrMemberPortal.jsx'), /setOperationMessage\(`「\$\{requirement\.name\}」已上傳，已送交審核。`\)/);
  assert.match(read('src/lib/hr-translations.jsx'), /uploadedDoc\)translated=`“\$\{translateHrText\(uploadedDoc\[1\],'en'\)\}” was uploaded and sent for review\.`/);
});

test('文件標籤與初審文件說明有英文與菲律賓語翻譯', () => {
  const en = read('src/lib/hr-translations.jsx');
  const tl = read('src/data/tl-dictionary.js');
  const pairs = [
    ['估計值，以公告為準', 'Estimate; check the official notice'],
    ['官方公告可查證', 'Verifiable from official notices'],
    ['初審文件：通過後才能安排訓練', 'Initial-review document: training can be arranged once it passes'],
    ['PDF、JPG、PNG，每份 10 MB 以內', 'PDF, JPG or PNG, up to 10 MB each'],
  ];
  for (const [zh, english] of pairs) {
    assert.ok(en.includes(`'${zh}': '${english}'`), zh);
    assert.ok(tl.includes(`"${english}":`), english);
  }
});
