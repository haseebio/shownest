import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

// Only the public landing is indexable. The app itself is behind login.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/`,
      changeFrequency: "monthly",
      priority: 1,
    },
  ];
}
