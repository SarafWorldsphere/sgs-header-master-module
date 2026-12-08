const basePath = "/headmaster";

const nextConfig = {
  allowedDevOrigins: ["16.112.236.67","sss-test.swais.in"],
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  transpilePackages: ["@saraswati/tenant-kit"],
};

export default nextConfig;