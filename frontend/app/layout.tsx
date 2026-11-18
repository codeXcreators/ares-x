import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ARES-X Swarm Mission Control",
  description: "UAV-X Resilient BVLOS Swarm Challenge 2026 - Techfest IIT Bombay",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-slate-950 text-slate-100">{children}</body>
    </html>
  );
}

