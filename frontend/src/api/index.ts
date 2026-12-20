// ═══════════════════════════════════════════════════════════
// API — единая точка входа
// Импортируй как: import { getOrders, type Order } from '../api'
// ═══════════════════════════════════════════════════════════

export { request, buildQuery } from './client';

export { type UserInfo, type LoginResponse, login, logout } from './auth';

export { type Client, getClients, getClient } from './clients';

export { type Device, type SearchResult, search } from './search';

export {
  type CatalogItem, type CatalogEntry, type CatalogListResponse,
  type ImeiSearchResult, type CatalogDirectory,
  searchDeviceCatalog, getCatalog, getCatalogDirectory, createCatalogEntry,
  updateCatalogEntry, deleteCatalogEntry, importCatalog,
  searchDeviceByImei,
} from './catalog';

export {
  type Order, type OrderListResponse, type OrderDetail,
  type CreateOrderInput, type AvailableStatus, type Reservation,
  getOrders, getOrder, getOrderStatuses, getOrderCommissions, type CommissionResult, type CommissionLine,
  getOrderEvents, addOrderComment, type OrderEvent,
  getOrderFiles, uploadOrderFile, deleteOrderFile, orderFileUrl, type OrderFile,
  createOrder, deleteOrder, updateOrder, updateOrderStatus,
  assignPartToOrder, deleteOrderPart,
  assignServiceToOrder, deleteOrderService,
  reservePart, getReservations, cancelReservation,
} from './orders';

export {
  type Part, type PartMovement, type PartStockLocation, type CreatePartInput, type Tag,
  getPart, getParts, getStock, getPartHistory, writeoffPart, getPartsSummary, getPartMovements,
  createPart, updatePart, receivePart, deletePart, correctPart, transferPart,
  getTags, createTag, deleteTag,
} from './parts';

export {
  type StockDocumentType, type StockDocumentStatus, type StockDocument,
  type StockDocumentItem, type StockDocumentEvent, type StockDocumentItemInput,
  type CreateStockDocumentInput, type PartBatchStock,
  DOC_TYPE_LABELS, getStockDocuments, getStockDocument, createStockDocument,
  updateStockDocument, postStockDocument, receiveStockDocument, cancelStockDocument, getPartBatches,
} from './stockDocuments';

export {
  type FinanceReport, type CreatePaymentInput,
  type MasterPayout, type MasterPayoutsResponse,
  getFinanceReport, getMasterPayouts,
  createPayment, deletePayment, updatePayment, refundPayment, getRefunds,
} from './finance';

export {
  getMasters, getAllUsers,
  type UserCreateInput, type UserUpdateInput,
  createUser, updateUser, deleteUser,
} from './users';

export {
  type SettingsData,
  getSettings, createPaymentMethod, deletePaymentMethod,
  createExpenseCategory, deleteExpenseCategory,
} from './settings';

export {
  type Supplier, type CreateSupplierInput,
  getSuppliers, createSupplier, updateSupplier, deleteSupplier, returnToSupplier,
} from './suppliers';

export {
  type Location,
  getLocations, createLocation, updateLocation, deleteLocation,
} from './locations';

export {
  type OrderGroup,
  getOrderGroups, createOrderGroup, updateOrderGroup, deleteOrderGroup,
} from './order-groups';

export {
  type Service,
  getServices, createService, updateService, deleteService,
} from './services';

export {
  type PrintTemplate, type PrintTemplateListItem, type TemplateVariable,
  getPrintTemplates, getPrintTemplate, getTemplateVariables,
  createPrintTemplate, updatePrintTemplate, deletePrintTemplate,
  previewPrintTemplate, samplePreviewPrintTemplate,
} from './print-templates';

export {
  type CompanyAccount, type CashTransfer, type AccountTransaction,
  type CashOperation,
  getAccounts, createAccount, updateAccount,
  getAccountTransactions, getTransfers, createTransfer,
  createCashOperation,
} from './accounts';
