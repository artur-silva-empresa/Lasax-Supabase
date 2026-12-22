
import * as XLSX from 'xlsx';
import initSqlJs from 'sql.js';
import { supabase, supabaseAuthAdmin, isSupabaseConfigured } from '../src/services/supabase';
import { Order, OrderState, SectorState, DashboardKPIs, User, SectorAlertTolerances, ProductionCapacity, LastErpUploadInfo } from '../types';
import { parseExcelDate, formatDate } from '../utils/formatters';
import { createStyledWorkbook, createStyledWorksheetFromJson, appendStyledSheet, writeStyledWorkbookFile, ExcelSaveTarget } from '../utils/excelExportUtils';
export { formatDate };
import { SECTORS } from '../constants';
import {
  parseArchiveBool,
  filterOutArchivedOrders,
  normalizeDocumentArchiveConsistency,
  setLocalArchiveOverride,
  clearLocalArchiveOverrides,
  buildErpMissingArchiveRegistry,
  setLocalErpMissingArchiveRegistry,
  clearLocalErpMissingArchiveRegistry,
  applyErpMissingArchiveRegistry,
  ErpMissingArchiveRegistry,
} from '../utils/orderArchiveUtils';

// --- PERSISTÊNCIA (IndexedDB) ---
const DB_NAME = 'ProdLasaData';
const DB_VERSION = 7;
const STORE_HANDLES = 'handles';
const STORE_ORDERS = 'orders';
const STORE_HEADERS = 'headers';
const STORE_STOP_REASONS = 'stop_reasons';
const STORE_USERS = 'users';
const STORE_EXPORT_COLUMNS = 'export_columns';
const STORE_CAPACITIES = 'production_capacities';
const STORE_SYNC_QUEUE = 'sync_queue';

const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onupgradeneeded = (event: any) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
      if (!db.objectStoreNames.contains(STORE_ORDERS)) {
        db.createObjectStore(STORE_ORDERS);
      }
      if (!db.objectStoreNames.contains(STORE_HEADERS)) {
        db.createObjectStore(STORE_HEADERS);
      }
      if (!db.objectStoreNames.contains(STORE_STOP_REASONS)) {
        db.createObjectStore(STORE_STOP_REASONS);
      }
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        db.createObjectStore(STORE_USERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EXPORT_COLUMNS)) {
        db.createObjectStore(STORE_EXPORT_COLUMNS);
      }
      if (!db.objectStoreNames.contains(STORE_CAPACITIES)) {
        db.createObjectStore(STORE_CAPACITIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
        db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id', autoIncrement: true });
      }
    };
    
    request.onsuccess = (event: any) => resolve(event.target.result);
    request.onerror = (event: any) => reject(event.target.error);
  });
};

// --- DATA PERSISTENCE HELPERS ---

export const hashPassword = async (password: string): Promise<string> => {
    // Fallback para contextos não-HTTPS onde crypto.subtle não está disponível.
    if (!window.crypto || !window.crypto.subtle) {
        console.warn("Crypto Subtle não disponível. A usar fallback com salt (apenas para desenvolvimento/HTTP).");
        // BUG 9 CORRIGIDO: fallback anterior era trivialmente reversível (soma de charCodes).
        // Este fallback adiciona um salt fixo e faz múltiplas iterações para dificultar
        // ataques de dicionário. NÃO É SEGURO para produção — usar sempre HTTPS.
        const SALT = 'ProdLasa_2024_@#$';
        const salted = SALT + password + SALT;
        let hash = 0;
        for (let i = 0; i < salted.length; i++) {
            const chr = salted.charCodeAt(i);
            hash = ((hash << 5) - hash) + chr;
            hash |= 0; // Converter para inteiro 32-bit
        }
        // Múltiplas iterações para aumentar custo computacional
        let result = Math.abs(hash).toString(16).padStart(8, '0');
        for (let iter = 0; iter < 1000; iter++) {
            let h = 0;
            const s = result + salted;
            for (let i = 0; i < s.length; i++) {
                h = ((h << 5) - h) + s.charCodeAt(i);
                h |= 0;
            }
            result = Math.abs(h).toString(16).padStart(8, '0');
        }
        return result;
    }
    const msgUint8 = new TextEncoder().encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
};

export const saveUserToDB = async (user: User) => {
    let passwordHashVal = user.passwordHash;
    const isSha256 = (str: string) => /^[a-f0-9]{64}$/i.test(str);

    if (user.password) {
        if (isSha256(user.password)) {
            passwordHashVal = user.password;
        } else {
            passwordHashVal = await hashPassword(user.password);
        }
    }

    const normalizedUser: User = {
        ...user,
        passwordHash: passwordHashVal || '',
        password: passwordHashVal || user.password
    };

    try {
        const db = await initDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_USERS, 'readwrite');
            tx.objectStore(STORE_USERS).put(normalizedUser);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (e) {
        console.warn("Error caching user locally:", e);
    }

    if (user.notificationPreferences) {
        try {
            localStorage.setItem(`prod_lasa_user_prefs_${user.id}`, JSON.stringify(user.notificationPreferences));
        } catch {}
    }

    if (!isSupabaseConfigured) return;

    if (user.password && !isSha256(user.password)) {
        try {
            const email = user.username.includes('@') ? user.username : `${user.username}@prodlasa.com`;
            await supabaseAuthAdmin.auth.signUp({
                email,
                password: user.password
            });
        } catch (authErr) {
            console.error("Supabase Auth signUp error:", authErr);
        }
    }

    const { error } = await supabase.from('users').upsert({
        id: user.id,
        username: user.username,
        password_hash: passwordHashVal || '',
        role: user.role,
        name: user.name,
        permissions: user.permissions
    });
    if (error) console.error("Error saving user", error);

    if (user.notificationPreferences) {
        try {
            await supabase.from('app_state').upsert({
                key: `user_prefs_${user.id}`,
                value: user.notificationPreferences
            });
        } catch (e) {
            console.error("Error saving user notification preferences", e);
        }
    }
};

export const deleteUserFromDB = async (userId: string) => {
    try {
        const db = await initDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_USERS, 'readwrite');
            tx.objectStore(STORE_USERS).delete(userId);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (e) {
        console.warn("Error deleting user locally:", e);
    }

    if (!isSupabaseConfigured) return;
    const { error } = await supabase.from('users').delete().eq('id', userId);
    if (error) console.error("Error deleting user", error);
};

export const loadUsersFromDB = async (): Promise<User[]> => {
    const loadLocalUsers = async (): Promise<User[]> => {
        try {
            const db = await initDB();
            const localUsers: User[] = await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_USERS, 'readonly');
                const req = tx.objectStore(STORE_USERS).getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(tx.error);
            });
            return localUsers;
        } catch (e) {
            console.error("Failed to load users from local cache", e);
            return [];
        }
    };

    if (!isSupabaseConfigured) {
        return loadLocalUsers();
    }

    const { data: users, error } = await supabase.from('users').select('*');
    if (error) {
        console.error("Error loading users, falling back to local cache", error);
        return loadLocalUsers();
    }
    
    const parsedUsers: User[] = (users || []).map((u: any) => {
        let prefs = u.notification_preferences || u.notificationPreferences;
        if (!prefs) {
            try {
                const stored = localStorage.getItem(`prod_lasa_user_prefs_${u.id}`);
                if (stored) prefs = JSON.parse(stored);
            } catch (_) {}
        }
        const rawPerms = u.permissions || {};
        const normalizedPerms = {
            ...rawPerms,
            orderPosition: rawPerms.orderPosition ?? rawPerms.orders ?? 'none',
        };
        return {
            id: u.id,
            username: u.username,
            password: u.password_hash,
            passwordHash: u.password_hash,
            role: u.role,
            name: u.name,
            permissions: normalizedPerms,
            notificationPreferences: prefs
        };
    });

    // Cache users locally for offline access
    try {
        const db = await initDB();
        const tx = db.transaction(STORE_USERS, 'readwrite');
        tx.objectStore(STORE_USERS).clear();
        parsedUsers.forEach(u => tx.objectStore(STORE_USERS).add(u));
    } catch(e) {
        console.error("Error caching users locally", e);
    }

    return parsedUsers;
};

export const initializeDefaultUsers = async () => {
    const users = await loadUsersFromDB();
    if (users.length === 0) {
        const adminPerms: any = {
            dashboard: 'write',
            orders: 'write',
            orderPosition: 'write',
            timeline: 'write',
            config: 'write',
            stopReasons: 'write',
            sectors: {}
        };
        SECTORS.forEach(s => adminPerms.sectors[s.id] = 'write');

        const viewerPerms: any = {
            dashboard: 'none',
            orders: 'read',
            orderPosition: 'read',
            timeline: 'read',
            config: 'none',
            stopReasons: 'none',
            sectors: {}
        };
        SECTORS.forEach(s => viewerPerms.sectors[s.id] = 'read');

        const planUser: User = {
            id: '1',
            username: 'Plan',
            name: 'Planeamento',
            password: 'Lasa',
            passwordHash: await hashPassword('Lasa'),
            role: 'admin',
            permissions: adminPerms
        };

        const lasaUser: User = {
            id: '2',
            username: 'Lasa',
            name: 'Utilizador Lasa',
            password: '',
            // Password vazia intencional para o utilizador de leitura Lasa.
            passwordHash: await hashPassword(''),
            role: 'viewer',
            permissions: viewerPerms
        };

        await saveUserToDB(planUser);
        await saveUserToDB(lasaUser);
        return [planUser, lasaUser];
    }
    return users;
};

export const saveStopReasonsToDB = async (hierarchy: any[]) => {
    try {
        localStorage.setItem('prod_lasa_stop_reasons', JSON.stringify(hierarchy));
    } catch {}
    if (!isSupabaseConfigured) return;

    const { error } = await supabase.from('app_state').upsert({
        key: 'main_hierarchy',
        value: hierarchy
    });
    if (error) {
        console.error("Error saving stop reasons", error);
        if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
            await enqueueSyncOperation('stop_reasons', hierarchy);
        }
    }
};

export const loadStopReasonsFromDB = async (): Promise<any[] | null> => {
    if (!isSupabaseConfigured) {
        try {
            const raw = localStorage.getItem('prod_lasa_stop_reasons');
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }
    const { data, error } = await supabase.from('app_state').select('value').eq('key', 'main_hierarchy').single();
    if (error || !data) return null;
    return data.value;
};

export const saveOrdersToDB = async (orders: Order[], headers: Record<string, string>) => {
    try {
        const db = await initDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_ORDERS, STORE_HEADERS], 'readwrite');
            tx.objectStore(STORE_ORDERS).put(orders, 'all');
            tx.objectStore(STORE_HEADERS).put(headers, 'main');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (e) {
        console.warn("Error caching orders locally:", e);
    }

    const erpRegistry = buildErpMissingArchiveRegistry(orders);
    setLocalErpMissingArchiveRegistry(erpRegistry);

    if (!isSupabaseConfigured) return;

    // save headers & registry of orders missing from last ERP Excel upload
    await supabase.from('app_state').upsert({ key: 'main_headers', value: headers });
    await supabase.from('app_state').upsert({
        key: 'awaiting_archive_erp_keys',
        value: erpRegistry,
        updated_at: new Date().toISOString()
    });
    
    // filter incomplete fields that could cause problems
    const toInsert = orders.map(o => ({
        id: o.id,
        doc_series: o.docSeries || '',
        doc_nr: o.docNr,
        client_code: o.clientCode || '',
        client_name: o.clientName || '',
        comercial: o.comercial || '',
        issue_date: o.issueDate,
        requested_date: o.requestedDate,
        item_nr: o.itemNr,
        po: o.po || '',
        article_code: o.articleCode || '',
        reference: o.reference || '',
        color_code: o.colorCode || '',
        color_desc: o.colorDesc || '',
        size: o.size || '',
        family: o.family || '',
        size_desc: o.sizeDesc || '',
        ean: o.ean || '',
        qty_requested: o.qtyRequested || 0,
        data_tec: o.dataTec,
        felpo_cru_qty: o.felpoCruQty || 0,
        felpo_cru_date: o.felpoCruDate,
        tinturaria_qty: o.tinturariaQty || 0,
        tinturaria_date: o.tinturariaDate,
        conf_roupoes_qty: o.confRoupoesQty || 0,
        conf_felpos_qty: o.confFelposQty || 0,
        conf_date: o.confDate,
        emb_acab_qty: o.embAcabQty || 0,
        arm_exp_date: o.armExpDate,
        stock_cx_qty: o.stockCxQty || 0,
        data_ent: o.dataEnt,
        data_especial: o.dataEspecial,
        data_printer: o.dataPrinter,
        data_debuxo: o.dataDebuxo,
        data_amostras: o.dataAmostras,
        data_bordados: o.dataBordados,
        qty_billed: o.qtyBilled || 0,
        qty_open: o.qtyOpen || 0,
        priority: o.priority || 0,
        is_manual: o.isManual || false,
        is_archived: o.isArchived || false,
        archived_at: o.archivedAt instanceof Date ? o.archivedAt.toISOString() : (o.archivedAt || null),
        archived_by: o.archivedBy || null,
        awaiting_archive_from_erp: Boolean(o.awaitingArchiveFromErp),
        sector_stop_reasons: o.sectorStopReasons || {},
        sector_observations: o.sectorObservations || {},
        sector_predicted_dates: o.sectorPredictedDates || {},
        sector_predicted_dates_pending: o.sectorPredictedDatesPending || {},
        general_classification: o.generalClassification || o.sectorStopReasons?.['planeamento'] || null,
        general_predicted_date: o.generalPredictedDate ? (o.generalPredictedDate instanceof Date ? o.generalPredictedDate.toISOString() : o.generalPredictedDate) : (o.sectorPredictedDates?.['planeamento'] ? (o.sectorPredictedDates['planeamento'] instanceof Date ? o.sectorPredictedDates['planeamento'].toISOString() : o.sectorPredictedDates['planeamento']) : null),
        general_observation: o.generalObservation || o.sectorObservations?.['planeamento'] || null,
        original_requested_date: o.originalRequestedDate ? (o.originalRequestedDate instanceof Date ? o.originalRequestedDate.toISOString() : o.originalRequestedDate) : null
    }));

    // upsert in batches of 250
    let failedBatch = false;
    for (let i = 0; i < toInsert.length; i += 250) {
        if (failedBatch) break;
        const batch = toInsert.slice(i, i + 250);
        let { error } = await supabase.from('orders').upsert(batch);
        
        // Fallback gracioso se as novas colunas ainda não tiverem sido migradas no Supabase
        if (error && error.message?.includes('column')) {
            const strippedBatch = batch.map(b => {
                const { general_classification, general_predicted_date, general_observation, original_requested_date, awaiting_archive_from_erp, ...rest } = b;
                return rest;
            });
            const fallbackRes = await supabase.from('orders').upsert(strippedBatch);
            error = fallbackRes.error;
        }

        if (error) {
            console.error("Error saving orders batch", error);
            if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
                await enqueueSyncOperation('orders_bulk', toInsert);
                failedBatch = true;
            }
        }
    }
};

