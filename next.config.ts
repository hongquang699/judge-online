import type { NextConfig } from 'next';

const config: NextConfig = {
  logging: { serverFunctions: false }, // bản dev in tham số của Server Action, trong đó có mật khẩu
  experimental: {
    // Admin dán test lớn qua form; code thí sinh vẫn bị giới hạn 64 KB trong action.
    // Cổng public của VS Code (devtunnels) đổi Origin thành localhost:<cổng> nhưng giữ x-forwarded-host là tên miền tunnel.
    // An toàn vì cookie phiên là SameSite=Lax: trang lạ POST sang không kèm phiên đăng nhập.
    serverActions: { bodySizeLimit: '20mb', allowedOrigins: ['localhost:3000', 'localhost:3001'] },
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
    }, {
      source: '/problem/:id/file', // trang đề nhúng file PDF bằng iframe cùng trang web
      headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
    }];
  },
};

export default config;
