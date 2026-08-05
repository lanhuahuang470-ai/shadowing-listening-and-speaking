import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 上传大小上限：200MB（防止超大文件占用服务器和流量）
  experimental: {
    serverActions: {
      bodySizeLimit: "200mb",
    },
  },
};

export default nextConfig;
