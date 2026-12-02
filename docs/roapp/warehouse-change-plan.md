# План изменений QAZRem: склад ближе к ROApp

> Дата: 05.11.2026, решения зафиксированы 02.12.2026.  
> Основание: [исследование ROApp](warehouse-analysis.md), [конспект help-центра](warehouse-help-center.md), [UI-разведка](warehouse-ui-crawl.md).  
> Задача: не клонировать ROApp целиком, а взять нужное QAZRem и встроить в текущую архитектуру.

---

## 1. Зафиксированные решения

| Вопрос | Решение | Что это значит для реализации |
|---|---|---|
| Сколько складов | **Два** | Две записи `locations` используются как склады; отдельную таблицу `warehouses` не вводим |
| Ячейки | **Не нужны** | Нет `warehouse_bins`, нет адресного хранения, остаток только по складу |
| Серийные номера | **Нет** | Учёт по партии + количеству; нет `stock_units`, паспортов единиц и серийных гарантий |
| Заказ | **Только списание** | При добавлении товара сразу создаётся документ списания с выбранного склада; резервы, «без списания» и неукомплектованные заказы не делаем |
| Закупки | **Нет** | Не делаем заказы поставщику, частичное оприходование, «товары под заказ» и списки пополнения; остаётся только уведомление/отчёт по min-остатку |
| Цены | **Не трогаем** | Остаются текущие `purchase_price` / `selling_price`; никаких `price_types`, наценок и выбора цены в заказе |
| Печать | **Акты и накладные нужны, RU + KZ, шаблоны позже** | Сейчас — универсальная HTML-форма с переключателем языка; когда дашь шаблоны, подставим их. Этикетки/ценники — нет |
| Права | **Минимальный складской набор** | 5 существующих + 3–4 новых права, без полного RBAC ROApp |

> «Два склада» — это **две разные существующие локации** (`locations`). Отдельную таблицу `warehouses` не вводим; `orders.location_id` продолжает указывать на локацию/склад. Если физически склады называются иначе — просто переименовываем.

---

## 2. Рекомендация в одном абзаце

Делаем **складской контур**: остатки по двум разным складам → документы движений → списание в заказ с выбранного склада → сведение инвентаризации → печать актов/накладных (RU + KZ). Заказ только со списанием, без резервов и «без списания». Цены не трогаем, закупки/серийники/ячейки/наборы/изделия не делаем. Это закроет ~70–80% ежедневных сценариев ROApp и хорошо ляжет на текущие `locations`, `part_batches`, `part_locations`, `part_movements`, `inventory_sheets`, `order_parts`.

---

## 3. Что необходимо, что полезно, что избыточно

### 3.1. Матрица приоритетов

| # | Предложение | Статус | Зачем | Сложность | Влияние |
|---|---|---|---|---|---|
| 1 | Два склада на базе `locations` | 🔴 Необходимо | Разделить остатки между сервисами | Низкая | Низкое |
| 2 | Партии по складам (`part_batch_stock`) | 🔴 Необходимо | FIFO по складу, а не глобальный | Средняя | Среднее |
| 3 | Документы склада (шапка, строки, события) | 🔴 Необходимо | История, откат, статусы, аудит | Высокая | Среднее |
| 4 | Оприходование документом | 🔴 Необходимо | Сейчас API-операция без номера/статуса | Средняя | Низкое |
| 5 | Списание документом | 🔴 Необходимо | Причины, массовость, печать | Средняя | Низкое |
| 6 | Перемещение документом | 🔴 Необходимо | Сейчас one-step без истории | Средняя | Низкое |
| 7 | Возврат поставщику документом | 🟠 Нужно | Связать с оприходованием и партией | Средняя | Низкое |
| 8 | Заказ: списание с выбранного склада | 🔴 Необходимо | Сейчас списывает с глобального FIFO; нужен склад | Средняя | Среднее |
| 9 | Резервы и «без списания» | ⚪ Не делаем | Решение: заказ только со списанием | — | — |
| 10 | Неукомплектованные заказы | ⚪ Не делаем | Нет режима «без списания» | — | — |
| 11 | Инвентаризация со сведением | 🔴 Необходимо | Сейчас остатки не меняются | Высокая | Среднее |
| 12 | История товара в UI | 🔴 Необходимо | API есть, экрана нет | Низкая | Низкое |
| 13 | Отчёты: остатки, обороты, списания | 🟠 Нужно | Контроль склада | Средняя | Низкое |
| 14 | Права на документы | 🟠 Нужно | Иначе любой мастер может всё | Низкая | Низкое |
| 15 | Типы цен + наценки | ⚪ Не делаем | Решение: цены не трогаем | — | — |
| 16 | Печатные формы документов | 🟠 Нужно (шаблоны позже) | Акты/накладные/ведомости для подписи | Низкая-средняя | Низкое |
| 17 | Заказы поставщику | ⚪ Не делаем | Решение: закупки не нужны | — | — |
| 18 | Частичное оприходование | ⚪ Не делаем | Следствие отказа от закупок | — | — |
| 19 | Товары под заказ / пополнение | ⚪ Не делаем | Только отчёт по min-остатку | — | — |
| 20 | Ячейки (bins) | ⚪ Не делаем | Решение: не нужны | — | — |
| 21 | Серийные номера запчастей | ⚪ Не делаем | Решение: партия + количество | — | — |
| 22 | Изделия/ответственное хранение | ⚪ Избыточно | Дублирует `devices`/`equipment` | — | — |
| 23 | Наборы | ⚪ Избыточно | В заказе уже услуги + запчасти | — | — |
| 24 | Штрихкоды/этикетки/ценники | ⚪ Не делаем сейчас | Нет серийников и ячеек; нет оборудования | — | — |
| 25 | Срок годности/FEFO | ⚪ Не делаем сейчас | Нет требования | — | — |
| 26 | Многоэтапные перемещения и «В пути» | 🟡 Позже | Для двух складов достаточно one-step | — | — |
| 27 | Полный RBAC ROApp | ⚪ Избыточно | Достаточно 8 прав | — | — |
| 28 | Public API, мультикомпания, налоги | ⚪ Избыточно | Вне задачи | — | — |