export const deleteOrdersFromDB = async (orderIds: string[]) => {
    const uniqueIds = Array.from(new Set((orderIds || []).map(id => String(id || '').trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return;

    // IndexedDB is already kept in sync by saveOrdersToDB, but prune defensively in case caller invokes directly
    try {
        const db = await initDB();
        const idSet = new Set(uniqueIds);
        await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_ORDERS, 'readwrite');
            const store = tx.objectStore(STORE_ORDERS);
            const req = store.get('all');
            req.onsuccess = () => {
                if (Array.isArray(req.result)) {
                    const filtered = req.result.filter((item: Order) => !idSet.has(String(item?.id || '').trim()));
                    if (filtered.length !== req.result.length) {
                        store.put(filtered, 'all');
                    }
                }
                resolve();
            };
            req.onerror = () => resolve();
        });
    } catch (e) {
        console.warn("Error pruning deleted orders locally:", e);
    }

    if (!isSupabaseConfigured) return;

    for (let i = 0; i < uniqueIds.length; i += 100) {
        const chunk = uniqueIds.slice(i, i + 100);
        const { error } = await supabase.from('orders').delete().in('id', chunk);
        if (error) {
            console.error("Error deleting removed orders from Supabase:", error);
            if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
                await enqueueSyncOperation('orders_delete', uniqueIds.slice(i));
                break;
            }
        }
    }
};

export const saveOrderToDB = async (order: Order) => {
    try {
        const db = await initDB();
        await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_ORDERS, 'readwrite');
            const store = tx.objectStore(STORE_ORDERS);
            const req = store.get('all');
            req.onsuccess = () => {
                const list: Order[] = Array.isArray(req.result) ? req.result : [];
                const idx = list.findIndex(item => item.id === order.id);
                if (idx >= 0) list[idx] = order;
                else list.push(order);
                store.put(list, 'all');
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch {}

    if (!isSupabaseConfigured) return;

    const o = order;
    const toInsert: any = {
        id: o.id,
        doc_series: o.docSeries || '',
        doc_nr: o.docNr,
        client_code: o.clientCode || '',
        client_name: o.clientName || '',
        comercial: o.comercial || '',
        issue_date: o.issueDate,
        requested_date: o.requestedDate,
        item_nr: o.itemNr,
        po: o.po || '',
        article_code: o.articleCode || '',
        reference: o.reference || '',
        color_code: o.colorCode || '',
        color_desc: o.colorDesc || '',
        size: o.size || '',
        family: o.family || '',
        size_desc: o.sizeDesc || '',
        ean: o.ean || '',
        qty_requested: o.qtyRequested || 0,
        data_tec: o.dataTec,
        felpo_cru_qty: o.felpoCruQty || 0,
        felpo_cru_date: o.felpoCruDate,
        tinturaria_qty: o.tinturariaQty || 0,
        tinturaria_date: o.tinturariaDate,
        conf_roupoes_qty: o.confRoupoesQty || 0,
        conf_felpos_qty: o.confFelposQty || 0,
        conf_date: o.confDate,
        emb_acab_qty: o.embAcabQty || 0,
        arm_exp_date: o.armExpDate,
        stock_cx_qty: o.stockCxQty || 0,
        data_ent: o.dataEnt,
        data_especial: o.dataEspecial,
        data_printer: o.dataPrinter,
        data_debuxo: o.dataDebuxo,
        data_amostras: o.dataAmostras,
        data_bordados: o.dataBordados,
        qty_billed: o.qtyBilled || 0,
        qty_open: o.qtyOpen || 0,
        priority: o.priority || 0,
        is_manual: o.isManual || false,
        is_archived: o.isArchived || false,
        archived_at: o.archivedAt instanceof Date ? o.archivedAt.toISOString() : (o.archivedAt || null),
        archived_by: o.archivedBy || null,
        awaiting_archive_from_erp: Boolean(o.awaitingArchiveFromErp),
        sector_stop_reasons: o.sectorStopReasons || {},
        sector_observations: o.sectorObservations || {},
        sector_predicted_dates: o.sectorPredictedDates || {},
        sector_predicted_dates_pending: o.sectorPredictedDatesPending || {},
        general_classification: o.generalClassification || o.sectorStopReasons?.['planeamento'] || null,
        general_predicted_date: o.generalPredictedDate ? (o.generalPredictedDate instanceof Date ? o.generalPredictedDate.toISOString() : o.generalPredictedDate) : (o.sectorPredictedDates?.['planeamento'] ? (o.sectorPredictedDates['planeamento'] instanceof Date ? o.sectorPredictedDates['planeamento'].toISOString() : o.sectorPredictedDates['planeamento']) : null),
        general_observation: o.generalObservation || o.sectorObservations?.['planeamento'] || null,
        original_requested_date: o.originalRequestedDate ? (o.originalRequestedDate instanceof Date ? o.originalRequestedDate.toISOString() : o.originalRequestedDate) : null
    };

    let { error } = await supabase.from('orders').upsert(toInsert);
    
    // Fallback gracioso se as novas colunas ainda não existirem no Supabase
    if (error && error.message?.includes('column')) {
        const { general_classification, general_predicted_date, general_observation, original_requested_date, awaiting_archive_from_erp, ...rest } = toInsert;
        const fallbackRes = await supabase.from('orders').upsert(rest);
        error = fallbackRes.error;
    }

    if (error && (error.code === '42501' || error.message?.toLowerCase().includes('row-level security'))) {
        const { id, ...updateFields } = toInsert;
        const updRes = await supabase.from('orders').update(updateFields).eq('id', id);
        error = updRes.error;
    }

    if (error) {
        console.error("Error saving single order", error);
        if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
            await enqueueSyncOperation('order', toInsert);
        }
    }
};

export const updateOrderArchiveStatusInDB = async (
    orderIds: string[],
    docNr: string,
    archive: boolean,
    archivedAt: Date | null,
    archivedBy?: string,
    extraDocKeys?: string[]
) => {
    const cleanDocNr = String(docNr || '').trim();
    const docKeysToPersist = Array.from(
        new Set(
            [cleanDocNr, ...(extraDocKeys || [])]
                .map(k => String(k || '').trim())
                .filter(k => k !== '' && k !== '-')
        )
    );

    if (docKeysToPersist.length > 0) {
        docKeysToPersist.forEach(key => {
            setLocalArchiveOverride(key, archive, archivedAt, archivedBy);
        });
    } else if (docNr) {
        setLocalArchiveOverride(docNr, archive, archivedAt, archivedBy);
    }

    if (!isSupabaseConfigured) return;

    const payload = {
        is_archived: archive,
        archived_at: archive ? (archivedAt ? archivedAt.toISOString() : new Date().toISOString()) : null,
        archived_by: archive ? (archivedBy || 'Admin') : null
    };

    try {
        if (orderIds && orderIds.length > 0) {
            for (let i = 0; i < orderIds.length; i += 200) {
                const chunk = orderIds.slice(i, i + 200);
                const { error } = await supabase.from('orders').update(payload).in('id', chunk);
                if (error) {
                    console.error('Error updating archive status by ids:', error);
                }
            }
        }
        const rawDocNrs = Array.from(
            new Set(
                [cleanDocNr, ...(extraDocKeys || [])]
                    .map(k => String(k || '').trim())
                    .filter(k => k !== '' && k !== '-' && !k.startsWith('item-'))
            )
        );
        if (rawDocNrs.length > 0) {
            const { error: docErr } = await supabase
                .from('orders')
                .update(payload)
                .in('doc_nr', rawDocNrs);
            if (docErr) {
                console.error('Error updating archive status by doc_nr:', docErr);
            }
        }
    } catch (err) {
        console.error('Network/DB error updating archive status:', err);
    }
};

export const saveErpMissingArchiveRegistryToDB = async (orders: Order[]) => {
    const registry = buildErpMissingArchiveRegistry(orders);
    setLocalErpMissingArchiveRegistry(registry);

    try {
        const db = await initDB();
        await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_ORDERS, 'readwrite');
            tx.objectStore(STORE_ORDERS).put(orders, 'all');
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch {}

    if (!isSupabaseConfigured) return;

    try {
        await supabase.from('app_state').upsert({
            key: 'awaiting_archive_erp_keys',
            value: registry,
            updated_at: new Date().toISOString()
        });
    } catch (err) {
        console.warn('Erro ao sincronizar registo awaiting_archive_erp_keys no Supabase:', err);
    }
};

export const saveOrdersBatchToDB = async (orders: Order[]) => {
    if (!orders || orders.length === 0) return;

    try {
        const db = await initDB();
        await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_ORDERS, 'readwrite');
            const store = tx.objectStore(STORE_ORDERS);
            const req = store.get('all');
            req.onsuccess = () => {
                const list: Order[] = Array.isArray(req.result) ? req.result : [];
                const map = new Map(list.map(item => [item.id, item]));
                orders.forEach(o => map.set(o.id, o));
                store.put(Array.from(map.values()), 'all');
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch {}

    if (!isSupabaseConfigured) return;

    const toInsert = orders.map(o => ({
        id: o.id,
        doc_series: o.docSeries || '',
        doc_nr: o.docNr,
        client_code: o.clientCode || '',
        client_name: o.clientName || '',
        comercial: o.comercial || '',
        issue_date: o.issueDate,
        requested_date: o.requestedDate,
        item_nr: o.itemNr,
        po: o.po || '',
        article_code: o.articleCode || '',
        reference: o.reference || '',
        color_code: o.colorCode || '',
        color_desc: o.colorDesc || '',
        size: o.size || '',
        family: o.family || '',
        size_desc: o.sizeDesc || '',
        ean: o.ean || '',
        qty_requested: o.qtyRequested || 0,
        data_tec: o.dataTec,
        felpo_cru_qty: o.felpoCruQty || 0,
        felpo_cru_date: o.felpoCruDate,
        tinturaria_qty: o.tinturariaQty || 0,
        tinturaria_date: o.tinturariaDate,
        conf_roupoes_qty: o.confRoupoesQty || 0,
        conf_felpos_qty: o.confFelposQty || 0,
        conf_date: o.confDate,
        emb_acab_qty: o.embAcabQty || 0,
        arm_exp_date: o.armExpDate,
        stock_cx_qty: o.stockCxQty || 0,
        data_ent: o.dataEnt,
        data_especial: o.dataEspecial,
        data_printer: o.dataPrinter,
        data_debuxo: o.dataDebuxo,
        data_amostras: o.dataAmostras,
        data_bordados: o.dataBordados,
        qty_billed: o.qtyBilled || 0,
        qty_open: o.qtyOpen || 0,
        priority: o.priority || 0,
        is_manual: o.isManual || false,
        is_archived: o.isArchived || false,
        archived_at: o.archivedAt instanceof Date ? o.archivedAt.toISOString() : (o.archivedAt || null),
        archived_by: o.archivedBy || null,
        awaiting_archive_from_erp: Boolean(o.awaitingArchiveFromErp),
        sector_stop_reasons: o.sectorStopReasons || {},
        sector_observations: o.sectorObservations || {},
        sector_predicted_dates: o.sectorPredictedDates || {},
        sector_predicted_dates_pending: o.sectorPredictedDatesPending || {},
        general_classification: o.generalClassification || o.sectorStopReasons?.['planeamento'] || null,
        general_predicted_date: o.generalPredictedDate ? (o.generalPredictedDate instanceof Date ? o.generalPredictedDate.toISOString() : o.generalPredictedDate) : (o.sectorPredictedDates?.['planeamento'] ? (o.sectorPredictedDates['planeamento'] instanceof Date ? o.sectorPredictedDates['planeamento'].toISOString() : o.sectorPredictedDates['planeamento']) : null),
        general_observation: o.generalObservation || o.sectorObservations?.['planeamento'] || null,
        original_requested_date: o.originalRequestedDate ? (o.originalRequestedDate instanceof Date ? o.originalRequestedDate.toISOString() : o.originalRequestedDate) : null
    }));

    let failedBatch = false;
    for (let i = 0; i < toInsert.length; i += 250) {
        if (failedBatch) break;
        const batch = toInsert.slice(i, i + 250);
        let { error } = await supabase.from('orders').upsert(batch);

        if (error && error.message?.includes('column')) {
            const strippedBatch = batch.map(b => {
                const { general_classification, general_predicted_date, general_observation, original_requested_date, awaiting_archive_from_erp, ...rest } = b;
                return rest;
            });
            const fallbackRes = await supabase.from('orders').upsert(strippedBatch);
            error = fallbackRes.error;
        }

        if (error && (error.code === '42501' || error.message?.toLowerCase().includes('row-level security'))) {
            // Fallback via .update() quando a política RLS de INSERT bloqueia .upsert() em sessão anon
            for (const item of batch) {
                const { id, ...updateFields } = item;
                await supabase.from('orders').update(updateFields).eq('id', id);
            }
            error = null;
        }

        if (error) {
            console.error("Error saving orders batch", error);
            if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
                await enqueueSyncOperation('orders_bulk', toInsert);
                failedBatch = true;
            }
        }
    }
};

