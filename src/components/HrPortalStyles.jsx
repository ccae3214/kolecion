"use client";

// 會員端共用樣式（原定義在 HrMemberPortal.jsx，第四輪第 14 項抽出）：
// 管理員與代入工作區只需要這份樣式，不該為了它把整個會員端元件
// （235KB 原始碼）拉進管理員 bundle。HrMemberPortal 仍 re-export，舊引用不變。
export function PortalStyles() {
  return <style jsx global>{`
.hr-member-shell .hr-member-pending{max-width:600px;margin:30px auto}
.hr-member-shell .hr-member-pending h2{margin:0 0 12px;color:#176b54}
.hr-member-shell .hr-member-pending p{line-height:1.7}
.hr-member-shell .hr-member-pending form{display:grid;gap:16px;margin-top:20px}
.hr-member-shell .hr-member-pending label{display:grid;gap:8px;color:#43584f;font-weight:700}
.hr-member-shell .hr-member-pending select{min-height:44px;padding:8px 12px;border:1px solid #ccd9d2;border-radius:9px;background:#fff;font:inherit}
.hr-member-shell .hr-member-pending form button{min-height:44px}
.hr-member-shell .application-review-heading{position:relative;padding:8px 4px 20px 70px}
.hr-member-shell .application-review-icon{position:absolute;top:8px;left:2px;display:grid;place-items:center;width:50px;height:50px;border-radius:15px;background:#e8f3ed;color:#176b54}
.hr-member-shell .application-review-icon svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.hr-member-shell .application-review-eyebrow{display:inline-block;margin:4px 10px 14px 0;color:#71837a;font-size:12px;font-weight:800;letter-spacing:.08em}
.hr-member-shell .application-review-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid #f1dfb6;border-radius:999px;background:#fff8e8;color:#92620d;font-size:11px;font-weight:800}
.hr-member-shell .application-review-badge:before{width:6px;height:6px;border-radius:50%;background:#d59b27;content:''}
.hr-member-shell .application-review-heading h2{margin:0 0 8px!important;color:#193c30!important;font-size:21px;line-height:1.4}
.hr-member-shell .application-review-heading p{margin:0;color:#65776e;font-size:14px;line-height:1.7}
.hr-member-shell .application-review-steps{display:grid;gap:0;margin:4px 0 20px;padding:0;list-style:none}
.hr-member-shell .application-review-steps li{position:relative;display:flex;align-items:flex-start;gap:12px;min-height:56px;margin:0;padding:0 0 12px;color:#9aa69f}
.hr-member-shell .application-review-steps li:not(:last-child):after{position:absolute;top:29px;left:13px;width:1px;height:calc(100% - 17px);background:#dfe8e2;content:''}
.hr-member-shell .application-review-steps li>span{z-index:1;display:grid;flex:0 0 27px;place-items:center;width:27px;height:27px;border:1px solid #dce6e1;border-radius:50%;background:#fff;font-size:12px;font-weight:800}
.hr-member-shell .application-review-steps li>div{display:grid;gap:3px;padding-top:1px}
.hr-member-shell .application-review-steps strong{color:#506158;font-size:13px}
.hr-member-shell .application-review-steps small{color:#87948d;font-size:12px;line-height:1.5}
.hr-member-shell .application-review-steps .application-review-step-done>span{border-color:#176b54;background:#176b54;color:#fff}
.hr-member-shell .application-review-steps .application-review-step-current>span{border:2px solid #176b54;color:#176b54}
.hr-member-shell .application-review-steps .application-review-step-current strong{color:#176b54}
.hr-member-shell .application-review-details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:14px;border:1px solid #e5ece7;border-radius:12px;background:#f8faf9}
.hr-member-shell .application-review-details>div{display:grid;gap:5px;min-width:0}
.hr-member-shell .application-review-details span{color:#829087;font-size:11px;font-weight:700}
.hr-member-shell .application-review-details strong{overflow-wrap:anywhere;color:#2e473a;font-size:14px}
.hr-member-shell .application-review-note{margin:15px 2px 0!important;color:#65776e;font-size:13px}
.hr-member-shell.hr-member-registration{background:radial-gradient(ellipse at 12% 0%,#dcefe5 0,transparent 36%),linear-gradient(145deg,#f2f7f4,#edf3f7 55%,#f8f5ed)}
.hr-member-shell.hr-member-registration .application-header{max-width:760px;margin:0 auto 22px;padding:16px 20px;border:1px solid #ffffffb8;border-radius:16px;background:#ffffffd9;box-shadow:0 8px 24px #1836290d;backdrop-filter:blur(8px)}
.hr-member-shell.hr-member-registration .application-header span{font-size:12px;letter-spacing:.08em}
.hr-member-shell.hr-member-registration .application-header h1{margin:3px 0;font-size:20px}
.hr-member-shell.hr-member-registration .application-header p{margin:0;font-size:12px}
.hr-member-shell.hr-member-registration .application-header button{background:#edf4ef;color:#315b47}
.hr-member-shell.hr-member-registration .hr-member-pending{max-width:760px;padding:0;overflow:hidden;border:1px solid #dce8e0;border-radius:20px;box-shadow:0 20px 55px #18362912}
.hr-member-shell .application-form-hero{position:relative;overflow:hidden;padding:32px 38px 26px;background:linear-gradient(115deg,#145d49,#22866a 62%,#43a07d);color:#fff}
.hr-member-shell .application-form-hero:after{position:absolute;top:-110px;right:-65px;width:270px;height:270px;border:1px solid #ffffff24;border-radius:50%;box-shadow:0 0 0 34px #ffffff0d,0 0 0 68px #ffffff09;content:'';pointer-events:none}
.hr-member-shell .application-form-kicker{display:inline-block;margin-bottom:12px;color:#d4f1df;font-size:10px;font-weight:800;letter-spacing:.16em}
.hr-member-shell .application-form-hero h2{margin:0 0 8px!important;color:#fff!important;font-size:25px;line-height:1.35}
.hr-member-shell .application-form-hero>p{max-width:480px;margin:0;color:#e3f2e9;font-size:14px;line-height:1.7}
.hr-member-shell .application-form-steps{position:relative;z-index:1;display:flex;align-items:center;gap:0;margin:24px 0 0;padding:0;list-style:none}
.hr-member-shell .application-form-steps li{display:flex;align-items:center;gap:8px;margin:0;color:#c5e0d1;font-size:11px;white-space:nowrap}
.hr-member-shell .application-form-steps li:not(:last-child):after{width:34px;height:1px;margin:0 12px;background:#ffffff52;content:''}
.hr-member-shell .application-form-steps li>span{display:grid;place-items:center;width:23px;height:23px;border:1px solid #ffffff6b;border-radius:50%;font-size:11px;font-weight:800}
.hr-member-shell .application-form-steps li.is-current{color:#fff;font-weight:800}
.hr-member-shell .application-form-steps li.is-current>span{border-color:#fff;background:#fff;color:#176b54}
.hr-member-shell .application-form{display:grid;gap:12px;padding:28px 38px 32px}
.hr-member-shell .application-form-section-title{display:flex;align-items:center;gap:11px;margin:0 0 2px}
.hr-member-shell .application-form-section-title>span{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:#e8f3ed;color:#176b54;font-size:11px;font-weight:800}
.hr-member-shell .application-form-section-title h3{margin:0;color:#213b2f;font-size:15px}
.hr-member-shell .application-form-section-title p{margin:3px 0 0;color:#829087;font-size:12px}
.hr-member-shell .application-form-agency-title{margin-top:8px}
.hr-member-shell .application-form>label{display:grid;gap:8px;color:#43584f;font-size:12px;font-weight:800}
.hr-member-shell .application-form select{width:100%;min-height:49px;padding:10px 13px;border:1px solid #d6e2da;border-radius:11px;background:#fbfdfb;color:#243b30;font:inherit;font-size:14px;outline:none;transition:border-color .18s,box-shadow .18s}
.hr-member-shell .application-form select:focus{border-color:#258064;box-shadow:0 0 0 3px #25806420}
.hr-member-shell .application-form-error{margin:0;color:#b3261e!important;font-size:13px;font-weight:700}
.hr-member-shell .application-review-check{min-height:1.4em;margin:10px 0 0;color:#43584f;font-size:13px}
.hr-member-shell .application-form-hint{margin:-4px 0 0;color:#5d6f66;font-size:13px;line-height:1.6}
.hr-member-shell .application-form-empty{margin:0;padding:11px 13px;border:1px solid #f1dfb6;border-radius:10px;background:#fff9ed;color:#8a641c!important;font-size:13px}
.hr-member-shell .application-form-notice{display:flex;align-items:flex-start;gap:10px;margin-top:3px;padding:12px 14px;border:1px solid #e5ece7;border-radius:11px;background:#f6f9f7}
.hr-member-shell .application-form-notice>span{display:grid;flex:0 0 19px;place-items:center;width:19px;height:19px;border-radius:50%;background:#e2eee6;color:#176b54;font-size:12px;font-weight:800}
.hr-member-shell .application-form-notice p{margin:0;color:#63756b;font-size:12px;line-height:1.65}
/* 權重高過 .hr-member-card button 綠底通用規則，透明底線連結不變綠實心鈕。 */
.hr-member-shell .hr-member-card button.application-form-link{align-self:flex-start;min-height:44px;padding:4px 0;border:0;background:none;color:#176b54;font-size:13px;font-weight:700;text-decoration:underline;cursor:pointer;box-shadow:none}
.hr-member-shell .hr-member-card button.application-form-link:hover:not(:disabled){background:none;transform:none;box-shadow:none;filter:none}
.hr-member-shell .application-supplement{margin-top:12px;padding:0 14px 12px;border:1px solid #e5ece7;border-radius:11px;background:#fff}
.hr-member-shell .application-supplement summary{display:flex;align-items:center;min-height:44px;color:#176b54;font-weight:700;cursor:pointer}
.hr-member-shell .application-form .application-form-submit{display:flex;align-items:center;justify-content:center;gap:10px;min-height:49px;margin-top:3px;border-radius:11px;background:linear-gradient(100deg,#176b54,#27866b);box-shadow:0 7px 16px #176b5426;color:#fff;font-size:14px;transition:transform .18s,box-shadow .18s}
.hr-member-shell .application-form .application-form-submit:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 10px 20px #176b5433}
.hr-member-shell .application-form .application-form-submit:disabled{background:#a6b8ad;box-shadow:none;cursor:not-allowed}
.hr-member-shell .application-form .application-form-submit span{font-size:18px;line-height:1}
@media(max-width:540px){.hr-member-shell .application-review-heading{padding-left:0;padding-top:65px}
.hr-member-shell .application-review-icon{top:0;left:0}
.hr-member-shell .application-review-details{grid-template-columns:1fr}}
@media(max-width:600px){.hr-member-shell.hr-member-registration{padding:16px}
.hr-member-shell.hr-member-registration .application-header{padding:13px 15px}
.hr-member-shell .application-form-hero{padding:25px 22px 22px}
.hr-member-shell .application-form-hero h2{font-size:22px}
.hr-member-shell .application-form{padding:23px 22px 25px}
.hr-member-shell .application-form-steps{justify-content:space-between}
.hr-member-shell .application-form-steps li{gap:6px;font-size:10px}
.hr-member-shell .application-form-steps li:not(:last-child):after{width:12px;margin:0 3px}}
@keyframes hr-portal-fade{from{opacity:0}to{opacity:1}}
@keyframes hr-portal-rise{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}
@keyframes hr-portal-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.hr-member-shell{--g-950:#0c3327;--g-800:#134e3b;--g-700:#176b54;--g-600:#1f8366;--g-500:#2f9d7c;--g-200:#cfe8dc;--g-100:#e4f3ec;--g-50:#f2f9f5;
  --ink:#14231d;--ink-2:#425449;--ink-3:#5f7067;--line:#e1e9e4;--line-soft:#edf2ee;
  --amber:#a8690a;--amber-bg:#fff4dc;--red:#b42318;--red-bg:#fdecea;--blue:#245f9e;--blue-bg:#e7f0fa;
  --radius:18px;--radius-sm:11px;
  --shadow-sm:0 1px 2px rgba(15,45,33,.05),0 3px 10px rgba(15,45,33,.05);
  --shadow-md:0 10px 30px rgba(15,45,33,.10);
  --ring:0 0 0 3px rgba(31,131,102,.24);
  min-height:100vh;padding:clamp(14px,3.5vw,44px);padding-top:12px;color:var(--ink);line-height:1.55;
  font-family:Inter,"Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,-apple-system,"Segoe UI",sans-serif;
  background:radial-gradient(900px 420px at 8% -8%,#d6eee2 0,transparent 60%),radial-gradient(760px 380px at 100% 0,#e5eef8 0,transparent 55%),#f2f6f3;}
/* 內嵌在其他頁面（例如管理員的文件審核）時，不帶整頁背景與邊距 */
.hr-member-shell.hr-embedded{min-height:0;padding:0;background:none}
.hr-member-shell.hr-embedded .hr-member-card{padding:0;border:0;border-radius:0;box-shadow:none;background:none;animation:none}
.hr-member-shell>section:first-child{max-width:560px;margin:10vh auto;padding:32px;background:#fff;border:1px solid var(--line);border-radius:22px;box-shadow:var(--shadow-md)}
.hr-member-shell>section:first-child span{color:var(--g-600);font-size:12px;font-weight:800;letter-spacing:.12em}
.hr-member-shell>section:first-child h1{margin:8px 0 10px;font-size:24px;color:var(--ink)}
.hr-member-shell .hr-member-header{position:relative;overflow:hidden;max-width:1100px;margin:0 auto 18px;padding:22px 26px;display:flex;justify-content:space-between;align-items:center;gap:18px;border-radius:22px;color:#fff;background:linear-gradient(118deg,var(--g-950),var(--g-700) 62%,var(--g-500));box-shadow:var(--shadow-md);animation:hr-portal-in .45s ease both}
.hr-member-shell .hr-member-header::after{content:'';position:absolute;top:-120px;right:-70px;width:300px;height:300px;border-radius:50%;border:1px solid rgba(255,255,255,.16);box-shadow:0 0 0 36px rgba(255,255,255,.05),0 0 0 72px rgba(255,255,255,.04);pointer-events:none}
.hr-member-shell .hr-member-header>*{position:relative;z-index:1}
.hr-member-shell .hr-member-header-main{display:flex;align-items:center;gap:16px;min-width:0}
.hr-member-shell .hr-member-header>div:first-child span{display:block;color:rgba(255,255,255,.78);font-size:12px;font-weight:700;letter-spacing:.12em}
.hr-member-shell .hr-member-header .hr-member-avatar{display:grid;place-items:center;flex:none;width:52px;height:52px;border-radius:16px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.34);color:#fff;font-size:21px;font-weight:800;letter-spacing:0;text-transform:uppercase;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.hr-member-shell .hr-member-header h1{margin:4px 0 2px;font-size:clamp(20px,3vw,27px);font-weight:800;letter-spacing:-.01em;color:#fff;line-height:1.25}
.hr-member-shell .hr-member-header p{margin:0;color:rgba(255,255,255,.84);font-size:13px;overflow-wrap:anywhere}
.hr-member-shell .hr-member-header button{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;min-height:40px;padding:9px 16px;border:1px solid rgba(255,255,255,.3);border-radius:11px;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer;backdrop-filter:blur(6px);transition:background .18s,transform .18s}
.hr-member-shell .hr-member-header button:hover{background:rgba(255,255,255,.26);transform:translateY(-1px)}
.hr-member-shell .hr-member-header button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.hr-member-shell .hr-member-header-actions{display:flex;align-items:center;gap:10px;flex:none}
/* 語言按鈕放在頁首內（不再浮在頁面頂端），所以頁面頂部不必再留空 */
.hr-member-shell .hr-member-header-actions button[data-tour="language"]{min-height:40px;padding:9px 14px!important;border-radius:11px!important;box-shadow:none!important}
.hr-member-shell .workspace-tabs{position:sticky;top:10px;z-index:20;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px;max-width:1100px;margin:0 auto 20px;padding:6px;overflow:visible;border:1px solid rgba(255,255,255,.9);border-radius:18px;background:rgba(255,255,255,.82);box-shadow:var(--shadow-sm),0 12px 30px rgba(15,45,33,.06);backdrop-filter:blur(14px)}
.hr-member-shell .workspace-tabs::-webkit-scrollbar{display:none}
.hr-member-shell .workspace-tabs button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:0;min-height:44px;padding:9px 18px;border:0;border-radius:13px;background:transparent;color:var(--ink-2);font:inherit;font-size:14px;font-weight:700;line-height:1.35;white-space:normal;cursor:pointer;transition:background .18s,color .18s,box-shadow .18s}
.hr-member-shell .workspace-tabs button svg{flex:none;opacity:.8}
.hr-member-shell .workspace-tabs button:hover{background:var(--g-50);color:var(--g-700)}
.hr-member-shell .workspace-tabs button.active{background:linear-gradient(135deg,var(--g-700),var(--g-500));color:#fff;box-shadow:0 6px 16px rgba(23,107,84,.32)}
.hr-member-shell .workspace-tabs button.active svg{opacity:1}
.hr-member-shell .workspace-tabs button:focus-visible{outline:none;box-shadow:var(--ring)}
.hr-member-shell .workspace-chat-page[hidden]{display:none}
.hr-member-shell .workspace-more-list{display:grid;gap:8px}
/* 多加 .hr-member-card 升權重：原本與通用綠底規則同權重但定義在前，「更多」清單列整列變深綠磚。 */
.hr-member-shell .hr-member-card .workspace-more-list button{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:12px 16px;border:1px solid var(--line-soft);border-radius:13px;background:var(--g-50);color:var(--ink);font:inherit;font-size:15px;font-weight:700;text-align:left;cursor:pointer;box-shadow:none;transition:background .18s,border-color .18s}
.hr-member-shell .hr-member-card .workspace-more-list button:hover:not(:disabled){background:var(--g-100);border-color:var(--g-200);transform:none;box-shadow:none;filter:none}
.hr-member-shell .hr-member-card .workspace-more-list button span{flex:1}
.hr-member-shell .hr-member-card .workspace-more-list button svg{flex:none;color:var(--g-700)}
.hr-member-shell .hr-member-card,.hr-member-shell .hr-member-footer{max-width:1100px;margin:0 auto 18px}
.hr-member-shell .hr-member-card{padding:24px;background:#fff;border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-sm);animation:hr-portal-in .4s ease both}
.hr-member-shell .hr-member-card h2{margin:0 0 16px;font-size:18px;font-weight:800;color:var(--ink);letter-spacing:-.005em}
.hr-member-shell .hr-member-card>h2,.hr-member-shell .card-title h2{display:flex;align-items:center;gap:10px}
.hr-member-shell .hr-member-card>h2::before,.hr-member-shell .card-title h2::before{content:'';flex:none;width:4px;height:18px;border-radius:4px;background:linear-gradient(var(--g-500),var(--g-700))}
.hr-member-shell .hr-member-card h3{color:var(--ink)}
.hr-member-shell .hr-member-card p{color:var(--ink-3)}
.hr-member-shell .hr-member-card>ul{display:grid;gap:8px;padding:0;list-style:none}
.hr-member-shell .hr-member-card>ul>li{margin:0;padding:11px 14px;border:1px solid var(--line-soft);border-radius:12px;background:var(--g-50);color:var(--ink-2);font-weight:600}
.hr-member-shell .card-title{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}
.hr-member-shell .card-title h2{margin:0}
.hr-member-shell .hr-member-footer{padding:10px 4px 6px;text-align:center;color:var(--ink-3);font-size:12px}
.hr-member-shell .hr-member-footer a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.hr-member-shell .hr-request-error,.hr-member-shell .hr-request-success{display:block;max-width:1100px;margin:0 auto 14px;padding:12px 16px;border-radius:12px;font-size:14px;font-weight:700;line-height:1.6}
.hr-member-shell .application-submit-success{max-width:none;margin:0 0 16px;animation:application-submit-pop .35s ease-out}
@keyframes application-submit-pop{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.hr-member-shell .application-submit-success{animation:none}}
.hr-member-shell .hr-request-error{border:1px solid #f4c7c2;background:var(--red-bg);color:var(--red)!important}
.hr-member-shell .hr-request-success{border:1px solid #bfe3d0;background:var(--g-100);color:var(--g-700)!important}
.hr-member-shell .hr-portal-toast{position:sticky;top:76px;z-index:40;display:flex;align-items:flex-start;gap:10px;box-shadow:0 10px 28px rgba(20,35,29,.16)}
.hr-member-shell .hr-portal-toast>span{flex:1;min-width:0}
.hr-member-shell button.hr-portal-toast-close{flex:none;display:inline-grid;place-items:center;width:28px;height:28px;margin:-2px -6px -2px 0;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer}
.hr-member-shell button.hr-portal-toast-close:hover{background:rgba(255,255,255,.6)}
@media(max-width:700px){.hr-member-shell .hr-portal-toast{top:68px}}
.hr-member-shell .hr-member-card button,.hr-member-shell .progress-modal button.worker-delete-confirm,.hr-member-shell .progress-modal .worker-edit-actions button,.hr-member-shell .process-row button,.hr-member-shell .progress-step button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:9px 16px;border:0;border-radius:11px;background:linear-gradient(135deg,var(--g-700),var(--g-600));color:#fff;font:inherit;font-size:14px;font-weight:700;line-height:1.2;cursor:pointer;box-shadow:0 4px 12px rgba(23,107,84,.22);transition:transform .16s,box-shadow .16s,filter .16s}
.hr-member-shell .hr-member-card button:hover:not(:disabled),.hr-member-shell .progress-modal .worker-edit-actions button:hover:not(:disabled),.hr-member-shell .process-row button:hover:not(:disabled),.hr-member-shell .progress-step button:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 18px rgba(23,107,84,.28);filter:brightness(1.04)}
.hr-member-shell .hr-member-card button:focus-visible,.hr-member-shell .progress-modal button:focus-visible{outline:none;box-shadow:var(--ring)}
.hr-member-shell .hr-member-card button:disabled,.hr-member-shell .progress-modal button:disabled{opacity:.55;cursor:not-allowed;transform:none;box-shadow:none}
.hr-member-shell button.light-action,.hr-member-shell button.table-action,.hr-member-shell button.worker-edit-cancel,.hr-member-shell button.profile-edit-action,.hr-member-shell .progress-modal button.worker-edit-cancel,.hr-member-shell .progress-modal button.profile-edit-action{min-height:34px;padding:7px 12px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink-2);font-size:13px;font-weight:700;box-shadow:none;margin-right:6px}
.hr-member-shell button.light-action:hover:not(:disabled),.hr-member-shell button.table-action:hover:not(:disabled),.hr-member-shell button.worker-edit-cancel:hover:not(:disabled),.hr-member-shell button.profile-edit-action:hover:not(:disabled){background:var(--g-50);border-color:var(--g-200);color:var(--g-700);transform:none;box-shadow:none;filter:none}
.hr-member-shell button.worker-edit-cancel,.hr-member-shell .progress-modal button.worker-edit-cancel,.hr-member-shell .progress-modal button.profile-edit-action{min-height:40px;padding:9px 16px;font-size:14px;margin-right:0}
.hr-member-shell .progress-modal .worker-edit-actions button.worker-edit-cancel{background:#fff;color:var(--ink-2);box-shadow:none}
.hr-member-shell button.table-action:last-child{margin-right:0}
.hr-member-shell button.worker-link{min-height:0;padding:0;border:0;background:none;color:var(--g-700);font:inherit;font-weight:800;text-decoration:underline;text-decoration-color:var(--g-200);text-underline-offset:4px;box-shadow:none;margin:0}
.hr-member-shell button.worker-link:hover:not(:disabled){background:none;color:var(--g-600);text-decoration-color:currentColor;transform:none;box-shadow:none;filter:none}
.hr-member-shell .worker-delete-confirm{background:linear-gradient(135deg,#b42318,#d0382b)!important;box-shadow:0 4px 12px rgba(180,35,24,.25)!important}
.hr-member-shell .progress-modal button.progress-modal-close{display:grid;place-items:center;flex:none;width:40px;height:40px;min-height:0;padding:0;border:0;border-radius:50%;background:var(--line-soft);color:var(--ink-2);font-size:26px;line-height:1;box-shadow:none}
.hr-member-shell .progress-modal button.progress-modal-close:hover:not(:disabled){background:var(--g-100);color:var(--g-700);transform:none;box-shadow:none}
.hr-member-shell .candidate-actions button,.hr-member-shell .hr-member-card .candidate-actions button{min-height:32px;padding:6px 11px;border:1px solid var(--g-200);border-radius:9px;background:#fff;color:var(--g-700);font-size:12.5px;font-weight:700;box-shadow:none}
.hr-member-shell .candidate-actions button:hover:not(:disabled),.hr-member-shell .hr-member-card .candidate-actions button:hover:not(:disabled){background:var(--g-100);transform:none;box-shadow:none;filter:none}
.hr-member-shell .hr-member-card .candidate-actions button.candidate-reject{color:var(--red);border-color:#f0cdc9}
.hr-member-shell .candidate-interview-form{display:grid;gap:8px;min-width:0}.hr-member-shell .candidate-interview-form label{display:grid;gap:4px;font-size:13px;font-weight:600}.hr-member-shell .candidate-interview-form input{min-height:40px;max-width:100%}
.hr-member-shell .hr-member-card .candidate-actions button.candidate-reject:hover:not(:disabled){background:var(--red-bg)}
.hr-member-shell .member-home-actions button{min-height:40px;border:1px solid var(--g-200);background:#fff!important;color:var(--g-700)!important;box-shadow:none!important}
.hr-member-shell .member-home-actions button:hover:not(:disabled){background:var(--g-50)!important;transform:none!important}
.hr-member-shell button.resume-experience-add{border:1.5px dashed var(--g-500);background:var(--g-50);color:var(--g-700);box-shadow:none;min-height:40px;padding:9px 14px;border-radius:11px;font:inherit;font-weight:700;cursor:pointer}
.hr-member-shell button.resume-experience-add:hover{background:var(--g-100)}
.hr-member-shell button.resume-experience-remove{border:0;background:transparent;color:var(--red);font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:4px 0}
.hr-member-shell .hr-member-card button.resume-experience-remove{background:transparent;color:var(--red);box-shadow:none;min-height:0;padding:4px 0;justify-self:start}
.hr-member-shell .worker-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.hr-member-shell .worker-form .form-wide{grid-column:1/-1}
.hr-member-shell .worker-form>button{justify-self:start}
.hr-member-shell .optional-fields{grid-column:1/-1;border:1px solid var(--line);border-radius:12px;background:#fff}
.hr-member-shell .optional-fields>summary{display:flex;align-items:center;min-height:44px;padding:8px 14px;color:var(--g-700);font-weight:800;cursor:pointer}
.hr-member-shell .optional-fields-body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;padding:4px 14px 14px}
.hr-member-shell .optional-fields-body>*{min-width:0}
.hr-member-shell .worker-form label,.hr-member-shell .resume-form-grid label,.hr-member-shell .resume-experience-row label,.hr-member-shell .agency-choice label,.hr-member-shell .process-row label,.hr-member-shell .progress-step label,.hr-member-shell .application-form>label,.hr-member-shell .return-document-form label,.hr-member-shell .resume-religion-field label{display:grid;align-content:start;gap:7px;min-width:0;color:var(--ink-2);font-size:12.5px;font-weight:700}
.hr-member-shell .hr-member-card input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]),.hr-member-shell .hr-member-card select,.hr-member-shell .hr-member-card textarea,.hr-member-shell .progress-modal input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]),.hr-member-shell .progress-modal select,.hr-member-shell .progress-modal textarea{box-sizing:border-box;width:100%;min-width:0;min-height:42px;padding:9px 12px;border:1px solid #d3dfd8;border-radius:11px;background:#fbfdfc;color:var(--ink);font:inherit;font-size:14px;font-weight:500;outline:none;transition:border-color .16s,box-shadow .16s,background .16s}
.hr-member-shell .hr-member-card textarea,.hr-member-shell .progress-modal textarea{resize:vertical;line-height:1.55}
.hr-member-shell .hr-member-card select,.hr-member-shell .progress-modal select{appearance:none;padding-right:36px;background-color:#fbfdfc;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%2372837a' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 13px center;cursor:pointer}
.hr-member-shell .hr-member-card input::placeholder,.hr-member-shell .hr-member-card textarea::placeholder,.hr-member-shell .progress-modal input::placeholder,.hr-member-shell .progress-modal textarea::placeholder{color:#9aa9a0;font-weight:400}
.hr-member-shell .hr-member-card input:hover:not(:disabled):not([type=checkbox]):not([type=radio]),.hr-member-shell .hr-member-card select:hover:not(:disabled),.hr-member-shell .hr-member-card textarea:hover:not(:disabled),.hr-member-shell .progress-modal select:hover:not(:disabled),.hr-member-shell .progress-modal textarea:hover:not(:disabled){border-color:#b9cbc0}
.hr-member-shell .hr-member-card input:focus:not([type=checkbox]):not([type=radio]),.hr-member-shell .hr-member-card select:focus,.hr-member-shell .hr-member-card textarea:focus,.hr-member-shell .progress-modal input:focus:not([type=checkbox]):not([type=radio]),.hr-member-shell .progress-modal select:focus,.hr-member-shell .progress-modal textarea:focus{border-color:var(--g-600);background-color:#fff;box-shadow:var(--ring)}
.hr-member-shell .hr-member-card input:disabled,.hr-member-shell .hr-member-card select:disabled,.hr-member-shell .hr-member-card textarea:disabled,.hr-member-shell .progress-modal input:disabled,.hr-member-shell .progress-modal select:disabled{background-color:#f1f5f2;color:var(--ink-3);cursor:not-allowed}
.hr-member-shell .hr-member-card input[readonly]{background:#f1f5f2;color:var(--ink-2)}
.hr-member-shell .hr-member-card input[type=checkbox],.hr-member-shell .hr-member-card input[type=radio],.hr-member-shell .progress-modal input[type=checkbox],.hr-member-shell .progress-modal input[type=radio]{accent-color:var(--g-700);width:17px;height:17px;margin:0;cursor:pointer}
.hr-member-shell .hr-member-card small,.hr-member-shell .progress-modal small{color:var(--ink-3);font-weight:500}
.hr-member-shell .case-status{min-height:36px!important;width:auto!important;padding:6px 32px 6px 10px!important;font-size:13px!important;font-weight:700!important}
.hr-member-shell .agency-choice{display:flex;align-items:end;gap:14px;flex-wrap:wrap;padding:14px;border:1px solid var(--line-soft);border-radius:14px;background:var(--g-50)}
.hr-member-shell .agency-choice label{min-width:min(100%,260px);flex:1 1 220px}
.hr-member-shell .upload-row{display:grid;grid-template-columns:minmax(170px,1fr) minmax(150px,1fr) auto;align-items:center;gap:12px;padding:12px;margin-top:10px;border:1px dashed var(--g-200);border-radius:13px;background:var(--g-50)}
.hr-member-shell .upload-row>*,.hr-member-shell .process-row>*,.hr-member-shell .progress-step>*,.hr-member-shell .worker-form>*,.hr-member-shell .resume-form-grid>*{min-width:0}
.hr-member-shell .upload-row input[type=file]{box-sizing:border-box;width:100%;padding:7px 9px;min-height:40px;border:1px solid #d3dfd8;border-radius:10px;background:#fff;font:inherit;font-size:13px;cursor:pointer}
.hr-member-shell .upload-row input[type=file]::file-selector-button{margin-right:10px;padding:6px 11px;border:0;border-radius:8px;background:var(--g-100);color:var(--g-700);font:inherit;font-weight:700;cursor:pointer}
.hr-member-shell .hr-member-table-wrap{overflow:auto;border:1px solid var(--line);border-radius:14px;background:linear-gradient(90deg,#fff 30%,rgba(255,255,255,0)) left/48px 100% no-repeat local,linear-gradient(270deg,#fff 30%,rgba(255,255,255,0)) right/48px 100% no-repeat local,radial-gradient(farthest-side at 0 50%,rgba(20,35,29,.18),transparent) left/14px 100% no-repeat scroll,radial-gradient(farthest-side at 100% 50%,rgba(20,35,29,.18),transparent) right/14px 100% no-repeat scroll,#fff}
.hr-member-shell .hr-member-card table{width:100%;border-collapse:collapse;text-align:left}
.hr-member-shell .hr-member-card th{padding:12px 14px;background:#f6faf7;border-bottom:1px solid var(--line);color:var(--ink-3);font-size:12px;font-weight:800;letter-spacing:.04em;white-space:nowrap}
.hr-member-shell .hr-member-card td{padding:13px 14px;border-bottom:1px solid var(--line-soft);color:var(--ink);font-size:14px;white-space:nowrap}
.hr-member-shell .hr-member-card tbody tr{transition:background .14s}
.hr-member-shell .hr-member-card tbody tr:hover{background:#f8fbf9}
.hr-member-shell .hr-member-card tbody tr:last-child td{border-bottom:0}
.hr-member-shell .member-role-home{display:grid;gap:18px}
.hr-member-shell .member-home-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.hr-member-shell .member-home-heading h2{margin:5px 0 6px;font-size:21px}
.hr-member-shell .member-home-heading p{margin:0;max-width:640px;line-height:1.7}
.hr-member-shell .orders-eyebrow{display:inline-block;color:var(--g-600);font-size:11px;font-weight:800;letter-spacing:.16em}
.hr-member-shell .member-home-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.hr-member-shell .member-home-metrics article{position:relative;overflow:hidden;display:grid;gap:4px;padding:17px 18px 15px 22px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(180deg,#fff,var(--g-50));transition:transform .18s,box-shadow .18s}
.hr-member-shell .member-home-metrics article:hover{transform:translateY(-2px);box-shadow:var(--shadow-sm)}
.hr-member-shell .member-home-metrics article::before{content:'';position:absolute;inset:0 auto 0 0;width:5px;background:linear-gradient(var(--g-500),var(--g-700))}
.hr-member-shell .member-home-metrics strong{font-size:32px;line-height:1.1;color:var(--g-700);font-weight:800;font-variant-numeric:tabular-nums}
.hr-member-shell .member-home-metrics span{color:var(--ink-3);font-size:13px;font-weight:600}
.hr-member-shell .member-home-case-list{display:grid;gap:10px}
.hr-member-shell .member-home-case-list>article{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 16px;border:1px solid var(--line);border-radius:14px;background:#fff;transition:border-color .16s,box-shadow .16s}
.hr-member-shell .member-home-case-list>article:hover{border-color:var(--g-200);box-shadow:var(--shadow-sm)}
.hr-member-shell .member-home-case-list strong{color:var(--ink)}
.hr-member-shell .member-home-case-list p{margin:5px 0 0;font-size:13px}
.hr-member-shell .member-home-actions{display:flex;flex-wrap:wrap;gap:10px}
/* 目前進行中的步驟：外框標示，不填滿，避免「尚無人選」時看起來像已經收到指定。 */
.hr-member-shell .workspace-basic-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0}
.hr-member-shell .workspace-basic-fields>div{min-width:0;padding:14px 16px;border:1px solid var(--line-soft);border-radius:13px;background:var(--g-50)}
.hr-member-shell .workspace-basic-fields dt{color:var(--ink-3);font-size:12px;font-weight:700;letter-spacing:.03em}
.hr-member-shell .workspace-basic-fields dd{margin:5px 0 0;overflow-wrap:anywhere;color:var(--ink);font-weight:700}
.hr-member-shell .resume-profile-header{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-bottom:20px}
.hr-member-shell .resume-profile-header h2{margin:4px 0 6px;font-size:22px}
.hr-member-shell .resume-profile-header p{margin:0;line-height:1.7}
.hr-member-shell .resume-profile-header>div:last-child{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.hr-member-shell .resume-profile-header button{flex:none}
.hr-member-shell .resume-profile-header>div:last-child button:last-child{background:#fff;color:var(--g-700);border:1px solid var(--g-200);box-shadow:none}
.hr-member-shell .resume-contact{padding:16px 18px;margin-bottom:18px;border:1px solid var(--line-soft);border-radius:14px;background:linear-gradient(120deg,var(--g-50),#fff)}
.hr-member-shell .worker-detail{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 20px}
.hr-member-shell .worker-detail p{margin:0;color:var(--ink-2)!important;font-weight:600}
.hr-member-shell .resume-profile-photo{display:block;width:116px;height:150px;margin:0 0 16px;object-fit:cover;border:3px solid #fff;border-radius:14px;background:var(--g-50);box-shadow:0 0 0 1px var(--line),var(--shadow-sm)}
.hr-member-shell .worker-resume-sections{display:grid;gap:14px}
.hr-member-shell .worker-resume-section{padding:18px;border:1px solid var(--line-soft);border-radius:15px;background:#fcfdfc}
.hr-member-shell .worker-resume-section h3{display:flex;align-items:center;gap:9px;margin:0 0 14px;color:var(--g-700);font-size:15px;font-weight:800}
.hr-member-shell .worker-resume-section h3::before{content:'';width:4px;height:15px;border-radius:4px;background:linear-gradient(var(--g-500),var(--g-700))}
.hr-member-shell .resume-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 18px;margin:0}
.hr-member-shell .resume-fields>div{min-width:0}
.hr-member-shell .resume-fields dt{color:var(--ink-3);font-size:12px;font-weight:700}
.hr-member-shell .resume-fields dd{margin:4px 0 0;color:var(--ink);font-size:14px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.hr-member-shell .resume-fields .resume-value-wide{grid-column:1/-1}
.hr-member-shell .resume-empty{margin:8px 0;padding:18px;border:1px dashed #cbd9d1;border-radius:13px;background:#fafcfb;color:var(--ink-3);text-align:center;font-size:13px}
.hr-member-shell .resume-experience-view{display:grid;gap:4px;padding:11px 14px;margin-bottom:8px;border:1px solid var(--line-soft);border-left:3px solid var(--g-500);border-radius:10px;background:#fff}
.hr-member-shell .resume-experience-view span{color:var(--ink-3);font-size:12.5px}
.hr-member-shell .resume-experience-view p{margin:2px 0 0;white-space:pre-wrap;color:var(--ink-2)}
.hr-member-shell .resume-form-section{min-width:0;margin:0;padding:18px;border:1px solid var(--line);border-radius:15px;background:#fcfdfc}
.hr-member-shell .resume-form-section h3,.hr-member-shell .resume-form-section legend{padding:0 6px;color:var(--g-700);font-size:15px;font-weight:800}
.hr-member-shell .resume-form-section h3{margin:0 0 14px;padding:0}
.hr-member-shell .resume-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.hr-member-shell .resume-form-grid .resume-field-wide{grid-column:1/-1}
.hr-member-shell .resume-choice-field,.hr-member-shell .resume-radio-field{grid-column:1/-1;min-width:0;margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:13px;background:#fff}
.hr-member-shell .resume-choice-field legend,.hr-member-shell .resume-radio-field legend{padding:0 6px;color:var(--ink-2);font-size:12.5px;font-weight:700}
.hr-member-shell .resume-choice-list{display:flex;flex-wrap:wrap;gap:8px}
.hr-member-shell label.resume-choice-item{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink-2);cursor:pointer;transition:background .14s,border-color .14s}
.hr-member-shell label.resume-choice-item:hover{background:var(--g-50);border-color:var(--g-200)}
.hr-member-shell label.resume-choice-item:has(input:checked){background:var(--g-100);border-color:var(--g-500);color:var(--g-700)}
.hr-member-shell .resume-choice-item span{font-weight:600}
.hr-member-shell .resume-radio-field>div{display:flex;flex-wrap:wrap;gap:10px}
.hr-member-shell .resume-radio-field>div label{display:inline-flex;align-items:center;gap:8px;padding:8px 18px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink-2);font-weight:700;cursor:pointer}
.hr-member-shell .resume-radio-field>div label:has(input:checked){background:var(--g-100);border-color:var(--g-500);color:var(--g-700)}
.hr-member-shell .resume-language-field{display:grid;gap:10px}
.hr-member-shell label.resume-language-level{display:grid;grid-template-columns:minmax(100px,1fr) minmax(140px,220px);align-items:center;gap:10px;color:var(--ink-2);font-weight:700}
.hr-member-shell .resume-experience-editor{display:grid;gap:14px}
.hr-member-shell .resume-experience-editor>h4{margin:0;color:var(--ink-2);font-size:14px}
.hr-member-shell .resume-experience-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;min-width:0;margin:0;padding:16px;border:1px solid var(--line);border-radius:14px;background:#fff}
.hr-member-shell .resume-experience-row legend{padding:0 7px;color:var(--g-700);font-size:13px;font-weight:800}
.hr-member-shell .resume-experience-row .resume-field-wide{grid-column:1/-1}
.hr-member-shell .resume-photo-field,.hr-member-shell .resume-file-field{display:grid;gap:8px;color:var(--ink-2);font-size:12.5px;font-weight:700}
.hr-member-shell .resume-photo-field img{display:block;width:76px;height:96px;object-fit:cover;border:1px solid var(--line);border-radius:10px}
.hr-member-shell .resume-import-box{display:grid;gap:8px;margin:0 0 16px;padding:14px 16px;border:1.5px dashed #a9cdbb;border-radius:14px;background:var(--g-50)}
.hr-member-shell .resume-import-box .resume-file-field{color:var(--g-700);font-weight:800}
.hr-member-shell .resume-import-box small{line-height:1.6}
.hr-member-shell .resume-import-box p{margin:0;color:var(--g-700)!important;font-size:13px;line-height:1.6}
.hr-member-shell .resume-completion{display:grid;gap:9px;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:linear-gradient(120deg,var(--g-50),#fff)}
.hr-member-shell .resume-completion>div{display:flex;justify-content:space-between;gap:12px;color:var(--ink-2);font-size:13px}
.hr-member-shell .resume-completion progress{width:100%;height:9px;border:0;border-radius:99px;overflow:hidden;accent-color:var(--g-600);background:var(--line-soft)}
.hr-member-shell .resume-completion progress::-webkit-progress-bar{background:var(--line-soft);border-radius:99px}
.hr-member-shell .resume-completion progress::-webkit-progress-value{background:linear-gradient(90deg,var(--g-600),var(--g-500));border-radius:99px}
.hr-member-shell .resume-completion progress::-moz-progress-bar{background:linear-gradient(90deg,var(--g-600),var(--g-500));border-radius:99px}
.hr-member-shell .orders-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:20px}
.hr-member-shell .orders-heading h2{margin:5px 0 6px;font-size:22px}
.hr-member-shell .orders-heading p{margin:0;max-width:680px;line-height:1.7}
.hr-member-shell .orders-count{flex:none;padding:8px 14px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-size:12.5px;font-weight:800}
.hr-member-shell .order-form{padding:20px;border:1px solid var(--line);border-radius:16px;background:var(--g-50)}
.hr-member-shell .order-form>button{min-height:44px;padding:10px 20px;grid-column:1/-1;justify-self:stretch}
.hr-member-shell .candidate-list p{margin:0;font-size:13.5px}
.hr-member-shell .orders-section{margin-top:30px}
.hr-member-shell .orders-section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 14px}
.hr-member-shell .orders-section-heading h3{margin:0;font-size:17px;font-weight:800;color:var(--ink)}
.hr-member-shell .orders-section-heading>span{color:var(--ink-3);font-size:12.5px;font-weight:600}
.hr-member-shell .job-order-card{overflow:hidden;margin:0 0 16px;border:1px solid var(--line);border-radius:17px;background:#fff;box-shadow:var(--shadow-sm);transition:box-shadow .18s}
.hr-member-shell .job-order-card:hover{box-shadow:var(--shadow-md)}
.hr-member-shell .job-order-header{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:16px 20px;background:linear-gradient(110deg,var(--g-100),var(--g-50));border-bottom:1px solid var(--line)}
.hr-member-shell .job-order-number{color:var(--g-600);font-size:11.5px;font-weight:800;letter-spacing:.08em}
.hr-member-shell .job-order-header h4{margin:4px 0 0;color:var(--ink);font-size:18px;font-weight:800}
.hr-member-shell .order-status{flex:none;padding:6px 13px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-size:12px;font-weight:800}
.hr-member-shell .order-status.status-open{background:var(--blue-bg);color:var(--blue)}
.hr-member-shell .order-status.status-sent{background:var(--amber-bg);color:var(--amber)}
.hr-member-shell .order-status.status-filled{background:#e9eeeb;color:#53635b}
.hr-member-shell .order-status.status-cancelled{background:var(--red-bg);color:var(--red)}
.hr-member-shell .job-order-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px 20px;border-bottom:1px solid var(--line-soft)}
.hr-member-shell .job-order-facts>div{display:grid;gap:3px}
.hr-member-shell .job-order-facts small{color:var(--ink-3);font-size:11.5px;font-weight:700}
.hr-member-shell .job-order-facts strong{color:var(--ink);font-size:14px}
.hr-member-shell .job-order-description{margin:0;padding:14px 20px;border-bottom:1px solid var(--line-soft);color:var(--ink-2)!important;line-height:1.7;white-space:pre-wrap}
.hr-member-shell .order-agency-list{display:grid;gap:10px;padding:14px}
.hr-member-shell .orders-heading-side{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
.hr-member-shell .orders-fold-actions{display:flex;gap:6px}
.hr-member-shell .orders-fold-actions button{padding:5px 11px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink-2);font-size:12px;font-weight:700;cursor:pointer}
.hr-member-shell .orders-fold-actions button:hover{background:var(--g-50)}
.hr-member-shell .job-order-header{padding:0}
/* 需求單開合鈕在 .hr-member-card 裡，要比通用的「.hr-member-card button」綠底白字更明確，否則標題會變成深綠底配綠字（對比約 1.4:1）。 */
.hr-member-shell .hr-member-card .job-order-toggle,.hr-member-shell .hr-member-card .job-order-toggle:hover:not(:disabled){display:flex;align-items:center;justify-content:space-between;gap:14px;width:100%;min-height:0;padding:16px 20px;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;line-height:inherit;text-align:left;cursor:pointer;box-shadow:none;transform:none;filter:none}
.hr-member-shell .hr-member-card .job-order-toggle:focus-visible{outline:none;box-shadow:var(--ring)}
.hr-member-shell .job-order-toggle>div{flex:1;min-width:0}
.hr-member-shell .job-order-next{display:block;margin-top:4px;color:var(--ink-3);font-size:12.5px;font-weight:600;line-height:1.5}
.hr-member-shell #worker-documents,.hr-member-shell #employer-orders{scroll-margin-top:84px}
.hr-member-shell .job-order-chevron{flex:none;color:var(--ink-3);transition:transform .18s}
.hr-member-shell .job-order-card.is-collapsed .job-order-chevron{transform:rotate(-90deg)}
.hr-member-shell .job-order-card.is-collapsed .job-order-header{border-bottom:0}
.hr-member-shell .order-fold>summary{display:flex;align-items:center;gap:8px;padding:11px 20px;border-bottom:1px solid var(--line-soft);background:#fafcfb;color:var(--ink-2);font-size:13px;font-weight:800;cursor:pointer;list-style:none}
.hr-member-shell .order-fold>summary::-webkit-details-marker{display:none}
.hr-member-shell .order-fold>summary::before{content:'';width:7px;height:7px;border-right:2px solid var(--ink-3);border-bottom:2px solid var(--ink-3);transform:rotate(-45deg);transition:transform .15s}
.hr-member-shell .order-fold[open]>summary::before{transform:rotate(45deg)}
.hr-member-shell .order-agency-card{padding:14px 16px;border:1px solid var(--line-soft);border-radius:13px;background:#fcfdfc}
.hr-member-shell .order-agency-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
.hr-member-shell .order-agency-heading>div{display:grid;gap:3px}
.hr-member-shell .order-agency-heading small,.hr-member-shell .candidate-card small{color:var(--ink-3);font-size:11.5px}
.hr-member-shell .order-agency-heading strong{color:var(--ink);font-size:14px}
.hr-member-shell .order-agency-heading>span{color:var(--ink-2);font-size:12.5px;text-align:right}
.hr-member-shell .order-routing{margin:9px 0 0;font-size:13px;line-height:1.6}
.hr-member-shell .candidate-list{display:grid;gap:8px;margin:0;padding:14px 16px 4px}
.hr-member-shell .order-agency-card .candidate-list{margin-top:12px;padding:12px 0 0;border-top:1px dashed var(--line)}
.hr-member-shell .candidate-list h5{margin:0;color:var(--ink-2);font-size:12.5px;font-weight:800}
.hr-member-shell .candidate-card{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;border:1px solid var(--line-soft);border-radius:11px;background:var(--g-50)}
.hr-member-shell .candidate-card>div:first-child{display:grid;gap:3px}
.hr-member-shell .candidate-card strong{color:var(--ink);font-size:14px}
.hr-member-shell .candidate-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
.hr-member-shell .order-awaiting{display:flex;align-items:center;gap:12px;padding:13px 15px;border:1px dashed var(--g-200);border-radius:12px;background:var(--g-50)}
.hr-member-shell .order-awaiting>span,.hr-member-shell .orders-empty>span{display:grid;place-items:center;flex:none;width:30px;height:30px;border-radius:50%;background:var(--g-100);color:var(--g-700);font-weight:800}
.hr-member-shell .order-awaiting>div{display:grid;gap:3px}
.hr-member-shell .order-awaiting strong{color:var(--ink-2);font-size:13px}
.hr-member-shell .order-awaiting small{font-size:12px}
.hr-member-shell .orders-empty{display:grid;justify-items:center;gap:8px;padding:36px 18px;border:1.5px dashed #c5d6cc;border-radius:16px;background:#fafcfb;text-align:center}
.hr-member-shell .orders-empty>span{width:46px;height:46px;font-size:24px}
.hr-member-shell .orders-empty strong{color:var(--ink-2);font-size:15px}
.hr-member-shell .orders-empty p{margin:0;max-width:360px;font-size:13px;line-height:1.7}
.hr-member-shell .worker-case{padding:14px 0}
.hr-member-shell .worker-case+.worker-case{border-top:1px solid var(--line-soft)}
.hr-member-shell .worker-case h3{margin:2px 0 14px;font-size:15px;font-weight:800;color:var(--ink)}
.hr-member-shell .worker-case>strong{color:var(--ink)}
.hr-member-shell .worker-case>p{margin:6px 0 0;font-size:13.5px;line-height:1.65}
.hr-member-shell .document-item{padding:15px 16px;margin-top:10px;border:1px solid var(--line);border-radius:14px;background:#fff;transition:border-color .16s,box-shadow .16s}
.hr-member-shell .document-item:hover{border-color:var(--g-200);box-shadow:var(--shadow-sm)}
.hr-member-shell .document-heading{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.hr-member-shell .document-heading strong{display:block;color:var(--ink);font-size:15px}
.hr-member-shell .document-heading small{display:block;margin-top:4px;color:var(--ink-3);font-size:12.5px;line-height:1.5}
.hr-member-shell .doc-status{flex:none;display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;background:#eef2ef;color:#56655d;font-size:12px;font-weight:800;white-space:nowrap}
.hr-member-shell .doc-status::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.hr-member-shell .doc-missing{background:#eef2ef;color:#56655d}
.hr-member-shell .doc-submitted{background:var(--amber-bg);color:var(--amber)}
.hr-member-shell .doc-approved{background:var(--g-100);color:var(--g-700)}
.hr-member-shell .doc-returned{background:var(--red-bg);color:var(--red)}
.hr-member-shell .doc-na{background:#f1f3f2;color:#8a958f}
.hr-member-shell .return-note{margin:10px 0 0;padding:10px 13px;border-radius:10px;background:var(--red-bg);color:var(--red)!important;font-size:13px;font-weight:600;line-height:1.6}
.hr-member-shell .document-history{display:grid;gap:6px;margin:12px 0 0}
.hr-member-shell .document-history>div{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 12px;border-radius:9px;background:#f6f9f7;color:var(--ink-2);font-size:12.5px}
.hr-member-shell .document-history>div span:first-child{margin-right:auto;font-weight:600}
.hr-member-shell .document-history a{color:var(--g-700);font-weight:800;text-decoration:none}
.hr-member-shell .document-history a:hover{text-decoration:underline}
.hr-member-shell .document-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.hr-member-shell .document-actions:empty{display:none}
.hr-member-shell .document-history details>div{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:6px;padding:9px 12px;border-radius:9px;background:#f6f9f7;color:var(--ink-2);font-size:12.5px}
.hr-member-shell .document-history details>div span:first-child{margin-right:auto;font-weight:600}
.hr-member-shell .document-history details>div a{color:var(--g-700);font-weight:800;text-decoration:none}
.hr-member-shell .document-history-older>summary{display:inline-flex;align-items:center;min-height:36px;padding:4px 2px;color:var(--g-700);font-size:12.5px;font-weight:800;cursor:pointer;list-style:none}
.hr-member-shell .document-history-older>summary::-webkit-details-marker,.hr-member-shell .upload-toggle>summary::-webkit-details-marker,.hr-member-shell .doc-group>summary::-webkit-details-marker{display:none}
.hr-member-shell .document-history-older>summary::before{content:'+';margin-right:6px}
.hr-member-shell .document-history-older[open]>summary::before{content:'−'}
.hr-member-shell .upload-toggle{margin-top:10px}
.hr-member-shell .upload-toggle>summary{display:inline-flex;align-items:center;min-height:42px;padding:8px 16px;border:1px solid var(--g-200);border-radius:11px;background:var(--g-50);color:var(--g-700);font-size:13.5px;font-weight:800;cursor:pointer;list-style:none}
.hr-member-shell .upload-toggle[open]>summary{background:var(--g-100)}
.hr-member-shell .upload-toggle .upload-row{margin-top:8px}
.hr-member-shell .upload-toggle-quiet{margin-top:2px}
.hr-member-shell .upload-toggle-quiet>summary{min-height:36px;padding:4px 2px;border:0;border-radius:0;background:none;color:var(--g-700);font-size:12.5px}
.hr-member-shell .upload-toggle-quiet[open]>summary{background:none}
.hr-member-shell .upload-toggle-quiet>summary::before{content:'+';margin-right:6px}
.hr-member-shell .upload-toggle-quiet[open]>summary::before{content:'−'}
.hr-member-shell .doc-filter-bar{display:flex;gap:8px;margin:0 -2px;padding:2px 2px 12px;overflow-x:auto;scrollbar-width:none}
.hr-member-shell .batch-approve-check{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13.5px;color:var(--g-700);font-weight:600;cursor:pointer}
.hr-member-shell .batch-approve-check input{width:20px;height:20px;flex:none}
.hr-member-shell .doc-filter-bar::-webkit-scrollbar{display:none}
.hr-member-shell button.doc-filter{flex:none;min-height:42px;padding:8px 14px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink-2);font-size:13.5px;box-shadow:none}
.hr-member-shell button.doc-filter b{min-width:20px;padding:1px 6px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-size:12px;text-align:center;font-variant-numeric:tabular-nums}
.hr-member-shell button.doc-filter:hover:not(:disabled){background:var(--g-50);border-color:var(--g-200);color:var(--g-700);transform:none;box-shadow:none;filter:none}
.hr-member-shell button.doc-filter.is-active,.hr-member-shell button.doc-filter.is-active:hover:not(:disabled){border-color:var(--g-700);background:var(--g-700);color:#fff}
.hr-member-shell button.doc-filter.is-active b{background:rgba(255,255,255,.22);color:#fff}
.hr-member-shell .order-filter-bar{margin-bottom:12px}
.hr-member-shell .doc-search{display:block;margin:0 0 12px}
.hr-member-shell .doc-search input[type=search]{width:100%;box-sizing:border-box}
.hr-member-shell .doc-worker-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;align-items:start}
.hr-member-shell button.doc-worker-tile{display:grid;grid-template-columns:minmax(0,1fr) auto auto;grid-template-areas:"name progress chevron" "badges badges badges";align-items:center;gap:8px 8px;width:100%;min-height:72px;padding:12px;border:1px solid var(--line);border-radius:14px;background:#fff;color:var(--ink);font:inherit;text-align:left;box-shadow:none}
.hr-member-shell button.doc-worker-tile:hover:not(:disabled){background:var(--g-50);border-color:var(--g-200);transform:none;box-shadow:none;filter:none}
.hr-member-shell button.doc-worker-tile.is-open,.hr-member-shell button.doc-worker-tile.is-open:hover:not(:disabled){border-color:var(--g-700);background:var(--g-50)}
.hr-member-shell .doc-worker-panel{grid-column:1/-1;border:1px solid var(--line);border-radius:16px;background:#fff;overflow:hidden}
.hr-member-shell .doc-worker-panel-title{margin:0;padding:12px 14px 0;font-size:15px;font-weight:800;color:var(--ink)}
.hr-member-shell .doc-worker-name{grid-area:name;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:800}
.hr-member-shell .doc-worker-progress{grid-area:progress;color:var(--ink-3);font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}
.hr-member-shell .doc-worker-chevron{grid-area:chevron;color:var(--ink-3);transition:transform .2s}
.hr-member-shell button.doc-worker-tile[aria-expanded=true] .doc-worker-chevron{transform:rotate(180deg)}
.hr-member-shell .doc-worker-badges{grid-area:badges;display:flex;flex-wrap:wrap;gap:6px}
.hr-member-shell .doc-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:#eef2ef;color:#56655d;font-size:12px;font-weight:800}
.hr-member-shell .doc-badge b{font-variant-numeric:tabular-nums}
.hr-member-shell .doc-badge-submitted{background:var(--amber-bg);color:var(--amber)}
.hr-member-shell .doc-badge-returned{background:var(--red-bg);color:var(--red)}
.hr-member-shell .doc-badge-done{background:var(--g-100);color:var(--g-700)}
.hr-member-shell .doc-worker-body{padding:2px 12px 14px}
.hr-member-shell .doc-group{margin-top:12px}
.hr-member-shell .doc-group>h4{display:flex;align-items:center;gap:8px;margin:0;color:var(--ink-2);font-size:13px}
.hr-member-shell .doc-group>h4 b,.hr-member-shell .doc-group>summary b{padding:1px 8px;border-radius:999px;background:var(--line-soft);font-size:12px;font-variant-numeric:tabular-nums}
.hr-member-shell .doc-group>summary{display:flex;align-items:center;gap:8px;min-height:42px;padding:6px 2px;color:var(--ink-2);font-size:13px;font-weight:800;cursor:pointer;list-style:none}
.hr-member-shell .doc-group>summary svg{margin-left:auto;transition:transform .2s}
.hr-member-shell .doc-group[open]>summary svg{transform:rotate(180deg)}
.hr-member-shell .doc-stage{margin-top:12px;border:1px solid var(--line-soft);border-radius:12px;background:#fff;overflow:hidden}
.hr-member-shell button.doc-stage-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:8px 12px;border:0;border-radius:0;background:var(--g-50);color:var(--ink-2);font:inherit;font-size:13.5px;font-weight:800;text-align:left;box-shadow:none}
.hr-member-shell button.doc-stage-toggle:hover:not(:disabled){background:var(--g-100);transform:none;box-shadow:none;filter:none}
.hr-member-shell .doc-stage-toggle .stage-badge{width:28px;height:28px;border-radius:9px;font-size:13px}
.hr-member-shell .doc-stage-done .stage-badge{background:var(--g-700);color:#fff}
.hr-member-shell .doc-stage-title{flex:1;min-width:0}
.hr-member-shell .doc-stage-count{flex:none;color:var(--ink-3);font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}
.hr-member-shell .doc-stage-chevron{flex:none;color:var(--ink-3);transition:transform .2s}
.hr-member-shell button.doc-stage-toggle[aria-expanded=true] .doc-stage-chevron{transform:rotate(180deg)}
.hr-member-shell .doc-stage-body{padding:0 10px 12px}
.hr-member-shell .doc-flat-list{display:grid;gap:10px}
.hr-member-shell .doc-flat-item{scroll-margin-top:12px}
.hr-member-shell .doc-flat-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:2px 2px 6px;color:var(--ink-2);font-size:13px}
.hr-member-shell .doc-flat-meta strong{color:var(--ink);font-size:14px;font-weight:800}
.hr-member-shell .doc-flat-meta>span{display:inline-flex;align-items:center;gap:6px}
.hr-member-shell .doc-flat-meta .stage-badge{width:24px;height:24px;border-radius:8px;font-size:12px}
/* 案件進度（管理員／仲介）：展開後的訓練中心與仲介進度區塊 */
.hr-member-shell .wf-panel{padding-bottom:14px}
.hr-member-shell .wf-case-line{margin:2px 14px 0;color:var(--ink-3);font-size:13px}
.hr-member-shell .wf-next{display:flex;gap:8px;align-items:baseline;margin:10px 14px 0;padding:8px 12px;border-radius:10px;background:var(--g-50);color:var(--ink-2);font-size:13.5px}
.hr-member-shell .wf-next b{flex:none;color:var(--g-700)}
.hr-member-shell .wf-section{margin:12px 12px 0;padding:12px;border:1px solid var(--line-soft);border-radius:12px;background:#fff}
.hr-member-shell .wf-section h4{margin:0 0 8px;font-size:14px;font-weight:800;color:var(--ink)}
.hr-member-shell .wf-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line-soft);font-size:13.5px;color:var(--ink-2)}
.hr-member-shell .wf-row:first-of-type{border-top:0}
.hr-member-shell .wf-row small{display:block;color:var(--ink-3);font-size:12px}
.hr-member-shell .wf-input{min-height:38px;max-width:190px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:#fff;font:inherit;font-size:13.5px}
.hr-member-shell .wf-save{min-height:38px;padding:4px 14px;border:1px solid var(--g-700);border-radius:8px;background:var(--g-700);color:#fff;font-size:13px;font-weight:800;box-shadow:none}
.hr-member-shell .wf-save:disabled{border-color:var(--line);background:var(--g-50);color:var(--ink-3)}
.hr-member-shell .wf-step{flex-wrap:wrap}
.hr-member-shell .wf-step>span:first-child{flex:1 1 130px;min-width:0}
.hr-member-shell .wf-ok{color:var(--g-700)}
.hr-member-shell .wf-warn{color:var(--amber)}
.hr-member-shell .wf-empty{margin:8px 0 0;color:var(--ink-3);font-size:13px}
.hr-member-shell .wf-enrollment{display:grid;gap:4px;margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--g-50)}
.hr-member-shell .wf-muted{color:var(--ink-3);font-size:12.5px}
.hr-member-shell .wf-facts{display:grid;gap:4px;margin:6px 0 0}
.hr-member-shell .wf-facts>div{display:flex;justify-content:space-between;gap:10px;font-size:13px}
.hr-member-shell .wf-facts dt{color:var(--ink-3)}
.hr-member-shell .wf-facts dd{margin:0;text-align:right;color:var(--ink-2);font-weight:700}
.hr-member-shell .wf-cert-list{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.hr-member-shell .wf-cert{padding:2px 8px;border-radius:999px;background:#eef2ef;font-size:12px;font-weight:700}
.hr-member-shell .wf-cert i{margin-left:6px;font-style:normal;color:var(--g-700)}
.hr-member-shell .doc-review-empty{margin:8px 0 0;padding:20px;border:1px dashed var(--line);border-radius:14px;text-align:center;color:var(--ink-3);font-size:14px}
.hr-member-shell .process-row,.hr-member-shell .progress-step{display:grid;grid-template-columns:minmax(140px,1.2fr) repeat(2,minmax(130px,1fr)) minmax(120px,1fr) auto;align-items:end;gap:10px;padding:13px 15px;margin-top:10px;border:1px solid var(--line-soft);border-radius:14px;background:#fcfdfc}
.hr-member-shell .process-case h3{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
.hr-member-shell .hr-member-card button.process-case-toggle,.hr-member-shell .hr-member-card button.process-case-toggle:hover:not(:disabled){display:flex;align-items:center;gap:10px;width:100%;min-height:0;padding:4px 0;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;font-weight:800;text-align:left;box-shadow:none;transform:none;filter:none}
.hr-member-shell .hr-member-card button.process-case-toggle:focus-visible{outline:none;box-shadow:var(--ring);border-radius:8px}
.hr-member-shell .process-case-title{flex:1;min-width:0;display:grid;gap:2px}
.hr-member-shell .process-case-title small{color:var(--ink-3);font-size:13px;font-weight:600}
.hr-member-shell .process-case-chevron{flex:none;color:var(--ink-3);transition:transform .18s}
.hr-member-shell .process-case.is-collapsed .process-case-chevron{transform:rotate(-90deg)}
.hr-member-shell .process-case.is-collapsed h3{margin:0}
.hr-member-shell .process-case-search{display:block;margin:0 0 12px}
.hr-member-shell .process-case-search input{width:100%;min-height:44px;padding:10px 14px;border:1px solid var(--line);border-radius:11px;font:inherit;font-size:16px}
.hr-member-shell .process-case-empty{color:var(--ink-3)}
.hr-member-shell .process-case-count{flex:none;padding:1px 9px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-size:12px;font-variant-numeric:tabular-nums}
.hr-member-shell .route-list{display:grid;gap:8px}
.hr-member-shell .route-card{border:1px solid var(--line);border-radius:14px;background:#fff;overflow:hidden}
.hr-member-shell button.route-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:8px 12px;border:0;border-radius:0;background:transparent;color:var(--ink);font:inherit;text-align:left;box-shadow:none}
.hr-member-shell button.route-toggle:hover:not(:disabled){background:var(--g-50);transform:none;box-shadow:none;filter:none}
.hr-member-shell .route-badge{flex:none;min-width:46px;padding:3px 8px;border-radius:8px;background:var(--g-100);color:var(--g-700);font-size:12px;font-weight:800;text-align:center}
.hr-member-shell .route-visa .route-badge{background:#e6eefb;color:#2c5aa0}
.hr-member-shell .route-oec .route-badge{background:var(--amber-bg);color:var(--amber)}
.hr-member-shell .route-done .route-badge{background:var(--g-700);color:#fff}
.hr-member-shell .route-heading{flex:1;min-width:0;font-size:14px;font-weight:800}
.hr-member-shell .route-count{flex:none;color:var(--ink-3);font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}
.hr-member-shell .route-chevron{flex:none;color:var(--ink-3);transition:transform .2s}
.hr-member-shell button.route-toggle[aria-expanded=true] .route-chevron{transform:rotate(180deg)}
.hr-member-shell .route-body{border-top:1px solid var(--line-soft)}
.hr-member-shell .route-summary{margin:0;padding:8px 12px;color:var(--ink-3);font-size:12.5px;line-height:1.5}
.hr-member-shell .step-compact-list{border:1px solid var(--line-soft);border-radius:12px;overflow:hidden;background:#fff}
.hr-member-shell .step-compact+.step-compact{border-top:1px solid var(--line-soft)}
.hr-member-shell .step-compact-head{display:flex;align-items:center}
.hr-member-shell .step-compact-head .step-compact-toggle{flex:1 1 auto;min-width:0}
.hr-member-shell .step-batch-check{flex:none;width:20px;height:20px;margin-left:12px;cursor:pointer}
.hr-member-shell .step-batch-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-bottom:12px;padding:10px 12px;border:1px solid var(--g-200);border-radius:12px;background:var(--g-50);font-size:13.5px}
.hr-member-shell .step-batch-bar label{display:flex;align-items:center;gap:6px;font-weight:700;color:var(--ink-2)}
.hr-member-shell .step-batch-bar input[type=date]{min-height:40px;padding:6px 10px}
.hr-member-shell .step-batch-bar button{min-height:40px;padding:6px 14px}
.hr-member-shell .step-auto-note{grid-column:1/-1;margin:0;color:var(--ink-3);font-size:12px}
.hr-member-shell .step-auto-note span{padding:2px 8px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-weight:800}
.hr-member-shell button.step-compact-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:6px 12px;border:0;border-radius:0;background:transparent;color:var(--ink);font:inherit;font-size:13.5px;font-weight:700;text-align:left;box-shadow:none}
.hr-member-shell button.step-compact-toggle:hover:not(:disabled){background:var(--g-50);transform:none;box-shadow:none;filter:none}
.hr-member-shell .step-compact-name{flex:1 1 auto;min-width:0}
.hr-member-shell .step-compact-name small{color:var(--ink-3);font-weight:600}
.hr-member-shell .step-compact-note{flex:0 1 220px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-3);font-size:12px;font-weight:500}
.hr-member-shell .step-compact-toggle time{flex:none;color:var(--ink-3);font-size:12px;font-variant-numeric:tabular-nums}
.hr-member-shell .step-compact-toggle .doc-status{padding:3px 9px;font-size:11.5px}
.hr-member-shell .step-compact-chevron{flex:none;color:var(--ink-3);transition:transform .2s}
.hr-member-shell button.step-compact-toggle[aria-expanded=true] .step-compact-chevron{transform:rotate(180deg)}
.hr-member-shell .step-compact-form{display:grid;grid-template-columns:repeat(2,minmax(130px,1fr)) minmax(120px,1.4fr) auto;align-items:end;gap:8px;padding:4px 12px 12px;background:var(--g-50)}
.hr-member-shell .step-compact-form>*{min-width:0}
.hr-member-shell .step-compact-form label{display:grid;gap:4px;color:var(--ink-3);font-size:12px;font-weight:700}
.hr-member-shell .step-compact-form input{min-height:36px;padding:6px 10px;font-size:13px}
.hr-member-shell .step-compact-form button{min-height:36px;padding:6px 14px}
.hr-member-shell .process-row strong,.hr-member-shell .progress-step strong{align-self:center;color:var(--ink);font-size:14px}
.hr-member-shell .process-row label,.hr-member-shell .progress-step label{font-size:12px;font-weight:700}
.hr-member-shell .process-row button,.hr-member-shell .progress-step button{min-height:42px;padding:9px 16px}
.hr-member-shell .progress-document-list{display:grid;gap:8px;padding:0;margin:0;list-style:none}
.hr-member-shell .progress-document-list li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px;margin:0;border:1px solid var(--line-soft);border-radius:11px;background:#fcfdfc;color:var(--ink-2);font-weight:600}
.hr-member-shell .progress-modal-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:16px;background:rgba(9,28,20,.52);backdrop-filter:blur(6px);animation:hr-portal-fade .2s ease both}
.hr-member-shell .progress-modal{display:flex;flex-direction:column;width:min(920px,100%);max-height:min(90vh,920px);overflow:hidden;background:#fff;border:1px solid rgba(255,255,255,.8);border-radius:24px;box-shadow:0 30px 90px rgba(5,25,17,.32);animation:hr-portal-rise .28s cubic-bezier(.2,.8,.2,1) both}
.hr-member-shell .delete-worker-modal,.hr-member-shell .review-document-modal{width:min(520px,100%)}
.hr-member-shell .progress-modal-header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:20px 26px;border-bottom:1px solid var(--line-soft);background:linear-gradient(110deg,var(--g-50),#fff)}
.hr-member-shell .progress-modal-header span{color:var(--g-600);font-size:11.5px;font-weight:800;letter-spacing:.14em}
.hr-member-shell .progress-modal-header h2{margin:5px 0 0;color:var(--ink);font-size:20px;font-weight:800;line-height:1.35}
.hr-member-shell .progress-modal-body{overflow:auto;padding:22px 26px}
.hr-member-shell .worker-edit-form{padding:22px 26px 26px;overflow:auto;align-content:start}
.hr-member-shell .worker-edit-actions,.hr-member-shell .profile-modal-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;grid-column:1/-1;flex-wrap:wrap}
.hr-member-shell .worker-edit-actions{position:sticky;bottom:-26px;margin:0 -26px -26px;padding:14px 26px;border-top:1px solid var(--line-soft);background:rgba(255,255,255,.94);backdrop-filter:blur(8px)}
.hr-member-shell .progress-modal-body .worker-edit-actions{position:static;margin:16px 0 0;padding:0;border:0;background:none;backdrop-filter:none}
.hr-member-shell .delete-worker-error{margin:0 0 14px;color:var(--red)!important;font-weight:700;line-height:1.7}
.hr-member-shell .decision-facts{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:0 0 14px}
.hr-member-shell .decision-facts dt{color:var(--ink-3);font-size:13px;font-weight:700}
.hr-member-shell .decision-facts dd{margin:0;color:var(--ink);font-weight:700;overflow-wrap:anywhere}
.hr-member-shell .decision-note{margin:0;color:var(--ink-2);line-height:1.7}
.hr-member-shell .progress-modal-case{margin-top:20px;padding-top:16px;border-top:1px solid var(--line-soft)}
.hr-member-shell .progress-modal-case h3{margin:0 0 14px;color:var(--ink);font-size:16px;font-weight:800}
.hr-member-shell .progress-modal-case h4{display:flex;align-items:center;gap:9px;margin:20px 0 10px;color:var(--g-700);font-size:14px;font-weight:800}
.hr-member-shell .progress-modal-case h4::before{content:'';width:4px;height:14px;border-radius:4px;background:linear-gradient(var(--g-500),var(--g-700))}
.hr-member-shell .profile-notes{margin-top:18px;padding:14px 16px;border:1px solid var(--line-soft);border-radius:13px;background:var(--g-50)}
.hr-member-shell .profile-notes strong{color:var(--g-700)}
.hr-member-shell .profile-notes p{margin:6px 0 0;white-space:pre-wrap;color:var(--ink-2)!important}
.hr-member-shell .return-document-form{display:grid;gap:12px}
.hr-member-shell .return-document-form>p{margin:0;color:var(--ink-2);line-height:1.7}
.hr-member-shell.hr-member-registration .application-header{background:rgba(255,255,255,.88);color:var(--ink);box-shadow:var(--shadow-sm)}
.hr-member-shell.hr-member-registration .application-header::after{display:none}
.hr-member-shell.hr-member-registration .application-header span{color:var(--g-700)}
.hr-member-shell.hr-member-registration .application-header h1{color:var(--ink)}
.hr-member-shell.hr-member-registration .application-header p{color:var(--ink-3)}
.hr-member-shell.hr-member-registration .application-header button{background:var(--g-100);color:var(--g-700);border-color:transparent}
.hr-member-shell.hr-member-registration .application-header button:hover{background:var(--g-200);transform:none}
.hr-member-shell .hr-member-pending h2::before{display:none}
.hr-member-shell .hr-member-card .application-form-hero>p{color:#e3f2e9}
@media(max-width:900px){.hr-member-shell .resume-fields{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){.hr-member-shell{padding:12px}
.hr-member-shell .hr-member-header{padding:18px;border-radius:18px;align-items:flex-start}
.hr-member-shell .hr-member-header .hr-member-avatar{width:44px;height:44px;font-size:18px;border-radius:13px}
.hr-member-shell .hr-member-header button{padding:9px 12px}
.hr-member-shell .hr-member-header-actions button[data-tour="language"]{padding:9px 12px!important}
.hr-member-shell .workspace-tabs{top:6px;margin-bottom:14px;padding:5px;border-radius:15px}
.hr-member-shell .workspace-tabs button{min-height:42px;padding:8px 14px}
.hr-member-shell .hr-member-card{padding:16px;border-radius:16px}
.hr-member-shell .workspace-basic-fields,.hr-member-shell .worker-form,.hr-member-shell .worker-detail,.hr-member-shell .upload-row,.hr-member-shell .process-row,.hr-member-shell .progress-step,.hr-member-shell .resume-form-grid,.hr-member-shell .resume-experience-row{grid-template-columns:minmax(0,1fr)}
.hr-member-shell .resume-form-grid .resume-field-wide,.hr-member-shell .resume-experience-row .resume-field-wide{grid-column:auto}
.hr-member-shell .resume-fields{grid-template-columns:repeat(2,minmax(0,1fr))}
.hr-member-shell .card-title,.hr-member-shell .orders-heading,.hr-member-shell .resume-profile-header,.hr-member-shell .member-home-heading{flex-direction:column;align-items:flex-start}
.hr-member-shell .resume-profile-header>div:last-child{justify-content:flex-start}
.hr-member-shell .member-home-case-list>article,.hr-member-shell .candidate-card,.hr-member-shell .order-agency-heading{align-items:flex-start;flex-direction:column}
.hr-member-shell .member-home-case-list button{width:100%}
.hr-member-shell .order-agency-heading>span{text-align:left}
.hr-member-shell .candidate-actions{justify-content:flex-start}
.hr-member-shell .job-order-facts{grid-template-columns:1fr;gap:8px}
.hr-member-shell .order-form{padding:14px}
.hr-member-shell .optional-fields-body{grid-template-columns:1fr}
.hr-member-shell .process-row strong,.hr-member-shell .progress-step strong{padding-top:6px}
.hr-member-shell .step-compact-note,.hr-member-shell .step-compact-toggle time{display:none}
.hr-member-shell .step-compact-form{grid-template-columns:repeat(2,minmax(0,1fr))}
.hr-member-shell .step-compact-form .step-compact-note-input,.hr-member-shell .step-compact-form button{grid-column:1/-1}
.hr-member-shell .progress-modal-backdrop{padding:0;align-items:end}
.hr-member-shell .progress-modal{width:100%;max-height:93vh;border-radius:22px 22px 0 0}
.hr-member-shell .progress-modal-header,.hr-member-shell .progress-modal-body{padding-left:18px;padding-right:18px}
.hr-member-shell .worker-edit-form{padding:18px}
.hr-member-shell .worker-edit-actions{bottom:-18px;margin:0 -18px -18px;padding:12px 18px}
.hr-member-shell label.resume-language-level{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.hr-member-shell .hr-member-header,.hr-member-shell .hr-member-card,.hr-member-shell .progress-modal,.hr-member-shell .progress-modal-backdrop{animation:none}
.hr-member-shell .hr-member-card button,.hr-member-shell .workspace-tabs button,.hr-member-shell .member-home-metrics article{transition:none}}
@media(max-width:420px){.hr-member-shell .workspace-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}
.hr-member-shell .workspace-tabs button{padding:8px 6px}}
/* ===== 工作者階段文件 ===== */
.hr-member-shell .stage-overall{display:grid;gap:8px;margin:0 0 16px;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:linear-gradient(120deg,var(--g-50),#fff)}
.hr-member-shell .stage-overall>div{display:flex;justify-content:space-between;gap:12px;color:var(--ink-2);font-size:13px}
.hr-member-shell .stage-overall strong{font-weight:800;color:var(--ink)}
.hr-member-shell .stage-overall span{font-weight:800;color:var(--g-700);font-variant-numeric:tabular-nums}
.hr-member-shell .stage-overall progress{width:100%;height:9px;border:0;border-radius:99px;overflow:hidden;background:var(--line-soft);accent-color:var(--g-600)}
.hr-member-shell .stage-overall progress::-webkit-progress-bar{background:var(--line-soft);border-radius:99px}
.hr-member-shell .stage-overall progress::-webkit-progress-value{background:linear-gradient(90deg,var(--g-600),var(--g-500));border-radius:99px}
.hr-member-shell .stage-overall progress::-moz-progress-bar{background:linear-gradient(90deg,var(--g-600),var(--g-500));border-radius:99px}
.hr-member-shell .stage-list{display:grid;gap:12px}
.hr-member-shell .stage-card{border:1px solid var(--line);border-radius:16px;background:#fff;overflow:hidden;transition:border-color .16s,box-shadow .16s}
.hr-member-shell .stage-card.stage-current{border-color:#9fd3b9;box-shadow:0 0 0 3px rgba(31,131,102,.1)}
.hr-member-shell button.stage-toggle{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:14px 16px;border:0;border-radius:0;background:transparent;color:var(--ink);font:inherit;text-align:left;box-shadow:none}
.hr-member-shell button.stage-toggle:hover:not(:disabled){background:var(--g-50);transform:none;box-shadow:none;filter:none}
.hr-member-shell .stage-badge{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:11px;background:var(--g-100);color:var(--g-700);font-size:15px;font-weight:800}
.hr-member-shell .stage-current .stage-badge{background:linear-gradient(135deg,var(--g-700),var(--g-500));color:#fff}
.hr-member-shell .stage-done .stage-badge{background:var(--g-700);color:#fff}
.hr-member-shell .stage-heading{display:grid;gap:2px;flex:1;min-width:0}
.hr-member-shell .stage-heading strong{font-size:15px;font-weight:800;color:var(--ink)}
.hr-member-shell .stage-heading small{color:var(--ink-3);font-size:12px;font-weight:500;line-height:1.5}
.hr-member-shell .stage-current-tag{flex:none;padding:4px 10px;border-radius:999px;background:var(--g-100);color:var(--g-700);font-size:12px;font-weight:800}
.hr-member-shell .stage-count{flex:none;color:var(--ink-3);font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}
.hr-member-shell .stage-chevron{flex:none;color:var(--ink-3);transition:transform .2s}
.hr-member-shell button.stage-toggle[aria-expanded=true] .stage-chevron{transform:rotate(180deg)}
.hr-member-shell .stage-body{padding:4px 16px 18px;border-top:1px solid var(--line-soft)}
.hr-member-shell .stage-summary{margin:12px 0 0;color:var(--ink-3);font-size:13.5px;line-height:1.65}
.hr-member-shell .stage-section{margin-top:16px}
.hr-member-shell .stage-section>h4{display:flex;align-items:center;gap:8px;margin:0 0 4px;color:var(--g-700);font-size:13px;font-weight:800;letter-spacing:.04em}
.hr-member-shell .stage-section>h4::before{content:'';width:4px;height:13px;border-radius:4px;background:linear-gradient(var(--g-500),var(--g-700))}
.hr-member-shell .stage-step{display:flex;align-items:center;gap:12px;padding:11px 14px;margin-top:8px;border:1px solid var(--line-soft);border-radius:12px;background:#fcfdfc}
.hr-member-shell .stage-step>div{display:grid;gap:2px;flex:1;min-width:0}
.hr-member-shell .stage-step strong{color:var(--ink);font-size:14px}
.hr-member-shell .stage-step small{color:var(--ink-3);font-size:12px}
.hr-member-shell .stage-step time,.hr-member-shell .stage-ack-done time{color:var(--ink-3);font-size:12px;font-variant-numeric:tabular-nums}
.hr-member-shell .stage-ack{display:grid;gap:10px;padding:13px 14px;margin-top:8px;border:1px solid var(--line);border-radius:13px;background:#fff}
.hr-member-shell .stage-ack.is-confirmed{border-color:#bfe3d0;background:var(--g-50)}
.hr-member-shell .stage-ack>p{margin:0;color:var(--ink-2)!important;font-size:13.5px;line-height:1.7}
.hr-member-shell .stage-ack>button{justify-self:start}
.hr-member-shell .stage-ack-done{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.hr-member-shell .stage-ack-check{display:inline-flex;align-items:center;gap:6px;color:var(--g-700);font-size:13px;font-weight:800}
.hr-member-shell .stage-tips{display:grid;gap:8px;margin:8px 0 0;padding:0;list-style:none}
.hr-member-shell .stage-tips li{display:flex;align-items:flex-start;gap:8px;padding:10px 13px;margin:0;border:1px solid #f1deb0;border-radius:11px;background:var(--amber-bg);color:#6b4a0c;font-size:13px;line-height:1.65}
.hr-member-shell .stage-tips li>span:first-child{flex:1}
.hr-member-shell .stage-info{display:grid;gap:3px;padding:12px 14px;margin-top:8px;border:1px solid var(--line-soft);border-radius:12px;background:#fcfdfc}
.hr-member-shell .stage-info strong{color:var(--ink);font-size:13.5px}
.hr-member-shell .stage-info p{margin:0;color:var(--ink-2)!important;font-size:13.5px;line-height:1.7}
.hr-member-shell .stage-empty{margin:14px 0 0;color:var(--ink-3);font-size:13px}
.hr-member-shell .stage-footnotes{margin-top:22px;padding-top:16px;border-top:1px solid var(--line-soft)}
.hr-member-shell .stage-footnotes h3{margin:14px 0 6px;font-size:14px;font-weight:800}
.hr-member-shell .stage-notice{margin:0;font-size:12.5px;line-height:1.75}
.hr-member-shell .document-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-top:10px;color:var(--ink-2);font-size:12.5px}
.hr-member-shell .document-meta em{margin-right:6px;color:var(--ink-3);font-style:normal;font-weight:700}
.hr-member-shell .document-meta p{flex-basis:100%;margin:2px 0 0;color:var(--ink-3)!important;font-size:12.5px}
.hr-member-shell .upload-hint{flex-basis:100%;color:#5c6f66;font-size:12.5px}
.hr-member-shell .guide-tag{flex:none;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em}
.hr-member-shell .tag-estimate{background:var(--amber-bg);color:var(--amber)}
.hr-member-shell .tag-verified{background:var(--g-100);color:var(--g-700)}
@media(max-width:700px){
.hr-member-shell .stage-body{padding:4px 12px 16px}
/* 中文標籤短，五顆一排剛好；菲律賓語、英文標籤長（例如 Naghihintay ng review），排不下時換到第二排，不再疊在隔壁按鈕上。 */
.hr-member-shell .doc-filter-bar{overflow:visible;flex-wrap:wrap;gap:6px}
.hr-member-shell button.doc-filter{flex:1 1 auto;flex-wrap:wrap;min-width:0;justify-content:center;gap:2px 4px;padding:8px 8px;font-size:12.5px}
.hr-member-shell button.doc-filter span{white-space:nowrap}
.hr-member-shell button.doc-filter b{min-width:0;padding:1px 5px;font-size:11px}
.hr-member-shell .order-filter-bar{overflow-x:auto;flex-wrap:nowrap;gap:6px}
.hr-member-shell .order-filter-bar button.doc-filter{flex:none;flex-wrap:nowrap;padding:8px 12px;font-size:13px}
.hr-member-shell .doc-worker-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.hr-member-shell .doc-worker-body{padding:0 10px 12px}
.hr-member-shell .doc-worker-body .document-item{padding:12px;margin-top:8px;border-radius:12px}
.hr-member-shell .document-item .document-heading strong{font-size:14px}
.hr-member-shell .document-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}
.hr-member-shell .document-actions .table-action{min-height:42px}
.hr-member-shell button.stage-toggle{padding:12px;gap:10px}
.hr-member-shell .stage-current-tag{display:none}
.hr-member-shell .stage-step{flex-wrap:wrap}
}
    `}</style>;
}