### 3.2. Что точно не делаем

- заказы поставщику, частичное получение, «товары под заказ клиентов», списки пополнения;
- резервы, «добавить без списания», неукомплектованные заказы;
- ячейки/адресное хранение;
- серийные номера, паспорта единиц, этикетки;
- изделия/ответственное хранение, конвертации;
- наборы;
- многоэтапные перемещения и виртуальный склад «В пути»;
- типы цен, наценки и выбор цены в заказе;
- полный RBAC ROApp;
- public API, мультикомпания, налоги, юрлица.

### 3.3. Что является «прям необходимостью»

1. **Два склада + партии по складам.**
2. **Документы движений** (оприходование, списание, перемещение, возврат).
3. **Списание в заказ с выбранного склада** (без резервов/без списания).
4. **Сведение инвентаризации.**
5. **История товара.**
6. **Права на складские документы.**
7. **Отчёты по складам.**
8. **Печатные формы актов/накладных** — после появления документов; шаблоны позже.

Цены не входят в объём: остаются текущие `purchase_price`/`selling_price`.

---

## 4. Насколько это ляжет в текущую архитектуру

### 4.1. Backend — хорошо

Проект уже использует паттерн «тонкий роутер → сервис» (`order.service`, `payment.service`). Склад делаем так же:

```
routes/warehouse/
  stock.ts
  documents.ts
  receipts.ts
  writeoffs.ts
  transfers.ts
  stocktakings.ts
  supplier-returns.ts
services/warehouse/
  stock.service.ts
  document.service.ts
  receipt.service.ts
  writeoff.service.ts
  transfer.service.ts
  stocktaking.service.ts
  supplier-return.service.ts
lib/stock/
  stock-ledger.ts
  stock-validation.ts
```

Новые операции **не добавляем** в `parts.ts` (868 строк) и `orders.ts` (859 строк). Старые эндпоинты оставляем обёртками на переходный период.

### 4.2. База — средне, но без больших переделок

Берём **Path A**:

- `locations` = два склада (отдельной `warehouses` нет);
- `part_batch_stock(batch_id, location_id, quantity)` — партии по складам;
- триггеры:
  - `part_batches.current_quantity = SUM(part_batch_stock.quantity)`;
  - `part_locations.quantity = SUM(part_batch_stock.quantity)`;
  - `parts.quantity = SUM(part_batches.current_quantity)`;
- `stock_documents`, `stock_document_items`, `stock_document_events`;
- `part_movements.document_id`, `document_item_id`;
- `order_parts.location_id` — с какого склада списана позиция;
- `reservations.location_id`.

Никаких `warehouse_bins`, `stock_units`, `purchase_orders`, `stock_lots` — они не нужны при выбранном scope.

### 4.3. Frontend — потребует нового каркаса

