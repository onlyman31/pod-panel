import { redirect } from "next/navigation";

/** Tasarımlarım, Tasarım Stüdyosu'na taşındı */
export default async function MyDesignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  redirect(sp.saklanan === "0" ? "/studyo?sekme=tasarim" : "/studyo?sekme=tasarim&saklanan=1");
}
