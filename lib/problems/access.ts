// Ai được thấy bài nào (bài ẩn chỉ quản trị viên thấy).
import { listProblems, loadProblem } from './load.ts';
import type { Problem } from './types.ts';

type Viewer = { is_admin: number };
const canSee = (p: Problem, user: Viewer) => !p.hidden || !!user.is_admin;

/** Các bài người này được thấy. */
export const problemsFor = (user: Viewer): Problem[] => listProblems().filter(p => canSee(p, user));

/** Như loadProblem, nhưng bài ẩn thì coi như không có với thí sinh. */
export function problemFor(id: string, user: Viewer): Problem | null {
  const p = loadProblem(id);
  return p && canSee(p, user) ? p : null;
}
