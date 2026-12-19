// 隱私權政策與 Cookie 說明（/privacy）的三語內容。
// 內容依程式實際行為撰寫：新增 Cookie、瀏覽器儲存、第三方服務或分析追蹤時，請同步更新這裡與 UPDATED_ON。
// 法律文字：正式上線前建議請律師確認，並補上公司登記名稱與地址。

export const PRIVACY_UPDATED_ON = '2026-12-02';
export const PRIVACY_CONTACT_EMAIL = 'info@kolecion.cc';

// Cookie 與瀏覽器儲存一覽。name 不翻譯；purpose / duration 依語言。
// NextAuth 在 HTTPS 正式環境會自動加上 __Secure- 或 __Host- 前綴。
export const PRIVACY_STORAGE_ROWS = [
  { name: 'authjs.session-token', kind: 'cookie', purpose: { zh: '記住你的登入狀態（LINE、Google 或會員帳號）', en: 'Keeps you signed in (LINE, Google or member account)', tl: 'Pinapanatili kang naka-sign in (LINE, Google o member account)' }, duration: { zh: '8 小時後須重新登入，登出即刪除', en: '8 hours, then you sign in again; removed when you sign out', tl: '8 oras, pagkatapos ay mag-sign in ulit; nabubura kapag nag-sign out ka' } },
  { name: 'authjs.csrf-token, authjs.callback-url, authjs.state, authjs.pkce.code_verifier, authjs.nonce', kind: 'cookie', purpose: { zh: '登入流程的安全檢查，防止偽造請求', en: 'Security checks during sign-in that block forged requests', tl: 'Mga pagsusuri sa seguridad habang nagsa-sign in, para harangin ang pekeng request' }, duration: { zh: '工作階段或約 15 分鐘', en: 'Session, or about 15 minutes', tl: 'Session, o mga 15 minuto' } },
  { name: 'csrf-token', kind: 'cookie', purpose: { zh: '送出表單時確認是你本人操作', en: 'Confirms that form submissions really come from you', tl: 'Kinukumpirma na ikaw talaga ang nagpapadala ng form' }, duration: { zh: '1 小時', en: '1 hour', tl: '1 oras' } },
  { name: 'shop-session', kind: 'cookie', purpose: { zh: '會員帳號密碼登入後確認本人身分', en: 'Confirms your identity after signing in with email and password', tl: 'Kinukumpirma ang iyong pagkakakilanlan matapos mag-sign in gamit ang email at password' }, duration: { zh: '最長 30 天，登出即刪除', en: 'Up to 30 days; removed when you sign out', tl: 'Hanggang 30 araw; nabubura kapag nag-sign out ka' } },
  { name: 'language, hr-language:philippines-agency', kind: 'local', purpose: { zh: '記住你選擇的介面語言', en: 'Remembers the language you chose', tl: 'Tinatandaan ang wikang pinili mo' }, duration: { zh: '直到你清除瀏覽器資料', en: 'Until you clear your browser data', tl: 'Hanggang burahin mo ang data ng browser' } },
  { name: 'line-language-sync-v1', kind: 'session', purpose: { zh: '依 LINE 的語言設定同步一次介面語言', en: 'Matches the site language to your LINE language once', tl: 'Isang beses na itinutugma ang wika ng site sa wika ng iyong LINE' }, duration: { zh: '關閉分頁即刪除', en: 'Removed when you close the tab', tl: 'Nabubura kapag isinara mo ang tab' } },
  { name: 'kolecion:line-handoff, kolecion:line-web-login', kind: 'local', purpose: { zh: '從手機桌面 App 用 LINE 登入時，接續未完成的登入', en: 'Resumes an unfinished LINE sign-in from the home-screen app', tl: 'Itinutuloy ang hindi pa tapos na pag-sign in sa LINE mula sa app sa home screen' }, duration: { zh: '10 分鐘後失效', en: 'Expires after 10 minutes', tl: 'Mag-e-expire pagkalipas ng 10 minuto' } },
  { name: 'hr-onboarding:*, hr-chat-recent-emoji', kind: 'local', purpose: { zh: '記住已看過的操作導覽與最近使用的表情符號', en: 'Remembers guided tours you have seen and your recent emoji', tl: 'Tinatandaan ang mga gabay na nakita mo na at ang mga emoji na ginamit mo kamakailan' }, duration: { zh: '直到你清除瀏覽器資料', en: 'Until you clear your browser data', tl: 'Hanggang burahin mo ang data ng browser' } },
];

