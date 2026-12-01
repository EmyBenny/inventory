import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  KeyRound,
  LogOut,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampText, sanitizeId, validateBusinessInput } from '../lib/validation';
import type { StaffInvite, StaffMember } from '../types/inventory';

interface AuthScreenProps {
  mode: 'signin' | 'onboarding' | 'suspended';
  userUid?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  legacyStaffDoc?: StaffMember | null;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  authError: string | null;
  isSigningIn: boolean;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  mode,
  userUid,
  userEmail,
  userName,
  legacyStaffDoc,
  onGoogleSignIn,
  onSignOut,
  authError,
  isSigningIn,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [onboardTab, setOnboardTab] = useState<'create' | 'join'>('create');

  // Create business state
  const [companyName, setCompanyName] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [taxRatePct, setTaxRatePct] = useState('0');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [creatingBiz, setCreatingBiz] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Join invite state
  const [inviteCode, setInviteCode] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) return;
    setCreateError(null);

    const parsedTax = Number(taxRatePct) || 0;
    const err = validateBusinessInput({
      companyName,
      currencySymbol,
      taxRatePct: parsedTax,
      invoicePrefix: 'INV',
      receiptPrefix: 'RCT',
    });
    if (err) {
      setCreateError(err);
      return;
    }

    setCreatingBiz(true);
    const businessId = sanitizeId(`biz_${userUid.slice(0, 10)}_${Date.now().toString(36)}`);
    const now = serverTimestamp();

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'businesses', businessId), {
        ownerUid: userUid,
        companyName: clampText(companyName, 100),
        tagline: 'Phones, Computers & Hardware',
        registrationNumber: '',
        email: clampText(userEmail || '', 120),
        phone: clampText(phone, 40),
        website: '',
        headquartersAddress: clampText(address, 180),
        currencySymbol: clampText(currencySymbol, 8),
        taxRatePct: parsedTax,
        invoicePrefix: 'INV',
        receiptPrefix: 'RCT',
        paymentTerms: 'Due on Receipt',
        warrantyNote:
          'All devices and accessories include standard manufacturer warranty. Please retain this document for service claims.',
        footerNote: 'Thank you for your business.',
        logoDataUrl: '',
        signaturePath: '',
        signatoryName: clampText(userName || userEmail?.split('@')[0] || 'Business Owner', 80),
        signatoryTitle: 'Owner / Managing Director',
        createdAt: now,
        updatedAt: now,
      });

      const staffRef = doc(db, 'staff', userUid);
      if (legacyStaffDoc && !legacyStaffDoc.businessId) {
        batch.update(staffRef, {
          businessId,
          role: 'owner',
          assignedStoreIds: [],
          active: true,
          claimedInviteCode: '',
          updatedAt: now,
        });
      } else {
        batch.set(staffRef, {
          uid: userUid,
          businessId,
          email: clampText(userEmail || 'owner@business.local', 120),
          displayName: clampText(
            userName || userEmail?.split('@')[0] || 'Business Owner',
            80,
          ),
          role: 'owner',
          assignedStoreIds: [],
          active: true,
          claimedInviteCode: '',
          createdAt: now,
          updatedAt: now,
        });
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `businesses/${businessId}`);
    } finally {
      setCreatingBiz(false);
    }
  };

  const handleClaimInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) return;
    const normalized = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (normalized.length < 4) {
      setClaimError('Enter a valid invite code provided by your Business Owner.');
      return;
    }

    setClaiming(true);
    setClaimError(null);
    try {
      const inviteRef = doc(db, 'invites', normalized);
      const inviteSnap = await getDoc(inviteRef);
      if (!inviteSnap.exists()) {
        setClaimError('Invite code not found. Double-check the code with your Business Owner.');
        setClaiming(false);
        return;
      }
      const invite = inviteSnap.data() as Omit<StaffInvite, 'id'>;
      if (invite.used) {
        setClaimError('This invite code has already been claimed.');
        setClaiming(false);
        return;
      }

      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(inviteRef, {
        used: true,
        usedByUid: userUid,
        updatedAt: now,
      });
      batch.set(doc(db, 'staff', userUid), {
        uid: userUid,
        businessId: invite.businessId,
        email: clampText(userEmail || 'staff@business.local', 120),
        displayName: clampText(userName || userEmail?.split('@')[0] || 'Team Member', 80),
        role: invite.role,
        assignedStoreIds: invite.assignedStoreIds,
        active: true,
        claimedInviteCode: normalized,
        createdAt: now,
        updatedAt: now,
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `invites/${normalized}`);
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:grid lg:grid-cols-12">
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-white border-b lg:border-b-0 lg:border-r border-slate-200">
        <div className="flex items-center justify-between gap-4">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Techne Ledger
          </span>
          <span className="text-xs font-medium text-slate-500">Multi-Business Retail OS</span>
        </div>

        <div className="my-8 lg:my-0 max-w-md w-full">
          {mode === 'signin' && (
            <>
              <p className="text-xs font-medium text-blue-700 mb-3">
                For Phone, Computer &amp; Electronics Shops
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 mb-4">
                Real-time stock, receipts &amp; invoices for every store.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-8">
                Launch your own isolated multi-branch inventory workspace or join your shop team. Record inflow and sales, issue branded receipts &amp; invoices, and export accounting CSVs.
              </p>

              {authError && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void onGoogleSignIn()}
                disabled={isSigningIn}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.99] transition-all flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{isSigningIn ? 'Signing in...' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4 shrink-0 ml-auto" />
              </button>

              <div className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-3 gap-4 text-xs text-slate-500">
                <div>
                  <p className="font-semibold text-slate-900 mb-0.5">Any Business</p>
                  <p>Own cloud workspace</p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900 mb-0.5">Invoices &amp; POS</p>
                  <p>Logo &amp; signature</p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900 mb-0.5">Accounting</p>
                  <p>CSV &amp; Backups</p>
                </div>
              </div>
            </>
          )}

          {mode === 'onboarding' && (
            <div>
              <p className="text-xs font-medium text-blue-700 mb-2">
                Signed in as {userEmail}
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 mb-4">
                Set up or join a shop workspace
              </h1>

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-5">
                <button
                  type="button"
                  onClick={() => setOnboardTab('create')}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    onboardTab === 'create'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Create Business
                </button>
                <button
                  type="button"
                  onClick={() => setOnboardTab('join')}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    onboardTab === 'join'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Join with Invite
                </button>
              </div>

              {onboardTab === 'create' ? (
                <form onSubmit={(e) => void handleCreateBusiness(e)} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Company / Shop Name
                    </label>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g., Horizon Mobile & Tech Ltd"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Currency
                      </label>
                      <select
                        value={currencySymbol}
                        onChange={(e) => setCurrencySymbol(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm"
                      >
                        <option value="$">USD ($)</option>
                        <option value="₦">NGN (₦)</option>
                        <option value="£">GBP (£)</option>
                        <option value="€">EUR (€)</option>
                        <option value="C$">CAD (C$)</option>
                        <option value="GH₵">GHS (GH₵)</option>
                        <option value="KSh">KES (KSh)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Default Tax / VAT (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={50}
                        value={taxRatePct}
                        onChange={(e) => setTaxRatePct(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Business Phone
                      </label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+1 (555) 234-5678"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Headquarters Address
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="City, Street address"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                  </div>

                  {createError && <p className="text-xs text-red-700">{createError}</p>}

                  <button
                    type="submit"
                    disabled={creatingBiz}
                    className="w-full min-h-[48px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    {creatingBiz ? 'Creating workspace...' : 'Launch Business Workspace'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleClaimInvite(e)} className="space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Enter the one-time invite code generated by your Business Owner in Team &amp; Cloud settings.
                  </p>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder="TECHNE-XXXXX"
                      className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    />
                  </div>
                  {claimError && <p className="text-xs text-red-700">{claimError}</p>}
                  <button
                    type="submit"
                    disabled={claiming}
                    className="w-full min-h-[48px] px-5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer disabled:opacity-60"
                  >
                    {claiming ? 'Joining shop...' : 'Join Shop Team'}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => void onSignOut()}
                className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Switch Google Account
              </button>
            </div>
          )}

          {mode === 'suspended' && (
            <div>
              <p className="text-xs font-medium text-amber-700 mb-2">Account Suspended</p>
              <h1 className="text-2xl font-bold text-slate-900 mb-3">
                Store access is currently paused
              </h1>
              <p className="text-sm text-slate-600 mb-6">
                Your account ({userEmail}) has been suspended by the Business Owner. Contact them to reactivate access.
              </p>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          )}
        </div>

        <div className="text-xs text-slate-400 flex items-center justify-between gap-4">
          <span>Encrypted Cloud Firestore Sync</span>
          <span>Mobile &amp; Counter POS Ready</span>
        </div>
      </div>

      <div className="lg:col-span-7 relative min-h-[260px] lg:min-h-screen bg-slate-900 overflow-hidden flex items-end">
        {!imgFailed ? (
          <img
            src="/src/assets/images/tech_retail_workspace_1796114525428.jpg"
            alt="Modern phone and computer retail display counter"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 flex items-center justify-center">
            <Smartphone className="w-20 h-20 text-slate-600" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
        <div className="relative z-10 p-6 sm:p-10 lg:p-14 text-white max-w-2xl">
          <p className="text-xs font-medium text-slate-300 mb-2">
            Multi-Business · Branded Invoices · Cloud Backup
          </p>
          <p className="text-lg sm:text-xl font-semibold leading-snug">
            Built for phone, laptop, and repair business owners operating one counter or a multi-branch retail network.
          </p>
        </div>
      </div>
    </div>
  );
};