export const loadOrdersFromDB = async (): Promise<{orders: Order[], headers: Record<string, string>} | null> => {
    const loadLocalOrders = async (): Promise<{orders: Order[], headers: Record<string, string>} | null> => {
        try {
            const db = await initDB();
            const [localOrders, localHeaders] = await Promise.all([
                new Promise<Order[]>((resolve) => {
                    const tx = db.transaction(STORE_ORDERS, 'readonly');
                    const req = tx.objectStore(STORE_ORDERS).get('all');
                    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                    req.onerror = () => resolve([]);
                }),
                new Promise<Record<string, string>>((resolve) => {
                    const tx = db.transaction(STORE_HEADERS, 'readonly');
                    const req = tx.objectStore(STORE_HEADERS).get('main');
                    req.onsuccess = () => resolve(req.result || {});
                    req.onerror = () => resolve({});
                })
            ]);
            const hydrated = applyErpMissingArchiveRegistry(
                normalizeDocumentArchiveConsistency(
                    localOrders.map((o: any) => {
                        const dataEnt = o.dataEnt ? new Date(o.dataEnt) : null;
                        const genPred = o.generalPredictedDate
                            ? new Date(o.generalPredictedDate)
                            : (o.sectorPredictedDates?.['planeamento'] ? new Date(o.sectorPredictedDates['planeamento']) : null);
                        const origReq = o.originalRequestedDate
                            ? new Date(o.originalRequestedDate)
                            : (o.requestedDate ? new Date(o.requestedDate) : null);
                        const effectiveDelivery = genPred || origReq;
                        return {
                            ...o,
                            issueDate: o.issueDate ? new Date(o.issueDate) : null,
                            requestedDate: effectiveDelivery,
                            deliveryWeek: effectiveDelivery ? getISOWeek(effectiveDelivery) : null,
                            dataTec: o.dataTec ? new Date(o.dataTec) : null,
                            felpoCruDate: o.felpoCruDate ? new Date(o.felpoCruDate) : null,
                            tinturariaDate: o.tinturariaDate ? new Date(o.tinturariaDate) : null,
                            confDate: o.confDate ? new Date(o.confDate) : null,
                            armExpDate: o.armExpDate ? new Date(o.armExpDate) : null,
                            dataEnt,
                            dataEspecial: o.dataEspecial ? new Date(o.dataEspecial) : null,
                            dataPrinter: o.dataPrinter ? new Date(o.dataPrinter) : null,
                            dataDebuxo: o.dataDebuxo ? new Date(o.dataDebuxo) : null,
                            dataAmostras: o.dataAmostras ? new Date(o.dataAmostras) : null,
                            dataBordados: o.dataBordados ? new Date(o.dataBordados) : null,
                            archivedAt: o.archivedAt ? new Date(o.archivedAt) : null,
                            sectorPredictedDates: (() => {
                                const raw = o.sectorPredictedDates || {};
                                const result: Record<string, Date | null> = {};
                                Object.entries(raw).forEach(([k, v]) => {
                                    result[k] = v ? new Date(v as string) : null;
                                });
                                return result;
                            })(),
                            predictedDatesHistory: Array.isArray(o.predictedDatesHistory)
                                ? o.predictedDatesHistory.map((h: any) => ({
                                    ...h,
                                    oldDate: h.oldDate ? new Date(h.oldDate) : null,
                                    newDate: h.newDate ? new Date(h.newDate) : null,
                                    changedAt: h.changedAt ? new Date(h.changedAt) : new Date(),
                                }))
                                : undefined,
                            generalPredictedDate: genPred,
                            originalRequestedDate: origReq,
                            awaitingArchiveFromErp: Boolean(o.awaitingArchiveFromErp),
                        };
                    })
                )
            );
            return { orders: hydrated, headers: localHeaders };
        } catch (e) {
            console.warn("Error loading local orders:", e);
            return { orders: [], headers: {} };
        }
    };

    if (!isSupabaseConfigured) {
        return loadLocalOrders();
    }

    let allOrdersData: any[] = [];
    let from = 0;
    const limit = 1000;
    let hasMore = true;
    let ordersError = null;
    
    // Pagination for orders
    while(hasMore) {
        const { data, error } = await supabase.from('orders').select('*').range(from, from + limit - 1);
        if(error) {
            ordersError = error;
            break;
        }
        if(data && data.length > 0) {
            allOrdersData = allOrdersData.concat(data);
            from += limit;
        } else {
            hasMore = false;
        }
        if(data && data.length < limit) hasMore = false;
    }
    
    const { data: appStateRows } = await supabase
        .from('app_state')
        .select('key, value')
        .in('key', ['main_headers', 'awaiting_archive_erp_keys']);

    if (ordersError) {
        console.error("Error loading orders, falling back to local cache", ordersError);
        return loadLocalOrders();
    }
    
    const headersRow = appStateRows?.find((r: any) => r.key === 'main_headers');
    const erpMissingRow = appStateRows?.find((r: any) => r.key === 'awaiting_archive_erp_keys');
    const headers = headersRow ? headersRow.value : {};

    let remoteErpRegistry: ErpMissingArchiveRegistry | null = null;
    if (erpMissingRow && erpMissingRow.value && typeof erpMissingRow.value === 'object') {
        remoteErpRegistry = {
            ids: Array.isArray(erpMissingRow.value.ids) ? erpMissingRow.value.ids.map(String) : [],
            compositeKeys: Array.isArray(erpMissingRow.value.compositeKeys) ? erpMissingRow.value.compositeKeys.map(String) : [],
        };
        setLocalErpMissingArchiveRegistry(remoteErpRegistry);
    }
    
    // Return null completely if there is really no data and it's initialized clean, though empty array is better
    if (allOrdersData.length === 0) return { orders: [], headers };

    const hydratedOrders = applyErpMissingArchiveRegistry(
        normalizeDocumentArchiveConsistency(allOrdersData.map(hydrateOrder)),
        remoteErpRegistry
    );

    return { orders: hydratedOrders, headers };
};

export const hydrateOrder = (o: any): Order => ({
    id: o.id,
    docSeries: o.doc_series,
    docNr: o.doc_nr,
    clientCode: o.client_code,
    clientName: o.client_name,
    comercial: o.comercial,
    issueDate: o.issue_date ? new Date(o.issue_date) : null,
    itemNr: o.item_nr,
    po: o.po,
    articleCode: o.article_code,
    reference: o.reference,
    colorCode: o.color_code,
    colorDesc: o.color_desc,
    size: o.size,
    family: o.family,
    sizeDesc: o.size_desc,
    ean: o.ean,
    qtyRequested: parseFloat(o.qty_requested) || 0,
    dataTec: o.data_tec ? new Date(o.data_tec) : null,
    felpoCruQty: parseFloat(o.felpo_cru_qty) || 0,
    felpoCruDate: o.felpo_cru_date ? new Date(o.felpo_cru_date) : null,
    tinturariaQty: parseFloat(o.tinturaria_qty) || 0,
    tinturariaDate: o.tinturaria_date ? new Date(o.tinturaria_date) : null,
    confRoupoesQty: parseFloat(o.conf_roupoes_qty) || 0,
    confFelposQty: parseFloat(o.conf_felpos_qty) || 0,
    confDate: o.conf_date ? new Date(o.conf_date) : null,
    embAcabQty: parseFloat(o.emb_acab_qty) || 0,
    armExpDate: o.arm_exp_date ? new Date(o.arm_exp_date) : null,
    stockCxQty: parseFloat(o.stock_cx_qty) || 0,
    dataEnt: o.data_ent ? new Date(o.data_ent) : null,
    dataEspecial: o.data_especial ? new Date(o.data_especial) : null,
    dataPrinter: o.data_printer ? new Date(o.data_printer) : null,
    dataDebuxo: o.data_debuxo ? new Date(o.data_debuxo) : null,
    dataAmostras: o.data_amostras ? new Date(o.data_amostras) : null,
    dataBordados: o.data_bordados ? new Date(o.data_bordados) : null,
    qtyBilled: parseFloat(o.qty_billed) || 0,
    qtyOpen: parseFloat(o.qty_open) || 0,
    priority: o.priority,
    isManual: o.is_manual,
    isArchived: parseArchiveBool(o.is_archived) || (Boolean(o.archived_at) && o.is_archived !== false && o.is_archived !== 'false' && o.is_archived !== 0),
    archivedAt: o.archived_at ? new Date(o.archived_at) : null,
    archivedBy: o.archived_by || undefined,
    awaitingArchiveFromErp: parseArchiveBool(o.awaiting_archive_from_erp),
    sectorStopReasons: o.sector_stop_reasons || {},
    sectorObservations: o.sector_observations || {},
    sectorPredictedDates: (() => {
        const raw = o.sector_predicted_dates || {};
        const result: Record<string, Date | null> = {};
        Object.entries(raw).forEach(([k, v]) => { result[k] = v ? new Date(v as string) : null; });
        return result;
    })(),
    sectorPredictedDatesPending: o.sector_predicted_dates_pending || {},
    generalClassification: o.general_classification || o.sector_stop_reasons?.['planeamento'] || undefined,
    generalPredictedDate: o.general_predicted_date ? new Date(o.general_predicted_date) : (o.sector_predicted_dates?.['planeamento'] ? new Date(o.sector_predicted_dates['planeamento']) : null),
    generalObservation: o.general_observation || o.sector_observations?.['planeamento'] || undefined,
    originalRequestedDate: o.original_requested_date ? new Date(o.original_requested_date) : (o.requested_date ? new Date(o.requested_date) : null),
    // A data de previsão geral alterada pelo utilizador sobrepõe-se; caso contrário usa-se "Data Pedida " do ERP
    requestedDate: (() => {
        const genPred = o.general_predicted_date || o.sector_predicted_dates?.['planeamento'];
        if (genPred) return new Date(genPred);
        if (o.original_requested_date) return new Date(o.original_requested_date);
        return o.requested_date ? new Date(o.requested_date) : null;
    })(),
    deliveryWeek: (() => {
        const genPred = o.general_predicted_date || o.sector_predicted_dates?.['planeamento'];
        const effective = genPred
            ? new Date(genPred)
            : (o.original_requested_date ? new Date(o.original_requested_date) : (o.requested_date ? new Date(o.requested_date) : null));
        return effective ? getISOWeek(effective) : null;
    })(),
});

export const clearOrdersFromDB = async () => {
    try {
        const db = await initDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_ORDERS, STORE_HEADERS], 'readwrite');
            tx.objectStore(STORE_ORDERS).clear();
            tx.objectStore(STORE_HEADERS).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch {}

    if (isSupabaseConfigured) {
        // Note: Due to safe deletes in PostgREST typically requiring a condition, we match non-null IDs.
        await supabase.from('orders').delete().not('id', 'is', null);
        await supabase.from('app_state').delete().eq('key', 'main_headers');
        await supabase.from('app_state').delete().eq('key', 'last_erp_upload');
        await supabase.from('app_state').delete().eq('key', 'awaiting_archive_erp_keys');
    }
    clearLocalArchiveOverrides();
    clearLocalErpMissingArchiveRegistry();
    try {
      localStorage.removeItem(LAST_ERP_UPLOAD_STORAGE_KEY);
    } catch {}
};

// --- FILE HANDLES ---

export const saveDirectoryHandle = async (key: 'import' | 'export', handle: any) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HANDLES, 'readwrite');
    const store = tx.objectStore(STORE_HANDLES);
    const req = store.put(handle, key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
};

export const getDirectoryHandle = async (key: 'import' | 'export'): Promise<any> => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HANDLES, 'readonly');
    const store = tx.objectStore(STORE_HANDLES);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
};

export const verifyPermission = async (handle: any, readWrite: boolean = false) => {
  if (!handle) return false;
  const options = { mode: readWrite ? 'readwrite' : 'read' };
  try {
    if ((await handle.queryPermission(options)) === 'granted') return true;
    if ((await handle.requestPermission(options)) === 'granted') return true;
  } catch (e) {
    console.error("Erro ao verificar permissões:", e);
    return false;
  }
  return false;
};

// --- CONFIGURAÇÃO SQL.JS ---
// O ficheiro sql-wasm.wasm é copiado de node_modules para public/ pelo script prebuild.
// Usamos import.meta.env.BASE_URL para que o path funcione automaticamente
// com qualquer valor de base configurado no vite.config.ts (ex: '/lasax/' ou '/').
const getSql = async () => {
  try {
    const base = (typeof import.meta !== 'undefined' && (import.meta as any).env?.BASE_URL) || '/';
    const wasmPath = `${base}sql-wasm.wasm`;
    return await initSqlJs({
      locateFile: () => wasmPath
    });
  } catch (error) {
    console.error("Falha ao inicializar SQL.js:", error);
    throw new Error("Não foi possível carregar o motor de base de dados.");
  }
};

const parseNumber = (val: any): number => {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  
  const str = String(val).trim();
  if (!str) return 0;

  // Formato: 1.234,56 (PT/EU)
  if (str.includes(',') && str.includes('.')) {
    const normalized = str.replace(/\./g, '').replace(',', '.');
    const num = parseFloat(normalized);
    return isNaN(num) ? 0 : num;
  }
  
  // Formato: 1,234 (PT/EU decimal simples) ou 1,234.56 (US - handled above if both exist, but here only comma)
  // Assumindo que num ficheiro PT, virgula é decimal.
  if (str.includes(',')) {
    const normalized = str.replace(',', '.');
    const num = parseFloat(normalized);
    return isNaN(num) ? 0 : num;
  }

  // Formato: 1.234 (PT milhar) ou 1.234 (US decimal)
  // No contexto industrial PT, 1.234 costuma ser 1234.
  // Vamos remover o ponto se houver, assumindo que é milhar, exceto se parecer muito pequeno?
  // Risco: 1.5Kg vs 1500 Unidades.
  // Heurística: Se tiver 3 digitos após ponto, é milhar.
  if (str.includes('.')) {
    const parts = str.split('.');
    if (parts.length > 1 && parts[parts.length - 1].length === 3) {
       // Provavel milhar: 1.500 -> 1500
       const normalized = str.replace(/\./g, '');
       const num = parseFloat(normalized);
       return isNaN(num) ? 0 : num;
    }
  }

  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
};

export const getOrderState = (order: Order): OrderState => {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  
  const isCompleted = order.qtyOpen === 0 || (order.stockCxQty >= order.qtyRequested && order.qtyRequested > 0);
  if (isCompleted) return OrderState.COMPLETED;
  
  if (order.dataTec && order.dataTec < now && order.felpoCruQty < order.qtyRequested) return OrderState.LATE;
  if (order.felpoCruDate && order.felpoCruDate < now && order.felpoCruQty < order.qtyRequested) return OrderState.LATE;
  
  const confTotal = order.confRoupoesQty + order.confFelposQty;
  if (order.tinturariaDate && order.tinturariaDate < now && confTotal < order.qtyRequested) return OrderState.LATE;
  if (order.confDate && order.confDate < now && order.embAcabQty < order.qtyRequested) return OrderState.LATE;

  if (order.requestedDate && order.requestedDate < now && order.qtyOpen > 0) return OrderState.LATE;
  
  const hasStarted = order.felpoCruQty > 0 || order.tinturariaQty > 0 || confTotal > 0 || order.embAcabQty > 0;
  if (hasStarted) return OrderState.IN_PRODUCTION;
  
  return OrderState.OPEN;
};

export const getSectorState = (order: Order, sectorId: string): SectorState => {
  let qty = 0;
  switch (sectorId) {
    // Tecelagem e Felpo Cru partilham o mesmo campo de quantidade (felpoCruQty).
    case 'tecelagem': qty = order.felpoCruQty; break;
    case 'felpo_cru': qty = order.felpoCruQty; break;
    case 'tinturaria': qty = order.tinturariaQty; break;
    case 'confeccao': qty = order.confRoupoesQty + order.confFelposQty; break;
    case 'embalagem': qty = order.embAcabQty; break;
    case 'expedicao': qty = order.stockCxQty; break;
  }

  if (order.qtyRequested > 0 && qty >= order.qtyRequested) return SectorState.COMPLETED;
  if (qty > 0) return SectorState.IN_PROGRESS;
  return SectorState.NOT_STARTED;
};

