import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  PackageCheck,
  Plus,
  Receipt,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  type Business,
  type InventoryItem,
  type StaffRole,
  type StockTransaction,
  type Store,
} from '../types/inventory';
import type { FlowMode } from './StockFlowModal';

interface OverviewViewProps {
  business: Business | null;
  stores: Store[];
  inventory: InventoryItem[];
  transactions: StockTransaction[];
  effectiveRole: StaffRole;
  activeStoreFilter: string;
  loading: boolean;
  onOpenFlow: (mode: FlowMode, item?: InventoryItem | null) => void;
  onOpenDocument: (tx: StockTransaction) => void;
  onInspectStoreSales?: (storeId: string) => void;
  onSeedStarterData?: () => Promise<void>;
  seeding?: boolean;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  business,
  stores,
  inventory,
  transactions,
  effectiveRole,
  activeStoreFilter,
  loading,
  onOpenFlow,
  onOpenDocument,
  onInspectStoreSales,
  onSeedStarterData,
  seeding,
}) => {
  const canSeeMargins = effectiveRole === 'owner' || effectiveRole === 'manager';
  const currency = business?.currencySymbol || '$';
  const storeMap = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);

  const filteredInventory = useMemo(
    () =>
      activeStoreFilter === 'all'
        ? inventory
        : inventory.filter((item) => item.storeId === activeStoreFilter),
    [inventory, activeStoreFilter],
  );

  const filteredTransactions = useMemo(
    () =>
      activeStoreFilter === 'all'
        ? transactions
        : transactions.filter((tx) => tx.storeId === activeStoreFilter),
    [transactions, activeStoreFilter],
  );

  const todayStr = new Date().toISOString().slice(0, 10);

  const metrics = useMemo(() => {
    let todayRevenue = 0;
    let todayProfit = 0;
    let todayUnitsSold = 0;
    let todayOrders = 0;
    let todayInflowUnits = 0;

    for (const tx of filteredTransactions) {
      const txDay = tx.createdAt ? tx.createdAt.toDate().toISOString().slice(0, 10) : todayStr;
      if (txDay === todayStr) {
        if (tx.type === 'outflow') {
          todayRevenue += tx.totalAmount;
          todayProfit += tx.grossProfit;
          todayUnitsSold += tx.quantity;
          todayOrders += 1;
        } else if (tx.type === 'inflow') {
          todayInflowUnits += tx.quantity;
        }
      }
    }

    let totalUnits = 0;
    let totalRetailVal = 0;
    const lowStockItems: InventoryItem[] = [];

    for (const item of filteredInventory) {
      totalUnits += item.quantity;
      totalRetailVal += item.quantity * item.sellingPrice;
      if (item.quantity <= item.lowStockThreshold) {
        lowStockItems.push(item);
      }
    }

    lowStockItems.sort((a, b) => a.quantity - b.quantity);

    return {
      todayRevenue,
      todayProfit,
      todayMargin: todayRevenue > 0 ? (todayProfit / todayRevenue) * 100 : 0,
      todayUnitsSold,
      todayOrders,
      todayInflowUnits,
      totalUnits,
      totalRetailVal,
      lowStockItems,
    };
  }, [filteredTransactions, filteredInventory, todayStr]);

  const sevenDaySeries = useMemo(() => {
    const days: { date: string; label: string; revenue: number; profit: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      days.push({ date: iso, label, revenue: 0, profit: 0 });
    }
    const dayMap = new Map(days.map((d) => [d.date, d]));
    for (const tx of filteredTransactions) {
      if (tx.type !== 'outflow') continue;
      const iso = tx.createdAt ? tx.createdAt.toDate().toISOString().slice(0, 10) : todayStr;
      const bucket = dayMap.get(iso);
      if (bucket) {
        bucket.revenue += tx.totalAmount;
        bucket.profit += tx.grossProfit;
      }
    }
    return days;
  }, [filteredTransactions, todayStr]);

  const maxRevenue = Math.max(100, ...sevenDaySeries.map((d) => d.revenue));

  const storeSummary = useMemo(() => {
    return stores
      .filter((s) => activeStoreFilter === 'all' || s.id === activeStoreFilter)
      .map((store) => {
        const items = inventory.filter((i) => i.storeId === store.id);
        const units = items.reduce((sum, i) => sum + i.quantity, 0);
        const alerts = items.filter((i) => i.quantity <= i.lowStockThreshold).length;
        const todaySales = transactions.filter(
          (tx) =>
            tx.storeId === store.id &&
            tx.type === 'outflow' &&
            (tx.createdAt ? tx.createdAt.toDate().toISOString().slice(0, 10) : todayStr) === todayStr,
        );
        const revenue = todaySales.reduce((sum, tx) => sum + tx.totalAmount, 0);
        const repTotals = new Map<string, { name: string; total: number }>();
        for (const tx of todaySales) {
          const prev = repTotals.get(tx.performedByUid) ?? { name: tx.performedByName, total: 0 };
          prev.total += tx.totalAmount;
          repTotals.set(tx.performedByUid, prev);
        }
        const activeReps = Array.from(repTotals.values()).sort((a, b) => b.total - a.total);
        return {
          store,
          units,
          alerts,
          revenue,
          orders: todaySales.length,
          activeReps,
          skuCount: items.length,
        };
      });
  }, [stores, inventory, transactions, activeStoreFilter, todayStr]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (stores.length === 0 && onSeedStarterData && effectiveRole === 'owner') {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto my-8">
        <PackageCheck className="w-10 h-10 text-blue-700 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">
          Initialize {business?.companyName || 'Your Shop'}
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Your business workspace is connected. Load a ready-to-use phone and computer shop catalog with 3 branches, 12 SKUs, low-stock alerts, and sample sales—or add your own locations in Team &amp; Cloud.
        </p>
        <button
          type="button"
          onClick={() => void onSeedStarterData()}
          disabled={seeding}
          className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          {seeding ? 'Setting up stores & catalog...' : 'Load Starter Phone & PC Shop Data'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Today&apos;s Revenue</p>
          <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
            {currency}{metrics.todayRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            {metrics.todayOrders} orders · {metrics.todayUnitsSold} units sold
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">
            {canSeeMargins ? "Today's Gross Profit" : "Today's Restock Inflow"}
          </p>
          {canSeeMargins ? (
            <>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-emerald-700">
                {currency}{metrics.todayProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                {metrics.todayMargin.toFixed(1)}% gross margin
              </p>
            </>
          ) : (
            <>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {metrics.todayInflowUnits}
              </p>
              <p className="text-xs text-slate-500 mt-1.5">Units received today</p>
            </>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Live Stock On Hand</p>
          <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
            {metrics.totalUnits.toLocaleString('en-US')}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            {canSeeMargins
              ? `${currency}${metrics.totalRetailVal.toLocaleString('en-US', { maximumFractionDigits: 0 })} retail value`
              : `${filteredInventory.length} tracked SKUs`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-xs font-medium text-slate-500">Low-Stock Alerts</p>
            {metrics.lowStockItems.length > 0 && (
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            )}
          </div>
          <p
            className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
              metrics.lowStockItems.length > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {metrics.lowStockItems.length}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {metrics.lowStockItems.length === 0 ? 'All thresholds nominal' : 'Items at or below threshold'}
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">7-Day Sales Revenue</h2>
              <p className="text-xs text-slate-500">
                Real-time outflow across {activeStoreFilter === 'all' ? 'all locations' : storeMap.get(activeStoreFilter)?.name}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-900 inline-block" />
                Revenue
              </span>
              {canSeeMargins && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  Gross Profit
                </span>
              )}
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <div className="min-w-[420px]">
              <div className="grid grid-cols-7 gap-3 items-end h-48 pt-4 border-b border-slate-100">
                {sevenDaySeries.map((day) => {
                  const revHeight = Math.max(4, Math.round((day.revenue / maxRevenue) * 100));
                  const profHeight = Math.max(0, Math.round((day.profit / maxRevenue) * 100));
                  return (
                    <div key={day.date} className="flex flex-col items-center h-full justify-end">
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 mb-1.5">
                        {day.revenue > 0 ? `${currency}${Math.round(day.revenue).toLocaleString()}` : `${currency}0`}
                      </span>
                      <div className="w-full max-w-[42px] flex items-end justify-center gap-1 h-32">
                        <div
                          style={{ height: `${revHeight}%` }}
                          className="w-1/2 bg-slate-900 rounded-t-sm transition-all"
                          title={`${day.label}: ${currency}${day.revenue.toFixed(2)} revenue`}
                        />
                        {canSeeMargins && (
                          <div
                            style={{ height: `${Math.max(day.profit > 0 ? 4 : 0, profHeight)}%` }}
                            className="w-1/2 bg-emerald-600 rounded-t-sm transition-all"
                            title={`${day.label}: ${currency}${day.profit.toFixed(2)} profit`}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-7 gap-3 pt-2.5 text-center">
                {sevenDaySeries.map((day) => (
                  <span key={day.date} className="text-xs font-medium text-slate-500">
                    {day.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Automated Reorder Alerts</h2>
              <p className="text-xs text-slate-500">Live threshold monitoring</p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-amber-700">
              {metrics.lowStockItems.length} flagged
            </span>
          </div>

          {metrics.lowStockItems.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
              <PackageCheck className="w-8 h-8 text-emerald-700 mb-2" />
              <p className="text-sm font-medium text-slate-900">Inventory levels healthy</p>
              <p className="text-xs text-slate-500 mt-1">
                No SKUs are currently below their reorder threshold.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 overflow-y-auto max-h-72 pr-1">
              {metrics.lowStockItems.slice(0, 8).map((item) => {
                const store = storeMap.get(item.storeId);
                const isOut = item.quantity === 0;
                return (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {item.productName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {store?.name ?? item.storeId} · Min {item.lowStockThreshold} ·{' '}
                        <span className={isOut ? 'text-red-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {isOut ? 'Out of stock' : `${item.quantity} left`}
                        </span>
                      </p>
                    </div>
                    {canSeeMargins && (
                      <button
                        type="button"
                        onClick={() => onOpenFlow('inflow', item)}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Restock
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Retail Locations</h2>
              {canSeeMargins && (
                <p className="text-xs text-slate-500">Select a branch to inspect store &amp; rep sales</p>
              )}
            </div>
            <span className="text-xs text-slate-500">{storeSummary.length} active</span>
          </div>
          <div className="divide-y divide-slate-100">
            {storeSummary.map(({ store, units, alerts, revenue, orders, activeReps, skuCount }) => (
              <div key={store.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-slate-700" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{store.name}</p>
                    <p className="text-xs text-slate-500 truncate tabular-nums">
                      {store.code} · {skuCount} SKUs · {units} units
                      {alerts > 0 ? ` · ${alerts} low` : ''}
                    </p>
                    {canSeeMargins && activeReps.length > 0 && (
                      <p className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                        Today: {orders} orders · {activeReps.map((r) => `${r.name} (${currency}${Math.round(r.total).toLocaleString()})`).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                      {currency}{revenue.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </p>
                    <p className="text-[11px] text-slate-400">Today</p>
                  </div>
                  {canSeeMargins && onInspectStoreSales && (
                    <button
                      type="button"
                      onClick={() => onInspectStoreSales(store.id)}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      Sales
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Inflow &amp; Outflow</h2>
              <p className="text-xs text-slate-500">Issue branded receipts or invoices on any sale</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenFlow('outflow')}
              className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Quick Sale
            </button>
          </div>

          {filteredTransactions.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No stock movements recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTransactions.slice(0, 7).map((tx) => {
                const isOutflow = tx.type === 'outflow' || tx.type === 'transfer_out';
                return (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                        {isOutflow ? (
                          <ArrowUpRight className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4 text-blue-700" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {tx.productName}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {tx.type === 'outflow'
                            ? 'Sale'
                            : tx.type === 'inflow'
                              ? 'Restock'
                              : tx.type === 'transfer_out'
                                ? 'Transfer Out'
                                : 'Transfer In'}{' '}
                          · {tx.storeName} · {CATEGORY_LABELS[tx.category]} · {tx.reference || 'No ref'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                          {isOutflow ? '-' : '+'}{tx.quantity} · {currency}{tx.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {tx.performedByName}
                        </p>
                      </div>
                      {tx.type === 'outflow' && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(tx)}
                          title="Generate Receipt or Invoice"
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Receipt</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
