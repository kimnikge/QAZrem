# RO App (web.roapp.io): регистрация и UI склада — разведка

**Дата:** 2026-11-05
**Автор:** teammate `roapp-ui` (task-2)
**Статус:** доступ к авторизованному UI **не получен** (Cloudflare Turnstile); структура склада восстановлена по публичному фронтенд-бандлу, публичным i18n-файлам, help-центру и marketing-страницам. Backend/frontend QAZRem не менялись.

---

## 1. Краткий итог

| Вопрос | Результат |
|---|---|
| Можно ли войти/зарегистрироваться без капчи? | **Нет.** Все способы упираются в Cloudflare Turnstile (кнопка «Try it free» disabled без токена) либо в Google-аккаунт. |
| Есть ли demo-аккаунт / публичный demo-стенд? | **Не найдено.** На roapp.io только «Book a Demo» (заявка) и «Try it free» (trial через регистрацию). |
| Открыт ли склад без сессии? | **Нет.** `/orders/table`, `/warehouse/*` редиректят на `/login`. |
| Что удалось получить | Полная **карта UI-структуры** склада из production-бандла SPA (webpack sourcemaps с исходниками) + русские подписи из публичного i18n + скриншоты UI из help-центра (вторичный источник) + публичный API docs (readme.io). |
| Скриншоты | `/tmp/roapp-ui/*.png` (auth-экраны), `/tmp/roapp-ui/help/<article>/**.png` (UI из статей help). |

> Важно: пункты 4–5 (структура экранов) получены **не визуально из живого аккаунта**, а из публичного кода фронтенда и вторичных материалов. Это помечено в тексте. Никакие данные не выдумывались; там, где вывод — предположение, стоит пометка *(предположение)*.

---

## 2. Доступ: login / registration / OAuth / Turnstile

### 2.1 Аутентификация — карта страниц

| URL | Что открывается | Итог |
|---|---|---|
| `https://web.roapp.io/` | редирект на `/login` | 200, `Sign in \| RO App` |
| `/login` | «Sign in to account»: поля **Login or email** (`name=login`) + **Password** (`name=password`); кнопки **Sign in**, **Sign in with Google**; ссылки *Forgot your password?* (`/recovery-password`), *Sign up* (`/registration`) | форма доступна, отправка возможна |
| `/registration` | «Create new account»: **Email** (`name=email`), **Password** (`name=password`), Turnstile, кнопка **Try it free** (submit, disabled), **Sign up with Google**, Terms/Privacy | кнопка disabled до токена Turnstile |
| `/recovery-password` | «Password recovery. Don't worry, we got you!»: поле **Login or email**, кнопка **Recover password**, ссылка «I remembered my password» | доступна |
| `/forgot-password`, `/reset-password` | редирект на `/login` (не существует) | 200, login |
| `/orders/table`, `/warehouse/*` | редирект на `/login` без сессии | заблокировано |
| `/registration` в RU | «Создать новый аккаунт», «Начать бесплатно», «Зарегистрироваться с помощью Google» | локализация есть |

Скриншоты: `/tmp/roapp-ui/login.png`, `/tmp/roapp-ui/registration.png`, `/tmp/roapp-ui/registration-ru.png`, `/tmp/roapp-ui/registration-language.png`, `/tmp/roapp-ui/recovery-password.png`.

### 2.2 Регистрация: поля и валидация

- Поля: **Email** (type=text), **Password** (type=password, кнопка «глаз»), скрытый hidden-input **`cf-turnstile-response`**.
- Требования к паролю показываются динамически при вводе (видно на `/tmp/roapp-ui/registration-turnstile-attempt.png`):
  - At least 8 characters
  - One uppercase letter (A-Z)
  - One lowercase letter (a-z)
  - One number (0-9)
- Кнопка **Try it free** — `disabled=true`, пока hidden-input токена пуст. Никаких inline-ошибок «email занят» без прохождения Turnstile получить нельзя (запрос не уходит).
- Согласие: «By proceeding, you agree to our Terms of use and Privacy policy» (ссылки `//roapp.io/agreement/`, `//roapp.io/privacy-policy/`).
- Ссылки: «Already have an account? Sign in» → `/login`.

### 2.3 Turnstile (блокер)

- Подключается скрипт `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`.
- Виджет «Verify you are human» (Cloudflare), виден после заполнения email/password.
- Sitekey в URL challenge-платформы: `0x4AAAAAAFbTRGgZOTJ2M8SL`.
- В headless-браузере виджет отображается, но iframe challenge недоступен для взаимодействия; попытка обычного клика по виджету токен не выдала:
  - `cf-turnstile-response` = пусто (длина 0),
  - `Try it free` остаётся `disabled=true`.
- **Капча/защита не обходилась**, stealth-плагины и подмена токена не использовались. Зафиксирован факт блокировки.

Скриншот: `/tmp/roapp-ui/registration-turnstile-attempt.png` (заполненная форма + виджет + disabled-кнопка).

### 2.4 Вход: проверка сценариев

- Пустые поля/неверные данные: **«Incorrect login or password»** — сообщение рендерится прямо на странице (не toast). Проверено на временном ящике `roapp.1793877373090@fldubai.com` с неверным паролем.
  Скриншот: `/tmp/roapp-ui/login-invalid.png`.
