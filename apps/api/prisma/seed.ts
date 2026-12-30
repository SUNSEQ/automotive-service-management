import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password';

type SeedEnv = Record<string, string | undefined>;

function required(env: SeedEnv, key: string): string {
  const v = env[key]?.trim();
  if (!v) throw new Error(`${key} is required to seed the first admin`);
  return v;
}

/** Creates the first admin and location only when no user exists yet. */
export async function seed(prisma: PrismaClient, env: SeedEnv = process.env): Promise<void> {
  if ((await prisma.user.count()) > 0) return;

  const email = required(env, 'SEED_ADMIN_EMAIL').toLowerCase();
  const password = required(env, 'SEED_ADMIN_PASSWORD');
  const locationName = required(env, 'SEED_LOCATION_NAME');
  const locationCode = required(env, 'SEED_LOCATION_CODE');
  if (!/^[A-Z]{2,4}$/.test(locationCode)) {
    throw new Error('SEED_LOCATION_CODE must be 2-4 uppercase letters (A-Z)');
  }
  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    const location = await tx.location.create({
      data: {
        name: locationName,
        code: locationCode,
        address: '',
        phone: '',
        taxRateBps: 0,
        laborRateCents: 0,
      },
    });
    const admin = await tx.user.create({
      data: { name: 'Administrator', email, passwordHash, role: 'ADMIN' },
    });
    await tx.userLocation.create({ data: { userId: admin.id, locationId: location.id } });
  });
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seed(prisma)
    .catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