// Helper para número da semana ISO (1-53)
export const getISOWeek = (d: Date | string | null | undefined): number | null => {
  if (!d) return null;
  const parsed = d instanceof Date ? d : new Date(d);
  if (isNaN(parsed.getTime())) return null;
  const utc = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

// Helper para obter o início e fim da semana
export const getWeekRange = (date: Date) => {
    const current = new Date(date);
    // Ajustar para o início do dia para evitar problemas de hora
    current.setHours(0, 0, 0, 0);
    
    // Obter o dia da semana (0 = Domingo, 1 = Segunda, ...)
    const day = current.getDay();
    
    // Calcular a diferença para chegar a Segunda-feira (considerando Domingo como dia 0, queremos que a semana comece na Segunda anterior)
    // Se for Domingo (0), diff é -6. Se for Segunda (1), diff é 0.
    const diff = current.getDate() - day + (day === 0 ? -6 : 1);
    
    const startOfWeek = new Date(current.setDate(diff));
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59, 999);

    return { start: startOfWeek, end: endOfWeek };
};

export const calculateKPIs = (orders: Order[]): DashboardKPIs => {
  // Ignorar encomendas arquivadas (inclusive todas as linhas do mesmo documento)
  const nonArchivedOrders = filterOutArchivedOrders(orders);
  const now = new Date();
  const { start: weekStart, end: weekEnd } = getWeekRange(now);

  // 1. Encomendas Ativas (Contagem por Documento Único)
  // Considera ativas as que não estão arquivadas nem totalmente concluídas/faturadas (qtyOpen > 0)
  const activeOrders = nonArchivedOrders.filter(o => o.qtyOpen > 0);
  const uniqueActiveDocs = new Set(activeOrders.map(o => o.docNr));

  // 2. Atrasadas (Qualquer sector, apenas não arquivadas)
  const late = nonArchivedOrders.filter(o => getOrderState(o) === OrderState.LATE);
  const uniqueLateDocs = new Set(late.map(o => o.docNr));

  // 3. Entregas da Semana (Baseado na Data de Expedição)
  // Considera encomendas não arquivadas com data prevista de expedição dentro da semana corrente
  const ordersThisWeek = nonArchivedOrders.filter(o => {
    const dateToCheck = o.armExpDate; 
    return dateToCheck && dateToCheck >= weekStart && dateToCheck <= weekEnd;
  });
  
  const uniqueOrdersThisWeek = new Set(ordersThisWeek.map(o => o.docNr));
  const deliveriesThisWeek = uniqueOrdersThisWeek.size;

  // 4. Taxa de Conclusão Semanal (Sector Stock/Expedição)
  // (Encomendas desta semana que estão Concluídas na expedição) / (Total de encomendas desta semana)
  const completedThisWeek = ordersThisWeek.filter(o => {
      const state = getOrderState(o);
      return state === OrderState.COMPLETED || getSectorState(o, 'expedicao') === SectorState.COMPLETED;
  });
  
  const uniqueCompletedThisWeek = new Set(completedThisWeek.map(o => o.docNr));

  const fulfillmentRateWeek = deliveriesThisWeek > 0 ? (uniqueCompletedThisWeek.size / deliveriesThisWeek) * 100 : 0;

  return {
    totalActiveDocs: uniqueActiveDocs.size,
    totalLate: late.length,
    totalLateDocs: uniqueLateDocs.size,
    deliveriesThisWeek: deliveriesThisWeek,
    fulfillmentRateWeek: fulfillmentRateWeek,
    totalInProduction: activeOrders.length,
    billedVsOpen: { 
      billed: nonArchivedOrders.reduce((acc, o) => acc + o.qtyBilled, 0), 
      open: nonArchivedOrders.reduce((acc, o) => acc + o.qtyOpen, 0) 
    }
  };
};

// --- IMPORTAÇÃO DE EXCEL (.xlsx) ---
//
// Suporta dois formatos de forma automática:
//
// FORMATO ERP (cabeçalhos em português, ex: "Nr.Documento", "Data Pedida"):
//   Leitura por LETRA DE COLUNA DIRECTA — sem depender de ordenação de Object.keys().
//   O ficheiro ERP tem 35 colunas (A a AI):
//
//   A=clientCode(Série)  B=docNr        C=clientName    D=issueDate      E=requestedDate
//   F=itemNr             G=po           H=articleCode   I=reference      J=colorCode
//   K=colorDesc          L=comercial    M=family        N=sizeDesc       O=ean
//   P=qtyRequested       Q=dataTec      R=felpoCruQty   S=felpoCruDate   T=tinturariaQty
//   U=tinturariaDate     V=confRoupoesQty W=confFelposQty X=confDate     Y=embAcabQty
//   Z=armExpDate         AA=stockCxQty  AB=dataEnt      AC=dataEspecial  AD=dataPrinter
//   AE=dataDebuxo        AF=dataAmostras AG=dataBordados AH=qtyBilled    AI=qtyOpen
//
// FORMATO APP (cabeçalhos = nomes internos, ex: "docNr", "qtyRequested"):
//   Detetado pela presença de "docNr" E/OU "qtyBilled" como valores de cabeçalho.
//   Leitura por NOME DE CAMPO via mapa invertido cabeçalho→letra.
//
export const parseExcelFile = async (file: File): Promise<{ orders: Order[], headers: Record<string, string>, isAppExport?: boolean }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        // Preferir folha 'Dados_BD' se existir (exportação app), senão usar a primeira
        const sheetName = workbook.SheetNames.includes('Dados_BD')
            ? 'Dados_BD'
            : workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];

        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 'A' });
        if (jsonData.length === 0) return resolve({ orders: [], headers: {} });

        // Linha 1 = cabeçalhos
        const headerRow = jsonData.shift() as Record<string, any>;
        const extractedHeaders: Record<string, string> = {};
        Object.entries(headerRow).forEach(([k, v]) => {
            extractedHeaders[k] = String(v ?? '');
        });

        // Deteção de formato: o export da app usa nomes internos como cabeçalhos.
        // "docNr" e "qtyBilled" nunca aparecem como cabeçalhos ERP.
        const headerValues = Object.values(extractedHeaders).map(v => v.trim());
        const isAppExport = headerValues.includes('docNr') || headerValues.includes('qtyBilled');

        // Para formato app: construir mapa fieldName → colLetter a partir dos cabeçalhos
        const fieldToCol: Record<string, string> = {};
        if (isAppExport) {
            Object.entries(extractedHeaders).forEach(([letter, name]) => {
                const trimmed = name.trim();
                if (trimmed) {
                    fieldToCol[trimmed] = letter;
                    fieldToCol[trimmed.toLowerCase()] = letter;
                }
            });
        }

        // Deteção de colunas de arquivo opcionais e colunas "Data Pedida " / "Data Ent." em formatos ERP
        let erpArchivedCol: string | undefined;
        let erpArchivedAtCol: string | undefined;
        let erpArchivedByCol: string | undefined;
        let erpDataPedidaCol = 'E';
        let erpDataEntCol = 'AB';

        Object.entries(extractedHeaders).forEach(([letter, name]) => {
            const n = name.replace(/\s+/g, ' ').trim().toLowerCase();
            if (n === 'arquivado' || n === 'isarchived' || n === 'is_archived' || n === 'estado arquivado') erpArchivedCol = letter;
            if (n === 'data arquivo' || n === 'archivedat' || n === 'archived_at' || n === 'data_arquivo') erpArchivedAtCol = letter;
            if (n === 'arquivado por' || n === 'archivedby' || n === 'archived_by' || n === 'arquivado_por') erpArchivedByCol = letter;
            if (!isAppExport && (n === 'data pedida' || n === 'data pedida.')) erpDataPedidaCol = letter;
            if (!isAppExport && (n === 'data ent.' || n === 'data ent')) erpDataEntCol = letter;
        });

        // get() para formato app: lookup por nome
        // get() para formato ERP: acesso directo à letra de coluna
        const getApp = (row: any, fieldName: string): any => {
            const col = fieldToCol[fieldName] || fieldToCol[fieldName.toLowerCase()];
            return col !== undefined ? row[col] : undefined;
        };

        const parseJsonField = (val: any, fallback: any = {}) => {
            if (!val) return fallback;
            if (typeof val === 'object' && !Array.isArray(val)) return val;
            try { return JSON.parse(String(val)); } catch { return fallback; }
        };

        const parseBool = (val: any): boolean =>
            val === 1 || val === true || val === '1' || String(val).toLowerCase() === 'true' || String(val).toLowerCase() === 'sim';

        const mappedOrders: Order[] = [];

        for (let i = 0; i < jsonData.length; i++) {
            const row: any = jsonData[i];

            // Obter docNr consoante o formato
            const rawDocNr = isAppExport ? getApp(row, 'docNr') : row['B'];
            if (!rawDocNr || String(rawDocNr).toLowerCase().includes('nr.doc') || String(rawDocNr).trim() === '') continue;

            const docNr  = String(rawDocNr).trim();

            let order: Order;

            if (isAppExport) {
                // --- FORMATO APP: leitura por nome de campo ---
                const itemNr = parseNumber(getApp(row, 'itemNr'));
                const rawReqDate = parseExcelDate(getApp(row, 'requestedDate'));
                const origReqDate = parseExcelDate(getApp(row, 'originalRequestedDate')) || rawReqDate;
                const genPredDate = parseExcelDate(getApp(row, 'generalPredictedDate')) || (parseJsonField(getApp(row, 'sectorPredictedDates'), {})?.['planeamento'] ? parseExcelDate(parseJsonField(getApp(row, 'sectorPredictedDates'), {})['planeamento']) : null);
                const effectiveReqDate = genPredDate || rawReqDate;
                const genClass = String(getApp(row, 'generalClassification') ?? '').trim() || (parseJsonField(getApp(row, 'sectorStopReasons'), {})?.['planeamento'] || undefined);
                const genObs = String(getApp(row, 'generalObservation') ?? '').trim() || (parseJsonField(getApp(row, 'sectorObservations'), {})?.['planeamento'] || undefined);

                order = {
                    _raw: row,
                    id:            String(getApp(row, 'id') || '').trim() || `${docNr}-${itemNr}`,
                    docSeries:     String(getApp(row, 'docSeries')     ?? '').trim(),
                    docNr,
                    clientCode:    String(getApp(row, 'clientCode')    ?? '').trim(),
                    clientName:    String(getApp(row, 'clientName')    ?? '').trim(),
                    comercial:     String(getApp(row, 'comercial')     ?? '').trim(),
                    issueDate:     parseExcelDate(getApp(row, 'issueDate')),
                    requestedDate: effectiveReqDate,
                    deliveryWeek:  effectiveReqDate ? getISOWeek(effectiveReqDate) : (parseNumber(getApp(row, 'deliveryWeek')) || null),
                    itemNr,
                    po:            String(getApp(row, 'po')            ?? '').trim(),
                    articleCode:   String(getApp(row, 'articleCode')   ?? '').trim(),
                    reference:     String(getApp(row, 'reference')     ?? '').trim(),
                    colorCode:     String(getApp(row, 'colorCode')     ?? '').trim(),
                    colorDesc:     String(getApp(row, 'colorDesc')     ?? '').trim(),
                    size:          '',
                    family:        String(getApp(row, 'family')        ?? '').trim(),
                    sizeDesc:      String(getApp(row, 'sizeDesc')      ?? '').trim(),
                    ean:           String(getApp(row, 'ean')           ?? '').trim(),
                    qtyRequested:  parseNumber(getApp(row, 'qtyRequested')),
                    dataTec:       parseExcelDate(getApp(row, 'dataTec')),
                    felpoCruQty:   parseNumber(getApp(row, 'felpoCruQty')),
                    felpoCruDate:  parseExcelDate(getApp(row, 'felpoCruDate')),
                    tinturariaQty: parseNumber(getApp(row, 'tinturariaQty')),
                    tinturariaDate:parseExcelDate(getApp(row, 'tinturariaDate')),
                    confRoupoesQty:parseNumber(getApp(row, 'confRoupoesQty')),
                    confFelposQty: parseNumber(getApp(row, 'confFelposQty')),
                    confDate:      parseExcelDate(getApp(row, 'confDate')),
                    embAcabQty:    parseNumber(getApp(row, 'embAcabQty')),
                    armExpDate:    parseExcelDate(getApp(row, 'armExpDate')),
                    stockCxQty:    parseNumber(getApp(row, 'stockCxQty')),
                    dataEnt:       parseExcelDate(getApp(row, 'dataEnt')),
                    qtyBilled:     parseNumber(getApp(row, 'qtyBilled')),
                    qtyOpen:       parseNumber(getApp(row, 'qtyOpen')),
                    dataEspecial:  parseExcelDate(getApp(row, 'dataEspecial')),
                    dataPrinter:   parseExcelDate(getApp(row, 'dataPrinter')),
                    dataDebuxo:    parseExcelDate(getApp(row, 'dataDebuxo')),
                    dataAmostras:  parseExcelDate(getApp(row, 'dataAmostras')),
                    dataBordados:  parseExcelDate(getApp(row, 'dataBordados')),
                    priority:      parseNumber(getApp(row, 'priority')) || 0,
                    isManual:      parseBool(getApp(row, 'isManual')),
                    sectorObservations:  parseJsonField(getApp(row, 'sectorObservations'), {}),
                    sectorPredictedDates: (() => {
                        const raw = parseJsonField(getApp(row, 'sectorPredictedDates'), {});
                        const result: Record<string, Date | null> = {};
                        Object.entries(raw).forEach(([k, v]) => { result[k] = v ? new Date(v as string) : null; });
                        return result;
                    })(),
                    sectorPredictedDatesPending: (() => {
                        const raw = parseJsonField(getApp(row, 'sectorPredictedDatesPending'), {});
                        const result: Record<string, boolean> = {};
                        Object.entries(raw).forEach(([k, v]) => { result[k] = Boolean(v); });
                        return result;
                    })(),
                    sectorStopReasons:  parseJsonField(getApp(row, 'sectorStopReasons'), {}),
                    isArchived:  (() => {
                        const raw = getApp(row, 'isArchived') ?? getApp(row, 'is_archived') ?? getApp(row, 'arquivado') ?? getApp(row, 'Arquivado');
                        return parseBool(raw);
                    })(),
                    archivedAt:  parseExcelDate(getApp(row, 'archivedAt') ?? getApp(row, 'archived_at') ?? getApp(row, 'dataArquivo') ?? getApp(row, 'Data Arquivo')),
                    archivedBy:  String(getApp(row, 'archivedBy') ?? getApp(row, 'archived_by') ?? getApp(row, 'arquivadoPor') ?? getApp(row, 'Arquivado Por') ?? '').trim() || undefined,
                    awaitingArchiveFromErp: parseBool(getApp(row, 'awaitingArchiveFromErp') ?? getApp(row, 'awaiting_archive_from_erp')),
                    generalClassification: genClass,
                    generalPredictedDate: genPredDate,
                    generalObservation: genObs,
                    originalRequestedDate: origReqDate,
                };
            } else {
                // --- FORMATO ERP: acesso DIRECTO por letra de coluna ---
                // Cada campo usa explicitamente a letra da coluna real do ficheiro ERP.
                // Sem arrays, sem índices calculados — impossível ter off-by-one.
                const itemNr = parseNumber(row['F']);
                const rawArchived = erpArchivedCol ? row[erpArchivedCol] : undefined;
                const isArchived = parseBool(rawArchived);
                const archivedAt = erpArchivedAtCol ? parseExcelDate(row[erpArchivedAtCol]) : (isArchived ? new Date() : null);
                const archivedBy = erpArchivedByCol ? String(row[erpArchivedByCol] ?? '').trim() || undefined : undefined;

                const erpDataPedida = parseExcelDate(row[erpDataPedidaCol]);
                const erpDataEnt = parseExcelDate(row[erpDataEntCol]);

                order = {
                    _raw: row,
                    id:            `${docNr}-${itemNr}`,
                    docSeries:     String(row['A']  ?? '').trim(),  // A  Série do documento
                    docNr,
                    clientCode:    '',                               // Não existe no ERP
                    clientName:    String(row['C']  ?? '').trim(),  // C  Cliente
                    comercial:     String(row['L']  ?? '').trim(),  // Comercial
                    issueDate:     parseExcelDate(row['D']),         // Data Emissão
                    requestedDate: erpDataPedida,                    // Data Entrega = coluna "Data Pedida "
                    deliveryWeek:  erpDataPedida ? getISOWeek(erpDataPedida) : null, // Semana de entrega calculada por "Data Pedida "
                    itemNr,                                           // F  Item
                    po:            String(row['G']  ?? '').trim(),  // PO
                    articleCode:   String(row['H']  ?? '').trim(),  // Cod.Artigo
                    reference:     String(row['I']  ?? '').trim(),  // Referencia
                    colorCode:     String(row['J']  ?? '').trim(),  // Cor
                    colorDesc:     String(row['K']  ?? '').trim(),  // Descricao (cor)
                    size:          '',
                    family:        String(row['M']  ?? '').trim(),  // Familia
                    sizeDesc:      String(row['N']  ?? '').trim(),  // Descricao (tamanho)
                    ean:           String(row['O']  ?? '').trim(),  // EAN
                    qtyRequested:  parseNumber(row['P']),            // Qtd Pedida
                    dataTec:       parseExcelDate(row['Q']),         // Data Tec.
                    felpoCruQty:   parseNumber(row['R']),            // Felpo Cru
                    felpoCruDate:  parseExcelDate(row['S']),         // Data F.Cru
                    tinturariaQty: parseNumber(row['T']),            // Tinturaria
                    tinturariaDate:parseExcelDate(row['U']),         // Data Tint.
                    confRoupoesQty:parseNumber(row['V']),            // Confeccao Roupoes
                    confFelposQty: parseNumber(row['W']),            // Confeccao Felpos
                    confDate:      parseExcelDate(row['X']),         // Data Conf.
                    embAcabQty:    parseNumber(row['Y']),            // Emb./Acab.
                    armExpDate:    parseExcelDate(row['Z']),         // Data Arm. Exp.
                    stockCxQty:    parseNumber(row['AA']),           // Stock Cx.
                    dataEnt:       erpDataEnt,                       // Data Ent.
                    dataEspecial:  parseExcelDate(row['AC']),        // Data Especial.
                    dataPrinter:   parseExcelDate(row['AD']),        // Data Printer.
                    dataDebuxo:    parseExcelDate(row['AE']),        // Data Debuxo.
                    dataAmostras:  parseExcelDate(row['AF']),        // Data Amostras.
                    dataBordados:  parseExcelDate(row['AG']),        // Data Bordados.
                    qtyBilled:     parseNumber(row['AH']),           // Facturada
                    qtyOpen:       parseNumber(row['AI']),           // Em Aberto
                    // Campos exclusivos da app — inicializar com padrões ou detetados
                    priority:               0,
                    isManual:               false,
                    sectorObservations:     {},
                    sectorPredictedDates:   {},
                    sectorPredictedDatesPending: {},
                    sectorStopReasons:      {},
                    isArchived,
                    archivedAt,
                    archivedBy,
                    generalClassification:  undefined,
                    generalPredictedDate:   null,
                    generalObservation:     undefined,
                    originalRequestedDate:  erpDataPedida,
                };
            }

            mappedOrders.push(order);
        }
        resolve({ orders: mappedOrders, headers: extractedHeaders, isAppExport });
      } catch (err) {
          console.error("Erro no processamento Excel:", err);
          reject(new Error("Erro ao processar ficheiro Excel."));
      }
    };
    reader.onerror = () => reject(new Error("Erro ao ler ficheiro."));
    reader.readAsArrayBuffer(file);
  });
};

