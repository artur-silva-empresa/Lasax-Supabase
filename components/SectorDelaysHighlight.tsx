import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Users,
  Send,
  Waves,
  Layers,
  Droplets,
  Scissors,
  Package,
  Truck,
  Activity,
  Flame,
  Filter
} from 'lucide-react';
import { Order, SectorAlertTolerances, User } from '../types';
import { getSectorAlertTolerances } from '../services/dataService';
import { notificationService } from '../services/notificationService';
import { calculateSectorDelays, SectorDelaySummary } from '../utils/sectorDelayUtils';
import { formatDate } from '../utils/formatters';
import { useMobileHeader } from '../hooks/useMobileHeader';

interface SectorDelaysHighlightProps {
  orders: Order[];
  users?: User[];
  onViewDetails?: (order: Order) => void;
  onNotify?: (message: string, type?: 'success' | 'info') => void;
}

const SECTOR_ICONS: Record<string, any> = {
  tecelagem: Waves,
  felpo_cru: Layers,
  tinturaria: Droplets,
  confeccao: Scissors,
  embalagem: Package,
  expedicao: Truck
};

export const SectorDelaysHighlight: React.FC<SectorDelaysHighlightProps> = ({
  orders,
  users = [],
  onViewDetails,
  onNotify
}) => {
  const [tolerances, setTolerances] = useState<SectorAlertTolerances>(() => getSectorAlertTolerances());
  const [selectedSectorId, setSelectedSectorId] = useState<string>('auto');
  const [showOnly48h, setShowOnly48h] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [lastNotificationMeta, setLastNotificationMeta] = useState<{
    at: Date;
    sectors: string[];
    docsCount: number;
    responsibles: string[];
  } | null>(null);
  const [isSendingManual, setIsSendingManual] = useState(false);
  const { isCompactDevice, showMobileFilters, toggleMobileFilters } = useMobileHeader(false);

  const ITEMS_PER_PAGE = 5;

  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (e.detail) setTolerances(e.detail);
      else setTolerances(getSectorAlertTolerances());
    };
    window.addEventListener('sector_alert_tolerances_updated', handleUpdate);
    return () => window.removeEventListener('sector_alert_tolerances_updated', handleUpdate);
  }, []);

  const sectorSummaries = useMemo<SectorDelaySummary[]>(() => {
    return calculateSectorDelays(orders, tolerances, users);
  }, [orders, tolerances, users]);

  const totals = useMemo(() => {
    return sectorSummaries.reduce(
      (acc, s) => {
        acc.totalDelayed += s.totalDelayedDocs;
        acc.totalCritical48h += s.critical48hCount;
        if (s.critical48hCount > 0) acc.criticalSectors += 1;
        return acc;
      },
      { totalDelayed: 0, totalCritical48h: 0, criticalSectors: 0 }
    );
  }, [sectorSummaries]);

  // Notificar automaticamente os responsáveis quando existirem encomendas > 48h em atraso
  useEffect(() => {
    if (totals.totalCritical48h === 0) return;

    let cancelled = false;
    notificationService.notifySectorDelaysOver48h(sectorSummaries).then(res => {
      if (cancelled) return;
      if (res.notifiedDocsCount > 0) {
        setLastNotificationMeta({
          at: new Date(),
          sectors: res.notifiedSectors,
          docsCount: res.notifiedDocsCount,
          responsibles: res.notifiedResponsibles
        });
        onNotify?.(
          `Alerta automático (>48h): ${res.notifiedDocsCount} encomenda(s) em atraso nos sectores ${res.notifiedSectors.join(', ')}. Responsáveis notificados: ${res.notifiedResponsibles.join(', ')}.`,
          'info'
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [sectorSummaries, totals.totalCritical48h, onNotify]);

  // Resolver sector ativo para listagem em destaque
  const effectiveSectorId = useMemo(() => {
    if (selectedSectorId !== 'auto') return selectedSectorId;
    const mostCritical = [...sectorSummaries]
      .filter(s => s.totalDelayedDocs > 0)
      .sort((a, b) => {
        if (b.critical48hCount !== a.critical48hCount) return b.critical48hCount - a.critical48hCount;
        return b.totalDelayedDocs - a.totalDelayedDocs;
      })[0];
    return mostCritical ? mostCritical.sectorId : 'all';
  }, [selectedSectorId, sectorSummaries]);

  const activeSectorSummary = useMemo(() => {
    if (effectiveSectorId === 'all') return null;
    return sectorSummaries.find(s => s.sectorId === effectiveSectorId) || null;
  }, [effectiveSectorId, sectorSummaries]);

  const displayedOrders = useMemo(() => {
    const items = activeSectorSummary
      ? activeSectorSummary.delayedOrders.map(o => ({
          ...o,
          sectorId: activeSectorSummary.sectorId,
          sectorName: activeSectorSummary.sectorName,
          responsibles: activeSectorSummary.responsibles
        }))
      : sectorSummaries.flatMap(sec =>
          sec.delayedOrders.map(o => ({
            ...o,
            sectorId: sec.sectorId,
            sectorName: sec.sectorName,
            responsibles: sec.responsibles
          }))
        );

    const filtered = showOnly48h ? items.filter(i => i.exceeds48h) : items;

    return filtered.sort((a, b) => {
      if (a.exceeds48h !== b.exceeds48h) return a.exceeds48h ? -1 : 1;
      return b.hoursLate - a.hoursLate;
    });
  }, [activeSectorSummary, sectorSummaries, showOnly48h]);

  useEffect(() => {
    setPage(1);
  }, [effectiveSectorId, showOnly48h]);

  const totalPages = Math.max(1, Math.ceil(displayedOrders.length / ITEMS_PER_PAGE));
  const paginatedOrders = displayedOrders.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handleManualNotify = async (targetSectorId?: string) => {
    setIsSendingManual(true);
    try {
      const targetSummaries = targetSectorId
        ? sectorSummaries.filter(s => s.sectorId === targetSectorId)
        : sectorSummaries;

      const res = await notificationService.notifySectorDelaysOver48h(targetSummaries, { force: true });
      if (res.notifiedDocsCount > 0) {
        setLastNotificationMeta({
          at: new Date(),
          sectors: res.notifiedSectors,
          docsCount: res.notifiedDocsCount,
          responsibles: res.notifiedResponsibles
        });
        onNotify?.(
          `Responsáveis notificados (${res.notifiedResponsibles.join(', ')}) para ${res.notifiedDocsCount} encomenda(s) com atraso > 48h em ${res.notifiedSectors.join(', ')}.`,
          'success'
        );
      } else {
        onNotify?.('Não existem encomendas com atraso superior a 48 horas no filtro atual.', 'info');
      }
    } finally {
      setIsSendingManual(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border shadow-sm p-4 md:p-6 transition-colors ${
        totals.totalCritical48h > 0
          ? 'bg-gradient-to-br from-rose-50/70 via-white to-white dark:from-rose-950/20 dark:via-slate-900 dark:to-slate-900 border-rose-200 dark:border-rose-900/60'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-3">
          <div
            className={`p-2.5 rounded-xl border shrink-0 ${
              totals.totalCritical48h > 0
                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border-rose-300 dark:border-rose-800'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
            }`}
          >
            {totals.totalCritical48h > 0 ? <BellRing size={20} /> : <CheckCircle2 size={20} />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-black text-slate-800 dark:text-slate-100 text-sm tracking-tight">
                Encomendas em Atraso por Sector (Controlo 48h)
              </h3>
              {totals.totalCritical48h > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black bg-rose-600 text-white shadow-xs">
                  <Flame size={10} />
                  {totals.totalCritical48h} {totals.totalCritical48h === 1 ? 'crítica > 48h' : 'críticas > 48h'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Sem atrasos &gt; 48h
                </span>
              )}
              {totals.totalDelayed > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {totals.totalDelayed} total em atraso
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Cálculo automático de atrasos por secção fabril com destaque crítico e notificação aos responsáveis quando ultrapassa 48 horas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={toggleMobileFilters}
            className={`${isCompactDevice ? 'flex' : 'md:hidden flex'} px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all items-center gap-1.5 ${
              showMobileFilters
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Filter size={12} />
            <span>{showMobileFilters ? 'Ocultar Filtros' : 'Filtros'}</span>
            {(showOnly48h || selectedSectorId !== 'auto') && (
              <span className="w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowOnly48h(v => !v)}
            className={`${showMobileFilters ? 'flex' : 'hidden'} ${!isCompactDevice ? 'md:flex' : ''} px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all items-center gap-1.5 ${
              showOnly48h
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Clock size={12} />
            <span>{showOnly48h ? 'Apenas > 48h' : 'Filtrar > 48h'}</span>
          </button>

          {totals.totalCritical48h > 0 && (
            <button
              type="button"
              disabled={isSendingManual}
              onClick={() => handleManualNotify(effectiveSectorId !== 'all' ? effectiveSectorId : undefined)}
              className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white transition-all flex items-center gap-1.5 shadow-xs disabled:opacity-50"
              title="Enviar notificação imediata aos responsáveis pelos sectores com encomendas > 48h em atraso"
            >
              <Send size={12} />
              <span>Notificar Responsáveis</span>
            </button>
          )}
        </div>
      </div>

      {/* Automatic notification status banner */}
      {lastNotificationMeta && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-semibold">
            <Bell size={13} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Responsáveis notificados às{' '}
              <strong>
                {lastNotificationMeta.at.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
              </strong>
              : {lastNotificationMeta.responsibles.join(', ')} ({lastNotificationMeta.docsCount} enc. &gt; 48h em{' '}
              {lastNotificationMeta.sectors.join(', ')})
            </span>
          </div>
        </div>
      )}

      {/* 6 Sector Highlight Cards */}
      <div className={`${showMobileFilters ? 'grid' : 'hidden'} ${!isCompactDevice ? 'md:grid' : ''} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-4`}>
        {sectorSummaries.map(sec => {
          const Icon = SECTOR_ICONS[sec.sectorId] || Activity;
          const isSelected = effectiveSectorId === sec.sectorId;
          const hasCritical = sec.critical48hCount > 0;
          const hasDelayed = sec.totalDelayedDocs > 0;
          const respNames = sec.responsibles.map(r => r.name || r.username);

          return (
            <button
              key={sec.sectorId}
              type="button"
              onClick={() => setSelectedSectorId(isSelected ? 'all' : sec.sectorId)}
              className={`text-left p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                isSelected
                  ? hasCritical
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 ring-2 ring-rose-500/20 shadow-sm'
                    : 'bg-blue-50 dark:bg-blue-950/30 border-blue-500 ring-2 ring-blue-500/20 shadow-sm'
                  : hasCritical
                  ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60 hover:border-rose-400'
                  : hasDelayed
                  ? 'bg-amber-50/40 dark:bg-amber-950/10 border-amber-200/80 dark:border-amber-900/40 hover:border-amber-400'
                  : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 w-full">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      hasCritical
                        ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-300'
                        : hasDelayed
                        ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300'
                        : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Icon size={13} />
                  </div>
                  <span className="font-black text-[11px] text-slate-800 dark:text-slate-100 truncate">
                    {sec.sectorName}
                  </span>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-1">
                <div>
                  <span
                    className={`text-xl font-black leading-none ${
                      hasCritical
                        ? 'text-rose-600 dark:text-rose-400'
                        : hasDelayed
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {sec.totalDelayedDocs}
                  </span>
                  <span className="text-[10.5px] text-slate-500 dark:text-slate-400 ml-1 font-semibold">
                    {sec.totalDelayedDocs === 1 ? 'atraso' : 'atrasos'}
                  </span>
                </div>

                {hasCritical && (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white shrink-0">
                    {sec.critical48hCount} &gt;48h
                  </span>
                )}
              </div>

              <div
                className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 w-full truncate"
                title={respNames.length > 0 ? `Responsáveis: ${respNames.join(', ')}` : 'Sem responsáveis atribuídos'}
              >
                <Users size={10} className="shrink-0 text-slate-400" />
                <span className="truncate font-medium">
                  {respNames.length > 0 ? respNames.join(', ') : `Equipa ${sec.sectorName}`}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Highlighted Delayed Orders List */}
      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 text-[10.5px] font-bold text-slate-700 dark:text-slate-200">
            <span>
              {activeSectorSummary
                ? `Encomendas em atraso — ${activeSectorSummary.sectorName}`
                : 'Todas as encomendas em atraso por sector'}
            </span>
            {activeSectorSummary && (
              <button
                type="button"
                onClick={() => setSelectedSectorId('all')}
                className="text-[10.5px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Ver todos os sectores
              </button>
            )}
          </div>
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            {displayedOrders.length} {displayedOrders.length === 1 ? 'documento' : 'documentos'}
          </span>
        </div>

        {paginatedOrders.length === 0 ? (
          <div className="py-8 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 flex flex-col items-center justify-center text-center">
            <CheckCircle2 size={28} className="text-emerald-500 mb-1.5" />
            <p className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
              {showOnly48h
                ? 'Nenhuma encomenda com atraso superior a 48 horas'
                : 'Todas as encomendas estão dentro do prazo neste sector'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {paginatedOrders.map(item => (
              <div
                key={`${item.sectorId}-${item.docNr}`}
                className={`rounded-xl border p-3 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  item.exceeds48h
                    ? 'border-l-4 border-l-rose-600 border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20'
                    : 'border-l-4 border-l-amber-500 border-amber-200/80 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-950/10'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {item.exceeds48h ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-black bg-rose-600 text-white shrink-0">
                      <AlertTriangle size={10} />
                      CRÍTICO &gt; 48H ({item.hoursLate}h / {item.daysLate}d)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-black bg-amber-500 text-white shrink-0">
                      <Clock size={10} />
                      ATRASO {item.hoursLate}h ({item.daysLate}d)
                    </span>
                  )}

                  <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shrink-0">
                    {item.sectorName}
                  </span>

                  <span className="text-[10.5px] font-black text-slate-800 dark:text-slate-100 shrink-0">
                    {item.docSeries ? `${item.docSeries}/${item.docNr}` : item.docNr}
                  </span>

                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                    {item.clientName}
                  </span>

                  {item.reference && (
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                      ({item.reference})
                    </span>
                  )}

                  {item.stopReason && (
                    <span className="text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-900/40 px-1.5 py-0.5 rounded truncate max-w-[180px]">
                      {item.stopReason}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-semibold">
                      Prazo previsto
                    </div>
                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      {formatDate(item.targetDate)}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200/80 dark:border-slate-700 text-right">
                    <div className="text-[9px] uppercase font-bold text-slate-400 leading-none">Pendente</div>
                    <div className="text-[11px] font-black text-slate-800 dark:text-slate-100 leading-tight tabular-nums">
                      {item.qtyOpen.toLocaleString('pt-PT')} UN
                    </div>
                  </div>

                  {onViewDetails && (
                    <button
                      type="button"
                      onClick={() => onViewDetails(item.primaryOrder)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-1 shadow-xs"
                    >
                      <span>Ver</span>
                      <ArrowUpRight size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {displayedOrders.length > ITEMS_PER_PAGE && (
          <div className="flex items-center justify-between pt-3 mt-2 border-t border-slate-200/60 dark:border-slate-800 text-[11px]">
            <div className="text-slate-500 dark:text-slate-400">
              A mostrar {(page - 1) * ITEMS_PER_PAGE + 1} a {Math.min(page * ITEMS_PER_PAGE, displayedOrders.length)} de {displayedOrders.length}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold disabled:opacity-40"
              >
                Anterior
              </button>
              <span className="px-2 font-bold text-slate-600 dark:text-slate-400">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold disabled:opacity-40"
              >
                Seguinte
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
