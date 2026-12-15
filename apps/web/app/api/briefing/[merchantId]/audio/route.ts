import { handleBriefingAudioGet } from '@/lib/briefing-endpoint';
import { getBackend } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ merchantId: string }> }) {
  const { merchantId } = await params;
  const day = new URL(req.url).searchParams.get('day');
  return handleBriefingAudioGet(merchantId, day, { backend: await getBackend() });
}
