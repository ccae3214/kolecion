"use client";

import React, { cloneElement, Fragment } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LANGUAGES, tlText } from '@/lib/language';
import { WORKER_STAGE_EN } from '@/lib/hr-worker-stages';
import { POST_ARRIVAL_EN } from './hr-post-arrival.js';
import { TRAINING_CENTER_EN, translateTrainingCenterPattern } from '@/lib/hr-translations-training';
import { EMPLOYER_PROFILE_EN, translateEmployerPattern } from '@/lib/hr-translations-employer';
import { MEMBER_TRASH_EN } from '@/lib/hr-member-trash-text';
import { DEPOSIT_EN, translateDepositPattern } from '@/lib/hr-translations-deposit';
import { translateBillingPattern } from '@/lib/hr-translations-billing';
import { STUDENT_CONSENT_EN } from '@/lib/hr-translations-student-consent';
import { WORKER_MESSAGES_EN, translateWorkerMessagePattern } from '@/lib/hr-translations-worker-messages';
import { ADMIN_CALENDAR_EN } from '@/lib/hr-translations-calendar';
import { ORDER_FILTER_EN, translateInterviewTimePattern } from '@/lib/hr-translations-order-filter';
import { ADMIN_ORDER_EN, translateAdminOrderPattern } from '@/lib/hr-translations-admin-orders';
import { TC_MEMBER_EN } from '@/lib/hr-translations-training-center-member';
import { REGISTRATION_EN } from '@/lib/hr-translations-registration';
import { PH_ONBOARDING_EN } from '@/lib/hr-translations-ph-onboarding';
import { PH_REVIEW_EN } from '@/lib/hr-translations-ph-review';
import { EMPLOYER_REVIEW_EN } from '@/lib/hr-translations-employer-review';
import { ADMIN_INTERVIEW_EN, translateAdminInterviewPattern } from '@/lib/hr-translations-admin-interview';
import { UI_GAPS_EN } from '@/lib/hr-translations-ui-gaps';

