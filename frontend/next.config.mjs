const basePath = "/headmaster";

const nextConfig = {
  allowedDevOrigins: ["16.112.236.67"],
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  transpilePackages: ["@saraswati/tenant-kit"],
  allowedDevOrigins: ["sss-test.swais.in"],
};

export default nextConfig;