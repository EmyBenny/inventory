import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { PaymentMethod, ProductCategory, TransactionType } from '../types/inventory';

interface SeedStore {
  slug: string;
  name: string;
  code: string;
  address: string;
  phone: string;
}

interface SeedProduct {
  slug: string;
  sku: string;
  name: string;
  brand: string;
  category: ProductCategory;
  specs: string;
  costPrice: number;
  sellingPrice: number;
  defaultLowStockThreshold: number;
  stockByStore: Record<string, number>;
}

const SEED_STORES: SeedStore[] = [
  {
    slug: 'downtown',
    name: 'Downtown Flagship',
    code: 'DT-01',
    address: '412 Market Street, Suite 100',
    phone: '+1 (415) 555-0142',
  },
  {
    slug: 'westside',
    name: 'Westside Tech Hub',
    code: 'WS-02',
    address: '1890 Sunset Boulevard',
    phone: '+1 (415) 555-0188',
  },
  {
    slug: 'northgate',
    name: 'Northgate Mall Kiosk',
    code: 'NG-03',
    address: '750 Northgate Concourse, Unit K4',
    phone: '+1 (415) 555-0195',
  },
];

const SEED_PRODUCTS: SeedProduct[] = [
  {
    slug: 'iphone16pro_256',
    sku: 'APL-IP16P-256',
    name: 'iPhone 16 Pro 256GB',
    brand: 'Apple',
    category: 'smartphones',
    specs: '256GB · Desert Titanium · Unlocked',
    costPrice: 890,
    sellingPrice: 1099,
    defaultLowStockThreshold: 5,
    stockByStore: { downtown: 11, westside: 3, northgate: 6 },
  },
  {
    slug: 'galaxy_s25u_512',
    sku: 'SAM-S25U-512',
    name: 'Samsung Galaxy S25 Ultra',
    brand: 'Samsung',
    category: 'smartphones',
    specs: '512GB · Titanium Black · Unlocked',
    costPrice: 980,
    sellingPrice: 1299,
    defaultLowStockThreshold: 4,
    stockByStore: { downtown: 8, westside: 4, northgate: 2 },
  },
  {
    slug: 'pixel9pro_256',
    sku: 'GOO-PX9P-256',
    name: 'Google Pixel 9 Pro',
    brand: 'Google',
    category: 'smartphones',
    specs: '256GB · Obsidian · Unlocked',
    costPrice: 740,
    sellingPrice: 999,
    defaultLowStockThreshold: 4,
    stockByStore: { downtown: 7, westside: 5, northgate: 0 },
  },
  {
    slug: 'mbp14_m4_512',
    sku: 'APL-MBP14-M4',
    name: 'MacBook Pro 14" M4',
    brand: 'Apple',
    category: 'laptops',
    specs: '16GB Unified · 512GB SSD · Space Black',
    costPrice: 1280,
    sellingPrice: 1599,
    defaultLowStockThreshold: 3,
    stockByStore: { downtown: 6, westside: 2, northgate: 3 },
  },
  {
    slug: 'xps14_ultra7',
    sku: 'DEL-XPS14-U7',
    name: 'Dell XPS 14 OLED',
    brand: 'Dell',
    category: 'laptops',
    specs: 'Core Ultra 7 · 32GB · 1TB NVMe',
    costPrice: 1320,
    sellingPrice: 1699,
    defaultLowStockThreshold: 3,
    stockByStore: { downtown: 4, westside: 5, northgate: 1 },
  },
  {
    slug: 'thinkpad_x1c',
    sku: 'LEN-X1C-G12',
    name: 'ThinkPad X1 Carbon Gen 12',
    brand: 'Lenovo',
    category: 'laptops',
    specs: 'Core Ultra 7 · 16GB · 512GB SSD',
    costPrice: 1180,
    sellingPrice: 1499,
    defaultLowStockThreshold: 3,
    stockByStore: { downtown: 5, westside: 3, northgate: 2 },
  },
  {
    slug: 'ipad_air_m3',
    sku: 'APL-IPA-M3-128',
    name: 'iPad Air 11" M3',
    brand: 'Apple',
    category: 'tablets',
    specs: '128GB · Wi-Fi · Starlight',
    costPrice: 460,
    sellingPrice: 599,
    defaultLowStockThreshold: 5,
    stockByStore: { downtown: 9, westside: 6, northgate: 4 },
  },
  {
    slug: 'airpods_pro2',
    sku: 'APL-APP2-USBC',
    name: 'AirPods Pro (2nd Gen USB-C)',
    brand: 'Apple',
    category: 'accessories',
    specs: 'Active Noise Cancellation · MagSafe Case',
    costPrice: 168,
    sellingPrice: 249,
    defaultLowStockThreshold: 8,
    stockByStore: { downtown: 18, westside: 7, northgate: 12 },
  },
  {
    slug: 'anker_100w_gan',
    sku: 'ANK-GAN-100W',
    name: 'Anker Prime 100W GaN Charger',
    brand: 'Anker',
    category: 'accessories',
    specs: '3-Port USB-C / USB-A · Foldable',
    costPrice: 38,
    sellingPrice: 74,
    defaultLowStockThreshold: 10,
    stockByStore: { downtown: 24, westside: 15, northgate: 8 },
  },
  {
    slug: 'samsung_t9_2tb',
    sku: 'SAM-T9-2TB',
    name: 'Samsung T9 Portable SSD 2TB',
    brand: 'Samsung',
    category: 'accessories',
    specs: '2000MB/s USB 3.2 Gen 2x2 · Black',
    costPrice: 135,
    sellingPrice: 219,
    defaultLowStockThreshold: 6,
    stockByStore: { downtown: 10, westside: 4, northgate: 7 },
  },
  {
    slug: 'oled_ip15p_part',
    sku: 'PRT-IP15P-OLED',
    name: 'iPhone 15 Pro OLED Assembly',
    brand: 'OEM Service',
    category: 'parts',
    specs: '120Hz ProMotion Service Replacement Panel',
    costPrice: 145,
    sellingPrice: 279,
    defaultLowStockThreshold: 5,
    stockByStore: { downtown: 8, westside: 3, northgate: 2 },
  },
  {
    slug: 'nvme_gen4_1tb',
    sku: 'WD-SN850X-1TB',
    name: 'WD Black SN850X 1TB NVMe',
    brand: 'Western Digital',
    category: 'parts',
    specs: 'PCIe Gen4 M.2 2280 · Laptop Upgrade',
    costPrice: 64,
    sellingPrice: 109,
    defaultLowStockThreshold: 6,
    stockByStore: { downtown: 14, westside: 9, northgate: 5 },
  },
];

