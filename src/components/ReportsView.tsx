import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Receipt,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  exportDailyRevenueCsv,
  exportInventoryValuationCsv,
  exportTransactionsCsv,
} from '../lib/csv';
import {
  CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  ROLE_LABELS,
  type Business,
  type InventoryItem,
  type ProductCategory,
  type StaffMember,
  type StaffRole,
  type StockTransaction,
  type Store,
} from '../types/inventory';

interface ReportsViewProps {
  business: Business | null;
  stores: Store[];
  inventory: InventoryItem[];
  transactions: StockTransaction[];
  staffList: StaffMember[];
  effectiveRole: StaffRole;
  activeStoreFilter: string;
  onChangeStoreFilter?: (storeId: string) => void;
  onOpenDocument: (tx: StockTransaction) => void;
  onNotify: (msg: string) => void;
}

type DateWindow = 'today' | '7d' | '30d' | 'all';
type MovementFilter = 'all' | 'outflow' | 'inflow' | 'transfer';

interface RepBreakdown {
  uid: string;
  name: string;
  roleLabel: string;
  orders: number;
  units: number;
  revenue: number;
  profit: number;
  tax: number;
  sales: StockTransaction[];
}

interface StoreBreakdown {
  store: Store;
  orders: number;
  units: number;
  revenue: number;
  profit: number;
  tax: number;
  reps: RepBreakdown[];
  sales: StockTransaction[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  business,
  stores,
  inventory,
  transactions,
  staffList,
  effectiveRole,
  activeStoreFilter,
  onChangeStoreFilter,
  onOpenDocument,
  onNotify,
}) => {
  const canSeeMargins = effectiveRole === 'owner' || effectiveRole === 'manager';
  const canExportCsv = effectiveRole === 'owner' || effectiveRole === 'manager';
  const currency = business?.currencySymbol || '$';

  const [dateWindow, setDateWindow] = useState<DateWindow>('7d');
  const [movementFilter, setMovementFilter] = useState<MovementFilter>('all');
  const [repFilter, setRepFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Store & rep drill-down UI states
  const [collapsedStores, setCollapsedStores] = useState<Record<string, boolean>>({});
  const [expandedRepKeys, setExpandedRepKeys] = useState<Record<string, boolean>>({});
  const [expandedStoreSales, setExpandedStoreSales] = useState<Record<string, boolean>>({});

  const staffMap = useMemo(() => new Map(staffList.map((m) => [m.uid, m])), [staffList]);

  const dateFilteredTx = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);

    return transactions.filter((tx) => {
      const txDate = tx.createdAt?.toDate() ?? new Date();
      if (dateWindow === 'today') {
        if (txDate.toISOString().slice(0, 10) !== todayStr) return false;
      } else if (dateWindow === '7d') {
        if (now - txDate.getTime() > 7 * 86_400_000) return false;
      } else if (dateWindow === '30d') {
        if (now - txDate.getTime() > 30 * 86_400_000) return false;
      }
      return true;
    });
  }, [transactions, dateWindow]);

  const availableReps = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffList) {
      map.set(s.uid, s.displayName);
    }
    for (const tx of transactions) {
      if (!map.has(tx.performedByUid)) {
        map.set(tx.performedByUid, tx.performedByName);
      }
    }
    return Array.from(map.entries())
      .map(([uid, name]) => ({ uid, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [staffList, transactions]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();

    return dateFilteredTx.filter((tx) => {
      if (activeStoreFilter !== 'all' && tx.storeId !== activeStoreFilter) return false;
      if (repFilter !== 'all' && tx.performedByUid !== repFilter) return false;
      if (movementFilter === 'outflow' && tx.type !== 'outflow') return false;
      if (movementFilter === 'inflow' && tx.type !== 'inflow') return false;
      if (movementFilter === 'transfer' && tx.type !== 'transfer_in' && tx.type !== 'transfer_out') {
        return false;
      }
      if (q) {
        const hay = `${tx.productName} ${tx.sku} ${tx.reference} ${tx.customerName} ${tx.performedByName} ${tx.storeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dateFilteredTx, activeStoreFilter, repFilter, movementFilter, search]);

  const storeBreakdowns = useMemo<StoreBreakdown[]>(() => {
    if (!canSeeMargins) return [];

    const visibleStores =
      activeStoreFilter === 'all'
        ? stores
        : stores.filter((s) => s.id === activeStoreFilter);

    return visibleStores
      .map((store) => {
        const storeSales = dateFilteredTx.filter(
          (tx) => tx.storeId === store.id && tx.type === 'outflow',
        );

        const repMap = new Map<string, RepBreakdown>();

        // Include assigned staff members (when Owner has staffList) even if 0 sales in period
        for (const member of staffList) {
          if (member.role === 'owner' || member.assignedStoreIds.includes(store.id)) {
            repMap.set(member.uid, {
              uid: member.uid,
              name: member.displayName,
              roleLabel: ROLE_LABELS[member.role],
              orders: 0,
              units: 0,
              revenue: 0,
              profit: 0,
              tax: 0,
              sales: [],
            });
          }
        }

        let revenue = 0;
        let profit = 0;
        let tax = 0;
        let units = 0;

        for (const tx of storeSales) {
          revenue += tx.totalAmount;
          profit += tx.grossProfit;
          tax += tx.taxAmount || 0;
          units += tx.quantity;

          const staffMember = staffMap.get(tx.performedByUid);
          const existingRep = repMap.get(tx.performedByUid) ?? {
            uid: tx.performedByUid,
            name: tx.performedByName,
            roleLabel: staffMember ? ROLE_LABELS[staffMember.role] : 'Sales Rep',
            orders: 0,
            units: 0,
            revenue: 0,
            profit: 0,
            tax: 0,
            sales: [],
          };

          existingRep.orders += 1;
          existingRep.units += tx.quantity;
          existingRep.revenue += tx.totalAmount;
          existingRep.profit += tx.grossProfit;
          existingRep.tax += tx.taxAmount || 0;
          existingRep.sales.push(tx);
          repMap.set(tx.performedByUid, existingRep);
        }

        const reps = Array.from(repMap.values())
          .filter((r) => r.orders > 0 || staffList.some((m) => m.uid === r.uid && m.active))
          .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));

        return {
          store,
          orders: storeSales.length,
          units,
          revenue,
          profit,
          tax,
          reps,
          sales: storeSales,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || a.store.name.localeCompare(b.store.name));
  }, [canSeeMargins, stores, activeStoreFilter, dateFilteredTx, staffList, staffMap]);

  const summary = useMemo(() => {
    let grossRevenue = 0;
    let grossProfit = 0;
    let totalInflowSpend = 0;
    let unitsSold = 0;
    let saleOrders = 0;

    const byCategory = new Map<ProductCategory, number>();
    const dailyRows = new Map<
      string,
      { date: string; orders: number; units: number; revenue: number; profit: number }
    >();

    for (const tx of filteredTx) {
      const dateStr = tx.createdAt
        ? tx.createdAt.toDate().toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
      if (tx.type === 'outflow') {
        grossRevenue += tx.totalAmount;
        grossProfit += tx.grossProfit;
        unitsSold += tx.quantity;
        saleOrders += 1;
        byCategory.set(tx.category, (byCategory.get(tx.category) ?? 0) + tx.totalAmount);

        const row = dailyRows.get(dateStr) ?? {
          date: dateStr,
          orders: 0,
          units: 0,
          revenue: 0,
          profit: 0,
        };
        row.orders += 1;
        row.units += tx.quantity;
        row.revenue += tx.totalAmount;
        row.profit += tx.grossProfit;
        dailyRows.set(dateStr, row);
      } else if (tx.type === 'inflow') {
        totalInflowSpend += tx.totalAmount;
      }
    }

    const categoriesSorted = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1]);
    const dailySorted = Array.from(dailyRows.values()).sort((a, b) => b.date.localeCompare(a.date));

    return {
      grossRevenue,
      grossProfit,
      marginPct: grossRevenue > 0 ? (grossProfit / grossRevenue) * 100 : 0,
      avgOrderValue: saleOrders > 0 ? grossRevenue / saleOrders : 0,
      totalInflowSpend,
      unitsSold,
      saleOrders,
      categoriesSorted,
      dailySorted,
    };
  }, [filteredTx]);

  const handleExportAll = () => {
    const suffix = activeStoreFilter === 'all' ? 'all_stores' : activeStoreFilter;
    exportTransactionsCsv(filteredTx, suffix);
    exportDailyRevenueCsv(filteredTx, suffix);
    const scopedInv =
      activeStoreFilter === 'all'
        ? inventory
        : inventory.filter((i) => i.storeId === activeStoreFilter);
    exportInventoryValuationCsv(scopedInv, stores, suffix);
    onNotify('Downloaded 3 accounting CSV files (Transactions, Daily Revenue, Inventory Valuation).');
  };

  const toggleStoreCollapse = (storeId: string) => {
    setCollapsedStores((prev) => ({ ...prev, [storeId]: !prev[storeId] }));
  };

  const toggleRepSales = (storeId: string, repUid: string) => {
    const key = `${storeId}__${repUid}`;
    setExpandedRepKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllStoreSales = (storeId: string) => {
    setExpandedStoreSales((prev) => ({ ...prev, [storeId]: !prev[storeId] }));
  };

  const formatTxTime = (tx: StockTransaction) =>
    tx.createdAt
      ? tx.createdAt.toDate().toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Just now';

  return (
    <div className="space-y-5">
      {/* Top Filter & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
              ] as [DateWindow, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDateWindow(val)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  dateWindow === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                ['all', 'All Flow'],
                ['outflow', 'Sales'],
                ['inflow', 'Restocks'],
                ['transfer', 'Transfers'],
              ] as [MovementFilter, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setMovementFilter(val)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  movementFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {canExportCsv && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                exportDailyRevenueCsv(filteredTx, activeStoreFilter);
                onNotify('Exported Daily Revenue CSV.');
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Daily Revenue CSV
            </button>
            <button
              type="button"
              onClick={handleExportAll}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export All CSVs
            </button>
          </div>
        )}
      </div>

      {/* Period Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1">Period Revenue</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {currency}{summary.grossRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.saleOrders} orders · {summary.unitsSold} units
          </p>
        </div>

        {canSeeMargins ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500 mb-1">Gross Profit</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {currency}{summary.grossProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {summary.marginPct.toFixed(1)}% average margin
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500 mb-1">Average Order Value</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
              {currency}{summary.avgOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-xs text-slate-500 mt-1">Per counter checkout</p>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1">Avg Order Value</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {currency}{summary.avgOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across hardware &amp; accessories</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 mb-1">Stock Inflow Spend</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {currency}{summary.totalInflowSpend.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-1">Supplier PO intake value</p>
        </div>
      </div>

      {/* Store & Sales Representative Drill-Down (Owner & Manager) */}
      {canSeeMargins && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Sales by Store &amp; Sales Representative
              </h2>
              <p className="text-xs text-slate-500">
                Inspect every sale per retail location and per sales representative under each store
              </p>
            </div>
            {activeStoreFilter !== 'all' && onChangeStoreFilter && stores.length > 1 && (
              <button
                type="button"
                onClick={() => onChangeStoreFilter('all')}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start sm:self-auto cursor-pointer whitespace-nowrap"
              >
                Show All {stores.length} Stores
              </button>
            )}
          </div>

          {storeBreakdowns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
              No retail locations configured yet.
            </div>
          ) : (
            <div className="space-y-4">
              {storeBreakdowns.map((sb) => {
                const isCollapsed = Boolean(collapsedStores[sb.store.id]);
                const showAllStoreSales = Boolean(expandedStoreSales[sb.store.id]);
                const storeMargin = sb.revenue > 0 ? (sb.profit / sb.revenue) * 100 : 0;

                return (
                  <div
                    key={sb.store.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                  >
                    {/* Store Header */}
                    <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100">
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5 text-slate-700" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-slate-900 truncate">
                            {sb.store.name}
                          </h3>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {sb.store.code} · {sb.reps.length} sales rep(s) · {sb.orders} orders · {sb.units} units sold
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4">
                        <div className="flex items-center gap-5">
                          <div>
                            <p className="text-[11px] text-slate-500">Store Revenue</p>
                            <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                              {currency}{sb.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Gross Profit</p>
                            <p className="text-base font-bold font-mono tabular-nums text-emerald-700">
                              {currency}{sb.profit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              <span className="text-xs font-normal text-slate-500 ml-1">
                                ({storeMargin.toFixed(0)}%)
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleAllStoreSales(sb.store.id)}
                            className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                              showAllStoreSales
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            All Store Sales ({sb.sales.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStoreCollapse(sb.store.id)}
                            aria-label={isCollapsed ? `Expand ${sb.store.name}` : `Collapse ${sb.store.name}`}
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                          >
                            {isCollapsed ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronUp className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Reps Under Store + Store Sales Drill-Down */}
                    {!isCollapsed && (
                      <div className="p-4 sm:p-5 space-y-5">
                        {/* All Store Sales Table (when toggled) */}
                        {showAllStoreSales && (
                          <div className="pb-4 border-b border-slate-200 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-semibold text-slate-800">
                                Every Sale Recorded at {sb.store.name} ({sb.sales.length})
                              </p>
                              <button
                                type="button"
                                onClick={() => toggleAllStoreSales(sb.store.id)}
                                className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Hide
                              </button>
                            </div>
                            {sb.sales.length === 0 ? (
                              <p className="text-xs text-slate-500 py-3">
                                No sales recorded at {sb.store.name} in this date window.
                              </p>
                            ) : (
                              <div className="divide-y divide-slate-100">
                                {sb.sales.map((tx) => (
                                  <div
                                    key={tx.id}
                                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-slate-900 truncate">
                                        {tx.productName}{' '}
                                        <span className="font-mono text-xs text-slate-500">({tx.sku})</span>
                                      </p>
                                      <p className="text-xs text-slate-500">
                                        Rep: <span className="font-medium text-slate-700">{tx.performedByName}</span> ·{' '}
                                        {tx.customerName || 'Walk-in Customer'} ·{' '}
                                        {PAYMENT_METHOD_LABELS[tx.paymentMethod]} · {tx.reference || 'No ref'} ·{' '}
                                        {formatTxTime(tx)}
                                      </p>
                                    </div>
                                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                      <div className="sm:text-right">
                                        <p className="text-xs font-semibold font-mono tabular-nums text-slate-900">
                                          {tx.quantity} units · {currency}{tx.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </p>
                                        <p className="text-[11px] font-mono tabular-nums text-emerald-700">
                                          +{currency}{tx.grossProfit.toFixed(2)} profit
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => onOpenDocument(tx)}
                                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                        Receipt / Invoice
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sales Representatives List under this Store */}
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700">
                            Sales Representatives at {sb.store.name}
                          </p>
                          {sb.reps.length === 0 ? (
                            <p className="text-xs text-slate-500 py-3">
                              No sales representative activity recorded at {sb.store.name} for this period.
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-100">
                              {sb.reps.map((rep) => {
                                const repKey = `${sb.store.id}__${rep.uid}`;
                                const isRepOpen = Boolean(expandedRepKeys[repKey]);
                                const sharePct = sb.revenue > 0 ? (rep.revenue / sb.revenue) * 100 : 0;

                                return (
                                  <div key={rep.uid} className="py-3 space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                      <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                          <UserCheck className="w-4 h-4 text-slate-700" />
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-sm font-semibold text-slate-900 truncate">
                                            {rep.name}
                                          </p>
                                          <p className="text-xs text-slate-500 tabular-nums">
                                            {rep.roleLabel} · {rep.orders} orders · {rep.units} units ·{' '}
                                            {sharePct.toFixed(0)}% of branch sales
                                          </p>
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0 shrink-0">
                                        <div className="sm:text-right">
                                          <p className="text-sm font-bold font-mono tabular-nums text-slate-900">
                                            {currency}{rep.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                          </p>
                                          <p className="text-[11px] font-mono tabular-nums text-emerald-700">
                                            +{currency}{rep.profit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} profit
                                          </p>
                                        </div>

                                        <button
                                          type="button"
                                          disabled={rep.sales.length === 0}
                                          onClick={() => toggleRepSales(sb.store.id, rep.uid)}
                                          className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                                            isRepOpen
                                              ? 'bg-slate-900 text-white border-slate-900'
                                              : 'border-slate-200 text-slate-800 hover:bg-slate-50'
                                          }`}
                                        >
                                          {isRepOpen ? 'Hide Sales' : `View Sales (${rep.sales.length})`}
                                        </button>
                                      </div>
                                    </div>

                                    {/* Individual Sales Made by This Representative Under This Store */}
                                    {isRepOpen && rep.sales.length > 0 && (
                                      <div className="pl-3 sm:pl-11 pt-1">
                                        <div className="rounded-xl bg-slate-50 border border-slate-200 divide-y divide-slate-200/70 px-3.5">
                                          {rep.sales.map((sale) => (
                                            <div
                                              key={sale.id}
                                              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                            >
                                              <div className="min-w-0">
                                                <p className="text-xs font-semibold text-slate-900 truncate">
                                                  {sale.productName}{' '}
                                                  <span className="font-mono font-normal text-slate-500">
                                                    ({sale.sku})
                                                  </span>
                                                </p>
                                                <p className="text-[11px] text-slate-500 tabular-nums">
                                                  {formatTxTime(sale)} · {sale.customerName || 'Walk-in Customer'} ·{' '}
                                                  {PAYMENT_METHOD_LABELS[sale.paymentMethod]} ·{' '}
                                                  {sale.reference || 'No ref'}
                                                </p>
                                              </div>
                                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                                <div className="sm:text-right">
                                                  <p className="text-xs font-semibold font-mono tabular-nums text-slate-900">
                                                    {sale.quantity} × {currency}{sale.unitPrice.toFixed(2)} = {currency}{sale.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                  </p>
                                                  <p className="text-[11px] font-mono tabular-nums text-emerald-700">
                                                    Tax {currency}{(sale.taxAmount || 0).toFixed(2)} · +{currency}{sale.grossProfit.toFixed(2)} profit
                                                  </p>
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() => onOpenDocument(sale)}
                                                  className="min-h-[36px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                                >
                                                  <Receipt className="w-3.5 h-3.5" />
                                                  Receipt
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Daily Sales & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <h3 className="text-base font-semibold text-slate-900 mb-4">Daily Sales Report</h3>
          {summary.dailySorted.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No sales recorded in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Units</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                    {canSeeMargins && <th className="py-2.5 pl-3 text-right">Profit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.dailySorted.map((row) => (
                    <tr key={row.date}>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">{row.date}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.orders}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.units}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {currency}{row.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      {canSeeMargins && (
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-emerald-700">
                          {currency}{row.profit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <h3 className="text-base font-semibold text-slate-900 mb-4">Revenue by Hardware Category</h3>
          {summary.categoriesSorted.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No category sales yet.</p>
          ) : (
            <div className="space-y-4">
              {summary.categoriesSorted.map(([cat, amount]) => {
                const pct = summary.grossRevenue > 0 ? (amount / summary.grossRevenue) * 100 : 0;
                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{CATEGORY_LABELS[cat]}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {currency}{amount.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ({pct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{ width: `${Math.max(4, pct)}%` }}
                        className="h-full bg-slate-900 rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full Stock & Sales Ledger */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Stock &amp; Sales Ledger</h3>
            <p className="text-xs text-slate-500">
              Filter by branch or sales representative, or click Receipt / Invoice on any sale
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {canSeeMargins && stores.length > 1 && onChangeStoreFilter && (
              <select
                aria-label="Filter ledger by store"
                value={activeStoreFilter}
                onChange={(e) => onChangeStoreFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">All Stores ({stores.length})</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            )}

            {canSeeMargins && (
              <select
                aria-label="Filter ledger by sales representative"
                value={repFilter}
                onChange={(e) => setRepFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">All Sales Reps ({availableReps.length})</option>
                {availableReps.map((rep) => (
                  <option key={rep.uid} value={rep.uid}>
                    {rep.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SKU, customer, rep..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>
          </div>
        </div>

        {filteredTx.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">No transactions match the active filters.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredTx.slice(0, 100).map((tx) => {
              const isOut = tx.type === 'outflow' || tx.type === 'transfer_out';
              const dt = formatTxTime(tx);
              return (
                <div key={tx.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                      {isOut ? (
                        <ArrowUpRight className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4 text-blue-700" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {tx.productName} <span className="font-mono text-xs text-slate-500">({tx.sku})</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {tx.type.replace('_', ' ').toUpperCase()} · {tx.storeName} ·{' '}
                        {PAYMENT_METHOD_LABELS[tx.paymentMethod]} · {tx.reference || 'No ref'}
                        {tx.customerName ? ` · ${tx.customerName}` : ''} · {dt}
                      </p>
                      {tx.notes && <p className="text-xs text-slate-400 mt-0.5">{tx.notes}</p>}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0 shrink-0">
                    <div className="sm:text-right">
                      <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                        {isOut ? '-' : '+'}{tx.quantity} units · {currency}{tx.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                      <p className="text-xs text-slate-500">
                        By {tx.performedByName}
                        {canSeeMargins && tx.type === 'outflow'
                          ? ` · +${currency}${tx.grossProfit.toFixed(2)} profit`
                          : ''}
                      </p>
                    </div>
                    {tx.type === 'outflow' && (
                      <button
                        type="button"
                        onClick={() => onOpenDocument(tx)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Receipt / Invoice
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
