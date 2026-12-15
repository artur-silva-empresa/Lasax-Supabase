import { Order, OrderState } from '../types';
import { getOrderState, getISOWeek } from '../services/dataService';

export type ArchiveFilterMode = 'active' | 'archived' | 'all';
export type WeekFilterMode = 'exact' | 'cumulative';

export interface UniversalListingFilters {
  searchTerm: string;
  filterDocSeries: string[];
  filterClient: string[];
  filterComercial: string[];
  filterReference: string[];
  filterFamilies: string[];
  filterStatus: string[];
  filterPriority: string[];
  filterManual: boolean;
  filterHasObservations: boolean;
  filterDate: Date | null;
  filterWeekMode: WeekFilterMode;
  filterArchived: ArchiveFilterMode;
  filterArchiveQueue: string[];
}

export const FAMILY_FILTER_PRESET: string[] = [
  'Artigos B,b',
  'Poncho Criança',
  'Roupões Adulto',
  'Roupões Criança',
];

export const DEFAULT_UNIVERSAL_FILTERS: UniversalListingFilters = {
  searchTerm: '',
  filterDocSeries: [],
  filterClient: [],
  filterComercial: [],
  filterReference: [],
  filterFamilies: [],
  filterStatus: [],
  filterPriority: [],
  filterManual: false,
  filterHasObservations: false,
  filterDate: null,
  filterWeekMode: 'exact',
  filterArchived: 'active',
  filterArchiveQueue: [],
};

export const normalizeFamilyValue = (value?: string | null): string =>
  (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-PT');

export const buildFamilyOptions = (
  families: Array<string | undefined | null>,
  selectedFamilies: string[] = []
): string[] => {
  const byNorm = new Map<string, string>();

  for (const preset of FAMILY_FILTER_PRESET) {
    const clean = preset.replace(/\s+/g, ' ').trim();
    const norm = normalizeFamilyValue(clean);
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, clean);
    }
  }

  for (const raw of families) {
    if (!raw) continue;
    const clean = String(raw).replace(/\s+/g, ' ').trim();
    const norm = normalizeFamilyValue(clean);
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, clean);
    }
  }

  for (const sel of selectedFamilies) {
    if (!sel) continue;
    const clean = String(sel).replace(/\s+/g, ' ').trim();
    const norm = normalizeFamilyValue(clean);
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, clean);
    }
  }

  return Array.from(byNorm.values()).sort((a, b) =>
    a.localeCompare(b, 'pt', { sensitivity: 'base' })
  );
};

export const matchesFamilyFilter = (
  orderFamily: string | undefined | null,
  selectedFamilies?: string[]
): boolean => {
  if (!selectedFamilies || selectedFamilies.length === 0) return true;
  const normOrder = normalizeFamilyValue(orderFamily);
  if (!normOrder) return false;
  return selectedFamilies.some(sel => normalizeFamilyValue(sel) === normOrder);
};

export const UNIVERSAL_STATUS_OPTIONS = [
  { id: 'Atrasadas', label: 'Atrasadas' },
  { id: 'Em produção', label: 'Em produção' },
  { id: 'Concluídas', label: 'Concluídas' },
  { id: 'Em Aberto', label: 'Em Aberto' },
  { id: 'Facturada', label: 'Facturada' },
];

export const UNIVERSAL_PRIORITY_OPTIONS = [
  { id: 'Any', label: 'Com Prioridade (Qualquer)' },
  { id: '1', label: 'Prioridade 1 (Alta)' },
  { id: '2', label: 'Prioridade 2 (Média)' },
  { id: '3', label: 'Prioridade 3 (Baixa)' },
  { id: '0', label: 'Sem Prioridade' },
];

export const getDocSeriesFromNr = (docNr?: string | null): string | null => {
  if (!docNr) return null;
  const parts = String(docNr).trim().split('-');
  if (parts.length > 1) {
    return parts.slice(0, -1).join('-');
  }
  return null;
};

export const getOrderSeriesValue = (order: Order): string | null => {
  const fromDocNr = getDocSeriesFromNr(order.docNr);
  if (fromDocNr) return fromDocNr;
  const explicit = order.docSeries ? String(order.docSeries).trim() : '';
  return explicit || null;
};

