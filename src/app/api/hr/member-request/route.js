import { NextResponse, after } from 'next/server';
import { auth } from '@/auth';
import { getHrPrincipal, HR_ROLES } from '@/lib/hr-access';
import pool, { query } from '@/lib/db';
import { ensureSchema } from '@/lib/hr-schema';
import { ensureNotificationSchema, submitMemberRequest, MemberRequestConflict, notificationAuthority, dispatchNotifications, notifyAdminsOfMemberRequestInChat } from '@/lib/hr-notifications';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { normalizeRequestInfo, REQUEST_INFO_ERRORS } from '@/lib/hr-member-request-info';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: '請先登入。' }, { status: 401 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  try {
    await ensureSchema();
    await ensureNotificationSchema(pool);
    const body = await request.json();
    const requestedRole = String(body?.requestedRole || '');
    if (!HR_ROLES.has(requestedRole)) return NextResponse.json({ error: '請選擇工作者、雇主、仲介或訓練中心類型。' }, { status: 400 });
    // 仲介申請要附聯絡電話；「找不到我的公司」時 requestedAgencyId 可以空白，改附新仲介公司資料給管理者建立。
    const info = normalizeRequestInfo(requestedRole, body?.requestedAgencyType, body?.requestedInfo);
    if (info.error) return NextResponse.json({ error: REQUEST_INFO_ERRORS[info.error], code: info.error }, { status: 400 });
    const requestedInfo = info.value;
    const proposesNewAgency = !!requestedInfo?.newAgency;
    const requestedAgencyId = requestedRole === 'training_center' || proposesNewAgency ? null : Number(body?.requestedAgencyId);
    if (requestedRole !== 'training_center' && !proposesNewAgency) {
      if (!Number.isSafeInteger(requestedAgencyId) || requestedAgencyId <= 0) return NextResponse.json({ error: '請選擇所屬仲介。' }, { status: 400 });
      const agencyType = requestedRole === 'worker' ? 'philippines' : requestedRole === 'employer' ? 'taiwan' : null;
      const agency = agencyType
        ? await query('SELECT id FROM hr_agencies WHERE id=$1 AND active=TRUE AND agency_type=$2', [requestedAgencyId,agencyType])
        : await query('SELECT id FROM hr_agencies WHERE id=$1 AND active=TRUE', [requestedAgencyId]);
      if (!agency.length) return NextResponse.json({ error: '所屬仲介不存在、已停用或與申請身分不符。' }, { status: 400 });
    }
    const principal = await getHrPrincipal(session);
    if (principal?.role === 'admin') return NextResponse.json({ error: '管理者不需申請會員類型。' }, { status: 400 });
    if (principal?.role) return NextResponse.json({ error: '此帳號已有會員類型。' }, { status: 409 });

    const email = session.user.email?.trim().toLowerCase() || null;
    const lineUserId = session.user.lineUserId || null;
    if (!email && !lineUserId) return NextResponse.json({ error: '登入服務未提供可識別的帳號資料。' }, { status: 400 });
    const displayName = String(session.user.name || email?.split('@')[0] || 'LINE 會員').trim().slice(0, 160);
    const { member, notificationIds } = await submitMemberRequest(pool,
      { email, lineUserId, displayName, requestedRole, requestedAgencyId, requestedInfo }, notificationAuthority());
    // 新申請也寫進管理員的系統通知聊天室（和 LINE／email 同時發出）
    after(async () => { await notifyAdminsOfMemberRequestInChat(pool, member.id, notificationAuthority()); });
    if (notificationIds.length && process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN) {
      after(async () => {
        try { await dispatchNotifications(pool, { ids: notificationIds }); }
        catch { console.error('hr_notification_dispatch_deferred'); }
      });
    }
    return NextResponse.json({ pendingApproval: true, requestedRole: member.requested_role, requestedAgencyId: member.requested_agency_id }, { status: 201 });
  } catch (error) {
    if (error instanceof MemberRequestConflict) return NextResponse.json({ error: '會員或機構狀態已變更，請重新確認申請。' }, { status: 409 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: '申請資料格式不正確。' }, { status: 400 });
    if (error?.code === '23505') return NextResponse.json({ error: '此 Email 或 LINE 帳號已綁定其他會員。' }, { status: 409 });
    console.error('hr_member_request_failed', error?.name || 'Error');
    return NextResponse.json({ error: '送出申請失敗，請稍後再試。' }, { status: 500 });
  }
}
