
export enum OrderState {
  IN_PRODUCTION = 'Em Produção',
  COMPLETED = 'Concluída',
  LATE = 'Atrasada',
  BILLED = 'Facturada',
  OPEN = 'Em Aberto'
}

export enum SectorState {
  NOT_STARTED = 'NOT_STARTED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  LATE = 'LATE'
}

export type UserRole = 'admin' | 'viewer';
export type PermissionLevel = 'none' | 'read' | 'write';

export interface UserPermissions {
  dashboard: PermissionLevel;
  orders: PermissionLevel;
  orderPosition?: PermissionLevel;
  timeline: PermissionLevel;
  config: PermissionLevel;
  stopReasons: PermissionLevel;
  sectors: Record<string, PermissionLevel>;
}

export interface StoppageReason {
  id: string;
  type: string;
  reason: string;
}

export interface NotificationPreferences {
  dateChanges: boolean;       // Alteração de data / previsões
  priorityChanges: boolean;   // Alteração de prioridade / urgência
  stoppageReasons: boolean;   // Motivos de paragem / classificação
  statusChanges: boolean;     // Conclusão / faturação
  urgentOnly: boolean;        // Apenas para encomendas urgentes
  soundEnabled: boolean;      // Som de notificação
}

export interface User {
  id: string;
  username: string;
  password?: string;
  passwordHash?: string; // Keep for backwards compatibility with old records if needed, or just replace
  role: UserRole;
  name: string;
  permissions: UserPermissions;
  notificationPreferences?: NotificationPreferences;
  defaultView?: string;
}

export interface Sector {
  id: string;
  name: string;
  orderIndex: number;
}

export interface Order {
  id:string;
  docSeries: string;   // Série do documento (coluna A do ERP, ex: "525")
  docNr: string;
  clientCode: string;  // Código de cliente (não exportado pelo ERP; preenchido manualmente ou por outras fontes)
  clientName: string;
  comercial: string;
  issueDate: Date | null;
  requestedDate: Date | null;
  deliveryWeek?: number | null;
  itemNr: number;
  po: string;
  articleCode: string;
  reference: string;
  colorCode: string;
  colorDesc: string;
  size: string;
  family: string;
  sizeDesc: string;
  ean: string;
  qtyRequested: number;
  dataTec: Date | null;
  
  // Sectors
  felpoCruQty: number;
  felpoCruDate: Date | null;
  tinturariaQty: number;
  tinturariaDate: Date | null;
  confRoupoesQty: number;
  confFelposQty: number;
  confDate: Date | null;
  embAcabQty: number;
  armExpDate: Date | null;
  stockCxQty: number;
  dataEnt: Date | null;
  
  // Special Dates
  dataEspecial: Date | null;
  dataPrinter: Date | null;
  dataDebuxo: Date | null;
  dataAmostras: Date | null;
  dataBordados: Date | null;
  
  // Status
  qtyBilled: number;
  qtyOpen: number;
  
  // Priority (0=None, 1=High/Red, 2=Medium/Orange, 3=Low/Yellow)
  priority?: number;

  // Manual Confection Flag
  isManual?: boolean;

  // Archived flag (Admin only)
  isArchived?: boolean;
  archivedAt?: Date | null;
  archivedBy?: string;

  // Automatic queue flag when order is in DB but missing from uploaded external ERP Excel
  awaitingArchiveFromErp?: boolean;

  // Stop Reasons per Sector
  sectorStopReasons?: Record<string, string>;

  // Observations
  sectorObservations?: Record<string, string>;

  // Sector Predicted Dates (New field)
  sectorPredictedDates?: Record<string, Date | null>;
  
  // Pending validation for predicted dates
  sectorPredictedDatesPending?: Record<string, boolean>;

  // Audit History for predicted dates
  predictedDatesHistory?: {
    sectorId: string;
    oldDate: Date | null;
    newDate: Date | null;
    changedBy: string;
    changedAt: Date;
  }[];

  // Classificação Geral & Validação de Alterações (Planeamento)
  generalClassification?: string;
  generalPredictedDate?: Date | null;
  generalObservation?: string;
  originalRequestedDate?: Date | null;

  // Raw data from excel for round-trip capability
  _raw?: Record<string, any>;
}

export interface ProductionCapacity {
  id: string;
  sectorId: string;
  label: string;
  // Filtros de artigo (em branco = wildcard/padrão)
  articleCode: string;
  family: string;
  reference: string;
  colorCode: string;
  size: string;
  // Capacidade
  piecesPerHour: number;
  hoursPerDay: number; // default 24 (3 turnos × 8h)
}

export interface ImportLog {
  id: string;
  timestamp: Date;
  filename: string;
  user: string;
  recordsCount: number;
}

export interface LastErpUploadInfo {
  timestamp: Date;
  source?: string;
  uploadedBy?: string;
  recordsCount?: number;
}

export interface LastImportNewDocsInfo {
  docKeys: string[];
  addedLinesCount: number;
  updatedLinesCount: number;
  totalDocsAfterImport: number;
  importedAt: string;
  source: string;
}

export interface DashboardKPIs {
  totalActiveDocs: number;
  totalLate: number;
  totalLateDocs: number;
  deliveriesThisWeek: number;
  fulfillmentRateWeek: number;
  totalInProduction: number;
  billedVsOpen: { billed: number; open: number };
}

export interface SectorAlertTolerances {
  tecelagem: number;
  felpo_cru: number;
  tinturaria: number;
  confeccao: number;
  embalagem: number;
  expedicao: number;
  generalDelivery: number;
}
