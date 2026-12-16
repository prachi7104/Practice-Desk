/**
 * Only scripts carrying this request's nonce run, plus whatever those scripts load. Text from an
 * uploaded file can therefore never execute, even if it reached the page as markup.
 */
export function contentSecurityPolicy(nonce: string, supabaseUrl: string, development: boolean) {
  return [
    "default-src 'self'",
    // React's development build uses eval for error overlays. Production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    // Development injects styles without a nonce for hot reloading.
    development ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    // Sign-in and direct uploads go to Supabase from the browser.
    `connect-src 'self' ${new URL(supabaseUrl).origin}${development ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
