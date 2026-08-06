import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 上传大小上限：1GB（防止超大文件占用服务器和流量）
  experimental: {
    serverActions: {
      bodySizeLimit: "1gb",
    },
  },
};

export default nextConfig;
