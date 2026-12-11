import * as XLSXStyleModule from 'xlsx-js-style';
import { saveExportHistoryEntry } from './excelExportHistory';

const XLSXStyle = ((XLSXStyleModule as any).default || XLSXStyleModule) as typeof XLSXStyleModule;

export interface StyledWorksheetOptions {
  minColWidth?: number;
  maxColWidth?: number;
  excludeLastRowFromFilter?: boolean;
  boldLastRow?: boolean;
}

const HEADER_CELL_STYLE: XLSXStyleModule.CellStyle = {
  font: {
    name: 'Calibri',
    sz: 9,
    bold: true,
    color: { rgb: '14532D' },
  },
  fill: {
    patternType: 'solid',
    fgColor: { rgb: 'BBF7D0' },
  },
  alignment: {
    horizontal: 'center',
    vertical: 'center',
  },
  border: {
    top: { style: 'thin', color: { rgb: '86EFAC' } },
    bottom: { style: 'medium', color: { rgb: '4ADE80' } },
    left: { style: 'thin', color: { rgb: '86EFAC' } },
    right: { style: 'thin', color: { rgb: '86EFAC' } },
  },
};

const DATA_CELL_STYLE: XLSXStyleModule.CellStyle = {
  font: {
    name: 'Calibri',
    sz: 9,
    color: { rgb: '0F172A' },
  },
  alignment: {
    horizontal: 'center',
    vertical: 'center',
  },
};

const SUMMARY_CELL_STYLE: XLSXStyleModule.CellStyle = {
  font: {
    name: 'Calibri',
    sz: 9,
    bold: true,
    color: { rgb: '0F172A' },
  },
  fill: {
    patternType: 'solid',
    fgColor: { rgb: 'F1F5F9' },
  },
  alignment: {
    horizontal: 'center',
    vertical: 'center',
  },
  border: {
    top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  },
};

export const createStyledWorkbook = (): XLSXStyleModule.WorkBook => {
  return XLSXStyle.utils.book_new();
};

export const appendStyledSheet = (
  workbook: XLSXStyleModule.WorkBook,
  worksheet: XLSXStyleModule.WorkSheet,
  sheetName: string
): void => {
  XLSXStyle.utils.book_append_sheet(workbook, worksheet, sheetName);
};

export interface ExcelSaveTarget {
  handle: any | null;
  cancelled: boolean;
  fileName: string;
}

export const sanitizeExcelFileName = (fileName: string): string => {
  const cleaned = String(fileName || 'Exportacao.xlsx')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'Exportacao';
  return base.toLowerCase().endsWith('.xlsx') ? base : `${base}.xlsx`;
};

export const acquireExcelSaveTarget = async (
  fileName: string
): Promise<ExcelSaveTarget> => {
  const safeName = sanitizeExcelFileName(fileName);
  const pickerFn =
    typeof window !== 'undefined'
      ? (window as any).showSaveFilePicker
      : undefined;

  if (typeof pickerFn !== 'function') {
    return { handle: null, cancelled: false, fileName: safeName };
  }

  try {
    const handle = await pickerFn.call(window, {
      suggestedName: safeName,
      types: [
        {
          description: 'Livro Excel (.xlsx)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          },
        },
      ],
    });
    return { handle, cancelled: false, fileName: safeName };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { handle: null, cancelled: true, fileName: safeName };
    }
    console.warn('showSaveFilePicker indisponível neste contexto, a usar transferência normal:', err);
    return { handle: null, cancelled: false, fileName: safeName };
  }
};

export const writeStyledWorkbookFile = async (
  workbook: XLSXStyleModule.WorkBook,
  fileName: string,
  preacquiredTarget?: ExcelSaveTarget
): Promise<boolean> => {
  const target = preacquiredTarget ?? (await acquireExcelSaveTarget(fileName));
  if (target.cancelled) {
    return false;
  }

  const wbOut = XLSXStyle.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
  });
  const bytes = new Uint8Array(wbOut);
  const bufferCopy = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  );

  if (target.handle) {
    const writable = await target.handle.createWritable();
    try {
      await writable.write(bytes);
      await writable.close();
    } catch (writeErr) {
      try {
        await writable.abort?.();
      } catch {}
      throw writeErr;
    }
    await saveExportHistoryEntry({
      fileName: target.fileName,
      data: bufferCopy,
      sheetNames: workbook.SheetNames || [],
      fileHandle: target.handle,
    });
    return true;
  }

  XLSXStyle.writeFile(workbook, target.fileName);
  await saveExportHistoryEntry({
    fileName: target.fileName,
    data: bufferCopy,
    sheetNames: workbook.SheetNames || [],
  });
  return true;
};

export const createStyledWorksheetFromJson = (
  rows: Record<string, any>[],
  options: StyledWorksheetOptions = {}
): XLSXStyleModule.WorkSheet => {
  const {
    minColWidth = 10,
    maxColWidth = 50,
    excludeLastRowFromFilter = false,
    boldLastRow = false,
  } = options;

  const ws = XLSXStyle.utils.json_to_sheet(rows);
  const ref = ws['!ref'];
  if (!ref) return ws;

  const range = XLSXStyle.utils.decode_range(ref);
  const numCols = range.e.c - range.s.c + 1;
  const colMaxLengths = new Array<number>(numCols).fill(minColWidth);

  for (let r = range.s.r; r <= range.e.r; r++) {
    const isHeader = r === range.s.r;
    const isLastRow = boldLastRow && r === range.e.r && range.e.r > range.s.r;

    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSXStyle.utils.encode_cell({ r, c });
      if (!ws[addr]) {
        ws[addr] = { t: 's', v: '' };
      }

      const cell = ws[addr] as XLSXStyleModule.CellObject;
      cell.s = isHeader
        ? HEADER_CELL_STYLE
        : isLastRow
          ? SUMMARY_CELL_STYLE
          : DATA_CELL_STYLE;

      const rawText = cell.w ?? (cell.v !== undefined && cell.v !== null ? String(cell.v) : '');
      const longestLineLen = rawText
        .split(/\r?\n/)
        .reduce((max, line) => Math.max(max, line.length), 0);

      // Extra padding on header to fit the AutoFilter dropdown arrow cleanly
      const padding = isHeader ? 6 : 4;
      const colIdx = c - range.s.c;
      if (longestLineLen + padding > colMaxLengths[colIdx]) {
        colMaxLengths[colIdx] = Math.min(longestLineLen + padding, maxColWidth);
      }
    }
  }

  ws['!cols'] = colMaxLengths.map(wch => ({ wch: Math.max(minColWidth, wch) }));
  ws['!rows'] = [{ hpt: 22 }];

  const filterEndRow =
    excludeLastRowFromFilter && range.e.r > range.s.r + 1
      ? range.e.r - 1
      : range.e.r;
  const filterRef = XLSXStyle.utils.encode_range({
    s: { r: range.s.r, c: range.s.c },
    e: { r: filterEndRow, c: range.e.c },
  });
  ws['!autofilter'] = { ref: filterRef };

  return ws;
};