const EN = {
  // 第三輪第 6／8／9 項：費用防呆、文件連續工作台、進度多步一次儲存
  "待補": "To supply",
  "步": "step(s)",
  "預檢通過，加入批次核准": "Pre-check passed — include in batch approval",
  "加入批次審核": "Include in batch review",
  "預檢通過": "Pre-check passed",
  "多檔上傳的工作者": "Worker for multi-file upload",
  "請先選擇檔案或拍照上傳。": "Please choose a file or take a photo first.",
  "PDF、JPG、PNG，每份 10 MB 以內；手機可直接拍照上傳": "PDF, JPG or PNG, up to 10 MB each; on a phone you can take a photo directly",
  "核准並看下一份": "Approve and view next",
  "下一份": "Next document",
  "這份文件目前不是待審核狀態。": "This document is not awaiting review right now.",
  "多步一次儲存": "Save several steps at once",
  "已勾選": "Selected",
  "套用日期": "Apply date",
  "一次儲存": "Save all at once",
  "清除勾選": "Clear selection",
  "勾選多步一次儲存": "Select for saving several steps at once",
  "自動帶入": "Auto-filled",
  "依案件建立日期自動帶入": "Auto-filled from the case creation date",
  "依護照文件核准日期自動帶入": "Auto-filled from the passport approval date",
  "依必要文件全數核准的日期自動帶入": "Auto-filled from the date all required documents were approved",
  "依報名班別的訓練日期自動帶入": "Auto-filled from the enrolled class training dates",
  "依體檢日加 3 個月自動推算": "Estimated as medical exam date + 3 months",
  "依核准函發文日自動帶入": "Auto-filled from the approval letter issue date",
  "依系統資料自動帶入": "Auto-filled from system data",
  "按「儲存」可改為手動記錄，也可以直接修改日期。": "Press Save to keep it as a manual record, or edit the date directly.",
  'PDF、JPG、PNG，每份 10 MB 以內': 'PDF, JPG or PNG, up to 10 MB each', '估計值，以公告為準': 'Estimate; check the official notice', '官方公告可查證': 'Verifiable from official notices',
  '初審文件：通過後才能安排訓練': 'Initial-review document: training can be arranged once it passes',
  '第一次使用？': 'First time here?', '註冊新會員': 'Register as a new member', '請選擇所屬仲介': 'Please choose your agency',
  '核准後會透過 Kolecion APP 推播與站內通知提醒你，也可以隨時回到這個頁面查看審核進度。': 'We will notify you through the Kolecion app once you are approved. You can also come back to this page at any time to check progress.',
  '仍在審核中，剛剛已確認。': 'Still under review. Just checked.', '無法確認審核狀態，請稍後再試。': 'Could not check the review status. Please try again later.',
  '克雷迅人力管理': 'Kolecion HR', '克雷迅人力仲介管理系統': 'Kolecion Employment Agency Management',
  '總覽': 'Overview', '案件管理': 'Cases',
  '文件收件與審核': 'Documents & Reviews', '體檢與訓練': 'Medical & Training',
  '仲介機構': 'Agencies', '會員帳號': 'Member Accounts',
  '海外工作經歷': 'Overseas Work Experience', '國內工作經歷': 'Domestic Work Experience', '工作經歷': 'Work Experience', '海外工作地點與期間': 'Overseas Work Experience', '工作／雇主': 'Workplace / Employer', '工作地點／雇主': 'Location / Employer', '工作期間': 'Employment Period', '職稱': 'Position', '工作內容': 'Job Duties', '新增工作經驗': 'Add work experience', '＋新增工作經驗': '+ Add work experience', '選擇檔案': 'Choose file', '未選擇檔案': 'No file chosen', '刪除此經歷': 'Remove This Experience', '例如：2020–2023': 'Example: 2020–2023',
  '承辦人員': 'Staff', '操作紀錄': 'Activity Log', '案件': 'Cases', '文件': 'Documents',
  '體檢': 'Medical', '訓練': 'Training', '待處理': 'To do', '處理中': 'In progress',
  '受阻': 'Blocked', '是': 'Yes', '否': 'No', '啟用': 'Active', '停用': 'Inactive', '未安排': 'Not scheduled', '已安排': 'Scheduled',
  '合格': 'Passed', '複檢': 'Retest', '未通過': 'Failed', '已完成': 'Completed', '未設定': 'Not set',
  '需求受理': 'Intake', '媒合中': 'Matching', '文件處理': 'Document processing', '申請辦理': 'Application',
  '後續安排': 'Placement', '完成': 'Complete', '進行中': 'In progress', '暫停': 'On hold', '結案': 'Closed',
  '工作者': 'Worker', '仲介': 'Agency', '訓練中心': 'Training center', '管理者': 'Administrator', '尚未指派會員類型': 'No member type assigned',
  '最後登入': 'Last sign-in', '訓練中心工作區': 'Training center workspace', '訓練中心會員': 'Training center member', '不需所屬仲介': 'No agency affiliation required',
  '訓練中心不需仲介資料。': 'Training center members do not need an agency affiliation.',
  '此角色只能查看本中心範圍內的工作者（正在其他中心受訓者不顯示），不會存取仲介、雇主或案件資料。訓練安排、學員進度與聊天都在上方分頁。': 'This role can only view workers within the scope of this center (workers currently training at another center are not shown). It does not access agency, employer, or case data. Training arrangements, student progress and chat are in the tabs above.',
  'LINE 登入': 'LINE sign-in', '待管理者指派': 'Awaiting administrator assignment',
  '會員申請進度': 'Membership application progress',
  '申請資料已送交管理團隊，我們會在完成審核後更新你的會員權限。': 'Your application has been sent to our team. We will update your membership when the review is complete.',
  '申請已送出': 'Application submitted', '資料已成功提交': 'Your details were submitted successfully',
  '管理者審核中': 'Under administrator review', '確認會員類型及所屬仲介': 'Verifying your membership type and agency',
  '開通會員工作區': 'Membership workspace enabled', '核准後即可使用對應功能': 'You can access the relevant features after approval',

  '會員申請審核進度': 'Membership application review progress',
  '開始設定你的會員帳號': 'Set up your member account', '選擇最符合你的會員類型與所屬仲介，送出後由管理者為你審核開通。': 'Choose your membership type and agency. An administrator will review and activate your account.',
  '填寫申請': 'Submit application', '管理者審核': 'Administrator review', '開始使用': 'Get started',
  '選擇會員類型': 'Choose membership type', '請選擇你要申請的身分': 'Select the type of membership you are applying for',
  '選擇所屬仲介': 'Choose an agency', '管理者審核時會一併確認你的所屬仲介': 'The administrator also confirms your agency during the review',
  '送出申請後，管理者會審核你的身分。核准前不會開放案件或會員資料。': 'An administrator will review your identity after you submit. Case and member data will be unavailable until approval.',
  '目前沒有可選的啟用仲介，請聯絡管理者。': 'There are no active agencies available. Please contact an administrator.',
  '前往': 'Go to ', '清單，共': ' list · ', '筆': ' records', '進行中案件': 'Active cases',
  '目前進行中的案件': 'Cases currently in progress', '待審文件': 'Documents awaiting review',
  '等待承辦人核准或退回': 'Awaiting staff approval or return', '待處理工作': 'Open tasks',
  '尚未完成的工作待辦': 'Tasks that are not complete', '已建立的客戶資料': 'Client records',
  '已建立的工作者資料': 'Worker records', '依最後更新時間排序': 'Sorted by most recently updated',
  '查看全部': 'View all', '查看全部提醒': 'View all reminders', '收合提醒': 'Show fewer reminders', '更多': 'More', '收合': 'Collapse', '案件編號': 'Case number', '雇主名稱': 'Employer name',
  '最近更新': 'Last updated',
  '最近更新案件': 'Recently updated cases', '逾期或受阻的待辦': 'Overdue or blocked tasks',
  '工作待辦': 'Tasks', '尚未建立案件': 'No cases yet', '新增第一筆案件後，案件進度會顯示在這裡。': 'Case progress will appear here after you add the first case.',
  '目前沒有待處理提醒': 'No alerts right now', '待辦受阻或逾期時會列在這裡。': 'Blocked or overdue tasks will appear here.',
  '搜尋名稱、聯絡人或電話': 'Search name, contact, or phone',
  '搜尋姓名、國籍、聯絡方式': 'Search name, nationality, or contact details',
  '清除搜尋': 'Clear search', '未指派': 'Unassigned', '找不到符合的案件': 'No matching cases', '尚無案件資料': 'No case records',
  '請調整搜尋條件。': 'Try changing your search.', '建立雇主與工作者資料後，即可新增案件。': 'Add employer and worker records before creating a case.',
  '家庭看護': 'Caretaker', '工廠': 'Factory', '家庭幫傭': 'Domestic helper', '工廠技術工': 'Factory technician', '其他': 'Other', '必要': 'Required', '選填': 'Optional',
  '尚無雇主資料': 'No employer records', '尚無工作者資料': 'No worker records', '尚無承辦人資料': 'No staff records',
  '建立資料後可在新增案件時選用。': 'Create records to select them when adding a case.', '新增工作者後可建立案件並追蹤進度。': 'Add workers to create cases and track progress.',
  '建立團隊資料後，即可將案件指派給負責人。': 'Add staff to assign cases to team members.', '新增承辦人': 'Add staff',
  '待辦事項': 'Task', '分類': 'Category', '期限': 'Due date', '說明': 'Description',
  '尚無工作待辦': 'No tasks yet', '在案件中新增文件、體檢、訓練或其他待辦。': 'Add document, medical, training, or other tasks to a case.',
  '新增待辦': 'Add task', '全部狀態': 'All statuses', '待審': 'Pending review', '已退回': 'Returned',
  '未收件': 'Not received', '已核准': 'Approved', '尚未收件': 'Not received',
  '新增版本': 'Add version', '目前沒有符合條件的文件': 'No documents match this filter',
  '案件建立時會新增護照與 PSA 前置文件；其他文件可在這裡新增。': 'Passport and PSA requirements are added with each case; add other documents here.',
  '新增文件要求': 'Add document requirement', '啟動前置文件': 'Required before processing', '尚無案件': 'No cases yet',
  '建立案件後可追蹤體檢與訓練。': 'Create a case to track medical checks and training.', '台灣仲介': 'Taiwan agency',
  '菲律賓仲介': 'Philippines agency', '尚無仲介機構': 'No agencies yet', '建立仲介後可將工作者或雇主指派給所屬仲介。': 'Create an agency to assign workers or employers.',
  '變更類型': 'Change type', '管理權限': 'Manage permissions', '審核／指派': 'Review / assign', '停用帳號': 'Deactivate account', '啟用帳號': 'Activate account',
  '案件工作區': 'Case workspace', '今日工作佇列': "Today's work queue", '逾期、今天到期或受阻的待辦，選取後可直接開啟案件': 'Overdue, due today, or blocked tasks. Open a case directly to take action.',
  '所有待辦': 'All tasks', '今天沒有逾期、到期或受阻的待辦。': 'No overdue, due today, or blocked tasks today.',
  '今天到期': 'Due today',
  '待補資料或指派案件': 'Cases needing documents or assignment', '先處理缺少必要文件或尚未指派負責業務的案件': 'Prioritize cases missing required documents or a representative.',
  '處理案件': 'Open case', '必要文件待補': 'Required documents missing', '尚未指派負責業務': 'No representative assigned',
  '目前沒有缺件或未指派的進行中案件。': 'No active cases are missing documents or assignment.',
  '搜尋待辦、案件編號或工作者': 'Search tasks, case number, or worker', '狀態': 'Status', '未完成': 'Open',
  '全部分類': 'All categories', '所有期限': 'Any due date', '已逾期': 'Overdue',
  '未來到期': 'Upcoming', '未設定期限': 'No due date', '筆待辦': ' tasks', '找不到符合的待辦': 'No matching tasks',
  '請調整搜尋條件或清除篩選。': 'Adjust your search or clear the filters.', '搜尋文件、案件、人員或退回原因': 'Search documents, cases, people, or return reasons',
  '審核狀態': 'Review status', '適用狀態': 'Applicability', '全部文件': 'All documents', '適用': 'Applicable',
  '項文件要求': ' document requirements', '找不到符合條件的文件': 'No matching documents', '目前沒有文件項目': 'No document items',
  '請調整篩選條件或清除全部篩選。': 'Adjust the filters or clear all filters.',
  '工作摘要': 'Work overview', '我的案件與待辦': 'My cases and tasks', '先查看案件進度，以及需要補交或等待審核的文件。': 'Check case progress and documents that need corrections or review.',
  '申辦案件': 'Application cases', '待補必要文件': 'Required documents to provide',
  '目前沒有連結的申辦案件；文件及赴台程序會在正式建立案件後顯示。': 'No application case is linked yet. Documents and process steps will appear once a case is created.', '目前沒有連結的申辦案件；文件及來台程序會在正式建立案件後顯示。': 'No application case is linked yet. Documents and process steps will appear once a case is created.',
  '查看必要文件': 'View required documents', '查看赴台程序': 'View application process', '查看來台程序': 'View application process', '所有步驟已完成': 'All steps completed', '找不到符合的案件。': 'No matching cases.', '搜尋案件': 'Search cases', '搜尋案件編號、工作者或雇主': 'Search case number, worker or employer', '目前沒有來台申請程序。': 'No Taiwan application process yet.', '需求媒合進度': 'Job matching progress',
  '從建立需求、查看指定人選，到安排面試與錄用，都可以在需求單追蹤。': 'Track each job order from creation and designations through interviews and hiring.',
  '需求單': 'Job orders', '待查看指定': 'Designations to review', '面試安排中': 'Interviews scheduled', '已錄用': 'Hired',
  '需求已建立': 'Order created', '仲介受理': 'Agency received', '收到指定': 'Designations received', '完成錄用': 'Hiring complete',
  '錄用人選會建立正式申辦案件；確認前請先核對人選與需求。': 'Hiring a candidate creates an application case. Verify the candidate and job requirements before confirming.',
  '尚未建立需求單。前往「我的需求」開始建立需求。': 'No job orders yet. Go to My requests to create one.',
  '台灣仲介工作摘要': 'Taiwan agency overview', '菲律賓仲介工作摘要': 'Philippines agency overview', '追蹤所屬雇主、需求單與申辦案件。': 'Track assigned employers, job orders, and application cases.',
  '查看收到的工作需求、指定工作者，並追蹤審核中的文件。': 'Review incoming job orders, designate workers, and track documents under review.',
  '相關案件': 'Related cases', '媒合中需求': 'Open job orders', '待面試指定': 'Designations awaiting interview', '未完成待辦': 'Open tasks',
  '查看雇主與需求單': 'View employers and job orders', '查看需求與指定流程': 'View job orders and designations', '處理必要文件': 'Process required documents',
  '更新來台程序': 'Update application process', '前往工作清單': 'Open work list',
  '使用 LINE 授權確認身分': 'Authorize with LINE to verify your identity',
  '登入後選擇會員類型；工作者、雇主及仲介需選擇所屬仲介': 'After signing in, choose your member type and agency (if applicable)',
  '送出後等待管理者審核；核准前不會開放案件資料': 'Wait for administrator approval; case data is unavailable until approved',
  '文件已上傳，已送交審核。': 'Document uploaded and submitted for review.',
  '已退回文件並通知工作者補件。': 'Document returned; the worker has been notified to provide corrections.',
  '文件已核准。': 'Document approved.', '申請程序已儲存。': 'Application progress saved.',
  '雇主資料已更新。': 'Employer information updated.', '工作者資料已更新。': 'Worker information updated.',
  '已新增工作者。': 'Worker added.', '工作者狀態已更新。': 'Worker status updated.',
  '已從仲介移除工作者。': 'Worker removed from the agency.', '文件適用狀態已更新。': 'Document applicability updated.',
  '案件狀態已更新。': 'Case status updated.', '需求單已建立並送交所屬仲介。': 'Job order created and sent to your agency.',
  '需求單已更新。': 'Job order updated.', '已刪除需求單。': 'Job order deleted.',
  '已送出指定人選。': 'Candidate designation submitted.', '面試狀態已更新。': 'Interview status updated.', '錄用人選': 'Hire candidate', '確認錄用': 'Confirm hire', '確認未錄用': 'Confirm not hired', '處理中…': 'Working…', '關閉確認': 'Close confirmation', '關閉訊息': 'Dismiss message', '錄用後會建立正式申辦案件，台灣仲介與菲律賓仲介會在「來台程序」看到這件案件並開始辦件。': 'Hiring creates a formal application case. The Taiwan and Philippine agencies will see it in “Taiwan application process” and start processing.', '這位人選會標記為未錄用，不會建立案件；需求單仍可繼續挑選其他人選。': 'This candidate will be marked as not hired and no case is created. You can keep choosing other candidates for this job order.', '更新面試結果失敗，請稍後再試。': 'Could not update the interview result. Please try again later.',
  '履歷填寫進度': 'Resume completion',
  '已填寫 ': 'Completed ', ' 個章節': ' sections',
  '關閉補件原因視窗': 'Close correction reason dialog',
  'intake': 'Intake', 'matching': 'Matching', 'documents': 'Documents', 'medical_training': 'Training',
  'application': 'OEC and visa', 'hired': 'Hired', 'arrangement': 'Arrival medical and Taiwan documents', 'completed': 'Completed', '項待辦': ' tasks',
  '待我審核的文件': 'Documents awaiting my review', '份文件等待審核': ' documents awaiting review', '前往審核': 'Review documents',
  '目前沒有待審文件。': 'No documents awaiting review.', '審核文件': 'Review document', '查看案件': 'View case',
  '清除全部篩選': 'Clear all filters', '案件階段': 'Case stage', '全部階段': 'All stages',
  '下一步：': 'Next step: ', '目前階段：': 'Current stage: ', '｜整體狀態：': ' | Overall status: ',
  '目前階段（依文件、體檢與訓練進度）': 'Current stage (based on documents, medical, and training)',
  '文件進度': 'Document progress', '份待審 · ': ' awaiting review · ', '份必要文件待收': ' required documents missing',
  '申請程序': 'Application steps', '尚未開始': 'Not started', '完成：': 'Completed: ', '開始：': 'Started: ',
  '退回文件並要求補件': 'Return document and request corrections', '工作者會看到這段說明，請具體指出需要修正或補交的內容。': 'The worker will see this note. Specify what needs to be corrected or provided.',
  '常用補件原因': 'Common correction reasons', '補件原因（必填）': 'Correction reason (required)', '請填寫補件原因。': 'Enter a correction reason.',
  '檔案模糊，請重新上傳清晰版本': 'The file is unclear. Please upload a clearer copy.',
  '資料不完整，請補齊缺漏內容': 'Information is incomplete. Please provide the missing details.',
  '檔案格式錯誤，請重新上傳 PDF、JPG 或 PNG': 'The file format is incorrect. Please upload a PDF, JPG, or PNG.',
  '文件已過期，請提供有效文件': 'The document has expired. Please provide a valid document.',
  '退回並通知': 'Return and notify',
  '尚無一般會員帳號': 'No member accounts yet', '會員登入並申請類型後會列於此，管理者可審核並指派所屬資料。': 'Members appear here after applying for a type; administrators can review and assign their records.',
  '尚無操作紀錄': 'No activity yet', '新增或更新案件資料後，操作歷程會顯示在這裡。': 'Activity appears here after cases are created or updated.',
  '人力案件操作歷程': 'HR case activity', '文件審核、進度變更與文件存取都會記錄在這裡。': 'Document reviews, progress changes, and document access are recorded here.',
  '會員可申請工作者、雇主或仲介類型；管理者審核並指定所屬資料後才會啟用對應權限。': 'Members can apply as a worker, employer, or agency. Access starts after an administrator reviews and assigns the relevant record.',
  '會員': 'Member', '登入 Email': 'Sign-in email', '申請類型': 'Requested type', '會員類型': 'Member type', '所屬資料': 'Assigned record',
  '操作': 'Actions', '編輯資料': 'Edit details', '編輯': 'Edit', '審核已完成': 'Review complete', '核准': 'Approve', '退回': 'Return',
  '編輯仲介': 'Edit agency', '仲介名稱': 'Agency name', '仲介類型': 'Agency type', '所屬台灣仲介': 'Taiwan agency',
  '所屬菲律賓仲介': 'Philippines agency', '聯絡人': 'Contact',
  '聯絡電話': 'Phone', '電話': 'Phone', '地址': 'Address', '姓名': 'Name', '國籍': 'Nationality',
  '會員名稱': 'Member name', '初始密碼（至少 10 字元）': 'Initial password (at least 10 characters)',
  'LINE User ID（選填）': 'LINE User ID (optional)', 'LINE User ID': 'LINE User ID', '所屬仲介': 'Assigned agency',
  '選擇要申請的會員類型': 'Choose a member type', '選擇會員類型與所屬仲介': 'Choose a member type and agency', '會員類型審核': 'Member type review', '申請已送出，等待管理者審核': 'Application submitted. Awaiting administrator review.',
  '申請所屬仲介': 'Requested agency', '請選擇仲介': 'Select an agency',
  '管理者會審核你的身分及所選仲介；核准前不會開放案件或會員資料。': 'An administrator will review your identity and selected agency. Case and member data remain unavailable until approval.',
  '管理者核准並指派所屬資料後，你就能使用對應的會員工作區。': 'You can access the matching workspace after an administrator approves and assigns your record.',
  '送出後會由管理者確認身分並指派所屬資料。審核完成前不會開放案件或會員資料。': 'An administrator will verify your identity and assign a record. Case and member data stay unavailable until approval.',
  '送出審核申請': 'Submit for review', '送出中…': 'Submitting…', '尚未選擇': 'Not selected', '工作者工作區': 'Worker workspace',
  '雇主工作區': 'Employer workspace', '仲介工作區': 'Agency workspace', '僅顯示與此帳號關聯的資料': 'Only data linked to this account is shown',
  '我的案件': 'My cases', '關聯工作者': 'Linked workers', '雇主': 'Employers', '案件雇主': 'Case employers',
  '可媒合與所屬工作者': 'Available and assigned workers', '我的工作者資料': 'My worker record',
  '案件文件進度': 'Case document progress', '案件待辦': 'Case tasks', '目前沒有關聯案件。': 'No cases are linked to this account.',
  '所屬工作者': 'Assigned workers', '所屬雇主': 'Assigned employers', '我的雇主資料': 'My employer records', '雇主': 'Employer',
  '必要文件與審核': 'Required documents & review', '赴台申請程序': 'Taiwan application process', '檢視': 'View', '不適用': 'Not applicable',
  '待收件': 'Awaiting submission', '待審核': 'Awaiting review', '已合格': 'Approved', '退件待修正': 'Correction required', '確認適用': 'Mark applicable', '標示不適用': 'Mark not applicable',
  '核准文件': 'Approve document', '退回補件': 'Return for correction', '補件原因：': 'Correction reason: ', '重新上傳': 'Resubmit', '上傳文件': 'Upload document',
  '辦件／開始日': 'Application / start date', '完成／出件日': 'Completion / issue date', '訓練開始日': 'Training start date', '訓練完成日': 'Training completion date',
  '預定入境日期': 'Expected arrival date', '實際入境日期': 'Actual arrival date', '儲存中…': 'Saving…', '備註': 'Notes',
  '新護照': 'New passport', '舊護照': 'Old passport', 'ARC': 'ARC', '國民身分證（EgovPH下載）': 'National ID (download from EgovPH)',
  'PSA出生證明（附收據）': 'PSA birth certificate with receipt', 'PSA結婚證明（附收據）': 'PSA marriage certificate with receipt',
  '子女PSA出生證明（附收據）': 'Child PSA birth certificate with receipt', 'PSA CENOMAR': 'PSA CENOMAR', 'CAV／NC2 TESDA': 'CAV / NC2 TESDA',
  'NBI（確認有效期限）': 'NBI (check expiry)', 'E-registration（建立線上資料）': 'E-registration (create online)', '照片（2x2 16張及護照尺寸2張）': '16 2x2 photos and 2 passport-size photos',
  'Voter ID／Voter Certificate': 'Voter ID / Voter Certificate', 'SSS contribution': 'SSS contribution', '體檢 Medical': 'Medical examination', 'LCR Form 1-A': 'Local Civil Registry Form 1-A',
  'DMW Info Sheet': 'DMW information sheet', 'Health Card': 'Health card', 'BOI旅行紀錄（單身及已婚）': 'BOI travel records (single and married)', '出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）': 'Late birth registration (over 10 years): baptismal certificate or school records if not baptized', 'TIN ID': 'TIN ID',
  '曾在台灣工作者': 'Previously worked in Taiwan', '已婚者': 'If married', '有子女者': 'If the applicant has children', '未婚者': 'If single', '曾在海外工作者': 'Previously worked abroad', '出生登記逾10年補登者': 'Birth registration was filed more than 10 years late',
  '文件寄達菲律賓': 'Documents received in the Philippines', '個人文件與證件確認': 'Personal documents and IDs verified', 'PDOS 簽立文件': 'PDOS documents signed', '體檢 MED': 'Medical examination (MED)', 'ACCR 入件': 'ACCR filed', 'ACCR 出件': 'ACCR released', 'National ID': 'National ID', 'UMID': 'National ID', '訓練（60 日）': 'Training (60 days)', 'OWWA（7 日）': 'OWWA (7 days)', 'VISA（7 日）': 'Visa (7 days)', 'OEC（4 日）': 'OEC (4 days)', '預定入境': 'Expected arrival', '實際入境': 'Actual arrival',
  '文件上傳': 'Document upload', '我的資料': 'My profile', '相關雇主': 'Related employers', '編輯工作者': 'Edit worker',
  '儲存工作者': 'Save worker', '返回工作者': 'Back to workers', '工作意向': 'Job preference',
  '審核中': 'Under review', '需補件': 'Additional documents required', '目前沒有可上傳的案件文件項目。': 'There are no case documents available to upload.','目前沒有所屬工作者。': 'No workers are assigned to this agency.',
  '無法載入會員資料': 'Unable to load member data', '載入中': 'Loading', '正在確認此帳號可存取的案件資料。': 'Checking which case data this account can access.',
  '無法讀取資料': 'Unable to load data', '儲存失敗': 'Save failed', '資料已儲存': 'Changes saved', '更新失敗': 'Update failed', '變更已儲存': 'Changes saved',
  '克雷迅人力仲介': 'Kolecion Employment Agency', '返回首頁': 'Back to home', '使用 LINE 登入': 'Continue with LINE', '使用 Google 登入': 'Continue with Google',
  '或使用會員帳號': 'Or sign in with a member account', '密碼': 'Password', '登入中…': 'Signing in…', '登入人力管理系統': 'Sign in to HR management',
  '帳號或密碼錯誤，或此會員帳號尚未啟用。': 'Invalid credentials or this member account is inactive.', '請選擇': 'Select',
  '新增案件': 'Add case', '新增雇主': 'Add employer', '新增工作者': 'Add worker', '新增仲介': 'Add agency', '新增會員帳號': 'Add member account',
  '儲存': 'Save', '儲存中': 'Saving…', '取消': 'Cancel', '登出': 'Sign out', '關閉': 'Close', '刪除帳號': 'Delete account', '預計日期': 'Expected date',
  '職類': 'Job type', '案件備註': 'Case notes', '案件詳情': 'Case details', '案件階段（依文件、體檢與訓練進度更新）': 'Case stage (updated from document, medical, and training progress)',
  '案件狀態': 'Case status', '承辦人': 'Staff member', '尚未指派': 'Unassigned', '儲存案件變更': 'Save case changes',
  '項未完成': ' incomplete', '案件活動': 'Case activity', '此案件尚無待辦事項。': 'No tasks for this case yet.', '新增': 'Add',
  '目前無法連接資料庫': 'Unable to connect to the database', '重新連線': 'Reconnect', '正在讀取管理資料…': 'Loading management data…',
  '克雷迅人力管理系統': 'Kolecion HR Management', '資料保存在本機 PostgreSQL': 'Data is stored in local PostgreSQL', '資料庫連線': 'Database connected',
  '等待連線': 'Waiting for connection', '重新整理資料': 'Refresh data', '開啟導覽': 'Open navigation', '關閉導覽': 'Close navigation',
  '更新案件': 'Update case', '搜尋案件編號、人員或職類': 'Search case number, people, or job type', '工作者與雇主資料只能各自指派給一個會員，同一間仲介可指派給多個會員。': 'Each worker and employer record can be assigned to one member; an agency can be assigned to multiple members.',
  '註冊克雷迅會員': 'Register for Kolecion HR', '使用 LINE 確認身分，登入後選擇工作者、雇主或仲介類型送交審核。': 'Verify your identity with LINE, then choose worker, employer, or agency membership and submit it for review.',
  '使用 LINE 授權並繼續註冊': 'Authorize LINE and continue registration',
  '媒合需求單': 'Job Orders', '會員聊天室': 'Member Chat', '機構群組與案件群組': 'Agency and Case Chats', '需求 #': 'Order #', '人': 'workers', '· 轉交': '· Forwarded to',
  '工作需求單': 'Job Orders', '需求歸屬仲介機構；可選由該機構的業務負責，或不指定業務。': 'Each job order is assigned to an agency. You can select a representative at that agency or leave the assignment open.', '未填工作說明': 'No job details provided',
  '工作類型': 'Job type', '需求人數': 'Number of workers', '預計到職日期': 'Expected start date', '工作內容／條件': 'Job details and requirements',
  '選擇仲介機構（可複選）': 'Select agencies (you can choose more than one)', '指定業務（選填）': 'Assign a representative (optional)',
  '不指定業務': 'No representative assigned', '建立需求單並分派': 'Create and dispatch job order',
  '我的需求與指定人選': 'My Job Orders and Candidates', '需求狀態：': 'Order status: ', '尚未轉交': 'Not yet forwarded',
  '待面試': 'Interview pending', '已安排面試': 'Interview scheduled', '錄用': 'Hired', '未錄用': 'Not selected',
  '安排面試': 'Schedule interview', '錄用並建案件': 'Hire and create case', '待轉交的雇主需求': 'Employer Orders to Forward',
  '負責業務：': 'Assigned representative: ', '未指定，由機構分派': 'Unassigned; the agency will assign a representative',
  '轉交菲律賓仲介': 'Forward to Philippines agencies', '轉交選取仲介': 'Forward to selected agencies',
  '收到的工作需求與指定工作者': 'Work Orders and Worker Nominations', '承接機構：': 'Receiving agency: ', '（菲律賓仲介作業）': '(Philippines agency)',
  '台灣業務：': 'Taiwan representative (Broker): ', '指定所屬工作者': 'Select an agency worker', '選擇工作者': 'Select a worker',
  '未填意向': 'No preference listed', '指定說明': 'Designation notes', '指定給雇主面試': 'Designate for employer interview',
  '尚未指定': 'Not assigned', '已送出': 'Sent', '已額滿': 'Filled', '已取消': 'Cancelled', '仲介機構員工': 'Agency staff', '台灣仲介業務': 'Taiwan agency representative',
  '菲律賓仲介 Staff': 'Philippines agency staff', '所屬台灣仲介機構': 'Taiwan agency', '台灣仲介工作區': 'Taiwan Agency Workspace',
  '菲律賓仲介工作區': 'Philippines Agency Workspace', '業務': 'Representative', 'Broker': 'Broker', 'Staff': 'Staff',
  '仲介類型會員是仲介機構員工：台灣機構員工稱為「業務」，菲律賓機構員工稱為「Staff」。管理者將會員綁定所屬機構後，該機構可有多位員工帳號。': 'Agency members are employees of their assigned organization. Taiwan agency employees are called representatives; Philippines agency employees are called staff. Workers refer to a Taiwan representative as a broker. An agency can have multiple employee accounts.',
  '此會員是所屬仲介機構的員工，可有多個員工帳號；台灣仲介公司員工為「台灣仲介」、菲律賓仲介公司員工為「菲律賓仲介」。': 'This member is an employee of the assigned agency. An agency can have multiple employee accounts. Taiwan agency employees are shown as "Taiwan agency" and Philippines agency employees as "Philippines agency".',
  '機構群組供同機構員工聯繫；案件群組依案件關係開放給業務、工作者與雇主。': 'Agency chats are for employees at the same agency. Case chats are available to the assigned Taiwan representative, worker, and employer.',
  '提醒': 'Reminders', '需要留意': 'Needs attention', '聊天室未讀': 'Unread chats', '近期案件日期': 'Upcoming case dates',
  '目前沒有未讀訊息或近期重要日期。': 'No unread messages or upcoming case dates.', '有新訊息': 'New messages', '今天': 'Today',
  '天後': 'days from now', '逾期': 'Overdue',
  '重新整理': 'Refresh', '正在載入聊天室…': 'Loading chats…', '目前沒有可參與的聊天室。案件建立後會自動建立案件群組，仲介機構可使用機構內部群組。': 'No chats are available yet. Case chats are created when a case is opened. Agency employees can use their agency chat.',
  '聊天室清單': 'Chat list', '機構群組': 'Agency chat', '案件群組': 'Case chat', '機構內部聊天室': 'Agency staff chat', '案件對話': 'Case conversation',
  '最近 200 則訊息': 'Latest 200 messages', '尚無訊息，送出第一則訊息開始討論。': 'No messages yet. Send the first message to start the conversation.',
  '輸入訊息…': 'Write a message…', '送出': 'Send', '送出中': 'Sending…', '訊息不可空白，且最多 3000 字。': 'Messages cannot be empty and must be 3,000 characters or fewer.',
  '無法讀取聊天室，請稍後再試。': 'Could not load chats. Please try again.', '訊息未能送出，請稍後再試。': 'Message could not be sent. Please try again.',
  '你沒有權限查看此聊天室。': 'You do not have permission to view this chat.', '你沒有權限在此聊天室發言。': 'You do not have permission to send messages in this chat.', '聊天室編號不正確。': 'Invalid chat ID.',
  '訊息格式不正確。': 'Invalid message format.', '請從本站提交資料。': 'Please submit this form from the website.',
  '案件進度': 'Case progress',
  '初步文件審核（LCR Form 1-A、PSA 出生證明、護照三項中有兩項核准）通過後，由訓練中心安排訓練，其他文件可同時備齊；訓練完成後由菲律賓仲介辦理 OEC 與簽證；抵台後由台灣仲介安排體檢並辦理在台文件。': 'Once the initial document review is passed (any two of LCR Form 1-A, PSA birth certificate and passport are approved), the training center schedules training while the remaining documents can still be completed; after training the Philippine agency handles the OEC and visa; after arrival the Taiwan agency arranges the medical exam and in-Taiwan documents.',
  '必要文件': 'Required documents',
  '已備齊': 'Complete',
  '尚無文件': 'No documents',
  '文件有變動': 'Documents changed',
  '到期提醒': 'Expiry reminders', '體檢即將過期': 'Medical exam expiring soon', '體檢已過期': 'Medical exam expired',
  '核准函（合約）即將到期': 'Approval letter (contract) expiring soon', '核准函（合約）已到期': 'Approval letter (contract) expired',
  '初審已通過': 'Initial review passed', '初審有變動': 'Initial review changed', '初審文件': 'Initial-review document',
  '訓練中心負責': 'Training center',
  '菲律賓仲介負責': 'Philippine agency',
  '台灣仲介負責': 'Taiwan agency',
  'OEC／簽證': 'OEC / Visa',
  '抵台體檢': 'Arrival medical exam',
  '在台文件': 'Documents in Taiwan',
  '階段與下一步': 'Stage and next step',
  '簽證': 'Visa',
  '入國通報': 'Entry notification',
  '勞健保加保': 'Labor and health insurance enrollment',
  '居留證 ARC': 'Residence permit (ARC)',
  '待辦理': 'To do',
  '尚未入境': 'Not yet arrived',
  'OEC 與簽證': 'OEC and visa',
  '抵台體檢與在台文件': 'Arrival medical exam and documents',
  '由訓練中心安排訓練': 'Training center schedules training',
  '由菲律賓仲介辦理 OEC 與簽證': 'Philippine agency handles OEC and visa', '已錄用，等待工作者入境台灣': 'Hired, waiting for the worker to arrive in Taiwan',
  '由台灣仲介安排抵台體檢並辦理在台文件': 'Taiwan agency arranges the arrival medical exam and handles in-Taiwan documents',
  '建立案件後可追蹤案件進度。': 'Create a case to track case progress.',
  '目前階段（依文件、訓練、OEC／簽證與抵台進度）': 'Current stage (based on documents, training, OEC/visa, and arrival progress)',
  '訓練安排': 'Training schedule',
  '訓練狀態': 'Training status',
  '更新狀態': 'Update status',
  '尚未安排': 'Not scheduled',
  '訓練中': 'In training',
  '工作者的初步文件審核（LCR Form 1-A、PSA 出生證明、護照三項中有兩項核准）通過後，會出現在這裡，由訓練中心安排訓練；其他文件可以同時繼續備齊。訓練完成後，由菲律賓仲介辦理 OEC 與簽證。': 'Workers appear here once the initial document review is passed (any two of LCR Form 1-A, PSA birth certificate and passport are approved), and the training center schedules their training while the other documents can still be completed. After training, the Philippine agency handles the OEC and visa.',
  '目前沒有初審通過、可安排訓練的工作者。': 'There are no workers who have passed the initial document review and are ready for training.',
};
const EN_EXTRA = {
  // 第三輪第 15 項：表單複製預填與草稿保存。
  '複製上一張需求單': 'Copy previous job order',
  '已帶入上一張需求單的被照顧人與條件，送出前可修改；預計到職日期與發文日未複製。': 'Copied the care recipient and requirements from the previous job order. You can edit them before submitting; the expected start date and approval letter issue date were not copied.',
  '尚有未儲存內容，確定關閉？草稿會保留，下次開啟新增工作者時自動還原。': 'You have unsaved changes. Close anyway? Your draft will be kept and restored next time you open Add worker.',
  '尚有未儲存內容，確定關閉？未儲存的修改將遺失。': 'You have unsaved changes. Close anyway? Unsaved edits will be lost.',
  '關閉表單': 'Close form',
  '已還原未送出的草稿，送出成功後會清除；照片不會保存。': 'Restored your unsent draft. It will be cleared after you submit; the photo is not saved in the draft.',
  '已還原未送出的草稿，送出成功後會清除；密碼不會保存。': 'Restored your unsent draft. It will be cleared after you submit; the password is not saved in the draft.',
  '授課老師必須持有該課程對應的證照。課程、老師與招生人數已依上一班預填，結訓日會依上一班天數推算，都可修改。': 'The teacher must hold the certification for this course. Course, teacher and capacity are prefilled from the previous class, and the end date is estimated from its length. You can change them all.',
  // 第三輪：確認框按鈕重述動詞（hrConfirm confirmLabel）的英文對照。
  '刪除需求單': 'Delete job order', '刪除雇主': 'Delete employer', '刪除案件': 'Delete case', '刪除仲介機構': 'Delete agency',
  '刪除申請': 'Delete application', '清除履歷': 'Clear resume', '拒絕申請': 'Reject application',
  '解除認證': 'Revoke certification', '撤回申請': 'Withdraw application', '登記訂金': 'Record deposit',
  '清除全部篩選': 'Clear all filters', '清除搜尋': 'Clear search', '清除篩選': 'Clear filters',
  '姓名：': 'Name: ', '國籍：': 'Nationality: ', '電話：': 'Phone: ', '工作意向：': 'Job preference: ', '承接機構：': 'Receiving agency: ', '台灣業務：': 'Taiwan representative (Broker): ', '負責業務：': 'Assigned representative: ', '申請類型：': 'Requested type: ', '需求狀態：': 'Order status: ',
  '文件收件與審核': 'Document receipt and review', '體檢與訓練進度': 'Medical and training progress',
  'LINE User ID（選填）': 'LINE User ID (optional)',
  '管理者核准並指派所屬資料後，你就能使用對應的會員工作區。': 'You can access your workspace after an administrator approves and assigns your record.', '送出後會由管理者確認身分並指派所屬資料。審核完成前不會開放案件或會員資料。': 'An administrator will verify your identity and assign a record. Case and member data stay unavailable until approval.',
  '無法載入會員資料': 'Unable to load member data', '正在確認此帳號可存取的案件資料。': 'Checking which case data this account can access.', '目前沒有可上傳的案件文件項目。': 'There are no case documents available to upload.',
  '無法讀取會員資料': 'Could not load member data', '申請送出失敗': 'Could not submit the request', '登入失敗': 'Sign-in failed',
  '案件建立時會新增完整收件清單；其他文件可在這裡新增。': 'A complete document checklist is created with each case. Add other documents here.',

  '案件建立時會新增護照與 PSA 前置文件；其他文件可在這裡新增。': 'Passport and PSA requirements are added with each case. Add other documents here.',
  '預定入境日期': 'Expected arrival date', '實際入境日期': 'Actual arrival date',
  '申請已送出，等待管理者審核': 'Request submitted. Awaiting administrator review.', '變更類型': 'Change type', '會員類型審核': 'Member type review', '選擇要申請的會員類型': 'Choose a member type', '送出審核申請': 'Submit for review', '送出中…': 'Submitting…',
  '目前沒有待處理提醒': 'No alerts right now', '待辦受阻或逾期時會列在這裡。': 'Blocked or overdue tasks will appear here.',
  '體檢 Medical': 'Medical examination', '曾在台灣工作者': 'Previously worked in Taiwan', '已婚者': 'If married', '有子女者': 'If the applicant has children', '未婚者': 'If single', '曾在海外工作者': 'Previously worked abroad', '出生登記逾10年補登者': 'Birth registration filed more than 10 years late',

  '系統管理者': 'System administrator', '仲介管理者': 'Agency administrator', '管理者權限': 'Administrator permissions', '一般會員': 'Regular member', '請選擇仲介機構': 'Select an agency', '所屬仲介機構（仲介管理者必填）': 'Assigned agency (required for agency administrators)', '仲介管理者須是所屬機構的仲介會員，只能管理該機構資料；系統管理者可管理全站。': 'Agency administrators must be agency members and can manage only their agency. System administrators can manage the entire site.', '仲介管理者須是該機構的仲介會員，只能管理該機構資料；只有 ENV 綁定的 LINE 最高管理者可指派系統管理者身分。': 'Agency administrators must be agency members and can manage only their agency. Only LINE IDs configured in the environment can assign system administrator access.', '變更工作者或雇主會員的仲介會同步更新其工作者／雇主資料；仲介管理者僅適用仲介會員。系統管理者權限只能由 ENV 綁定的 LINE 最高管理者設定。': 'Changing an employer or worker member’s agency also updates its linked record. Agency administrator scope applies only to agency members; only the configured root LINE administrators can grant system administrator access.', '系統管理者可管理全站。': 'System administrators can manage the entire site.', '只有系統管理者可以調整管理者權限。': 'Only system administrators can change administrator permissions.', '只有 ENV 綁定的 LINE 最高管理者可指派系統管理者身分。': 'Only LINE IDs configured in the environment can assign system administrator access.', '系統管理者擁有全站最高權限且不需綁定仲介；只有 ENV 綁定的 LINE 最高管理者可指派此身分。': 'System administrators have full access without an agency. Only LINE IDs configured in the environment can assign this role.', '管理者可變更會員類型。': 'Administrators can change the member type.', '工作區': 'Workspace', '所屬案件': 'Assigned cases', '所屬工作者與申辦進度': 'Assigned workers and application progress',
  '尚無媒合需求單': 'No job orders yet', '尚無指定': 'No candidates designated yet', '尚無訊息，送出第一則訊息開始討論。': 'No messages yet. Send the first message to start the conversation.',
  '建立雇主與工作者資料後，即可新增案件。': 'Create employer and worker records before adding a case.', '建立仲介後可將工作者或雇主指派給所屬仲介。': 'Create an agency to assign workers or employers to it.',
  '新增第一筆案件後，案件進度會顯示在這裡。': 'Case progress will appear here after you add the first case.', '新增工作者後可建立案件並追蹤進度。': 'Add workers to create cases and track progress.', '新增或更新案件資料後，操作歷程會顯示在這裡。': 'Activity appears here after case records are created or updated.',
  '尚未指派台灣仲介': 'No Taiwan agency assigned', '尚未指派菲律賓仲介': 'No Philippines agency assigned', '尚未轉交菲律賓仲介': 'Not forwarded to a Philippines agency', '未指定業務': 'No representative assigned', '雇主未指定': 'No employer assigned', '尚未媒合': 'Not matched yet', '待護照／PSA': 'Waiting for passport / PSA documents',
  '工作者姓名': 'Worker name', '工作者 Email': 'Worker email', '案件相關工作者': 'Case worker', '所屬台灣仲介業務': 'Taiwan agency representative', '台灣仲介業務': 'Taiwan agency representative',
  '個人文件確認日期': 'Personal documents verified on', '護照確認日期': 'Passport verified on', '文件到達日期': 'Document received on', '文件名稱': 'Document name', '文件收件': 'Document receipt', '入件日期': 'Filing date', '出件日期': 'Release date', '辦理日期': 'Processing date', '配工／面試日期': 'Placement / interview date', '體檢日期': 'Medical examination date', '收件備註': 'Receipt notes', '文件版本': 'Document version', '文件要求': 'Document requirement', '文件處理': 'Document processing', '文件預覽': 'Document preview',
  '文件審核失敗': 'Document review failed', '上傳中…': 'Uploading…', '儲存工作者資料失敗': 'Could not save worker details', '儲存雇主資料失敗': 'Could not save employer details', '儲存申請程序失敗': 'Could not save application step', '儲存仲介': 'Save agency', '刪除工作者失敗': 'Could not delete worker', '刪除失敗，請確認網路連線後再試。': 'Delete failed. Check your connection and try again.', '更新工作者狀態失敗': 'Could not update worker status', '更新所屬仲介失敗': 'Could not update assigned agency', '更新文件適用狀態失敗': 'Could not update document applicability', '更新案件狀態失敗': 'Could not update case status', '更新雇主狀態失敗': 'Could not update employer status', '更新面試結果失敗': 'Could not update interview result', '提醒暫時無法載入': 'Reminders are temporarily unavailable',
  '管理者可將會員變更為其他類型。': 'Administrators can change a member’s type.', '會員登入並申請類型後會列於此，管理者可審核並指派所屬資料。': 'Members appear here after applying for a type. Administrators can review and assign their records.', '使用人力仲介管理系統專用帳號登入。': 'Sign in with an account created for the HR management system.',
  '請輸入補件原因，申請人會看到這段說明。': 'Enter a correction reason. The applicant will see this note.', '請輸入退回原因，工作者會看到這段說明。': 'Enter a return reason. The worker will see this note.', '補件說明（選填）': 'Correction notes (optional)',
  '開啟群組可查看群組會員，點選會員即可開始單獨聊天。': 'Open a group to view its members, then select a member to start a private chat.',
  '仲介機構': 'Agency', '仲介機構員工': 'Agency staff', '會員帳號': 'Member account', '會員資料': 'Member details', '登入 Email': 'Sign-in email',
  '查看資料': 'View details', '查看進度': 'View progress', '關閉工作者表單': 'Close worker form', '關閉工作者資料': 'Close worker details', '關閉進度視窗': 'Close progress window', '關閉刪除確認': 'Close delete confirmation', '關閉訊息': 'Close message',
  '確認適用': 'Mark as applicable', '標示不適用': 'Mark as not applicable', '等待文件審核': 'Waiting for document review', '尚未收件': 'Not received yet', '待收件': 'Awaiting submission', '待審核': 'Awaiting review', '已合格': 'Approved', '退件待修正': 'Returned for correction',
  '已放行': 'Cleared', '尚未設定': 'Not set', '資料僅供授權帳號查閱。': 'Data is available to authorized accounts only.', '請確認 Docker PostgreSQL 與網站服務正在執行。': 'Make sure Docker PostgreSQL and the website service are running.',
  '預定入境': 'Expected arrival', '實際入境': 'Actual arrival', '訓練開始日': 'Training start date', '訓練完成日': 'Training completion date', '完成／出件日': 'Completion / release date',
  '台灣': 'Taiwan', '菲律賓': 'Philippines', '雇主類型': 'Employer type', '新增雇主': 'Add employer', '新增會員帳號': 'Add member account', '新增仲介': 'Add agency',
  '新增': 'Add', '編輯雇主': 'Edit employer', '編輯工作者': 'Edit worker', '編輯資料': 'Edit details', '編輯': 'Edit', '儲存工作者': 'Save worker', '儲存雇主': 'Save employer', '取消': 'Cancel', '儲存': 'Save', '儲存中…': 'Saving…', '送出': 'Send', '送出中': 'Sending…', '關閉': 'Close', '登出': 'Sign out',
  '姓名': 'Name', '備註': 'Notes', '說明': 'Description', '期限': 'Due date', '分類': 'Category', '狀態／備註': 'Status / notes',
  '案件管理': 'Case management', '案件': 'Case', '案件備註': 'Case notes', '案件狀態': 'Case status', '案件對話': 'Case conversation', '案件文件進度': 'Case document progress', '案件待辦': 'Case tasks', '文件': 'Documents', '文件上傳': 'Document upload', '文件上傳失敗': 'Document upload failed', '新增文件要求': 'Add document requirement', '上傳文件': 'Upload document', '重新上傳': 'Upload again', '待審文件': 'Documents pending review',
  '確認錄用並建立正式申辦案件？': 'Confirm hiring and create an application case?', '安排此人選面試？': 'Schedule an interview for this candidate?', '確認未錄用此人選？': 'Confirm this candidate was not selected?', '媒合中': 'Matching', '待面試': 'Interview pending', '已安排面試': 'Interview scheduled', '錄用': 'Hired', '未錄用': 'Not selected', '已額滿': 'Filled', '已取消': 'Cancelled',
  '單獨聊天': 'Private chat', '私訊': 'Private message', '群組會員': 'Group members', '機構群組': 'Agency group', '案件群組': 'Case group', '機構內部聊天室': 'Agency chat', '會員聊天室': 'Member chat', '聊天室': 'Chat', '聊天室清單': 'Chat list', '無法載入聊天室': 'Could not load chats', '無法載入訊息': 'Could not load messages', '無法開啟私訊': 'Could not open private chat',
  '會員類型': 'Member type', '會員名稱': 'Member name', '所屬資料': 'Assigned record', '所屬工作者': 'Assigned workers', '所屬雇主': 'Assigned employers', '所屬仲介': 'Assigned agency', '所屬台灣仲介': 'Assigned Taiwan agency', '所屬菲律賓仲介': 'Assigned Philippines agency', '會員': 'Member', '仲介': 'Agency', '雇主': 'Employer', '工作者': 'Worker', '管理者': 'Administrator', '業務': 'Representative', '承辦人': 'Staff member', '仲介類型': 'Agency type',
  '啟用': 'Active', '停用': 'Inactive', '啟用帳號': 'Activate account', '停用帳號': 'Deactivate account', '待管理者指派': 'Awaiting administrator assignment', '審核／指派': 'Review / assign', '審核已完成': 'Review complete', '更新失敗': 'Update failed', '資料已儲存': 'Changes saved', '變更已儲存': 'Changes saved',
  '尚無工作者資料': 'No worker records yet', '尚無雇主資料': 'No employer records yet', '尚無案件資料': 'No case records yet', '尚無案件': 'No cases yet', '尚無仲介機構': 'No agencies yet', '尚無工作待辦': 'No tasks yet', '尚無操作紀錄': 'No activity yet', '尚無承辦人資料': 'No staff records yet', '尚無一般會員帳號': 'No member accounts yet', '尚無所屬工作者。': 'No workers assigned to this agency.', '目前沒有所屬工作者。': 'No workers assigned to this agency.', '找不到符合的案件': 'No matching cases', '找不到符合的待辦': 'No matching tasks', '請調整搜尋條件。': 'Try adjusting your search.',
  '工作需求單': 'Job order', '需求 #': 'Order #', '需求人數': 'Number of workers', '工作類型': 'Job type', '工作內容／條件': 'Job details and requirements', '預計到職日期': 'Expected start date', '預計日期': 'Expected date', '建立需求單並分派': 'Create and dispatch job order', '我的需求與指定人選': 'My job orders and candidates', '待轉交的雇主需求': 'Employer orders to forward', '收到的工作需求與指定工作者': 'Received job orders and worker nominations', '轉交選取仲介': 'Forward to selected agencies', '指定給雇主面試': 'Designate for employer interview', '選擇工作者': 'Select a worker', '指定說明': 'Designation notes',
  '登入人力管理系統': 'Sign in to HR management', '登入中…': 'Signing in…', '使用 LINE 登入': 'Sign in with LINE', '使用 Google 登入': 'Sign in with Google', '註冊克雷迅會員': 'Register for Kolecion HR', '返回首頁': 'Back to home', '重設密碼（選填，至少 10 字元）': 'Reset password (optional, at least 10 characters)', '初始密碼（至少 10 字元）': 'Initial password (at least 10 characters)',
  '提醒': 'Reminders', '近期案件日期': 'Upcoming case dates', '聊天室未讀': 'Unread chats', '基本資料待補': 'Incomplete profiles', '履歷尚未完成': 'Resume incomplete', '基本資料未完成': 'Basic information incomplete', '補資料': 'Complete', '待補：': 'Missing: ', '國籍': 'Nationality', '聯絡電話': 'Phone number', '工作意向': 'Job preference', '出生日期': 'Date of birth', '性別': 'Gender', '出生地': 'Place of birth', '地址': 'Address', '身高': 'Height', '體重': 'Weight', '婚姻狀況': 'Marital status', '教育程度': 'Education level', '語言能力': 'Languages', '是否曾在海外工作': 'Worked abroad', '雇主名稱': 'Employer name', '聯絡人': 'Contact person', '電話': 'Phone', 'Email': 'Email', '仲介名稱': 'Agency name', '國家／地區': 'Country / region', '目前沒有未讀訊息、近期重要日期或待補資料。': 'No unread messages, upcoming dates, or incomplete profiles.', '今天': 'Today', '已完成': 'Completed', '已安排': 'Scheduled', '未安排': 'Not scheduled', '進行中': 'In progress', '暫停': 'On hold', '結案': 'Closed', '未設定': 'Not set', '未指派': 'Unassigned', '未指定': 'Unassigned', '其他': 'Other', '家庭幫傭': 'Domestic helper', '家庭看護': 'Caretaker', '工廠': 'Factory', '工廠技術工': 'Factory technician',
  '核准函': 'Approval letter', '雇主文件': 'Employer documents',
  '高中': 'High School', '高中畢業': 'Senior High School Diploma (SHS)', '副學士 / 專科學位': 'Associate Degree (A.A. / A.S.)', '學士學位（大學畢業）': "Bachelor's Degree (B.A. / B.S.)",
  '碩士學位': "Master's Degree (M.A. / M.S. / MBA)", '博士學位': 'Doctoral Degree / PhD (Ph.D. / Ed.D.)',
};
const EN_MORE = {
  '雇主資料': 'Employer records',
  '尚未填寫，請由仲介管理者在下方「仲介機構資料」補上': 'Not provided yet. An agency administrator can add it under “Agency profile” below.',
  '前置': 'Prep', '入境': 'Arrival', '前置作業': 'Preparation', 'VISA 路線（簽證）': 'VISA route', 'OEC 路線（出境許可）': 'OEC route (exit clearance)', '入境與在台文件': 'Arrival & Taiwan documents',
  '配工、雇主核准函（送件、收到、寄送菲律賓）、護照與個人文件、體檢；簽證與 OEC 兩條路線都會用到。': 'Matching, the employer approval letter (submission, receipt, mailing to the Philippines), passport and personal documents, and the medical exam; used by both the VISA and OEC routes.',
  'ACCR 引進權、核准函與合約、工資切結書認證，以及簽證。': 'ACCR work permit, approval letter and contract, wage affidavit attestation, and the visa.',
  'OEC 路線的項目：訓練、PDOS、OWWA、OEC，以及機票與出境。': 'OEC route items: training, PDOS, OWWA, OEC, and the air ticket and departure.',
  '預定與實際入境日期，以及入國通報、勞健保加保與居留證。': 'Expected and actual entry dates, entry notification, labor and health insurance enrollment, and the residence permit.',
  '被退回，請補件': 'Returned — please resubmit',
  '被退回': 'Returned',
  '待上傳': 'To upload',
  '全部': 'All',
  '搜尋工作者': 'Search workers',
  '目前沒有符合的文件。': 'No matching documents.',
  '查看舊版本': 'View earlier versions',
  '文件齊全': 'All documents in',
  '文件狀態篩選': 'Filter by document status',
  '已核准／適用文件': 'Approved / applicable documents',
  '履歷': 'Resume', '工作者履歷': 'Worker Resume', '尚未上傳照片': 'No photo uploaded yet', '可新增履歷內容與照片': 'Add resume details and a photo',
  '可由管理者建立並維護這位工作者的完整履歷。': 'An administrator can create and maintain this worker\'s full resume.',
  '尚未建立履歷': 'No resume yet', '已有履歷資料': 'Resume on file', '尚未設定工作意向': 'Job preference not set',
  '履歷照片僅接受 1.5 MB 以下的 JPG 或 PNG。': 'Resume photos must be JPG or PNG files under 1.5 MB.',
  '履歷照片請使用 JPG 或 PNG 格式（iPhone 請選擇「最相容」格式，或截圖後上傳）。': 'Please use a JPG or PNG resume photo. On iPhone, choose the "Most Compatible" format, or upload a screenshot.',
  '履歷照片檔案過大，請選擇小於 30 MB 的照片。': 'The resume photo file is too large. Please choose a photo under 30 MB.',
  '清除整份履歷': 'Clear Entire Resume', '無法讀取履歷照片。': 'Unable to load the resume photo.', '移除照片': 'Remove Photo',
  '重新裁切照片': 'Re-crop Photo', '關閉履歷': 'Close resume', '取消編輯': 'Cancel Editing', '家電操作補充': 'Appliance Operation Notes', '語言': 'Languages',
  '移除工作者': 'Remove Worker', '移除工作者失敗': 'Failed to remove the worker.', '關閉移除確認': 'Close removal confirmation',
  '移除失敗，請確認網路連線後再試。': 'Removal failed. Check your connection and try again.',
  '姓氏': 'Surname', '名字': 'Given name', '中間名': 'Middle name', '請填寫其他宗教': 'Enter other religion', '天主教': 'Catholic', '基督教': 'Christian', '其他：': 'Other: ',
  '雇主資料': 'Employer records', '仲介／雇主資料': 'Agency / employer records', '來台程序': 'Taiwan application process', '操作紀錄': 'Activity log', '目前沒有必要文件項目。': 'There are no required documents yet.', '目前沒有來台申請程序。': 'There is no Taiwan application process yet.', '所屬仲介業務': 'Taiwan agency representative', '菲律賓仲介 Staff': 'Philippines agency staff',
  '下載履歷 PDF': 'Download resume PDF', '下載 PDF': 'Download PDF', '履歷照片': 'Resume photo', '履歷編號': 'Resume reference number', '家庭資料': 'Family information', '個人資料問答': 'Personal questionnaire', '家庭狀況': 'Family status', '配偶姓名': 'Spouse name', '配偶職業': 'Spouse occupation', '配偶年齡': 'Spouse age', '子女年齡': 'Children’s ages', '父親姓名': 'Father’s name', '父親職業': 'Father’s occupation', '父親出生日期': 'Father’s date of birth', '母親姓名': 'Mother’s name', '母親職業': 'Mother’s occupation', '母親出生日期': 'Mother’s date of birth', '兄弟人數': 'Number of brothers', '兄弟年齡': 'Brothers’ ages', '姊妹人數': 'Number of sisters', '姊妹年齡': 'Sisters’ ages', '請用逗號分隔，並由大到小排列。例如：18,5,2,1': 'Separate ages with commas and list them from oldest to youngest. Example: 18,5,2,1', '家中排行': 'Birth order in family', '出國工作期間子女照顧者': 'Who will care for children while abroad', '完成課程': 'Courses completed', '是否有刺青': 'Do you have a tattoo?', '是否吸菸': 'Do you smoke?', '是否飲酒': 'Do you drink alcohol?', '寵物照護經驗與種類': 'Pet care experience and types of pets', '是否願意在有寵物的家庭工作': 'Willing to work in a home with pets?', '是否曾有重大疾病': 'History of serious illness?', '過去 12 個月是否接受手術': 'Surgery in the past 12 months?', '是否有過敏': 'Do you have allergies?', '休假日是否願意完成家務': 'Willing to complete household chores on a day off?', '外出前是否完成家務': 'Will you finish household chores before going out?', '休假日是否可於晚上 8 點前返家': 'Can you return home by 8 PM on a day off?', '工作時是否化妝': 'Do you wear makeup at work?', '是否願意於休假日加班': 'Willing to work overtime on a day off?', '是否曾在海外工作': 'Have you worked abroad before?', '海外工作地點與期間': 'Overseas work location and dates', '雇主、職務、期間、離職原因與工作內容': 'Employer, position, dates, reason for leaving, and duties', '備註': 'Notes', '產生中…': 'Generating…', '履歷照片請使用 JPG 或 PNG，檔案需小於 1.5 MB。': 'Resume photo must be a JPG or PNG under 1.5 MB.', '讀取履歷照片失敗。': 'Could not read resume photo.',
  '請填寫完整的工作經歷，有助於雇主和仲介了解工作者的經驗與能力。': 'Please fill in the complete work history. It helps employers and agencies understand the worker’s experience and skills.',
  '請填寫完整的照護經驗，有助於雇主和仲介了解工作者的經驗與能力。': 'Please fill in the complete caregiving experience. It helps employers and agencies understand the worker’s experience and skills.',
  '編輯履歷': 'Edit resume', '完善履歷資料，讓合作仲介與雇主了解你的技能和工作經驗。': 'Complete your resume so partner agencies and employers can learn about your skills and work experience.', '基本聯絡資料': 'Contact details', '基本資料': 'Personal details', '教育與語言': 'Education and languages', '技能與照護經驗': 'Skills and care experience', '工作經歷': 'Work experience', '尚未填寫履歷資料。': 'No resume details added yet.',
  '出生日期': 'Date of birth', '婚姻狀況': 'Marital status', '其他說明': 'Additional information', '性別': 'Gender', '出生地': 'Place of birth', '身高': 'Height', '體重': 'Weight', '膚色': 'Complexion', '白': 'White', '棕': 'Brown', '黃': 'Yellow', '黑': 'Black', '宗教': 'Religion', '興趣': 'Hobbies', '子女人數': 'Number of children', '教育背景': 'Education', '身高（cm）': 'Height (cm)', '體重（kg）': 'Weight (kg)', '國中': 'Junior high school', '專科': 'Associate degree', '研究所': 'Graduate school', '單身': 'Single', '有伴侶': 'In a relationship', '已結婚': 'Married', '145以下': 'Below 145 cm', '181以上': 'Above 180 cm', '39以下': 'Below 40 kg', '71以上': 'Above 70 kg', '農工': 'Farm worker', '機構看護工': 'Institutional caregiver', 'Male': 'Male', 'Female': 'Female', '語言能力': 'Languages', 'English': 'English', 'Tagalog': 'Tagalog', 'Cantonese': 'Cantonese', 'Mandarin': 'Mandarin', 'Others': 'Others', '基礎': 'Basic', '中等': 'Medium', '本地': 'Native', '台灣': 'Taiwanese', '廣東': 'Cantonese', '中國': 'Chinese', '日本': 'Japanese', '泰國': 'Thai', '印度': 'Indian', '韓國': 'Korean', '菲律賓': 'Filipino', 'Washing Machine': 'Washing machine', 'Oven': 'Oven', 'Vacuum Cleaner': 'Vacuum cleaner', 'Microwave Oven': 'Microwave oven', 'Dish Washer': 'Dishwasher', 'Bathing': 'Bathing', 'Changing diapers': 'Changing diapers', 'Sterilizing utensils': 'Sterilizing utensils', 'Feeding': 'Feeding', 'Taking temperature': 'Taking temperature', '烹飪技能': 'Cooking skills', '家電操作': 'Home appliance skills', '嬰幼兒照護技能': 'Baby and childcare skills', '新生兒照護經驗': 'Newborn care experience', '兒童照護經驗': 'Childcare experience', '長者照護經驗': 'Elder care experience', '身心障礙者照護經驗': 'Care experience for people with disabilities', '聯絡電話': 'Phone number', '儲存工作者': 'Save worker', '編輯工作者': 'Edit worker', '新增工作者': 'Add worker',
  '配工／雇主面試日期': 'Placement / employer interview date', '護照確認': 'Passport verification', '文件到達 D/C': 'Document arrival (D/C)', '個人文件和證件 P/D': 'Personal documents and IDs (P/D)', 'ACCR 引進權入件': 'ACCR work permit filing', 'ACCR 引進權出件': 'ACCR work permit release', 'PDOS 日期': 'PDOS date', '辦件／開始日': 'Processing / start date', '核准文件': 'Approve document', '退回補件': 'Return for correction', '合格': 'Passed', '審核中': 'Under review',
  'EMPLOYER PORTAL': 'EMPLOYER PORTAL', '預計到職': 'Expected start', '合作仲介': 'Partner agencies', '台灣仲介機構': 'Taiwan agency', '菲律賓媒合：': 'Philippines matching: ', '等待仲介機構接單': 'Waiting for an agency to accept', '需求已建立，仲介受理後會顯示在這裡。': 'Once an agency accepts this order, it will appear here.', '目前還沒有需求單': 'You do not have any job orders yet.', '填寫上方需求並選擇仲介，送出後即可在這裡追蹤進度。': 'Complete the form above and select an agency to submit and track your order here.', '建立工作需求，選擇合作的台灣仲介，並追蹤指定與面試進度。': 'Create a job request, choose Taiwan agencies, and track worker designations and interviews.', '工作需求單': 'Job order', '我的需求與指定人選': 'My orders and designated candidates', '尚未指定業務': 'No representative assigned', '等待仲介轉交': 'Waiting for agency referral',
  '儲存履歷': 'Save Resume', '上傳 PDF 履歷並填入欄位': 'Upload PDF resume to fill in fields', '讀取到的欄位會先填入下方表單；確認內容後按「儲存履歷」才會更新。支援一般 PDF 與掃描檔 PDF（掃描檔以文字辨識讀取，請仔細核對），檔案上限 15 MB。': 'Extracted fields will be filled into the form below. Review them and select Save Resume to update. Regular and scanned PDFs up to 15 MB are supported (scans are read with text recognition, so check them carefully).', '上傳 PDF 履歷更新資料': 'Upload PDF resume to update your profile', '讀取到的欄位會先填入表單；確認內容後按「儲存工作者」才會更新。支援一般 PDF 與掃描檔 PDF（掃描檔以文字辨識讀取，請仔細核對），檔案上限 15 MB。': 'Extracted fields will be filled into the form first. Review them and select Save Worker to update your profile. Regular and scanned PDFs up to 15 MB are supported (scans are read with text recognition, so check them carefully).', '教育程度': 'Education level', '語言選擇': 'Languages to include', '家電選擇': 'Appliances operated', '小學': 'Elementary', '高中': 'High school', '大學': 'College', '職業培訓': 'Vocational training', '其他': 'Other', '已讀取履歷文字並自動擷取照片；請檢查資料與照片後再儲存。': 'Resume text and photo were imported. Review the details and photo before saving.', '已讀取履歷文字並填入可辨識欄位；未找到可用照片，請確認並手動上傳。': 'Resume text was imported, but no usable photo was found. Review the details and upload a photo manually if needed.', '已讀取履歷文字並填入可辨識欄位；請檢查、補齊後再儲存。': 'Resume text was imported and recognized fields were filled in. Review and complete them before saving.', '正在讀取履歷 PDF…': 'Reading resume PDF…', '請選擇 PDF 履歷檔。': 'Please select a PDF resume.', 'PDF 檔案需小於 15 MB。': 'PDF files must be under 15 MB.', '履歷 PDF 最多可有 20 頁。': 'Resume PDFs can have up to 20 pages.', '這份 PDF 沒有可讀取的文字，可能是掃描影像；請改用可選取文字的 PDF，或直接填寫欄位。': 'This PDF has no extractable text. It may be a scan; use a text-based PDF or fill in the fields manually.', '無法讀取此 PDF，請確認檔案未加密且格式正確。': 'Could not read this PDF. Make sure it is not encrypted and is a valid PDF.', 'Name': 'Name', 'Full Name': 'Full Name', 'Applicant Name': 'Applicant Name', 'Other notes': 'Other notes',
  '· 第': '· Version ', '件': 'items', '件案件': 'cases', '儲存指派': 'Save assignment', '克雷迅': 'Kolecion', '共': 'Total: ', '刪除': 'Delete', '刪除工作者': 'Delete worker', '台灣仲介業務': 'Taiwan agency representative (Broker)', '台灣仲介：': 'Taiwan agency: ', '名稱': 'Name', '啟動體檢／訓練前必須核准': 'Must be approved before medical checks / training', '天': 'days', '尚無': 'None yet', '工作者資料': 'Worker details', '工作者／雇主': 'Worker / employer', '張需求單': 'orders', '待辦': 'Tasks', '必要文件': 'Required documents', '所屬仲介：': 'Assigned agency: ', '所屬單位': 'Assigned organization', '最近': 'Recent', '查看工作者進度': 'View worker progress', '案件進度': 'Case progress', '案件／工作者': 'Case / worker', '案件：': 'Case: ', '業務：': 'Representative: ', '版': 'version', '版 ·': 'version · ', '確定刪除「': 'Confirm delete “', '確認刪除': 'Confirm deletion', '第': 'No. ', '筆待審 ·': ' pending ·', '筆待審 · ': ' pending · ', '筆案件': ' cases', '筆資料': ' records', '管理': 'Manage', '至菲律賓仲介': 'to Philippines agency', '請只填寫辦件必要資料，不要在備註放入護照號碼、銀行或醫療等敏感資訊。': 'Enter only information needed for processing. Do not include passport numbers, bank details, or medical information in notes.', '負責業務': 'Assigned representative', '資料': 'Details', '轉交': 'Forward', '退件：': 'Returned: ', '進度': 'Progress', '開始日': 'Start date', '間仲介': 'agencies', '需求單': 'Job order', '需求單 #': 'Order #', '預覽 (': 'Preview (', '預計開始': 'Expected start',
  'Email 或 LINE User ID 至少要保留一項；密碼留空時會維持原設定。': 'Keep at least one of email or LINE User ID. Leave the password blank to keep the current password.',
  '· 尚未指派會員類型': '· No member type assigned', '· 操作者': '· Operator', '· 期限': '· Due date', '· 案件 #': '· Case #', '· 業務：': '· Representative: ', '· 轉交': '· Forwarded to ',
  '← 返回首頁': '← Back to home', '。請核對資料並指派所屬對象。': '. Check the details and assign a related record.', '下載': 'Download', '下載文件': 'Download document', '人數': 'Headcount', '人力仲介資料': 'Employment agency records', '人力管理': 'HR management', '仲介會員只能查看所屬工作者與相關雇主。': 'Agency members can only view assigned workers and related employers.', '位工作者': 'workers', '依最後更新時間排序': 'Sorted by most recently updated', '個會員帳號': 'member accounts', '個版本': 'versions', '全部狀態': 'All statuses', '前置文件': 'Prerequisite documents',
  '只接受 PDF、JPG、PNG，單檔上限 10 MB。審核與下載均會留下案件操作紀錄。': 'PDF, JPG, and PNG only; 10 MB max per file. Reviews and downloads are recorded in case activity.', '台灣仲介機構／業務': 'Taiwan agency / representative', '台灣仲介機構：': 'Taiwan agency: ', '國家／地區': 'Country / region', '國籍：': 'Nationality: ', '媒合管理': 'Matching management', '完成日': 'Completion date',
  '已有案件或會員帳號的工作者無法刪除': 'Workers with cases or member accounts cannot be deleted', '帳號密碼會以加鹽雜湊儲存。管理者帳號只能由伺服器 ADMIN_EMAILS 設定。': 'Passwords are stored using salted hashes. Administrator accounts are configured with server-side ADMIN_EMAILS.', '新增 HR 系統管理者可在會員權限中設定，或將 Gmail 加入伺服器 HR_ADMIN_EMAILS。': 'Grant HR administrator access in member permissions, or add the Gmail address to the server-side HR_ADMIN_EMAILS setting.', '系統管理者擁有全站最高權限，不需綁定仲介；僅 ENV 綁定的 LINE 最高管理者可新增或管理系統管理者。': 'System administrators have full access without an agency. Only LINE IDs configured in the environment can create or manage system administrators.', '系統管理者不需所屬仲介，並擁有全站最高權限。': 'System administrators have full access and do not need an agency.', '不需所屬仲介 · 全站最高權限': 'No agency · Full system access', '仲介管理者須是該機構的仲介會員，只能管理該機構資料；系統管理者可管理全站。系統管理者會員以登入 Email（含 Gmail）比對身分。': 'Agency administrators must be members of the agency and can only manage its records. System administrators can manage all records and are matched by login email, including Gmail.', '建立新的工作者資料並直接綁定此會員': 'Create a worker record and link it directly to this member', '建立時間': 'Created', '我的工作者與未媒合人選': 'My workers and unmatched candidates', '我的資料': 'My profile', '我的雇主': 'My employers',
  '指派台灣仲介／業務': 'Assign Taiwan agency / representative', '指定人選與面試': 'Candidates and interviews', '整體階段': 'Overall stage', '文件審核、進度變更與文件存取都會記錄在這裡。': 'Document reviews, progress changes, and access are recorded here.', '文件項目': 'Document item', '文件項目：': 'Document item: ', '最近收件': 'Latest submission', '會員申請類型：': 'Requested member type: ',
  '核准後會員才會取得所選類型的資料權限；工作者與雇主資料各自綁定一個會員，同一間仲介可指派給多個會員。': 'Members receive access after approval. Worker and employer records can each be linked to one member; an agency can be assigned to multiple members.', '業務由雇主所屬台灣仲介會員擔任；未指定時案件仍歸屬仲介機構。': 'The representative belongs to the employer’s Taiwan agency. Without one, the case stays assigned to the agency.',
  '此工作者目前沒有申辦案件。': 'This worker has no application cases yet.', '此案件尚無待辦事項。': 'There are no tasks for this case yet.', '此案件尚無必要文件資料。': 'There are no required documents for this case yet.', '此檔案格式無法直接預覽。': 'This file format cannot be previewed.', '狀態／審核原因': 'Status / review reason', '狀態：': 'Status: ', '申請案件': 'Application cases', '申請類型：': 'Requested type: ',
  '目前尚無所屬雇主。': 'No employers are assigned to this account yet.', '目前沒有尚未建立案件的可用工作者。': 'There are no available workers without an existing case.', '目前沒有與此需求單職類相符、沒有進行中案件的可用工作者。': 'There are no available workers whose job type matches this order and who have no case in progress.', '只能指定所屬菲律賓仲介、工作意向與需求單職類相符（家庭看護與家庭幫傭可互挑）、沒有進行中案件，且已與該台灣仲介完成相互認證的工作者。': 'You can only designate workers from your own Philippine agency whose job type matches the order (home caregiver and domestic helper are interchangeable), who have no case in progress, and whose agency pair is mutually certified with the Taiwan agency.', '已代菲律賓仲介指定工作者。': 'Worker designated on behalf of the Philippines agency.', '指定工作者失敗': 'Failed to designate the worker.', '代入的仲介與此案件無關，請確認選擇的機構。': 'The agency you are acting for is not related to this case. Please check the selected agency.', '請先選擇要代辦的菲律賓仲介機構。': 'Select the Philippines agency to act for first.', '只有菲律賓仲介或系統管理員可以指定工作者。': 'Only a Philippines agency or a system administrator can designate a worker.', '此工作者不符合工作類型（家庭看護與家庭幫傭可互挑）、已停用或已有進行中案件。': 'This worker does not match the job type (home caregiver and domestic helper are interchangeable), is inactive, or already has a case in progress.', '目前沒有尚未指派的啟用資料。可先建立工作者資料，或勾選上方選項直接新增並綁定新工作者。': 'There are no active unassigned records. Create a worker record, or select the option above to create and link one directly.', '目前沒有尚未指派的資料；工作者帳號請由會員申請後，使用「審核／指派」建立並綁定工作者資料。': 'There are no unassigned records. Worker accounts must apply first; use “Review / assign” to create and link a worker record.', '目前沒有相關工作者。': 'There are no related workers.', '尚無操作紀錄。': 'No activity yet.',
  '管理者可設定台灣仲介、業務與轉交的菲律賓仲介': 'Administrators can assign Taiwan agencies, representatives, and Philippines agencies to forward orders to', '菲律賓仲介機構：': 'Philippines agency: ', '菲律賓仲介：': 'Philippines agency: ', '菲律賓轉介': 'Philippines referrals', '所屬仲介案件與配工工作者': 'Agency cases and placed workers', '資料僅供授權帳號查閱。': 'Data is available to authorized accounts only.',
  '護照資料頁與 PSA 出生證明是預設前置文件。這裡新增的文件可與體檢、訓練同步辦理。': 'Passport bio page and PSA birth certificate are prerequisite documents. Other documents added here can be processed alongside medical checks and training.', '護照資料頁與 PSA 出生證明核准後，才能安排體檢與訓練。': 'Medical checks and training can be scheduled after the passport bio page and PSA birth certificate are approved.',
  '選擇仲介': 'Select an agency', '選擇台灣仲介': 'Select a Taiwan agency', '選擇轉交機構': 'Select agencies to forward to', '雇主案件與工作者進度': 'Employer cases and worker progress', '雇主／工作類型': 'Employer / job type', '項已更新': 'items updated', '項文件要求': 'document requirements', '預覽': 'Preview', '類型': 'Type', '階段': 'Stage', '（菲律賓仲介作業） · 台灣業務：': '(Philippines agency) · Taiwan representative (Broker): ', '｜合作台灣仲介：': ' · Partner Taiwan agencies: ',
  // 登入頁（/hr/login）
  '跨國人力仲介，': 'Cross-border recruitment,',
  '從申辦到入境一次掌握': 'every step from application to arrival in one place',
  '工作者、雇主與仲介在同一個平台協作，案件進度、文件審核與聊天溝通全部即時同步。': 'Workers, employers and agencies collaborate on one platform. Case progress, document review and chat stay in sync in real time.',
  '案件進度透明，每個階段都看得到': 'Transparent case progress, visible at every stage',
  '必要文件線上上傳、審核與補件': 'Upload, review and resubmit required documents online',
  'APP 推播、站內收件匣與聊天室即時溝通': 'App push notifications, in-app inbox and chat in real time',
  '© 克雷迅人力管理系統': '© Kolecion HR Management System',
  '登入沒有完成。如果你剛剛是從 LINE App 跳回來，可能是瀏覽器不同或隱私模式造成的，請按下方按鈕，改用 LINE 帳號密碼登入再試一次。': 'Sign-in was not completed. If you were just sent back from the LINE app, a different browser or private mode may be the cause. Tap the button below to sign in with your LINE email and password and try again.',
  '改用 LINE 帳號密碼登入': 'Sign in with LINE email and password',
  '正在確認可用的登入方式…': 'Checking available sign-in methods…',
  '暫時無法讀取登入方式，請重新整理頁面再試。': 'Unable to load the sign-in methods right now. Please refresh the page and try again.',
  '目前使用會員帳號登入；LINE 與 Google 登入尚未開放。': 'Please sign in with a member account. LINE and Google sign-in are not available yet.',
  '返回會員帳號登入': 'Back to member account sign-in',
  'Email 或密碼不正確，或帳號尚未啟用。請確認後再試一次；連續輸錯多次會暫時無法登入，請稍後再試。': 'The email or password is incorrect, or the account is not activated yet. Please check and try again. After several failed attempts, sign-in is paused for a while.',
  '訓練課程': 'Training courses',
  '訓練課程與證照日期': 'Training courses and certification dates',
  '目前尚未報名訓練課程。文件核准後，訓練中心或仲介會為您安排班別。': 'You are not enrolled in any training course yet. Once your documents are approved, the training center or agency will arrange a class for you.',
  '項目': 'Item',
  '開訓日期': 'Training start date',
  '結訓日期': 'Training end date',
  '考證日期': 'Exam date',
  '證照辦件日期': 'Certification application date',
  '預計取證日期': 'Expected certificate date',
  '實際取證日期': 'Actual certificate issue date',
  '已過': 'Passed',
  '學員報名': 'Student enrollment',
  '報名人數': 'Enrolled',
  '學員': 'Students',
  '報名工作者': 'Enroll worker',
  '還沒有班別': 'No classes yet',
  '請先到「開班與日期」建立班別，再報名工作者。': 'Create a class under "Classes and dates" first, then enroll workers.',
  '已報名工作者': 'Worker enrolled',
  // 案件進度：工作者小元件（訓練中心的訓練＋仲介的進度）
  'OEC（出境許可）': 'OEC (overseas employment certificate)', '簽證 VISA': 'Visa', '籌備中': 'Preparing', '已核發': 'Issued',
  '訓練未安排': 'Training not scheduled', '訓練已安排': 'Training scheduled', '訓練進行中': 'Training in progress', '訓練完成': 'Training completed',
  '開訓／結訓': 'Training start / end', '證照辦件': 'Certificate filing', '尚未辦件': 'Not filed yet', '必備證照': 'Required certificates',
  '已取得': 'Obtained', '取證中': 'In progress', '未開始': 'Not started', '考照中': 'Taking the exam', '案件必備證照與取證進度': 'Required certificates for this case and progress', '實際發證日期': 'Actual issue date', '證書編號': 'Certificate no.', '個人取證紀錄': 'Personal certification record', '儲存個人紀錄': 'Save personal record', '尚未報名訓練中心的班別。': 'Not enrolled in any training center class yet.',
  '訓練中心的訓練': 'Training center training', '仲介的進度': 'Agency progress',
  '搜尋案件編號、工作者、雇主或進度狀態': 'Search case number, worker, employer or progress status',
  '找不到符合的案件，請調整關鍵字或清除搜尋。': 'No matching cases. Adjust the keyword or clear the search.',
  '尚無案件，建立案件後可追蹤案件進度。': 'No cases yet. Create a case to track case progress.',
  '每位工作者一個小元件，點開同時查看訓練中心的訓練與仲介的進度。初步文件審核通過後由訓練中心安排訓練；訓練完成後由菲律賓仲介辦理 OEC 與簽證；抵台後由台灣仲介安排體檢並辦理在台文件。': 'One tile per worker; open it to see the training center training and the agency progress together. After the initial document review passes, the training center schedules training; once training is complete the Philippine agency handles the OEC and visa; after arrival the Taiwan agency arranges the medical exam and in-Taiwan documents.',
  '必要文件全部核准後，才能安排訓練。': 'Training can be scheduled once all required documents are approved.',
  '登錄實際入境日期後，才能安排抵台體檢。': 'The arrival medical exam can be scheduled once the actual entry date is recorded.',
};
const FLOW_EN = {
  '請填寫有效的登入 Email；已綁定 Email 登入的會員不可清空。': 'Enter a valid login email. An account using email login cannot have an empty email.',
  '此 Email 為受保護的管理者登入帳號，不能透過工作者或雇主資料建立或變更。': 'This email is reserved for an administrator and cannot be assigned through worker or employer records.',
  '找不到可管理的所屬資料。': 'No record is available within your authorized agency.',
  '這個 Email 已屬於另一個會員，請改用不同的 Email。': 'This email belongs to another member. Use a different email.',
  '撤回指定': 'Withdraw designation',
  '撤回中…': 'Withdrawing…',
  '已撤回指定': 'Designation withdrawn',
  '指定歷史（': 'Designation history (',
  '僅撤回指定，工作者與原指定紀錄均已保留。': 'Only the designation was withdrawn. The worker and original record are retained.',
  '指定錯誤時，可在安排面試前撤回；不會刪除工作者、履歷或文件。': 'A mistaken designation can be withdrawn before an interview is arranged. Worker records, resumes and documents are not deleted.',
  '需求已結束，指定與撤回紀錄僅供查閱。': 'This request has ended. Designation and withdrawal records are read-only.',
  '指定已撤回，工作者與歷史紀錄已保留。': 'Designation withdrawn. Worker records and history are retained.',
  '此指定已撤回，無法安排面試或錄用。': 'This designation was withdrawn and cannot be interviewed or hired.',
  '只能撤回仲介指定且尚未安排面試的人選；已安排面試、錄用或結束的需求不可撤回。': 'Only agency designations without an arranged interview can be withdrawn. Interviewed, hired or closed requests cannot be withdrawn.',
  "需求轉介與追蹤": "Request forwarding & tracking",
  "完善本人履歷": "Complete my resume",
  "今天要推": "Push today",
  "聊天在管理頁「聊天」處理（不分機構）；仲介相互認證在管理頁「名冊」的「仲介機構」處理。": "Chat is handled under “Chat” on the admin page (not split by agency); agency mutual certification is handled under “Agencies” in the admin “Roster”.",
  "查看必要文件與來台程序": "View required documents and application process",
  "目前沒有需求單。": "No job orders yet.",
  "我的需求": "My requests",
  "聊天": "Chat",
  "機構資料": "Agency profile",
  "繼續學習": "Continue learning",
  "課程進度會自動保存，隨時回來繼續學。": "Your course progress is saved automatically. Come back anytime to continue.",
  "返回我的需求": "Back to My requests",
  "查看我的需求": "View my requests",
  "送出後即可在「我的需求」追蹤指定人選與面試進度。": "After submitting, track designated candidates and interview progress in My requests.",
  "需求與配對": "Requests & matching",
  "人員與機構資料": "People & agencies",
  "下一步": "Next step",
  "先建立需求，再由合作仲介指定人選；錄用後進入辦件。": "Create a request, review agency designations, then follow the application after hiring.",
  "確認負責業務、轉交需求，並追蹤工作者錄用與來台進度。": "Confirm the representative, forward requests, and track hiring and Taiwan application progress.",
  "查看收到的需求、指定合適工作者，再處理文件與申辦進度。": "Review received requests, designate workers, then handle documents and applications.",
  "先完善本人履歷，再查看必要文件與來台程序；送審不等於已核准。": "Complete your resume, then check required documents and application steps. Submission is not approval.",
  "前往需求與配對": "Open requests & matching",
  "查看需求與配對": "View requests & matching",
  "查看必要文件": "View required documents",
  "項待準備文件": "documents to prepare",
  "張進行中需求": "active requests",
  "需求建立": "Request created",
  "仲介轉介": "Agency referral",
  "指定人選": "Worker nomination",
  "面試確認": "Interview review",
  "錄用辦件": "Hiring & application",
  "需求已取消，保留歷史供查閱。": "This request was cancelled. History remains available.",
  "已完成錄用，請到來台程序追蹤後續辦件。": "Hiring is complete. Open the Taiwan application process for next steps.",
  "雇主確認面試結果；錄用後會建立正式案件。": "The employer reviews interview results. Hiring creates an application case.",
  "等待雇主安排面試或確認人選。": "Waiting for the employer to arrange an interview or review the candidate.",
  "等待菲律賓仲介指定合適工作者。": "Waiting for the Philippines agency to designate workers.",
  "尚無人選：雇主可按「挑選人選」自行挑選，或等待菲律賓仲介指定。": "No candidates yet: the employer can press “Choose candidates” to pick workers, or wait for the Philippine agency to designate some.",
  "台灣仲介選擇合作菲律賓仲介並轉交需求。": "The Taiwan agency selects a Philippines agency and forwards the request.",
  "先指定合作台灣仲介，再進行轉介。": "Assign a Taiwan agency before forwarding the request.",
  "需求追蹤與歷史": "Request tracking & history",
  "進行中的需求可繼續處理；已額滿或取消的需求只保留紀錄，不再提供配對操作。": "Active requests can be processed. Filled or cancelled requests are read-only history.",
  "目前沒有分派給你的需求，請由雇主或台灣仲介建立或轉交。": "No requests are assigned to you. An employer or Taiwan agency must create or forward one.",
  "機構詳情": "Agency details",
  "查看機構詳情": "View agency details",
  "機構資料與證照": "Agency profile and certificates",
  "機構紀錄": "Agency records",
  "在台工作者追蹤紀錄": "Deployed worker follow-ups",
  "收起詳情": "Close details",
  "搜尋仲介": "Search agencies",
  "輸入機構名稱": "Enter agency name",
  "仲介類型": "Agency type",
  "全部機構": "All agencies",
  "機構成員與責任": "Agency members & responsibilities",
  "所屬雇主與工作者": "Assigned employers & workers",
  "相關需求與案件": "Related requests & cases",
  "查看會員帳號": "View member accounts",
  "台灣仲介負責雇主需求、轉介與來台進度。": "Taiwan agency handles employer requests, referrals and arrival progress.",
  "菲律賓仲介負責人選指定、文件與申辦進度。": "Philippines agency handles candidate designations, documents and application progress.",
  "查看媒合需求單": "View matching requests",
  "案件清單": "Case list", "管理案件與媒合需求單。": "Manage cases and job orders.", "案件管理檢視": "Case management views",
  "名冊": "Roster", "名冊檢視": "Roster views",
  "聊天": "Chat", "例外佇列": "Exception queue", "文件審核": "Document review",
  "待處理檢視": "To-do views", "工作區檢視": "Workspace views",
  "只看需要人處理的例外，一列一個對象、點了直接處理；文件審核在上方切換。": "Only exceptions that need a person — one row per case or person, tap to handle it; document review is in the tabs above.",
  "台灣仲介、菲律賓仲介與訓練中心工作區，進來再選。": "Taiwan agency, Philippines agency and training center workspaces — pick one inside.",
  "待審核會員申請": "Membership applications to review", "逾期與受阻": "Overdue & blocked",
  "未指派案件": "Unassigned cases", "缺件待補": "Missing documents", "聊天未讀": "Unread chats",
  "審核申請": "Review application", "開啟聊天": "Open chat",
  "尚未指派": "Unassigned", "目前沒有需要處理的例外": "No exceptions need handling right now",
  "管理案件、案件進度、工作待辦與媒合需求單。": "Manage cases, case progress, tasks and job orders.",
  "管理雇主、工作者、仲介機構與會員帳號。": "Manage employers, workers, agencies and member accounts.",
  "請在媒合需求單指派負責業務。": "Assign a representative from the matching requests screen.",
  "會員起步指引": "Membership guide"
};
import { NATIONALITY_EN } from '@/lib/hr-nationalities';
const HR_TEXT_ORIGINALS = new WeakMap();
// 標了 translate="no" 的區塊（例如課文的中文、拼音）不做自動翻譯：詞彙「是」不可以變成 Yes／Oo、「老師」不可以變成 Teacher／Guro。
const isNoTranslate = node => Boolean((node.nodeType === 1 ? node : node.parentElement)?.closest?.('[translate="no"]'));

