// Kết nối SQLite dùng chung và kiểu dữ liệu các dòng.
import type { DatabaseSync } from 'node:sqlite';
import { open } from './db-schema.ts';

export type User = { id: number; username: string; name: string; is_admin: number };
export type Submission = {
  id: number; user_id: number; problem: string; lang: string; code: string;
  verdict: string; detail: string; time_ms: number; memory_kb: number; created: number;
  machine: string; run: number; score: number; tests: string; // tests: JSON TestResult[] (lib/score/results.ts), rỗng khi chưa chấm hoặc lỗi biên dịch
  username?: string; name?: string;
};

// Một kết nối cho cả tiến trình (Next có thể nạp module này nhiều lần: dev reload, instrumentation và trang).
// Mở khi dùng lần đầu, không mở lúc import: `next build` nạp module ở nhiều tiến trình song song mà không cần DB.
const g = globalThis as unknown as { __judgeDb?: DatabaseSync };
export const db = { prepare: (sql: string) => (g.__judgeDb ??= open()).prepare(sql) };
