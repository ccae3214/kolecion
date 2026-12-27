"use client";

import { useEffect, useRef, useState } from 'react';
import { Briefcase, ChevronDown, ChevronLeft, Download, MessageCircle, Paperclip, Phone, RefreshCw, Search, Send, Users, Video, X } from 'lucide-react';
import styles from './HrChat.module.css';
import { useLanguage } from '@/context/LanguageContext';
import { translateHrText } from '@/lib/hr-translations';
import { translateChatSystemMessage } from '@/lib/hr-translations-chat';
import { readJson } from '@/lib/hr-read-json';
import { localeFor, mapLeaves, tlText } from '@/lib/language';
import HrChatAssistant, { AssistantRoomButton } from '@/components/HrChatAssistant';
import HrEmojiPicker, { pickInto } from '@/components/HrEmojiPicker';
import HrFilePicker from '@/components/HrFilePicker';
import { chatRoomFromUrl, stripChatLinkParams } from '@/lib/hr-chat-link';
import { caseStageLabel } from '@/lib/hr-case-stage-labels';
import { isCoarsePointer, readChatDrafts, shouldSendChatOnEnter, sortChatRooms, writeChatDrafts } from '@/lib/hr-chat-ui';
import { mergeChatMessages } from '@/lib/hr-chat-history';
import { postJsonIdempotent, pendingClientMsgId, clearPendingClientMsgId } from '@/lib/hr-idempotency-client';

const EMPTY_THREAD={messages:[],members:[]};

