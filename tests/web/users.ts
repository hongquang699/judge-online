import { register } from '../../lib/auth/register.ts';

/** alice (id 1) là quản trị viên vì đăng ký đầu tiên, bob (id 2) là thí sinh. */
export function seedUsers(): void {
  for (const u of ['alice', 'bob']) register(u, 'secret1');
}
