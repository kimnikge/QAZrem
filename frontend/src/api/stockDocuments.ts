import { request, buildQuery } from './client';

export type StockDocumentType = 'receipt' | 'writeoff' | 'transfer' | 'supplier_return';
export type StockDocumentStatus = 'draft' | 'in_transit' | 'posted' | 'cancelled';

export type StockDocumentItem = {
  id: number;
  part_id: number;
  part_name: string;
  sku: string;
  unit: string;
  batch_id: number | null;
  batch_number: string | null;
  quantity: number;
  purchase_price: string | null;
  selling_price: string | null;
  expiry_date: string | null;
  comment: string | null;
};

export type StockDocumentEvent = {
  id: number;
  event_type: string;
  user_name: string | null;
  payload: Record<string, unknown>;
  created_at: string;
};

export type StockDocument = {
  id: number;
  doc_type: StockDocumentType;
  number: string;
  status: StockDocumentStatus;
  from_location_id: number | null;
  to_location_id: number | null;
  from_location_name: string | null;
  to_location_name: string | null;
  supplier_id: number | null;
  supplier_name: string | null;
  order_id: number | null;
  reason: string | null;
  comment: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
  posted_at: string | null;
  shipped_at: string | null;
  received_at: string | null;
  cancelled_at: string | null;
  is_multi_step: boolean;
  items?: StockDocumentItem[];
  events?: StockDocumentEvent[];
  items_count?: number;
  total_quantity?: number;
};

export type StockDocumentItemInput = {
  part_id: number;
  quantity: number;
  batch_id?: number | null;
  batch_number?: string | null;
  purchase_price?: number | null;
  selling_price?: number | null;
  expiry_date?: string | null;
  comment?: string | null;
};

export type CreateStockDocumentInput = {
  from_location_id?: number | null;
  to_location_id?: number | null;
  supplier_id?: number | null;
  order_id?: number | null;
  reason?: string | null;
  comment?: string | null;
  is_multi_step?: boolean;
  items: StockDocumentItemInput[];
};

export const DOC_TYPE_LABELS: Record<StockDocumentType, string> = {
  receipt: 'Оприходование',
  writeoff: 'Списание',
  transfer: 'Перемещение',
  supplier_return: 'Возврат поставщику',
};

const CREATE_PATH: Record<StockDocumentType, string> = {
  receipt: '/warehouse/receipts',
  writeoff: '/warehouse/writeoffs',
  transfer: '/warehouse/transfers',
  supplier_return: '/warehouse/supplier-returns',
};

export function getStockDocuments(params?: { type?: string; status?: string; from?: string; to?: string; location_id?: number }) {
  return request<StockDocument[]>(`/warehouse/documents${buildQuery(params ?? {})}`);
}

export function getStockDocument(id: number) {
  return request<StockDocument>(`/warehouse/documents/${id}`);
}

export function createStockDocument(type: StockDocumentType, data: CreateStockDocumentInput) {
  return request<StockDocument>(CREATE_PATH[type], {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateStockDocument(id: number, data: Partial<CreateStockDocumentInput>) {
  return request<StockDocument>(`/warehouse/documents/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function postStockDocument(id: number) {
  return request<StockDocument>(`/warehouse/documents/${id}/post`, { method: 'POST' });
}

export function receiveStockDocument(id: number) {
  return request<StockDocument>(`/warehouse/documents/${id}/receive`, { method: 'POST' });
}

export function cancelStockDocument(id: number) {
  return request<StockDocument>(`/warehouse/documents/${id}/cancel`, { method: 'POST' });
}

export type PartBatchStock = {
  id: number;
  batch_number: string;
  purchase_price: string;
  received_at: string;
  location_id: number;
  location_name: string;
  quantity: number;
};

export function getPartBatches(partId: number, locationId?: number) {
  return request<PartBatchStock[]>(`/warehouse/parts/${partId}/batches${buildQuery({ location_id: locationId })}`);
}
