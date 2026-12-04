import { readMorningSchedule } from "@/lib/server/morning-brief";
import { authorized, failure, response } from "@/lib/server/sync-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await authorized(request, true);
    return response(await readMorningSchedule());
  } catch (error) {
    return failure(error);
  }
}
