// Kết quả từng test lưu trong bài nộp.

export type TestResult = { name: string; verdict: string; timeMs: number; memoryKb: number };

/** null nếu không có kết quả từng test. */
export function parseTests(json: string): TestResult[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) && v.length ? (v as TestResult[]) : null;
  } catch {
    return null;
  }
}

export type Results = Pick<TestResult, 'name' | 'verdict'>[];
export const passedNames = (results: Results) => new Set(results.filter(r => r.verdict === 'Đúng').map(r => r.name));
