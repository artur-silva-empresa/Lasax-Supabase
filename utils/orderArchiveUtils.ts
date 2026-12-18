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

// --- REGISTO LOCAL/REMOTO DE ENCOMENDAS AUSENTES DO EXCEL DO ERP ---
export const ERP_MISSING_ARCHIVE_STORAGE_KEY = 'texflow_awaiting_archive_erp_keys_v1';

export interface ErpMissingArchiveRegistry {
  ids: string[];
  compositeKeys: string[];
}

export const getOrderCompositeArchiveKey = (order: Partial<Order> | null | undefined): string => {
  if (!order) return '';
  const docNr = typeof order.docNr === 'string' ? order.docNr.trim() : String(order.docNr || '').trim();
  if (!docNr) return '';
  const itemNr = order.itemNr !== undefined && order.itemNr !== null ? String(order.itemNr).trim() : '';
  return itemNr !== '' ? `${docNr}-${itemNr}` : docNr;
};

export const buildErpMissingArchiveRegistry = (orders: Order[]): ErpMissingArchiveRegistry => {
  const ids = new Set<string>();
  const compositeKeys = new Set<string>();
  for (const order of orders) {
    if (isOrderItemArchived(order)) continue;
    if (parseArchiveBool((order as any).awaitingArchiveFromErp ?? (order as any).awaiting_archive_from_erp)) {
      if (order.id) ids.add(String(order.id).trim());
      const ck = getOrderCompositeArchiveKey(order);
      if (ck) compositeKeys.add(ck);
    }
  }
  return {
    ids: Array.from(ids),
    compositeKeys: Array.from(compositeKeys),
  };
};

export const getLocalErpMissingArchiveRegistry = (): ErpMissingArchiveRegistry => {
  try {
    const raw = localStorage.getItem(ERP_MISSING_ARCHIVE_STORAGE_KEY);
    if (!raw) return { ids: [], compositeKeys: [] };
    const parsed = JSON.parse(raw);
    return {
      ids: Array.isArray(parsed?.ids) ? parsed.ids.map(String) : [],
      compositeKeys: Array.isArray(parsed?.compositeKeys) ? parsed.compositeKeys.map(String) : [],
    };
  } catch {
    return { ids: [], compositeKeys: [] };
  }
};

export const setLocalErpMissingArchiveRegistry = (registry: ErpMissingArchiveRegistry): void => {
  try {
    localStorage.setItem(ERP_MISSING_ARCHIVE_STORAGE_KEY, JSON.stringify(registry));
  } catch (err) {
    console.warn('Falha ao guardar registo local de encomendas ausentes no ERP:', err);
  }
};

export const clearLocalErpMissingArchiveRegistry = (): void => {
  try {
    localStorage.removeItem(ERP_MISSING_ARCHIVE_STORAGE_KEY);
  } catch {}
};

export const applyErpMissingArchiveRegistry = (
  orders: Order[],
  registry?: ErpMissingArchiveRegistry | null
): Order[] => {
  if (!orders || orders.length === 0) return [];
  const effectiveRegistry = registry || getLocalErpMissingArchiveRegistry();
  const idSet = new Set(effectiveRegistry?.ids || []);
  const compositeSet = new Set(effectiveRegistry?.compositeKeys || []);
  if (idSet.size === 0 && compositeSet.size === 0) {
    return orders;
  }

  return orders.map(order => {
    if (isOrderItemArchived(order)) {
      return order.awaitingArchiveFromErp ? { ...order, awaitingArchiveFromErp: false } : order;
    }
    if (order.awaitingArchiveFromErp) return order;
    const idStr = order.id ? String(order.id).trim() : '';
    const ck = getOrderCompositeArchiveKey(order);
    if ((idStr && idSet.has(idStr)) || (ck && compositeSet.has(ck))) {
      return { ...order, awaitingArchiveFromErp: true };
    }
    return order;
  });
};

// --- CLASSIFICAÇÃO AUTOMÁTICA: AGUARDA ARQUIVAMENTO vs PENDENTES DE ARQUIVO ---
// Compara "Qtd Pedida" (qtyRequested), "Facturada" (qtyBilled), "Em Aberto" (qtyOpen)
// e ausência no último ficheiro Excel do ERP externo (awaitingArchiveFromErp):
// - 'awaiting' ("Aguarda Arquivamento"):
//     1) Encomenda estava na BD mas não consta no ficheiro Excel do ERP carregado (já arquivada no ERP); OU
//     2) "Facturada" >= "Qtd Pedida" ou até menos X% (qtyBilled >= qtyRequested * (1 - X/100)); OU
//     3) "Em Aberto" <= 0 (zero ou negativo).
//   SÓ as encomendas em que TODOS os itens cumpram os critérios são classificadas como "Aguarda Arquivamento".
// - 'pending' ("Pendentes de Arquivo"):
//     1) Ao nível da linha: não cumpre 'awaiting', e "Em Aberto" > 0 e <= X% da Qtd Pedida.
//     2) Ao nível da encomenda (e de todos os seus itens): caso a encomenda tenha pelo menos 1 item que
//        cumpra 'awaiting' ou 'pending', mas tenha algum item que não cumpra 'awaiting'.

