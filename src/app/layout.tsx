import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import "./globals.css";

const geist = localFont({ src: "./fonts/geist-latin.woff2", variable: "--font-interface", weight: "100 900", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono-latin.woff2", variable: "--font-geist-mono", weight: "100 900", display: "swap", preload: false });
const manrope = localFont({ src: "./fonts/Manrope.ttf", variable: "--font-manrope", weight: "200 800", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Practice Desk", template: "%s · Practice Desk" },
  description: "Review client documents and ask questions you can check against the source.",
  robots: { index: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Pages render per request so scripts receive their CSP nonce.
  await connection();
  return (
    <html lang="en" className={`${geist.variable} ${mono.variable} ${manrope.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
