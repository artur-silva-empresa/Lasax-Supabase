import React from 'react';
import {
  ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY,
  getArchivePendingTolerance,
} from '../services/dataService';

export const useArchivePendingTolerance = (): number => {
  const [tolerancePct, setTolerancePct] = React.useState<number>(() =>
    getArchivePendingTolerance()
  );

  React.useEffect(() => {
    const handleCustomUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail === 'number' && Number.isFinite(detail)) {
        setTolerancePct(detail);
      } else {
        setTolerancePct(getArchivePendingTolerance());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY) {
        setTolerancePct(getArchivePendingTolerance());
      }
    };

    window.addEventListener('archive_pending_tolerance_updated', handleCustomUpdate);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('archive_pending_tolerance_updated', handleCustomUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return tolerancePct;
};
