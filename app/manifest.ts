import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/nexus", name: "Nexus Personal Assistant", short_name: "Nexus",
    description: "Your connected personal assistant.",
    start_url: "/nexus", scope: "/", display: "standalone",
    background_color: "#050a1d", theme_color: "#050a1d",
    icons: [192, 512].map((size) => ({
      src: `/icons/nexus-${size}.png?v=orbit`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose: "any",
    })),
  };
}
