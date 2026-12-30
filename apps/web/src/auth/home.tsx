import type { Role } from '@asm/shared';
import { Center, Loader } from '@mantine/core';
import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

/** Where a signed-in user lands: technicians work from their job list. */
export function homePath(role: Role | undefined): string {
  return role === 'TECHNICIAN' ? '/work-orders' : '/customers';
}

export function HomeRedirect() {
  const { user, ready } = useAuth();
  if (!ready) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }
  return <Navigate to={homePath(user?.role)} replace />;
}
