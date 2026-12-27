import { redirect } from "next/navigation";
import { createClient, getAuth } from "@/lib/supabase/server";
import { signOut } from "./actions";
import { Nav } from "./nav";
import { Warmup } from "./warmup";
import { ThemeToggle } from "./theme-toggle";
import { HealthStrip } from "./health-strip";
import { Suspense } from "react";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuth();
  if (!user) redirect("/giris");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("company_name").eq("id", user.id).maybeSingle();

  const company = profile?.company_name || user.email || "";

  return (
    <div className="flex min-h-screen flex-wrap">
      <nav
        aria-label="Ana menü"
        className="flex max-w-full flex-[1_1_220px] flex-col gap-1.5 bg-side px-4 py-6 text-[#c9ced8]"
      >
        <div className="px-3 pb-1 font-display text-xl font-bold text-white">POD Panel</div>
        <div className="mx-3 mb-4 rounded-lg bg-[#232833] px-2.5 py-2 text-xs leading-snug">
          Hesap
          <br />
          <strong className="text-sm text-white">{company}</strong>
        </div>
        <div className="mx-3 mb-3">
          <ThemeToggle />
        </div>
        <Nav />
        <Warmup />
        <div className="min-h-6 flex-grow" />
        <form action={signOut}>
          <button
            type="submit"
            className="min-h-11 w-full cursor-pointer rounded-lg border border-[#343b48] px-3 text-left text-sm hover:bg-[#232833]"
          >
            Çıkış yap
          </button>
        </form>
      </nav>
      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-6 px-5 py-8 sm:px-10">
        <Suspense fallback={null}>
          <HealthStrip />
        </Suspense>
        {children}
      </main>
    </div>
  );
}
