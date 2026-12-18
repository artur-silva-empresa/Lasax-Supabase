import React from 'react';
import {
  TABLE_FONT_SCALE_DEFAULT,
  TABLE_FONT_SCALE_MAX,
  TABLE_FONT_SCALE_MIN,
  TABLE_FONT_SCALE_STEP,
} from '../hooks/useTableFontScale';

interface TableFontScaleSliderProps {
  scalePct: number;
  onChange: (nextPct: number) => void;
  onReset: () => void;
}

const TableFontScaleSlider: React.FC<TableFontScaleSliderProps> = ({
  scalePct,
  onChange,
  onReset,
}) => {
  const isModified = scalePct !== TABLE_FONT_SCALE_DEFAULT;

  return (
    <div
      className="flex items-center gap-1.5 pr-2 mr-1 border-r border-slate-200 dark:border-slate-800 select-none shrink-0"
      title="Escala tipográfica do conteúdo da tabela (não afeta cabeçalhos)"
    >
      <span
        className="text-[9.5px] font-semibold text-slate-400 dark:text-slate-500 leading-none"
        aria-hidden="true"
      >
        A
      </span>
      <input
        type="range"
        min={TABLE_FONT_SCALE_MIN}
        max={TABLE_FONT_SCALE_MAX}
        step={TABLE_FONT_SCALE_STEP}
        value={scalePct}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Escala tipográfica da tabela"
        className="w-16 sm:w-20 h-1 bg-slate-200 dark:bg-slate-700 rounded-full appearance-none cursor-pointer accent-blue-600 dark:accent-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      />
      <span
        className="text-[12px] font-semibold text-slate-500 dark:text-slate-400 leading-none"
        aria-hidden="true"
      >
        A
      </span>
      <button
        type="button"
        onClick={onReset}
        disabled={!isModified}
        title={isModified ? 'Repor escala para 100%' : 'Escala predefinida (100%)'}
        aria-label={`Escala atual ${scalePct}%${isModified ? '. Clique para repor para 100%.' : ''}`}
        className={`w-[34px] text-right text-[10.5px] tabular-nums font-medium leading-none transition-colors ${
          isModified
            ? 'text-blue-600 dark:text-blue-400 hover:underline cursor-pointer'
            : 'text-slate-400 dark:text-slate-500 cursor-default'
        }`}
      >
        {scalePct}%
      </button>
    </div>
  );
};

export default TableFontScaleSlider;
