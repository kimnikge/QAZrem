import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { getLocations, type Location } from '../api';
import { useAuth } from './AuthContext';

type LocationContextType = {
  /** Складские локации-филиалы (для глобального переключателя) */
  locations: Location[];
  currentLocationId: number | null;
  setCurrentLocationId: (id: number | null) => void;
  currentLocation: Location | null;
};

const LocationContext = createContext<LocationContextType | null>(null);
const STORAGE_KEY = 'qazrem_location_id';

export function LocationProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [currentLocationId, setCurrentLocationIdState] = useState<number | null>(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    const n = Number(raw);
    return raw && Number.isFinite(n) && n > 0 ? n : null;
  });

  // Грузим после входа: до логина токена ещё нет
  useEffect(() => {
    if (!isAuthenticated) return;
    getLocations()
      .then((rows) => setLocations(rows.filter((l) => l.is_stock_location !== false)))
      .catch(() => {});
  }, [isAuthenticated]);

  useEffect(() => {
    if (locations.length === 0 || currentLocationId == null) return;
    if (!locations.some((l) => l.id === currentLocationId)) {
      setCurrentLocationIdState(null);
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [locations, currentLocationId]);

  function setCurrentLocationId(id: number | null) {
    setCurrentLocationIdState(id);
    if (id == null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(id));
  }

  const currentLocation = locations.find((l) => l.id === currentLocationId) ?? null;

  return (
    <LocationContext.Provider value={{ locations, currentLocationId, setCurrentLocationId, currentLocation }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationContext() {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocationContext must be used within LocationProvider');
  return ctx;
}