- Поле входа называется **«Login or email»** → поддерживается вход по логину, не только по email.
- Восстановление пароля (`/recovery-password`) доступно, но аккаунта у нас нет — письмо отправлять некуда/незачем.
- Аккаунт так и не был создан: Turnstile не пройден, письмо-подтверждение не отправлялось (временный ящик остался пустым).

### 2.5 Google OAuth

- На `/login` кнопка **Sign in with Google** открывает popup `accounts.google.com/v3/signin/identifier?...` (Google Identity Services; client_id `341148608371-...apps.googleusercontent.com`, `prompt=select_account`, `scope=openid email profile`).
- Popup показывает стандартный экран «Sign in with Google → to continue to RO App» с полями email/phone и кнопкой «Create account».
- **Итог: нужен действующий Google-аккаунт.** Своего нет; создание нового Google-аккаунта = спам/нецелевое действие, не выполнялось. Скриншоты: `/tmp/roapp-ui/google-popup.png`, `/tmp/roapp-ui/google-oauth-attempt.png`.

### 2.6 Языки / локали

Переключатель языка на auth-экранах содержит ~30 локалей, в т.ч. **Русский** и **Қазақша** (важно для QAZRem): English (Global), English (UK), Español, Français, Čeština, Dansk, Deutsch, Eesti, Greek, Hrvatski, Italiano, Latvijā, Lietuvos, Magyar, Nederlands, Norsk, Polski, Português, Română, Slovenski, Slovenský, Suomi, Svenska, Türkçe, Български, Қазақша, Русский, Українська.
Скриншот: `/tmp/roapp-ui/registration-language.png`; RU-версия: `/tmp/roapp-ui/registration-ru.png`.

### 2.7 Сессия/API, замеченные в сети

Публичные (без авторизации) вызовы при загрузке auth-страниц:
- `GET https://web.roapp.io/app/check-auth`
- `POST https://web.roapp.io/app/token/refresh`
- `GET https://web.roapp.io/app/settings/env`
- `GET https://web.roapp.io/app/settings/feature-flags`
- `GET https://web.roapp.io/app/settings/intercom`
- i18n-бандлы: `https://store.roapp.io/static/i18n/en/386b4970b68890eb3344e42f2551ca6c/base.json`, `.../ru/feb265950a745770ff30c71fefd01843/base.json` (6917 ключей; публичные статические файлы).

В бандле также встречаются auth-эндпоинты: `/do-login`, `/do-login-google`, `/do-login-otp`, `/check-auth`, `/logout`, `/set-branch` (используются с префиксом `/app`).

### 2.8 Почему не удалось войти (сводка)

1. **Turnstile** блокирует submit регистрации в headless-браузере; обход запрещён условиями задачи.
2. **Google OAuth** требует реального Google-аккаунта; своего нет, создавать не стали.
3. **Demo-аккаунтов/публичных стендов не найдено**: на `roapp.io` только «Book a Demo» и «Try it free»; в help-центре и readme.io — только документация.
4. Временная почта (`fldubai.com`, ранее `mail.tm`) оказалась бесполезна: без пройденной капчи письмо не отправляется.

---

## 3. Скриншоты

### 3.1 Аутентификация (снято лично в Playwright)

| Файл | Что на нём |
|---|---|
| `/tmp/roapp-ui/login.png` | EN login: Login or email, Password, Sign in, Google, Forgot/Sign up |
| `/tmp/roapp-ui/registration.png` | EN registration (пустая форма) |
| `/tmp/roapp-ui/registration-ru.png` | RU registration: «Начать бесплатно», «Зарегистрироваться с помощью Google» |
| `/tmp/roapp-ui/registration-language.png` | выпадающий список языков (включая Русский/Қазақша) |
| `/tmp/roapp-ui/registration-turnstile-attempt.png` | заполненная форма, Turnstile «Verify you are human», **Try it free disabled** |
| `/tmp/roapp-ui/login-invalid.png` | ошибка **Incorrect login or password** |
| `/tmp/roapp-ui/recovery-password.png` | Password recovery |
| `/tmp/roapp-ui/google-popup.png` | popup Google OAuth «to continue to RO App» |
| `/tmp/roapp-ui/google-oauth-attempt.png` | login-страница после клика по Google (popup отдельно) |
| `/tmp/roapp-ui/forgot-password.png`, `/tmp/roapp-ui/reset-password.png`, `/tmp/roapp-ui/root.png` | редиректы на /login (не отдельные страницы) |

### 3.2 UI склада из help-центра (вторичный источник)

