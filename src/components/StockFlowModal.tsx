import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Receipt, X } from 'lucide-react';
import { doc, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampText } from '../lib/validation';
import {
  PAYMENT_METHOD_LABELS,
  type Business,
  type InventoryItem,
  type PaymentMethod,
  type Product,
  type StaffMember,
  type StaffRole,
  type StockTransaction,
  type Store,
} from '../types/inventory';

export type FlowMode = 'outflow' | 'inflow' | 'transfer';

interface StockFlowModalProps {
  open: boolean;
  initialMode: FlowMode;
  initialInventoryItem?: InventoryItem | null;
  business: Business | null;
  stores: Store[];
  accessibleStores: Store[];
  products: Product[];
  inventory: InventoryItem[];
  staff: StaffMember;
  effectiveRole: StaffRole;
  activeStoreFilter: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onGenerateReceipt: (tx: StockTransaction) => void;
}

export const StockFlowModal: React.FC<StockFlowModalProps> = ({
  open,
  initialMode,
  initialInventoryItem,
  business,
  stores,
  accessibleStores,
  products,
  inventory,
  staff,
  effectiveRole,
  activeStoreFilter,
  onClose,
  onSuccess,
  onGenerateReceipt,
}) => {
  const canInflowOrTransfer = effectiveRole === 'owner' || effectiveRole === 'manager';
  const currency = business?.currencySymbol || '$';
  const taxRatePct = business?.taxRatePct ?? 0;

  const [mode, setMode] = useState<FlowMode>(initialMode);
  const [storeId, setStoreId] = useState<string>('');
  const [targetStoreId, setTargetStoreId] = useState<string>('');
  const [productId, setProductId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<string>('');
  const [unitCost, setUnitCost] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerContact, setCustomerContact] = useState<string>('');
  const [reference, setReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [openReceiptAfter, setOpenReceiptAfter] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const safeMode = !canInflowOrTransfer ? 'outflow' : initialMode;
    setMode(safeMode);
    setErrorMsg(null);
    setQuantity(1);
    setCustomerName('');
    setCustomerContact('');
    setReference('');
    setNotes('');
    setOpenReceiptAfter(true);
    setPaymentMethod(safeMode === 'inflow' ? 'supplier_po' : safeMode === 'transfer' ? 'internal_transfer' : 'card');

    const defaultStore =
      initialInventoryItem?.storeId ||
      (activeStoreFilter !== 'all' ? activeStoreFilter : accessibleStores[0]?.id) ||
      '';
    setStoreId(defaultStore);

    const otherStore = stores.find((s) => s.id !== defaultStore && s.active)?.id || '';
    setTargetStoreId(otherStore);

    const defaultProdId = initialInventoryItem?.productId || products[0]?.id || '';
    setProductId(defaultProdId);
  }, [open, initialMode, initialInventoryItem, canInflowOrTransfer, activeStoreFilter, accessibleStores, stores, products]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  const currentInventory = useMemo(
    () => inventory.find((item) => item.storeId === storeId && item.productId === productId) ?? null,
    [inventory, storeId, productId],
  );

  useEffect(() => {
    if (selectedProduct) {
      setUnitPrice(String(currentInventory?.sellingPrice ?? selectedProduct.sellingPrice));
      setUnitCost(String(currentInventory?.costPrice ?? selectedProduct.costPrice));
    }
  }, [selectedProduct, currentInventory]);

  if (!open) return null;

  const parsedQty = Math.max(1, Math.floor(Number(quantity) || 0));
  const parsedPrice = Math.max(0, Number(unitPrice) || 0);
  const parsedCost = Math.max(0, Number(unitCost) || 0);
  const availableQty = currentInventory?.quantity ?? 0;

  const subtotalAmount = (mode === 'outflow' ? parsedPrice : parsedCost) * parsedQty;
  const computedTax = mode === 'outflow' ? Number(((subtotalAmount * taxRatePct) / 100).toFixed(2)) : 0;
  const computedTotal = Number((subtotalAmount + computedTax).toFixed(2));

  const handleModeChange = (nextMode: FlowMode) => {
    if (!canInflowOrTransfer && nextMode !== 'outflow') return;
    setMode(nextMode);
    setErrorMsg(null);
    setPaymentMethod(
      nextMode === 'inflow' ? 'supplier_po' : nextMode === 'transfer' ? 'internal_transfer' : 'card',
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!storeId || !selectedProduct) {
      setErrorMsg('Select both a store location and a product.');
      return;
    }
    if (parsedQty < 1 || parsedQty > 100000) {
      setErrorMsg('Quantity must be between 1 and 100,000.');
      return;
    }
    if ((mode === 'outflow' || mode === 'transfer') && parsedQty > availableQty) {
      setErrorMsg(`Insufficient stock at this location (${availableQty} units available).`);
      return;
    }
    if (mode === 'transfer' && (!targetStoreId || targetStoreId === storeId)) {
      setErrorMsg('Choose a different destination store for the transfer.');
      return;
    }

    const sourceStore = stores.find((s) => s.id === storeId);
    const destStore = stores.find((s) => s.id === targetStoreId);
    if (!sourceStore) {
      setErrorMsg('Source store not found.');
      return;
    }

    setSubmitting(true);
    const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const sourceInvId = `${storeId}__${selectedProduct.id}`;
    let createdSaleTx: StockTransaction | null = null;

    try {
      await runTransaction(db, async (transaction) => {
        const now = serverTimestamp();
        const sourceInvRef = doc(db, 'inventory', sourceInvId);
        const sourceInvSnap = await transaction.get(sourceInvRef);

        if (mode === 'outflow') {
          if (!sourceInvSnap.exists()) {
            throw new Error('This product has no stock record at the selected store.');
          }
          const currentQty = Number(sourceInvSnap.data().quantity ?? 0);
          if (currentQty < parsedQty) {
            throw new Error(`Only ${currentQty} units currently in stock.`);
          }
          const effectiveSellPrice =
            effectiveRole === 'associate' ? Number(sourceInvSnap.data().sellingPrice) : parsedPrice;
          const effectiveCost = Number(sourceInvSnap.data().costPrice);
          const sub = effectiveSellPrice * parsedQty;
          const taxAmount = Number(((sub * taxRatePct) / 100).toFixed(2));
          const totalAmount = Number((sub + taxAmount).toFixed(2));
          const grossProfit = Number(((effectiveSellPrice - effectiveCost) * parsedQty).toFixed(2));
          const refCode = clampText(reference || `POS-${Date.now().toString().slice(-4)}`, 80);
          const custName = clampText(customerName, 80);
          const custContact = clampText(customerContact, 100);
          const noteText = clampText(notes, 240);

          transaction.update(sourceInvRef, {
            quantity: currentQty - parsedQty,
            updatedByUid: staff.uid,
            updatedAt: now,
          });

          const txPayload = {
            businessId: staff.businessId,
            type: 'outflow' as const,
            storeId: sourceStore.id,
            storeName: sourceStore.name,
            relatedStoreId: '',
            productId: selectedProduct.id,
            sku: selectedProduct.sku,
            productName: selectedProduct.name,
            category: selectedProduct.category,
            quantity: parsedQty,
            unitCost: effectiveCost,
            unitPrice: effectiveSellPrice,
            taxAmount,
            totalAmount,
            grossProfit,
            paymentMethod,
            customerName: custName,
            customerContact: custContact,
            reference: refCode,
            notes: noteText,
            performedByUid: staff.uid,
            performedByName: clampText(staff.displayName, 80),
            createdAt: now,
          };

          transaction.set(doc(db, 'transactions', txId), txPayload);
          createdSaleTx = {
            ...txPayload,
            id: txId,
            createdAt: Timestamp.now(),
          };
        } else if (mode === 'inflow') {
          const currentQty = sourceInvSnap.exists() ? Number(sourceInvSnap.data().quantity ?? 0) : 0;
          const newQty = currentQty + parsedQty;
          const totalAmount = Number((parsedCost * parsedQty).toFixed(2));

          if (sourceInvSnap.exists()) {
            transaction.update(sourceInvRef, {
              quantity: newQty,
              costPrice: parsedCost,
              sellingPrice: parsedPrice,
              updatedByUid: staff.uid,
              updatedAt: now,
            });
          } else {
            transaction.set(sourceInvRef, {
              businessId: staff.businessId,
              storeId: sourceStore.id,
              productId: selectedProduct.id,
              sku: selectedProduct.sku,
              productName: selectedProduct.name,
              brand: selectedProduct.brand,
              category: selectedProduct.category,
              quantity: newQty,
              lowStockThreshold: selectedProduct.defaultLowStockThreshold,
              costPrice: parsedCost,
              sellingPrice: parsedPrice,
              updatedByUid: staff.uid,
              updatedAt: now,
            });
          }

          transaction.set(doc(db, 'transactions', txId), {
            businessId: staff.businessId,
            type: 'inflow',
            storeId: sourceStore.id,
            storeName: sourceStore.name,
            relatedStoreId: '',
            productId: selectedProduct.id,
            sku: selectedProduct.sku,
            productName: selectedProduct.name,
            category: selectedProduct.category,
            quantity: parsedQty,
            unitCost: parsedCost,
            unitPrice: parsedPrice,
            taxAmount: 0,
            totalAmount,
            grossProfit: 0,
            paymentMethod,
            customerName: '',
            customerContact: '',
            reference: clampText(reference || `PO-${Date.now().toString().slice(-4)}`, 80),
            notes: clampText(notes, 240),
            performedByUid: staff.uid,
            performedByName: clampText(staff.displayName, 80),
            createdAt: now,
          });
        } else if (mode === 'transfer' && destStore) {
          if (!sourceInvSnap.exists()) {
            throw new Error('No stock record found at the source store.');
          }
          const currentQty = Number(sourceInvSnap.data().quantity ?? 0);
          if (currentQty < parsedQty) {
            throw new Error(`Only ${currentQty} units available to transfer.`);
          }

          const destInvId = `${destStore.id}__${selectedProduct.id}`;
          const destInvRef = doc(db, 'inventory', destInvId);
          const destInvSnap = await transaction.get(destInvRef);
          const destCurrentQty = destInvSnap.exists() ? Number(destInvSnap.data().quantity ?? 0) : 0;

          transaction.update(sourceInvRef, {
            quantity: currentQty - parsedQty,
            updatedByUid: staff.uid,
            updatedAt: now,
          });

          if (destInvSnap.exists()) {
            transaction.update(destInvRef, {
              quantity: destCurrentQty + parsedQty,
              updatedByUid: staff.uid,
              updatedAt: now,
            });
          } else {
            transaction.set(destInvRef, {
              businessId: staff.businessId,
              storeId: destStore.id,
              productId: selectedProduct.id,
              sku: selectedProduct.sku,
              productName: selectedProduct.name,
              brand: selectedProduct.brand,
              category: selectedProduct.category,
              quantity: destCurrentQty + parsedQty,
              lowStockThreshold: selectedProduct.defaultLowStockThreshold,
              costPrice: selectedProduct.costPrice,
              sellingPrice: selectedProduct.sellingPrice,
              updatedByUid: staff.uid,
              updatedAt: now,
            });
          }

          const transferValue = Number((selectedProduct.costPrice * parsedQty).toFixed(2));
          transaction.set(doc(db, 'transactions', `${txId}_out`), {
            businessId: staff.businessId,
            type: 'transfer_out',
            storeId: sourceStore.id,
            storeName: sourceStore.name,
            relatedStoreId: destStore.id,
            productId: selectedProduct.id,
            sku: selectedProduct.sku,
            productName: selectedProduct.name,
            category: selectedProduct.category,
            quantity: parsedQty,
            unitCost: selectedProduct.costPrice,
            unitPrice: selectedProduct.sellingPrice,
            taxAmount: 0,
            totalAmount: transferValue,
            grossProfit: 0,
            paymentMethod: 'internal_transfer',
            customerName: '',
            customerContact: '',
            reference: clampText(reference || `TRF-${Date.now().toString().slice(-4)}`, 80),
            notes: clampText(notes || `Transferred to ${destStore.name}`, 240),
            performedByUid: staff.uid,
            performedByName: clampText(staff.displayName, 80),
            createdAt: now,
          });

          transaction.set(doc(db, 'transactions', `${txId}_in`), {
            businessId: staff.businessId,
            type: 'transfer_in',
            storeId: destStore.id,
            storeName: destStore.name,
            relatedStoreId: sourceStore.id,
            productId: selectedProduct.id,
            sku: selectedProduct.sku,
            productName: selectedProduct.name,
            category: selectedProduct.category,
            quantity: parsedQty,
            unitCost: selectedProduct.costPrice,
            unitPrice: selectedProduct.sellingPrice,
            taxAmount: 0,
            totalAmount: transferValue,
            grossProfit: 0,
            paymentMethod: 'internal_transfer',
            customerName: '',
            customerContact: '',
            reference: clampText(reference || `TRF-${Date.now().toString().slice(-4)}`, 80),
            notes: clampText(notes || `Received from ${sourceStore.name}`, 240),
            performedByUid: staff.uid,
            performedByName: clampText(staff.displayName, 80),
            createdAt: now,
          });
        }
      });

      const actionLabel =
        mode === 'outflow'
          ? `Recorded sale of ${parsedQty}× ${selectedProduct.name}`
          : mode === 'inflow'
            ? `Received ${parsedQty}× ${selectedProduct.name} into ${sourceStore.name}`
            : `Transferred ${parsedQty}× ${selectedProduct.name} to ${destStore?.name}`;
      onSuccess(actionLabel);
      onClose();
      if (mode === 'outflow' && openReceiptAfter && createdSaleTx) {
        onGenerateReceipt(createdSaleTx);
      }
    } catch (error) {
      if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
        setErrorMsg(error.message);
      } else {
        handleFirestoreError(error, OperationType.WRITE, `inventory/${sourceInvId}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs sm:p-4">
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl max-h-[92vh] flex flex-col">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Record Stock Movement</h2>
            <p className="text-xs text-slate-500">Synced live across your retail locations</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => handleModeChange('outflow')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'outflow'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-700" />
              Sell (Outflow)
            </button>
            <button
              type="button"
              disabled={!canInflowOrTransfer}
              onClick={() => handleModeChange('inflow')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                mode === 'inflow'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5 text-blue-700" />
              Restock (Inflow)
            </button>
            <button
              type="button"
              disabled={!canInflowOrTransfer || stores.length < 2}
              onClick={() => handleModeChange('transfer')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                mode === 'transfer'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-slate-700" />
              Transfer
            </button>
          </div>

          <div className={`grid gap-3 ${mode === 'transfer' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {mode === 'transfer' ? 'From Store' : 'Store Location'}
              </label>
              <select
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {accessibleStores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            {mode === 'transfer' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Destination Store
                </label>
                <select
                  value={targetStoreId}
                  onChange={(e) => setTargetStoreId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {stores
                    .filter((s) => s.id !== storeId && s.active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">Product / SKU</label>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                On hand:{' '}
                <strong
                  className={
                    availableQty <= (currentInventory?.lowStockThreshold ?? 0)
                      ? 'text-amber-700'
                      : 'text-slate-900'
                  }
                >
                  {availableQty}
                </strong>{' '}
                units
              </span>
            </div>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.sku} ({currency}{p.sellingPrice})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Quantity</label>
              <input
                type="number"
                min={1}
                max={100000}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {mode === 'outflow' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Unit Price ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  disabled={effectiveRole === 'associate'}
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            {mode === 'inflow' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Unit Cost ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {mode === 'inflow' ? 'Intake Method' : 'Payment'}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                disabled={mode === 'transfer'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {mode === 'outflow' && (
                  <>
                    <option value="card">{PAYMENT_METHOD_LABELS.card}</option>
                    <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                    <option value="mobile_pay">{PAYMENT_METHOD_LABELS.mobile_pay}</option>
                    <option value="bank_transfer">{PAYMENT_METHOD_LABELS.bank_transfer}</option>
                  </>
                )}
                {mode === 'inflow' && (
                  <>
                    <option value="supplier_po">{PAYMENT_METHOD_LABELS.supplier_po}</option>
                    <option value="bank_transfer">{PAYMENT_METHOD_LABELS.bank_transfer}</option>
                    <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                  </>
                )}
                {mode === 'transfer' && (
                  <option value="internal_transfer">{PAYMENT_METHOD_LABELS.internal_transfer}</option>
                )}
              </select>
            </div>
          </div>

          {mode === 'outflow' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Customer Name (for Receipt/Invoice)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Walk-in Customer / Company"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Customer Phone / Email
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  placeholder="Optional contact"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {mode === 'inflow' ? 'Supplier PO / Invoice #' : 'Receipt / IMEI / Serial'}
              </label>
              <input
                type="text"
                maxLength={80}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder={mode === 'inflow' ? 'PO-2026-501' : 'POS-9055 / IMEI'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Notes</label>
              <input
                type="text"
                maxLength={240}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Warranty, customer or batch note"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-sm">
            <div>
              <span className="text-slate-500">
                {mode === 'outflow' ? 'Total (incl. tax)' : mode === 'inflow' ? 'Restock Cost' : 'Transfer Value'}
              </span>
              <p className="text-xs text-slate-400">
                {parsedQty} × {currency}{(mode === 'outflow' ? parsedPrice : parsedCost).toFixed(2)}
                {mode === 'outflow' && taxRatePct > 0 ? ` + ${taxRatePct}% tax (${currency}${computedTax.toFixed(2)})` : ''}
              </p>
            </div>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {currency}{computedTotal.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>

          {mode === 'outflow' && (
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={openReceiptAfter}
                onChange={(e) => setOpenReceiptAfter(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900"
              />
              <Receipt className="w-3.5 h-3.5 text-slate-500" />
              Generate Receipt / Invoice immediately after sale
            </label>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? 'Syncing...'
                : mode === 'outflow'
                  ? 'Confirm Sale'
                  : mode === 'inflow'
                    ? 'Record Stock Inflow'
                    : 'Execute Store Transfer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
