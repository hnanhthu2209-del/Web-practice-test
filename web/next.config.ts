import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Default is 1MB, which confirmImport (import/actions.ts) blows past
      // on any real docx/PDF/image bank source — it receives the original
      // File directly as a Server Action argument so it can archive it to
      // Storage unmodified. 20MB comfortably covers realistic bank sources
      // while still bounding request size.
      bodySizeLimit: "20mb",
    },
  },
};

export default nextConfig;
