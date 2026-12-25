import type { Column } from 'write-excel-file/browser';

export type ExportRow = Record<string, unknown>;

export interface ExportSheet {
  name: string;
  rows: ExportRow[];
}

type ExportCell = string | number | boolean | Date | null | undefined;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export const sanitizeExcelCellString = (raw: string): string => {
  if (!raw) return raw;
  return FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
};

const toCell = (value: unknown): ExportCell => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return sanitizeExcelCellString(value);
  if (value instanceof Date || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return sanitizeExcelCellString(String(value));
};

const columnKeys = (rows: ExportRow[]) => {
  const keys = new Set<string>();
  rows.forEach((row) => Object.keys(row).forEach((key) => keys.add(key)));
  return [...keys];
};

const safeSheetName = (name: string) => {
  const normalized = name.replace(/[\\/*?:[\]]/g, '-').trim();
  return (normalized || 'Data').slice(0, 31);
};

const createColumns = (keys: string[]): Column<ExportRow>[] => keys.map((key) => ({
  header: key,
  cell: (row) => toCell(row[key]),
}));

const createWidths = (rows: ExportRow[], keys: string[]) => keys.map((key) => {
  const longestValue = rows.reduce((max, row) => Math.max(max, String(row[key] ?? '').length), key.length);
  return { width: Math.min(40, Math.max(12, longestValue + 2)) };
});

export async function exportWorkbookToXlsx(sheets: ExportSheet[], fileName: string) {
  const { default: writeXlsxFile, getSheetData } = await import('write-excel-file/browser');
  const workbook = sheets.map(({ name, rows }) => {
    const keys = columnKeys(rows);
    const columns = createColumns(keys);
    return {
      data: getSheetData(rows, columns),
      sheet: safeSheetName(name),
      columns: createWidths(rows, keys),
      stickyRowsCount: 1,
    };
  });

  await writeXlsxFile(workbook).toFile(fileName);
}

export async function exportRowsToXlsx(rows: ExportRow[], fileName: string, sheetName = 'Data') {
  await exportWorkbookToXlsx([{ name: sheetName, rows }], fileName);
}