export const PRIVACY_COPY = {
  zh: {
    title: '隱私權政策',
    subtitle: '含 Cookie 與瀏覽器儲存說明',
    updated: '最後更新',
    back: '回到克雷迅',
    toc: '目錄',
    storageHead: { name: '名稱', kind: '類型', purpose: '用途', duration: '保存期間' },
    kinds: { cookie: 'Cookie', local: '瀏覽器儲存', session: '分頁儲存' },
    sections: [
      { id: 'scope', heading: '1. 這份政策適用於誰', body: [
        '這份政策說明克雷迅人力仲介管理系統（Kolecion HR，網址 kolecion.cc，以下稱「本系統」或「我們」）如何收集、使用、保護你的個人資料，適用於使用本系統的工作者、雇主、仲介、訓練中心與管理者。',
        '我們依照台灣《個人資料保護法》處理個人資料；對於菲律賓的使用者，也遵循菲律賓《資料隱私法》（Republic Act No. 10173）。',
      ] },
      { id: 'collect', heading: '2. 我們收集哪些資料', list: [
        '帳號資料：姓名、Email、電話；用 LINE 或 Google 登入時，取得該帳號的識別碼、顯示名稱與 Email。',
        '會員資料：會員類型（工作者、雇主、仲介、訓練中心）、所屬仲介、審核狀態。',
        '工作者申辦資料：履歷內容與照片、國籍、工作經歷，以及申辦赴台工作所需的文件，例如護照、出生證明、NBI 良民證、體檢報告。',
        '雇主與仲介資料：公司資料、核准函、仲介許可證與相關證書。',
        '溝通紀錄：站內聊天訊息、通話的時間與參與者（我們不錄製通話內容）。',
        '通知設定：你允許來電通知時，瀏覽器提供的推播訂閱資料與裝置瀏覽器類型。',
        '操作紀錄：誰在什麼時間新增、修改或刪除了哪些資料，用於安全稽核。',
      ] },
      { id: 'use', heading: '3. 我們如何使用資料', list: [
        '辦理跨國人力仲介業務：建立案件、追蹤申辦進度、審核與退回文件。',
        '媒合工作者與雇主：讓雇主在媒合時查看候選人的履歷。',
        '通知你重要事項：透過 Kolecion APP 推播、站內通知或 Email 通知案件進度與訊息。',
        '維護系統安全：登入驗證、防止偽造請求、留存操作紀錄、排除錯誤。',
      ], after: ['我們不會出售你的個人資料，也不會用於廣告。'] },
      { id: 'share', heading: '4. 誰可以看到你的資料', list: [
        '依角色授權：工作者的資料只有本人、所屬仲介（台灣與菲律賓）、經媒合的雇主及系統管理者看得到，而且只看得到其工作需要的部分。',
        'LINE：用於登入與傳送通知訊息，LINE 會依其隱私權政策處理相關資料。',
        'Google：只在你選擇用 Google 登入時，用來確認身分。',
        '政府機關：辦理勞動部、移民署、菲律賓移工部（DMW）等申辦程序需要時，或依法律要求時提供。',
      ] },
      { id: 'security', heading: '5. 資料保存與安全', list: [
        '所有連線都經過 HTTPS 加密。',
        '上傳的文件與履歷照片以 AES-256-GCM 加密後儲存，下載時會驗證檔案完整性。',
        '資料庫定期備份，舊的備份會依排程輪替刪除。',
        '我們在提供服務期間，以及法律規定的保存期間內保存資料；期間屆滿或你要求刪除且無法律上須保留的理由時，會刪除或去識別化。',
      ] },
      { id: 'cookies', heading: '6. Cookie 與瀏覽器儲存', body: [
        'Cookie 是網站存在你瀏覽器裡的小型文字檔。本系統只使用「網站運作必要」的 Cookie 與瀏覽器儲存，用來讓你保持登入、確保操作安全、記住語言設定。',
        '我們沒有使用任何分析、廣告或追蹤用的 Cookie，也沒有放置第三方追蹤程式（例如 Google Analytics、Meta Pixel）。因為只使用必要 Cookie，所以不會跳出 Cookie 同意視窗。',
      ], table: true, after: [
        '你可以在瀏覽器設定中封鎖或刪除 Cookie，但封鎖必要 Cookie 後將無法登入本系統。瀏覽器儲存的語言等設定，清除瀏覽器資料後就會重設。',
        '如果日後加入分析或其他非必要的 Cookie，我們會先更新這份政策，並在使用前徵求你的同意。',
      ] },
      { id: 'rights', heading: '7. 你的權利', list: [
        '查詢、閱覽或索取你的個人資料副本。',
        '補充或更正不正確的資料。',
        '要求停止收集、處理或利用，或要求刪除你的資料。',
        '撤回你先前的同意（撤回前的處理不受影響）。',
      ], after: ['請寄信到 {email} 提出申請，我們會在確認你的身分後盡快處理。部分申辦中的文件可能因法律或主管機關要求而需保留，我們會說明原因。'] },
      { id: 'changes', heading: '8. 政策更新', body: ['我們可能因法規或服務內容調整而更新這份政策，更新後會修改本頁上方的「最後更新」日期；重大變更會另外通知你。'] },
    ],
  },
  en: {
    title: 'Privacy Policy',
    subtitle: 'Including cookies and browser storage',
    updated: 'Last updated',
    back: 'Back to Kolecion',
    toc: 'Contents',
    storageHead: { name: 'Name', kind: 'Type', purpose: 'Purpose', duration: 'Kept for' },
    kinds: { cookie: 'Cookie', local: 'Local storage', session: 'Session storage' },
    sections: [
      { id: 'scope', heading: '1. Who this policy covers', body: [
        'This policy explains how the Kolecion HR management system (kolecion.cc, "the system", "we") collects, uses and protects your personal data. It applies to workers, employers, agencies, training centers and administrators who use the system.',
        'We handle personal data under Taiwan’s Personal Data Protection Act and, for users in the Philippines, the Data Privacy Act of 2012 (Republic Act No. 10173).',
      ] },
      { id: 'collect', heading: '2. What we collect', list: [
        'Account details: name, email and phone. If you sign in with LINE or Google, we receive that account’s ID, display name and email.',
        'Member details: member type (worker, employer, agency, training center), your agency and review status.',
        'Worker application data: your resume and photo, nationality, work history, and the documents needed to work in Taiwan, such as passport, birth certificate, NBI clearance and medical results.',
        'Employer and agency details: company information, approval letters, agency licenses and certificates.',
        'Communication records: in-app chat messages and the time and participants of calls. We do not record call audio or video.',
        'Notification settings: if you allow call notifications, the push subscription your browser provides and your browser type.',
        'Activity logs: who added, changed or deleted which records and when, for security audits.',
      ] },
      { id: 'use', heading: '3. How we use it', list: [
        'To run cross-border recruitment: creating cases, tracking application progress, reviewing and returning documents.',
        'To match workers with employers: employers can view a candidate’s resume during matching.',
        'To notify you: case updates and messages through LINE, email or browser push notifications.',
        'To keep the system secure: sign-in checks, blocking forged requests, keeping activity logs and fixing errors.',
      ], after: ['We do not sell your personal data or use it for advertising.'] },
      { id: 'share', heading: '4. Who can see your data', list: [
        'Role-based access: a worker’s data is visible only to the worker, their agencies (Taiwan and Philippines), matched employers and system administrators, and each sees only what their work requires.',
        'LINE: used for sign-in and notification messages. LINE handles that data under its own privacy policy.',
        'Google: used only to confirm your identity if you choose to sign in with Google.',
        'Government agencies: when required for procedures with Taiwan’s Ministry of Labor, the National Immigration Agency, the Philippine Department of Migrant Workers (DMW), or when required by law.',
      ] },
      { id: 'security', heading: '5. Storage and security', list: [
        'All connections are encrypted with HTTPS.',
        'Uploaded documents and resume photos are stored encrypted with AES-256-GCM, and their integrity is checked on download.',
        'The database is backed up regularly, and older backups are deleted on a rotating schedule.',
        'We keep data while we provide the service and for any period the law requires. After that, or when you ask us to delete it and no legal reason requires us to keep it, we delete or de-identify it.',
      ] },
      { id: 'cookies', heading: '6. Cookies and browser storage', body: [
        'Cookies are small text files a website stores in your browser. This system uses only cookies and browser storage that are strictly necessary for it to work: keeping you signed in, keeping actions secure and remembering your language.',
        'We do not use any analytics, advertising or tracking cookies, and we do not load third-party trackers such as Google Analytics or Meta Pixel. Because we use only necessary cookies, we do not show a cookie consent banner.',
      ], table: true, after: [
        'You can block or delete cookies in your browser settings, but you will not be able to sign in if necessary cookies are blocked. Settings kept in browser storage, such as your language, reset when you clear your browser data.',
        'If we ever add analytics or other non-essential cookies, we will update this policy first and ask for your consent before using them.',
      ] },
      { id: 'rights', heading: '7. Your rights', list: [
        'Ask to see your personal data or get a copy of it.',
        'Add to or correct inaccurate data.',
        'Ask us to stop collecting, processing or using your data, or to delete it.',
        'Withdraw consent you gave earlier (this does not affect processing before you withdraw).',
      ], after: ['Email {email} to make a request. We will handle it as soon as we confirm your identity. Some documents in an active application may have to be kept because of legal or government requirements; if so, we will explain why.'] },
      { id: 'changes', heading: '8. Changes to this policy', body: ['We may update this policy when laws or our service change. We will update the "Last updated" date at the top of this page, and tell you separately about significant changes.'] },
    ],
  },
  tl: {
    title: 'Patakaran sa Privacy',
    subtitle: 'Kasama ang cookies at storage ng browser',
    updated: 'Huling na-update',
    back: 'Bumalik sa Kolecion',
    toc: 'Nilalaman',
    storageHead: { name: 'Pangalan', kind: 'Uri', purpose: 'Layunin', duration: 'Gaano katagal' },
    kinds: { cookie: 'Cookie', local: 'Local storage', session: 'Session storage' },
    sections: [
      { id: 'scope', heading: '1. Para kanino ang patakarang ito', body: [
        'Ipinapaliwanag ng patakarang ito kung paano kinokolekta, ginagamit at pinoprotektahan ng Kolecion HR management system (kolecion.cc, "ang sistema", "kami") ang iyong personal na impormasyon. Para ito sa mga worker, employer, ahensya, training center at administrator na gumagamit ng sistema.',
        'Pinangangasiwaan namin ang personal na impormasyon ayon sa Personal Data Protection Act ng Taiwan at, para sa mga user sa Pilipinas, ayon sa Data Privacy Act of 2012 (Republic Act No. 10173).',
      ] },
      { id: 'collect', heading: '2. Anong impormasyon ang kinokolekta namin', list: [
        'Detalye ng account: pangalan, email at numero ng telepono. Kapag nag-sign in ka gamit ang LINE o Google, natatanggap namin ang ID, display name at email ng account na iyon.',
        'Detalye ng member: uri ng member (worker, employer, ahensya, training center), ang iyong ahensya at status ng pagsusuri.',
        'Impormasyon sa aplikasyon ng worker: resume at larawan, nasyonalidad, karanasan sa trabaho, at mga dokumentong kailangan para makapagtrabaho sa Taiwan, gaya ng pasaporte, birth certificate, NBI clearance at resulta ng medical.',
        'Detalye ng employer at ahensya: impormasyon ng kumpanya, approval letter, lisensya at sertipiko ng ahensya.',
        'Rekord ng komunikasyon: mga mensahe sa chat ng app, at oras at mga kasali sa tawag. Hindi namin nire-record ang audio o video ng tawag.',
        'Setting ng notification: kapag pinayagan mo ang notification ng tawag, ang push subscription na ibinibigay ng browser mo at ang uri ng iyong browser.',
        'Activity log: kung sino ang nagdagdag, nagbago o nagbura ng aling rekord at kailan, para sa security audit.',
      ] },
      { id: 'use', heading: '3. Paano namin ito ginagamit', list: [
        'Para sa recruitment sa pagitan ng mga bansa: paggawa ng kaso, pagsubaybay sa progreso ng aplikasyon, pagsusuri at pagbabalik ng mga dokumento.',
        'Para itugma ang mga worker sa employer: makikita ng employer ang resume ng kandidato habang nagtutugma.',
        'Para abisuhan ka: mga update sa kaso at mensahe sa pamamagitan ng LINE, email o push notification ng browser.',
        'Para panatilihing ligtas ang sistema: pagsusuri sa pag-sign in, pagharang sa pekeng request, pag-iingat ng activity log at pag-aayos ng error.',
      ], after: ['Hindi namin ibinebenta ang iyong personal na impormasyon at hindi namin ito ginagamit sa advertising.'] },
      { id: 'share', heading: '4. Sino ang makakakita ng iyong impormasyon', list: [
        'Ayon sa papel: ang impormasyon ng worker ay makikita lamang ng worker mismo, ng kanyang mga ahensya (Taiwan at Pilipinas), ng mga employer na naitugma, at ng mga administrator ng sistema, at bawat isa ay makakakita lamang ng kailangan sa kanilang trabaho.',
        'LINE: ginagamit para sa pag-sign in at mga mensahe ng notification. Pinangangasiwaan ng LINE ang impormasyong iyon ayon sa sarili nitong patakaran sa privacy.',
        'Google: ginagamit lamang para kumpirmahin ang iyong pagkakakilanlan kung pipiliin mong mag-sign in gamit ang Google.',
        'Mga ahensya ng gobyerno: kapag kailangan para sa proseso sa Ministry of Labor at National Immigration Agency ng Taiwan, sa Department of Migrant Workers (DMW) ng Pilipinas, o kapag hinihingi ng batas.',
      ] },
      { id: 'security', heading: '5. Pag-iimbak at seguridad', list: [
        'Lahat ng koneksyon ay naka-encrypt gamit ang HTTPS.',
        'Ang mga in-upload na dokumento at larawan sa resume ay naka-imbak nang naka-encrypt gamit ang AES-256-GCM, at sinusuri ang integridad nito kapag dina-download.',
        'Regular na bina-backup ang database, at binubura ang mas lumang backup ayon sa iskedyul.',
        'Iniingatan namin ang impormasyon habang nagbibigay kami ng serbisyo at sa panahong hinihingi ng batas. Pagkatapos noon, o kapag hiniling mong burahin ito at walang legal na dahilan para itago, binubura namin ito o inaalis ang pagkakakilanlan.',
      ] },
      { id: 'cookies', heading: '6. Cookies at storage ng browser', body: [
        'Ang cookies ay maliliit na text file na iniimbak ng website sa iyong browser. Ang sistemang ito ay gumagamit lamang ng cookies at storage ng browser na talagang kailangan para gumana ito: para manatili kang naka-sign in, para maging ligtas ang mga aksyon, at para matandaan ang iyong wika.',
        'Hindi kami gumagamit ng cookies para sa analytics, advertising o pagsubaybay, at hindi kami naglalagay ng tracker ng ibang kumpanya gaya ng Google Analytics o Meta Pixel. Dahil kailangang cookies lamang ang ginagamit namin, wala kaming ipinapakitang banner para sa pahintulot sa cookies.',
      ], table: true, after: [
        'Maaari mong harangin o burahin ang cookies sa setting ng iyong browser, pero hindi ka makakapag-sign in kapag hinarang ang kailangang cookies. Ang mga setting sa storage ng browser, gaya ng iyong wika, ay babalik sa default kapag binura mo ang data ng browser.',
        'Kung magdadagdag kami ng analytics o iba pang hindi kailangang cookies, ia-update muna namin ang patakarang ito at hihingin ang iyong pahintulot bago gamitin ang mga ito.',
      ] },
      { id: 'rights', heading: '7. Ang iyong mga karapatan', list: [
        'Humiling na makita ang iyong personal na impormasyon o makakuha ng kopya nito.',
        'Dagdagan o itama ang maling impormasyon.',
        'Humiling na itigil namin ang pagkolekta, pagproseso o paggamit ng iyong impormasyon, o burahin ito.',
        'Bawiin ang pahintulot na ibinigay mo dati (hindi apektado ang pagproseso bago mo ito bawiin).',
      ], after: ['Mag-email sa {email} para humiling. Aasikasuhin namin ito sa lalong madaling panahon matapos makumpirma ang iyong pagkakakilanlan. Maaaring kailangang itago ang ilang dokumento sa isang aktibong aplikasyon dahil sa batas o hinihingi ng gobyerno; kung ganoon, ipapaliwanag namin kung bakit.'] },
      { id: 'changes', heading: '8. Mga pagbabago sa patakarang ito', body: ['Maaari naming i-update ang patakarang ito kapag nagbago ang batas o ang aming serbisyo. Papalitan namin ang petsang "Huling na-update" sa itaas ng pahinang ito, at hiwalay ka naming aabisuhan sa malalaking pagbabago.'] },
    ],
  },
};