Скачано из статей help.roapp.io (Intercom CDN), фото реального интерфейса прошлых версий:
- `/tmp/roapp-ui/help/3138488/02.png` … `13.png` — таблица остатков (старый UI: вкладки «Остатки / Изделия / Оприходования / Списания / Перемещения / Инвентаризации / Возвраты поставщику / Товары и категории»; фильтры Склад, Ячейка, Категория, Фильтр; экспорт; настройка колонок).
- `/tmp/roapp-ui/help/2723087/02.png` … — список оприходований: «+ Оприходование», фильтр «За все время», «Применить», «Экспорт»; колонки Оприходование № / Создано / Обновлено / Накладная № / Поставщик / Склад / Комментарий / Дата и время; итоговая сумма.
- `/tmp/roapp-ui/help/2728624/02.png` … (и .gif) — списание товара.
- `/tmp/roapp-ui/help/2791314/02.png` … — перемещения: **новый UI** (вкладки «Остатки / Устройства / Заказы поставщикам / Оприходования / Резервирования / Конвертации / …»), колонки Перемещение / Создано / Статус / Со склада / На склад, статусы-чипы («Выполнено»), форма «Новое перемещение» и карточка товара с «Поместить в ячейку».
- `/tmp/roapp-ui/help/3365608/02.png` … — список инвентаризаций: «+ Инвентаризация», фильтр по дате, колонки Инвентаризация / Дата и время / Склад / Категория / Сотрудник / Связанные документы / Комментарий.
- `/tmp/roapp-ui/help/3365662/**` — проведение инвентаризации (9 файлов).
- `/tmp/roapp-ui/help/3365693/**` — итоги и сведение инвентаризации (9 файлов).
- `/tmp/roapp-ui/help/12088229/00.png` — статья «Как работать с таблицей заказов поставщику».

> Help-скриншоты относятся к разным версиям (2021–2025): в старых вкладка называется «Устройства» и нет «Резервирований/Конвертаций/Заказов поставщикам»; в новых (2024–2025) набор вкладок совпадает с текущим бандлом. Это нормально: help обновляется не мгновенно.

---

## 4. Структура UI склада (текущий production-бандл, ноябрь 2025)

> Источник: публичные `/static/dist/js/*.js` + sourcemaps (`sourcesContent`), 786 lazy-чанков и 50 стартовых; исходники восстановлены в `/tmp/roapp-ui/src`. **Это чтение публичного кода, не обход авторизации.** Названия экранов/полей — из кода и RU-i18n; визуальный вид — по help-скриншотам.

### 4.1 Глобальный каркас

- Тёмный левый **sidebar** (сворачиваемый), секции:
  - *My company*: Dashboard, Catalog, Staff, Reports
  - *Modules*: Tasks, Leads, Bookings, Workflows, Sales, Invoices, Finance, **Inventory**, Contacts, Chats, Calls, Account
  - внизу: **Settings** + меню пользователя (кастомизация sidebar — drag&drop секций).
- Верхний **header**: название компании/филиала (branch picker), глобальный **поиск** (сохраняет значение между страницами — `keepSearchValue`), «Помощь», обучение/триал-виджеты.
- Контент страницы склада: заголовок **Inventory** + горизонтальные **вкладки склада** + панель фильтров + таблица.

### 4.2 Вкладки склада (RU / EN / route / permission)

Из `pages/App/Warehouse/shared/WarehouseTabs/WarehouseTabs.tsx` и `router/App/configs/warehouse.ts`:

| RU (i18n) | EN (код) | Route | Права (код) |
|---|---|---|---|
| Остатки | Stock (Residue) | `/warehouse/residue` (+ `/:id` — карточка товара) | `PERMISSION_WAREHOUSE_RESIDUE` |
| Изделия | Assets | `/warehouse/assets` (+ `/:id`) | `PERMISSION_ASSETS` |
| Заказы поставщикам ▾ | Purchase orders | `/warehouse/purchase-orders/orders` | `PURCHASE_ORDERS_VIEW` |
| — Товары под заказы клиентов | Client backorders | `/warehouse/purchase-orders/client-backorders` | `..._VIEW_BACKORDERS` |
| — Товары для пополнения остатков | Products to reorder | `/warehouse/purchase-orders/products-to-reorder` | `..._VIEW_REORDERS` |
| Оприходования | Postings | `/warehouse/posting` (+ `/:id`) | `PERMISSION_WAREHOUSE_INCOME` |
| Резервирования | Reservations | `/warehouse/reserve` | `PERMISSION_RESERVATIONS` |
| Конвертации | Conversions | `/warehouse/conversions` | `PERMISSION_WAREHOUSE_VIEW_CONVERT` |
| Перемещения | Transfers | `/warehouse/move` (+ `/:id`) | `PERMISSION_WAREHOUSE_MOVE` |
| Инвентаризации | Stocktakes | `/warehouse/stocktaking` (+ `/:id`) | `PERMISSION_STOCKTAKING` |
| Списания | Write-offs | `/warehouse/outcome` (+ `/:id`) | `PERMISSION_WAREHOUSE_OUTCOME` |
| Возвраты товаров ▾ | Returns | — | — |
| — Возвраты от клиентов | Client returns | `/warehouse/client-returns` (+ `/:id`) | `PERMISSION_RETURNS_VIEW` |
| — Возвраты поставщику | Purchase returns | `/warehouse/supplier-refunds` (+ `/:id`) | `PERMISSION_SUPPLIER_REFUNDS` |

Особенности:
- Вкладка «Резервирования» показывается только при включённых резервах (лицензия/настройка).
- Вкладки «Заказы поставщикам» и «Возвраты» — **выпадающие подменю** (TabMenu).
- Набор вкладок **зависит от прав пользователя** — у роли может не быть части разделов.

