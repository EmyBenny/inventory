import type { Timestamp } from 'firebase/firestore';

export type ProductCategory = 'smartphones' | 'laptops' | 'tablets' | 'accessories' | 'parts';

export type StaffRole = 'owner' | 'manager' | 'associate';

export type TransactionType = 'inflow' | 'outflow' | 'transfer_in' | 'transfer_out';

export type PaymentMethod =
  | 'card'
  | 'cash'
  | 'bank_transfer'
  | 'mobile_pay'
  | 'supplier_po'
  | 'internal_transfer';

export interface Business {
  id: string;
  ownerUid: string;
  companyName: string;
  tagline: string;
  registrationNumber: string;
  email: string;
  phone: string;
  website: string;
  headquartersAddress: string;
  currencySymbol: string;
  taxRatePct: number;
  invoicePrefix: string;
  receiptPrefix: string;
  paymentTerms: string;
  warrantyNote: string;
  footerNote: string;
  logoDataUrl: string;
  signaturePath: string;
  signatoryName: string;
  signatoryTitle: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Store {
  id: string;
  businessId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Product {
  id: string;
  businessId: string;
  sku: string;
  name: string;
  brand: string;
  category: ProductCategory;
  specs: string;
  costPrice: number;
  sellingPrice: number;
  defaultLowStockThreshold: number;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface InventoryItem {
  id: string;
  businessId: string;
  storeId: string;
  productId: string;
  sku: string;
  productName: string;
  brand: string;
  category: ProductCategory;
  quantity: number;
  lowStockThreshold: number;
  costPrice: number;
  sellingPrice: number;
  updatedByUid: string;
  updatedAt?: Timestamp | null;
}

export interface StockTransaction {
  id: string;
  businessId: string;
  type: TransactionType;
  storeId: string;
  storeName: string;
  relatedStoreId: string;
  productId: string;
  sku: string;
  productName: string;
  category: ProductCategory;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  taxAmount: number;
  totalAmount: number;
  grossProfit: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerContact: string;
  reference: string;
  notes: string;
  performedByUid: string;
  performedByName: string;
  createdAt?: Timestamp | null;
}

export interface StaffMember {
  id: string;
  uid: string;
  businessId: string;
  email: string;
  displayName: string;
  role: StaffRole;
  assignedStoreIds: string[];
  active: boolean;
  claimedInviteCode: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StaffInvite {
  id: string;
  businessId: string;
  code: string;
  role: 'manager' | 'associate';
  assignedStoreIds: string[];
  note: string;
  createdByUid: string;
  used: boolean;
  usedByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BackupManifest {
  id: string;
  businessId: string;
  title: string;
  createdByUid: string;
  createdByName: string;
  storeCount: number;
  productCount: number;
  inventoryCount: number;
  transactionCount: number;
  totalUnits: number;
  totalInventoryValue: number;
  createdAt?: Timestamp | null;
}

export interface BackupRecord {
  id: string;
  kind: 'store' | 'product' | 'inventory' | 'transaction';
  originalId: string;
  payload: Record<string, unknown>;
  createdAt?: Timestamp | null;
}

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  smartphones: 'Smartphones',
  laptops: 'Laptops & PCs',
  tablets: 'Tablets',
  accessories: 'Accessories',
  parts: 'Repair Parts',
};

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  associate: 'Sales Associate',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: 'Card Terminal',
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  mobile_pay: 'Mobile Pay',
  supplier_po: 'Supplier PO',
  internal_transfer: 'Store Transfer',
};
