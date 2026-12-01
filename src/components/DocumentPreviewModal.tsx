import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Printer, Receipt, X } from 'lucide-react';
import { triggerDownload } from '../lib/csv';
import {
  PAYMENT_METHOD_LABELS,
  type Business,
  type StockTransaction,
  type Store,
} from '../types/inventory';

interface DocumentPreviewModalProps {
  open: boolean;
  transaction: StockTransaction | null;
  business: Business | null;
  stores: Store[];
  onClose: () => void;
}

type DocKind = 'receipt' | 'invoice';
type InvoiceStatus = 'PAID' | 'UNPAID' | 'PARTIAL';

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  open,
  transaction,
  business,
  stores,
  onClose,
}) => {
  const [docKind, setDocKind] = useState<DocKind>('receipt');
  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState<InvoiceStatus>('PAID');
  const [dueDate, setDueDate] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');

  useEffect(() => {
    if (!open || !transaction) return;
    setCustomerName(transaction.customerName || 'Walk-in Customer');
    setCustomerContact(transaction.customerContact || '');
    setCustomerAddress('');
    setInvoiceStatus('PAID');
    const due = new Date();
    due.setDate(due.getDate() + 14);
    setDueDate(due.toISOString().slice(0, 10));
    setDiscountAmount('0');
  }, [open, transaction]);

  const branchStore = useMemo(
    () => stores.find((s) => s.id === transaction?.storeId) ?? null,
    [stores, transaction],
  );

  if (!open || !transaction) return null;

  const currency = business?.currencySymbol || '$';
  const companyName = business?.companyName || 'Retail Shop';
  const tagline = business?.tagline || 'Phones, Computers & Hardware';
  const regNo = business?.registrationNumber || '';
  const hqAddress = branchStore?.address || business?.headquartersAddress || '';
  const branchPhone = branchStore?.phone || business?.phone || '';
  const bizEmail = business?.email || '';
  const bizWebsite = business?.website || '';
  const taxRate = business?.taxRatePct ?? 0;
  const invPrefix = business?.invoicePrefix || 'INV';
  const rctPrefix = business?.receiptPrefix || 'RCT';
  const paymentTerms = business?.paymentTerms || 'Due on Receipt';
  const warrantyNote =
    business?.warrantyNote ||
    'All devices and accessories include standard manufacturer warranty. Please retain this document for service claims.';
  const footerNote = business?.footerNote || 'Thank you for your business.';
  const logoDataUrl = business?.logoDataUrl || '';
  const signaturePath = business?.signaturePath || '';
  const signatoryName = business?.signatoryName || transaction.performedByName;
  const signatoryTitle = business?.signatoryTitle || 'Authorized Signatory';

  const shortSuffix = (transaction.reference || transaction.id.slice(-6))
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const docNumber = docKind === 'invoice' ? `${invPrefix}-${shortSuffix}` : `${rctPrefix}-${shortSuffix}`;

  const issueDateObj = transaction.createdAt?.toDate() ?? new Date();
  const issueDateStr = issueDateObj.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const issueTimeStr = issueDateObj.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const subtotal = Number((transaction.unitPrice * transaction.quantity).toFixed(2));
  const parsedDiscount = Math.max(0, Math.min(subtotal, Number(discountAmount) || 0));
  const taxableBase = Math.max(0, subtotal - parsedDiscount);
  const taxAmount =
    parsedDiscount === 0 && (transaction.taxAmount ?? 0) > 0
      ? transaction.taxAmount
      : Number(((taxableBase * taxRate) / 100).toFixed(2));
  const grandTotal = Number((taxableBase + taxAmount).toFixed(2));
  const amountPaid = invoiceStatus === 'PAID' ? grandTotal : 0;
  const balanceDue = Number((grandTotal - amountPaid).toFixed(2));

  const formatMoney = (val: number) =>
    `${currency}${val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const escapeHtml = (unsafe: string) =>
    unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

  const handleDownloadHtml = () => {
    const logoHtml = logoDataUrl
      ? `<img src="${logoDataUrl}" alt="${escapeHtml(companyName)}" style="width:56px;height:56px;object-fit:contain;border-radius:10px;border:1px solid #e2e8f0;" />`
      : `<div style="width:56px;height:56px;border-radius:10px;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:20px;">${escapeHtml(companyName.slice(0, 2).toUpperCase())}</div>`;

    const sigHtml = signaturePath
      ? `<svg viewBox="0 0 320 100" style="width:180px;height:56px;"><path d="${escapeHtml(signaturePath)}" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      : `<div style="height:44px;border-bottom:1px solid #cbd5e1;width:180px;"></div>`;

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(docNumber)} - ${escapeHtml(companyName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #f8fafc; }
  .sheet { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 40px; }
  .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  .muted { color: #64748b; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin: 28px 0; font-size: 13px; }
  th { text-align: left; padding: 10px 8px; border-bottom: 2px solid #0f172a; font-size: 11px; text-transform: uppercase; color: #475569; }
  td { padding: 12px 8px; border-bottom: 1px solid #e2e8f0; }
  .right { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { width: 280px; margin-left: auto; font-size: 13px; }
  .totals-row { display: flex; justify-content: space-between; padding: 5px 0; }
  .grand { border-top: 2px solid #0f172a; margin-top: 8px; padding-top: 10px; font-weight: 700; font-size: 16px; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; padding: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="row" style="border-bottom:1px solid #e2e8f0;padding-bottom:24px;margin-bottom:24px;">
      <div style="display:flex;gap:14px;align-items:center;">
        ${logoHtml}
        <div>
          <h1 style="margin:0;font-size:20px;">${escapeHtml(companyName)}</h1>
          <div class="muted">${escapeHtml(tagline)}</div>
          <div class="muted">${escapeHtml(hqAddress)}${branchPhone ? ` · ${escapeHtml(branchPhone)}` : ''}</div>
          <div class="muted">${[bizEmail, bizWebsite, regNo ? `Tax/Reg: ${regNo}` : ''].filter(Boolean).map(escapeHtml).join(' · ')}</div>
        </div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:22px;font-weight:700;letter-spacing:0.04em;">${docKind === 'invoice' ? 'INVOICE' : 'SALES RECEIPT'}</div>
        <div style="font-family:monospace;font-size:13px;margin-top:4px;">${escapeHtml(docNumber)}</div>
        <div class="muted" style="margin-top:4px;">Issued: ${escapeHtml(issueDateStr)} ${escapeHtml(issueTimeStr)}</div>
        <div style="margin-top:6px;font-size:11px;font-weight:700;">STATUS: ${docKind === 'receipt' ? 'PAID' : invoiceStatus}</div>
      </div>
    </div>

    <div class="row" style="margin-bottom:12px;">
      <div>
        <div class="muted" style="font-weight:600;margin-bottom:4px;">BILL TO</div>
        <div style="font-weight:600;font-size:14px;">${escapeHtml(customerName || 'Walk-in Customer')}</div>
        ${customerContact ? `<div class="muted">${escapeHtml(customerContact)}</div>` : ''}
        ${customerAddress ? `<div class="muted">${escapeHtml(customerAddress)}</div>` : ''}
      </div>
      <div style="text-align:right;">
        <div class="muted" style="font-weight:600;margin-bottom:4px;">BRANCH &amp; PAYMENT</div>
        <div style="font-size:13px;font-weight:600;">${escapeHtml(transaction.storeName)}</div>
        <div class="muted">Method: ${escapeHtml(PAYMENT_METHOD_LABELS[transaction.paymentMethod])}</div>
        <div class="muted">Served by: ${escapeHtml(transaction.performedByName)}</div>
        ${docKind === 'invoice' ? `<div class="muted">Terms: ${escapeHtml(paymentTerms)} · Due: ${escapeHtml(dueDate)}</div>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th>SKU / Ref</th>
          <th class="right">Qty</th>
          <th class="right">Unit Price</th>
          <th class="right">Line Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>${escapeHtml(transaction.productName)}</strong>${transaction.notes ? `<div class="muted">${escapeHtml(transaction.notes)}</div>` : ''}</td>
          <td style="font-family:monospace;font-size:12px;">${escapeHtml(transaction.sku)}<div class="muted">${escapeHtml(transaction.reference)}</div></td>
          <td class="right">${transaction.quantity}</td>
          <td class="right">${escapeHtml(formatMoney(transaction.unitPrice))}</td>
          <td class="right"><strong>${escapeHtml(formatMoney(subtotal))}</strong></td>
        </tr>
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span class="muted">Subtotal</span><span>${escapeHtml(formatMoney(subtotal))}</span></div>
      ${parsedDiscount > 0 ? `<div class="totals-row"><span class="muted">Discount</span><span>-${escapeHtml(formatMoney(parsedDiscount))}</span></div>` : ''}
      <div class="totals-row"><span class="muted">Tax (${taxRate}%)</span><span>${escapeHtml(formatMoney(taxAmount))}</span></div>
      <div class="totals-row grand"><span>Total</span><span>${escapeHtml(formatMoney(grandTotal))}</span></div>
      ${docKind === 'invoice' ? `<div class="totals-row"><span class="muted">Amount Paid</span><span>${escapeHtml(formatMoney(amountPaid))}</span></div><div class="totals-row" style="font-weight:600;"><span>Balance Due</span><span>${escapeHtml(formatMoney(balanceDue))}</span></div>` : ''}
    </div>

    <div class="row" style="margin-top:40px;padding-top:24px;border-top:1px solid #e2e8f0;align-items:flex-end;">
      <div style="max-width:420px;">
        <div class="muted" style="font-weight:600;margin-bottom:4px;">WARRANTY &amp; TERMS</div>
        <div class="muted" style="line-height:1.5;">${escapeHtml(warrantyNote)}</div>
        <div style="font-size:12px;font-weight:600;margin-top:10px;">${escapeHtml(footerNote)}</div>
      </div>
      <div style="text-align:right;">
        ${sigHtml}
        <div style="font-size:13px;font-weight:600;margin-top:4px;">${escapeHtml(signatoryName)}</div>
        <div class="muted">${escapeHtml(signatoryTitle)}</div>
      </div>
    </div>
  </div>
</body>
</html>`;

    triggerDownload(`${docNumber}.html`, html, 'text/html;charset=utf-8;');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full sm:max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[94vh] flex flex-col print-area print:max-h-none">
        {/* Controls Header (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50 rounded-t-3xl sm:rounded-t-2xl">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setDocKind('receipt')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                docKind === 'receipt' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Sales Receipt
            </button>
            <button
              type="button"
              onClick={() => setDocKind('invoice')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                docKind === 'invoice' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Standard Invoice
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Editable Customer / Invoice Options (hidden when printing) */}
        <div className="no-print px-5 py-3 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Customer / Company Name"
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs"
          />
          <input
            type="text"
            value={customerContact}
            onChange={(e) => setCustomerContact(e.target.value)}
            placeholder="Customer Phone / Email"
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs"
          />
          <input
            type="text"
            value={customerAddress}
            onChange={(e) => setCustomerAddress(e.target.value)}
            placeholder="Billing Address (optional)"
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              step="0.01"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              placeholder="Discount"
              title="Discount amount"
              className="w-1/2 min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
            />
            {docKind === 'invoice' && (
              <select
                value={invoiceStatus}
                onChange={(e) => setInvoiceStatus(e.target.value as InvoiceStatus)}
                className="w-1/2 min-h-[38px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
              >
                <option value="PAID">PAID</option>
                <option value="UNPAID">UNPAID</option>
                <option value="PARTIAL">PARTIAL</option>
              </select>
            )}
          </div>
        </div>

        {/* Printable Standard Receipt / Invoice Sheet */}
        <div className="p-6 sm:p-10 overflow-y-auto bg-white space-y-6">
          {/* Top Brand & Document Metadata */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pb-6 border-b border-slate-200">
            <div className="flex items-start gap-4">
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt={companyName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 object-contain rounded-xl border border-slate-200 bg-white shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-lg shrink-0">
                  {companyName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="space-y-0.5">
                <h2 className="text-lg font-bold text-slate-900">{companyName}</h2>
                <p className="text-xs text-slate-500">{tagline}</p>
                {(hqAddress || branchPhone) && (
                  <p className="text-xs text-slate-500">
                    {[hqAddress, branchPhone].filter(Boolean).join(' · ')}
                  </p>
                )}
                {(bizEmail || bizWebsite || regNo) && (
                  <p className="text-xs text-slate-500">
                    {[bizEmail, bizWebsite, regNo ? `Tax/Reg: ${regNo}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <p className="text-xl font-bold tracking-tight text-slate-900">
                {docKind === 'invoice' ? 'INVOICE' : 'SALES RECEIPT'}
              </p>
              <p className="text-sm font-mono font-semibold text-slate-700 mt-0.5">
                {docNumber}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Issued: {issueDateStr} · {issueTimeStr}
              </p>
              <p className="text-xs font-semibold text-emerald-700 mt-1">
                Status: {docKind === 'receipt' ? 'PAID' : invoiceStatus}
              </p>
            </div>
          </div>

          {/* Bill To & Branch / Terms */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold text-slate-400 mb-1">BILL TO</p>
              <p className="text-sm font-semibold text-slate-900">
                {customerName || 'Walk-in Customer'}
              </p>
              {customerContact && <p className="text-slate-600 mt-0.5">{customerContact}</p>}
              {customerAddress && <p className="text-slate-600 mt-0.5">{customerAddress}</p>}
            </div>

            <div className="sm:text-right">
              <p className="font-semibold text-slate-400 mb-1">BRANCH &amp; SETTLEMENT</p>
              <p className="text-sm font-semibold text-slate-900">{transaction.storeName}</p>
              <p className="text-slate-600 mt-0.5">
                Payment: {PAYMENT_METHOD_LABELS[transaction.paymentMethod]}
              </p>
              <p className="text-slate-600">Served by: {transaction.performedByName}</p>
              {docKind === 'invoice' && (
                <p className="text-slate-600">
                  Terms: {paymentTerms} · Due: {dueDate}
                </p>
              )}
            </div>
          </div>

          {/* Itemized Line Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-slate-900 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-4">Item Description</th>
                  <th className="py-2.5 px-3">SKU / Serial</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 pl-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="py-3.5 pr-4">
                    <p className="font-semibold text-slate-900">{transaction.productName}</p>
                    {transaction.notes && (
                      <p className="text-xs text-slate-500 mt-0.5">{transaction.notes}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs text-slate-600">
                    <p>{transaction.sku}</p>
                    {transaction.reference && (
                      <p className="text-slate-400">Ref: {transaction.reference}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                    {transaction.quantity}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                    {formatMoney(transaction.unitPrice)}
                  </td>
                  <td className="py-3.5 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatMoney(subtotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Totals Block */}
          <div className="sm:w-72 sm:ml-auto space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatMoney(subtotal)}</span>
            </div>
            {parsedDiscount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="font-mono tabular-nums">-{formatMoney(parsedDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Tax ({taxRate}%)</span>
              <span className="font-mono tabular-nums">{formatMoney(taxAmount)}</span>
            </div>
            <div className="flex justify-between pt-2.5 border-t-2 border-slate-900 text-base font-bold text-slate-900">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatMoney(grandTotal)}</span>
            </div>
            {docKind === 'invoice' && (
              <>
                <div className="flex justify-between text-xs text-slate-500 pt-1">
                  <span>Amount Paid</span>
                  <span className="font-mono tabular-nums">{formatMoney(amountPaid)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold text-slate-900">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">{formatMoney(balanceDue)}</span>
                </div>
              </>
            )}
          </div>

          {/* Warranty, Terms & Authorized Signature */}
          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="max-w-md space-y-1.5">
              <p className="text-xs font-semibold text-slate-500">WARRANTY &amp; TERMS</p>
              <p className="text-xs text-slate-600 leading-relaxed">{warrantyNote}</p>
              <p className="text-xs font-semibold text-slate-900 pt-1">{footerNote}</p>
            </div>

            <div className="sm:text-right shrink-0">
              {signaturePath ? (
                <svg viewBox="0 0 320 100" className="w-44 h-14 sm:ml-auto">
                  <path
                    d={signaturePath}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <div className="w-44 h-10 border-b border-slate-300 sm:ml-auto mb-1" />
              )}
              <p className="text-xs font-semibold text-slate-900">{signatoryName}</p>
              <p className="text-[11px] text-slate-500">{signatoryTitle}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
