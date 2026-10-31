import type { Location } from '@asm/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

const STORAGE_KEY = 'asm.locationId';

type LocationState = {
  locations: Location[];
  locationId: string;
  setLocationId(id: string): void;
};

const LocationContext = createContext<LocationState | null>(null);

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [stored, setStored] = useState<string | null>(readStored);
  const active = !!user && !user.mustChangePassword;
  const userId = user?.id;

  useEffect(() => {
    if (!active) {
      setLocations([]);
      return;
    }
    let cancelled = false;
    api<Location[]>('GET', '/locations')
      .then((l) => !cancelled && setLocations(l))
      .catch(() => !cancelled && setLocations([]));
    return () => {
      cancelled = true;
    };
  }, [active, userId]);

  const setLocationId = useCallback((id: string) => {
    setStored(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* storage unavailable; keep in memory only */
    }
  }, []);

  // Falls back to the first accessible location if nothing (valid) is stored.
  const locationId = locations.find((l) => l.id === stored)?.id ?? locations[0]?.id ?? '';

  const value = useMemo(
    () => ({ locations, locationId, setLocationId }),
    [locations, locationId, setLocationId],
  );
  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useCurrentLocation(): {
  locationId: string;
  setLocationId(id: string): void;
} {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useCurrentLocation must be used within LocationProvider');
  return { locationId: ctx.locationId, setLocationId: ctx.setLocationId };
}

export function useAccessibleLocations(): Location[] {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useAccessibleLocations must be used within LocationProvider');
  return ctx.locations;
}
