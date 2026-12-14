import { verdictClass } from '@/lib/format';

export function Verdict({ v }: { v: string }) {
  return <span className={`v ${verdictClass(v)}`}>{v}</span>;
}
