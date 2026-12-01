import React, { useEffect, useState } from 'react';
import {
  Building2,
  CloudUpload,
  Copy,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  KeyRound,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  exportDailyRevenueCsv,
  exportInventoryValuationCsv,
  exportTransactionsCsv,
  triggerDownload,
} from '../lib/csv';
import {
  clampText,
  compressLogoFile,
  sanitizeCode,
  validateBusinessInput,
  validateStoreInput,
} from '../lib/validation';
import { SignaturePad } from './SignaturePad';
import {
  ROLE_LABELS,
  type BackupManifest,
  type BackupRecord,
  type Business,
  type InventoryItem,
  type Product,
  type StaffInvite,
  type StaffMember,
  type StaffRole,
  type StockTransaction,
  type Store,
} from '../types/inventory';

interface OperationsViewProps {
  business: Business | null;
  stores: Store[];
  products: Product[];
  inventory: InventoryItem[];
  transactions: StockTransaction[];
  staffList: StaffMember[];
  invites: StaffInvite[];
  backups: BackupManifest[];
  currentStaff: StaffMember;
  actualRole: StaffRole;
  previewRole: StaffRole | null;
  onSetPreviewRole: (role: StaffRole | null) => void;
  onNotify: (msg: string) => void;
}

export const OperationsView: React.FC<OperationsViewProps> = ({
  business,
  stores,
  products,
  inventory,
  transactions,
  staffList,
  invites,
  backups,
  currentStaff,
  actualRole,
  previewRole,
  onSetPreviewRole,
  onNotify,
}) => {
  const isActualOwner = actualRole === 'owner';
  const canBackupOrExport = actualRole === 'owner' || actualRole === 'manager';

  // Business branding, logo & signature state
  const [companyName, setCompanyName] = useState('');
  const [tagline, setTagline] = useState('');
  const [regNo, setRegNo] = useState('');
  const [bizEmail, setBizEmail] = useState('');
  const [bizPhone, setBizPhone] = useState('');
  const [bizWebsite, setBizWebsite] = useState('');
  const [hqAddress, setHqAddress] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [taxRatePct, setTaxRatePct] = useState('0');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [receiptPrefix, setReceiptPrefix] = useState('RCT');
  const [paymentTerms, setPaymentTerms] = useState('Due on Receipt');
  const [warrantyNote, setWarrantyNote] = useState('');
  const [footerNote, setFooterNote] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [signaturePath, setSignaturePath] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryTitle, setSignatoryTitle] = useState('');
  const [savingBiz, setSavingBiz] = useState(false);
  const [bizError, setBizError] = useState<string | null>(null);

  useEffect(() => {
    if (!business) return;
    setCompanyName(business.companyName);
    setTagline(business.tagline);
    setRegNo(business.registrationNumber);
    setBizEmail(business.email);
    setBizPhone(business.phone);
    setBizWebsite(business.website);
    setHqAddress(business.headquartersAddress);
    setCurrencySymbol(business.currencySymbol);
    setTaxRatePct(String(business.taxRatePct));
    setInvoicePrefix(business.invoicePrefix);
    setReceiptPrefix(business.receiptPrefix);
    setPaymentTerms(business.paymentTerms);
    setWarrantyNote(business.warrantyNote);
    setFooterNote(business.footerNote);
    setLogoDataUrl(business.logoDataUrl);
    setSignaturePath(business.signaturePath);
    setSignatoryName(business.signatoryName);
    setSignatoryTitle(business.signatoryTitle);
  }, [business]);

  // Store creation state
  const [storeName, setStoreName] = useState('');
  const [storeCode, setStoreCode] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeError, setStoreError] = useState<string | null>(null);
  const [savingStore, setSavingStore] = useState(false);

  // Invite creation state
  const [inviteRole, setInviteRole] = useState<'manager' | 'associate'>('associate');
  const [inviteNote, setInviteNote] = useState('');
  const [inviteStoreIds, setInviteStoreIds] = useState<string[]>(() => stores.map((s) => s.id));
  const [creatingInvite, setCreatingInvite] = useState(false);

  // Cloud backup state
  const [backupTitle, setBackupTitle] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBizError(null);
    try {
      const compressed = await compressLogoFile(file);
      setLogoDataUrl(compressed);
      onNotify('Logo ready. Click Save Branding & Signature to publish to receipts and invoices.');
    } catch (err) {
      setBizError(err instanceof Error ? err.message : 'Unable to process logo image.');
    }
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActualOwner || !business) return;
    setBizError(null);

    const parsedTax = Number(taxRatePct) || 0;
    const cleanInvPrefix = sanitizeCode(invoicePrefix || 'INV', 12) || 'INV';
    const cleanRctPrefix = sanitizeCode(receiptPrefix || 'RCT', 12) || 'RCT';

    const err = validateBusinessInput({
      companyName,
      currencySymbol,
      taxRatePct: parsedTax,
      invoicePrefix: cleanInvPrefix,
      receiptPrefix: cleanRctPrefix,
    });
    if (err) {
      setBizError(err);
      return;
    }

    setSavingBiz(true);
    try {
      await updateDoc(doc(db, 'businesses', business.id), {
        companyName: clampText(companyName, 100),
        tagline: clampText(tagline, 120),
        registrationNumber: clampText(regNo, 60),
        email: clampText(bizEmail, 120),
        phone: clampText(bizPhone, 40),
        website: clampText(bizWebsite, 120),
        headquartersAddress: clampText(hqAddress, 180),
        currencySymbol: clampText(currencySymbol, 8),
        taxRatePct: parsedTax,
        invoicePrefix: cleanInvPrefix,
        receiptPrefix: cleanRctPrefix,
        paymentTerms: clampText(paymentTerms, 120),
        warrantyNote: clampText(warrantyNote, 240),
        footerNote: clampText(footerNote, 200),
        logoDataUrl,
        signaturePath,
        signatoryName: clampText(signatoryName, 80),
        signatoryTitle: clampText(signatoryTitle, 80),
        updatedAt: serverTimestamp(),
      });
      onNotify('Saved company branding, logo, tax settings, and authorized signature.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `businesses/${business.id}`);
    } finally {
      setSavingBiz(false);
    }
  };

  const handleAddStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActualOwner) return;
    setStoreError(null);
    const cleanCode = sanitizeCode(storeCode, 16);
    const err = validateStoreInput({
      name: storeName,
      code: cleanCode,
      address: storeAddress,
      phone: storePhone,
    });
    if (err) {
      setStoreError(err);
      return;
    }

    const storeId = `${currentStaff.businessId.slice(0, 18)}_st_${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now().toString().slice(-4)}`.slice(0, 120);
    setSavingStore(true);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.set(doc(db, 'stores', storeId), {
        businessId: currentStaff.businessId,
        name: clampText(storeName, 80),
        code: cleanCode,
        address: clampText(storeAddress, 160),
        phone: clampText(storePhone, 32),
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      for (const prod of products) {
        batch.set(doc(db, 'inventory', `${storeId}__${prod.id}`), {
          businessId: currentStaff.businessId,
          storeId,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          brand: prod.brand,
          category: prod.category,
          quantity: 0,
          lowStockThreshold: prod.defaultLowStockThreshold,
          costPrice: prod.costPrice,
          sellingPrice: prod.sellingPrice,
          updatedByUid: currentStaff.uid,
          updatedAt: now,
        });
      }

      await batch.commit();
      setStoreName('');
      setStoreCode('');
      setStoreAddress('');
      setStorePhone('');
      onNotify(`Added retail location ${storeName.trim()} (${cleanCode}).`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `stores/${storeId}`);
    } finally {
      setSavingStore(false);
    }
  };

  const handleUpdateStaff = async (
    target: StaffMember,
    updates: Partial<Pick<StaffMember, 'role' | 'active' | 'assignedStoreIds'>>,
  ) => {
    if (!isActualOwner) return;
    try {
      await updateDoc(doc(db, 'staff', target.uid), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      onNotify(`Updated access permissions for ${target.displayName}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staff/${target.uid}`);
    }
  };

  const toggleStaffStore = (target: StaffMember, storeId: string) => {
    const exists = target.assignedStoreIds.includes(storeId);
    const next = exists
      ? target.assignedStoreIds.filter((id) => id !== storeId)
      : [...target.assignedStoreIds, storeId].slice(0, 20);
    void handleUpdateStaff(target, { assignedStoreIds: next });
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActualOwner) return;
    setCreatingInvite(true);
    const randomPart = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    const code = `TECHNE-${randomPart}`;
    try {
      await setDoc(doc(db, 'invites', code), {
        businessId: currentStaff.businessId,
        code,
        role: inviteRole,
        assignedStoreIds: inviteStoreIds.length > 0 ? inviteStoreIds : stores.map((s) => s.id),
        note: clampText(inviteNote || `${ROLE_LABELS[inviteRole]} invite`, 120),
        createdByUid: currentStaff.uid,
        used: false,
        usedByUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInviteNote('');
      onNotify(`Created invite code ${code}. Share it with your team member.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `invites/${code}`);
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCreateCloudBackup = async () => {
    if (!canBackupOrExport) return;
    setCreatingBackup(true);
    const backupId = `bkp_${Date.now()}`;
    const label = clampText(
      backupTitle || `Cloud Snapshot ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      100,
    );
    const totalUnits = inventory.reduce((s, i) => s + i.quantity, 0);
    const totalInventoryValue = Number(
      inventory.reduce((s, i) => s + i.quantity * i.sellingPrice, 0).toFixed(2),
    );

    try {
      const now = serverTimestamp();
      const records: { kind: BackupRecord['kind']; originalId: string; payload: Record<string, unknown> }[] = [];

      for (const s of stores) {
        records.push({
          kind: 'store',
          originalId: s.id,
          payload: {
            businessId: currentStaff.businessId,
            name: s.name,
            code: s.code,
            address: s.address,
            phone: s.phone,
            active: s.active,
          },
        });
      }
      for (const p of products) {
        records.push({
          kind: 'product',
          originalId: p.id,
          payload: {
            businessId: currentStaff.businessId,
            sku: p.sku,
            name: p.name,
            brand: p.brand,
            category: p.category,
            specs: p.specs,
            costPrice: p.costPrice,
            sellingPrice: p.sellingPrice,
            defaultLowStockThreshold: p.defaultLowStockThreshold,
            active: p.active,
          },
        });
      }
      for (const i of inventory) {
        records.push({
          kind: 'inventory',
          originalId: i.id,
          payload: {
            businessId: currentStaff.businessId,
            storeId: i.storeId,
            productId: i.productId,
            sku: i.sku,
            productName: i.productName,
            brand: i.brand,
            category: i.category,
            quantity: i.quantity,
            lowStockThreshold: i.lowStockThreshold,
            costPrice: i.costPrice,
            sellingPrice: i.sellingPrice,
          },
        });
      }
      for (const t of transactions.slice(0, 200)) {
        records.push({
          kind: 'transaction',
          originalId: t.id,
          payload: {
            businessId: currentStaff.businessId,
            type: t.type,
            storeId: t.storeId,
            storeName: t.storeName,
            productId: t.productId,
            sku: t.sku,
            productName: t.productName,
            quantity: t.quantity,
            totalAmount: t.totalAmount,
            grossProfit: t.grossProfit,
            reference: t.reference,
          },
        });
      }

      const firstBatch = writeBatch(db);
      firstBatch.set(doc(db, 'backups', backupId), {
        businessId: currentStaff.businessId,
        title: label,
        createdByUid: currentStaff.uid,
        createdByName: clampText(currentStaff.displayName, 80),
        storeCount: stores.length,
        productCount: products.length,
        inventoryCount: inventory.length,
        transactionCount: transactions.length,
        totalUnits,
        totalInventoryValue,
        createdAt: now,
      });

      const chunkSize = 350;
      const firstChunk = records.slice(0, chunkSize);
      firstChunk.forEach((rec, idx) => {
        firstBatch.set(doc(db, 'backups', backupId, 'records', `rec_${idx}`), {
          kind: rec.kind,
          originalId: rec.originalId,
          payload: rec.payload,
          createdAt: now,
        });
      });
      await firstBatch.commit();

      for (let offset = chunkSize; offset < records.length; offset += chunkSize) {
        const chunkBatch = writeBatch(db);
        const slice = records.slice(offset, offset + chunkSize);
        slice.forEach((rec, idx) => {
          chunkBatch.set(doc(db, 'backups', backupId, 'records', `rec_${offset + idx}`), {
            kind: rec.kind,
            originalId: rec.originalId,
            payload: rec.payload,
            createdAt: now,
          });
        });
        await chunkBatch.commit();
      }

      setBackupTitle('');
      onNotify(`Cloud backup "${label}" saved (${records.length} records encrypted in Firestore).`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `backups/${backupId}`);
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadBackupJson = async (backup: BackupManifest) => {
    try {
      const snap = await getDocs(collection(db, 'backups', backup.id, 'records'));
      const records = snap.docs.map((d) => d.data());
      triggerDownload(
        `cloud_backup_${backup.id}.json`,
        JSON.stringify({ manifest: backup, records }, null, 2),
        'application/json;charset=utf-8;',
      );
      onNotify(`Downloaded cloud backup "${backup.title}" as JSON.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `backups/${backup.id}/records`);
    }
  };

  const handleRestoreBackup = async (backup: BackupManifest) => {
    if (!isActualOwner) return;
    setRestoringId(backup.id);
    try {
      const snap = await getDocs(collection(db, 'backups', backup.id, 'records'));
      const records = snap.docs.map((d) => d.data() as BackupRecord);
      const now = serverTimestamp();

      const storesAndProds = records.filter((r) => r.kind === 'store' || r.kind === 'product');
      const invRecords = records.filter((r) => r.kind === 'inventory');

      const batch1 = writeBatch(db);
      for (const rec of storesAndProds) {
        if (rec.kind === 'store') {
          batch1.set(doc(db, 'stores', rec.originalId), {
            ...rec.payload,
            businessId: currentStaff.businessId,
            createdAt: now,
            updatedAt: now,
          });
        } else if (rec.kind === 'product') {
          batch1.set(doc(db, 'products', rec.originalId), {
            ...rec.payload,
            businessId: currentStaff.businessId,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      await batch1.commit();

      for (let i = 0; i < invRecords.length; i += 350) {
        const batch2 = writeBatch(db);
        for (const rec of invRecords.slice(i, i + 350)) {
          batch2.set(doc(db, 'inventory', rec.originalId), {
            ...rec.payload,
            businessId: currentStaff.businessId,
            updatedByUid: currentStaff.uid,
            updatedAt: now,
          });
        }
        await batch2.commit();
      }

      onNotify(`Restored ${storesAndProds.length} stores/SKUs and ${invRecords.length} inventory counts from "${backup.title}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `backups/${backup.id}/restore`);
    } finally {
      setRestoringId(null);
    }
  };

  const currency = business?.currencySymbol || '$';

  return (
    <div className="space-y-6">
      {/* Owner Role Preview Bar */}
      {isActualOwner && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Role Access Preview</h2>
              <p className="text-xs text-slate-500">
                Verify what Managers and Sales Associates see in the interface.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
            {(['owner', 'manager', 'associate'] as StaffRole[]).map((r) => {
              const active = (previewRole ?? actualRole) === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onSetPreviewRole(r === actualRole ? null : r)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ROLE_LABELS[r]}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Business Branding, Logo & Authorized Signature (Owner Only) */}
      {isActualOwner && business && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Company Profile, Logo &amp; Authorized Signature
            </h2>
            <p className="text-xs text-slate-500">
              Appears automatically on every customer receipt and standard invoice generated by your team
            </p>
          </div>

          <form onSubmit={(e) => void handleSaveBusiness(e)} className="space-y-5">
            {/* Logo Uploader */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt={companyName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-contain bg-white border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-lg shrink-0">
                  {(companyName || 'TL').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900">Company Logo</p>
                <p className="text-xs text-slate-500">
                  PNG, JPG, or SVG resized automatically for crisp print receipts &amp; invoices
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer">
                  <ImageIcon className="w-3.5 h-3.5" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleLogoUpload(e)}
                    className="sr-only"
                  />
                </label>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl('')}
                    aria-label="Remove logo"
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Company Name</label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tagline</label>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax / Reg / VAT ID</label>
                <input
                  type="text"
                  value={regNo}
                  onChange={(e) => setRegNo(e.target.value)}
                  placeholder="TIN / EIN / RC-123456"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Email</label>
                <input
                  type="email"
                  value={bizEmail}
                  onChange={(e) => setBizEmail(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Phone</label>
                <input
                  type="text"
                  value={bizPhone}
                  onChange={(e) => setBizPhone(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Website</label>
                <input
                  type="text"
                  value={bizWebsite}
                  onChange={(e) => setBizWebsite(e.target.value)}
                  placeholder="https://yourshop.com"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Headquarters Address</label>
                <input
                  type="text"
                  value={hqAddress}
                  onChange={(e) => setHqAddress(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                <input
                  type="text"
                  maxLength={8}
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={50}
                  value={taxRatePct}
                  onChange={(e) => setTaxRatePct(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Inv Prefix</label>
                  <input
                    type="text"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rct Prefix</label>
                  <input
                    type="text"
                    value={receiptPrefix}
                    onChange={(e) => setReceiptPrefix(e.target.value.toUpperCase())}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-mono uppercase"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Closing Footer Note</label>
                <input
                  type="text"
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warranty &amp; Return Policy</label>
              <input
                type="text"
                value={warrantyNote}
                onChange={(e) => setWarrantyNote(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            {/* Interactive Digital Signature + Signatory */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-6">
                <SignaturePad value={signaturePath} onChange={setSignaturePath} />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Signatory Name</label>
                <input
                  type="text"
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Signatory Title</label>
                <input
                  type="text"
                  value={signatoryTitle}
                  onChange={(e) => setSignatoryTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            {bizError && <p className="text-xs text-red-700">{bizError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingBiz}
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {savingBiz ? 'Saving...' : 'Save Branding & Signature'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* CSV Accounting Suite */}
      {canBackupOrExport && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Accounting CSV Exports</h2>
              <p className="text-xs text-slate-500">
                RFC-4180 UTF-8 CSVs formatted for QuickBooks, Xero, and Excel reconciliation
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                exportTransactionsCsv(transactions, 'all');
                exportInventoryValuationCsv(inventory, stores, 'all');
                exportDailyRevenueCsv(transactions, 'all');
                onNotify('Exported complete CSV accounting bundle (3 files).');
              }}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export All Accounting CSVs
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => {
                exportTransactionsCsv(transactions, 'all');
                onNotify('Downloaded Transactions Ledger CSV.');
              }}
              className="min-h-[56px] p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">Inflow &amp; Outflow Ledger</p>
                <p className="text-xs text-slate-500">{transactions.length} transactions</p>
              </div>
              <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                exportInventoryValuationCsv(inventory, stores, 'all');
                onNotify('Downloaded Inventory Valuation CSV.');
              }}
              className="min-h-[56px] p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">Inventory Valuation</p>
                <p className="text-xs text-slate-500">{inventory.length} store SKU records</p>
              </div>
              <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                exportDailyRevenueCsv(transactions, 'all');
                onNotify('Downloaded Daily Revenue CSV.');
              }}
              className="min-h-[56px] p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">Daily Revenue &amp; COGS</p>
                <p className="text-xs text-slate-500">Grouped by date &amp; branch</p>
              </div>
              <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
            </button>
          </div>
        </section>
      )}

      {/* Cloud Backups & Recovery */}
      {canBackupOrExport && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Secure Cloud Backups</h2>
            <p className="text-xs text-slate-500">
              Point-in-time Firestore snapshots stored redundantly in Google Cloud
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              maxLength={100}
              value={backupTitle}
              onChange={(e) => setBackupTitle(e.target.value)}
              placeholder="Backup label (e.g., End-of-Day Close)"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <button
              type="button"
              disabled={creatingBackup}
              onClick={() => void handleCreateCloudBackup()}
              className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <CloudUpload className="w-4 h-4" />
              {creatingBackup ? 'Backing up...' : 'Create Cloud Backup'}
            </button>
          </div>

          {backups.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No manual backups created yet. Create a snapshot above to protect your store ledger.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {backups.map((b) => (
                <div key={b.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{b.title}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {b.storeCount} stores · {b.productCount} SKUs · {b.totalUnits} units ({currency}{b.totalInventoryValue.toLocaleString()}) · By {b.createdByName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDownloadBackupJson(b)}
                      className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      JSON
                    </button>
                    {isActualOwner && (
                      <button
                        type="button"
                        disabled={restoringId === b.id}
                        onClick={() => void handleRestoreBackup(b)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {restoringId === b.id ? 'Restoring...' : 'Restore'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Employee Management & Store Access Control (Owner Only) */}
      {isActualOwner && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-slate-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Employee Management &amp; Access Control</h2>
              <p className="text-xs text-slate-500">
                Invite team members, assign roles, and restrict retail branch access
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreateInvite(e)} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Generate Staff Invite Code
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'manager' | 'associate')}
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
              >
                <option value="associate">Sales Associate</option>
                <option value="manager">Manager</option>
              </select>
              <input
                type="text"
                maxLength={120}
                value={inviteNote}
                onChange={(e) => setInviteNote(e.target.value)}
                placeholder="Employee name / shift note"
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <button
                type="submit"
                disabled={creatingInvite}
                className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {creatingInvite ? 'Generating...' : 'Generate Invite Code'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Stores:</span>
              {stores.map((s) => {
                const checked = inviteStoreIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      setInviteStoreIds((prev) =>
                        checked ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                      checked
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {s.code}
                  </button>
                );
              })}
            </div>

            {invites.filter((i) => !i.used).length > 0 && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-2">
                {invites
                  .filter((i) => !i.used)
                  .map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(inv.code);
                        onNotify(`Copied invite code ${inv.code}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      <span>{inv.code}</span>
                      <span className="font-sans text-slate-400">({ROLE_LABELS[inv.role]})</span>
                      <Copy className="w-3 h-3 text-slate-400" />
                    </button>
                  ))}
              </div>
            )}
          </form>

          <div className="divide-y divide-slate-100">
            {staffList.map((member) => {
              const isSelf = member.uid === currentStaff.uid;
              return (
                <div key={member.uid} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {member.displayName} {isSelf && <span className="text-xs font-normal text-slate-400">(You)</span>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {member.email} ·{' '}
                      <span className={member.active ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {member.active ? 'Active' : 'Suspended'}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      disabled={isSelf}
                      value={member.role}
                      onChange={(e) =>
                        void handleUpdateStaff(member, { role: e.target.value as StaffRole })
                      }
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium disabled:opacity-50"
                    >
                      <option value="owner">Owner</option>
                      <option value="manager">Manager</option>
                      <option value="associate">Sales Associate</option>
                    </select>

                    {member.role !== 'owner' && (
                      <div className="flex flex-wrap gap-1">
                        {stores.map((s) => {
                          const has = member.assignedStoreIds.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => toggleStaffStore(member, s.id)}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                                has
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {s.code}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStaff(member, { active: !member.active })}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                          member.active
                            ? 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                            : 'bg-emerald-700 text-white hover:bg-emerald-800'
                        }`}
                      >
                        {member.active ? 'Suspend' : 'Reactivate'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Multi-Location Retail Branches (Owner Only) */}
      {isActualOwner && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-slate-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Retail Store Locations</h2>
              <p className="text-xs text-slate-500">Add a new store branch and auto-sync all catalog SKUs</p>
            </div>
          </div>

          <form onSubmit={(e) => void handleAddStore(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <input
              type="text"
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Store name (e.g., Midtown Lab)"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm"
            />
            <input
              type="text"
              required
              value={storeCode}
              onChange={(e) => setStoreCode(e.target.value.toUpperCase())}
              placeholder="Code (e.g., MT-04)"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono uppercase"
            />
            <input
              type="text"
              required
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
              placeholder="Street address"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm"
            />
            <input
              type="text"
              required
              value={storePhone}
              onChange={(e) => setStorePhone(e.target.value)}
              placeholder="Phone number"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              disabled={savingStore}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              {savingStore ? 'Adding...' : 'Add Branch'}
            </button>
          </form>
          {storeError && <p className="text-xs text-red-700">{storeError}</p>}

          <div className="divide-y divide-slate-100">
            {stores.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">
                    {s.name} <span className="font-mono text-xs text-slate-500">({s.code})</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {s.address} · {s.phone}
                  </p>
                </div>
                <span className="text-xs font-medium text-emerald-700">Synced</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
