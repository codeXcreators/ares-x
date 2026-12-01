import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#09090d",
          borderRadius: "36px",
          border: "3px solid rgba(236, 230, 223, 0.16)",
        }}
      >
        <svg width="136" height="136" viewBox="0 0 64 64" fill="none">
          <defs>
            <linearGradient id="ares-accent-apple" x1="21" y1="36" x2="43" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fb8761" />
              <stop offset="100%" stopColor="#b5367a" />
            </linearGradient>
          </defs>
          <path d="M10 17 V10 H17 M47 10 H54 V17 M10 47 V54 H17 M47 54 H54 V47" stroke="#ece6df" strokeOpacity="0.26" strokeWidth="1.5" strokeLinecap="square" />
          <path d="M13 28 L19 18 L21 21 L16 29 Z" fill="#ece6df" fillOpacity="0.28" />
          <path d="M51 28 L45 18 L43 21 L48 29 Z" fill="#ece6df" fillOpacity="0.28" />
          <path d="M32 10 L52 50 H42.5 L32 28.5 L21.5 50 H12 Z" fill="#ece6df" />
          <path d="M21 36 L32 42 L43 36 L39.5 43.5 L32 47.5 L24.5 43.5 Z" fill="url(#ares-accent-apple)" />
          <path d="M32 18.5 L35.8 27 L32 25.2 L28.2 27 Z" fill="#fb8761" />
          <polygon points="32,49.5 34.5,52 32,54.5 29.5,52" fill="#6fcf97" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