export type ArchiveQueueStatus = 'awaiting' | 'pending' | 'none';

export interface DocumentArchiveSummary {
  docStatus: ArchiveQueueStatus;
  awaitingCount: number;
  pendingCount: number;
  totalCount: number;
  fromErpMissingCount: number;
}

export const getOrderLineArchiveStatus = (
  order: Partial<Order> | null | undefined,
  pendingTolerancePct: number
): ArchiveQueueStatus => {
  if (!order) return 'none';
  if (isOrderItemArchived(order)) return 'none';

  const raw = order as Record<string, unknown>;
  if (parseArchiveBool(raw.awaitingArchiveFromErp ?? raw.awaiting_archive_from_erp)) {
    return 'awaiting';
  }

  const qtyRequested = Number(order.qtyRequested ?? 0);
  if (!Number.isFinite(qtyRequested) || qtyRequested <= 0) return 'none';

  const pct = Math.max(0, Math.min(100, Number(pendingTolerancePct) || 0));

  const rawOpen = order.qtyOpen;
  const hasValidOpen = rawOpen !== undefined && rawOpen !== null && !Number.isNaN(Number(rawOpen));
  const qtyOpen = hasValidOpen ? Number(rawOpen) : NaN;

  if (hasValidOpen && qtyOpen <= 0) {
    return 'awaiting';
  }

  const rawBilled = order.qtyBilled;
  const hasValidBilled = rawBilled !== undefined && rawBilled !== null && !Number.isNaN(Number(rawBilled));
  if (hasValidBilled) {
    const qtyBilled = Number(rawBilled);
    const minBilledForAwaiting = qtyRequested * (1 - pct / 100);
    if (qtyBilled >= minBilledForAwaiting - 1e-9) {
      return 'awaiting';
    }
  }

  if (pct > 0 && hasValidOpen && qtyOpen > 0) {
    const maxPendingOpenQty = (qtyRequested * pct) / 100;
    if (qtyOpen <= maxPendingOpenQty + 1e-9) {
      return 'pending';
    }
  }

  return 'none';
};

export const getDocumentArchiveStatusMap = (
  orders: Order[],
  pendingTolerancePct: number
): Map<string, DocumentArchiveSummary> => {
  const map = new Map<string, DocumentArchiveSummary>();
  if (!orders || orders.length === 0) return map;

  for (const order of orders) {
    const docKey = getNormalizedDocKey(order);
    if (!docKey) continue;

    let entry = map.get(docKey);
    if (!entry) {
      entry = {
        docStatus: 'none',
        awaitingCount: 0,
        pendingCount: 0,
        totalCount: 0,
        fromErpMissingCount: 0,
      };
      map.set(docKey, entry);
    }

    entry.totalCount += 1;
    const raw = order as unknown as Record<string, unknown>;
    if (!isOrderItemArchived(order) && parseArchiveBool(order.awaitingArchiveFromErp ?? raw.awaiting_archive_from_erp)) {
      entry.fromErpMissingCount += 1;
    }

    const lineStatus = getOrderLineArchiveStatus(order, pendingTolerancePct);
    if (lineStatus === 'awaiting') {
      entry.awaitingCount += 1;
    } else if (lineStatus === 'pending') {
      entry.pendingCount += 1;
    }
  }

  for (const entry of map.values()) {
    if (entry.totalCount === 0) {
      entry.docStatus = 'none';
    } else if (entry.awaitingCount === entry.totalCount) {
      entry.docStatus = 'awaiting';
    } else if (entry.awaitingCount > 0 || entry.pendingCount > 0) {
      entry.docStatus = 'pending';
    } else {
      entry.docStatus = 'none';
    }
  }

  return map;
};

export const getEffectiveOrderArchiveStatus = (
  order: Partial<Order> | null | undefined,
  docStatusMap: Map<string, DocumentArchiveSummary>,
  pendingTolerancePct: number
): ArchiveQueueStatus => {
  if (!order || isOrderItemArchived(order)) return 'none';
  const docKey = getNormalizedDocKey(order);
  const docSummary = docKey ? docStatusMap.get(docKey) : undefined;
  if (docSummary) {
    return docSummary.docStatus;
  }
  return getOrderLineArchiveStatus(order, pendingTolerancePct);
};

export const matchesArchiveQueueFilter = (
  order: Order,
  selectedQueueStatuses: string[] | undefined,
  docStatusMap: Map<string, DocumentArchiveSummary>,
  pendingTolerancePct: number
): boolean => {
  const list = Array.isArray(selectedQueueStatuses)
    ? selectedQueueStatuses.filter(v => v === 'awaiting' || v === 'pending')
    : [];
  if (list.length === 0) return true;

  const effectiveStatus = getEffectiveOrderArchiveStatus(order, docStatusMap, pendingTolerancePct);
  return effectiveStatus !== 'none' && list.includes(effectiveStatus);
};


