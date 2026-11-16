import { Order, SectorAlertTolerances, User } from '../types';
import { SECTORS } from '../constants';
import { filterOutArchivedOrders } from './orderArchiveUtils';

export const HOURS_48_MS = 48 * 60 * 60 * 1000;

export interface DelayedSectorOrder {
  docNr: string;
  docSeries: string;
  clientName: string;
  comercial: string;
  reference: string;
  primaryOrder: Order;
  qtyOpen: number;
  targetDate: Date;
  effectiveDeadline: Date;
  daysLate: number;
  hoursLate: number;
  exceeds48h: boolean;
  stopReason?: string;
  priority: number;
}

export interface SectorDelaySummary {
  sectorId: string;
  sectorName: string;
  totalDelayedDocs: number;
  critical48hCount: number;
  warningUnder48hCount: number;
  maxHoursLate: number;
  maxDaysLate: number;
  totalQtyAffected: number;
  delayedOrders: DelayedSectorOrder[];
  responsibles: User[];
}

export const getSectorTargetDate = (order: Order, sectorId: string): Date | null => {
  const predicted = order.sectorPredictedDates?.[sectorId];
  if (predicted) return new Date(predicted);

  switch (sectorId) {
    case 'tecelagem':
      return order.dataTec ? new Date(order.dataTec) : (order.requestedDate ? new Date(order.requestedDate) : null);
    case 'felpo_cru':
      return order.felpoCruDate ? new Date(order.felpoCruDate) : (order.dataTec ? new Date(order.dataTec) : (order.requestedDate ? new Date(order.requestedDate) : null));
    case 'tinturaria':
      return order.tinturariaDate ? new Date(order.tinturariaDate) : (order.requestedDate ? new Date(order.requestedDate) : null);
    case 'confeccao':
      return order.confDate ? new Date(order.confDate) : (order.requestedDate ? new Date(order.requestedDate) : null);
    case 'embalagem':
      return order.armExpDate ? new Date(order.armExpDate) : (order.requestedDate ? new Date(order.requestedDate) : null);
    case 'expedicao':
      return order.dataEnt ? new Date(order.dataEnt) : (order.armExpDate ? new Date(order.armExpDate) : (order.requestedDate ? new Date(order.requestedDate) : null));
    default:
      return order.requestedDate ? new Date(order.requestedDate) : null;
  }
};

export const isOrderIncompleteInSector = (order: Order, sectorId: string): boolean => {
  const qReq = order.qtyRequested || 0;
  if (qReq <= 0 || order.qtyOpen <= 0) return false;

  switch (sectorId) {
    case 'tecelagem':
      return (order.felpoCruQty || 0) < qReq;
    case 'felpo_cru':
      return (order.felpoCruQty || 0) < qReq;
    case 'tinturaria':
      return (order.tinturariaQty || 0) < qReq;
    case 'confeccao':
      return ((order.confRoupoesQty || 0) + (order.confFelposQty || 0)) < qReq;
    case 'embalagem':
      return (order.embAcabQty || 0) < qReq;
    case 'expedicao':
      return (order.stockCxQty || 0) < qReq && order.qtyOpen > 0;
    default:
      return order.qtyOpen > 0;
  }
};

export const getSectorResponsibles = (users: User[] = [], sectorId: string): User[] => {
  if (!users || users.length === 0) return [];

  const sectorWriters = users.filter(
    u => u.permissions?.sectors?.[sectorId] === 'write'
  );
  if (sectorWriters.length > 0) {
    const admins = users.filter(u => u.role === 'admin' && !sectorWriters.some(w => w.id === u.id));
    return [...sectorWriters, ...admins];
  }

  const sectorReaders = users.filter(
    u => u.permissions?.sectors?.[sectorId] === 'read' || u.role === 'admin'
  );
  return sectorReaders;
};

