import { applyProposal } from "@/lib/chat/tools";
import { handle, body } from "@/lib/http";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const b = await body(req);
    return applyProposal((await params).id, b.action === "reject" ? "reject" : "confirm");
  });
}
