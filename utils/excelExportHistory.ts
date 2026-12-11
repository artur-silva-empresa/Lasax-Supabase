export const MAX_EXPORT_HISTORY = 8;
export const EXCEL_EXPORT_HISTORY_EVENT = 'prod-lasa-excel-export-history-updated';

const HISTORY_DB_NAME = 'ProdLasaExportHistory';
const HISTORY_DB_VERSION = 1;
const HISTORY_STORE_NAME = 'exports';

export interface ExportedExcelRecord {
  id: string;
  fileName: string;
  exportedAt: number;
  sizeBytes: number;
  sheetNames: string[];
  data: ArrayBuffer;
  fileHandle?: any;
}

const openHistoryDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB não disponível neste navegador.'));
      return;
    }

    const request = indexedDB.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(HISTORY_STORE_NAME)) {
        db.createObjectStore(HISTORY_STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = (event: Event) => {
      resolve((event.target as IDBOpenDBRequest).result);
    };

    request.onerror = (event: Event) => {
      reject((event.target as IDBOpenDBRequest).error || new Error('Erro ao abrir histórico de exportações.'));
    };
  });
};

const notifyHistoryUpdated = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXCEL_EXPORT_HISTORY_EVENT));
  }
};

export const loadExportHistoryEntries = async (): Promise<ExportedExcelRecord[]> => {
  try {
    const db = await openHistoryDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE_NAME, 'readonly');
      const store = tx.objectStore(HISTORY_STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? (req.result as ExportedExcelRecord[]) : [];
        items.sort((a, b) => (b.exportedAt || 0) - (a.exportedAt || 0));
        resolve(items.slice(0, MAX_EXPORT_HISTORY));
      };

      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('Não foi possível ler o histórico de exportações Excel:', err);
    return [];
  }
};

export const saveExportHistoryEntry = async (params: {
  fileName: string;
  data: ArrayBuffer;
  sheetNames: string[];
  fileHandle?: any;
}): Promise<ExportedExcelRecord | null> => {
  try {
    const db = await openHistoryDB();
    const record: ExportedExcelRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName: params.fileName,
      exportedAt: Date.now(),
      sizeBytes: params.data.byteLength,
      sheetNames: params.sheetNames || [],
      data: params.data,
      ...(params.fileHandle ? { fileHandle: params.fileHandle } : {}),
    };

    const existing = await loadExportHistoryEntries();
    const nextList = [record, ...existing];
    const toDelete = nextList.slice(MAX_EXPORT_HISTORY);

    const putRecord = (rec: ExportedExcelRecord): Promise<void> =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE_NAME, 'readwrite');
        const store = tx.objectStore(HISTORY_STORE_NAME);
        store.put(rec);
        for (const oldRec of toDelete) {
          if (oldRec?.id) {
            store.delete(oldRec.id);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

    try {
      await putRecord(record);
    } catch {
      // Caso o navegador não suporte clonar FileSystemFileHandle no IndexedDB, guardar sem o handle
      const fallbackRecord: ExportedExcelRecord = {
        id: record.id,
        fileName: record.fileName,
        exportedAt: record.exportedAt,
        sizeBytes: record.sizeBytes,
        sheetNames: record.sheetNames,
        data: record.data,
      };
      await putRecord(fallbackRecord);
    }

    notifyHistoryUpdated();
    return record;
  } catch (err) {
    console.warn('Não foi possível guardar no histórico de exportações Excel:', err);
    return null;
  }
};

export const deleteExportHistoryEntry = async (id: string): Promise<void> => {
  try {
    const db = await openHistoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(HISTORY_STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyHistoryUpdated();
  } catch (err) {
    console.warn('Erro ao remover item do histórico de exportações:', err);
  }
};

export const clearExportHistoryEntries = async (): Promise<void> => {
  try {
    const db = await openHistoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(HISTORY_STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyHistoryUpdated();
  } catch (err) {
    console.warn('Erro ao limpar histórico de exportações:', err);
  }
};

export const readFreshExportBytes = async (
  entry: ExportedExcelRecord
): Promise<{ fileName: string; bytes: Uint8Array }> => {
  if (entry.fileHandle && typeof entry.fileHandle.getFile === 'function') {
    try {
      let granted = true;
      if (typeof entry.fileHandle.queryPermission === 'function') {
        const perm = await entry.fileHandle.queryPermission({ mode: 'read' });
        granted = perm === 'granted';
      }
      if (granted) {
        const file: File = await entry.fileHandle.getFile();
        const buf = await file.arrayBuffer();
        return {
          fileName: file.name || entry.fileName,
          bytes: new Uint8Array(buf),
        };
      }
    } catch {
      // Ficheiro movido/apagado ou permissão expirada -> usar cópia guardada
    }
  }

  return {
    fileName: entry.fileName,
    bytes: new Uint8Array(entry.data),
  };
};

export const downloadExportHistoryEntry = async (entry: ExportedExcelRecord): Promise<void> => {
  const { fileName, bytes } = await readFreshExportBytes(entry);
  const blobBytes = new Uint8Array(bytes.byteLength);
  blobBytes.set(bytes);
  const blob = new Blob([blobBytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
};

export const saveAsExportHistoryEntry = async (entry: ExportedExcelRecord): Promise<boolean> => {
  const pickerFn =
    typeof window !== 'undefined'
      ? (window as any).showSaveFilePicker
      : undefined;

  if (typeof pickerFn !== 'function') {
    await downloadExportHistoryEntry(entry);
    return true;
  }

  try {
    const handle = await pickerFn.call(window, {
      suggestedName: entry.fileName,
      types: [
        {
          description: 'Livro Excel (.xlsx)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          },
        },
      ],
    });

    const { bytes } = await readFreshExportBytes(entry);
    const writable = await handle.createWritable();
    try {
      await writable.write(bytes);
      await writable.close();
    } catch (writeErr) {
      try {
        await writable.abort?.();
      } catch {}
      throw writeErr;
    }
    return true;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return false;
    }
    await downloadExportHistoryEntry(entry);
    return true;
  }
};
