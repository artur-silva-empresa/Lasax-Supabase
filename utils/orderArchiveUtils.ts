import { Order } from '../types';

export const parseArchiveBool = (val: unknown): boolean => {
  if (val === true || val === 1) return true;
  if (val === false || val === 0 || val === null || val === undefined || val === '') return false;
  const normalized = String(val).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'sim' || normalized === 'yes' || normalized === 's';
};

export const isOrderItemArchived = (order: Partial<Order> | null | undefined): boolean => {
  if (!order) return false;
  const raw = order as Record<string, unknown>;
  if (parseArchiveBool(raw.isArchived) || parseArchiveBool(raw.is_archived)) {
    return true;
  }
  const hasArchivedAt = Boolean(raw.archivedAt || raw.archived_at);
  if (hasArchivedAt && raw.isArchived !== false && raw.is_archived !== false) {
    return true;
  }
  return false;
};

export const getNormalizedDocKey = (order: Partial<Order> | null | undefined): string => {
  if (!order) return '';
  const docNr = typeof order.docNr === 'string' ? order.docNr.trim() : String(order.docNr || '').trim();
  if (docNr) return docNr;
  return order.id ? `item-${String(order.id).trim()}` : '';
};

export const getArchivedDocNrSet = (orders: Order[]): Set<string> => {
  const archivedDocs = new Set<string>();
  for (const order of orders) {
    if (isOrderItemArchived(order)) {
      const key = getNormalizedDocKey(order);
      if (key) archivedDocs.add(key);
    }
  }
  return archivedDocs;
};

export const isOrderDocumentArchived = (order: Order, archivedDocSet?: Set<string>): boolean => {
  if (isOrderItemArchived(order)) return true;
  if (!archivedDocSet || archivedDocSet.size === 0) return false;
  const key = getNormalizedDocKey(order);
  return key ? archivedDocSet.has(key) : false;
};

export const filterOutArchivedOrders = (orders: Order[]): Order[] => {
  if (!orders || orders.length === 0) return [];
  const archivedDocs = getArchivedDocNrSet(orders);
  return orders.filter(order => !isOrderDocumentArchived(order, archivedDocs));
};

// Local resilient archive override registry (prevents RLS upsert failures or partial batches from reverting archive state)
const ARCHIVE_OVERRIDES_STORAGE_KEY = 'texflow_archive_overrides_v1';

export interface ArchiveOverrideEntry {
  isArchived: boolean;
  archivedAt: string | null;
  archivedBy?: string;
  updatedAt: number;
}

export const getLocalArchiveOverrides = (): Record<string, ArchiveOverrideEntry> => {
  try {
    const raw = localStorage.getItem(ARCHIVE_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const setLocalArchiveOverride = (
  docNr: string,
  isArchived: boolean,
  archivedAt: Date | null,
  archivedBy?: string
): void => {
  const key = String(docNr || '').trim();
  if (!key) return;
  try {
    const current = getLocalArchiveOverrides();
    current[key] = {
      isArchived,
      archivedAt: archivedAt ? archivedAt.toISOString() : null,
      archivedBy: isArchived ? (archivedBy || 'Admin') : undefined,
      updatedAt: Date.now(),
    };
    localStorage.setItem(ARCHIVE_OVERRIDES_STORAGE_KEY, JSON.stringify(current));
  } catch (err) {
    console.warn('Falha ao guardar estado local de arquivo:', err);
  }
};

export const clearLocalArchiveOverrides = (): void => {
  try {
    localStorage.removeItem(ARCHIVE_OVERRIDES_STORAGE_KEY);
  } catch {}
};

export const normalizeDocumentArchiveConsistency = (orders: Order[]): Order[] => {
  if (!orders || orders.length === 0) return [];
  const overrides = getLocalArchiveOverrides();

  // Primeiro pass: descobrir todos os docs arquivados tanto pelos registos como pelos overrides locais
  const archivedDocInfo = new Map<string, { archivedAt: Date | null; archivedBy?: string }>();
  const explicitlyUnarchivedDocs = new Set<string>();

  Object.entries(overrides).forEach(([docKey, entry]) => {
    if (entry.isArchived) {
      archivedDocInfo.set(docKey, {
        archivedAt: entry.archivedAt ? new Date(entry.archivedAt) : new Date(),
        archivedBy: entry.archivedBy,
      });
    } else {
      explicitlyUnarchivedDocs.add(docKey);
    }
  });

  for (const order of orders) {
    const docKey = getNormalizedDocKey(order);
    if (!docKey) continue;
    if (isOrderItemArchived(order) && !explicitlyUnarchivedDocs.has(docKey)) {
      if (!archivedDocInfo.has(docKey)) {
        archivedDocInfo.set(docKey, {
          archivedAt: order.archivedAt ? new Date(order.archivedAt) : new Date(),
          archivedBy: order.archivedBy,
        });
      }
    }
  }

  return orders.map(order => {
    const docKey = getNormalizedDocKey(order);
    if (!docKey) return order;

    if (explicitlyUnarchivedDocs.has(docKey)) {
      if (!isOrderItemArchived(order)) return order;
      return {
        ...order,
        isArchived: false,
        archivedAt: null,
        archivedBy: undefined,
      };
    }

    const docInfo = archivedDocInfo.get(docKey);
    if (docInfo) {
      if (order.isArchived) return order;
      return {
        ...order,
        isArchived: true,
        archivedAt: order.archivedAt || docInfo.archivedAt,
        archivedBy: order.archivedBy || docInfo.archivedBy,
      };
    }

    return order;
  });
};

