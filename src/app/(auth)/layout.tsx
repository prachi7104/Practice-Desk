import Link from "next/link";
import { AuthArtwork, Wordmark } from "@/components/brand/artwork";
import "../phase5-public.css";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="pd-auth">
      <aside className="pd-auth-brand" aria-label="Practice Desk">
        <Link href="/" aria-label="Practice Desk home"><Wordmark /></Link>
        <p className="pd-auth-tagline font-display">Make sense of<br /><span>every document.</span></p>
        <AuthArtwork className="pd-auth-art" />
        <p className="pd-auth-brand-note">Your documents. Your practice. Your clarity.</p>
      </aside>
      <div className="pd-auth-content">
        <div className="pd-auth-inner">{children}</div>
        <p className="pd-auth-privacy">Secure, independent practice workspaces.</p>
      </div>
    </main>
  );
}
