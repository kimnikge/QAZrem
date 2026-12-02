// ═══════════════════════════════════════════════════════════
// FIFO-списание по партиям — ЕДИНСТВЕННАЯ реализация.
//
// Раньше один и тот же цикл «SELECT партий FOR UPDATE → снятие
// по очереди → проверка покрытия» был скопирован трижды:
//   1) routes/parts.ts          (POST /parts/writeoff)
//   2) services/order.service.ts assignPartToOrder()
//   3) services/order.service.ts writeoffParts()
//
// Правило: любое списание остатков идёт только через withdrawFifo.
// ═══════════════════════════════════════════════════════════

import type { PoolClient } from 'pg';
import {
  withdrawBatchStockFifo,
  type BatchStockUsage,
} from './part-batch-stock.js';

/** Что и из какой партии было списано (с указанием склада) */
export type FifoBatchUsage = BatchStockUsage;

/**
 * Списывает qty по партиям от старейшей к новейшей (FIFO).
 * Если locationId задан — только с выбранного склада; иначе по всем складам.
 *
 * @param client       клиент транзакции (BEGIN уже открыт)
 * @param partId       id запчасти
 * @param qty          сколько списать
 * @param errorMessage опциональное сообщение при нехватке
 * @param locationId   склад; null/undefined — все склады (старое поведение)
 */
export async function withdrawFifo(
  client: PoolClient,
  partId: number,
  qty: number,
  errorMessage?: (missing: number) => string,
  locationId?: number | null,
): Promise<FifoBatchUsage[]> {
  return withdrawBatchStockFifo(client, partId, qty, locationId ?? null, errorMessage);
}
