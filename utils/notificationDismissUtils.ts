import { Order, SectorAlertTolerances } from '../types';
import { getSectorAlertTolerances } from '../services/dataService';

const DISMISSED_STORAGE_KEY = 'texflow_dismissed_notifications_v1';
export const DISMISSED_NOTIFICATIONS_EVENT = 'texflow-dismissed-notifications-updated';

interface StoredDismissedPayload {
  signatures: Record<string, string>;
}

export const loadDismissedNotificationMap = (): Record<string, string> => {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredDismissedPayload>;
    if (!parsed || typeof parsed.signatures !== 'object' || !parsed.signatures) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.signatures)) {
      if (typeof k === 'string' && typeof v === 'string') {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
};

const saveDismissedNotificationMap = (map: Record<string, string>): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: StoredDismissedPayload = { signatures: map };
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent(DISMISSED_NOTIFICATIONS_EVENT, { detail: map }));
  } catch (err) {
    console.warn('Erro ao guardar estado de notificações limpas:', err);
  }
};

export const closeActiveBrowserNotifications = (): void => {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then(reg => {
        if (reg && typeof reg.getNotifications === 'function') {
          return reg.getNotifications().then(list => {
            list.forEach(n => n.close());
          });
        }
      })
      .catch(() => {});
  }
};

export const dismissNotifications = (
  entries: Array<{ docNr: string; signature: string }>
): Record<string, string> => {
  const current = loadDismissedNotificationMap();
  const next = { ...current };
  for (const entry of entries) {
    const key = String(entry.docNr || '').trim();
    if (!key) continue;
    next[key] = entry.signature;
  }
  saveDismissedNotificationMap(next);
  closeActiveBrowserNotifications();
  return next;
};

export const clearDismissedNotifications = (): Record<string, string> => {
  const empty: Record<string, string> = {};
  saveDismissedNotificationMap(empty);
  return empty;
};

export const isNotificationDismissed = (
  docNr: string,
  signature: string,
  dismissedMap: Record<string, string>
): boolean => {
  const key = String(docNr || '').trim();
  if (!key) return false;
  const stored = dismissedMap[key];
  return typeof stored === 'string' && stored === signature;
};

const getSectorDateForOrder = (order: Order, sectorId: string | null): Date | null => {
  if (!sectorId) return order.requestedDate;
  switch (sectorId) {
    case 'tecelagem':
      return order.dataTec;
    case 'felpo_cru':
      return order.felpoCruDate;
    case 'tinturaria':
      return order.tinturariaDate;
    case 'confeccao':
      return order.confDate;
    case 'embalagem':
      return order.armExpDate;
    case 'expedicao':
      return order.armExpDate;
    default:
      return order.requestedDate;
  }
};

/**
 * Gera uma assinatura determinística dos alertas ativos de um documento.
 * Quando o utilizador limpa a notificação, a assinatura atual é memorizada;
 * se surgir uma nova observação, paragem ou alteração futura, a assinatura muda
 * e a notificação volta a aparecer automaticamente.
 */
export const buildOrderAlertSignature = (
  ordersForDoc: Order[],
  sectorId: string | null = null,
  tolerances?: SectorAlertTolerances
): string => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tol = tolerances || getSectorAlertTolerances();

  let hasLate = false;
  const obsTokens: string[] = [];
  const stopTokens: string[] = [];
  const predTokens: string[] = [];

  for (const o of ordersForDoc) {
    const dateToCheck = getSectorDateForOrder(o, sectorId);
    if (dateToCheck && o.qtyOpen > 0) {
      const checkDate = new Date(dateToCheck);
      checkDate.setHours(0, 0, 0, 0);
      const diffDays = Math.floor((today.getTime() - checkDate.getTime()) / (1000 * 60 * 60 * 24));
      const limit = sectorId ? ((tol as any)[sectorId] ?? 0) : (tol.generalDelivery ?? 0);
      if (diffDays > limit || (!sectorId && checkDate < today)) {
        hasLate = true;
      }
    }

    if (o.sectorObservations) {
      for (const [sec, val] of Object.entries(o.sectorObservations)) {
        if (typeof val === 'string' && val.trim() !== '') {
          obsTokens.push(`${sec}:${val.trim()}`);
        }
      }
    }
    if (o.sectorStopReasons) {
      for (const [sec, val] of Object.entries(o.sectorStopReasons)) {
        if (typeof val === 'string' && val.trim() !== '') {
          stopTokens.push(`${sec}:${val.trim()}`);
        }
      }
    }
    if (o.sectorPredictedDates) {
      for (const [sec, val] of Object.entries(o.sectorPredictedDates)) {
        if (val) {
          const d = new Date(val);
          if (!isNaN(d.getTime())) {
            predTokens.push(`${sec}:${d.toISOString().slice(0, 10)}`);
          }
        }
      }
    }
  }

  obsTokens.sort();
  stopTokens.sort();
  predTokens.sort();

  return [
    hasLate ? 'L1' : 'L0',
    Array.from(new Set(obsTokens)).join(';'),
    Array.from(new Set(stopTokens)).join(';'),
    Array.from(new Set(predTokens)).join(';'),
  ].join('|');
};
