/** Prisma does not escape LIKE wildcards in contains/ILIKE; do it so % and _ match literally. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, '\\$&');
