import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ARES-X — Autonomous Resilient Emergency Swarm",
    short_name: "ARES-X",
    description:
      "Communication-aware multi-UAV autonomy stack and 3D GCS Mission Command Center for resilient BVLOS disaster response.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090d",
    theme_color: "#09090d",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