export const calculateSectorDelays = (
  orders: Order[],
  tolerances: SectorAlertTolerances,
  users: User[] = [],
  now: Date = new Date()
): SectorDelaySummary[] => {
  const nowMs = now.getTime();
  const activeOrders = filterOutArchivedOrders(orders);

  return SECTORS.map(sec => {
    const sectorId = sec.id;
    const tolDays = Number((tolerances as any)?.[sectorId] ?? 0) || 0;

    const docMap = new Map<string, {
      primaryOrder: Order;
      earliestTargetDate: Date;
      qtyOpen: number;
      stopReason?: string;
      priority: number;
      refs: Set<string>;
    }>();

    activeOrders.forEach(order => {
      if (!isOrderIncompleteInSector(order, sectorId)) return;

      const targetDate = getSectorTargetDate(order, sectorId);
      if (!targetDate || isNaN(targetDate.getTime())) return;

      const docKey = String(order.docNr || order.id).trim();
      const existing = docMap.get(docKey);
      const stopReason = order.sectorStopReasons?.[sectorId];
      const priority = order.priority || 0;

      if (!existing) {
        const refs = new Set<string>();
        if (order.reference) refs.add(order.reference);
        docMap.set(docKey, {
          primaryOrder: order,
          earliestTargetDate: targetDate,
          qtyOpen: order.qtyOpen || 0,
          stopReason: stopReason || undefined,
          priority,
          refs
        });
      } else {
        existing.qtyOpen += order.qtyOpen || 0;
        if (targetDate.getTime() < existing.earliestTargetDate.getTime()) {
          existing.earliestTargetDate = targetDate;
          existing.primaryOrder = order;
        }
        if (!existing.stopReason && stopReason) {
          existing.stopReason = stopReason;
        }
        if (priority > 0 && (existing.priority === 0 || priority < existing.priority)) {
          existing.priority = priority;
        }
        if (order.reference) existing.refs.add(order.reference);
      }
    });

    const delayedOrders: DelayedSectorOrder[] = [];
    let critical48hCount = 0;
    let warningUnder48hCount = 0;
    let maxHoursLate = 0;
    let maxDaysLate = 0;
    let totalQtyAffected = 0;

    docMap.forEach((entry, docNr) => {
      const effectiveDeadline = new Date(entry.earliestTargetDate);
      effectiveDeadline.setHours(23, 59, 59, 999);
      if (tolDays > 0) {
        effectiveDeadline.setDate(effectiveDeadline.getDate() + tolDays);
      }

      const diffMs = nowMs - effectiveDeadline.getTime();
      if (diffMs <= 0) return;

      const hoursLate = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
      const daysLate = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      const exceeds48h = diffMs > HOURS_48_MS;

      if (exceeds48h) critical48hCount += 1;
      else warningUnder48hCount += 1;

      if (hoursLate > maxHoursLate) maxHoursLate = hoursLate;
      if (daysLate > maxDaysLate) maxDaysLate = daysLate;
      totalQtyAffected += entry.qtyOpen;

      const refsArr = Array.from(entry.refs);
      const referenceDisplay = refsArr.length > 1
        ? `${refsArr[0]} (+${refsArr.length - 1})`
        : (refsArr[0] || entry.primaryOrder.reference || '');

      delayedOrders.push({
        docNr,
        docSeries: entry.primaryOrder.docSeries || '',
        clientName: entry.primaryOrder.clientName || 'Cliente',
        comercial: entry.primaryOrder.comercial || '',
        reference: referenceDisplay,
        primaryOrder: entry.primaryOrder,
        qtyOpen: entry.qtyOpen,
        targetDate: entry.earliestTargetDate,
        effectiveDeadline,
        daysLate,
        hoursLate,
        exceeds48h,
        stopReason: entry.stopReason,
        priority: entry.priority
      });
    });

    // Ordenar: primeiro os que ultrapassam 48h, depois por maior atraso em horas
    delayedOrders.sort((a, b) => {
      if (a.exceeds48h !== b.exceeds48h) return a.exceeds48h ? -1 : 1;
      return b.hoursLate - a.hoursLate;
    });

    return {
      sectorId,
      sectorName: sec.name,
      totalDelayedDocs: delayedOrders.length,
      critical48hCount,
      warningUnder48hCount,
      maxHoursLate,
      maxDaysLate,
      totalQtyAffected,
      delayedOrders,
      responsibles: getSectorResponsibles(users, sectorId)
    };
  });
};