export function translateHrText(value, lang = 'zh') {
  if (lang === 'tl') {
    // 菲律賓語：先轉成英文，再用 TL_DICTIONARY 查；查不到的維持英文。
    return typeof value === 'string' ? tlText(translateHrText(value, 'en')) : value;
  }
  if (lang !== 'en' || typeof value !== 'string') return value;
  const trimmed = value.trim();
  let translated = FLOW_EN[trimmed] || EN[trimmed] || EN_EXTRA[trimmed] || EN_MORE[trimmed] || WORKER_STAGE_EN[trimmed] || TRAINING_CENTER_EN[trimmed] || EMPLOYER_PROFILE_EN[trimmed] || NATIONALITY_EN[trimmed] || DEPOSIT_EN[trimmed] || STUDENT_CONSENT_EN[trimmed] || WORKER_MESSAGES_EN[trimmed];
  if (!translated) translated = POST_ARRIVAL_EN[trimmed] || MEMBER_TRASH_EN[trimmed] || ADMIN_CALENDAR_EN[trimmed] || ORDER_FILTER_EN[trimmed] || TC_MEMBER_EN[trimmed] || ADMIN_ORDER_EN[trimmed] || REGISTRATION_EN[trimmed] || PH_ONBOARDING_EN[trimmed] || EMPLOYER_REVIEW_EN[trimmed] || ADMIN_INTERVIEW_EN[trimmed] || translateAdminOrderPattern(trimmed) || translateAdminInterviewPattern(trimmed) || translateInterviewTimePattern(trimmed);
  if (!translated) translated = UI_GAPS_EN[trimmed];
  if (!translated) translated = translateBillingPattern(trimmed);
  if (!translated) {
    const experience = trimmed.match(/^(海外工作|國內工作)\s*(\d+)$/);
    if (experience) translated = `${experience[1] === '海外工作' ? 'Overseas work' : 'Domestic work'} ${experience[2]}`;
  }
  if (!translated) {
    const orderMatch=trimmed.match(/^需求 #(\d+) · (.+) · (\d+) 人$/);
    const agencyMatch=trimmed.match(/^(.+) · 機構群組$/);
    const candidateMatch=trimmed.match(/^(.+?)（(.+?)）· (待面試|已安排面試|錄用|未錄用)$/);
    const agencyRole=trimmed.match(/^(.+?)(業務)$/);
    const orderStatus=trimmed.match(/^需求狀態：(.*?) · 轉交 (.*)$/);
    const representative=trimmed.match(/^· 業務：(.*)$/);
    const reminderDate=trimmed.match(/^(今天|\d+ 天後|逾期 \d+ 天) · (.+)$/);
    const overdueTask=trimmed.match(/^逾期 (\d+) 天$/);
    const removeWorkerTitle=trimmed.match(/^確定將工作者「(.+)」從此仲介移除？$/);
    const clearResumeConfirm=trimmed.match(/^確定清除「(.+)」的整份履歷？工作者資料與案件紀錄不會刪除。$/);
    const reviewNextStep=trimmed.match(/^審核 (\d+) 份待審文件$/);
    const missingNextStep=trimmed.match(/^收取 (\d+) 份必要文件$/);
    const applicationNextStep=trimmed.match(/^完成申請程序：(.*)$/);
    const blockedDue=trimmed.match(/^受阻 · (今天到期|逾期 \d+ 天)$/);
    const requiredMissing=trimmed.match(/^必要文件待補 (\d+) 份$/);
    const needsUpload=trimmed.match(/^有 (\d+) 份必要文件需要上傳或補件。$/);
    const versionRow=trimmed.match(/^第(\d+)版 · (.+)$/);
    const uploadedDoc=trimmed.match(/^「(.+)」已上傳，已送交審核。$/);
    const centerMember=trimmed.match(/^訓練中心成員 · 所屬：(.+)$/);
    if(centerMember)translated=`Training center member · Center: ${centerMember[1]}`;
    else if(versionRow)translated=`Version ${versionRow[1]} · ${versionRow[2]}`;
    else if(uploadedDoc)translated=`“${translateHrText(uploadedDoc[1],'en')}” was uploaded and sent for review.`;
    else if(removeWorkerTitle)translated=`Remove worker "${removeWorkerTitle[1]}" from this agency?`;
    else if(clearResumeConfirm)translated=`Clear the entire resume for "${clearResumeConfirm[1]}"? Worker records and case history will not be deleted.`;
    else if(orderMatch)translated=`Order #${orderMatch[1]} · ${orderMatch[2].split(' · ').map(part=>translateHrText(part,'en')).join(' · ')} · ${orderMatch[3]} position${orderMatch[3]==='1'?'':'s'}`;
    else if(agencyMatch)translated=`${agencyMatch[1]} · Agency chat`;
    else if(candidateMatch)translated=`${candidateMatch[1]} (${candidateMatch[2]}) · ${translateHrText(candidateMatch[3],'en')}`;
    else if(agencyRole)translated=`${translateHrText(agencyRole[1],'en')} representative`;
    else if(orderStatus)translated=`Order status: ${translateHrText(orderStatus[1],'en')} · Forwarded to ${orderStatus[2]}`;
    else if(representative)translated=`· Representative: ${representative[1]||'Unassigned'}`;
    else if(reminderDate)translated=`${reminderDate[1]==='今天'?'Today':reminderDate[1].startsWith('逾期')?`Overdue ${reminderDate[1].match(/\d+/)?.[0]} days`:`${reminderDate[1].match(/\d+/)?.[0]} days from now`} · ${reminderDate[2]}`;
    else if(overdueTask)translated=`${overdueTask[1]} days overdue`;
    else if(reviewNextStep)translated=`Review ${reviewNextStep[1]} pending document${reviewNextStep[1]==='1'?'':'s'}`;
    else if(missingNextStep)translated=`Collect ${missingNextStep[1]} required document${missingNextStep[1]==='1'?'':'s'}`;
    else if(applicationNextStep)translated=`Complete application step: ${translateHrText(applicationNextStep[1],'en')}`;
    else if(blockedDue)translated=`Blocked · ${translateHrText(blockedDue[1],'en')}`;
    else if(requiredMissing)translated=`${requiredMissing[1]} required documents missing`;
    else if(needsUpload)translated=`${needsUpload[1]} required document${needsUpload[1]==='1'?' needs':'s need'} to be uploaded or corrected.`;
    else if(trimmed==='確認體檢與訓練安排')translated='Confirm medical and training arrangements';
    else if(trimmed==='查看案件待辦並更新進度')translated='Review case tasks and update progress';
    else if(trimmed==='先確認案件狀態並恢復處理')translated='Review the case status and resume processing';
  }
  if (!translated && trimmed.startsWith('管理') && trimmed.endsWith('，資料會儲存在 PostgreSQL。')) {
    translated = `Manage ${translateHrText(trimmed.slice(2, -'，資料會儲存在 PostgreSQL。'.length), 'en')}; data is stored in PostgreSQL.`;
  }
  if (!translated && trimmed.startsWith('尚無') && trimmed.endsWith('資料')) {
    const kind = trimmed.slice(2, -2);
    translated = `No ${translateHrText(kind, 'en').toLowerCase()} records yet`;
  }
  if (!translated && trimmed.startsWith('新增')) translated = `Add ${translateHrText(trimmed.slice(2), 'en').toLowerCase()}`;
  if (!translated && trimmed.startsWith('前往') && trimmed.includes('清單，共')) {
    const [section, count] = trimmed.slice(2).split('清單，共');
    translated = `Go to ${translateHrText(section, 'en')} list · ${count.replace('筆', ' records')}`;
  }
  if (!translated && trimmed.includes('筆待審 · ')) translated = trimmed.replace('筆待審 · ', ' pending · ').replace(' 個會員帳號', ' member accounts');
  if (!translated && trimmed.endsWith(' 間仲介')) translated = trimmed.replace(' 間仲介', ' agencies');
  if (!translated && trimmed.endsWith(' 位工作者')) translated = trimmed.replace(' 位工作者', ' workers');
  if (!translated && trimmed.endsWith(' 筆資料')) translated = trimmed.replace(' 筆資料', ' records');
  if (!translated && trimmed.endsWith(' 筆案件')) translated = trimmed.replace(' 筆案件', ' cases');
  if (!translated && trimmed.includes('項未完成')) translated = trimmed.replace('項未完成', ' incomplete');
  if (!translated && trimmed.includes('待辦受阻或逾期')) translated = 'Blocked or overdue tasks will appear here.';
  if (!translated && trimmed.includes('家庭看護') && trimmed.includes('測試')) translated = 'Home care test employer';
  if (!translated) translated = translateTrainingCenterPattern(trimmed, text => translateHrText(text, 'en')) || undefined;
  if (!translated) translated = translateEmployerPattern(trimmed, text => translateHrText(text, 'en')) || undefined;
  if (!translated) translated = translateDepositPattern(trimmed) || undefined;
  if (!translated) translated = translateWorkerMessagePattern(trimmed) || undefined;
  // 資料庫裡改名前寫入的紀錄仍是「工人」，換成現行用詞再查一次。
  if (!translated && trimmed.includes('工人')) {
    const renamed = trimmed.replaceAll('工人', '工作者');
    const result = translateHrText(renamed, 'en');
    if (result !== renamed) translated = result;
  }
  if (!translated) return value;
  const leading = value.match(/^\s*/)?.[0] || '';
  const trailing = value.match(/\s*$/)?.[0] || '';
  return `${leading}${translated}${trailing}`;
}

function transform(node, lang) {
  if (typeof node === 'string') return translateHrText(node, lang);
  if (Array.isArray(node)) return node.map(child => transform(child, lang));
  if (!React.isValidElement(node) || node.props.translate === 'no') return node;
  const props = {};
  for (const key of ['aria-label','aria-description','placeholder','title']) {
    if (typeof node.props[key] === 'string') props[key] = translateHrText(node.props[key], lang);
  }
  if (node.props.children !== undefined) props.children = transform(node.props.children, lang);
  return cloneElement(node, props);
}

export function HrLocalizedContent({ children }) {
  const { lang } = useLanguage();
  return <>{lang !== 'zh' ? transform(children, lang) : children}</>;
}

function useLanguageChoice() {
  const { lang, setLang } = useLanguage();
  const choose = nextLang => {
    setLang(nextLang);
    if (document.querySelector('[data-hr-language-profile="philippines-agency"]')) {
      localStorage.setItem('hr-language:philippines-agency', nextLang);
    }
  };
  return [lang, choose];
}

// 單一按鈕（和原本的 EN／中文 按鈕同寬），點開才顯示 中文 / English / Filipino 選單，
// 避免三顆並排的按鈕在手機上擋到同一列的其他圖示。選單用 fixed 定位，不會被外層 overflow 裁掉。
function LanguageSwitch({ style = {} }) {
  const [lang, choose] = useLanguageChoice();
  const [menu, setMenu] = useState(null);
  const buttonRef = useRef(null);
  const current = LANGUAGES.find(item => item.code === lang) || LANGUAGES[0];
  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = event => { if (event.key === 'Escape') { close(); buttonRef.current?.focus(); } };
    const onDown = event => { if (!buttonRef.current?.contains(event.target) && !event.target.closest?.('[data-language-menu]')) close(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    const reposition = () => { const rect = buttonRef.current?.getBoundingClientRect(); if (rect) setMenu({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) }); };
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [menu]);
  const toggle = () => {
    if (menu) { setMenu(null); return; }
    const rect = buttonRef.current.getBoundingClientRect();
    setMenu({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
  };
  return <>
    <button ref={buttonRef} type="button" data-tour="language" aria-haspopup="menu" aria-expanded={Boolean(menu)} aria-label="Language / 語言 / Wika" onClick={toggle} style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: '7px 10px', background: '#fff', color: '#334155', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', ...style }}>{current.short}</button>
    {menu && createPortal(<div data-language-menu role="menu" aria-label="Language / 語言 / Wika" style={{ position: 'fixed', top: menu.top, right: menu.right, zIndex: 10002, display: 'grid', minWidth: 124, padding: 4, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, boxShadow: '0 8px 24px #0003' }}>
      {LANGUAGES.map(item => <button key={item.code} type="button" role="menuitemradio" aria-checked={lang === item.code} lang={item.htmlLang} onClick={() => { choose(item.code); setMenu(null); }} style={{ border: 0, borderRadius: 7, padding: '10px 12px', textAlign: 'left', background: lang === item.code ? '#e6f4f1' : '#fff', color: lang === item.code ? '#0f766e' : '#334155', fontWeight: lang === item.code ? 700 : 500, fontSize: 14, cursor: 'pointer' }}>{item.label}</button>)}
    </div>, document.body)}
  </>;
}

export function HrLanguageToggle({ style = {} }) {
  return <LanguageSwitch style={style} />;
}

export function HrLanguageTools({ inline = false }) {
  const { lang } = useLanguage();
  useEffect(() => {
    const root = document.querySelector('[data-hr-translatable-root]') || document.body;
    const translateNode = (node) => {
      if (isNoTranslate(node)) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const saved = HR_TEXT_ORIGINALS.get(node);
        if (lang !== 'zh') {
          const original = saved && node.nodeValue === saved.translated ? saved.original : node.nodeValue;
          const translated = translateHrText(original, lang);
          if (translated !== node.nodeValue) {
            HR_TEXT_ORIGINALS.set(node, { original, translated });
            node.nodeValue = translated;
          } else if (saved && node.nodeValue !== saved.translated) {
            HR_TEXT_ORIGINALS.delete(node);
          }
        } else if (saved) {
          if (node.nodeValue === saved.translated) node.nodeValue = saved.original;
          HR_TEXT_ORIGINALS.delete(node);
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      for (const key of ['placeholder', 'title', 'aria-label']) {
        const dataKey = `hrOriginal${key.replace(/(^|-)(\w)/g, (_, _dash, c) => c.toUpperCase())}`;
        const original = node.dataset[dataKey] || node.getAttribute(key);
        if (!original) continue;
        const translated = lang !== 'zh' ? translateHrText(original, lang) : original;
        if (translated !== original && !node.dataset[dataKey]) node.dataset[dataKey] = original;
        if (node.getAttribute(key) !== translated) node.setAttribute(key, translated);
      }
      node.childNodes.forEach(translateNode);
    };
    translateNode(root);
    if (lang === 'zh') return;
    const pending = new Set();
    const queue = [];
    let frame = 0;
    const translateAddedNodes = () => {
      frame = 0;
      if (pending.size) {
        // 依文件順序處理（堆疊反向放入）：畫面上方先翻好，不會先翻到頁面底部。
        queue.push(...[...pending].reverse());
        pending.clear();
      }
      // Walk newly mounted workspace content in small batches so a large table
      // cannot monopolize the main thread when navigating in English.
      const deadline = performance.now() + 5;
      let visited = 0;
      while (queue.length && visited < 300 && performance.now() < deadline) {
        const node = queue.pop();
        if (!root.contains(node) || isNoTranslate(node)) continue;
        visited += 1;
        if (node.nodeType === Node.TEXT_NODE) {
          const saved = HR_TEXT_ORIGINALS.get(node);
          const original = saved && node.nodeValue === saved.translated ? saved.original : node.nodeValue;
          const translated = translateHrText(original, lang);
          if (translated !== node.nodeValue) {
            HR_TEXT_ORIGINALS.set(node, { original, translated });
            node.nodeValue = translated;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          for (const key of ['placeholder', 'title', 'aria-label']) {
            const dataKey = `hrOriginal${key.replace(/(^|-)(\w)/g, (_, _dash, c) => c.toUpperCase())}`;
            const original = node.dataset[dataKey] || node.getAttribute(key);
            if (!original) continue;
            const translated = translateHrText(original, lang);
            if (translated !== original && !node.dataset[dataKey]) node.dataset[dataKey] = original;
            if (node.getAttribute(key) !== translated) node.setAttribute(key, translated);
          }
          for (let i = node.childNodes.length - 1; i >= 0; i -= 1) queue.push(node.childNodes[i]);
        }
      }
      if (queue.length || pending.size) frame = requestAnimationFrame(translateAddedNodes);
    };
    let observer;
    observer = new MutationObserver(records => {
      for (const record of records) {
        // React 更新既有文字（例如「尚未開始」→「已完成」、「儲存中…」→「儲存」）只會改同一個文字節點，
        // 不會新增節點，所以也要監聽 characterData，否則英文介面會殘留中文。
        // 我們自己把文字換成譯文時也會觸發一次，但那時譯文已等於目前內容，不會再改，不會無限循環。
        if (record.type === 'characterData') pending.add(record.target);
        else record.addedNodes.forEach(node => pending.add(node));
      }
      // 第一批直接在 MutationObserver 回呼裡翻（在瀏覽器重畫之前），切換分頁時不會先閃一下中文；剩下的照舊分批到下一個畫格。
      if (!frame && pending.size) translateAddedNodes();
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [lang]);

  return <LanguageSwitch style={inline ? undefined : { position: 'fixed', zIndex: 10000, right: 12, top: 12, padding: '8px 12px', boxShadow: '0 2px 8px #0002' }} />;
}