interface SeedTxSpec {
  type: TransactionType;
  storeSlug: string;
  productSlug: string;
  quantity: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerContact: string;
  reference: string;
  notes: string;
}

const SEED_TRANSACTIONS: SeedTxSpec[] = [
  {
    type: 'outflow',
    storeSlug: 'downtown',
    productSlug: 'iphone16pro_256',
    quantity: 2,
    paymentMethod: 'card',
    customerName: 'Daniel Okafor',
    customerContact: '+1 (415) 555-0241',
    reference: 'POS-9041',
    notes: 'Retail counter sale with 1-year hardware warranty',
  },
  {
    type: 'outflow',
    storeSlug: 'downtown',
    productSlug: 'mbp14_m4_512',
    quantity: 1,
    paymentMethod: 'bank_transfer',
    customerName: 'Northstar Creative LLC',
    customerContact: 'billing@northstar.studio',
    reference: 'POS-9042',
    notes: 'Studio workstation purchase',
  },
  {
    type: 'outflow',
    storeSlug: 'westside',
    productSlug: 'airpods_pro2',
    quantity: 3,
    paymentMethod: 'mobile_pay',
    customerName: 'Maya Lin',
    customerContact: '+1 (415) 555-0891',
    reference: 'POS-9043',
    notes: 'Walk-in accessory bundle',
  },
  {
    type: 'inflow',
    storeSlug: 'downtown',
    productSlug: 'anker_100w_gan',
    quantity: 15,
    paymentMethod: 'supplier_po',
    customerName: '',
    customerContact: '',
    reference: 'PO-2026-441',
    notes: 'Weekly distributor restock',
  },
  {
    type: 'outflow',
    storeSlug: 'westside',
    productSlug: 'galaxy_s25u_512',
    quantity: 2,
    paymentMethod: 'card',
    customerName: 'Carlos Mendez',
    customerContact: 'carlos.m@example.com',
    reference: 'POS-9034',
    notes: 'Flagship Android upgrade',
  },
  {
    type: 'outflow',
    storeSlug: 'northgate',
    productSlug: 'ipad_air_m3',
    quantity: 2,
    paymentMethod: 'card',
    customerName: 'Claire Bennett',
    customerContact: '+1 (415) 555-0719',
    reference: 'POS-9035',
    notes: 'Student tablet order',
  },
  {
    type: 'outflow',
    storeSlug: 'downtown',
    productSlug: 'xps14_ultra7',
    quantity: 1,
    paymentMethod: 'card',
    customerName: 'Kieran Patel',
    customerContact: 'kieran.patel@example.com',
    reference: 'POS-9021',
    notes: 'Developer laptop sale',
  },
  {
    type: 'inflow',
    storeSlug: 'westside',
    productSlug: 'pixel9pro_256',
    quantity: 6,
    paymentMethod: 'supplier_po',
    customerName: '',
    customerContact: '',
    reference: 'PO-2026-438',
    notes: 'Carrier unlocked batch intake',
  },
];

