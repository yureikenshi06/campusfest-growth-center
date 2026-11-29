import { updateTask, deleteTask } from "@/lib/mutations";
import { handle, body } from "@/lib/http";
type P = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, { params }: P) {
  return handle(async () => updateTask(Number((await params).id), await body(req)));
}
export async function DELETE(_: Request, { params }: P) {
  return handle(async () => deleteTask(Number((await params).id)));
}