### 4.3 Таблицы: общий UX-паттерн

На всех экранах склада — один и тот же компонент таблицы (`containers/Table` + `components/Table`):
- **Toolbar фильтров** в виде «пилюль»-дропдаунов: дерево складов, выбор ячеек, дерево категорий, список доступности; кнопка **Экспорт**; **менеджер колонок** (шестерёнка).
- Фильтры применяются по кнопке/onChange и **сохраняются** per-table в localStorage (`persist:app → tables.<table_name>`, `useFiltersStorage`); поиск — отдельный stream с query `q`.
- Колонки: сортировка, изменение ширины, **drag&drop порядка**, скрытие/показ, группы колонок с подзаголовками (например «Qty» над «В наличии/Зарезервировано/Заказано», «Prices», «Dimensions»).
- Строки: чекбоксы выбора, действия над выбранными (bulk), подсветка/приглушение нулевых остатков (`isMutedRow`), двойной клик — открыть карточку, клик по номеру документа — переход в документ.
- Футер: количество («v2 Total»), выбранные («v2 Selected»), пагинация; бывает «Итого: сумма» (для денежных таблиц).
- **Empty states**: два варианта — «Ничего не найдено» (фильтры) и «Здесь пока ничего нет» с CTA («Создать оприходование» и т.п.), картинки.
- Имена таблиц (localStorage) подтверждают сущности: `residue_table`, `warehouse_posting_table`, `warehouse_outcome_table`, `warehouse_move_table`, `warehouse_assets_table`, `warehouse/reserve_table`, `warehouse/conversions`, `warehouse/purchase_orders`, `warehouse/client_backorder`, `warehouse/products_to_reorder`, `sup_refund_table`, `products_table`.

### 4.4 Остатки (`/warehouse/residue`)

- Подзаголовок: «Track your inventory stock levels and availability» / «Отслеживайте остатки и доступность товаров» *(перевод по смыслу из i18n)*.
- Фильтры: **Склад** (дерево: склад компании/филиала/сотрудника/клиента), **Ячейка** (если включено адресное хранение), **Категория** (дерево), **Доступность** (Все / В наличии / Ниже минимума / Нет на складе / Без штрихкода).
- Колонки (базовые + настраиваемые): Внутренний код, Артикул (SKU), Код производителя (MPN), Категория, Изображение, Наименование, **В наличии**, **Зарезервировано**, **Заказано**, **Мин. остаток**, цены (по типам цен), Гарантия, Срок годности, Габариты (Д/Ш/В/Вес), кастомные поля.
- Действия над выбранными: **Экспорт**, **Переместить**, **Списать**, **Продать**, **Удалить**, **Печатать ценники**, **Печатать этикетки** (доступность зависит от прав и выбранного склада; есть лимит bulk-операций).
- Двойной клик → карточка товара (drawer); строка кликабельна по названию.
- Empty state: «Здесь пока ничего нет» + CTA «Создать оприходование».

### 4.5 Изделия (`/warehouse/assets`)

- Сущность **Asset** (серийные/учётные единицы: устройства, техника, ТС): поля uid, title, state, cost, group/brand/model/modification/year/reg_number, owner, warehouse + cell, serial_number.
- Колонки: Изображение, Наименование, Тип изделия, Владелец, Склад, Документ.
- Действия: **Создать изделие**, **Объединить** (duplicates), **Переместить**, **Списать**.
- Фильтры: Тип изделия, Доступность, Владелец, Склад, Склад сотрудника / У клиента.
- Help: «Что такое Изделия», «Диалоговое окно изделия», «Таблица изделий», «Перемещение изделий», «Объединение дубликатов», «Списание изделий».

### 4.6 Оприходования (`/warehouse/posting`)

- Список: Оприходование №, Создано, Обновлено, Накладная №, Поставщик, Склад, Комментарий, Дата/время; фильтры Создано / Оприходование; «+ Оприходование», «Экспорт».
- Форма (drawer): **склад**, **поставщик** (контакт), **номер и дата накладной**, таблица товаров (кол-во, себестоимость, ячейка, серийные номера, срок годности), **комментарий**, чекбокс **«С оплатой»** (создаёт платёж), печать акта, удаление.
- Поддержка **черновиков** (draft): отдельные экшены create/update/delete draft.
- Права: создание/редактирование/удаление оприходования — отдельные permission-ключи.

### 4.7 Списания (`/warehouse/outcome`)

- Список: Списание, Создано, Обновлено, Склад, Комментарий; «+ Списание», «Экспорт», печать акта.
- Форма: **склад**, **категория**, таблица товаров, **комментарий**; списание возможно из конкретной партии/ячейки (выбор residual allocation).
- Действия: удалить, **вернуть на склад** (generate outcome return) по документу.
- Help: «Списание товара», «По какому принципу работает списание со склада».

### 4.8 Перемещения (`/warehouse/move`)