export const matchesSeriesFilter = (
  order: Order,
  selectedSeries?: string | string[]
): boolean => {
  const list = Array.isArray(selectedSeries)
    ? selectedSeries.filter(v => v && v !== 'All')
    : selectedSeries && selectedSeries !== 'All'
    ? [selectedSeries]
    : [];
  if (list.length === 0) return true;
  const series = getOrderSeriesValue(order);
  return Boolean(series && list.includes(series));
};

export const matchesExactStringFilter = (
  value: string | undefined | null,
  selected?: string | string[]
): boolean => {
  const list = Array.isArray(selected)
    ? selected.filter(v => v && v !== 'All')
    : selected && selected !== 'All'
    ? [selected]
    : [];
  if (list.length === 0) return true;
  return Boolean(value && list.includes(value));
};

const matchesSingleUniversalStatus = (order: Order, filterStatus: string): boolean => {
  const state = getOrderState(order);
  switch (filterStatus) {
    case 'Atrasadas':
    case OrderState.LATE:
      return state === OrderState.LATE;
    case 'Em produção':
    case OrderState.IN_PRODUCTION:
      return state === OrderState.IN_PRODUCTION;
    case 'Concluídas':
    case OrderState.COMPLETED:
      return state === OrderState.COMPLETED;
    case 'Em Aberto':
    case OrderState.OPEN:
      return state === OrderState.OPEN;
    case 'Facturada':
    case OrderState.BILLED:
      return state === OrderState.BILLED || ((order.qtyBilled || 0) >= (order.qtyRequested || 0) && (order.qtyRequested || 0) > 0);
    default:
      return state === filterStatus;
  }
};

export const matchesUniversalStatus = (
  order: Order,
  filterStatus: string | string[]
): boolean => {
  const list = Array.isArray(filterStatus)
    ? filterStatus.filter(v => v && v !== 'All')
    : filterStatus && filterStatus !== 'All'
    ? [filterStatus]
    : [];
  if (list.length === 0) return true;
  return list.some(status => matchesSingleUniversalStatus(order, status));
};

export const matchesPriorityAndManual = (
  order: Order,
  filterPriority: string | string[],
  filterManual: boolean
): boolean => {
  const priorityList = Array.isArray(filterPriority)
    ? filterPriority.filter(v => v && v !== 'All')
    : filterPriority && filterPriority !== 'All'
    ? [filterPriority]
    : [];
  const hasPriorityFilter = priorityList.length > 0;
  const hasManualFilter = filterManual;

  let matchesPriority = true;
  if (hasPriorityFilter) {
    const p = order.priority || 0;
    matchesPriority = priorityList.some(fp =>
      fp === 'Any' ? p > 0 : p.toString() === fp
    );
  }

  let matchesManual = true;
  if (hasManualFilter) {
    matchesManual = !!order.isManual;
  }

  if (hasPriorityFilter && hasManualFilter) {
    return matchesPriority || matchesManual;
  }
  return matchesPriority && matchesManual;
};

export const matchesOrderTextSearch = (
  order: Order,
  query?: string | null,
  extraTexts?: Array<unknown>
): boolean => {
  const q = (query || '').toLowerCase().trim();
  if (!q) return true;

  if (
    (order.docNr || '').toLowerCase().includes(q) ||
    (order.itemNr !== undefined && order.itemNr !== null && order.itemNr.toString().includes(q)) ||
    (order.po || '').toLowerCase().includes(q) ||
    (order.articleCode || '').toLowerCase().includes(q) ||
    (order.reference || '').toLowerCase().includes(q) ||
    (order.comercial || '').toLowerCase().includes(q) ||
    (order.clientName || '').toLowerCase().includes(q) ||
    (order.colorCode || '').toLowerCase().includes(q) ||
    (order.colorDesc || '').toLowerCase().includes(q) ||
    (order.family || '').toLowerCase().includes(q) ||
    (order.sizeDesc || '').toLowerCase().includes(q) ||
    (order.generalClassification || '').toLowerCase().includes(q) ||
    (order.generalObservation || '').toLowerCase().includes(q)
  ) {
    return true;
  }

  if (extraTexts && extraTexts.length > 0) {
    for (const txt of extraTexts) {
      if (typeof txt === 'string' && txt.toLowerCase().includes(q)) {
        return true;
      }
    }
  }

  return false;
};