```
pages/warehouse/
  WarehouseLayout.tsx
  StockPage.tsx
  ReceiptsPage.tsx
  ReceiptPage.tsx
  WriteoffsPage.tsx
  TransfersPage.tsx
  StocktakingsPage.tsx
  SupplierReturnsPage.tsx
  ProductHistoryDrawer.tsx
pages/PrintStockDocumentPage.tsx
components/warehouse/
  DocumentTable.tsx
  DocumentForm.tsx
  DocumentStatusBadge.tsx
  ProductStockTable.tsx
  WarehouseFilter.tsx
api/warehouse/
  stock.ts, documents.ts, stocktaking.ts
```

Роуты:

```
/warehouse              -> /warehouse/stock
/warehouse/stock
/warehouse/receipts
/warehouse/receipts/:id
/warehouse/writeoffs
/warehouse/transfers
/warehouse/stocktakings
/warehouse/supplier-returns
/warehouse/documents/:id/print
```

Старые `/parts`, `/warehouse/categories`, `/warehouse/inventory` — редиректы/вкладки.

### 4.4. Права — хорошо

Оставляем существующие права и добавляем 3–4:

```
parts.view_purchase_price   (есть)
parts.receive               (есть; оприходование)
parts.writeoff              (есть; списание)
inventory.manage            (есть; инвентаризация + сведение)
parts.transfer              (новое)
parts.supplier_return       (новое)
stock.view_documents        (новое)
```

Без `parts.purchase_order` — закупок нет.

### 4.5. Тесты и миграции

- миграции только additive;
- тесты инвариантов: `parts.quantity`, `part_batches.current_quantity`, `part_locations.quantity`;
- интеграционные тесты жизненного цикла документа;
- e2e: остатки, оприходование, списание, списание в заказ, инвентаризация.

---

## 5. Целевая минимальная модель

### 5.1. Новые таблицы

```sql
-- Партии по двум складам
CREATE TABLE part_batch_stock (
  batch_id    INT NOT NULL REFERENCES part_batches(id) ON DELETE CASCADE,
  location_id INT NOT NULL REFERENCES locations(id),
  quantity    INT NOT NULL CHECK (quantity >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (batch_id, location_id)
);

-- Документы склада
CREATE TABLE stock_documents (
  id                SERIAL PRIMARY KEY,
  doc_type          VARCHAR(30) NOT NULL, -- receipt|writeoff|transfer|supplier_return|stocktaking
  number            VARCHAR(40) NOT NULL UNIQUE,
  status            VARCHAR(20) NOT NULL DEFAULT 'draft',
  from_location_id  INT REFERENCES locations(id),
  to_location_id    INT REFERENCES locations(id),
  supplier_id       INT REFERENCES suppliers(id),
  order_id          INT REFERENCES orders(id),
  parent_id         INT REFERENCES stock_documents(id),
  reason            TEXT,
  comment           TEXT,
  created_by        INT NOT NULL REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted_at         TIMESTAMPTZ,
  cancelled_at      TIMESTAMPTZ,
  CHECK (status IN ('draft','posted','cancelled'))
);

CREATE TABLE stock_document_items (
  id              SERIAL PRIMARY KEY,
  document_id     INT NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
  part_id         INT NOT NULL REFERENCES parts(id),
  batch_id        INT REFERENCES part_batches(id),
  quantity        INT NOT NULL CHECK (quantity > 0),
  purchase_price  DECIMAL(10,2),
  selling_price   DECIMAL(10,2),
  comment         TEXT
);

CREATE TABLE stock_document_events (
  id          SERIAL PRIMARY KEY,
  document_id INT NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
  user_id     INT REFERENCES users(id),
  event_type  VARCHAR(40) NOT NULL,
  payload     JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Дополнительно:

- `part_movements.document_id`, `document_item_id`;
- `order_parts.location_id` — с какого склада списана позиция;
- `reservations.location_id`;
- `inventory_sheets.category_id`, `inventory_items.resolution_type`, `resolution_document_id`.

### 5.2. Инварианты

```
part_batch_stock INSERT/UPDATE/DELETE
  -> part_batches.current_quantity = SUM(part_batch_stock.quantity)
  -> part_locations.quantity       = SUM(part_batch_stock.quantity)
  -> parts.quantity                = SUM(part_batches.current_quantity)
