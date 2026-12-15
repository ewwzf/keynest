import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // argon2 是原生模块，pg 会做动态 require，两者都不能被打进 bundle
  serverExternalPackages: ["argon2", "pg"]
};

export default nextConfig;