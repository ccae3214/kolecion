import { auth } from '@/auth';
import { query } from '@/lib/db';
import { getHrPrincipal } from '@/lib/hr-access';


import { createOrganizationAuditHandler } from '@/lib/hr-organization-audit';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createOrganizationAuditHandler({
  auth, getPrincipal: getHrPrincipal, query,
  ensure: async () => {}, // DDL 由啟動 migration 負責（第 18 項），request 路徑不再 ensure
  onError: error => console.error('hr_organization_audit_read_failed', error?.name || 'Error'),
});
