import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { SafeResponsiveContainer as ResponsiveContainer } from './SafeResponsiveContainer';
import { CalendarRange, AlertTriangle } from 'lucide-react';
import { Order } from '../types';
import { getISOWeek, getWeekRange } from '../services/dataService';
import { ActiveFilterType } from './OrderTable';

interface WeeklyDeliveriesDelaysChartProps {
  orders: Order[];
  onNavigateToOrders?: (filter: ActiveFilterType) => void;
}

type WeekWindow = 8 | 12 | 16;
type MetricMode = 'docs' | 'pieces';

interface WeekBucket {
  key: string;
  weekNum: number;
  year: number;
  label: string;
  fullLabel: string;
  dateRange: string;
  start: Date;
  end: Date;
  isCurrentWeek: boolean;
  isPastWeek: boolean;
  onTimeDocs: number;
  delayedDocs: number;
  completedDocs: number;
  onTimePieces: number;
  delayedPieces: number;
  completedPieces: number;
  totalDocs: number;
  totalPieces: number;
}

const getWindowOffsets = (windowSize: WeekWindow): { startOffset: number; endOffset: number } => {
  if (windowSize === 8) return { startOffset: -2, endOffset: 5 };
  if (windowSize === 16) return { startOffset: -4, endOffset: 11 };
  return { startOffset: -3, endOffset: 8 };
};

const formatDateRangePt = (start: Date, end: Date): string => {
  const monthStart = start.toLocaleString('pt-PT', { month: 'short' }).replace('.', '');
  const monthEnd = end.toLocaleString('pt-PT', { month: 'short' }).replace('.', '');
  if (monthStart === monthEnd) {
    return `${start.getDate()}–${end.getDate()} ${monthStart}`;
  }
  return `${start.getDate()} ${monthStart}–${end.getDate()} ${monthEnd}`;
};

const isOrderLineCompleted = (order: Order): boolean => {
  return order.qtyOpen <= 0 || (order.qtyRequested > 0 && order.stockCxQty >= order.qtyRequested);
};