export const hasOrderAnyObservation = (order: Order): boolean => {
  if (order.generalObservation && order.generalObservation.trim() !== '') return true;
  if (order.generalClassification && order.generalClassification.trim() !== '') return true;
  if (order.generalPredictedDate) return true;

  if (order.sectorObservations && Object.values(order.sectorObservations).some(v => typeof v === 'string' && v.trim() !== '')) {
    return true;
  }
  if (order.sectorStopReasons && Object.values(order.sectorStopReasons).some(v => typeof v === 'string' && v.trim() !== '')) {
    return true;
  }
  if (order.sectorPredictedDates && Object.values(order.sectorPredictedDates).some(v => v !== null && v !== undefined)) {
    return true;
  }
  if (order.sectorPredictedDatesPending && Object.values(order.sectorPredictedDatesPending).some(Boolean)) {
    return true;
  }
  if (order.predictedDatesHistory && order.predictedDatesHistory.length > 0) {
    return true;
  }
  if (order._raw) {
    for (const [key, val] of Object.entries(order._raw)) {
      if (/obs|nota|coment/i.test(key) && val && typeof val === 'string' && val.trim() !== '') {
        return true;
      }
    }
  }
  return false;
};

export const hasActiveUniversalFilters = (f: UniversalListingFilters): boolean => {
  return (
    f.searchTerm !== '' ||
    (f.filterDocSeries && f.filterDocSeries.length > 0) ||
    (f.filterClient && f.filterClient.length > 0) ||
    (f.filterComercial && f.filterComercial.length > 0) ||
    (f.filterReference && f.filterReference.length > 0) ||
    (f.filterFamilies && f.filterFamilies.length > 0) ||
    (f.filterStatus && f.filterStatus.length > 0) ||
    (f.filterPriority && f.filterPriority.length > 0) ||
    f.filterManual ||
    f.filterHasObservations ||
    f.filterDate !== null ||
    f.filterWeekMode !== 'exact' ||
    f.filterArchived !== 'active' ||
    (f.filterArchiveQueue && f.filterArchiveQueue.length > 0)
  );
};

export const countActiveUniversalFilters = (f: UniversalListingFilters): number => {
  let count = 0;
  if (f.searchTerm) count++;
  if (f.filterDate) count++;
  if (f.filterPriority && f.filterPriority.length > 0) count++;
  if (f.filterDocSeries && f.filterDocSeries.length > 0) count++;
  if (f.filterClient && f.filterClient.length > 0) count++;
  if (f.filterComercial && f.filterComercial.length > 0) count++;
  if (f.filterReference && f.filterReference.length > 0) count++;
  if (f.filterFamilies && f.filterFamilies.length > 0) count++;
  if (f.filterStatus && f.filterStatus.length > 0) count++;
  if (f.filterArchived !== 'active') count++;
  if (f.filterArchiveQueue && f.filterArchiveQueue.length > 0) count++;
  if (f.filterManual) count++;
  if (f.filterHasObservations) count++;
  return count;
};

export const UNIVERSAL_FILTERS_STORAGE_KEY = 'texflow_universal_filters';

const parseMultiSelectField = (rawVal: unknown, normalizeSpaces = false): string[] => {
  if (Array.isArray(rawVal)) {
    return Array.from(
      new Set(
        rawVal
          .filter((v): v is string => typeof v === 'string')
          .map(v => (normalizeSpaces ? v.replace(/\s+/g, ' ').trim() : v.trim()))
          .filter(v => v !== '' && v !== 'All')
      )
    );
  }
  if (typeof rawVal === 'string') {
    const clean = normalizeSpaces ? rawVal.replace(/\s+/g, ' ').trim() : rawVal.trim();
    if (clean !== '' && clean !== 'All') {
      return [clean];
    }
  }
  return [];
};

