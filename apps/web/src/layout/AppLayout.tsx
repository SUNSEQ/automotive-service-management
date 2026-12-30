import { AppShell, Button, Group, NavLink, Select, Text } from '@mantine/core';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAccessibleLocations, useCurrentLocation } from '../auth/LocationContext';

export function AppLayout() {
  const { user, logout } = useAuth();
  const locations = useAccessibleLocations();
  const { locationId, setLocationId } = useCurrentLocation();
  const navigate = useNavigate();
  const mustChange = !!user?.mustChangePassword;

  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Text fw={700}>Service Manager</Text>
            {!mustChange && (
              <>
                {user?.role !== 'TECHNICIAN' && (
                  <NavLink component={Link} to="/customers" label="Customers" w="auto" />
                )}
                <NavLink
                  component={Link}
                  to="/work-orders"
                  label={user?.role === 'TECHNICIAN' ? 'My jobs' : 'Work orders'}
                  w="auto"
                />
                {user?.role !== 'TECHNICIAN' && (
                  <NavLink component={Link} to="/invoices" label="Invoices" w="auto" />
                )}
                {user?.role === 'ADMIN' && (
                  <>
                    <NavLink component={Link} to="/admin/locations" label="Locations" w="auto" />
                    <NavLink component={Link} to="/admin/users" label="Users" w="auto" />
                  </>
                )}
              </>
            )}
          </Group>
          <Group>
            {!mustChange && locations.length > 0 && (
              <Select
                aria-label="Location"
                w={200}
                allowDeselect={false}
                data={locations.map((l) => ({ value: l.id, label: l.name }))}
                value={locationId}
                onChange={(v) => v && setLocationId(v)}
              />
            )}
            <Text size="sm">{user?.name}</Text>
            <Button
              variant="default"
              size="xs"
              onClick={() => void logout().then(() => navigate('/login'))}
            >
              Log out
            </Button>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
