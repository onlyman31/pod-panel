import { NextResponse, type NextRequest } from "next/server";
import { DriveError, fetchFileThumbnail } from "@/lib/drive";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const size = Math.min(800, Math.max(64, Number(req.nextUrl.searchParams.get("s")) || 200));
  try {
    const res = await fetchFileThumbnail(id, size);
    if (!res.ok || !res.body) return new NextResponse("not found", { status: 404 });
    return new NextResponse(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "image/png",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    const status = e instanceof DriveError && e.kind === "not_connected" ? 401 : 404;
    return new NextResponse("error", { status });
  }
}
