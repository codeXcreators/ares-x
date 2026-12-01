import { ImageResponse } from "next/og";

export const alt = "ARES-X — Autonomous Resilient Emergency Swarm";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#09090d",
          color: "#ece6df",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <svg width="48" height="48" viewBox="0 0 64 64" fill="none">
              <defs>
                <linearGradient id="ares-accent-og" x1="21" y1="36" x2="43" y2="48" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#fb8761" />
                  <stop offset="100%" stopColor="#b5367a" />
                </linearGradient>
              </defs>
              <rect width="64" height="64" rx="14" fill="#121218" stroke="#ece6df" strokeOpacity="0.2" strokeWidth="2" />
              <path d="M10 17 V10 H17 M47 10 H54 V17 M10 47 V54 H17 M47 54 H54 V47" stroke="#ece6df" strokeOpacity="0.26" strokeWidth="1.5" strokeLinecap="square" />
              <path d="M13 28 L19 18 L21 21 L16 29 Z" fill="#ece6df" fillOpacity="0.28" />
              <path d="M51 28 L45 18 L43 21 L48 29 Z" fill="#ece6df" fillOpacity="0.28" />
              <path d="M32 10 L52 50 H42.5 L32 28.5 L21.5 50 H12 Z" fill="#ece6df" />
              <path d="M21 36 L32 42 L43 36 L39.5 43.5 L32 47.5 L24.5 43.5 Z" fill="url(#ares-accent-og)" />
              <path d="M32 18.5 L35.8 27 L32 25.2 L28.2 27 Z" fill="#fb8761" />
              <polygon points="32,49.5 34.5,52 32,54.5 29.5,52" fill="#6fcf97" />
            </svg>
            <span style={{ fontSize: 22, letterSpacing: "0.18em", color: "#8d8892", fontWeight: 600 }}>
              PUSHPAK GRAND CHALLENGE 2026
            </span>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "8px 16px",
              border: "1px solid rgba(111, 207, 151, 0.4)",
              borderRadius: "4px",
              color: "#6fcf97",
              fontSize: 18,
              letterSpacing: "0.12em",
            }}
          >
            MESH ONLINE
          </div>
        </div>

        {/* Center Hero */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "880px" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "20px" }}>
            <span style={{ fontSize: 96, fontWeight: 900, letterSpacing: "-0.02em", lineHeight: 1, color: "#ece6df" }}>
              ARES-X
            </span>
            <span style={{ fontSize: 36, fontWeight: 700, color: "#fb8761", letterSpacing: "0.06em" }}>
              BREAK THE SWARM
            </span>
          </div>
          <div style={{ fontSize: 30, lineHeight: 1.35, color: "#8d8892" }}>
            Autonomous Resilient Emergency Swarm — communication-aware multi-UAV autonomy &amp; 3D Mission Command Center.
          </div>
        </div>

        {/* Bottom metadata strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(236, 230, 223, 0.16)",
            paddingTop: "24px",
            fontSize: 18,
            color: "#8d8892",
            letterSpacing: "0.08em",
          }}
        >
          <span>TECHFEST IIT BOMBAY • UAV-X BVLOS</span>
          <span style={{ color: "#fcfdbf" }}>SELF-HEALING MULTI-HOP MESH</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
