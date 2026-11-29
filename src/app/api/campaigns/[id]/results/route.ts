import { logResults } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => logResults((await params).id, await body(req)));
}