export default function HrChat() {
  const {lang}=useLanguage();
  const localizeError=error=>lang!=='zh'?translateHrText(error.en||translateHrText(error.message,'en'),lang):error.message;
  // 系統訊息（指派／挑選）由伺服器以中文存入，英文介面在顯示時翻譯；使用者自己輸入的訊息不會被改動。
  const localizeMessage=body=>translateChatSystemMessage(body,lang,text=>translateHrText(text,'en'));
  const [rooms,setRooms]=useState([]);
  const [selectedRoomId,setSelectedRoomId]=useState(null);
  const [thread,setThread]=useState(null);
  const {messages,members}=thread?.roomId===selectedRoomId?thread:EMPTY_THREAD;
  const [showMembers,setShowMembers]=useState(false);
  // 案件上下文（第二輪第 15 項）：只有案件房有入口；點標題或「案件資訊」在房內展開進度與文件狀態，不離開對話。
  // 資料點開時才向聊天 API 查（伺服器沿用房間權限把關），不進訊息輪詢；casePanel 記 roomId，切房不會看到上一間的資料。
  const [showCase,setShowCase]=useState(false);
  const [casePanel,setCasePanel]=useState(null);
  // 好友：在群組裡單獨聊天過的人會自動加入；系統管理員彼此也在名單裡。
  const [friends,setFriends]=useState([]);
  const [canSearchMembers,setCanSearchMembers]=useState(false);
  const [memberHits,setMemberHits]=useState({term:'',rows:[]});
  const [showFriends,setShowFriends]=useState(false);
  // 手機版：先看聊天室清單，點進去才開啟對話（桌機版兩欄並排，不受影響）。
  const [mobileChat,setMobileChat]=useState(false);
  // 手機版進入對話後上方標題（含「通知」開關）會收起，所以對話框標題列要有自己的開關；電腦版標題一直看得到，不需要。
  // 小幫手是聊天室清單最上面的一個「人」：選取它時右邊顯示小幫手對話（紀錄留在這裡，切換聊天室不會消失）。
  const [assistantOpen,setAssistantOpen]=useState(false);
  const [assistantLog,setAssistantLog]=useState([]);
  // 從網址／通知／私訊打開某個聊天室時，離開小幫手。
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與選取的聊天室同步
  useEffect(()=>{setAssistantOpen(false);setShowCase(false);setCallPicker(null);setMessageSearch({open:false,term:'',results:null,roomId:null,busy:false});},[selectedRoomId]);
  useEffect(()=>{selectedRoomRef.current=selectedRoomId;},[selectedRoomId]);
  useEffect(()=>{mobileChatRef.current=mobileChat;},[mobileChat]);
  // 從背景切回來時，正在看的房間立刻標已讀（背景期間到的訊息不用再點一次房間）。
  useEffect(()=>{
    const onVisible=()=>{const roomId=selectedRoomRef.current;if(roomId&&chatVisible())void markRoomRead(roomId);};
    document.addEventListener('visibilitychange',onVisible);
    return()=>document.removeEventListener('visibilitychange',onVisible);
  },[]);
  // 分房草稿（第三輪第 4 項）：每間房各自保留，切房不帶走、回來還在；
  // 存 sessionStorage，重新整理保留、關分頁清除。draft 是目前房間的那一份。
  const [drafts,setDrafts]=useState({});
  // 掛載後才讀 sessionStorage，避免伺服器／瀏覽器第一次畫面不一致。
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載後與 sessionStorage 同步
  useEffect(()=>{setDrafts(current=>({...readChatDrafts(),...current}));},[]);
  const draft=selectedRoomId!=null?(drafts[selectedRoomId]||''):'';
  const setDraft=value=>{if(selectedRoomId==null)return;setDrafts(current=>{const next={...current};if(value)next[selectedRoomId]=value;else delete next[selectedRoomId];writeChatDrafts(next);return next;});};
  const [roomQuery,setRoomQuery]=useState('');
  // 附件／歷史分頁／房內搜尋／通話選對象（第四輪第 15 項）
  const [uploading,setUploading]=useState(false);
  const [loadingOlder,setLoadingOlder]=useState(false);
  const [messageSearch,setMessageSearch]=useState({open:false,term:'',results:null,roomId:null,busy:false});
  const [callPicker,setCallPicker]=useState(null); // {video, ids:{memberId:true}}
  const draftRef=useRef(null);
  const [loading,setLoading]=useState(true);
  const [sending,setSending]=useState(false);
  const [error,setError]=useState('');
  const messageListRef=useRef(null);
  const followLatestRef=useRef(true);
  const pendingRoomRef=useRef(null);
  const threadLoaderRef=useRef(null);
  // 正在看的房間標已讀（第四輪第 4 項）：記住每間房已標到的最後訊息 id，
  // 輪詢載到新訊息且頁面可見、聊天分頁開著時自動標已讀，不重複打 API。
  const readMarkedRef=useRef({});
  const selectedRoomRef=useRef(null);
  const mobileChatRef=useRef(false);

  async function loadRooms() {
    const response=await fetch('/api/hr/chat',{cache:'no-store'}),body=await readJson(response);
    if(!response.ok)throw new Error(body.error||'無法載入聊天室');
    setError('');
    // 正在看的那間房未讀維持 0：伺服器已讀標記與清單輪詢有競態，
    // 不讓徽章在使用者眼前跳回來（新訊息由 loadMessages 標已讀）。
    setRooms((body.rooms||[]).map(room=>room.id===selectedRoomRef.current&&chatVisible()?{...room,unreadCount:0}:room));
    void loadFriends();
    const pending=pendingRoomRef.current;
    setSelectedRoomId(current=>pending&&body.rooms.some(room=>room.id===pending)?pending:(current&&body.rooms.some(room=>room.id===current)?current:(body.rooms[0]?.id||null)));
    if(pending&&body.rooms.some(room=>room.id===pending)){pendingRoomRef.current=null;void markRoomRead(pending);}
  }
  async function loadFriends() {
    try {
      const response=await fetch('/api/hr/chat?friends=1',{cache:'no-store'}),body=await readJson(response);
      if(response.ok){setFriends(body.friends||[]);setCanSearchMembers(!!body.canSearchMembers);}
    } catch {}
  }
  const latestIdRef=useRef({});
  async function loadMessages(roomId, signal) {
    const afterId=latestIdRef.current[roomId]||0;
    const response=await fetch(`/api/hr/chat?roomId=${roomId}${afterId?`&afterId=${afterId}`:''}`,{cache:'no-store',signal}),body=await readJson(response);
    if(signal.aborted)return;
    if(!response.ok)throw new Error(body.error||'無法載入訊息');
    setError('');
    // 輪詢只帶最新一頁：與已翻出的舊訊息合併，歷史不會被洗掉；hasMore/oldestId 保留已翻到的位置。
    setThread(current=>{
      const sameRoom=current?.roomId===roomId;
      const merged=sameRoom?mergeChatMessages(current.messages,body.messages||[]):(body.messages||[]);
      const keptOlder=sameRoom&&current.oldestId!=null&&body.oldestId!=null&&current.oldestId<body.oldestId;
      return {roomId,messages:merged,members:body.members||[],
        hasMore:sameRoom&&afterId?current.hasMore:(keptOlder?current.hasMore:!!body.hasMore),
        oldestId:sameRoom&&afterId?current.oldestId:(keptOlder?current.oldestId:(body.oldestId??null))};
    });
    setRooms(current=>current.map(room=>room.id===roomId?{...room,lastMessage:body.room?.lastMessage||room.lastMessage,lastMessageAt:body.room?.lastMessageAt||room.lastMessageAt}:room));
    // 正在看這間房（聊天分頁開著、頁面可見）且有新訊息 → 標已讀。
    const latestId=Math.max(afterId,...(body.messages||[]).map(message=>Number(message.id)||0));
    if(latestId)latestIdRef.current[roomId]=latestId;
    if(roomId===selectedRoomRef.current&&chatVisible()&&latestId>(readMarkedRef.current[roomId]||0)){
      readMarkedRef.current[roomId]=latestId;
      void markRoomRead(roomId);
    }
  }

  // 聊天區是否真的在畫面上：分頁切走時 section 是 hidden，頁面切到背景也算沒在看。
  function chatVisible(){
    if(typeof document==='undefined'||document.visibilityState!=='visible')return false;
    const section=document.getElementById('hr-chat-section');
    if(!section||section.closest('[hidden]'))return false;
    // 手機版停在聊天室清單（還沒點進對話）不算正在看，不能標已讀。
    if(window.matchMedia?.('(max-width: 700px)').matches&&!mobileChatRef.current)return false;
    return true;
  }

  async function markRoomRead(roomId) {
    try {
      const response=await fetch('/api/hr/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'read',roomId})});
      if(!response.ok)return;
      setRooms(current=>current.map(room=>room.id===roomId?{...room,unreadCount:0}:room));
    } catch {}
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- 依賴項為刻意設計，避免多餘的重新執行
  useEffect(()=>{let active=true;(async()=>{try{await loadRooms();}catch(err){if(active)setError(localizeError(err));}finally{if(active)setLoading(false);}})();const timer=setInterval(()=>{if(document.visibilityState!=='visible')return;loadRooms().catch(err=>{if(active)setError(localizeError(err));});},30000);return()=>{active=false;clearInterval(timer);};},[lang]);
  // 從來電通知（LINE／推播）的連結進來：/hr?chatRoom=<id> 直接打開該聊天室，打開後把網址參數拿掉
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(()=>{const roomId=chatRoomFromUrl(window.location.href);const cleaned=stripChatLinkParams(window.location.href);if(cleaned)window.history.replaceState(window.history.state,'',cleaned);if(!roomId)return;pendingRoomRef.current=roomId;setSelectedRoomId(roomId);setMobileChat(true);void markRoomRead(roomId);window.requestAnimationFrame(()=>document.getElementById('hr-chat-section')?.scrollIntoView({block:'start'}));},[]);
  useEffect(()=>{const openRoom=event=>{const roomId=Number(event.detail?.roomId);if(!Number.isSafeInteger(roomId)||roomId<1)return;pendingRoomRef.current=roomId;setSelectedRoomId(roomId);setMobileChat(true);void markRoomRead(roomId);};window.addEventListener('hr:open-chat-room',openRoom);return()=>window.removeEventListener('hr:open-chat-room',openRoom);},[]);
  useEffect(()=>{
    if(!selectedRoomId)return;
    let controller;
    // 同一聊天室只採用最後一次更新；切換聊天室時取消上一個聊天室的讀取。
    const refresh=async()=>{
      controller?.abort();
      const request=controller=new AbortController();
      try{await loadMessages(selectedRoomId,request.signal);}
      catch(err){if(!request.signal.aborted)setError(localizeError(err));}
      finally{if(controller===request)controller=undefined;}
    };
    threadLoaderRef.current={roomId:selectedRoomId,refresh};
    void refresh();
    const timer=setInterval(()=>{if(document.visibilityState!=='visible')return;if(!controller)void refresh();},8000);
    return()=>{threadLoaderRef.current=null;controller?.abort();clearInterval(timer);};
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 依賴項為刻意設計，避免多餘的重新執行
  },[selectedRoomId,lang]);
  useEffect(()=>{followLatestRef.current=true;},[selectedRoomId,mobileChat]);
  useEffect(()=>{const panel=messageListRef.current;if(panel&&followLatestRef.current)panel.scrollTop=panel.scrollHeight;},[messages,selectedRoomId,mobileChat]);
  // 手機打開聊天室時，把整個對話框捲進畫面：輸入框停在底部選單上方，不必再自己往下捲。
  // 不用 scrollIntoView：外層 .layout 是 overflow:hidden，scrollIntoView 會捲動它的內部，反而把對話框標題推出框外。
  const conversationRef=useRef(null);
  useEffect(()=>{if(!mobileChat||!window.matchMedia?.('(max-width: 700px)').matches)return;const frame=requestAnimationFrame(()=>{const panel=conversationRef.current;if(!panel)return;const rect=panel.getBoundingClientRect();const nav=document.querySelector('nav.workspace-tabs');const navTop=nav?nav.getBoundingClientRect().top:window.innerHeight;const headerBottom=document.querySelector('.hr-member-header')?.getBoundingClientRect().bottom||0;const fitsBetween=rect.height<=navTop-headerBottom-16;const delta=fitsBetween?rect.bottom-(navTop-8):rect.top-(headerBottom+8);if(Math.abs(delta)>2)window.scrollTo({top:Math.max(0,window.scrollY+delta)});});return()=>cancelAnimationFrame(frame);},[mobileChat,selectedRoomId]);

  async function send(event){
    event.preventDefault();const message=draft.trim();if(!message||!selectedRoomId||sending)return;
    setSending(true);setError('');
    try{const response=await postJsonIdempotent('/api/hr/chat',{roomId:selectedRoomId,message,clientMsgId:pendingClientMsgId(`chat:${selectedRoomId}:${message}`)});const body=await readJson(response);if(!response.ok)throw new Error(body.error||'訊息送出失敗');clearPendingClientMsgId(`chat:${selectedRoomId}:${message}`);setDraft('');const loader=threadLoaderRef.current;if(loader?.roomId===selectedRoomId)await loader.refresh();}
    catch(err){setError(localizeError(err));}finally{setSending(false);}
  }

  async function uploadAttachment(file){
    if(!file||!selectedRoomId||uploading)return;
    setUploading(true);setError('');
    try{
      const form=new FormData();
      form.append('roomId',String(selectedRoomId));
      form.append('clientMsgId',pendingClientMsgId(`chat-attachment:${selectedRoomId}:${file.name}:${file.size}:${file.lastModified}`));
      form.append('file',file);
      if(draft.trim())form.append('message',draft.trim());
      const response=await fetch('/api/hr/chat/attachment',{method:'POST',body:form});
      const body=await readJson(response);
      if(!response.ok){const failure=new Error(body.error||'附件送出失敗');failure.en=body.en;throw failure;}
      clearPendingClientMsgId(`chat-attachment:${selectedRoomId}:${file.name}:${file.size}:${file.lastModified}`);
      setDraft('');
      const loader=threadLoaderRef.current;
      if(loader?.roomId===selectedRoomId)await loader.refresh();
    }catch(err){setError(localizeError(err));}
    finally{setUploading(false);}
  }

  async function loadOlder(){
    if(!selectedRoomId||loadingOlder||!thread?.hasMore||thread.oldestId==null)return;
    const roomId=selectedRoomId;
    setLoadingOlder(true);
    try{
      const response=await fetch(`/api/hr/chat?roomId=${roomId}&beforeId=${thread.oldestId}`,{cache:'no-store'}),body=await readJson(response);
      if(!response.ok)throw new Error(body.error||'無法載入更早的訊息');
      followLatestRef.current=false;
      setThread(current=>current?.roomId===roomId
        ? {...current,messages:mergeChatMessages(body.messages||[],current.messages),hasMore:!!body.hasMore,oldestId:body.oldestId??current.oldestId}
        : current);
    }catch(err){setError(localizeError(err));}
    finally{setLoadingOlder(false);}
  }

  async function searchMessages(event){
    event?.preventDefault();
    const term=messageSearch.term.trim();
    if(!selectedRoomId||!term||messageSearch.busy)return;
    const roomId=selectedRoomId;
    setMessageSearch(current=>({...current,busy:true,roomId}));
    try{
      const response=await fetch(`/api/hr/chat?roomId=${roomId}&q=${encodeURIComponent(term)}`,{cache:'no-store'}),body=await readJson(response);
      if(!response.ok)throw new Error(body.error||'搜尋失敗');
      setMessageSearch(current=>current.roomId===roomId?{...current,busy:false,results:body.messages||[]}:current);
    }catch(err){setMessageSearch(current=>({...current,busy:false}));setError(localizeError(err));}
  }

  async function openDirect(payload){
    setError('');
    try{
      const response=await fetch('/api/hr/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'direct',...payload})});
      const body=await readJson(response);if(!response.ok){const failure=new Error(body.error||'無法開啟私訊');failure.en=body.en;throw failure;}
      pendingRoomRef.current=body.roomId;setShowMembers(false);setMobileChat(true);await loadRooms();setSelectedRoomId(body.roomId);void markRoomRead(body.roomId);
    }catch(err){setError(localizeError(err));}
  }
  // 從群組會員清單開私訊（需要先選一個群組）；從好友列表開私訊用 type:'friend'。
  function openDirectChat(memberId){return selectedRoomId?openDirect({roomId:selectedRoomId,targetMemberId:memberId}):undefined;}
  function openFriendChat(friend){return openDirect({type:'friend',targetKey:friend.key});}

  // 案件面板與群組會員清單互斥（同一個位置展開）；每次點開都重查，文件狀態不會是舊的。
  function toggleCasePanel(){
    if(showCase){setShowCase(false);return;}
    void loadCasePanel();
  }
  async function loadCasePanel(){
    if(!selectedRoomId)return;
    const roomId=selectedRoomId;
    setShowMembers(false);setShowCase(true);setCasePanel({roomId,status:'loading',data:null});
    try{
      const response=await fetch(`/api/hr/chat?roomId=${roomId}&caseContext=1`,{cache:'no-store'}),body=await readJson(response);
      if(!response.ok||!body.caseContext)throw new Error(body.error||'無法載入案件資訊');
      setCasePanel(current=>current?.roomId===roomId?{roomId,status:'ready',data:body.caseContext}:current);
    }catch{setCasePanel(current=>current?.roomId===roomId?{roomId,status:'error',data:null}:current);}
  }

  const assistantActive=assistantOpen||rooms.length===0;
  const selectedRoom=rooms.find(room=>room.id===selectedRoomId);
  // 通話：只發出事件，由 HrCallProvider（整個 /hr 頁面一個）負責撥號與通話視窗。
  const callBase=lang!=='zh'?{voice:'Voice call',video:'Video call'}:{voice:'語音通話',video:'視訊通話'};
  const callText=lang==='tl'?mapLeaves(callBase,tlText):callBase;
  const dispatchCall=(video,targetMemberIds)=>{if(selectedRoomId)window.dispatchEvent(new CustomEvent('hr:start-call',{detail:{roomId:selectedRoomId,video,title:selectedRoom?.title||'',targetMemberIds}}));};
  // 群組通話先選對象（不全員廣播）；私訊直接撥。成員清單還沒載入時退回原本全員響鈴，不擋通話。
  const startCall=video=>{
    if(!selectedRoomId)return;
    const others=members.filter(member=>!member.isMe);
    if(selectedRoom?.roomType==='direct'||others.length<=1){dispatchCall(video,null);return;}
    setShowMembers(false);setShowCase(false);
    setCallPicker({video,ids:{}});
  };
  const textBase=lang!=='zh'?{
    label:'Member Chat',title:'Agency and Case Chats',description:'Group chats show their members. Select a member to start a private conversation.',refresh:'Refresh',loading:'Loading chats…',none:'No chats are available yet.',list:'Chat list',agency:'Agency chat',case:'Case chat',agencySubtitle:'Agency staff chat',caseSubtitle:'Case conversation',recent:'Latest 200 messages',empty:'No messages yet. Send the first message to start the conversation.',back:'Back to chat list',placeholder:'Write a message…',searchPlaceholder:'Search chats, members or messages…',searchClear:'Clear search',noSearchResults:'No matching chats.',send:'Send',sending:'Sending…',notFound:'Chat',members:'Group members',privateChat:'Message',direct:'Private chat',trainingCenter:'Training center chat',trainingCenterSubtitle:'Training center group chat',friends:'Friends',noMembers:'No matching members.',noFriends:'No friends yet. People you chat with privately are added automatically.',roleAdmin:'System administrator',roleWorker:'Worker',roleEmployer:'Employer',roleAgency:'Agency',roleTrainingCenter:'Training center',caseInfo:'Case details',caseLoading:'Loading case details…',caseLoadFailed:'Could not load case details.',retry:'Retry',stage:'Stage',caseOpen:'Open',caseOnHold:'On hold',caseClosed:'Closed',jobType:'Job type',expectedStart:'Expected start',progress:'Progress',nextStep:'Next step',documents:'Documents',docApproved:'Approved',docSubmitted:'Pending review',docReturned:'Returned',docMissing:'Missing',docOptional:'Optional',noDocuments:'No documents yet.',openCaseDrawer:'Open case workspace',openWorkerProgress:'Worker progress',openDocumentReview:'Document review',attach:'Attach file (PDF/JPG/PNG, up to 10 MB)',uploading:'Uploading…',download:'Download',loadOlder:'Load earlier messages',loadingOlder:'Loading…',searchMessages:'Search messages in this chat',searchInChat:'Search',searchResults:'{n} result(s)',noMessageResults:'No messages match.',clearSearch:'Clear',callWho:'Who should ring?',callWhoHint:'Only the people you select will ring; others in the group will not be disturbed.',callSelected:'Call {n} selected',cancel:'Cancel',
  }:{label:'會員聊天室',title:'機構群組與案件群組',description:'開啟群組可查看群組會員，點選會員即可開始單獨聊天。',refresh:'重新整理',loading:'正在載入聊天室…',none:'目前沒有可參與的聊天室。',list:'聊天室清單',agency:'機構群組',case:'案件群組',agencySubtitle:'機構內部聊天室',caseSubtitle:'案件對話',recent:'最近 200 則訊息',empty:'尚無訊息，送出第一則訊息開始討論。',back:'返回聊天室清單',placeholder:'輸入訊息…',searchPlaceholder:'搜尋聊天室、會員或訊息…',searchClear:'清除搜尋',noSearchResults:'找不到符合的聊天室。',send:'送出',sending:'送出中',notFound:'聊天室',members:'群組會員',privateChat:'單獨聊天',direct:'私訊',trainingCenter:'訓練中心群組',trainingCenterSubtitle:'訓練中心聊天室',friends:'好友列表',noMembers:'找不到符合的會員。',noFriends:'還沒有好友。在群組裡單獨聊天過的人會自動加入好友。',roleAdmin:'系統管理員',roleWorker:'工作者',roleEmployer:'雇主',roleAgency:'仲介',roleTrainingCenter:'訓練中心',caseInfo:'案件資訊',caseLoading:'正在載入案件資訊…',caseLoadFailed:'無法載入案件資訊。',retry:'重試',stage:'目前階段',caseOpen:'進行中',caseOnHold:'暫停',caseClosed:'已結案',jobType:'工作類型',expectedStart:'預計開始',progress:'進度',nextStep:'下一步',documents:'文件',docApproved:'已核准',docSubmitted:'審核中',docReturned:'已退件',docMissing:'待補',docOptional:'非必要',noDocuments:'尚無文件。',openCaseDrawer:'開啟案件工作區',openWorkerProgress:'工作者進度',openDocumentReview:'文件審核',attach:'傳送附件（PDF／JPG／PNG，最大 10 MB）',uploading:'上傳中…',download:'下載',loadOlder:'載入更早的訊息',loadingOlder:'載入中…',searchMessages:'搜尋此聊天室的訊息',searchInChat:'搜尋',searchResults:'找到 {n} 則',noMessageResults:'找不到符合的訊息。',clearSearch:'清除',callWho:'要打給誰？',callWhoHint:'只會響鈴你勾選的人，群組其他成員不會被打擾。',callSelected:'撥打給勾選的 {n} 人',cancel:'取消'};
  const text=lang==='tl'?mapLeaves(textBase,tlText):textBase;
  const friendRole=friend=>friend.role==='admin'?text.roleAdmin:friend.role==='agency'?(friend.agencyName||text.roleAgency):friend.role==='worker'?text.roleWorker:friend.role==='employer'?text.roleEmployer:friend.role==='training_center'?text.roleTrainingCenter:'';
  function displayRoomTitle(room){return room?.roomType==='agency'?`${room.agencyName} · ${text.agency}`:room?.roomType==='direct'?(room.title||text.direct):room?.roomType==='training_center'?`${room.centerName} · ${text.trainingCenter}`:room?.caseNumber?`${room.caseNumber} · ${room.workerName} / ${room.employerName}`:text.notFound;}
  // 只有案件房顯示案件入口；其他房型（機構／私訊／訓練中心）標題維持不可點。
  const isCaseRoom=selectedRoom?.roomType==='case';
  const caseData=casePanel?.roomId===selectedRoomId?casePanel:null;
  // 階段、程序、文件名稱是資料庫的中文，英／菲介面沿用既有翻譯字典（查不到維持原文）。
  const localizeDbText=value=>!value||lang==='zh'?value||'':translateHrText(value,lang);
  const docStatusText=status=>status==='approved'?text.docApproved:status==='submitted'?text.docSubmitted:status==='returned'?text.docReturned:text.docMissing;
  const caseStatusText=status=>status==='closed'?text.caseClosed:status==='on_hold'?text.caseOnHold:text.caseOpen;
  const keyword=roomQuery.trim().toLowerCase();
  const matchesKeyword=(...parts)=>!keyword||parts.some(part=>String(part||'').toLowerCase().includes(keyword));
  // 未讀優先（第三輪第 4 項）：有未讀的房間排前面，其次依最後訊息時間；搜尋結果同樣排序。
  const visibleRooms=sortChatRooms(keyword?rooms.filter(room=>matchesKeyword(displayRoomTitle(room),room.title,room.caseNumber,room.workerName,room.employerName,room.agencyName,room.centerName,room.lastMessage,localizeMessage(room.lastMessage))):rooms);
  const localFriends=keyword?friends.filter(friend=>matchesKeyword(friend.name,friend.agencyName,friendRole(friend))):friends;
  // 系統管理員：好友列表之外，另外加上伺服器搜尋到的所有會員（已在好友列表的不重複列出）。
  const knownKeys=new Set(localFriends.map(friend=>friend.key));
  const searchTerm=roomQuery.trim();
  // 只顯示和目前輸入一致的搜尋結果，輸入改變後舊結果不會殘留。
  const searchedMembers=memberHits.term===searchTerm?memberHits.rows:[];
  const visibleFriends=canSearchMembers&&keyword?[...localFriends,...searchedMembers.filter(hit=>!knownKeys.has(hit.key))]:localFriends;
  useEffect(()=>{
    if(!canSearchMembers||!searchTerm)return undefined;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{const response=await fetch(`/api/hr/chat?memberSearch=${encodeURIComponent(searchTerm)}`,{cache:'no-store',signal:controller.signal});const body=await readJson(response);if(response.ok)setMemberHits({term:searchTerm,rows:body.members||[]});}catch{}
    },300);
    return()=>{clearTimeout(timer);controller.abort();};
  },[canSearchMembers,searchTerm]);
  return <section id="hr-chat-section" className={`${styles.chatCard} ${mobileChat?styles.chatOpen:''}`}>
    <header className={styles.heading}>
      <div className={styles.headingText}><span><MessageCircle size={17} aria-hidden="true"/> {text.label}</span><h2>{text.title}</h2><p>{text.description}</p></div>
      <button type="button" className={styles.refresh} onClick={()=>{setError('');loadRooms().then(()=>threadLoaderRef.current?.refresh()).catch(err=>setError(localizeError(err)));}} aria-label={text.refresh}><RefreshCw size={17} aria-hidden="true"/></button>
    </header>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {loading?<div className={styles.empty}>{text.loading}</div>:
      <div className={`${styles.layout} ${mobileChat?styles.showChat:styles.showList}`}>
        <nav className={styles.roomList} aria-label={text.list}><div className={styles.searchBox} role="search"><Search size={15} aria-hidden="true"/><input type="search" value={roomQuery} onChange={event=>setRoomQuery(event.target.value)} placeholder={text.searchPlaceholder} aria-label={text.searchPlaceholder} maxLength={100}/>{roomQuery&&<button type="button" onClick={()=>setRoomQuery('')} aria-label={text.searchClear} title={text.searchClear}><X size={14} aria-hidden="true"/></button>}</div><AssistantRoomButton active={assistantActive} preview={assistantLog.length?assistantLog[assistantLog.length-1].body.slice(0,40):''} onOpen={()=>{setShowMembers(false);setAssistantOpen(true);setMobileChat(true);}}/><div className={styles.friends}><button type="button" className={styles.friendsToggle} onClick={()=>setShowFriends(value=>!value)} aria-expanded={showFriends}><Users size={15}/><span>{text.friends} ({visibleFriends.length})</span></button>{(showFriends||(keyword&&visibleFriends.length>0))&&(visibleFriends.length?visibleFriends.map(friend=><div className={styles.friend} key={friend.key}><span><b>{friend.name}</b><small>{friendRole(friend)}{friend.detail?` · ${friend.detail}`:''}</small></span><button type="button" onClick={()=>void openFriendChat(friend)}>{text.privateChat}</button></div>):<p className={styles.friendsEmpty}>{canSearchMembers&&keyword?text.noMembers:text.noFriends}</p>)}</div>{keyword&&visibleRooms.length===0&&<p className={styles.friendsEmpty}>{text.noSearchResults}</p>}{visibleRooms.map(room=><button type="button" key={room.id} className={`${styles.room} ${!assistantActive&&selectedRoomId===room.id?styles.roomActive:''}`} onClick={()=>{setAssistantOpen(false);setSelectedRoomId(room.id);setMobileChat(true);void markRoomRead(room.id);}}><strong>{room.roomType==='agency'?text.agency:room.roomType==='direct'?text.direct:room.roomType==='training_center'?text.trainingCenter:text.case}{room.unreadCount>0&&<i className={styles.unreadBadge}>{room.unreadCount>99?'99+':room.unreadCount}</i>}</strong><span>{displayRoomTitle(room)}</span><small>{localizeMessage(room.lastMessage)||(room.roomType==='agency'?text.agencySubtitle:room.roomType==='direct'?text.direct:room.roomType==='training_center'?text.trainingCenterSubtitle:text.caseSubtitle)}</small></button>)}</nav>
        <div ref={conversationRef} className={styles.conversation}>
          {assistantActive?<HrChatAssistant log={assistantLog} setLog={setAssistantLog} onBack={()=>setMobileChat(false)}/>:<>
          <div className={styles.conversationHeader}><button type="button" className={styles.backButton} onClick={()=>{setShowMembers(false);setShowCase(false);setMobileChat(false);}} aria-label={text.back}><ChevronLeft size={22}/></button><div className={styles.headerText}>{isCaseRoom?<button type="button" className={styles.caseTitleButton} onClick={()=>void toggleCasePanel()} aria-expanded={showCase} aria-label={text.caseInfo} title={text.caseInfo}><strong>{displayRoomTitle(selectedRoom)}</strong><ChevronDown size={16} aria-hidden="true" className={showCase?styles.caseChevronOpen:''}/></button>:<strong>{selectedRoom&&displayRoomTitle(selectedRoom)}</strong>}<small>{selectedRoom&&(selectedRoom.roomType==='agency'?text.agencySubtitle:selectedRoom.roomType==='direct'?text.direct:selectedRoom.roomType==='training_center'?text.trainingCenterSubtitle:text.caseSubtitle)}<span className={styles.recentNote}> · {text.recent}</span></small></div>{selectedRoom&&<div className={`hr-call-actions ${styles.headerActions}`}>{isCaseRoom&&<button type="button" className={styles.memberToggle} onClick={()=>void toggleCasePanel()} aria-expanded={showCase} aria-label={text.caseInfo} title={text.caseInfo}><Briefcase size={16}/><span className={styles.actionLabel}>{text.caseInfo}</span></button>}<button type="button" className={styles.memberToggle} onClick={()=>setMessageSearch(current=>({...current,open:!current.open,results:current.open?null:current.results}))} aria-expanded={messageSearch.open} aria-label={text.searchMessages} title={text.searchMessages}><Search size={16}/><span className={styles.actionLabel}>{text.searchInChat}</span></button><button type="button" className="hr-call-start" onClick={()=>startCall(false)} aria-label={callText.voice} title={callText.voice}><Phone size={16}/><span className={styles.actionLabel}>{callText.voice}</span></button><button type="button" className="hr-call-start" onClick={()=>startCall(true)} aria-label={callText.video} title={callText.video}><Video size={16}/><span className={styles.actionLabel}>{callText.video}</span></button>{selectedRoom.roomType!=='direct'&&<button type="button" className={styles.memberToggle} onClick={()=>{setShowCase(false);setShowMembers(value=>!value);}} aria-label={text.members} title={text.members}><Users size={16}/><span className={styles.actionLabel}>{text.members}</span> <span>({members.length})</span></button>}</div>}</div>
          {showCase&&isCaseRoom&&<div className={styles.casePanel} aria-label={text.caseInfo}>{!caseData||caseData.status==='loading'?<p className={styles.casePanelNote}>{text.caseLoading}</p>:caseData.status==='error'?<p className={styles.casePanelNote}>{text.caseLoadFailed} <button type="button" className={styles.caseRetry} onClick={()=>void loadCasePanel()}>{text.retry}</button></p>:<>{(()=>{const info=caseData.data;return <>
            <div className={styles.caseSummary}><strong>{info.caseNumber} · {info.workerName} / {info.employerName}</strong><span className={styles.caseStage}>{text.stage}：{localizeDbText(caseStageLabel(info.stage))} · {caseStatusText(info.status)}</span>{(info.jobType||info.expectedStartDate)&&<span className={styles.caseMeta}>{info.jobType&&`${text.jobType}：${localizeDbText(info.jobType)}`}{info.jobType&&info.expectedStartDate?' · ':''}{info.expectedStartDate&&`${text.expectedStart}：${info.expectedStartDate}`}</span>}</div>
            {(info.actions||[]).length>0&&<div className={styles.caseActions}>{info.actions.map(action=><button key={action} type="button" className={styles.caseAction} onClick={()=>window.dispatchEvent(new CustomEvent('hr:open-case-target',{detail:{action,caseId:info.caseId,workerId:info.workerId,caseNumber:info.caseNumber,workerName:info.workerName}}))}>{action==='caseDrawer'?text.openCaseDrawer:action==='workerProgress'?text.openWorkerProgress:text.openDocumentReview}</button>)}</div>}
            {info.progress.total>0&&<div className={styles.caseSection}><strong>{text.progress} {info.progress.completed}/{info.progress.total}</strong>{info.progress.nextStep&&<span className={styles.caseMeta}>{text.nextStep}：{localizeDbText(info.progress.nextStep.label)}{info.progress.nextStep.startedOn?` · ${info.progress.nextStep.startedOn}`:''}</span>}<ol className={styles.caseSteps}>{info.progress.steps.map(step=><li key={step.key} className={step.done?styles.caseStepDone:''}><span>{localizeDbText(step.label)}</span><small>{step.completedOn||step.startedOn||''}</small></li>)}</ol></div>}
            <div className={styles.caseSection}><strong>{text.documents} {info.documents.summary.approved}/{info.documents.summary.total}</strong><span className={styles.caseMeta}>{text.docReturned} {info.documents.summary.returned} · {text.docMissing} {info.documents.summary.missing} · {text.docSubmitted} {info.documents.summary.submitted} · {text.docApproved} {info.documents.summary.approved}</span>{info.documents.items.length?<ul className={styles.caseDocs}>{info.documents.items.map((doc,index)=><li key={`${doc.name}-${index}`}><span>{localizeDbText(doc.name)}{!doc.required&&<small> · {text.docOptional}</small>}{doc.reviewReason&&<small className={styles.caseDocReason}>{localizeDbText(doc.reviewReason)}</small>}</span><em className={`${styles.caseDocStatus} ${styles[`caseDoc_${doc.status}`]||''}`}>{docStatusText(doc.status)}</em></li>)}</ul>:<p className={styles.casePanelNote}>{text.noDocuments}</p>}</div>
          </>;})()}</>}</div>}
          {showMembers&&selectedRoom?.roomType!=='direct'&&<div className={styles.memberList}><strong>{text.members}</strong>{members.length?members.map(member=><div className={styles.member} key={member.id}><span><b>{member.name}</b><small>{member.role==='agency'?(member.agencyName||'仲介'):member.role==='worker'?'工作者':member.role==='employer'?'雇主':member.role==='training_center'?'訓練中心':member.role||''}</small></span><button type="button" onClick={()=>void openDirectChat(member.id)}>{text.privateChat}</button></div>):<p className={styles.empty}>—</p>}</div>}
          {messageSearch.open&&<form className={styles.searchPanel} onSubmit={searchMessages}><input type="search" value={messageSearch.term} onChange={event=>setMessageSearch(current=>({...current,term:event.target.value}))} placeholder={text.searchMessages} aria-label={text.searchMessages} maxLength={100}/><button type="submit" disabled={messageSearch.busy||!messageSearch.term.trim()}>{text.searchInChat}</button>{messageSearch.results&&<button type="button" onClick={()=>setMessageSearch(current=>({...current,results:null,term:''}))}>{text.clearSearch}</button>}{messageSearch.results&&<div className={styles.searchResults}><strong>{text.searchResults.replace('{n}',messageSearch.results.length)}</strong>{messageSearch.results.length?messageSearch.results.map(message=><p key={message.id}><b>{message.sender_name}</b> <small>{new Date(message.created_at).toLocaleString(localeFor(lang),{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small><br/>{localizeMessage(message.body)}</p>):<p>{text.noMessageResults}</p>}</div>}</form>}
          {callPicker&&<div className={styles.callPicker}><strong>{text.callWho}</strong><p>{text.callWhoHint}</p><div className={styles.callPickerList}>{members.filter(member=>!member.isMe).map(member=><label key={member.id}><input type="checkbox" checked={!!callPicker.ids[member.id]} onChange={event=>setCallPicker(current=>({...current,ids:{...current.ids,[member.id]:event.target.checked}}))}/>{member.name}</label>)}</div><div className={styles.callPickerActions}><button type="button" onClick={()=>setCallPicker(null)}>{text.cancel}</button><button type="button" className={styles.callPickerGo} disabled={!Object.values(callPicker.ids).some(Boolean)} onClick={()=>{const ids=Object.entries(callPicker.ids).filter(([,on])=>on).map(([id])=>Number(id));setCallPicker(null);dispatchCall(callPicker.video,ids);}}>{text.callSelected.replace('{n}',Object.values(callPicker.ids).filter(Boolean).length)}</button></div></div>}
          <div className={styles.messageList} aria-live="polite" ref={messageListRef} onScroll={event=>{const panel=event.currentTarget;followLatestRef.current=panel.scrollHeight-panel.scrollTop-panel.clientHeight<80;}}>{thread?.hasMore&&<button type="button" className={styles.loadOlder} disabled={loadingOlder} onClick={()=>void loadOlder()}>{loadingOlder?text.loadingOlder:text.loadOlder}</button>}{messages.length?messages.map(message=><article className={`${styles.message} ${message.isMine?styles.messageMine:''}`} key={message.id}><div className={styles.messageMeta}><strong>{message.sender_name}</strong><span>{new Date(message.created_at).toLocaleString(localeFor(lang),{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span></div>{message.attachment?<><a className={styles.attachment} href={`/api/hr/chat/attachment?id=${message.attachment.id}`} download={message.attachment.filename}><Paperclip size={15} aria-hidden="true"/><span>{message.attachment.filename}</span><small>{Math.max(1,Math.round((message.attachment.sizeBytes||0)/1024))} KB</small><Download size={15} aria-hidden="true"/><span className={styles.actionLabel}>{text.download}</span></a>{message.body&&!message.body.startsWith('📎 ')&&<p>{localizeMessage(message.body)}</p>}</>:<p>{localizeMessage(message.body)}</p>}</article>):<div className={styles.empty}>{text.empty}</div>}</div>
          <form className={styles.composer} onSubmit={send}><span className={styles.attachWrap} title={text.attach}><HrFilePicker accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" disabled={uploading||sending} onChange={event=>void uploadAttachment(event.currentTarget.files?.[0])}/>{uploading&&<span>{text.uploading}</span>}</span><HrEmojiPicker lang={lang} onPick={emoji=>pickInto(draftRef,draft,setDraft,emoji)} disabled={sending}/><textarea ref={draftRef} aria-label={text.placeholder} value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(shouldSendChatOnEnter(event,{coarsePointer:isCoarsePointer()})){event.preventDefault();event.currentTarget.form?.requestSubmit();}}} maxLength={3000} rows={2} placeholder={text.placeholder}/><button type="submit" disabled={sending||!draft.trim()} aria-label={text.send}><Send size={16}/><span className={styles.sendLabel}>{sending?text.sending:text.send}</span></button></form>
          </>}
        </div>
      </div>}
  </section>;
}
