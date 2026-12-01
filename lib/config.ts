import path from 'node:path';

// Next chạy từ thư mục gốc dự án (cả dev, build, start và trong Docker: /app).
const ROOT = process.cwd();

export const PROBLEMS_DIR = process.env.PROBLEMS_DIR || path.join(ROOT, 'problems');
export const ATTACHMENTS_DIR = process.env.ATTACHMENTS_DIR || path.join(ROOT, 'attachments');
export const WORK_DIR = path.join(ROOT, 'work');
export const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'judge.db');
export const REDIS_URL = process.env.REDIS_URL;
