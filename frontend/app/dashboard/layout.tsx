import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Mission Command Center",
  description:
    "Live 3D tactical map, multi-hop RF mesh topology, and fault-recovery telemetry for ARES-X.",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
