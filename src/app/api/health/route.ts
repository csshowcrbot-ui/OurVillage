import { NextResponse } from "next/server";
import { getRequestId } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import { RailwayVolumeStorageProvider } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  let dbUp = false;
  let storageUp = false;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbUp = true;
  } catch (error) {
    console.error("[HEALTH_DB_ERROR]", { requestId, error });
  }

  try {
    const storage = new RailwayVolumeStorageProvider();
    storageUp = await storage.checkWritable();
  } catch (error) {
    console.error("[HEALTH_STORAGE_ERROR]", { requestId, error });
  }

  const overallStatus = dbUp ? (storageUp ? "ok" : "degraded") : "error";

  return NextResponse.json(
    {
      status: overallStatus,
      db: dbUp ? "up" : "down",
      storage: storageUp ? "ok" : "degraded",
      requestId,
    },
    {
      status: dbUp ? 200 : 503,
      headers: {
        "X-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
    }
  );
}
