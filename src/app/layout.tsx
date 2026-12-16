import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Practice Desk", template: "%s · Practice Desk" },
  description: "Review client documents and ask questions you can check against the source.",
  robots: { index: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page must render per request: a prebuilt page cannot carry the nonce its scripts need.
  await connection();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full bg-background antialiased`}>
      <body className="min-h-full bg-muted/30">{children}</body>
    </html>
  );
}
