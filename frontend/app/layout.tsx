import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Instrument_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";

const bigShoulders = Big_Shoulders({
  variable: "--font-big-shoulders",
  subsets: ["latin"],
  weight: ["800", "900"],
  display: "swap",
  adjustFontFallback: false,
});

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const viewport: Viewport = {
  themeColor: "#09090d",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "ARES-X: break the swarm",
    template: "%s | ARES-X",
  },
  description:
    "A drone swarm that repairs its own radio link. Built for the UAV-X Resilient BVLOS Swarm Challenge, PUSHPAK Grand Challenge 2026, Techfest IIT Bombay.",
  applicationName: "ARES-X Mission Command Center",
  keywords: [
    "ARES-X",
    "UAV swarm",
    "BVLOS",
    "mesh network",
    "resilient autonomy",
    "PUSHPAK Grand Challenge",
    "Techfest IIT Bombay",
    "multi-UAV",
    "disaster response",
  ],
  authors: [{ name: "ARES-X Team" }],
  creator: "ARES-X Team",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "ARES-X",
    title: "ARES-X — Autonomous Resilient Emergency Swarm",
    description:
      "A drone swarm that repairs its own radio link. Communication-aware multi-UAV autonomy & 3D Mission Command Center.",
  },
  twitter: {
    card: "summary_large_image",
    title: "ARES-X — Autonomous Resilient Emergency Swarm",
    description:
      "A drone swarm that repairs its own radio link. Built for the UAV-X Resilient BVLOS Swarm Challenge.",
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${bigShoulders.variable} ${instrumentSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-bg text-fg">
        {children}
      </body>
    </html>
  );
}