export async function seedStarterShopData(
  businessId: string,
  uid: string,
  displayName: string,
  taxRatePct = 0,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    const storeIdMap = new Map<string, { id: string; name: string }>();
    for (const store of SEED_STORES) {
      const storeId = `${businessId}_st_${store.slug}`.slice(0, 120);
      storeIdMap.set(store.slug, { id: storeId, name: store.name });
      batch.set(doc(db, 'stores', storeId), {
        businessId,
        name: store.name,
        code: store.code,
        address: store.address,
        phone: store.phone,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    const prodMap = new Map<string, SeedProduct & { id: string }>();
    for (const product of SEED_PRODUCTS) {
      const prodId = `${businessId}_pr_${product.slug}`.slice(0, 120);
      prodMap.set(product.slug, { ...product, id: prodId });
      batch.set(doc(db, 'products', prodId), {
        businessId,
        sku: product.sku,
        name: product.name,
        brand: product.brand,
        category: product.category,
        specs: product.specs,
        costPrice: product.costPrice,
        sellingPrice: product.sellingPrice,
        defaultLowStockThreshold: product.defaultLowStockThreshold,
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      for (const store of SEED_STORES) {
        const storeMeta = storeIdMap.get(store.slug)!;
        const invId = `${storeMeta.id}__${prodId}`;
        batch.set(doc(db, 'inventory', invId), {
          businessId,
          storeId: storeMeta.id,
          productId: prodId,
          sku: product.sku,
          productName: product.name,
          brand: product.brand,
          category: product.category,
          quantity: product.stockByStore[store.slug] ?? 0,
          lowStockThreshold: product.defaultLowStockThreshold,
          costPrice: product.costPrice,
          sellingPrice: product.sellingPrice,
          updatedByUid: uid,
          updatedAt: now,
        });
      }
    }

    SEED_TRANSACTIONS.forEach((tx, index) => {
      const prod = prodMap.get(tx.productSlug);
      const storeMeta = storeIdMap.get(tx.storeSlug);
      if (!prod || !storeMeta) return;
      const isOutflow = tx.type === 'outflow';
      const subtotal = isOutflow ? prod.sellingPrice * tx.quantity : prod.costPrice * tx.quantity;
      const taxAmount = isOutflow ? Number(((subtotal * taxRatePct) / 100).toFixed(2)) : 0;
      const totalAmount = Number((subtotal + taxAmount).toFixed(2));
      const grossProfit = isOutflow ? Number(((prod.sellingPrice - prod.costPrice) * tx.quantity).toFixed(2)) : 0;

      batch.set(doc(db, 'transactions', `${businessId}_seed_tx_${index + 1}_${Date.now()}`.slice(0, 120)), {
        businessId,
        type: tx.type,
        storeId: storeMeta.id,
        storeName: storeMeta.name,
        relatedStoreId: '',
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        category: prod.category,
        quantity: tx.quantity,
        unitCost: prod.costPrice,
        unitPrice: prod.sellingPrice,
        taxAmount,
        totalAmount,
        grossProfit,
        paymentMethod: tx.paymentMethod,
        customerName: tx.customerName,
        customerContact: tx.customerContact,
        reference: tx.reference,
        notes: tx.notes,
        performedByUid: uid,
        performedByName: displayName,
        createdAt: now,
      });
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'stores,products,inventory,transactions');
  }
}
