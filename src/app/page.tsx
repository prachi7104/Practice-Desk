import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import { DocumentArtwork, Wordmark } from "@/components/brand/artwork";
import "./phase5-public.css";

const features = [
  { title: "Upload effortlessly", detail: "PDFs, scans and images." },
  { title: "Extract intelligently", detail: "Structured data with sources." },
  { title: "Ask with confidence", detail: "Answers backed by evidence." },
];

export default function Home() {
  return (
    <div className="pd-landing">
      <header className="pd-landing-nav">
        <Link href="/" aria-label="Practice Desk home"><Wordmark mark /></Link>
        <nav aria-label="Public navigation">
          <Link href="#features">Features</Link>
          <Link href="#how-it-works">How it works</Link>
          <Link href="/signin">Sign in</Link>
          <Link href="/signup" className="pd-landing-primary">Get started <ArrowUpRight aria-hidden size={16} /></Link>
        </nav>
      </header>

      <main>
        <section className="pd-landing-hero" aria-labelledby="landing-title">
          <div className="pd-landing-copy">
            <p className="pd-landing-kicker">Intelligence for accountants</p>
            <h1 id="landing-title" className="font-display">Less paperwork.<br />More clarity.</h1>
            <p className="pd-landing-description">Turn complex client documents into structured, searchable information and answers you can verify.</p>
            <div className="pd-landing-actions">
              <Link href="/signup" className="pd-landing-primary">Create your practice <ArrowUpRight aria-hidden size={18} /></Link>
              <Link href="#how-it-works" className="pd-landing-explore">Explore the platform <ArrowRight aria-hidden size={18} /></Link>
            </div>
          </div>
          <figure className="pd-landing-figure" aria-label="Illustration of an invoice with a source reference">
            <DocumentArtwork className="pd-landing-art" />
            <figcaption className="pd-landing-evidence">
              <span className="pd-landing-evidence-icon"><Check aria-hidden size={19} /></span>
              <span><strong>Source-linked evidence</strong><small>Original invoice · Page 1</small></span>
            </figcaption>
          </figure>
        </section>

        <section id="features" aria-label="Features">
          <ol className="pd-landing-features" id="how-it-works" aria-label="How it works">
            {features.map(({ title, detail }, index) => (
              <li key={title}>
                <p className="pd-landing-step" aria-hidden>0{index + 1}</p>
                <h2 className="font-display">{title}</h2>
                <p>{detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
