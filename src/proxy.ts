import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, publicEnv } from "@/lib/env";
import { contentSecurityPolicy } from "@/lib/http/csp";

/**
 * Sets the script policy and refreshes an expiring session. It makes no access decisions; guards and
 * row-level security do that.
 */
export async function proxy(request: NextRequest) {
  const env = publicEnv();
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy(nonce, env.supabaseUrl, process.env.NODE_ENV === "development");
  // Next.js reads the nonce from this request header and adds it to the scripts it renders.
  request.headers.set("Content-Security-Policy", policy);

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.supabaseUrl, env.supabasePublishableKey, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (updates, headers) => {
        for (const { name, value } of updates) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of updates) response.cookies.set(name, value, options);
        // Responses carrying session cookies must never be stored by a CDN.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });
  await supabase.auth.getClaims();
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health|api/internal).*)"],
};
