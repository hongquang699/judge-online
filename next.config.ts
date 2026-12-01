import type { NextConfig } from 'next';

const config: NextConfig = {
  logging: { serverFunctions: false }, // bản dev in tham số của Server Action, trong đó có mật khẩu
  experimental: {
    // Admin dán test lớn qua form; code thí sinh vẫn bị giới hạn 64 KB trong action.
    serverActions: { bodySizeLimit: '20mb' },
  },
};

export default config;
