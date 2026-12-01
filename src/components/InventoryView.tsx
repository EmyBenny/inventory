import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampText, sanitizeSku, validateProductInput } from '../lib/validation';
import {
  CATEGORY_LABELS,
  type Business,
  type InventoryItem,
  type Product,
  type ProductCategory,
  type StaffMember,
  type StaffRole,
  type Store,
} from '../types/inventory';
import type { FlowMode } from './StockFlowModal';

interface InventoryViewProps {
  business: Business | null;
  stores: Store[];
  accessibleStores: Store[];
  products: Product[];
  inventory: InventoryItem[];
  staff: StaffMember;
  effectiveRole: StaffRole;
  activeStoreFilter: string;
  onOpenFlow: (mode: FlowMode, item?: InventoryItem | null) => void;
  onNotify: (msg: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  business,
  stores,
  accessibleStores,
  products,
  inventory,
  staff,
  effectiveRole,
  activeStoreFilter,
  onOpenFlow,
  onNotify,
}) => {
  const canManageCatalog = effectiveRole === 'owner' || effectiveRole === 'manager';
  const currency = business?.currencySymbol || '$';
  const storeMap = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('smartphones');
  const [specs, setSpecs] = useState('');
  const [costPrice, setCostPrice] = useState('500');
  const [sellingPrice, setSellingPrice] = useState('699');
  const [threshold, setThreshold] = useState('4');
  const [initialQty, setInitialQty] = useState('5');
  const [initialStoreId, setInitialStoreId] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory
      .filter((item) => {
        if (activeStoreFilter !== 'all' && item.storeId !== activeStoreFilter) return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (onlyLowStock && item.quantity > item.lowStockThreshold) return false;
        if (q) {
          const hay = `${item.productName} ${item.sku} ${item.brand}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.productName.localeCompare(b.productName));
  }, [inventory, activeStoreFilter, categoryFilter, onlyLowStock, search]);

  const openAddProduct = () => {
    setSku('');
    setName('');
    setBrand('');
    setCategory('smartphones');
    setSpecs('');
    setCostPrice('500');
    setSellingPrice('699');
    setThreshold('4');
    setInitialQty('5');
    setInitialStoreId(
      activeStoreFilter !== 'all' ? activeStoreFilter : accessibleStores[0]?.id ?? '',
    );
    setProductError(null);
    setProductModalOpen(true);
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setProductError(null);

    const cleanSku = sanitizeSku(sku);
    const parsedCost = Number(costPrice);
    const parsedSell = Number(sellingPrice);
    const parsedThreshold = parseInt(threshold, 10);
    const parsedQty = Math.max(0, parseInt(initialQty, 10) || 0);

    const validationErr = validateProductInput({
      sku: cleanSku,
      name,
      brand,
      costPrice: parsedCost,
      sellingPrice: parsedSell,
      defaultLowStockThreshold: parsedThreshold,
    });

    if (validationErr) {
      setProductError(validationErr);
      return;
    }

    if (products.some((p) => p.sku === cleanSku)) {
      setProductError(`SKU ${cleanSku} already exists in your catalog.`);
      return;
    }

    setSavingProduct(true);
    const prodId = `${staff.businessId.slice(0, 18)}_pr_${cleanSku.toLowerCase()}_${Date.now().toString().slice(-4)}`.slice(0, 120);

    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'products', prodId), {
        businessId: staff.businessId,
        sku: cleanSku,
        name: clampText(name, 120),
        brand: clampText(brand, 60),
        category,
        specs: clampText(specs, 160),
        costPrice: parsedCost,
        sellingPrice: parsedSell,
        defaultLowStockThreshold: parsedThreshold,
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      const targetStores = accessibleStores.length > 0 ? accessibleStores : stores;
      for (const st of targetStores) {
        const qtyForStore = st.id === initialStoreId ? parsedQty : 0;
        const invId = `${st.id}__${prodId}`;
        batch.set(doc(db, 'inventory', invId), {
          businessId: staff.businessId,
          storeId: st.id,
          productId: prodId,
          sku: cleanSku,
          productName: clampText(name, 120),
          brand: clampText(brand, 60),
          category,
          quantity: qtyForStore,
          lowStockThreshold: parsedThreshold,
          costPrice: parsedCost,
          sellingPrice: parsedSell,
          updatedByUid: staff.uid,
          updatedAt: now,
        });

        if (qtyForStore > 0) {
          const txId = `tx_init_${Date.now()}_${st.code}`;
          batch.set(doc(db, 'transactions', txId), {
            businessId: staff.businessId,
            type: 'inflow',
            storeId: st.id,
            storeName: st.name,
            relatedStoreId: '',
            productId: prodId,
            sku: cleanSku,
            productName: clampText(name, 120),
            category,
            quantity: qtyForStore,
            unitCost: parsedCost,
            unitPrice: parsedSell,
            taxAmount: 0,
            totalAmount: Number((parsedCost * qtyForStore).toFixed(2)),
            grossProfit: 0,
            paymentMethod: 'supplier_po',
            customerName: '',
            customerContact: '',
            reference: 'INIT-STOCK',
            notes: 'Initial SKU catalog intake',
            performedByUid: staff.uid,
            performedByName: clampText(staff.displayName, 80),
            createdAt: now,
          });
        }
      }

      await batch.commit();
      onNotify(`Added ${name.trim()} (${cleanSku}) across ${targetStores.length} store(s).`);
      setProductModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `products/${prodId}`);
    } finally {
      setSavingProduct(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search phones, laptops, SKU, or brand..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOnlyLowStock((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                onlyLowStock
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Low Stock Only
            </button>

            {canManageCatalog && (
              <button
                type="button"
                onClick={openAddProduct}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Product
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            All Categories
          </button>
          {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                categoryFilter === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <SlidersHorizontal className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-900">No matching inventory items</p>
          <p className="text-xs text-slate-500 mt-1">
            Adjust your search query or category filter, or add a new SKU to the catalog.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden lg:block bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Product &amp; SKU</th>
                  <th className="py-3 px-4">Store</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">On Hand</th>
                  <th className="py-3 px-4 text-right">Threshold</th>
                  {canManageCatalog && <th className="py-3 px-4 text-right">Cost</th>}
                  <th className="py-3 px-4 text-right">Retail Price</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredItems.map((item) => {
                  const store = storeMap.get(item.storeId);
                  const isOut = item.quantity === 0;
                  const isLow = item.quantity > 0 && item.quantity <= item.lowStockThreshold;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{item.productName}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {item.sku} · {item.brand}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {store?.name ?? item.storeId}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {CATEGORY_LABELS[item.category]}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span
                          className={`font-semibold ${
                            isOut ? 'text-red-700' : isLow ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {item.quantity}
                        </span>
                        {(isOut || isLow) && (
                          <span className="block text-[11px] font-sans text-amber-700">
                            {isOut ? 'Out of stock' : 'Low stock'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {item.lowStockThreshold}
                      </td>
                      {canManageCatalog && (
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                          {currency}{item.costPrice.toFixed(2)}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {currency}{item.sellingPrice.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={item.quantity === 0}
                            onClick={() => onOpenFlow('outflow', item)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-35 cursor-pointer whitespace-nowrap"
                          >
                            Sell
                          </button>
                          {canManageCatalog && (
                            <button
                              type="button"
                              onClick={() => onOpenFlow('inflow', item)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              Restock
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="lg:hidden space-y-3">
            {filteredItems.map((item) => {
              const store = storeMap.get(item.storeId);
              const isOut = item.quantity === 0;
              const isLow = item.quantity > 0 && item.quantity <= item.lowStockThreshold;
              return (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{item.productName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {store?.name ?? item.storeId} · {item.sku} · {CATEGORY_LABELS[item.category]}
                      </p>
                    </div>
                    <p className="text-sm font-bold font-mono tabular-nums text-slate-900 shrink-0">
                      {currency}{item.sellingPrice.toFixed(2)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                    <div className="text-xs">
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          isOut ? 'text-red-700' : isLow ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {item.quantity} in stock
                      </span>
                      <span className="text-slate-400"> · min {item.lowStockThreshold}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {canManageCatalog && (
                        <button
                          type="button"
                          onClick={() => onOpenFlow('inflow', item)}
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5 text-blue-700" />
                          Restock
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={item.quantity === 0}
                        onClick={() => onOpenFlow('outflow', item)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Sell
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl max-h-[92vh] flex flex-col">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Add New Hardware SKU</h2>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateProduct(e)} className="p-5 sm:p-6 overflow-y-auto space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU Code</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="APL-IP16-128"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    required
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Apple, Samsung, Dell..."
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="iPhone 16 128GB Ultramarine"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProductCategory)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Specs Summary</label>
                  <input
                    type="text"
                    value={specs}
                    onChange={(e) => setSpecs(e.target.value)}
                    placeholder="128GB · Unlocked"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cost ({currency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Retail ({currency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alert Min</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Initial Stock Store</label>
                  <select
                    value={initialStoreId}
                    onChange={(e) => setInitialStoreId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {accessibleStores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Initial Quantity</label>
                  <input
                    type="number"
                    min={0}
                    value={initialQty}
                    onChange={(e) => setInitialQty(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {productError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {productError}
                </div>
              )}

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="min-h-[48px] px-5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  {savingProduct ? 'Saving SKU...' : 'Save Product & Sync Stores'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