- Список: Перемещение, Создано, **Статус**, Срок статуса, Со склада, На склад, Отправление (shipment/ТТН); фильтры Создано / Статус / «Transferring».
- Форма (drawer): **со склада → на склад**, таблица товаров, **поместить в ячейку**, **статус**, **комментарий**, «Отправление» (ТТН/логистика), кнопки **«Создать»** и **«Создать и завершить»**, печать, смена статуса (право `PERMISSION_WAREHOUSE_TRANSFERS_CHANGE_STATUS`), действий из дропдауна.
- Статусы перемещения — **настраиваемые** (instance `TRANSFER`), в help-скриншоте видны чипы «Выполнено». Конкретный перечень дефолтных статусов в публичном коде отсутствует → не выдумываю.
- Фича-флаг `FF_INVENTORY_MULTI_STEP_TRANSFERS` включает многошаговые перемещения и системные склады (например, «В пути») — из кода.
- Есть legacy-страница перемещений (`PageLegacy`) — переходный период.

### 4.9 Инвентаризации (`/warehouse/stocktaking`)

- Список: Инвентаризация, Дата/время, Склад, Категория, Сотрудник, **Связанные документы**, Комментарий; фильтр по дате; «+ Инвентаризация».
- Форма: **склад**, **ячейки**, **категория**, **режим группировки** (все товары / по ячейкам), «полная категория», «скрыть позиции», **таблица пересчёта** (фактическое количество), **«обнулить неопознанные товары»**, комментарий.
- Просмотры таблицы: **Все / Недостача (shortage) / Излишек (excess)**; итоги: shortage / excess / move / unknown / category.
- Черновики инвентаризации (draft), печать начальной ведомости и итогов, предупреждения.
- Help: «Создание новой инвентаризации», «Проведение инвентаризации», «Итоги и сведение инвентаризации».

### 4.10 Резервирования (`/warehouse/reserve`)

- Список: Создано, Артикул, Код производителя, Внутренний код, Наименование, Склад, **Зарезервировано**, **Зарезервировано с**, **Зарезервировано до**, **Осталось дней**, Заказ, **Источник резерва**, Клиент.
- Действия: **Переместить** (резерв), **Удалить**; фильтры: Клиент, Создано, Дни, Склад.
- Модалка резервирования: товар/серия, количество, **дней**, признак новой резервации; список резервов по складам/ячейкам.
- Ограничения: включение резервов в настройках, максимальный срок резерва, по заказу можно задать меньший срок.
- Help: «Как работать с таблицей резервов товаров на складе».

### 4.11 Конвертации (`/warehouse/conversions`)

- Список: Konверсия, Создано, **Исходный объект**, **Результат конвертации**, **Связанные документы**; фильтры Результат / Создано.
- Сценарии: **товар → изделие** и **изделие → товар** (`CONVERSION_DIRECTION`), модалка сведений о конвертации, печать.
- Help: «Таблица конвертаций», «Как конвертировать товар в изделие», «Как конвертировать изделие в товар».

### 4.12 Возвраты

- **Возвраты от клиентов** (`/warehouse/client-returns`): список Возврат, Создано, Обновлено, Документ (заказ/продажа), Склад, Клиент, Сотрудник, Комментарий; создание из заказа/продажи, проверка «все возвраты по документу уже выполнены», форма выбора документа/клиента/товаров/комментария; кнопка Refund.
- **Возвраты поставщику** (`/warehouse/supplier-refunds`): список Возврат поставщику, Создано, Обновлено, Документ (оприходование), Склад, Поставщик, Сотрудник, Комментарий; создание из оприходования, форма с выбором постинга/поставщика/склада/товаров.
- Help: «Как создать возврат товара из заказа», «Как создать возврат от клиента из продажи», «Возврат товаров поставщикам».

### 4.13 Заказы поставщикам и подразделы

- **Заказы поставщикам** (`/warehouse/purchase-orders/orders`): колонки Накладная/дата, Заказ поставщику, Создано, **Статус**, Поставщик, Склад, **Ожидаемая дата поставки**; действия **Сменить статус**, **Удалить**, **Экспорт**; «+ Заказ поставщику».
- Карточка заказа — вкладки **General info / Products / Postings and payments**; поля: поставщик, склад, ожидаемая дата, дата документа (тип: текущая/заданная), статус, номер и дата инвойса; итоги (сумма, с налогами, оплачено, сумма оприходований); таблицы оприходований и платежей.
- **Товары под заказы клиентов** (client backorders): колонки Внутренний код, Артикул, MPN, Наименование, Заказ, **Требуется закупить**, В наличии, Поставщик по умолчанию, Склад; действия **Добавить в заказ поставщику**, **Создать заказ поставщику**, **Создать перемещение**, **Найти предложения**, **Экспорт**.
- **Товары для пополнения остатков** (products to reorder): те же колонки/действия; empty state «товары появятся, когда достигнут мин. остатка».
- Help: множество статей (создание, Excel/CSV, оприходование по заказу, оплата, редактирование, таблица, фильтрация по бейджам, автоматизация закупок).

### 4.14 Карточка товара (product drawer)

