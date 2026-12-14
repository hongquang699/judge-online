// Kiểu dữ liệu của đề bài.

export const PROBLEM_ID = /^[a-z0-9_-]{1,30}$/;

export type Test = { name: string; input: string; output: string };
// points: điểm tối đa của bài; weights: trọng số từng test (mặc định 1);
// nextTest: tên test kế tiếp, không dùng lại tên đã xóa để kết quả cũ không khớp nhầm test mới.
// basePoints: điểm tối đa đã đặt, dùng lại khi bỏ nhóm.
// subtasks: nhóm test, đúng hết mới được điểm; có nhóm thì điểm tối đa là tổng các nhóm và không dùng trọng số.
export type Subtask = { points: number; tests: string[] };
// hidden: chỉ quản trị viên thấy và nộp được; không tính vào xếp hạng.
export type ProblemMeta = { title: string; timeLimit: number; memoryLimit: number; statement: string; points: number; weights: Record<string, number>; nextTest?: number; subtasks?: Subtask[]; basePoints?: number; hidden?: boolean };
export type Problem = ProblemMeta & { id: string; tests: Test[]; file: string | null };

// File đề được phép tải lên; không nhận HTML/SVG vì trình duyệt sẽ chạy script trong đó.
export const STATEMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain; charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