export const WeeklyDeliveriesDelaysChart: React.FC<WeeklyDeliveriesDelaysChartProps> = ({
  orders,
  onNavigateToOrders,
}) => {
  const [windowSize, setWindowSize] = React.useState<WeekWindow>(12);
  const [metricMode, setMetricMode] = React.useState<MetricMode>('docs');

  const chartState = React.useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const currentRange = getWeekRange(today);
    const { startOffset, endOffset } = getWindowOffsets(windowSize);

    const buckets: WeekBucket[] = [];
    const docStatusByBucket = new Map<string, Map<string, 'delayed' | 'ontime' | 'completed'>>();

    for (let offset = startOffset; offset <= endOffset; offset++) {
      const refDate = new Date(currentRange.start);
      refDate.setDate(refDate.getDate() + offset * 7);
      const { start, end } = getWeekRange(refDate);
      const weekNum = getISOWeek(start) ?? 0;
      const year = start.getFullYear();
      const key = `${year}-W${String(weekNum).padStart(2, '0')}`;
      const dateRange = formatDateRangePt(start, end);

      buckets.push({
        key,
        weekNum,
        year,
        label: `S${weekNum}`,
        fullLabel: `Semana ${weekNum} (${dateRange})`,
        dateRange,
        start,
        end,
        isCurrentWeek: offset === 0,
        isPastWeek: offset < 0,
        onTimeDocs: 0,
        delayedDocs: 0,
        completedDocs: 0,
        onTimePieces: 0,
        delayedPieces: 0,
        completedPieces: 0,
        totalDocs: 0,
        totalPieces: 0,
      });
      docStatusByBucket.set(key, new Map());
    }

    const firstStart = buckets[0].start.getTime();
    const lastEnd = buckets[buckets.length - 1].end.getTime();
    const olderDelayedDocs = new Set<string>();
    const laterScheduledDocs = new Set<string>();
    let currentWeekLabel = '';

    for (const b of buckets) {
      if (b.isCurrentWeek) currentWeekLabel = b.label;
    }

    const setDocPriority = (
      map: Map<string, 'delayed' | 'ontime' | 'completed'>,
      docKey: string,
      nextStatus: 'delayed' | 'ontime' | 'completed'
    ) => {
      const prev = map.get(docKey);
      if (!prev) {
        map.set(docKey, nextStatus);
        return;
      }
      if (nextStatus === 'delayed' || (nextStatus === 'ontime' && prev === 'completed')) {
        map.set(docKey, nextStatus);
      }
    };

    orders.forEach((order) => {
      if (!order.requestedDate) return;
      const deliveryDate = new Date(order.requestedDate);
      if (isNaN(deliveryDate.getTime())) return;

      const deliveryMidnight = new Date(deliveryDate);
      deliveryMidnight.setHours(0, 0, 0, 0);
      const t = deliveryDate.getTime();

      const completed = isOrderLineCompleted(order);
      const delayed = !completed && deliveryMidnight.getTime() < today.getTime();
      const status: 'delayed' | 'ontime' | 'completed' = completed
        ? 'completed'
        : delayed
        ? 'delayed'
        : 'ontime';
      const docKey = String(order.docNr || order.id || '').trim();

      if (t < firstStart) {
        if (delayed && docKey) olderDelayedDocs.add(docKey);
        return;
      }
      if (t > lastEnd) {
        if (!completed && docKey) laterScheduledDocs.add(docKey);
        return;
      }

      const bucket = buckets.find((b) => t >= b.start.getTime() && t <= b.end.getTime());
      if (!bucket) return;

      const bucketDocs = docStatusByBucket.get(bucket.key)!;
      if (docKey) {
        setDocPriority(bucketDocs, docKey, status);
      }

      if (status === 'completed') {
        bucket.completedPieces += order.qtyBilled || order.stockCxQty || order.qtyRequested || 0;
      } else if (status === 'delayed') {
        bucket.delayedPieces += Math.max(0, order.qtyOpen || order.qtyRequested || 0);
      } else {
        bucket.onTimePieces += Math.max(0, order.qtyOpen || order.qtyRequested || 0);
      }
    });

    let sumOnTimeDocs = 0;
    let sumDelayedDocs = 0;
    let sumCompletedDocs = 0;
    let sumOnTimePieces = 0;
    let sumDelayedPieces = 0;
    let sumCompletedPieces = 0;

    buckets.forEach((b) => {
      const docMap = docStatusByBucket.get(b.key)!;
      docMap.forEach((st) => {
        if (st === 'delayed') b.delayedDocs++;
        else if (st === 'ontime') b.onTimeDocs++;
        else b.completedDocs++;
      });
      b.totalDocs = b.onTimeDocs + b.delayedDocs + b.completedDocs;
      b.totalPieces = b.onTimePieces + b.delayedPieces + b.completedPieces;

      sumOnTimeDocs += b.onTimeDocs;
      sumDelayedDocs += b.delayedDocs;
      sumCompletedDocs += b.completedDocs;
      sumOnTimePieces += b.onTimePieces;
      sumDelayedPieces += b.delayedPieces;
      sumCompletedPieces += b.completedPieces;
    });

    const totalVisibleDocs = sumOnTimeDocs + sumDelayedDocs + sumCompletedDocs;
    const totalVisiblePieces = sumOnTimePieces + sumDelayedPieces + sumCompletedPieces;
    const delayRatePct =
      metricMode === 'docs'
        ? totalVisibleDocs > 0
          ? Math.round((sumDelayedDocs / totalVisibleDocs) * 100)
          : 0
        : totalVisiblePieces > 0
        ? Math.round((sumDelayedPieces / totalVisiblePieces) * 100)
        : 0;

    return {
      buckets,
      currentWeekLabel,
      olderDelayedDocsCount: olderDelayedDocs.size,
      laterScheduledDocsCount: laterScheduledDocs.size,
      hasData: totalVisibleDocs > 0,
      totals: {
        onTime: metricMode === 'docs' ? sumOnTimeDocs : sumOnTimePieces,
        delayed: metricMode === 'docs' ? sumDelayedDocs : sumDelayedPieces,
        completed: metricMode === 'docs' ? sumCompletedDocs : sumCompletedPieces,
        total: metricMode === 'docs' ? totalVisibleDocs : totalVisiblePieces,
        delayRatePct,
      },
    };
  }, [orders, windowSize, metricMode]);

  const seriesKeys =
    metricMode === 'docs'
      ? {
          delayed: 'delayedDocs',
          onTime: 'onTimeDocs',
          completed: 'completedDocs',
          unit: 'docs',
        }
      : {
          delayed: 'delayedPieces',
          onTime: 'onTimePieces',
          completed: 'completedPieces',
          unit: 'UN',
        };

  return (
    <div className="bg-white dark:bg-slate-900 p-4 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col transition-colors">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CalendarRange size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="font-black text-slate-700 dark:text-slate-200 text-[10.5px] uppercase tracking-widest">
              Distribuição Semanal de Entregas e Atrasos
            </h3>
          </div>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
            Entregas previstas, em atraso e concluídas por semana com base na data de entrega efetiva (Data Pedida ou previsão manual).
          </p>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5"
            role="group"
            aria-label="Métrica do gráfico"
          >
            <button
              type="button"
              onClick={() => setMetricMode('docs')}
              className={`px-2.5 py-1 text-[10.5px] font-bold rounded-md transition-colors cursor-pointer ${
                metricMode === 'docs'
                  ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              Documentos
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('pieces')}
              className={`px-2.5 py-1 text-[10.5px] font-bold rounded-md transition-colors cursor-pointer ${
                metricMode === 'pieces'
                  ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              Peças (UN)
            </button>
          </div>

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5"
            role="group"
            aria-label="Janela de semanas"
          >
            {([8, 12, 16] as WeekWindow[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSize(w)}
                className={`px-2 py-1 text-[10.5px] font-bold rounded-md tabular-nums transition-colors cursor-pointer ${
                  windowSize === w
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                {w}S
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unboxed inline summary metrics */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800 text-[10.5px]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <div className="flex items-baseline gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0 self-center" />
            <span className="text-slate-500 dark:text-slate-400 font-medium">Em Atraso:</span>
            <button
              type="button"
              onClick={() => onNavigateToOrders?.('LATE')}
              disabled={!onNavigateToOrders || chartState.totals.delayed === 0}
              className={`font-black tabular-nums text-rose-600 dark:text-rose-400 ${
                onNavigateToOrders && chartState.totals.delayed > 0
                  ? 'hover:underline cursor-pointer'
                  : 'cursor-default'
              }`}
              title={onNavigateToOrders ? 'Ver encomendas em atraso' : undefined}
            >
              {chartState.totals.delayed.toLocaleString('pt-PT')} {seriesKeys.unit}
            </button>
            <span className="text-slate-400 dark:text-slate-500 tabular-nums">
              ({chartState.totals.delayRatePct}%)
            </span>
          </div>

          <div className="flex items-baseline gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0 self-center" />
            <span className="text-slate-500 dark:text-slate-400 font-medium">Previstas (No Prazo):</span>
            <span className="font-black tabular-nums text-slate-700 dark:text-slate-200">
              {chartState.totals.onTime.toLocaleString('pt-PT')} {seriesKeys.unit}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 self-center" />
            <span className="text-slate-500 dark:text-slate-400 font-medium">Concluídas:</span>
            <span className="font-black tabular-nums text-emerald-600 dark:text-emerald-400">
              {chartState.totals.completed.toLocaleString('pt-PT')} {seriesKeys.unit}
            </span>
          </div>
        </div>

        {(chartState.olderDelayedDocsCount > 0 || chartState.laterScheduledDocsCount > 0) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px]">
            {chartState.olderDelayedDocsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateToOrders?.('LATE')}
                className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer tabular-nums"
                title="Existem encomendas atrasadas com data de entrega anterior às semanas visíveis"
              >
                <AlertTriangle size={12} className="shrink-0" />
                <span>
                  +{chartState.olderDelayedDocsCount} {chartState.olderDelayedDocsCount === 1 ? 'atrasada anterior' : 'atrasadas anteriores'}
                </span>
              </button>
            )}
            {chartState.laterScheduledDocsCount > 0 && (
              <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                +{chartState.laterScheduledDocsCount} {chartState.laterScheduledDocsCount === 1 ? 'agendada após o período' : 'agendadas após o período'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Chart */}
      {!chartState.hasData ? (
        <div className="h-[270px] w-full flex items-center justify-center text-slate-400 dark:text-slate-500 text-xs font-medium">
          Sem encomendas com data de entrega neste intervalo semanal.
        </div>
      ) : (
        <div className="h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartState.buckets}
              margin={{ top: 18, right: 12, left: metricMode === 'pieces' ? 6 : -14, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.18} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#64748b', fontSize: 10.5, fontWeight: 600, fontFamily: 'Inter, sans-serif' }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'Inter, sans-serif' }}
                tickFormatter={(val: number) => {
                  if (metricMode === 'pieces') {
                    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                    if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
                  }
                  return String(val);
                }}
              />
              {chartState.currentWeekLabel && (
                <ReferenceLine
                  x={chartState.currentWeekLabel}
                  stroke="#3b82f6"
                  strokeDasharray="4 3"
                  strokeWidth={1.5}
                  label={{
                    value: 'Atual',
                    position: 'top',
                    fill: '#3b82f6',
                    fontSize: 9.5,
                    fontWeight: 700,
                  }}
                />
              )}
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.10)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const b = payload[0].payload as WeekBucket;
                  const onTimeVal = metricMode === 'docs' ? b.onTimeDocs : b.onTimePieces;
                  const delayedVal = metricMode === 'docs' ? b.delayedDocs : b.delayedPieces;
                  const completedVal = metricMode === 'docs' ? b.completedDocs : b.completedPieces;
                  const totalVal = metricMode === 'docs' ? b.totalDocs : b.totalPieces;
                  const delayPct = totalVal > 0 ? Math.round((delayedVal / totalVal) * 100) : 0;

                  return (
                    <div className="bg-slate-900/95 backdrop-blur-sm border border-slate-700/80 p-3 rounded-xl shadow-xl text-white text-[10.5px] min-w-[205px]">
                      <div className="flex items-center justify-between gap-3 mb-2 pb-1.5 border-b border-slate-700/60">
                        <span className="font-bold text-slate-100">{b.fullLabel}</span>
                        {b.isCurrentWeek && (
                          <span className="text-[9px] uppercase tracking-wider font-black text-blue-300">
                            Atual
                          </span>
                        )}
                      </div>
                      <div className="space-y-1 tabular-nums">
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-rose-500" />
                            Em Atraso
                          </span>
                          <span className="font-bold text-rose-400">
                            {delayedVal.toLocaleString('pt-PT')} {seriesKeys.unit}
                            {totalVal > 0 ? ` (${delayPct}%)` : ''}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-blue-500" />
                            Previstas (No Prazo)
                          </span>
                          <span className="font-bold text-blue-300">
                            {onTimeVal.toLocaleString('pt-PT')} {seriesKeys.unit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            Concluídas
                          </span>
                          <span className="font-bold text-emerald-400">
                            {completedVal.toLocaleString('pt-PT')} {seriesKeys.unit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 pt-1.5 mt-1 border-t border-slate-700/60 text-slate-200 font-bold">
                          <span>Total da Semana</span>
                          <span>
                            {totalVal.toLocaleString('pt-PT')} {seriesKeys.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend
                verticalAlign="bottom"
                height={30}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{
                  fontSize: '10.5px',
                  fontWeight: 600,
                  color: '#64748b',
                  fontFamily: 'Inter, sans-serif',
                }}
              />
              <Bar
                dataKey={seriesKeys.delayed}
                name="Em Atraso"
                stackId="weekly"
                fill="#ef4444"
                maxBarSize={36}
                onClick={(entry: any) => {
                  const delayed = metricMode === 'docs' ? entry?.delayedDocs : entry?.delayedPieces;
                  if (delayed > 0 && onNavigateToOrders) onNavigateToOrders('LATE');
                }}
                className={onNavigateToOrders ? 'cursor-pointer' : undefined}
              />
              <Bar
                dataKey={seriesKeys.onTime}
                name="Previstas (No Prazo)"
                stackId="weekly"
                fill="#3b82f6"
                maxBarSize={36}
              />
              <Bar
                dataKey={seriesKeys.completed}
                name="Concluídas"
                stackId="weekly"
                fill="#10b981"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

export default WeeklyDeliveriesDelaysChart;