- Открывается справа (drawer 800px) по клику на остаток/товар; **вкладки**: **General / Batches / History / Purchase order / Stock**.
  - *General*: изображения, категория, наименование, внутренний код, артикул, MPN, штрихкоды, гарантия, цены (по типам цен), единица измерения, серийный учёт, срок годности/алерты, мин./макс. остаток по складам, габариты/вес, поставщик по умолчанию, кастомные поля.
  - *Batches* (Партии): партии/поставки с остатком по складам/ячейкам, серийными номерами.
  - *History* (История): движение по товару — см. 4.15.
  - *Purchase order*: связанные заказы поставщику (если есть право).
  - *Stock*: остатки по складам/ячейкам (для заказов — выбор склада).
- Футер: **Create/Save** + **Delete** (по правам); при удалении товара с ненулевым остатком — ошибка «The product has a non-zero residue…».
- Help: статьи «Диалоговое окно товара», «Паспорт единицы товара», «Серийный учёт».

### 4.15 История движения товара

Два места:
1. **Вкладка History в карточке товара**: табы **All / Inbound / Outbound**; колонки **Документ / Создано / Описание / Приход / Расход**; документ — ссылка на исходный документ; описание содержит тип операции и кликабельные серийные номера (открывают «паспорт единицы»); пустое состояние «No movements yet».
2. **Отчёт «Движение товаров»** (`/reports/warehouse/goods-flow`): таблица движения по выбранному товару/складам/периоду; модалка детализации открывается справа, показывает **товар, период**, табы **All / Inbound / Outbound** и те же колонки.

Типы документов, участвующих в движении (`RELATION_TYPE`): заказ, продажа, возврат, **оприходование (income)**, **списание (outcome)**, **перемещение (move)**, импорт товаров, возврат поставщику, счёт, зарплата, платёж, смета, **конвертация**, **заказ поставщику**, **возврат от клиента**, лид, кредит-нота, корректировка баланса.

### 4.16 Настройки складов (`/settings/warehouses`)

Меню Settings → Inventory; страница из секций:
1. **Settings / Inventory management settings**: чекбокс **«Enable bin locations»** (адресное хранение; лицензионная фича, подсказка «ячейка — минимальная адресуемая единица склада»).
2. **Product settings**: **уникальный идентификатор товара** (какое поле уникально), **тип товара по умолчанию**, **шаблон серийного номера** + счётчик, **«Enable product reservations»** и **максимальный срок резерва (дни)**.
3. **Asset settings**: тип изделия по умолчанию, шаблон серийного номера изделия.
4. **Product warehouses**: список складов для товаров; колонки Название, Тип.
5. **Asset warehouses**: список складов для изделий.
- Карточка склада (drawer 550px): вкладки **General / Access / Bin locations / Shipment contact**; тип — **Company warehouse / Location warehouse**; права на действия склада (ExtraPermissions); доступ сотрудников; ячейки (название, штрихкод, печать этикеток); контакт для отгрузки.
- Help: «Что такое адресное хранение товаров», «Организация адресного хранения».

### 4.17 Статусы

- Статусы **настраиваются в компании** (Settings → Statuses), привязаны к «инстансам»: заказы, перемещения, заказы поставщикам и т.д. В коде — `getStatusesByInstance`, `STATUS_INSTANCE`, группы статусов (`GROUPS`), права на смену статуса.
- В таблицах — статус-чипы, фильтр по статусам; у перемещений есть «срок статуса» (deadline).
- Конкретные дефолтные названия статусов из публичных материалов достоверно не извлекаются (это данные компании) → **не выдумываю**; в help-скриншоте перемещения виден статус «Выполнено».

### 4.18 Штрихкоды / QR / поиск

- Штрихкоды — сущность товара/изделия/ячейки: генерация, привязка/отвязка, печать этикеток и ценников, модалки `AddBarcodeModal`, `BarcodePreviewModal`; поиск по штрихкоду/QR — в help «Поиск на складе», «Штрихкоды в RO App», «Как использовать QR-code».
- Отдельного экранного «сканера камерой» в desktop-бандле не найдено; сканирование — в мобильном приложении (help: «Как работать с остатками в мобильном приложении RO App») *(предположение: сканер реализован в mobile, не в web)*.
- Печать: ценники/этикетки товара, этикетки ячеек, акты оприходования/списания, инвентаризационные ведомости.

### 4.19 Отчёты по складу

`/reports/warehouse/*`: **Движение товаров (goods-flow)**, **Остатки (residue)**, **Списания (outcome)**, **Форма учёта остатков (form-of-stock-records)**, **Инвентаризация сроков годности (expiration-inventory)**.

### 4.20 Права (RBAC)

- Раздел «Склад» доступен по `PERMISSION_WAREHOUSE`; каждая вкладка — по своему праву.
- Дополнительно — **права на действия по конкретному складу** (ExtraPermissions: MAKE_INCOME, MAKE_OUTCOME, MAKE_TRANSFER_OUT, MAKE_RETURN, VIEW_STOCK, ADD_TO_SALE, MAKE_TRANSFER и т.д.) и лицензионные фичи (bin locations, reservations, warehouse permissions).
- UI скрывает/дизейблит кнопки по правам; часть действий проверяется и на сервере.

---

## 5. Публичный API (readme.io)

