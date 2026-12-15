import { handleBriefingGet, handleBriefingPost } from '@/lib/briefing-endpoint';
import { getBackend } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ merchantId: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { merchantId } = await params;
  return handleBriefingPost(req, merchantId, { backend: await getBackend() });
}

export async function GET(_req: Request, { params }: Ctx) {
  const { merchantId } = await params;
  return handleBriefingGet(merchantId, { backend: await getBackend() });
}
