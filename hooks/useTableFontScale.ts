import React from 'react';

export const TABLE_FONT_SCALE_STORAGE_KEY = 'texflow_table_font_scale_pct';
export const TABLE_FONT_SCALE_EVENT = 'table_font_scale_updated';
export const TABLE_FONT_SCALE_MIN = 80;
export const TABLE_FONT_SCALE_MAX = 140;
export const TABLE_FONT_SCALE_STEP = 5;
export const TABLE_FONT_SCALE_DEFAULT = 100;

export const clampTableFontScale = (value: number): number => {
  if (!Number.isFinite(value)) return TABLE_FONT_SCALE_DEFAULT;
  const clamped = Math.min(TABLE_FONT_SCALE_MAX, Math.max(TABLE_FONT_SCALE_MIN, value));
  return Math.round(clamped / TABLE_FONT_SCALE_STEP) * TABLE_FONT_SCALE_STEP;
};

export const getStoredTableFontScale = (): number => {
  if (typeof window === 'undefined') return TABLE_FONT_SCALE_DEFAULT;
  try {
    const raw = window.localStorage.getItem(TABLE_FONT_SCALE_STORAGE_KEY);
    if (!raw) return TABLE_FONT_SCALE_DEFAULT;
    const parsed = Number(raw);
    return clampTableFontScale(parsed);
  } catch {
    return TABLE_FONT_SCALE_DEFAULT;
  }
};

export const saveTableFontScale = (nextPct: number): number => {
  const safe = clampTableFontScale(nextPct);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TABLE_FONT_SCALE_STORAGE_KEY, String(safe));
    } catch {
      // Ignorar erros de quota/acesso ao localStorage
    }
    window.dispatchEvent(new CustomEvent(TABLE_FONT_SCALE_EVENT, { detail: safe }));
  }
  return safe;
};

export const useTableFontScale = () => {
  const [scalePct, setScalePctState] = React.useState<number>(() => getStoredTableFontScale());

  React.useEffect(() => {
    const handleCustomUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail === 'number' && Number.isFinite(detail)) {
        setScalePctState(clampTableFontScale(detail));
      } else {
        setScalePctState(getStoredTableFontScale());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === TABLE_FONT_SCALE_STORAGE_KEY) {
        setScalePctState(getStoredTableFontScale());
      }
    };

    window.addEventListener(TABLE_FONT_SCALE_EVENT, handleCustomUpdate);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(TABLE_FONT_SCALE_EVENT, handleCustomUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setScalePct = React.useCallback((nextPct: number) => {
    const safe = saveTableFontScale(nextPct);
    setScalePctState(safe);
  }, []);

  const resetScale = React.useCallback(() => {
    const safe = saveTableFontScale(TABLE_FONT_SCALE_DEFAULT);
    setScalePctState(safe);
  }, []);

  return { scalePct, setScalePct, resetScale };
};
