import { inspectReaOfflineSource } from '@/lib/server/rea-offline-inspection';
import { handleReaReconstruction } from './handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleReaReconstruction(request, inspectReaOfflineSource);
}