// --- IMPORTAÇÃO DE SQLITE ---
export const parseSQLiteFile = async (file: File): Promise<{ orders: Order[], headers: Record<string, string> }> => {
  const SQL = await getSql();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const Uints = new Uint8Array(e.target?.result as ArrayBuffer);
        const db = new SQL.Database(Uints);
        
        let headers: Record<string, string> = {};
        try {
            const headerStmt = db.prepare("SELECT key, value FROM headers");
            while(headerStmt.step()) {
                const row = headerStmt.getAsObject();
                headers[row.key as string] = row.value as string;
            }
            headerStmt.free();
        } catch (e) { console.warn("Tabela headers não encontrada."); }

        const result = db.exec("SELECT * FROM orders");
        if (result.length === 0) {
            resolve({ orders: [], headers });
            return;
        }

        const columns = result[0].columns;
        const values = result[0].values;
        
        const orders: Order[] = values.map((row: any[]) => {
            const obj: any = {};
            columns.forEach((col, i) => obj[col] = row[i]);

            // Hidratar todos os campos de data (timestamps INTEGER → Date)
            const DATE_FIELDS = [
                'issueDate', 'requestedDate', 'dataTec', 'felpoCruDate', 'tinturariaDate',
                'confDate', 'armExpDate', 'dataEnt', 'dataEspecial', 'dataPrinter',
                'dataDebuxo', 'dataAmostras', 'dataBordados', 'archivedAt',
                'generalPredictedDate', 'originalRequestedDate',
            ];
            DATE_FIELDS.forEach(field => {
                if (obj[field]) obj[field] = new Date(obj[field]);
                else obj[field] = null;
            });

            // Hidratar campos JSON
            ['sectorObservations', 'sectorStopReasons'].forEach(field => {
                if (obj[field]) {
                    try { obj[field] = JSON.parse(obj[field]); } catch { obj[field] = {}; }
                } else { obj[field] = {}; }
            });
            if (obj.sectorPredictedDates) {
                try {
                    const parsed = JSON.parse(obj.sectorPredictedDates);
                    Object.keys(parsed).forEach(k => {
                        if (parsed[k]) parsed[k] = new Date(parsed[k]);
                    });
                    obj.sectorPredictedDates = parsed;
                } catch { obj.sectorPredictedDates = {}; }
            } else { obj.sectorPredictedDates = {}; }

            if (obj.sectorPredictedDatesPending) {
                try { obj.sectorPredictedDatesPending = JSON.parse(obj.sectorPredictedDatesPending); }
                catch { obj.sectorPredictedDatesPending = {}; }
            } else { obj.sectorPredictedDatesPending = {}; }

            // Normalizar campos boolean e alias snake_case / camelCase
            if (obj.is_archived !== undefined && obj.isArchived === undefined) {
                obj.isArchived = obj.is_archived;
            }
            if (!obj.archivedAt && obj.archived_at) {
                obj.archivedAt = new Date(obj.archived_at);
            }
            if (!obj.archivedBy && obj.archived_by) {
                obj.archivedBy = obj.archived_by;
            }

            obj.isManual   = obj.isManual  === 1 || obj.isManual  === true || obj.isManual  === '1' || String(obj.isManual).toLowerCase() === 'sim';
            obj.isArchived = obj.isArchived === 1 || obj.isArchived === true || obj.isArchived === '1' || String(obj.isArchived).toLowerCase() === 'sim' || String(obj.isArchived).toLowerCase() === 'true';
            const rawAwaitingErp = obj.awaitingArchiveFromErp ?? obj.awaiting_archive_from_erp;
            obj.awaitingArchiveFromErp = rawAwaitingErp === 1 || rawAwaitingErp === true || rawAwaitingErp === '1' || String(rawAwaitingErp).toLowerCase() === 'sim' || String(rawAwaitingErp).toLowerCase() === 'true';

            // Valores por omissão para campos que possam estar ausentes em ficheiros antigos
            if (!obj.priority)   obj.priority  = 0;
            if (!obj.comercial)  obj.comercial  = '';
            if (obj.size === undefined)      obj.size      = '';
            if (obj.docSeries === undefined) obj.docSeries = '';
            if (obj.clientCode === undefined) obj.clientCode = '';
            if (!obj.generalClassification && obj.sectorStopReasons?.['planeamento']) {
                obj.generalClassification = obj.sectorStopReasons['planeamento'];
            }
            if (!obj.generalObservation && obj.sectorObservations?.['planeamento']) {
                obj.generalObservation = obj.sectorObservations['planeamento'];
            }
            const baseDeliveryDate = obj.originalRequestedDate || obj.requestedDate || null;
            if (obj.generalPredictedDate || obj.sectorPredictedDates?.['planeamento']) {
                const genPred = obj.generalPredictedDate || obj.sectorPredictedDates['planeamento'];
                obj.generalPredictedDate = genPred;
                obj.originalRequestedDate = obj.originalRequestedDate || baseDeliveryDate;
                // A data alterada pelo utilizador sobrepõe-se à data de entrega prevista
                obj.requestedDate = genPred;
                obj.deliveryWeek = getISOWeek(genPred);
            } else {
                obj.requestedDate = baseDeliveryDate;
                obj.originalRequestedDate = obj.originalRequestedDate || baseDeliveryDate;
                obj.deliveryWeek = baseDeliveryDate ? getISOWeek(baseDeliveryDate) : null;
            }

            return obj as Order;
        });
        
        db.close();
        resolve({ orders, headers });
      } catch (err) { reject(err); }
    };
    reader.readAsArrayBuffer(file);
  });
};

