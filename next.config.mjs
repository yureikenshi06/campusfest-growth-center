/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  outputFileTracingIncludes: { "/**": ["./data/seed/**"] },
};
export default nextConfig;

// Lets `next dev` read Cloudflare bindings when developing for Workers (no-op otherwise).
if (process.env.NODE_ENV === "development" && process.env.CF_DEV === "1") {
  const { initOpenNextCloudflareForDev } = await import("@opennextjs/cloudflare");
  initOpenNextCloudflareForDev();
}
