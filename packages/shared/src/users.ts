import { z } from 'zod';
import { email, PageQuery, password, Role, type Timestamps } from './common.js';

export const LoginInput = z.object({ email, password: z.string().min(1) });
export type LoginInput = z.infer<typeof LoginInput>;

export const ChangePasswordInput = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: password,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: 'New password must be different from the current password',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  locationIds: string[];
  mustChangePassword: boolean;
};

export const UserCreateInput = z.object({
  name: z.string().trim().min(1),
  email,
  role: Role,
  locationIds: z.array(z.string().uuid()),
  temporaryPassword: password,
});
export type UserCreateInput = z.infer<typeof UserCreateInput>;

export const UserUpdateInput = z
  .object({
    name: z.string().trim().min(1),
    email,
    role: Role,
    locationIds: z.array(z.string().uuid()),
    active: z.boolean(),
  })
  .partial();
export type UserUpdateInput = z.infer<typeof UserUpdateInput>;

export const UserListQuery = PageQuery.extend({ q: z.string().trim().default('') });
export type UserListQuery = z.infer<typeof UserListQuery>;

export const ResetPasswordInput = z.object({ temporaryPassword: password });
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

/** Never includes a password hash. */
export type User = Timestamps & {
  name: string;
  email: string;
  role: Role;
  locationIds: string[];
  active: boolean;
};