// --- EXPORTAÇÃO PARA SQLITE ---
export const exportOrdersToSQLite = async (orders: Order[], headers: Record<string, string>, directoryHandle?: any, customFileName?: string) => {
  const SQL = await getSql();
  const db = new SQL.Database();

  db.run("CREATE TABLE headers (key TEXT, value TEXT)");
  Object.entries(headers).forEach(([k, v]) => db.run("INSERT INTO headers VALUES (?, ?)", [k, v]));

  // Schema idêntico à estrutura da app (nomes internos = nomes das colunas SQLite)
  db.run(`
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      docSeries TEXT,
      clientCode TEXT, docNr TEXT, clientName TEXT, issueDate INTEGER,
      requestedDate INTEGER, deliveryWeek INTEGER, itemNr INTEGER, po TEXT,
      articleCode TEXT, reference TEXT, colorCode TEXT, colorDesc TEXT,
      comercial TEXT, family TEXT, sizeDesc TEXT, ean TEXT,
      qtyRequested REAL, dataTec INTEGER,
      felpoCruQty REAL, felpoCruDate INTEGER,
      tinturariaQty REAL, tinturariaDate INTEGER,
      confRoupoesQty REAL, confFelposQty REAL, confDate INTEGER,
      embAcabQty REAL, armExpDate INTEGER, stockCxQty REAL,
      dataEnt INTEGER, dataEspecial INTEGER, dataPrinter INTEGER,
      dataDebuxo INTEGER, dataAmostras INTEGER, dataBordados INTEGER,
      qtyBilled REAL, qtyOpen REAL,
      priority INTEGER, isManual INTEGER,
      sectorObservations TEXT, sectorPredictedDates TEXT, sectorStopReasons TEXT,
      isArchived INTEGER, archivedAt INTEGER, archivedBy TEXT,
      size TEXT,
      generalClassification TEXT, generalPredictedDate INTEGER, generalObservation TEXT, originalRequestedDate INTEGER,
      awaitingArchiveFromErp INTEGER
    )
  `);

  db.run("BEGIN TRANSACTION");
  const stmt = db.prepare(`
    INSERT INTO orders VALUES (
      ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
    )
  `);

  orders.forEach(o => {
      const ts = (d: Date | null | undefined) => (d && !isNaN(d.getTime())) ? d.getTime() : null;
      stmt.run([
        o.id,
        o.docSeries || '',
        o.clientCode, o.docNr, o.clientName,
        ts(o.issueDate), ts(o.requestedDate),
        getISOWeek(o.requestedDate) ?? o.deliveryWeek ?? null,
        o.itemNr, o.po,
        o.articleCode, o.reference, o.colorCode, o.colorDesc,
        o.comercial, o.family, o.sizeDesc, o.ean,
        o.qtyRequested, ts(o.dataTec),
        o.felpoCruQty, ts(o.felpoCruDate),
        o.tinturariaQty, ts(o.tinturariaDate),
        o.confRoupoesQty, o.confFelposQty, ts(o.confDate),
        o.embAcabQty, ts(o.armExpDate), o.stockCxQty,
        ts(o.dataEnt), ts(o.dataEspecial), ts(o.dataPrinter),
        ts(o.dataDebuxo), ts(o.dataAmostras), ts(o.dataBordados),
        o.qtyBilled, o.qtyOpen,
        o.priority || 0,
        o.isManual ? 1 : 0,
        JSON.stringify(o.sectorObservations  || {}),
        JSON.stringify(o.sectorPredictedDates || {}),
        JSON.stringify(o.sectorStopReasons   || {}),
        o.isArchived ? 1 : 0,
        ts(o.archivedAt),
        o.archivedBy || null,
        o.size || '',
        o.generalClassification || o.sectorStopReasons?.['planeamento'] || null,
        ts(o.generalPredictedDate || o.sectorPredictedDates?.['planeamento']),
        o.generalObservation || o.sectorObservations?.['planeamento'] || null,
        ts(o.originalRequestedDate || o.requestedDate),
        o.awaitingArchiveFromErp ? 1 : 0,
      ]);
  });

  stmt.free();
  db.run("COMMIT");

  const data = db.export();
  const now = new Date();
  const dateStr = `${String(now.getDate()).padStart(2,'0')}-${String(now.getMonth()+1).padStart(2,'0')}-${now.getFullYear()}`;
  const fileName = customFileName || `Prod_Lasa_DB_${dateStr}.sqlite`;

  if (directoryHandle) {
    try {
      const hasPermission = await verifyPermission(directoryHandle, true);
      if (hasPermission) {
        const fileHandle = await directoryHandle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(data);
        await writable.close();
        return;
      }
    } catch (e) {
      console.error("Erro ao gravar na pasta configurada, usando fallback.", e);
    }
  }

  const blob = new Blob([data], { type: 'application/x-sqlite3' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// --- EXPORTAÇÃO PARA EXCEL ---
//
// Ficheiro único com UMA só folha ("Dados_BD"), completamente reimportável pela app.
//
// Estrutura das colunas (igual ao ERP + campos exclusivos da app a seguir):
//   A=clientCode   B=docNr        C=clientName    D=issueDate      E=requestedDate
//   F=itemNr       G=po           H=articleCode   I=reference      J=colorCode
//   K=colorDesc    L=comercial    M=family        N=sizeDesc       O=ean
//   P=qtyRequested Q=dataTec      R=felpoCruQty   S=felpoCruDate   T=tinturariaQty
//   U=tinturariaDate V=confRoupoesQty W=confFelposQty X=confDate   Y=embAcabQty
//   Z=armExpDate   AA=stockCxQty  AB=dataEnt      AC=dataEspecial  AD=dataPrinter
//   AE=dataDebuxo  AF=dataAmostras AG=dataBordados AH=qtyBilled   AI=qtyOpen
//   -- campos app --
//   AJ=id  AK=docSeries  AL=priority  AM=isManual  AN=sectorObservations  AO=sectorPredictedDates
//   AP=sectorPredictedDatesPending  AQ=sectorStopReasons
//   AR=isArchived  AS=archivedAt  AT=archivedBy
//
// A 1ª linha contém os nomes internos dos campos (ex: "docNr", "qtyBilled").
// Na reimportação, a presença de "docNr" como valor de cabeçalho identifica
// este formato e activa a leitura por nome em vez de leitura posicional (ERP).
//
export const exportOrdersToExcel = async (
    orders: Order[],
    headers: Record<string, string> = {},
    customFileName?: string,
    saveTarget?: ExcelSaveTarget
): Promise<boolean> => {
    if (orders.length === 0) return false;

    // Converte Date → string DD/MM/AAAA; null/inválido → '' (parseExcelDate trata '' como null)
    const ts = (d: Date | null | undefined): string => {
        if (!d || isNaN(d.getTime())) return '';
        return formatDate(d);
    };

    // Serializa JSON de forma segura; null/undefined → '{}'
    const j = (v: any): string => JSON.stringify(v || {});

    const buildRow = (o: Order) => ({
        // === Campos ERP (A–AI) — mesma ordem do ficheiro ERP ===
        'clientCode':                   o.clientCode,           // A  Série
        'docNr':                        o.docNr,                // B  Nr.Documento
        'clientName':                   o.clientName,           // C  Cliente
        'issueDate':                    ts(o.issueDate),        // D  Data Emissão
        'requestedDate':                ts(o.requestedDate),    // E  Data Pedida
        'deliveryWeek':                 getISOWeek(o.requestedDate) ?? o.deliveryWeek ?? '',
        'itemNr':                       o.itemNr,               // F  Item
        'po':                           o.po,                   // G  PO
        'articleCode':                  o.articleCode,          // H  Cod.Artigo
        'reference':                    o.reference,            // I  Referencia
        'colorCode':                    o.colorCode,            // J  Cor
        'colorDesc':                    o.colorDesc,            // K  Descricao (cor)
        'comercial':                    o.comercial,            // L  Comercial
        'family':                       o.family,               // M  Familia
        'sizeDesc':                     o.sizeDesc,             // N  Descricao (tamanho)
        'ean':                          o.ean,                  // O  EAN
        'qtyRequested':                 o.qtyRequested,         // P  Qtd Pedida
        'dataTec':                      ts(o.dataTec),          // Q  Data Tec.
        'felpoCruQty':                  o.felpoCruQty,          // R  Felpo Cru
        'felpoCruDate':                 ts(o.felpoCruDate),     // S  Data F.Cru
        'tinturariaQty':                o.tinturariaQty,        // T  Tinturaria
        'tinturariaDate':               ts(o.tinturariaDate),   // U  Data Tint.
        'confRoupoesQty':               o.confRoupoesQty,       // V  Confeccao Roupoes
        'confFelposQty':                o.confFelposQty,        // W  Confeccao Felpos
        'confDate':                     ts(o.confDate),         // X  Data Conf.
        'embAcabQty':                   o.embAcabQty,           // Y  Emb./Acab.
        'armExpDate':                   ts(o.armExpDate),       // Z  Data Arm. Exp.
        'stockCxQty':                   o.stockCxQty,           // AA Stock Cx.
        'dataEnt':                      ts(o.dataEnt),          // AB Data Ent.
        'dataEspecial':                 ts(o.dataEspecial),     // AC Data Especial.
        'dataPrinter':                  ts(o.dataPrinter),      // AD Data Printer.
        'dataDebuxo':                   ts(o.dataDebuxo),       // AE Data Debuxo.
        'dataAmostras':                 ts(o.dataAmostras),     // AF Data Amostras.
        'dataBordados':                 ts(o.dataBordados),     // AG Data Bordados.
        'qtyBilled':                    o.qtyBilled,            // AH Facturada
        'qtyOpen':                      o.qtyOpen,              // AI Em Aberto
        // === Campos exclusivos da app (AJ–AT) ===
        'id':                           o.id,                                   // AJ
        'docSeries':                    o.docSeries || '',                      // AK  Série do documento
        'priority':                     o.priority || 0,                        // AK
        'isManual':                     o.isManual ? 1 : 0,                     // AL
        'sectorObservations':           j(o.sectorObservations),                // AM
        'sectorPredictedDates':         j(o.sectorPredictedDates),              // AN
        'sectorPredictedDatesPending':  j(o.sectorPredictedDatesPending),       // AO
        'sectorStopReasons':            j(o.sectorStopReasons),                 // AP
        'isArchived':                   o.isArchived ? 1 : 0,                   // AQ
        'archivedAt':                   ts(o.archivedAt),                       // AR
        'archivedBy':                   o.archivedBy || '',                     // AS
        'awaitingArchiveFromErp':       o.awaitingArchiveFromErp ? 1 : 0,       // AT
        'generalClassification':        o.generalClassification || o.sectorStopReasons?.['planeamento'] || '',
        'generalPredictedDate':         ts(o.generalPredictedDate || o.sectorPredictedDates?.['planeamento']),
        'generalObservation':           o.generalObservation || o.sectorObservations?.['planeamento'] || '',
        'originalRequestedDate':        ts(o.originalRequestedDate || o.requestedDate),
    });

    const sheetData = orders.map(buildRow);

    const workbook = createStyledWorkbook();
    const ws = createStyledWorksheetFromJson(sheetData, { maxColWidth: 48 });
    appendStyledSheet(workbook, ws, 'Dados_BD');

    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2,'0')}-${String(now.getMonth()+1).padStart(2,'0')}-${now.getFullYear()}`;
    const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');
    const fileName = customFileName || `Prod_Lasa_Export - ${dateStr} - ${timeStr}.xlsx`;
    return await writeStyledWorkbookFile(workbook, fileName, saveTarget);
};

// --- DEFINIÇÃO GLOBAL DE TODAS AS COLUNAS DISPONÍVEIS PARA EXPORTAÇÃO ---
export interface ExportColumnDef {
  key: string;        // chave interna
  label: string;      // nome legível para o utilizador
  group: string;      // grupo para organização visual
}

export const ALL_EXPORT_COLUMNS: ExportColumnDef[] = [
  // Identificação
  { key: 'docSeries',      label: 'Série',               group: 'Identificação' },
  { key: 'docNr',          label: 'Nr. Documento',       group: 'Identificação' },
  { key: 'itemNr',         label: 'Item',                group: 'Identificação' },
  { key: 'id',             label: 'ID Interno',          group: 'Identificação' },
  // Cliente
  { key: 'clientName',    label: 'Cliente',              group: 'Cliente' },
  { key: 'clientCode',    label: 'Cód. Cliente',         group: 'Cliente' },
  { key: 'comercial',     label: 'Comercial',            group: 'Cliente' },
  { key: 'po',            label: 'PO',                   group: 'Cliente' },
  // Artigo
  { key: 'articleCode',   label: 'Artigo',               group: 'Artigo' },
  { key: 'reference',     label: 'Referência',           group: 'Artigo' },
  { key: 'colorCode',     label: 'Cód. Cor',             group: 'Artigo' },
  { key: 'colorDesc',     label: 'Cor',                  group: 'Artigo' },
  { key: 'size',          label: 'Tamanho',              group: 'Artigo' },
  { key: 'sizeDesc',      label: 'Desc. Tamanho',        group: 'Artigo' },
  { key: 'family',        label: 'Família',              group: 'Artigo' },
  { key: 'ean',           label: 'EAN',                  group: 'Artigo' },
  // Quantidades
  { key: 'qtyRequested',  label: 'Qtd. Pedida',          group: 'Quantidades' },
  { key: 'qtyBilled',     label: 'Qtd. Faturada',        group: 'Quantidades' },
  { key: 'qtyOpen',       label: 'Qtd. Em Aberto',       group: 'Quantidades' },
  { key: 'felpoCruQty',   label: 'Qtd. Felpo Cru',       group: 'Quantidades' },
  { key: 'tinturariaQty', label: 'Qtd. Tinturaria',      group: 'Quantidades' },
  { key: 'confRoupoesQty',label: 'Qtd. Conf. Roupões',   group: 'Quantidades' },
  { key: 'confFelposQty', label: 'Qtd. Conf. Felpos',    group: 'Quantidades' },
  { key: 'embAcabQty',    label: 'Qtd. Embalagem',       group: 'Quantidades' },
  { key: 'stockCxQty',    label: 'Qtd. Stock Caixa',     group: 'Quantidades' },
  // Datas
  { key: 'issueDate',     label: 'Data Emissão',         group: 'Datas' },
  { key: 'requestedDate', label: 'Data Entrega',         group: 'Datas' },
  { key: 'deliveryWeek',  label: 'Semana de Entrega',    group: 'Datas' },
  { key: 'dataEnt',       label: 'Data Ent.',            group: 'Datas' },
  { key: 'dataTec',       label: 'Data Tecelagem',       group: 'Datas' },
  { key: 'felpoCruDate',  label: 'Data Felpo Cru',       group: 'Datas' },
  { key: 'tinturariaDate',label: 'Data Tinturaria',      group: 'Datas' },
  { key: 'confDate',      label: 'Data Confecção',       group: 'Datas' },
  { key: 'armExpDate',    label: 'Data Prev. Armazém',   group: 'Datas' },
  // Classificação Geral / Planeamento
  { key: 'generalClassification', label: 'Classificação Geral',  group: 'Classificação / Planeamento' },
  { key: 'generalPredictedDate',  label: 'Data Prevista Geral',  group: 'Classificação / Planeamento' },
  { key: 'generalObservation',    label: 'Observação Geral',     group: 'Classificação / Planeamento' },
  { key: 'originalRequestedDate', label: 'Data Pedida Original', group: 'Classificação / Planeamento' },
  // Datas Especiais
  { key: 'dataEspecial',  label: 'Data Especial',        group: 'Datas Especiais' },
  { key: 'dataPrinter',   label: 'Data Printer',         group: 'Datas Especiais' },
  { key: 'dataDebuxo',    label: 'Data Debuxo',          group: 'Datas Especiais' },
  { key: 'dataAmostras',  label: 'Data Amostras',        group: 'Datas Especiais' },
  { key: 'dataBordados',  label: 'Data Bordados',        group: 'Datas Especiais' },
  // Estado / Aplicação
  { key: 'estado',        label: 'Estado',               group: 'Estado / App' },
  { key: 'priority',      label: 'Prioridade',           group: 'Estado / App' },
  { key: 'isManual',      label: 'Conf. Manual',         group: 'Estado / App' },
  { key: 'isArchived',    label: 'Arquivado',            group: 'Estado / App' },
  { key: 'archivedAt',    label: 'Arquivado Em',         group: 'Estado / App' },
  { key: 'archivedBy',    label: 'Arquivado Por',        group: 'Estado / App' },
  // Observações por Sector
  { key: 'obs_tecelagem', label: 'Obs. Tecelagem',       group: 'Observações' },
  { key: 'obs_felpo_cru', label: 'Obs. Felpo Cru',       group: 'Observações' },
  { key: 'obs_tinturaria',label: 'Obs. Tinturaria',      group: 'Observações' },
  { key: 'obs_confeccao', label: 'Obs. Confecção',       group: 'Observações' },
  { key: 'obs_embalagem', label: 'Obs. Embalagem',       group: 'Observações' },
  { key: 'obs_expedicao', label: 'Obs. Expedição',       group: 'Observações' },
  // Datas Previstas por Sector
  { key: 'prev_tecelagem',label: 'Prev. Tecelagem',      group: 'Datas Previstas' },
  { key: 'prev_felpo_cru',label: 'Prev. Felpo Cru',      group: 'Datas Previstas' },
  { key: 'prev_tinturaria',label:'Prev. Tinturaria',     group: 'Datas Previstas' },
  { key: 'prev_confeccao',label: 'Prev. Confecção',      group: 'Datas Previstas' },
  { key: 'prev_embalagem',label: 'Prev. Embalagem',      group: 'Datas Previstas' },
  { key: 'prev_expedicao',label: 'Prev. Expedição',      group: 'Datas Previstas' },
  // Motivos de Paragem por Sector
  { key: 'stop_tecelagem',label: 'Motivo Tecelagem',     group: 'Motivos de Paragem' },
  { key: 'stop_felpo_cru',label: 'Motivo Felpo Cru',     group: 'Motivos de Paragem' },
  { key: 'stop_tinturaria',label:'Motivo Tinturaria',    group: 'Motivos de Paragem' },
  { key: 'stop_confeccao',label: 'Motivo Confecção',     group: 'Motivos de Paragem' },
  { key: 'stop_embalagem',label: 'Motivo Embalagem',     group: 'Motivos de Paragem' },
  { key: 'stop_expedicao',label: 'Motivo Expedição',     group: 'Motivos de Paragem' },
];

export const DEFAULT_SELECTED_COLUMNS: string[] = [
  'docNr', 'itemNr', 'clientName', 'comercial', 'po',
  'reference', 'colorDesc', 'sizeDesc', 'family',
  'qtyRequested', 'qtyOpen', 'requestedDate', 'estado', 'priority',
];

// --- PERSISTÊNCIA DE CONFIGURAÇÃO DE COLUNAS (POR PÁGINA) ---
const EXPORT_COLUMNS_STORAGE_KEY = 'prod_lasa_export_columns_config';

export interface ExportPageOption {
  id: string;
  label: string;
}

export const EXPORT_PAGE_OPTIONS: ExportPageOption[] = [
  { id: 'orders', label: 'Listagem de Encomendas' },
  { id: 'order-position', label: 'Posição de Encomendas' },
  { id: 'sector-tecelagem', label: 'Sector: Tecelagem' },
  { id: 'sector-felpo_cru', label: 'Sector: Felpo Cru' },
  { id: 'sector-tinturaria', label: 'Sector: Tinturaria' },
  { id: 'sector-confeccao', label: 'Sector: Confecção' },
  { id: 'sector-embalagem', label: 'Sector: Embalagem/Acabamento' },
  { id: 'sector-expedicao', label: 'Sector: Stock/Expedição' },
];

const getExportStorageKey = (pageKey?: string) =>
  pageKey ? `${EXPORT_COLUMNS_STORAGE_KEY}_${pageKey}` : EXPORT_COLUMNS_STORAGE_KEY;

const getExportDbKey = (pageKey?: string) =>
  pageKey ? `export_columns_config_${pageKey}` : 'export_columns_config';

const readLocalExportColumns = (storageKey: string): string[] | null => {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export const saveExportColumnsConfig = async (selectedKeys: string[], pageKey?: string) => {
  const storageKey = getExportStorageKey(pageKey);
  const dbKey = getExportDbKey(pageKey);
  try {
    localStorage.setItem(storageKey, JSON.stringify(selectedKeys));
  } catch {}
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('app_state').upsert({
    key: dbKey,
    value: selectedKeys
  });
  if (error) console.error("Error saving export columns config", error);
};

export const loadExportColumnsConfigWithMeta = async (
  pageKey?: string
): Promise<{ keys: string[] | null; isCustom: boolean }> => {
  const storageKey = getExportStorageKey(pageKey);
  const dbKey = getExportDbKey(pageKey);

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('app_state')
        .select('value')
        .eq('key', dbKey)
        .maybeSingle();
      if (!error && data && Array.isArray(data.value)) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(data.value));
        } catch {}
        return { keys: data.value, isCustom: true };
      }
    } catch {}
  }

  const localPageKeys = readLocalExportColumns(storageKey);
  if (localPageKeys) {
    return { keys: localPageKeys, isCustom: true };
  }

  // Fallback para configuração global herdada caso esta página ainda não tenha sido personalizada
  if (pageKey) {
    const legacy = await loadExportColumnsConfigWithMeta(undefined);
    return { keys: legacy.keys, isCustom: false };
  }

  return { keys: null, isCustom: false };
};

export const loadExportColumnsConfig = async (pageKey?: string): Promise<string[] | null> => {
  const { keys } = await loadExportColumnsConfigWithMeta(pageKey);
  return keys;
};

// Helper para obter o valor de uma coluna a partir de uma Order
const getColumnValue = (order: Order, key: string): any => {
  const dateFields = ['issueDate','requestedDate','dataEnt','dataTec','felpoCruDate',
    'tinturariaDate','confDate','armExpDate','dataEspecial','dataPrinter',
    'dataDebuxo','dataAmostras','dataBordados','archivedAt','generalPredictedDate','originalRequestedDate'];

  if (key === 'estado') return getOrderState(order);
  if (key === 'deliveryWeek') return getISOWeek(order.requestedDate) ?? (order.deliveryWeek ?? '');
  if (key === 'priority') return order.priority === 1 ? 'Alta' : order.priority === 2 ? 'Média' : order.priority === 3 ? 'Baixa' : '';
  if (key === 'isManual') return order.isManual ? 'Sim' : 'Não';
  if (key === 'isArchived') return order.isArchived ? 'Sim' : 'Não';
  if (key === 'generalClassification') return order.generalClassification || order.sectorStopReasons?.['planeamento'] || '';
  if (key === 'generalObservation') return order.generalObservation || order.sectorObservations?.['planeamento'] || '';

  if (key.startsWith('obs_')) {
    const sectorId = key.replace('obs_', '');
    return order.sectorObservations?.[sectorId] || '';
  }
  if (key.startsWith('prev_')) {
    const sectorId = key.replace('prev_', '');
    return formatDate(order.sectorPredictedDates?.[sectorId]);
  }
  if (key.startsWith('stop_')) {
    const sectorId = key.replace('stop_', '');
    return order.sectorStopReasons?.[sectorId] || '';
  }

  const val = (order as any)[key];
  if (dateFields.includes(key) && val) return formatDate(val);
  return val ?? '';
};

// --- EXPORTAÇÃO PERSONALIZADA (com colunas e ordem configuradas) ---
export const exportCustomColumns = async (
  orders: Order[],
  selectedColumnKeys: string[],
  customFileName?: string,
  saveTarget?: ExcelSaveTarget
): Promise<boolean> => {
  if (orders.length === 0 || selectedColumnKeys.length === 0) return false;

  const colDefs = selectedColumnKeys
    .map(k => ALL_EXPORT_COLUMNS.find(c => c.key === k))
    .filter(Boolean) as ExportColumnDef[];

  const sheetData = orders.map(order => {
    const row: Record<string, any> = {};
    colDefs.forEach(col => {
      row[col.label] = getColumnValue(order, col.key);
    });
    return row;
  });

  const workbook = createStyledWorkbook();
  const ws = createStyledWorksheetFromJson(sheetData, { maxColWidth: 50 });
  appendStyledSheet(workbook, ws, 'Exportação');

  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  const dateStr = `${day}-${month}-${year}`;
  const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');

  const fileName = customFileName || `Prod_Lasa_Personalizado - ${dateStr} - ${timeStr}.xlsx`;
  return await writeStyledWorkbookFile(workbook, fileName, saveTarget);
};

const CAPACITIES_STORAGE_KEY = 'prod_lasa_production_capacities';
const CAPACITIES_UPDATED_AT_KEY = 'prod_lasa_capacities_updated_at';

const normalizeCapacity = (c: any): ProductionCapacity => ({
  id: String(c.id),
  sectorId: c.sectorId ?? c.sector_id ?? '',
  label: c.label ?? '',
  articleCode: c.articleCode ?? c.article_code ?? '',
  family: c.family ?? '',
  reference: c.reference ?? '',
  colorCode: c.colorCode ?? c.color_code ?? '',
  size: c.size ?? '',
  piecesPerHour: Number(c.piecesPerHour ?? c.pieces_per_hour ?? 0) || 0,
  hoursPerDay: Number(c.hoursPerDay ?? c.hours_per_day ?? 24) || 24
});

const toSupabaseCapacityRow = (c: ProductionCapacity) => ({
  id: c.id,
  sector_id: c.sectorId,
  label: c.label || '',
  article_code: c.articleCode || '',
  family: c.family || '',
  reference: c.reference || '',
  color_code: c.colorCode || '',
  size: c.size || '',
  pieces_per_hour: Number(c.piecesPerHour) || 0,
  hours_per_day: Number(c.hoursPerDay) || 24
});

const saveCapacitiesToLocalDB = async (capacities: ProductionCapacity[], updatedAt: number = Date.now()) => {
  const normalized = capacities.map(normalizeCapacity);
  try {
    localStorage.setItem(CAPACITIES_STORAGE_KEY, JSON.stringify(normalized));
    localStorage.setItem(CAPACITIES_UPDATED_AT_KEY, String(updatedAt));
  } catch (e) {
    console.warn('Erro ao guardar capacidades no localStorage:', e);
  }

  try {
    const db = await initDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CAPACITIES, 'readwrite');
      const store = tx.objectStore(STORE_CAPACITIES);
      store.clear();
      normalized.forEach(item => store.put(item));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('Erro ao guardar capacidades no IndexedDB:', e);
  }
};

const loadCapacitiesFromLocalDB = async (): Promise<ProductionCapacity[] | null> => {
  // 1. Tentar IndexedDB primeiro
  try {
    const db = await initDB();
    const idbCaps = await new Promise<ProductionCapacity[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CAPACITIES, 'readonly');
      const req = tx.objectStore(STORE_CAPACITIES).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(tx.error);
    });
    if (idbCaps && idbCaps.length > 0) {
      return idbCaps.map(normalizeCapacity);
    }
  } catch (e) {
    console.warn('Erro ao ler capacidades do IndexedDB:', e);
  }

  // 2. Fallback para localStorage
  try {
    const raw = localStorage.getItem(CAPACITIES_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(normalizeCapacity);
      }
    }
  } catch (e) {
    console.warn('Erro ao ler capacidades do localStorage:', e);
  }

  return null;
};

export const saveCapacitiesToDB = async (capacities: ProductionCapacity[]) => {
  const normalized = capacities.map(normalizeCapacity);
  const now = Date.now();

  // 1. Persistência Local Imediata (localStorage + IndexedDB)
  await saveCapacitiesToLocalDB(normalized, now);

  // 2. Persistência Remota no Supabase (tabela production_capacities + backup em app_state)
  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return;

  const toRows = normalized.map(toSupabaseCapacityRow);

  try {
    // Backup atómico em app_state (resiliente caso tabela production_capacities tenha RLS restritiva)
    await supabase.from('app_state').upsert({
      key: 'production_capacities',
      value: normalized
    });

    // Sincronizar tabela relacional production_capacities sem apagar tudo cegamente antes do upsert
    if (toRows.length > 0) {
      const { error: upsertErr } = await supabase.from('production_capacities').upsert(toRows);
      if (upsertErr) throw upsertErr;

      // Remover apenas registos que foram eliminados pelo utilizador
      const { data: existingRows } = await supabase.from('production_capacities').select('id');
      if (existingRows && existingRows.length > 0) {
        const keepIds = new Set(toRows.map(r => r.id));
        const toDelete = existingRows.map((r: any) => r.id).filter((id: string) => !keepIds.has(id));
        if (toDelete.length > 0) {
          await supabase.from('production_capacities').delete().in('id', toDelete);
        }
      }
    } else {
      await supabase.from('production_capacities').delete().not('id', 'is', null);
    }
  } catch (error: any) {
    console.warn("Aviso ao sincronizar capacidades com Supabase (cópia local preservada):", error);
    if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
      await enqueueSyncOperation('capacities', toRows);
    }
  }
};

export const loadCapacitiesFromDB = async (): Promise<ProductionCapacity[]> => {
  const localCaps = await loadCapacitiesFromLocalDB();
  const hasLocalInit = (() => {
    try {
      return localStorage.getItem(CAPACITIES_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  })();

  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    return localCaps || [];
  }

  try {
    // 1. Tentar tabela principal production_capacities
    const { data: caps, error } = await supabase.from('production_capacities').select('*');
    if (!error && caps && caps.length > 0) {
      const normalized = caps.map(normalizeCapacity);
      // Mesclar com local apenas se local tiver sido atualizado offline mais recentemente,
      // caso contrário atualizar cache local com dados da cloud
      if (localCaps && localCaps.length > normalized.length && hasLocalInit) {
        // Garantir que regras locais pendentes não se perdem
        const mergedMap = new Map<string, ProductionCapacity>();
        normalized.forEach(c => mergedMap.set(c.id, c));
        localCaps.forEach(c => mergedMap.set(c.id, c));
        const merged = Array.from(mergedMap.values());
        await saveCapacitiesToLocalDB(merged);
        return merged;
      }
      await saveCapacitiesToLocalDB(normalized);
      return normalized;
    }

    // 2. Tentar backup em app_state se tabela principal estiver vazia
    const { data: stateData } = await supabase
      .from('app_state')
      .select('value')
      .eq('key', 'production_capacities')
      .single();

    if (stateData && Array.isArray(stateData.value) && stateData.value.length > 0) {
      const normalized = stateData.value.map(normalizeCapacity);
      await saveCapacitiesToLocalDB(normalized);
      return normalized;
    }
  } catch (e) {
    console.warn('Erro ao carregar capacidades do Supabase, a usar cache local:', e);
  }

  return localCaps || [];
};

export const generateMockOrders = (count: number = 20): Order[] => {
  return Array.from({ length: count }, (_, i) => ({
    id: `order-${i}`,
    docSeries: '525',
    docNr: `ENC-2024-${1000 + i}`,
    clientCode: `C${100 + i}`,
    clientName: "CLIENTE EXEMPLO " + i,
    comercial: "COMERCIAL " + (i % 3 + 1),
    issueDate: new Date(),
    requestedDate: new Date(Date.now() + 86400000 * 10),
    itemNr: 1,
    po: `PO-${5000 + i}`,
    articleCode: `ART-${200 + i}`,
    reference: `REF-${300 + i}`,
    colorCode: "COR-01",
    colorDesc: "AZUL",
    size: "L",
    family: "BANHO",
    sizeDesc: "100x150",
    ean: "5601234567890",
    qtyRequested: 100,
    dataTec: new Date(),
    felpoCruQty: 0, felpoCruDate: null,
    tinturariaQty: 0, tinturariaDate: null,
    confRoupoesQty: 0, confFelposQty: 0, confDate: null,
    embAcabQty: 0, armExpDate: null,
    stockCxQty: 0,
    dataEnt: new Date(Date.now() + 86400000 * 10),
    dataEspecial: null, dataPrinter: null, dataDebuxo: null, dataAmostras: null, dataBordados: null,
    qtyBilled: 0, qtyOpen: 100,
    sectorObservations: {},
    priority: 0,
    isManual: false
  }));
};

export const parseDataFile = async (file: File): Promise<{ orders: Order[], headers: Record<string, string>, isAppExport?: boolean }> => {
    if (file.name.endsWith('.sqlite') || file.name.endsWith('.db')) {
        return parseSQLiteFile(file);
    }
    return parseExcelFile(file);
};

// --- BACKGROUND SYNC ---

export interface SyncOperation {
  id?: number;
  type: 'order' | 'capacities' | 'orders_bulk' | 'orders_delete' | 'stop_reasons' | 'last_erp_upload';
  payload: any;
  timestamp: number;
}

export const enqueueSyncOperation = async (type: SyncOperation['type'], payload: any) => {
  const db = await initDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
    tx.objectStore(STORE_SYNC_QUEUE).add({
      type,
      payload,
      timestamp: Date.now()
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const processSyncQueue = async () => {
  if (!navigator.onLine) return; // Only process when online
  
  const db = await initDB();
  const operations: SyncOperation[] = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
    const req = tx.objectStore(STORE_SYNC_QUEUE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(tx.error);
  });

  if (operations.length === 0) return;

  console.log(`Processing ${operations.length} background sync operations...`);
  
  for (const op of operations) {
    if (!navigator.onLine) break; // Network lost during sync
    
    try {
      if (op.type === 'order') {
        const { error } = await supabase.from('orders').upsert(op.payload);
        if (error) throw error;
      } else if (op.type === 'orders_bulk') {
        // Upsert in batches
        for (let i = 0; i < op.payload.length; i += 250) {
            const batch = op.payload.slice(i, i + 250);
            const { error } = await supabase.from('orders').upsert(batch);
            if (error) throw error;
        }
      } else if (op.type === 'orders_delete') {
        const idsToDelete: string[] = Array.isArray(op.payload) ? op.payload.map((id: any) => String(id || '').trim()).filter(Boolean) : [];
        for (let i = 0; i < idsToDelete.length; i += 100) {
            const chunk = idsToDelete.slice(i, i + 100);
            const { error } = await supabase.from('orders').delete().in('id', chunk);
            if (error) throw error;
        }
      } else if (op.type === 'capacities') {
        const rows = Array.isArray(op.payload) ? op.payload : [];
        await supabase.from('app_state').upsert({
          key: 'production_capacities',
          value: rows.map(normalizeCapacity)
        });
        if (rows.length > 0) {
          for (let i = 0; i < rows.length; i += 250) {
              const batch = rows.slice(i, i + 250);
              const { error } = await supabase.from('production_capacities').upsert(batch);
              if (error) throw error;
          }
        } else {
          await supabase.from('production_capacities').delete().not('id', 'is', null);
        }
      } else if (op.type === 'stop_reasons') {
        const { error } = await supabase.from('app_state').upsert({
            key: 'main_hierarchy',
            value: op.payload
        });
        if (error) throw error;
      } else if (op.type === 'last_erp_upload') {
        const { error } = await supabase.from('app_state').upsert({
            key: 'last_erp_upload',
            value: op.payload,
            updated_at: op.payload?.timestamp || new Date().toISOString()
        });
        if (error) throw error;
      }

      // If successful, remove from queue
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
        tx.objectStore(STORE_SYNC_QUEUE).delete(op.id!);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject();
      });
      console.log(`Sync operation ${op.id} of type ${op.type} completed.`);
    } catch (error) {
      console.error(`Failed to sync operation ${op.id} of type ${op.type}`, error);
      // We break on first failure to maintain in-order application, 
      // or at least wait until the next online event.
      break;
    }
  }
};

// --- CONFIGURAÇÕES DE ALERTAS & TOLERÂNCIAS POR SETOR ---

export const DEFAULT_SECTOR_ALERT_TOLERANCES: SectorAlertTolerances = {
  tecelagem: 0,
  felpo_cru: 0,
  tinturaria: 0,
  confeccao: 0,
  embalagem: 0,
  expedicao: 0,
  generalDelivery: 0
};

export const getSectorAlertTolerances = (): SectorAlertTolerances => {
  try {
    const raw = localStorage.getItem('lasa_sector_alert_tolerances');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SECTOR_ALERT_TOLERANCES,
        ...parsed
      };
    }
  } catch (e) {
    console.error('Erro ao ler tolerâncias de alerta:', e);
  }
  return { ...DEFAULT_SECTOR_ALERT_TOLERANCES };
};

export const saveSectorAlertTolerances = (tolerances: SectorAlertTolerances): void => {
  try {
    localStorage.setItem('lasa_sector_alert_tolerances', JSON.stringify(tolerances));
    // Notificar ouvintes na mesma janela/sessão
    window.dispatchEvent(new CustomEvent('sector_alert_tolerances_updated', { detail: tolerances }));
  } catch (e) {
    console.error('Erro ao guardar tolerâncias de alerta:', e);
  }
};

// --- ÚLTIMO UPLOAD DE INFORMAÇÃO DO ERP EXTERNO ---

const LAST_ERP_UPLOAD_STORAGE_KEY = 'prod_lasa_last_erp_upload';

export const hydrateLastErpUpload = (raw: any, fallbackUpdatedAt?: string | null): LastErpUploadInfo | null => {
  const tsRaw = raw?.timestamp || fallbackUpdatedAt;
  if (!tsRaw) return null;
  const parsedDate = new Date(tsRaw);
  if (isNaN(parsedDate.getTime())) return null;
  return {
    timestamp: parsedDate,
    source: typeof raw?.source === 'string' ? raw.source : undefined,
    uploadedBy: typeof raw?.uploadedBy === 'string' ? raw.uploadedBy : undefined,
    recordsCount: typeof raw?.recordsCount === 'number' ? raw.recordsCount : undefined
  };
};

const readLocalLastErpUpload = (): LastErpUploadInfo | null => {
  try {
    const raw = localStorage.getItem(LAST_ERP_UPLOAD_STORAGE_KEY);
    if (!raw) return null;
    return hydrateLastErpUpload(JSON.parse(raw));
  } catch {
    return null;
  }
};

const writeLocalLastErpUpload = (info: LastErpUploadInfo) => {
  try {
    localStorage.setItem(LAST_ERP_UPLOAD_STORAGE_KEY, JSON.stringify({
      timestamp: info.timestamp.toISOString(),
      source: info.source,
      uploadedBy: info.uploadedBy,
      recordsCount: info.recordsCount
    }));
  } catch (e) {
    console.warn('Erro ao guardar data do último upload ERP localmente:', e);
  }
};

export const saveLastErpUploadToDB = async (info: LastErpUploadInfo): Promise<void> => {
  writeLocalLastErpUpload(info);

  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return;

  const payload = {
    timestamp: info.timestamp.toISOString(),
    source: info.source || 'ERP Externo',
    uploadedBy: info.uploadedBy,
    recordsCount: info.recordsCount
  };

  try {
    const { error } = await supabase.from('app_state').upsert({
      key: 'last_erp_upload',
      value: payload,
      updated_at: info.timestamp.toISOString()
    });
    if (error) throw error;
  } catch (error: any) {
    console.warn('Aviso ao guardar timestamp do último upload ERP no Supabase:', error);
    if (!navigator.onLine || error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
      await enqueueSyncOperation('last_erp_upload', payload);
    }
  }
};

export const loadLastErpUploadFromDB = async (): Promise<LastErpUploadInfo | null> => {
  const localInfo = readLocalLastErpUpload();
  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return localInfo;

  try {
    // 1. Verificar registo explícito do último upload do ERP em app_state
    const { data: uploadState } = await supabase
      .from('app_state')
      .select('value, updated_at')
      .eq('key', 'last_erp_upload')
      .single();

    if (uploadState) {
      const remoteInfo = hydrateLastErpUpload(uploadState.value, uploadState.updated_at);
      if (remoteInfo) {
        if (localInfo && localInfo.timestamp.getTime() > remoteInfo.timestamp.getTime()) {
          return localInfo;
        }
        writeLocalLastErpUpload(remoteInfo);
        return remoteInfo;
      }
    }

    // 2. Fallback para bases de dados já existentes: verificar updated_at de main_headers ou orders
    const { data: headersState } = await supabase
      .from('app_state')
      .select('updated_at')
      .eq('key', 'main_headers')
      .single();

    const { data: latestOrder } = await supabase
      .from('orders')
      .select('updated_at, created_at')
      .order('updated_at', { ascending: false })
      .limit(1);

    const fallbackTs = headersState?.updated_at || latestOrder?.[0]?.updated_at || latestOrder?.[0]?.created_at;
    if (fallbackTs) {
      const fallbackInfo = hydrateLastErpUpload({ timestamp: fallbackTs, source: 'ERP Externo' });
      if (fallbackInfo) {
        if (localInfo && localInfo.timestamp.getTime() > fallbackInfo.timestamp.getTime()) {
          return localInfo;
        }
        writeLocalLastErpUpload(fallbackInfo);
        return fallbackInfo;
      }
    }
  } catch (e) {
    console.warn('Erro ao carregar data do último upload ERP do Supabase, a usar cache local:', e);
  }

  return localInfo;
};

export const DEFAULT_START_VIEW_STORAGE_KEY = 'texflow_default_start_view';

export const getDefaultStartView = (userId?: string): string => {
  try {
    if (userId) {
      const userSaved = localStorage.getItem(`${DEFAULT_START_VIEW_STORAGE_KEY}_${userId}`);
      if (userSaved && userSaved.trim() !== '') return userSaved;
    }
    const globalSaved = localStorage.getItem(DEFAULT_START_VIEW_STORAGE_KEY);
    if (globalSaved && globalSaved.trim() !== '') return globalSaved;
  } catch (e) {
    console.warn('Erro ao ler página inicial padrão do localStorage:', e);
  }
  return 'auto';
};

export const loadDefaultStartViewFromDB = async (userId?: string): Promise<string> => {
  const localVal = getDefaultStartView(userId);
  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return localVal;

  try {
    const keysToCheck = userId
      ? [`user_start_view_${userId}`, 'app_default_start_view']
      : ['app_default_start_view'];

    const { data } = await supabase
      .from('app_state')
      .select('key, value')
      .in('key', keysToCheck);

    if (data && data.length > 0) {
      const userRow = userId ? data.find((r: any) => r.key === `user_start_view_${userId}`) : null;
      const globalRow = data.find((r: any) => r.key === 'app_default_start_view');
      const rawVal = userRow?.value ?? globalRow?.value;
      const resolved =
        typeof rawVal === 'string'
          ? rawVal
          : rawVal && typeof rawVal === 'object' && typeof rawVal.view === 'string'
            ? rawVal.view
            : null;

      if (resolved && resolved.trim() !== '') {
        try {
          if (userId && userRow) {
            localStorage.setItem(`${DEFAULT_START_VIEW_STORAGE_KEY}_${userId}`, resolved);
          } else {
            localStorage.setItem(DEFAULT_START_VIEW_STORAGE_KEY, resolved);
            if (userId) {
              localStorage.setItem(`${DEFAULT_START_VIEW_STORAGE_KEY}_${userId}`, resolved);
            }
          }
        } catch {}
        return resolved;
      }
    }
  } catch (e) {
    console.warn('Erro ao carregar página inicial padrão do Supabase:', e);
  }

  return localVal;
};

export const saveDefaultStartView = async (viewId: string, userId?: string): Promise<void> => {
  const safeView = (viewId || 'auto').trim() || 'auto';
  try {
    localStorage.setItem(DEFAULT_START_VIEW_STORAGE_KEY, safeView);
    if (userId) {
      localStorage.setItem(`${DEFAULT_START_VIEW_STORAGE_KEY}_${userId}`, safeView);
    }
  } catch (e) {
    console.warn('Erro ao guardar página inicial padrão localmente:', e);
  }

  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return;

  try {
    await supabase.from('app_state').upsert({
      key: userId ? `user_start_view_${userId}` : 'app_default_start_view',
      value: { view: safeView },
      updated_at: new Date().toISOString(),
    });
    if (!userId) {
      await supabase.from('app_state').upsert({
        key: 'app_default_start_view',
        value: { view: safeView },
        updated_at: new Date().toISOString(),
      });
    }
  } catch (e) {
    console.warn('Erro ao guardar página inicial padrão no Supabase:', e);
  }
};

// --- TOLERÂNCIA (%) PARA PENDENTES DE ARQUIVO (Qtd Pedida vs Em Aberto) ---

export const ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY = 'texflow_archive_pending_tolerance_pct';
export const DEFAULT_ARCHIVE_PENDING_TOLERANCE_PCT = 5;

export const clampArchivePendingTolerance = (val: unknown): number => {
  const num = typeof val === 'number' ? val : parseFloat(String(val ?? '').replace(',', '.'));
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return DEFAULT_ARCHIVE_PENDING_TOLERANCE_PCT;
  }
  const rounded = Math.round(num * 100) / 100;
  return Math.max(0, Math.min(100, rounded));
};

export const getArchivePendingTolerance = (): number => {
  try {
    const raw = localStorage.getItem(ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY);
    if (raw === null || raw === '') return DEFAULT_ARCHIVE_PENDING_TOLERANCE_PCT;
    return clampArchivePendingTolerance(raw);
  } catch (e) {
    console.warn('Erro ao ler tolerância de pendentes de arquivo do localStorage:', e);
    return DEFAULT_ARCHIVE_PENDING_TOLERANCE_PCT;
  }
};

export const loadArchivePendingToleranceFromDB = async (): Promise<number> => {
  const localVal = getArchivePendingTolerance();
  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (!supabaseUrl) return localVal;

  try {
    const { data, error } = await supabase
      .from('app_state')
      .select('value')
      .eq('key', 'archive_pending_tolerance_pct')
      .single();

    if (!error && data && data.value !== undefined && data.value !== null) {
      const rawVal =
        typeof data.value === 'object' && data.value !== null
          ? (data.value as any).pct ?? (data.value as any).value
          : data.value;

      if (rawVal !== undefined && rawVal !== null) {
        const clamped = clampArchivePendingTolerance(rawVal);
        try {
          localStorage.setItem(ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY, String(clamped));
          window.dispatchEvent(new CustomEvent('archive_pending_tolerance_updated', { detail: clamped }));
        } catch {}
        return clamped;
      }
    }
  } catch (e) {
    console.warn('Erro ao carregar tolerância de pendentes de arquivo do Supabase:', e);
  }

  return localVal;
};

export const saveArchivePendingTolerance = async (pct: number): Promise<number> => {
  const clamped = clampArchivePendingTolerance(pct);
  try {
    localStorage.setItem(ARCHIVE_PENDING_TOLERANCE_STORAGE_KEY, String(clamped));
    window.dispatchEvent(new CustomEvent('archive_pending_tolerance_updated', { detail: clamped }));
  } catch (e) {
    console.warn('Erro ao guardar tolerância de pendentes de arquivo localmente:', e);
  }

  const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  if (supabaseUrl) {
    try {
      await supabase.from('app_state').upsert({
        key: 'archive_pending_tolerance_pct',
        value: { pct: clamped },
        updated_at: new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Erro ao guardar tolerância de pendentes de arquivo no Supabase:', e);
    }
  }

  return clamped;
};



