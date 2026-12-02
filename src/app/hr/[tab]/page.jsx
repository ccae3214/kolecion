import { notFound, redirect } from 'next/navigation';
import { auth } from '@/auth';
import { getHrPrincipal } from '@/lib/hr-access';
import { WORKSPACE_TAB_SLUGS } from '@/lib/hr-workspace-routes';
import HrMemberPortal from '@/components/HrMemberPortal';
import HrMemberNavScroll from '@/components/HrMemberNavScroll';
import HrCallProvider from '@/components/HrCallProvider';
import '@/components/hr-member-mobile-nav.css';
import '@/components/hr-member-side-nav.css';
import '@/components/hr-member-admin-theme.css';
import '@/components/hr-call.css';
import '@/components/hr-scrollbars.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: '克雷迅人力仲介管理系統' };

const SIDE_NAV_ROLES = new Set(['worker', 'employer', 'agency', 'training_center']);

// 會員工作區分頁的網址（/hr/documents、/hr/process、/hr/chat…，對照表在 hr-workspace-routes.js）。
// 顯示的是和 /hr 同一個會員頁，由 HrMemberPortal 依網址打開對應分頁；這個會員看不到的分頁會自動回到工作起點。
export default async function HrWorkspaceTabPage({ params }) {
  const { tab } = await params;
  if (!Object.hasOwn(WORKSPACE_TAB_SLUGS, tab)) notFound();

  const session = await auth();
  if (!session?.user) redirect('/hr/login');

  const principal = await getHrPrincipal(session);
  // 系統管理員的管理頁沒有這些分頁。
  if (principal?.role === 'admin') redirect('/hr');

  const email = session.user.email || 'LINE 帳號';
  return <>
    <div className={SIDE_NAV_ROLES.has(principal?.role) ? 'hr-side-nav' : undefined}>
      <HrMemberPortal actor={{ name: session.user.name || email, email, hasLine: Boolean(session.user.lineUserId) }} />
    </div>
    <HrMemberNavScroll />
    <HrCallProvider />
  </>;
}
