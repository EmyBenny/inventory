import type { InventoryItem, StockTransaction, Store } from '../types/inventory';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function triggerDownload(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatDateIso(txDate: Date | undefined): { date: string; time: string } {
  if (!txDate) return { date: '', time: '' };
  const iso = txDate.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

export function exportTransactionsCsv(transactions: StockTransaction[], suffix = 'all'): void {
  const headers = [
    'Transaction ID',
    'Date (UTC)',
    'Time (UTC)',
    'Movement Type',
    'Store ID',
    'Store Name',
    'Related Store ID',
    'SKU',
    'Product Name',
    'Category',
    'Quantity',
    'Unit Cost',
    'Unit Selling Price',
    'Tax Amount',
    'Total Amount',
    'Gross Profit',
    'Payment Method',
    'Customer Name',
    'Customer Contact',
    'Reference / Receipt / PO',
    'Notes',
    'Performed By',
  ];

  const rows = transactions.map((tx) => {
    const dt = formatDateIso(tx.createdAt?.toDate());
    return [
      tx.id,
      dt.date,
      dt.time,
      tx.type.toUpperCase(),
      tx.storeId,
      tx.storeName,
      tx.relatedStoreId,
      tx.sku,
      tx.productName,
      tx.category,
      tx.quantity,
      tx.unitCost.toFixed(2),
      tx.unitPrice.toFixed(2),
      (tx.taxAmount ?? 0).toFixed(2),
      tx.totalAmount.toFixed(2),
      tx.grossProfit.toFixed(2),
      tx.paymentMethod,
      tx.customerName || '',
      tx.customerContact || '',
      tx.reference,
      tx.notes,
      tx.performedByName,
    ];
  });

  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(`ledger_transactions_${suffix}_${stamp}.csv`, buildCsvContent(headers, rows));
}

export function exportInventoryValuationCsv(
  inventory: InventoryItem[],
  stores: Store[],
  suffix = 'all',
): void {
  const storeMap = new Map(stores.map((s) => [s.id, s.name]));
  const headers = [
    'Inventory ID',
    'Store ID',
    'Store Name',
    'SKU',
    'Product Name',
    'Brand',
    'Category',
    'Quantity On Hand',
    'Low Stock Threshold',
    'Stock Status',
    'Unit Cost',
    'Unit Retail Price',
    'Total Cost Value',
    'Total Retail Value',
    'Last Updated (UTC)',
  ];

  const rows = inventory.map((item) => {
    const status =
      item.quantity === 0
        ? 'OUT_OF_STOCK'
        : item.quantity <= item.lowStockThreshold
          ? 'LOW_STOCK'
          : 'IN_STOCK';
    return [
      item.id,
      item.storeId,
      storeMap.get(item.storeId) ?? item.storeId,
      item.sku,
      item.productName,
      item.brand,
      item.category,
      item.quantity,
      item.lowStockThreshold,
      status,
      item.costPrice.toFixed(2),
      item.sellingPrice.toFixed(2),
      (item.quantity * item.costPrice).toFixed(2),
      (item.quantity * item.sellingPrice).toFixed(2),
      item.updatedAt ? item.updatedAt.toDate().toISOString() : '',
    ];
  });

  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(`ledger_inventory_valuation_${suffix}_${stamp}.csv`, buildCsvContent(headers, rows));
}

export function exportDailyRevenueCsv(transactions: StockTransaction[], suffix = 'all'): void {
  const dailyMap = new Map<
    string,
    {
      date: string;
      storeName: string;
      storeId: string;
      orders: number;
      unitsSold: number;
      grossRevenue: number;
      taxCollected: number;
      cogs: number;
      grossProfit: number;
    }
  >();

  for (const tx of transactions) {
    if (tx.type !== 'outflow') continue;
    const dateKey = tx.createdAt ? tx.createdAt.toDate().toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const key = `${dateKey}__${tx.storeId}`;
    const existing = dailyMap.get(key) ?? {
      date: dateKey,
      storeName: tx.storeName,
      storeId: tx.storeId,
      orders: 0,
      unitsSold: 0,
      grossRevenue: 0,
      taxCollected: 0,
      cogs: 0,
      grossProfit: 0,
    };
    existing.orders += 1;
    existing.unitsSold += tx.quantity;
    existing.grossRevenue += tx.totalAmount;
    existing.taxCollected += tx.taxAmount ?? 0;
    existing.cogs += tx.unitCost * tx.quantity;
    existing.grossProfit += tx.grossProfit;
    dailyMap.set(key, existing);
  }

  const headers = [
    'Date (UTC)',
    'Store ID',
    'Store Name',
    'Sale Orders',
    'Units Sold',
    'Gross Revenue',
    'Tax Collected',
    'Cost of Goods Sold (COGS)',
    'Gross Profit',
    'Gross Margin %',
  ];

  const rows = Array.from(dailyMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => {
      const margin = d.grossRevenue > 0 ? ((d.grossProfit / d.grossRevenue) * 100).toFixed(1) : '0.0';
      return [
        d.date,
        d.storeId,
        d.storeName,
        d.orders,
        d.unitsSold,
        d.grossRevenue.toFixed(2),
        d.taxCollected.toFixed(2),
        d.cogs.toFixed(2),
        d.grossProfit.toFixed(2),
        `${margin}%`,
      ];
    });

  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(`ledger_daily_revenue_${suffix}_${stamp}.csv`, buildCsvContent(headers, rows));
}