```

Проведение документа:
1. `FOR UPDATE` остатков;
2. FIFO по выбранному складу;
3. запись `part_movements` с `document_id`;
4. `status='posted'`.

Отмена:
- `draft` — удалить/отменить без движений;
- `posted` — обратные движения и `status='cancelled'`; posted нельзя редактировать.

### 5.3. API

```
GET    /warehouse/stock?location_id=&category_id=&search=
GET    /warehouse/products/:id/history
GET    /warehouse/documents?type=&status=&from=&to=
GET    /warehouse/documents/:id
GET    /warehouse/documents/:id/print
POST   /warehouse/receipts
POST   /warehouse/receipts/:id/post
POST   /warehouse/writeoffs
POST   /warehouse/writeoffs/:id/post
POST   /warehouse/transfers
POST   /warehouse/transfers/:id/post
POST   /warehouse/supplier-returns
POST   /warehouse/supplier-returns/:id/post
POST   /warehouse/stocktakings
POST   /warehouse/stocktakings/:id/complete
POST   /warehouse/stocktakings/:id/reconcile
GET    /warehouse/reports/stock?location_id=
GET    /warehouse/reports/turnover?from=&to=
GET    /warehouse/reports/writeoffs?from=&to=
```

### 5.4. UI

- `WarehouseLayout` с вкладками: **Остатки | Оприходования | Списания | Перемещения | Инвентаризации | Возвраты**.
- Остатки: поиск, склад, категория, «только в наличии».
- Товар: **Общие / Партии / История / Остатки**.
- Документ: шапка, статус, строки, итог, лента, **Печать**, провести/отменить.
- Заказ: выбор склада и **Списать**; резерв/«без списания»/«неукомплектован» не показываем.
- Цены не меняются: в карточке и заказе используются текущие `purchase_price`/`selling_price`.

---

## 6. Печать: что именно и как

ROApp печатает три разные вещи:

1. **Документы склада** — акт оприходования, акт списания, накладная перемещения, инвентаризационная ведомость, возврат поставщику. Это стандартные формы, шаблоны не редактируются.
2. **Этикетки/ценники со штрихкодами и серийными номерами.**
3. **Печатные формы заказов/актов** — у QAZRem уже есть.

По нашим решениям:

- **Пункт 1 — делаем.** Сначала универсальная HTML-форма документа (номер, дата, склад, контрагент, строки, итоги, подписи) с переключателем **RU / KZ** + CSS `@media print`, кнопка «Печать» в карточке. Когда дашь шаблоны — заменим/добавим их. Пользователь печатает через браузер, можно сохранить в PDF. Серверный PDF не нужен.
- **Пункт 2 — не делаем сейчас.** Нет серийников, ячеек и подтверждённой потребности в принтере этикеток. Штрихкоды можно добавить позже отдельной задачей.
- **Пункт 3 — уже есть** (шаблоны печати заказов).

Формы, которые нужны в первой версии:

| Документ | Что печатать |
|---|---|
| Оприходование | номер, дата, склад, поставщик, строки (товар, кол-во, цена), итог, подписи |
| Списание | номер, дата, склад, причина, строки, итог, подписи |
| Перемещение | номер, дата, откуда/куда, строки, подписи |
| Возврат поставщику | номер, дата, поставщик, склад, строки, итог |
| Инвентаризация | ведомость: товар, учёт, факт, расхождение; итоги |

**Оценка:** 3–5 дней после появления документов на универсальную форму. Подключение твоих шаблонов — отдельно, когда будут.

---

## 7. Цены не меняем

По решению цены не трогаем:

- остаются текущие `parts.purchase_price` и `parts.selling_price`;
- в заказе используется `selling_price`, как сейчас;
- никаких `price_types`, `part_prices`, наценок и выбора типа цены;
- в `order_parts` сохраняется `selling_price_at_moment`, как и раньше.

Это упрощает scope и убирает отдельный этап.

---

## 8. Поэтапный план

### Этап 0 — Решения (✅ закрыт 02.12.2026)

Зафиксировано: два разных склада/локации, без ячеек, без серийников, заказ только со списанием, без закупок, цены не трогаем, акты/накладные нужны на RU + KZ (шаблоны позже), этикетки не нужны.

Осталось уточнить:
- шаблоны актов/накладных: когда и в каком формате; до них — универсальная форма на RU/KZ;
- какие именно печатные формы нужны (все пять или только оприходование/списание/перемещение).

### Этап 1 — Два склада + партии по складам (1–2 недели) — ✅ реализовано 02.12.2026

**Миграции:**
- [1721050000000_part-batch-stock.sql](../../backend/migrations/1721050000000_part-batch-stock.sql) — `part_batch_stock`, триггеры, бэкфилл;
- служебная локация «Общий склад (система)» больше не склад (`is_stock_location`), остатки перенесены на реальный склад;
- инварианты: `parts.quantity = SUM(part_batches) = SUM(part_batch_stock) = SUM(part_locations)`.

**Backend:**
- [part-batch-stock.ts](../../backend/src/lib/part-batch-stock.ts) — приход, FIFO по складу, перенос, возврат партии;
- [fifo.ts](../../backend/src/lib/fifo.ts) делегирует в batch stock;
- [parts.ts](../../backend/src/routes/parts.ts), [order.service.ts](../../backend/src/services/order.service.ts), [suppliers.ts](../../backend/src/routes/suppliers.ts), [orders.ts](../../backend/src/routes/orders.ts) переведены на `part_batch_stock`;
- [stock.ts](../../backend/src/routes/warehouse/stock.ts) — `GET /warehouse/stock`, `GET /warehouse/products/:id/history`.

**Frontend:**
- [PartsPage.tsx](../../frontend/src/pages/PartsPage.tsx) — фильтр склада, колонка «Доступно», выбор склада при оприходовании/списании, модалка истории;
- [parts.ts](../../frontend/src/api/parts.ts) — `getStock`, `getPartHistory`, `location_id` в операциях.

**Тесты:**
- [part-batch-stock.test.ts](../../backend/tests/part-batch-stock.test.ts) — 7 тестов: приход на два склада, FIFO по складу, запрет списания больше остатка, перенос, инварианты, история;
- полный backend: **180/180**, Playwright: **8/8**, frontend build: успешно.

### Этап 2 — Документы и движения (2–3 недели) — ✅ реализовано 02.12.2026

**Миграции:**
- [1721060000000_stock-documents.sql](../../backend/migrations/1721060000000_stock-documents.sql) — `stock_documents`, `stock_document_items`, `stock_document_events`;
- `part_movements.document_id`, `document_item_id`, тип `reversal`.

**Backend:**
- [document.service.ts](../../backend/src/services/warehouse/document.service.ts) — создание/проведение/отмена, нумерация, события, сторно;
- [documents.ts](../../backend/src/routes/warehouse/documents.ts) — receipt/writeoff/transfer/supplier-return, карточка и список;
- старые `/parts/movement`, `/parts/writeoff`, `/parts/transfer`, `/suppliers/:id/return` теперь создают и проводят документы;
- [stock.ts](../../backend/src/routes/warehouse/stock.ts) — партии для возврата поставщику.

**Frontend:**
- `WarehouseLayout`, список документов, карточка, лента событий;
- универсальная печатная форма RU/KZ (шаблоны — позже);
- `/parts` редиректит на `/warehouse/stock`; старые экраны работают через документы.

**Тесты:**
- [stock-documents.test.ts](../../backend/tests/stock-documents.test.ts) — 10 тестов: draft → posted → cancelled, запрет редактирования posted, отмена возвращает остаток, перемещение, возврат поставщику, события, инварианты;
- полный backend: **190/190**, Playwright: **10/10**, build/typecheck — успешно.

### Этап 3 — Заказ: списание с выбранного склада (0.5–1 неделя) — ✅ реализовано 02.12.2026

**Миграции:**
- [1721070000000_order-parts-location.sql](../../backend/migrations/1721070000000_order-parts-location.sql) — `order_parts.location_id`, `writeoff_document_id`.

**Backend:**
- `assignPartToOrder`/`writeoffParts` принимают склад и создают проведённый writeoff-документ;
- FIFO только в рамках выбранного склада, при нехватке — 400;
- возврат запчасти из заказа возвращает её на исходный склад;
- документ списания в заказ нельзя отменить напрямую — только возвратом из заказа;
- никаких резервов и неукомплектованных заказов.

**Frontend:**
- при добавлении запчасти в заказ — выбор склада и кнопка «Списать»;
- склад отображается в строке запчасти;
- ссылка на документ списания из карточки заказа.

**Тесты:**
- [order-location-writeoff.test.ts](../../backend/tests/order-location-writeoff.test.ts) — 7 тестов: списание с выбранного склада, недостаточный остаток, создание заказа с запчастью, возврат на исходный склад, инварианты;
- полный backend: **197/197**, Playwright: **10/10**, build/typecheck — успешно.

### Этап 4 — Инвентаризация со сведением (1.5–2 недели) — ✅ реализовано 03.12.2026

**Миграции:**
- [1721080000000_inventory-reconciliation.sql](../../backend/migrations/1721080000000_inventory-reconciliation.sql) — `inventory_sheets.category_id`, `reconciled_at`;
- `inventory_items.resolution_type`, `resolution_document_id`, `resolution_location_id`, `resolution_category_id`.

**Backend:**
- ведомость фиксирует остатки **выбранного склада**, а не общий `parts.quantity`;
- сведение: недостача → writeoff, излишек → receipt, перемещение, смена категории, неизвестные;
- каждое сведение связано с документом склада;
- итоги/прогресс (`items_count`, `counted`, `pending`, `discrepancies`, `surplus`, `shortage`, `net_discrepancy`);
- идемпотентность: повторное сведение не создаёт новых движений.

**Frontend:**
- выбор склада/категории при создании ведомости;
- карточки итогов, ввод факта, выбор способа сведения, ссылки на документы;
- печатная ведомость RU/KZ.

**Тесты:**
- [inventory-reconciliation.test.ts](../../backend/tests/inventory-reconciliation.test.ts) — 8 тестов: недостача, излишек, перемещение, смена категории, неизвестное, идемпотентность, инварианты;
- полный backend: **205/205**, Playwright: **11/11**, build/typecheck — успешно.

### Этап 5 — Опционально (частично реализовано 03.12.2026)

**Реализовано:**
- [1721090000000_phase5-fefo-transit.sql](../../backend/migrations/1721090000000_phase5-fefo-transit.sql) — `part_batches.expiry_date`, FEFO-списание, «В пути», многоэтапные перемещения (`in_transit` → `receive`), отмена/сторно обеих ног;
- [WarehouseLabelsPage.tsx](../../frontend/src/pages/warehouse/WarehouseLabelsPage.tsx) — Code128-этикетки 58×40 мм, выбор товара и количества, печать;
- UI: чекбокс многоэтапного перемещения, кнопка «Принять на склад», поле срока годности при оприходовании.

**Не реализовано (требует отдельного решения):**
- ячейки — меняют модель `part_batch_stock` и все складские операции;
- серийники — нужна политика: обязательность, списание, возвраты, гарантия;
- наборы — нужна модель комплектов и правило списания компонентов.

**Тесты:**
- [phase5-fefo-transit.test.ts](../../backend/tests/phase5-fefo-transit.test.ts) — 6 тестов: FEFO, «В пути», приёмка, отмена в пути и после приёмки;
- полный backend: **211/211**, Playwright: **12/12**, build/typecheck — успешно.

---

## 9. Сводная оценка

| Этап | Срок | Что даёт |
|---|---|---|
| 0. Решения | ✅ 02.12.2026 | курс зафиксирован |
| 1. Два склада + партии | 1–2 недели | честные остатки/FIFO |
| 2. Документы + печать | 2–3 недели | управляемость, история, печать |
| 3. Заказ: списание с выбранного склада | 0.5–1 неделя | склад в заказе |
| 4. Инвентаризация | 1.5–2 недели | реальный пересчёт |
| **MVP** | **5.5–8 недель** | ~75% ROApp |

Без закупок, серийников, ячеек, наборов и изделий.

---

## 10. Риски и митигация

| Риск | Митигация |
|---|---|
| Бэкфилл партий по двум складам неоднозначен | dry-run, отчёт, ручное подтверждение; для двух складов проще |
| `parts.quantity` и `part_batch_stock` разъедутся | триггеры + SQL-тесты |
| `order.service` сломает текущие заказы | backfill `order_parts.location_id`, регрессионные тесты |
| Документы станут «второй БД» | единый `document.service`, все движения только через него |
| Печать расползётся | универсальная HTML-форма, позже — шаблоны; без редактора |
| Шаблоны печати придут поздно | до них — универсальная форма, не блокирует документы |

---

## 11. Что делать первым

Рекомендую **Этапы 1–3 одним релизом**:

1. `part_batch_stock` + два склада;
2. документы и движения;
3. списание в заказ с выбранного склада;
4. история товара и печать документов.

Затем **Этап 4** — инвентаризация.  
Шаблоны актов/накладных подключаем после получения; до них работает универсальная печатная форма.

Это даст основной эффект «как в ROApp» без лишних сущностей.

---

## 12. Осталось уточнить

1. Шаблоны актов/накладных: когда и в каком формате (DOCX/PDF/HTML)? До них — универсальная форма.
2. Печать: все пять форм или только оприходование/списание/перемещение?