export const deserializeUniversalFilters = (raw: unknown): UniversalListingFilters => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_UNIVERSAL_FILTERS };
  }

  const obj = raw as Record<string, unknown>;

  let parsedDate: Date | null = null;
  if (obj.filterDate !== null && obj.filterDate !== undefined && obj.filterDate !== '') {
    const candidate = new Date(obj.filterDate as string | number | Date);
    if (!isNaN(candidate.getTime())) {
      parsedDate = candidate;
    }
  }

  const weekMode: WeekFilterMode = obj.filterWeekMode === 'cumulative' ? 'cumulative' : 'exact';
  const archivedMode: ArchiveFilterMode =
    obj.filterArchived === 'archived' || obj.filterArchived === 'all' ? obj.filterArchived : 'active';

  return {
    searchTerm: typeof obj.searchTerm === 'string' ? obj.searchTerm : DEFAULT_UNIVERSAL_FILTERS.searchTerm,
    filterDocSeries: parseMultiSelectField(obj.filterDocSeries),
    filterClient: parseMultiSelectField(obj.filterClient),
    filterComercial: parseMultiSelectField(obj.filterComercial),
    filterReference: parseMultiSelectField(obj.filterReference),
    filterFamilies: parseMultiSelectField(obj.filterFamilies, true),
    filterStatus: parseMultiSelectField(obj.filterStatus),
    filterPriority: parseMultiSelectField(obj.filterPriority),
    filterManual: typeof obj.filterManual === 'boolean' ? obj.filterManual : DEFAULT_UNIVERSAL_FILTERS.filterManual,
    filterHasObservations:
      typeof obj.filterHasObservations === 'boolean'
        ? obj.filterHasObservations
        : DEFAULT_UNIVERSAL_FILTERS.filterHasObservations,
    filterDate: parsedDate,
    filterWeekMode: weekMode,
    filterArchived: archivedMode,
    filterArchiveQueue: parseMultiSelectField(obj.filterArchiveQueue).filter(
      v => v === 'awaiting' || v === 'pending'
    ),
  };
};

export const loadUniversalFiltersFromStorage = (
  storageKey: string = UNIVERSAL_FILTERS_STORAGE_KEY
): UniversalListingFilters => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_UNIVERSAL_FILTERS };
  }
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (!saved) {
      return { ...DEFAULT_UNIVERSAL_FILTERS };
    }
    const parsed = JSON.parse(saved);
    return deserializeUniversalFilters(parsed);
  } catch (err) {
    console.warn('Erro ao carregar universalFilters do localStorage:', err);
    return { ...DEFAULT_UNIVERSAL_FILTERS };
  }
};

export const saveUniversalFiltersToStorage = (
  filters: UniversalListingFilters,
  storageKey: string = UNIVERSAL_FILTERS_STORAGE_KEY
): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serializable = {
      ...filters,
      filterDate:
        filters.filterDate instanceof Date && !isNaN(filters.filterDate.getTime())
          ? filters.filterDate.toISOString()
          : null,
    };
    window.localStorage.setItem(storageKey, JSON.stringify(serializable));
  } catch (err) {
    console.warn('Erro ao guardar universalFilters no localStorage:', err);
  }
};

export const clearUniversalFiltersFromStorage = (
  storageKey: string = UNIVERSAL_FILTERS_STORAGE_KEY
): UniversalListingFilters => {
  const defaults = { ...DEFAULT_UNIVERSAL_FILTERS };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ ...defaults, filterDate: null }));
    } catch (err) {
      console.warn('Erro ao limpar universalFilters no localStorage:', err);
    }
  }
  return defaults;
};

export const getSearchHighlightClasses = (hasValue: boolean): string =>
  hasValue
    ? 'bg-amber-50 dark:bg-amber-950/45 border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-400/35 text-amber-950 dark:text-amber-100 font-semibold placeholder:text-amber-700/60 dark:placeholder:text-amber-300/50'
    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-white placeholder:text-slate-400';

export const getSearchIconHighlightClass = (hasValue: boolean): string =>
  hasValue ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400';

