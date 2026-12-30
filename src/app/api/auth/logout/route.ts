import { getRequestId, handleApiError, ok } from "@/lib/api-response";
import { clearSessionCookie } from "@/lib/auth";

export async function POST(request: Request) {
  const requestId = getRequestId(request);

  try {
    await clearSessionCookie();
    return ok({ ok: true }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
