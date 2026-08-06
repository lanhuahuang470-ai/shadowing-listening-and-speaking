import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 安全响应头
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // 防止点击劫持
          { key: 'X-Frame-Options', value: 'DENY' },
          // 禁止 MIME 类型嗅探
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Referrer 策略
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // XSS 防护（现代浏览器主要靠 CSP，这个是兼容旧浏览器）
          { key: 'X-XSS-Protection', value: '1; mode=block' },
        ],
      },
    ]
  },

  experimental: {
    // 中间件请求体大小上限：1GB（防止大文件上传被中间件截断）
    middlewareClientMaxBodySize: '1gb',
  },
};

export default nextConfig;