- Документация: **https://roapp.readme.io/** (v2.2), индекс для агентов: **https://roapp.readme.io/llms.txt**.
- API: REST, **Base URL `https://api.roapp.io/v2`**, авторизация **Bearer API key**.
- Складские сущности в публичном API (по индексу):
  - Products: категории, единицы измерения, типы, кастомные поля, продукты, цены, **stock limits** (`/catalog/products/{id}/stock-limits` и лимиты по складам).
  - Assets: группы/бренды/модели/модификации, типы, кастомные поля, **`/assets/warehouses`**, **`/assets/warehouses/{id}`**, **`/assets/warehouses/{id}/bins`**.
- **Движения/документы склада (оприходование, списание, перемещение, инвентаризация, резервы, возвраты) в публичном API v2 в индексе отсутствуют** — т.е. публичный API не даёт полной картины движений; это стоит учитывать при интеграциях QAZRem.
- Внутренние web-эндпоинты (видны в публичном бандле; **не публичный контракт**, только ориентир):
  `/warehouse/get-residues`, `/warehouse/get-entities`, `/warehouse/get-warehouses`, `/warehouse/get-cells`, `/warehouse/get-income-transactions`, `/warehouse/get-outcome-transactions`, `/warehouse/get-move-transactions`, `/warehouse/get-stocktakings`, `/warehouse/get-stocktaking-summary`, `/warehouse/get-goods-flow`, `/warehouse/get-goods-flow-items`, `/warehouse/get-categories-flat`, `/warehouse/get-bundles`, `/warehouse/get-batches`, `/warehouse/create-*`/`update-*`/`delete-*` (документы), `/warehouse/prepare-*` (подготовка данных форм), `/warehouse/print-*` (печать), `/warehouse/generate-barcode`, `/warehouse/reserve`, `/warehouse/move`, `/warehouse/conversions`, `/warehouse/purchase-orders`.

---

## 6. UX-паттерны, которые стоит повторить в QAZRem

1. **Модуль «Склад» = одна страница с вкладками** и вложенными меню для семейств документов (Заказы поставщикам ▾, Возвраты ▾). Пользователь не «прыгает» по разделам — контекст склада сохраняется.
2. **Таблицы как основной интерфейс**: фильтры-пилюли сверху, глобальный поиск в header, настройка колонок, сортировка, resize/drag, сохранение состояния и фильтров per-table. Это дёшево в реализации и сильно повышает скорость работы.
3. **Единый паттерн карточки-справа (drawer)** для товара и документов: список → drawer, без потери контекста таблицы; хлебные ссылки на связанные документы.
4. **Документная модель**: у каждого движения есть документ-основание, номер (`B166`, `I21`), дата, автор, комментарий, печатная форма, статус; связь «документ ↔ связанные документы» (например, заказ поставщику ↔ оприходование ↔ платёж).
5. **Статусы + лента событий**: статусы настраиваемые, смена по правам, лента событий по документу (help: «Дополнительные действия и лента событий в заказе поставщику», «Лента событий перемещения»).
6. **Черновики**: оприходование и инвентаризация поддерживают draft — можно сохранить черновик и вернуться.
7. **Массовые действия с учётом прав и склада**: переместить/списать/продать/удалить/напечатать этикетки/сменить статус; лимит на количество; проверка extra-permission по каждому складу; недоступные действия скрыты.
8. **Семантика доступности**: «В наличии / Зарезервировано / Заказано / Мин. остаток / Доступность» — сразу видно, сколько реально можно продать; резервы исключаются из доступного остатка.
9. **Адресное хранение опционально**: чекбокс «Enable bin locations»; ячейка — минимальная адресуемая единица, дефолтная ячейка склада, печать этикеток ячеек. Включать по фиче-флагу/лицензии.
10. **Настройки склада разбиты на секции** (inventory / product / asset / warehouses) — вместо одной простыни.
11. **Empty states с CTA** и отдельный вариант «ничего не найдено по фильтрам» — снижает беспомощность новых пользователей.
12. **Локализация**: RU + ҚАЗ (казахский) — для QAZRem критично; RO App держит 30 локалей, включая казахский.
13. **Печать и штрихкоды** как first-class: ценники, этикетки товара/ячейки, акты, ведомости; поиск по штрихкоду/QR.
14. **Отчёты по складу** как отдельная подгруппа (движение, остатки, списания, форма учёта, сроки годности).
15. **Алерты**: мин. остаток, срок годности, окончание резерва — отражены в списках и фильтрах; повторить в QAZRem (сейчас частично есть).

---

## 7. Ограничения и предположения

- **Живой UI склада не открывался** — все экраны описаны по production-бандлу и help-скриншотам. Возможны расхождения с реальным поведением конкретного аккаунта (фича-флаги, лицензия, права, настройки компании).
- Названия колонок/фильтров приведены по исходному коду (EN) и RU-i18n; часть переводов может отличаться в зависимости от версии.
- Help-скриншоты — **вторичный источник**, сняты в 2021–2025, часть из них показывает старый набор вкладок.
- Точные дефолтные **статусы** (перемещений, заказов поставщикам, инвентаризаций) — данные компании, в публичном коде отсутствуют; в тексте не выдуманы.
- Наличие камерного сканера штрихкодов в web не подтверждено (помечено как предположение: сканирование — в мобильном приложении).
- Turnstile не обходился; Google-аккаунт не создавался; спам-регистрации не выполнялись.

