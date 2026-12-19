import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Component içinden çağrıldıysa çerez yazılamaz; proxy oturumu yeniler.
          }
        },
      },
    },
  );
}

/** Giriş yapmış kullanıcıyı döner; yoksa null. Sunucuda doğrulanmış bilgi kullanır. */
export async function getUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

/** Hızlı oturum bilgisi: JWT yerel doğrulanır (Supabase'e her seferinde gitmez); aynı istekte bir kez çalışır */
export const getAuth = cache(async (): Promise<{ id: string; email: string } | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return null;
  return { id: c.sub, email: (c.email as string | undefined) ?? "" };
});
