import React from 'react';
import {
  UniversalListingFilters,
  DEFAULT_UNIVERSAL_FILTERS,
  UNIVERSAL_FILTERS_STORAGE_KEY,
  loadUniversalFiltersFromStorage,
  saveUniversalFiltersToStorage,
  clearUniversalFiltersFromStorage,
} from '../utils/listingFilterUtils';

const SYNC_EVENT_NAME = 'universal-filters-storage-sync';

interface UseUniversalFiltersOptions {
  externalFilters?: UniversalListingFilters;
  onExternalUpdate?: (patch: Partial<UniversalListingFilters>) => void;
  onExternalReset?: () => void;
  storageKey?: string;
  clearOnMount?: boolean;
}

export function usePersistentUniversalFilters(options: UseUniversalFiltersOptions = {}) {
  const {
    externalFilters,
    onExternalUpdate,
    onExternalReset,
    storageKey = UNIVERSAL_FILTERS_STORAGE_KEY,
    clearOnMount = false,
  } = options;

  const instanceIdRef = React.useRef<string>(
    `uf_${Math.random().toString(36).slice(2)}_${Date.now()}`
  );

  const [storedFilters, setStoredFilters] = React.useState<UniversalListingFilters>(() => {
    if (clearOnMount) {
      return clearUniversalFiltersFromStorage(storageKey);
    }
    return loadUniversalFiltersFromStorage(storageKey);
  });

  const isControlled = Boolean(externalFilters);
  const filters = externalFilters || storedFilters;

  // Sincroniza alterações vindas de props externas diretamente no localStorage
  React.useEffect(() => {
    if (externalFilters) {
      saveUniversalFiltersToStorage(externalFilters, storageKey);
    }
  }, [externalFilters, storageKey]);

  // Ao montar cada página em modo não-controlado, relê o último estado do localStorage
  React.useEffect(() => {
    if (!externalFilters) {
      setStoredFilters(loadUniversalFiltersFromStorage(storageKey));
    }
  }, [externalFilters, storageKey]);

  // Mantém sincronização entre vistas/componentes e entre separadores do navegador
  React.useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === storageKey && !isControlled) {
        setStoredFilters(loadUniversalFiltersFromStorage(storageKey));
      }
    };

    const handleCustomSync = (e: Event) => {
      const customEvent = e as CustomEvent<{
        storageKey: string;
        sourceId: string;
        filters: UniversalListingFilters;
      }>;
      if (
        customEvent.detail &&
        customEvent.detail.storageKey === storageKey &&
        customEvent.detail.sourceId !== instanceIdRef.current &&
        !isControlled
      ) {
        setStoredFilters(customEvent.detail.filters);
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(SYNC_EVENT_NAME, handleCustomSync);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(SYNC_EVENT_NAME, handleCustomSync);
    };
  }, [storageKey, isControlled]);

  const broadcastSync = React.useCallback(
    (next: UniversalListingFilters) => {
      if (typeof window === 'undefined') return;
      window.dispatchEvent(
        new CustomEvent(SYNC_EVENT_NAME, {
          detail: {
            storageKey,
            sourceId: instanceIdRef.current,
            filters: next,
          },
        })
      );
    },
    [storageKey]
  );

  const updateFilters = React.useCallback(
    (patch: Partial<UniversalListingFilters>) => {
      if (onExternalUpdate) {
        onExternalUpdate(patch);
        return;
      }
      setStoredFilters(prev => {
        const next: UniversalListingFilters = { ...prev, ...patch };
        saveUniversalFiltersToStorage(next, storageKey);
        broadcastSync(next);
        return next;
      });
    },
    [onExternalUpdate, storageKey, broadcastSync]
  );

  const resetFilters = React.useCallback(() => {
    if (onExternalReset) {
      onExternalReset();
      return;
    }
    const defaults = clearUniversalFiltersFromStorage(storageKey);
    setStoredFilters({ ...DEFAULT_UNIVERSAL_FILTERS, ...defaults });
    broadcastSync(defaults);
  }, [onExternalReset, storageKey, broadcastSync]);

  return {
    filters,
    updateFilters,
    resetFilters,
  };
}
