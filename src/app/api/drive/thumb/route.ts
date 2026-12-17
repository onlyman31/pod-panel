import { NextResponse, type NextRequest } from "next/server";
import { DriveError, fetchThumbnail } from "@/lib/drive";

export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams.get("u");
  if (!u) return new NextResponse("missing", { status: 400 });
  try {
    const res = await fetchThumbnail(u);
    if (!res.ok || !res.body) return new NextResponse("not found", { status: 404 });
    return new NextResponse(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "image/png",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    const status = e instanceof DriveError && e.kind === "not_connected" ? 401 : 400;
    return new NextResponse("error", { status });
  }
}
