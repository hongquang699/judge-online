// Các máy chấm đang báo mình trong Redis (worker/src/report.rs).
import type { createClient } from 'redis';

type Client = ReturnType<typeof createClient>;

export type Machine = { name: string; helper: boolean; workers: number; slots: number; busy: number; speed: number; version: string; current: boolean };

export async function readMachines(pub: Client): Promise<Machine[]> {
  if (!pub.isReady) return []; // Redis mất: lệnh sẽ nằm chờ và treo trang
  const version = await pub.get('judge:version'), keys: string[] = [];
  for await (const batch of pub.scanIterator({ MATCH: 'judge:worker:*', COUNT: 100 })) keys.push(...batch);
  const list = keys.length ? await pub.mGet(keys) : [];
  return list.flatMap(raw => {
    try {
      const m = JSON.parse(raw ?? '') as Machine;
      return typeof m?.name === 'string' ? [{ ...m, current: m.version === version }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => Number(a.helper) - Number(b.helper) || a.name.localeCompare(b.name));
}