export const getSelectFilterHighlightClasses = (isActive: boolean): string =>
  isActive
    ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-200 ring-1 ring-blue-400/25'
    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300';

const sanitizeFileNameSegment = (value: string): string =>
  value
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

export const buildExportFilterTokens = (
  filters: UniversalListingFilters,
  globalSearchTerm?: string | null,
  extraFilterValues?: Array<string | undefined | null>
): string[] => {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw?: string | null) => {
    if (!raw) return;
    const clean = sanitizeFileNameSegment(raw);
    if (!clean) return;
    const norm = clean.toLocaleLowerCase('pt-PT');
    if (seen.has(norm)) return;
    seen.add(norm);
    tokens.push(clean);
  };

  pushToken(globalSearchTerm);
  pushToken(filters.searchTerm);

  if (filters.filterClient && filters.filterClient.length > 0) {
    pushToken(filters.filterClient.join(', '));
  }
  if (filters.filterComercial && filters.filterComercial.length > 0) {
    pushToken(filters.filterComercial.join(', '));
  }
  if (filters.filterDocSeries && filters.filterDocSeries.length > 0) {
    pushToken(filters.filterDocSeries.join(', '));
  }
  if (filters.filterReference && filters.filterReference.length > 0) {
    pushToken(filters.filterReference.join(', '));
  }
  if (filters.filterFamilies && filters.filterFamilies.length > 0) {
    pushToken(filters.filterFamilies.join(', '));
  }
  if (filters.filterStatus && filters.filterStatus.length > 0) {
    pushToken(filters.filterStatus.join(', '));
  }
  if (filters.filterPriority && filters.filterPriority.length > 0) {
    const prioTokens = filters.filterPriority.map(fp => {
      if (fp === 'Any') return 'Com Prioridade';
      if (fp === '0') return 'Sem Prioridade';
      return `Prioridade ${fp}`;
    });
    pushToken(prioTokens.join(', '));
  }
  if (filters.filterManual) {
    pushToken('Conf Manual');
  }
  if (filters.filterHasObservations) {
    pushToken('Com Obs');
  }
  if (filters.filterDate) {
    const week = getISOWeek(filters.filterDate);
    pushToken(filters.filterWeekMode === 'cumulative' ? `Ate Sem ${week}` : `Sem ${week}`);
  }
  if (filters.filterArchived && filters.filterArchived !== 'active') {
    pushToken(filters.filterArchived === 'archived' ? 'Arquivadas' : 'Todas');
  }
  if (filters.filterArchiveQueue && filters.filterArchiveQueue.length > 0) {
    const queueTokens = filters.filterArchiveQueue.map(q =>
      q === 'awaiting' ? 'Aguarda Arquivamento' : 'Pendentes de Arquivo'
    );
    pushToken(queueTokens.join(', '));
  }

  if (extraFilterValues && extraFilterValues.length > 0) {
    for (const val of extraFilterValues) {
      pushToken(val);
    }
  }

  return tokens;
};

export const buildExportFileName = (
  prefix: string,
  filters: UniversalListingFilters,
  globalSearchTerm?: string | null,
  extraFilterValues?: Array<string | undefined | null>,
  nowDate: Date = new Date()
): string => {
  const safePrefix = sanitizeFileNameSegment(prefix) || 'Exportacao';
  const day = String(nowDate.getDate()).padStart(2, '0');
  const month = String(nowDate.getMonth() + 1).padStart(2, '0');
  const year = nowDate.getFullYear();
  const dateStr = `${day}-${month}-${year}`;
  const timeStr = nowDate.toTimeString().split(' ')[0].replace(/:/g, '-');

  const tokens = buildExportFilterTokens(filters, globalSearchTerm, extraFilterValues);
  let filterPart = tokens.join(' - ');
  if (filterPart.length > 100) {
    filterPart = filterPart.slice(0, 97).trimEnd() + '...';
  }

  return filterPart
    ? `${filterPart} - ${safePrefix} - ${dateStr} - ${timeStr}.xlsx`
    : `${safePrefix} - ${dateStr} - ${timeStr}.xlsx`;
};