---

## 8. Список URL

**Приложение / авторизация**
- https://web.roapp.io/ (→ /login)
- https://web.roapp.io/login
- https://web.roapp.io/registration
- https://web.roapp.io/recovery-password
- https://web.roapp.io/orders/table (→ /login)
- https://web.roapp.io/warehouse/residue (→ /login)
- https://web.roapp.io/warehouse/assets
- https://web.roapp.io/warehouse/posting
- https://web.roapp.io/warehouse/outcome
- https://web.roapp.io/warehouse/move
- https://web.roapp.io/warehouse/stocktaking
- https://web.roapp.io/warehouse/supplier-refunds
- https://web.roapp.io/warehouse/client-returns
- https://web.roapp.io/warehouse/conversions
- https://web.roapp.io/warehouse/reserve
- https://web.roapp.io/warehouse/purchase-orders/orders
- https://web.roapp.io/warehouse/purchase-orders/client-backorders
- https://web.roapp.io/warehouse/purchase-orders/products-to-reorder
- https://web.roapp.io/settings/warehouses
- https://web.roapp.io/reports/warehouse/goods-flow

**Публичные ассеты (источник структуры)**
- https://web.roapp.io/static/dist/js/start~35c7f2b5.e494e43c7cc22a61e18e.js (webpack runtime, карта чанков)
- https://web.roapp.io/static/dist/js/start~efc94d12.625c9a1f099874b6a954.js (статусы и др.)
- примеры lazy-чанков: https://web.roapp.io/static/dist/js/32271.6516f0a912db1da23135.js, https://web.roapp.io/static/dist/js/56436.d24ef67d30f4b2eacf02.js (+ `.map`)
- i18n EN: https://store.roapp.io/static/i18n/en/386b4970b68890eb3344e42f2551ca6c/base.json
- i18n RU: https://store.roapp.io/static/i18n/ru/feb265950a745770ff30c71fefd01843/base.json

**Help-центр (вторичный источник)**
- https://help.roapp.io/ru/
- https://help.roapp.io/ru/collections/38060-склад (55 статей)
- https://help.roapp.io/ru/articles/3136424-общие-сведения-о-разделе-склад
- https://help.roapp.io/ru/articles/3138488-работа-с-таблицей-остатков
- https://help.roapp.io/ru/articles/2723087-как-вручную-оприходовать-товары-на-склад
- https://help.roapp.io/ru/articles/2728624-списание-товара
- https://help.roapp.io/ru/articles/2791314-какие-существуют-способы-создания-перемещений-товаров
- https://help.roapp.io/ru/articles/3365608-создание-новой-инвентаризации
- https://help.roapp.io/ru/articles/3365662-проведение-инвентаризации
- https://help.roapp.io/ru/articles/3365693-итоги-и-сведение-инвентаризации
- https://help.roapp.io/ru/articles/12088229-как-работать-с-таблицей-заказов-поставщику
- https://help.roapp.io/ru/articles/13334006-как-работать-с-таблицей-резервов-товаров-на-складе
- https://help.roapp.io/ru/articles/3271191-что-такое-адресное-хранение-товаров
- https://help.roapp.io/ru/articles/3139075-штрихкоды-в-ro-app
- https://help.roapp.io/ru/articles/3933946-поиск-на-складе

**Public API**
- https://roapp.readme.io/
- https://roapp.readme.io/llms.txt
- https://roapp.readme.io/reference/getting-started-with-api
- https://roapp.readme.io/reference/get-warehouses-1
- https://roapp.readme.io/reference/get-warehouse-by-id
- https://roapp.readme.io/reference/get-warehouse-bins-1
- https://roapp.readme.io/reference/get-product-stock-limits

**Маркетинг**
- https://roapp.io/
- https://roapp.io/inventory-management-system-20339/
- https://roapp.io/pricing/
- https://www.youtube.com/@ROAppEMEA

---

## 9. Артефакты

- Auth-скриншоты: `/tmp/roapp-ui/*.png` (см. §3.1).
- Help-скриншоты UI: `/tmp/roapp-ui/help/<article_id>/*.png|gif` (см. §3.2).
- Восстановленные исходники фронтенда: `/tmp/roapp-ui/src/app/js/modern/pages/App/Warehouse/**`, `.../components/Modal/ModalComponents/**`, `.../constants/router.ts`, `.../router/App/configs/warehouse.ts`, `.../pages/App/Settings/Warehouses/**`.
- Скачанные чанки: `/tmp/roapp-ui/alljs/**` (786), `/tmp/roapp-ui/js/**` (50 стартовых), sourcemaps: `/tmp/roapp-ui/maps/**`.
- Временные Playwright-скрипты (не часть проекта): `tmp-roapp-ui-auth.mjs`, `tmp-roapp-ui-auth2.mjs`, `tmp-roapp-ui-net.mjs`, `tmp-roapp-ui-i18n.mjs` в корне QAZRem — можно удалить.
