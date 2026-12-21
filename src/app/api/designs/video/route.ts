import { NextResponse, type NextRequest } from "next/server";
import { buildDesignVideo, deleteDesignVideo } from "@/lib/design-video";

export const maxDuration = 300;

/** 🎬 Video üret: mockuplardan ~10 sn kare slayt */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { id?: string } | null;
  try {
    const v = await buildDesignVideo(String(b?.id ?? ""));
    return NextResponse.json({ ok: true, video: v });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Video yapılamadı." });
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  await deleteDesignVideo(id);
  return NextResponse.json({ ok: true });
}
