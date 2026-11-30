// /api/v1/project-numbers — DK-3 (Vector, owner's answer D-3): another tool reserves a number of the project chrono without a
// project (POST) and lists the reserved numbers (GET). Server to server, authenticated by the tool's key (PROJECT_NUMBERS_KEYS),
// no session. The work and the status codes: src/server/api/project-numbers.ts; contract: docs/delivery-9/notes-k4-dk3.md.
import { handleListProjectNumbers, handleReserveProjectNumber } from '@/server/api/project-numbers';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleReserveProjectNumber(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleListProjectNumbers(request);
}
