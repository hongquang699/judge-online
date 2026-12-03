import type { NextConfig } from 'next';

const config: NextConfig = {
  logging: { serverFunctions: false }, // bản dev in tham số của Server Action, trong đó có mật khẩu
  experimental: {
    // Admin dán test lớn qua form; code thí sinh vẫn bị giới hạn 64 KB trong action.
    serverActions: { bodySizeLimit: '20mb' },
  },
  // Chống clickjacking, sniff kiểu MIME và rò rỉ URL. Không đặt HSTS vì máy chủ chạy HTTP trong LAN.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
};

export default config;
