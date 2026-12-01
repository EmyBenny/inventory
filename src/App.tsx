/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings2,
  Store as StoreIcon,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { seedStarterShopData } from './lib/seedData';
import { AuthScreen } from './components/AuthScreen';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventoryView } from './components/InventoryView';
import { OperationsView } from './components/OperationsView';
import { OverviewView } from './components/OverviewView';
import { ReportsView } from './components/ReportsView';
import { StockFlowModal, type FlowMode } from './components/StockFlowModal';
import {
  ROLE_LABELS,
  type BackupManifest,
  type Business,
  type InventoryItem,
  type Product,
  type StaffInvite,
  type StaffMember,
  type StaffRole,
  type StockTransaction,
  type Store,
} from './types/inventory';

type ActiveTab = 'overview' | 'inventory' | 'reports' | 'operations';

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [staffProfile, setStaffProfile] = useState<StaffMember | null>(null);
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [previewRole, setPreviewRole] = useState<StaffRole | null>(null);

  const [business, setBusiness] = useState<Business | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [backups, setBackups] = useState<BackupManifest[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [activeStoreFilter, setActiveStoreFilter] = useState<string>('all');
  const [seeding, setSeeding] = useState(false);

  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [flowMode, setFlowMode] = useState<FlowMode>('outflow');
  const [flowInitialItem, setFlowInitialItem] = useState<InventoryItem | null>(null);
  const [documentTx, setDocumentTx] = useState<StockTransaction | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 1. Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      setPreviewRole(null);

      if (!firebaseUser) {
        setStaffProfile(null);
        setStaffLoaded(true);
        setBusiness(null);
        setStores([]);
        setProducts([]);
        setInventory([]);
        setTransactions([]);
        setStaffList([]);
        setInvites([]);
        setBackups([]);
      } else {
        setStaffLoaded(false);
      }
    });
    return () => unsub();
  }, []);

  // 2. Live listener on current user's staff profile
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = onSnapshot(
      doc(db, 'staff', user.uid),
      (snap) => {
        if (snap.exists()) {
          setStaffProfile({
            id: snap.id,
            ...(snap.data() as Omit<StaffMember, 'id'>),
          });
        } else {
          setStaffProfile(null);
        }
        setStaffLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `staff/${user.uid}`);
      },
    );
    return () => unsub();
  }, [authReady, user]);

  // 3. Real-time multi-tenant business & store listeners
  useEffect(() => {
    if (!authReady || !user || !staffProfile || !staffProfile.businessId || !staffProfile.active) {
      setDataLoading(false);
      return;
    }

    const bizId = staffProfile.businessId;
    setDataLoading(true);
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', bizId),
        (snap) => {
          if (snap.exists()) {
            setBusiness({ id: snap.id, ...(snap.data() as Omit<Business, 'id'>) });
          } else {
            setBusiness(null);
          }
        },
        (error) => handleFirestoreError(error, OperationType.GET, `businesses/${bizId}`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'stores'), where('businessId', '==', bizId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Store, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name));
          setStores(list);
          setDataLoading(false);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'stores'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'products'), where('businessId', '==', bizId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name));
          setProducts(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'products'),
      ),
    );

    const isOwnerAccount = staffProfile.role === 'owner';
    const isManagerOrOwner = isOwnerAccount || staffProfile.role === 'manager';
    const assigned = staffProfile.assignedStoreIds.slice(0, 10);

    if (isOwnerAccount || assigned.length > 0) {
      const invQuery = isOwnerAccount
        ? query(collection(db, 'inventory'), where('businessId', '==', bizId))
        : query(
            collection(db, 'inventory'),
            where('businessId', '==', bizId),
            where('storeId', 'in', assigned),
          );

      unsubs.push(
        onSnapshot(
          invQuery,
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<InventoryItem, 'id'>),
            }));
            setInventory(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'inventory'),
        ),
      );
    } else {
      setInventory([]);
    }

    if (isManagerOrOwner || assigned.length > 0) {
      const txQuery = isManagerOrOwner
        ? query(
            collection(db, 'transactions'),
            where('businessId', '==', bizId),
            orderBy('createdAt', 'desc'),
            limit(500),
          )
        : query(
            collection(db, 'transactions'),
            where('businessId', '==', bizId),
            where('storeId', 'in', assigned),
            orderBy('createdAt', 'desc'),
            limit(250),
          );

      unsubs.push(
        onSnapshot(
          txQuery,
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StockTransaction, 'id'>),
            }));
            setTransactions(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'transactions'),
        ),
      );
    } else {
      setTransactions([]);
    }

    if (isOwnerAccount) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'staff'), where('businessId', '==', bizId)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))
              .sort((a, b) => a.displayName.localeCompare(b.displayName));
            setStaffList(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'staff'),
        ),
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'invites'), where('businessId', '==', bizId)),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StaffInvite, 'id'>),
            }));
            setInvites(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'invites'),
        ),
      );
    }

    if (isOwnerAccount || staffProfile.role === 'manager') {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'backups'),
            where('businessId', '==', bizId),
            orderBy('createdAt', 'desc'),
            limit(30),
          ),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<BackupManifest, 'id'>),
            }));
            setBackups(list);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'backups'),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, staffProfile]);

  const actualRole: StaffRole = staffProfile?.role ?? 'associate';
  const effectiveRole: StaffRole =
    actualRole === 'owner' && previewRole ? previewRole : actualRole;

  const accessibleStores = useMemo(() => {
    if (!staffProfile) return [];
    if (staffProfile.role === 'owner') return stores;
    return stores.filter((s) => staffProfile.assignedStoreIds.includes(s.id));
  }, [stores, staffProfile]);

  const headerStores = useMemo(() => {
    if (!staffProfile) return [];
    if (effectiveRole === 'owner' || effectiveRole === 'manager') return stores;
    return accessibleStores;
  }, [staffProfile, effectiveRole, stores, accessibleStores]);

  useEffect(() => {
    if (!staffProfile) return;
    if (effectiveRole === 'associate' && accessibleStores.length === 1) {
      setActiveStoreFilter(accessibleStores[0].id);
    } else if (
      activeStoreFilter !== 'all' &&
      !headerStores.some((s) => s.id === activeStoreFilter)
    ) {
      setActiveStoreFilter('all');
    }
  }, [staffProfile, effectiveRole, accessibleStores, headerStores, activeStoreFilter]);

  const lowStockCount = useMemo(
    () =>
      inventory.filter(
        (item) =>
          (activeStoreFilter === 'all' || item.storeId === activeStoreFilter) &&
          item.quantity <= item.lowStockThreshold,
      ).length,
    [inventory, activeStoreFilter],
  );

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to complete Google sign-in.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSeedStarterData = async () => {
    if (!staffProfile) return;
    setSeeding(true);
    try {
      await seedStarterShopData(
        staffProfile.businessId,
        staffProfile.uid,
        staffProfile.displayName,
        business?.taxRatePct ?? 0,
      );
      notify('Loaded 3 retail locations, 12 hardware SKUs, and sample transactions.');
    } finally {
      setSeeding(false);
    }
  };

  const openFlow = (mode: FlowMode, item: InventoryItem | null = null) => {
    setFlowMode(mode);
    setFlowInitialItem(item);
    setFlowModalOpen(true);
  };

  if (!authReady || (user && !staffLoaded)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Connecting to cloud inventory...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        mode="signin"
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        authError={authError}
        isSigningIn={isSigningIn}
      />
    );
  }

  if (!staffProfile || !staffProfile.businessId) {
    return (
      <AuthScreen
        mode="onboarding"
        userUid={user.uid}
        userEmail={user.email}
        userName={user.displayName}
        legacyStaffDoc={staffProfile}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        authError={authError}
        isSigningIn={isSigningIn}
      />
    );
  }

  if (!staffProfile.active) {
    return (
      <AuthScreen
        mode="suspended"
        userUid={user.uid}
        userEmail={user.email}
        userName={user.displayName}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        authError={authError}
        isSigningIn={isSigningIn}
      />
    );
  }

  const showOperationsTab = effectiveRole === 'owner' || effectiveRole === 'manager' || actualRole === 'owner';
  const brandTitle = business?.companyName || 'Techne Ledger';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center gap-3 border-b border-slate-100">
          {business?.logoDataUrl ? (
            <img
              src={business.logoDataUrl}
              alt={brandTitle}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-contain border border-slate-200 shrink-0"
            />
          ) : null}
          <span className="text-base font-bold tracking-tight text-slate-900 truncate">
            {brandTitle}
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            Overview
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors cursor-pointer ${
              activeTab === 'inventory'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-3">
              <Boxes className="w-4 h-4 shrink-0" />
              Inventory
            </span>
            {lowStockCount > 0 && (
              <span
                className={`text-xs font-mono tabular-nums font-semibold ${
                  activeTab === 'inventory' ? 'text-amber-300' : 'text-amber-700'
                }`}
              >
                {lowStockCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            Sales &amp; Invoices
          </button>

          {showOperationsTab && (
            <button
              type="button"
              onClick={() => setActiveTab('operations')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                activeTab === 'operations'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Settings2 className="w-4 h-4 shrink-0" />
              Brand, Team &amp; Cloud
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="px-2">
            <p className="text-sm font-semibold text-slate-900 truncate">
              {staffProfile.displayName}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {ROLE_LABELS[effectiveRole]}
              {previewRole ? ' (Preview)' : ''} · {accessibleStores.length} store(s)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="no-print flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-8">
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {business?.logoDataUrl ? (
              <img
                src={business.logoDataUrl}
                alt={brandTitle}
                referrerPolicy="no-referrer"
                className="lg:hidden w-7 h-7 rounded-lg object-contain border border-slate-200 shrink-0"
              />
            ) : null}
            <span className="lg:hidden text-base font-bold tracking-tight text-slate-900 truncate">
              {brandTitle}
            </span>
            <span className="hidden lg:inline text-sm font-semibold text-slate-900 whitespace-nowrap">
              {activeTab === 'overview'
                ? 'Store Overview'
                : activeTab === 'inventory'
                  ? 'Multi-Store Inventory'
                  : activeTab === 'reports'
                    ? 'Daily Revenue, Sales & Receipts'
                    : 'Branding, Team, Backups & CSV Exports'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative flex items-center">
              <StoreIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <select
                aria-label="Filter by store location"
                value={activeStoreFilter}
                onChange={(e) => setActiveStoreFilter(e.target.value)}
                className="min-h-[38px] lg:min-h-[40px] pl-8 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 max-w-[140px] sm:max-w-[200px] truncate focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {(effectiveRole === 'owner' || effectiveRole === 'manager' || headerStores.length > 1) && (
                  <option value="all">All Locations ({headerStores.length})</option>
                )}
                {headerStores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => openFlow('outflow')}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {effectiveRole === 'associate' ? 'Quick Sale' : 'Record Flow'}
            </button>
          </div>
        </header>

        {previewRole && (
          <div className="bg-slate-900 text-white px-4 sm:px-6 lg:px-8 py-2 text-xs flex items-center justify-between gap-4">
            <span>
              Previewing <strong>{ROLE_LABELS[previewRole]}</strong> permissions
            </span>
            <button
              type="button"
              onClick={() => setPreviewRole(null)}
              className="underline font-semibold cursor-pointer whitespace-nowrap"
            >
              Return to Owner View
            </button>
          </div>
        )}

        {toast && (
          <div className="fixed top-16 right-4 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {staffProfile.role !== 'owner' && accessibleStores.length === 0 && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              Your account is active, but no retail branch has been assigned yet. Ask your Business Owner to assign you to a store location.
            </span>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              business={business}
              stores={stores}
              inventory={inventory}
              transactions={transactions}
              effectiveRole={effectiveRole}
              activeStoreFilter={activeStoreFilter}
              loading={dataLoading}
              onOpenFlow={openFlow}
              onOpenDocument={(tx) => setDocumentTx(tx)}
              onInspectStoreSales={(storeId) => {
                setActiveStoreFilter(storeId);
                setActiveTab('reports');
              }}
              onSeedStarterData={handleSeedStarterData}
              seeding={seeding}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              business={business}
              stores={stores}
              accessibleStores={accessibleStores}
              products={products}
              inventory={inventory}
              staff={staffProfile}
              effectiveRole={effectiveRole}
              activeStoreFilter={activeStoreFilter}
              onOpenFlow={openFlow}
              onNotify={notify}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              business={business}
              stores={stores}
              inventory={inventory}
              transactions={transactions}
              staffList={staffList}
              effectiveRole={effectiveRole}
              activeStoreFilter={activeStoreFilter}
              onChangeStoreFilter={setActiveStoreFilter}
              onOpenDocument={(tx) => setDocumentTx(tx)}
              onNotify={notify}
            />
          )}

          {activeTab === 'operations' && showOperationsTab && (
            <OperationsView
              business={business}
              stores={stores}
              products={products}
              inventory={inventory}
              transactions={transactions}
              staffList={staffList}
              invites={invites}
              backups={backups}
              currentStaff={staffProfile}
              actualRole={actualRole}
              previewRole={previewRole}
              onSetPreviewRole={setPreviewRole}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb-Zone Navigation Bar (64px) */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`flex flex-col items-center justify-center h-full cursor-pointer ${
            activeTab === 'overview' ? 'text-slate-900 font-semibold' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[10px] mt-1">Overview</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`flex flex-col items-center justify-center h-full cursor-pointer ${
            activeTab === 'inventory' ? 'text-slate-900 font-semibold' : 'text-slate-500'
          }`}
        >
          <Boxes className="w-5 h-5" />
          <span className="text-[10px] mt-1">Stock</span>
        </button>

        <button
          type="button"
          onClick={() => openFlow('outflow')}
          className="flex flex-col items-center justify-center h-full text-blue-700 font-semibold cursor-pointer"
        >
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('reports')}
          className={`flex flex-col items-center justify-center h-full cursor-pointer ${
            activeTab === 'reports' ? 'text-slate-900 font-semibold' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[10px] mt-1">Sales</span>
        </button>

        {showOperationsTab ? (
          <button
            type="button"
            onClick={() => setActiveTab('operations')}
            className={`flex flex-col items-center justify-center h-full cursor-pointer ${
              activeTab === 'operations' ? 'text-slate-900 font-semibold' : 'text-slate-500'
            }`}
          >
            <Settings2 className="w-5 h-5" />
            <span className="text-[10px] mt-1">Manage</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex flex-col items-center justify-center h-full text-slate-500 cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
            <span className="text-[10px] mt-1">Sign Out</span>
          </button>
        )}
      </nav>

      {/* Stock Inflow / Outflow / Transfer Modal */}
      <StockFlowModal
        open={flowModalOpen}
        initialMode={flowMode}
        initialInventoryItem={flowInitialItem}
        business={business}
        stores={stores}
        accessibleStores={accessibleStores}
        products={products}
        inventory={inventory}
        staff={staffProfile}
        effectiveRole={effectiveRole}
        activeStoreFilter={activeStoreFilter}
        onClose={() => setFlowModalOpen(false)}
        onSuccess={notify}
        onGenerateReceipt={(tx) => setDocumentTx(tx)}
      />

      {/* Branded Receipt & Invoice Generator Modal (Available to Every User) */}
      <DocumentPreviewModal
        open={Boolean(documentTx)}
        transaction={documentTx}
        business={business}
        stores={stores}
        onClose={() => setDocumentTx(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
