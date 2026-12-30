// Builds @asm/shared once, then runs `pnpm -r --if-present <script>` with the
// per-package pre-hooks told to skip their own shared build (they would race).
import { spawnSync } from 'node:child_process';

const script = process.argv[2];
if (!script) {
  console.error('usage: node scripts/with-shared.mjs <script>');
  process.exit(2);
}

function run(cmd, env) {
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env });
  if (r.error) {
    console.error(r.error);
    return 1;
  }
  return r.status ?? 1;
}

const build = run('pnpm --filter @asm/shared build', process.env);
if (build !== 0) process.exit(build);
process.exit(run(`pnpm -r --if-present ${script}`, { ...process.env, ASM_SHARED_PREBUILT: '1' }));
