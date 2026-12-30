// Pre-hook helper: builds @asm/shared unless a parent (with-shared.mjs) already did.
import { spawnSync } from 'node:child_process';

if (process.env.ASM_SHARED_PREBUILT === '1') process.exit(0);

const r = spawnSync('pnpm --filter @asm/shared build', {
  shell: true,
  stdio: 'inherit',
  env: process.env,
});
if (r.error) console.error(r.error);
process.exit(r.status ?? 1);
