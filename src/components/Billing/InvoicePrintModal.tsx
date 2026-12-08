import React, { useMemo, useRef, useState } from 'react';
import {
  MasterInvoice,
  BillSettings,
  CurrencyCode,
  BillItemLine,
  PrinterProfileId,
  BillCopyLabel,
} from '../../types/hotel';
import { formatCurrency, convertPrice } from '../../utils/theme';
import {
  Printer,
  Download,
  CheckCircle2,
  FileText,
  Tag,
  Trash2,
  SlidersHorizontal,
  Ban,
  ShieldAlert,
  Settings2,
} from 'lucide-react';
import { useModalDismiss, ModalDismissButton } from '../Common/ModalDismissHandler';
import { useHotel } from '../../context/HotelContext';
import {
  printElement,
  downloadInvoicePdf,
  getPrinterPaperSpec,
  numberToCurrencyWords,
  PrinterPrintOptions,
} from '../../utils/printUtility';
import { mergeBillSettings } from '../../services/restaurantBillingData';

interface InvoicePrintModalProps {
  invoice: MasterInvoice;
  billSettings: BillSettings;
  currency: CurrencyCode;
  onClose: () => void;
  onMarkPaid?: () => void;
  onUpdateInvoice?: (updated: MasterInvoice) => void;
}

const PRINTER_PROFILES: { id: PrinterProfileId; short: string; label: string }[] = [
  { id: 'a4', short: 'A4', label: 'A4 Standard (210×297mm)' },
  { id: 'a5', short: 'A5', label: 'A5 Sheet (148×210mm)' },
  { id: 'letter', short: 'Letter', label: 'US Letter (8.5×11 in)' },
  { id: 'thermal_80mm', short: '80mm', label: '80mm Thermal POS' },
  { id: 'thermal_58mm', short: '58mm', label: '58mm Thermal POS' },
  { id: 'custom', short: 'Custom', label: 'Custom Roll / Sheet' },
];

const COPY_LABELS: BillCopyLabel[] = [
  'ORIGINAL',
  'DUPLICATE',
  'CUSTOMER COPY',
  'MERCHANT COPY',
  'KITCHEN COPY',
];

const DeterministicQrSvg: React.FC<{ value: string; size?: number }> = ({ value, size = 60 }) => {
  const cells = 13;
  const seed = Array.from(value || 'KAMAL').reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 7), 19);
  const rects: React.ReactNode[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const inTopLeft = r < 4 && c < 4;
      const inTopRight = r < 4 && c >= cells - 4;
      const inBottomLeft = r >= cells - 4 && c < 4;
      let dark = false;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const lr = r >= cells - 4 ? r - (cells - 4) : r;
        const lc = c >= cells - 4 ? c - (cells - 4) : c;
        dark = lr === 0 || lr === 3 || lc === 0 || lc === 3 || (lr >= 1 && lr <= 2 && lc >= 1 && lc <= 2);
      } else {
        dark = ((r * 17 + c * 31 + seed) % 5) < 2;
      }
      if (dark) {
        rects.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111827" />);
      }
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${cells} ${cells}`}
      className="bg-white p-1 border border-stone-300 rounded shrink-0"
      aria-label="Payment QR Code"
    >
      {rects}
    </svg>
  );
};

const DeterministicBarcodeSvg: React.FC<{ code: string; compact?: boolean }> = ({ code, compact = false }) => {
  const bars = Array.from((code || 'KH-INV').padEnd(18, '0')).map((ch, idx) => {
    const w = ((ch.charCodeAt(0) + idx * 3) % 3) + 1;
    const gap = ((ch.charCodeAt(0) + idx) % 2) + 1;
    return { w, gap };
  });
  let x = 0;
  const height = compact ? 22 : 28;
  const rects = bars.map((b, idx) => {
    const currX = x;
    x += b.w + b.gap;
    return <rect key={idx} x={currX} y={0} width={b.w} height={height} fill="#1c1917" />;
  });
  return (
    <svg
      viewBox={`0 0 ${Math.max(40, x)} ${height}`}
      className={compact ? 'h-6 w-32 mx-auto' : 'h-7 w-40'}
      preserveAspectRatio="none"
      aria-label={`Barcode ${code}`}
    >
      {rects}
    </svg>
  );
};

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  invoice: initialInvoice,
  billSettings: rawBillSettings,
  currency,
  onClose,
  onMarkPaid,
  onUpdateInvoice,
}) => {
  const { themeConfig, setCurrentCurrency, activeUser, activeRole } = useHotel();
  const billSettings = useMemo(() => mergeBillSettings(rawBillSettings), [rawBillSettings]);

  const defaultPrinterForTemplate: PrinterProfileId =
    billSettings.printerDefaults?.templatePrinterMap?.[billSettings.template] ||
    billSettings.printerDefaults?.defaultPrinter ||
    'a4';

  const [activeCurrency, setActiveCurrency] = useState<CurrencyCode>(currency);
  const [invoice, setInvoice] = useState<MasterInvoice>(initialInvoice);
  const [showAdjustments, setShowAdjustments] = useState(false);
  const [showPrinterOptions, setShowPrinterOptions] = useState(false);

  const [printerProfile, setPrinterProfile] = useState<PrinterProfileId>(defaultPrinterForTemplate);
  const [customWidthMm, setCustomWidthMm] = useState<number>(
    billSettings.printerDefaults?.customWidthMm || 210
  );
  const [customHeightMm, setCustomHeightMm] = useState<number>(
    billSettings.printerDefaults?.customHeightMm || 297
  );
  const [marginMm, setMarginMm] = useState<number>(
    billSettings.printerDefaults?.marginMm ?? getPrinterPaperSpec({ printerProfile: defaultPrinterForTemplate }).defaultMarginMm
  );
  const [scalePercent, setScalePercent] = useState<number>(
    billSettings.printerDefaults?.scalePercent || 100
  );
  const [copyLabel, setCopyLabel] = useState<BillCopyLabel>(
    initialInvoice.copyLabel || billSettings.footerConfig?.defaultCopyLabel || 'ORIGINAL'
  );

  const [discountPercent, setDiscountPercent] = useState<number>(initialInvoice.discountPercent || 0);
  const [adjustmentCode, setAdjustmentCode] = useState('');
  const [adjustmentDesc, setAdjustmentDesc] = useState('');
  const [adjustmentAmount, setAdjustmentAmount] = useState<number>(0);
  const [paymentRefInput, setPaymentRefInput] = useState<string>(initialInvoice.paymentReferenceId || '');
  const [changeReturnedInput, setChangeReturnedInput] = useState<number>(initialInvoice.changeReturnedUSD || 0);
  const [roundingInput, setRoundingInput] = useState<number>(initialInvoice.roundingAdjustmentUSD || 0);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [showVoidPrompt, setShowVoidPrompt] = useState(false);
  const [printStatusNotice, setPrintStatusNotice] = useState<string | null>(null);
  const printAreaRef = useRef<HTMLDivElement>(null);

  const perms = activeUser?.permissions || [];
  const canApproveDiscounts =
    activeRole === 'super_admin' ||
    activeRole === 'admin' ||
    activeRole === 'hotel_manager' ||
    perms.includes('all_access') ||
    perms.includes('approve_discounts');
  const canVoidInvoices =
    activeRole === 'super_admin' ||
    activeRole === 'admin' ||
    activeRole === 'hotel_manager' ||
    perms.includes('all_access') ||
    perms.includes('void_invoices') ||
    perms.includes('view_finances');

  React.useEffect(() => {
    setActiveCurrency(currency);
  }, [currency]);

  React.useEffect(() => {
    setInvoice(initialInvoice);
    setDiscountPercent(initialInvoice.discountPercent || 0);
    setPaymentRefInput(initialInvoice.paymentReferenceId || '');
    setChangeReturnedInput(initialInvoice.changeReturnedUSD || 0);
    setRoundingInput(initialInvoice.roundingAdjustmentUSD || 0);
  }, [initialInvoice]);

  const handleSelectPrinter = (profile: PrinterProfileId) => {
    setPrinterProfile(profile);
    const spec = getPrinterPaperSpec({ printerProfile: profile, customWidthMm, customHeightMm });
    setMarginMm(spec.defaultMarginMm);
  };

  const currentPrintOptions: PrinterPrintOptions = {
    printerProfile,
    customWidthMm,
    customHeightMm,
    marginMm,
    scalePercent,
    copyLabel,
  };

  const paperSpec = getPrinterPaperSpec(currentPrintOptions);

  const fmtMoney = (usdAmount: number) =>
    formatCurrency(convertPrice(usdAmount, activeCurrency, themeConfig.exchangeRates), activeCurrency);

  const convertedGrandTotal = convertPrice(invoice.grandTotalUSD, activeCurrency, themeConfig.exchangeRates);
  const amountInWords = numberToCurrencyWords(convertedGrandTotal, activeCurrency);

  useModalDismiss({
    isOpen: true,
    onClose,
  });

  const handlePrint = () => {
    setPrintStatusNotice(`Preparing isolated ${paperSpec.label} bill print (${copyLabel})...`);
    const ok = printElement('printable-invoice-area', `Invoice_${invoice.invoiceNumber}`, currentPrintOptions);
    if (ok) {
      setPrintStatusNotice(`Print dialog dispatched (${paperSpec.label}, ${copyLabel}). Zero UI chrome included.`);
    } else {
      setPrintStatusNotice('Direct print unavailable in this window. Downloading PDF invoice...');
      handleDownloadPdf();
    }
    setTimeout(() => setPrintStatusNotice(null), 5000);
  };

  const handleDownloadPdf = () => {
    downloadInvoicePdf(invoice, billSettings, activeCurrency, themeConfig.exchangeRates, currentPrintOptions);
    setPrintStatusNotice(
      `Downloaded ${paperSpec.label} PDF (${activeCurrency}, ${copyLabel}): Kamal_Hotel_Invoice_${invoice.invoiceNumber}.pdf`
    );
    setTimeout(() => setPrintStatusNotice(null), 5000);
  };

  const recalculateTotals = (
    items: BillItemLine[],
    newDiscountPct: number,
    roundingDeltaUSD: number,
    extra: Partial<MasterInvoice> = {}
  ): MasterInvoice => {
    const subtotal = Math.round(items.reduce((acc, it) => acc + it.amountUSD, 0) * 100) / 100;
    const discAmount = Math.round(((subtotal * newDiscountPct) / 100) * 100) / 100;
    const discountedSub = Math.max(0, subtotal - discAmount);
    const scPct = invoice.serviceChargePercent ?? billSettings.serviceChargePercent ?? 10;
    const vatPct = invoice.taxPercent ?? billSettings.taxPercent ?? 13;
    const scAmount = Math.round(((discountedSub * scPct) / 100) * 100) / 100;
    const vatBase = discountedSub + scAmount;
    const taxAmount = Math.round(((vatBase * vatPct) / 100) * 100) / 100;
    const grandTotal = Math.max(0, Math.round((vatBase + taxAmount + roundingDeltaUSD) * 100) / 100);
    const balance = Math.max(0, Math.round((grandTotal - invoice.amountPaidUSD) * 100) / 100);

    return {
      ...invoice,
      ...extra,
      items,
      subtotalUSD: subtotal,
      discountPercent: newDiscountPct,
      discountAmountUSD: discAmount,
      serviceChargeAmountUSD: scAmount,
      taxAmountUSD: taxAmount,
      roundingAdjustmentUSD: roundingDeltaUSD,
      grandTotalUSD: grandTotal,
      balanceDueUSD: balance,
      operatorName: activeUser?.name || invoice.operatorName,
      operatorRole: activeRole || invoice.operatorRole,
    };
  };

  const applyDiscount = (newPercent: number) => {
    if (newPercent > 0 && !canApproveDiscounts) {
      setPrintStatusNotice('Manual discount requires approve_discounts permission (Manager / Accountant / Super Admin).');
      return;
    }
    setDiscountPercent(newPercent);
    const updated = recalculateTotals(invoice.items, newPercent, roundingInput, {
      discountApprovedBy: newPercent > 0 ? activeUser?.name || activeRole || 'Authorized Staff' : undefined,
    });
    setInvoice(updated);
    onUpdateInvoice?.(updated);
  };

  const handleAddLineItem = () => {
    if (!adjustmentDesc.trim() || adjustmentAmount === 0) return;
    const newItem: BillItemLine = {
      id: 'adj-' + Date.now(),
      itemCode: adjustmentCode.trim() || 'ADJ',
      description: adjustmentDesc.trim(),
      category: 'other',
      date: new Date().toISOString().split('T')[0],
      quantity: 1,
      rateUSD: adjustmentAmount,
      amountUSD: adjustmentAmount,
    };
    const updated = recalculateTotals([...invoice.items, newItem], discountPercent, roundingInput);
    setInvoice(updated);
    onUpdateInvoice?.(updated);
    setAdjustmentCode('');
    setAdjustmentDesc('');
    setAdjustmentAmount(0);
  };

  const handleRemoveLineItem = (itemId: string) => {
    const updatedItems = invoice.items.filter((it) => it.id !== itemId);
    const updated = recalculateTotals(updatedItems, discountPercent, roundingInput);
    setInvoice(updated);
    onUpdateInvoice?.(updated);
  };

  const handleApplyPaymentMeta = () => {
    const updated = recalculateTotals(invoice.items, discountPercent, roundingInput, {
      paymentReferenceId: paymentRefInput.trim() || undefined,
      changeReturnedUSD: Math.max(0, Number(changeReturnedInput || 0)),
      copyLabel,
    });
    setInvoice(updated);
    onUpdateInvoice?.(updated);
    setPrintStatusNotice('Updated rounding, change returned, and payment reference ID.');
    setTimeout(() => setPrintStatusNotice(null), 3500);
  };

  const handleVoidInvoice = () => {
    if (!canVoidInvoices) return;
    const updated: MasterInvoice = {
      ...invoice,
      paymentStatus: 'voided',
      voidReason: voidReasonInput.trim() || 'Voided by authorized billing officer',
      voidedAt: new Date().toISOString(),
      operatorName: activeUser?.name || invoice.operatorName,
      operatorRole: activeRole || invoice.operatorRole,
    };
    setInvoice(updated);
    onUpdateInvoice?.(updated);
    setShowVoidPrompt(false);
    setPrintStatusNotice(`Invoice ${invoice.invoiceNumber} marked as VOIDED.`);
  };

  // Section configs with safe defaults
  const hdrCfg = billSettings.headerConfig!;
  const metaCfg = billSettings.metadataConfig!;
  const liCfg = billSettings.lineItemsConfig!;
  const sumCfg = billSettings.summaryConfig!;
  const payCfg = billSettings.paymentConfig!;
  const ftrCfg = billSettings.footerConfig!;
  const typoCfg = billSettings.typographyConfig!;

  const template = paperSpec.isThermal ? 'compact-pos-thermal' : billSettings.template;

  // Dynamic typography, border & density helpers
  const fontScaleClass =
    typoCfg.fontScale === 'compact'
      ? 'text-[11px]'
      : typoCfg.fontScale === 'large'
      ? 'text-[14px]'
      : 'text-xs';
  const spacingClass =
    typoCfg.sectionSpacing === 'tight'
      ? 'space-y-3'
      : typoCfg.sectionSpacing === 'relaxed'
      ? 'space-y-8'
      : 'space-y-6';
  const rowPadClass =
    liCfg.rowDensity === 'compact'
      ? 'py-1.5'
      : liCfg.rowDensity === 'spacious'
      ? 'py-3.5'
      : 'py-2.5';
  const frameBorderClass =
    typoCfg.borderStyle === 'none'
      ? 'border-0'
      : typoCfg.borderStyle === 'minimal'
      ? 'border border-stone-200'
      : typoCfg.borderStyle === 'dashed'
      ? 'border-2 border-dashed border-stone-400'
      : 'border-2 border-amber-900/25';

  const previewMaxWidthClass =
    printerProfile === 'thermal_58mm'
      ? 'max-w-[230px]'
      : printerProfile === 'thermal_80mm'
      ? 'max-w-[320px]'
      : printerProfile === 'a5'
      ? 'max-w-[580px]'
      : printerProfile === 'custom' && customWidthMm <= 90
      ? 'max-w-[320px]'
      : 'max-w-full';

  const qrPayload = `KAMAL|${invoice.invoiceNumber}|${activeCurrency}:${convertedGrandTotal.toFixed(2)}|${invoice.roomNumber}`;
  const actorLabel = invoice.operatorName
    ? `${invoice.operatorName}${invoice.operatorRole ? ` (${invoice.operatorRole.replace('_', ' ')})` : ''}`
    : activeUser
    ? `${activeUser.name} (${activeUser.role.replace('_', ' ')})`
    : 'Front Desk System';

  const renderLineItemsTable = (headerBgClass: string, divideClass: string, accentTextClass: string) => (
    <table className={`w-full text-left ${fontScaleClass}`}>
      <thead className={`${headerBgClass} uppercase font-mono text-[10px] tracking-wider`}>
        <tr>
          {liCfg.showCodeColumn && <th className="py-2 px-2">Code</th>}
          <th className="py-2 px-3">Service / Particulars</th>
          {liCfg.showCategoryColumn && <th className="py-2 px-2 text-center">Category</th>}
          {liCfg.showQuantityColumn && <th className="py-2 px-2 text-center">Qty</th>}
          {liCfg.showRateColumn && <th className="py-2 px-3 text-right">Rate ({activeCurrency})</th>}
          {liCfg.showLineDiscountColumn && <th className="py-2 px-2 text-right">Disc</th>}
          {liCfg.showLineTaxColumn && <th className="py-2 px-2 text-right">Tax</th>}
          <th className="py-2 px-3 text-right">Amount ({activeCurrency})</th>
        </tr>
      </thead>
      <tbody className={`divide-y ${divideClass}`}>
        {invoice.items.map((item, idx) => (
          <tr key={item.id || idx}>
            {liCfg.showCodeColumn && (
              <td className={`${rowPadClass} px-2 font-mono text-[10px] text-stone-500`}>
                {item.itemCode || item.category.slice(0, 3).toUpperCase()}
              </td>
            )}
            <td className={`${rowPadClass} px-3 font-medium text-stone-900`}>
              {item.description}
              {liCfg.showDateSubtext && (
                <span className="block text-[10px] text-stone-400 font-mono">{item.date}</span>
              )}
            </td>
            {liCfg.showCategoryColumn && (
              <td className={`${rowPadClass} px-2 text-center uppercase font-mono text-[10px] ${accentTextClass}`}>
                {item.category.replace('_', ' ')}
              </td>
            )}
            {liCfg.showQuantityColumn && (
              <td className={`${rowPadClass} px-2 text-center font-mono`}>{item.quantity}</td>
            )}
            {liCfg.showRateColumn && (
              <td className={`${rowPadClass} px-3 text-right font-mono`}>{fmtMoney(item.rateUSD)}</td>
            )}
            {liCfg.showLineDiscountColumn && (
              <td className={`${rowPadClass} px-2 text-right font-mono text-rose-700`}>
                {item.lineDiscountUSD ? `-${fmtMoney(item.lineDiscountUSD)}` : '-'}
              </td>
            )}
            {liCfg.showLineTaxColumn && (
              <td className={`${rowPadClass} px-2 text-right font-mono text-stone-600`}>
                {item.lineTaxUSD ? fmtMoney(item.lineTaxUSD) : '-'}
              </td>
            )}
            <td className={`${rowPadClass} px-3 text-right font-mono font-bold text-stone-900`}>
              {fmtMoney(item.amountUSD)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const renderSummaryBlock = (boxClass: string, totalTextClass: string) => (
    <div className={`w-full sm:w-80 space-y-1.5 text-xs font-mono p-4 rounded-lg kamal-print-avoid-break ${boxClass}`}>
      {sumCfg.showSubtotal && (
        <div className="flex justify-between text-stone-600">
          <span>Subtotal:</span>
          <span>{fmtMoney(invoice.subtotalUSD)}</span>
        </div>
      )}

      {sumCfg.showDiscount && invoice.discountAmountUSD > 0 && (
        <div className="flex justify-between text-rose-700 font-semibold">
          <span>
            Discount ({invoice.discountPercent}%)
            {invoice.discountApprovedBy ? ` · Appr: ${invoice.discountApprovedBy}` : ''}:
          </span>
          <span>-{fmtMoney(invoice.discountAmountUSD)}</span>
        </div>
      )}

      {sumCfg.showServiceCharge && (
        <div className="flex justify-between text-stone-600">
          <span>
            {billSettings.serviceChargeLabel || 'Service Charge'} ({invoice.serviceChargePercent}%):
          </span>
          <span>+{fmtMoney(invoice.serviceChargeAmountUSD)}</span>
        </div>
      )}

      {sumCfg.showTaxBreakdown && (
        <div className="flex justify-between text-stone-600">
          <span>
            {billSettings.taxLabel || 'VAT'} ({invoice.taxPercent}%):
          </span>
          <span>+{fmtMoney(invoice.taxAmountUSD)}</span>
        </div>
      )}

      {sumCfg.showRoundingAdjustment && Boolean(invoice.roundingAdjustmentUSD) && (
        <div className="flex justify-between text-stone-600">
          <span>Rounding Adjustment:</span>
          <span>{fmtMoney(invoice.roundingAdjustmentUSD || 0)}</span>
        </div>
      )}

      {sumCfg.showGrandTotal && (
        <div className={`flex justify-between text-base font-bold font-sans pt-2 border-t-2 border-stone-400/50 ${totalTextClass}`}>
          <span>Grand Total ({activeCurrency}):</span>
          <span>{fmtMoney(invoice.grandTotalUSD)}</span>
        </div>
      )}

      {payCfg.showAmountPaid && (
        <div className="flex justify-between text-stone-600 pt-1 text-[11px]">
          <span>
            Amount Paid{payCfg.showPaymentMethod ? ` (${invoice.paymentMethod.toUpperCase()})` : ''}:
          </span>
          <span>{fmtMoney(invoice.amountPaidUSD)}</span>
        </div>
      )}

      {payCfg.showBalanceDue && (
        <div className="flex justify-between font-bold text-stone-900 pt-1 border-t border-stone-300/60">
          <span>Balance Due:</span>
          <span>{fmtMoney(invoice.balanceDueUSD)}</span>
        </div>
      )}

      {payCfg.showChangeReturned && Boolean(invoice.changeReturnedUSD) && (
        <div className="flex justify-between text-emerald-700 text-[11px]">
          <span>Change Returned:</span>
          <span>{fmtMoney(invoice.changeReturnedUSD || 0)}</span>
        </div>
      )}

      {payCfg.showReferenceId && invoice.paymentReferenceId && (
        <div className="flex justify-between text-stone-500 text-[10px]">
          <span>Payment Ref ID:</span>
          <span>{invoice.paymentReferenceId}</span>
        </div>
      )}
    </div>
  );

  const renderFooterBlock = () => (
    <div className="space-y-4 kamal-print-avoid-break">
      {sumCfg.showAmountInWords && (
        <div className="px-3 py-2 bg-stone-100/80 border border-stone-200 rounded text-[11px] font-medium text-stone-800">
          <span className="font-mono uppercase text-[10px] text-stone-500 mr-1.5">Amount in Words:</span>
          <span className="font-semibold">{amountInWords}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-end gap-4 pt-3 border-t border-dashed border-stone-300 text-xs">
        <div className="flex items-center gap-4">
          {ftrCfg.showQrCode && (
            <div className="flex items-center gap-2.5">
              <DeterministicQrSvg value={qrPayload} size={58} />
              <div className="text-[10px] text-stone-500 font-mono">
                <span>Scan to verify / pay</span>
                <span className="block font-bold text-stone-800">{billSettings.hotelLegalName}</span>
                {ftrCfg.showCopyLabel && (
                  <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-stone-900 text-white text-[9px] font-bold rounded">
                    {copyLabel}
                  </span>
                )}
              </div>
            </div>
          )}
          {ftrCfg.showBarcode && (
            <div className="text-center">
              <DeterministicBarcodeSvg code={invoice.invoiceNumber} />
              <div className="text-[9px] font-mono text-stone-400 mt-0.5">{invoice.invoiceNumber}</div>
            </div>
          )}
        </div>

        {ftrCfg.showSignatoryStamp && (
          <div className="text-right">
            <div className="h-9 border-b border-stone-400 w-44 mb-1 ml-auto"></div>
            <span className="text-[11px] font-semibold text-stone-800 block">
              {billSettings.authorizedSignatoryName}
            </span>
            <span className="text-[10px] text-stone-400 uppercase font-mono">
              {billSettings.authorizedSignatoryTitle || 'Authorized Signatory'}
            </span>
          </div>
        )}
      </div>

      {(ftrCfg.showRemarksNote || ftrCfg.showTermsAndConditions) && (
        <div className="text-[10px] text-stone-500 space-y-1 pt-2 border-t border-stone-200">
          {ftrCfg.showRemarksNote && billSettings.footerNote && (
            <p className="italic">“{billSettings.footerNote}”</p>
          )}
          {ftrCfg.showTermsAndConditions && billSettings.termsAndConditions && (
            <p className="text-[9.5px] text-stone-400">{billSettings.termsAndConditions}</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-stone-900 rounded-2xl max-w-5xl w-full border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden my-4 sm:my-8 flex flex-col max-h-[92vh] animate-fade-in">
        {/* Modal Top Control Bar (Hidden during actual print) */}
        <div className="p-3.5 bg-stone-100 dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700 flex flex-wrap items-center justify-between gap-2.5 print:hidden">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-600" />
            <div>
              <h3 className="font-serif font-bold text-sm text-stone-900 dark:text-stone-50 flex items-center gap-2">
                <span>Official Hotel Bill · {invoice.invoiceNumber}</span>
                {invoice.paymentStatus === 'voided' && (
                  <span className="px-1.5 py-0.5 bg-red-600 text-white rounded text-[10px] font-mono">
                    VOIDED
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-stone-500 font-mono">
                {invoice.roomNumber} · {paperSpec.label} · {copyLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
            {/* Live Currency Selector */}
            <div
              className="inline-flex items-center rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900 p-0.5 text-[11px] font-mono"
              role="group"
              aria-label="Invoice Print Currency"
            >
              {(['NPR', 'INR', 'USD'] as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setActiveCurrency(code);
                    setCurrentCurrency(code);
                  }}
                  className={`px-2 py-1 rounded-md font-semibold transition cursor-pointer ${
                    activeCurrency === code
                      ? 'bg-amber-700 text-white shadow-xs'
                      : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            {/* Printer Profile Switcher */}
            <select
              aria-label="Printer Page Size"
              value={printerProfile}
              onChange={(e) => handleSelectPrinter(e.target.value as PrinterProfileId)}
              className="px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900 text-[11px] font-mono font-semibold text-stone-800 dark:text-stone-100"
            >
              {PRINTER_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            {/* Copy Label Selector */}
            <select
              aria-label="Bill Copy Label"
              value={copyLabel}
              onChange={(e) => setCopyLabel(e.target.value as BillCopyLabel)}
              className="px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900 text-[11px] font-mono font-semibold text-stone-800 dark:text-stone-100"
            >
              {COPY_LABELS.map((lbl) => (
                <option key={lbl} value={lbl}>
                  {lbl}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowPrinterOptions(!showPrinterOptions)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border ${
                showPrinterOptions
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white dark:bg-stone-700 text-stone-700 dark:text-stone-200 border-stone-300 dark:border-stone-600'
              }`}
              title="Printer margins, scaling & custom paper dimensions"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Page Setup</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdjustments(!showAdjustments)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border ${
                showAdjustments
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-white dark:bg-stone-700 text-stone-800 dark:text-stone-200 border-stone-300 dark:border-stone-600'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Adjust</span>
            </button>

            {canVoidInvoices && invoice.paymentStatus !== 'voided' && (
              <button
                type="button"
                onClick={() => setShowVoidPrompt(!showVoidPrompt)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold flex items-center gap-1"
                title="Void invoice with audit reason"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Void</span>
              </button>
            )}

            {invoice.paymentStatus !== 'paid' && invoice.paymentStatus !== 'voided' && onMarkPaid && (
              <button
                type="button"
                onClick={onMarkPaid}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Paid</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold flex items-center gap-1.5 shadow cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Invoice</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-3.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-900 text-white text-xs font-semibold flex items-center gap-1.5 shadow cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save / Download PDF</span>
            </button>

            <ModalDismissButton onClose={onClose} ariaLabel="Close bill preview" />
          </div>
        </div>

        {/* Status Banner */}
        {printStatusNotice && (
          <div className="px-4 py-2 bg-amber-100 dark:bg-amber-950/80 border-b border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between print:hidden">
            <span className="font-medium flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5 text-amber-700" />
              {printStatusNotice}
            </span>
            <button onClick={() => setPrintStatusNotice(null)} className="font-bold px-1.5">
              ✕
            </button>
          </div>
        )}

        {/* Void Confirmation Bar */}
        {showVoidPrompt && canVoidInvoices && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
            <span className="font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
              <Ban className="w-4 h-4" /> Void Invoice Reason:
            </span>
            <input
              type="text"
              value={voidReasonInput}
              onChange={(e) => setVoidReasonInput(e.target.value)}
              placeholder="e.g. Duplicate folio / Guest billing correction"
              className="flex-1 min-w-[200px] px-2.5 py-1 rounded border bg-white dark:bg-stone-900"
            />
            <button
              type="button"
              onClick={handleVoidInvoice}
              className="px-3 py-1 rounded bg-rose-700 text-white font-semibold"
            >
              Confirm Void
            </button>
          </div>
        )}

        {/* Printer Margins, Scale & Custom Page Setup */}
        {showPrinterOptions && (
          <div className="p-3.5 bg-stone-50 dark:bg-stone-800/80 border-b border-stone-200 dark:border-stone-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs print:hidden">
            <div>
              <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">Margin (mm)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={marginMm}
                onChange={(e) => setMarginMm(Number(e.target.value))}
                className="w-full px-2 py-1 rounded border bg-white dark:bg-stone-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">Print Scale (%)</label>
              <input
                type="number"
                min={50}
                max={130}
                step={5}
                value={scalePercent}
                onChange={(e) => setScalePercent(Number(e.target.value))}
                className="w-full px-2 py-1 rounded border bg-white dark:bg-stone-900 font-mono"
              />
            </div>
            {printerProfile === 'custom' && (
              <>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">Width (mm)</label>
                  <input
                    type="number"
                    min={48}
                    max={420}
                    value={customWidthMm}
                    onChange={(e) => setCustomWidthMm(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded border bg-white dark:bg-stone-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">Height (mm)</label>
                  <input
                    type="number"
                    min={60}
                    max={600}
                    value={customHeightMm}
                    onChange={(e) => setCustomHeightMm(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded border bg-white dark:bg-stone-900 font-mono"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* Pre-Print Adjustments Panel */}
        {showAdjustments && (
          <div className="p-4 bg-amber-50/70 dark:bg-stone-800/80 border-b border-amber-200/80 dark:border-stone-700 print:hidden space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white dark:bg-stone-900 p-3 rounded-xl border border-amber-200 dark:border-stone-700">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-semibold text-stone-700 dark:text-stone-300 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-amber-700" />
                    <span>Discount Percentage (%):</span>
                  </label>
                  {!canApproveDiscounts && (
                    <span className="text-[10px] text-rose-600 flex items-center gap-1 font-mono">
                      <ShieldAlert className="w-3 h-3" /> Approval Required
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="0"
                    max="50"
                    step="5"
                    disabled={!canApproveDiscounts}
                    value={discountPercent}
                    onChange={(e) => applyDiscount(Number(e.target.value))}
                    className="flex-1 accent-amber-600 disabled:opacity-40"
                  />
                  <span className="font-mono font-bold text-sm w-12 text-right">{discountPercent}%</span>
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  {[0, 5, 10, 15, 20].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={pct > 0 && !canApproveDiscounts}
                      onClick={() => applyDiscount(pct)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold disabled:opacity-40 ${
                        discountPercent === pct
                          ? 'bg-amber-700 text-white'
                          : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                      }`}
                    >
                      {pct === 0 ? 'None' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Add Custom Charge / Adjustment:
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="Code"
                    value={adjustmentCode}
                    onChange={(e) => setAdjustmentCode(e.target.value)}
                    className="w-16 px-2 py-1 text-xs font-mono border rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                  <input
                    type="text"
                    placeholder="Description (e.g. Late Checkout)"
                    value={adjustmentDesc}
                    onChange={(e) => setAdjustmentDesc(e.target.value)}
                    className="flex-1 px-2.5 py-1 text-xs border rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                  <input
                    type="number"
                    placeholder="USD"
                    value={adjustmentAmount || ''}
                    onChange={(e) => setAdjustmentAmount(Number(e.target.value))}
                    className="w-20 px-2 py-1 text-xs font-mono border rounded-lg bg-stone-50 dark:bg-stone-800"
                  />
                  <button
                    type="button"
                    onClick={handleAddLineItem}
                    disabled={!adjustmentDesc.trim() || adjustmentAmount === 0}
                    className="px-2.5 py-1 rounded-lg bg-stone-900 text-white text-xs font-bold disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-stone-200 dark:border-stone-700 items-end">
              <div>
                <label className="block text-[10px] font-mono text-stone-500">Rounding Adj (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={roundingInput}
                  onChange={(e) => setRoundingInput(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded border bg-stone-50 dark:bg-stone-800 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-stone-500">Change Returned (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={changeReturnedInput}
                  onChange={(e) => setChangeReturnedInput(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded border bg-stone-50 dark:bg-stone-800 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-stone-500">Payment Reference ID</label>
                <input
                  type="text"
                  placeholder="TXN / RRN / Voucher"
                  value={paymentRefInput}
                  onChange={(e) => setPaymentRefInput(e.target.value)}
                  className="w-full px-2 py-1 rounded border bg-stone-50 dark:bg-stone-800 font-mono"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyPaymentMeta}
                className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold"
              >
                Apply Meta & Rounding
              </button>
            </div>

            <div className="bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-stone-200 dark:border-stone-700">
              <span className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1">
                Line Items ({invoice.items.length}):
              </span>
              <div className="flex flex-wrap gap-2">
                {invoice.items.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-800 px-2.5 py-1 rounded-lg text-[11px]"
                  >
                    <span className="font-medium">
                      {it.quantity}x {it.description}
                    </span>
                    <span className="font-mono font-bold text-amber-800">{fmtMoney(it.amountUSD)}</span>
                    {invoice.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLineItem(it.id)}
                        className="text-stone-400 hover:text-red-600 ml-1"
                        title="Remove line item"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Printable Bill Area */}
        <div
          id="printable-invoice-area"
          className={`p-4 sm:p-8 overflow-y-auto bg-white text-stone-900 font-sans mx-auto w-full ${previewMaxWidthClass}`}
          ref={printAreaRef}
        >
          {/* VOIDED WATERMARK STRIP */}
          {invoice.paymentStatus === 'voided' && (
            <div className="mb-3 px-3 py-2 bg-rose-50 border-2 border-rose-500 text-rose-800 rounded text-center font-mono text-xs font-bold uppercase tracking-wider">
              VOIDED INVOICE {invoice.voidReason ? `— ${invoice.voidReason}` : ''}
            </div>
          )}

          {/* ==================== TEMPLATE 1: HERITAGE GOLD ==================== */}
          {template === 'heritage-gold' && (
            <div className={`${spacingClass} ${frameBorderClass} p-6 sm:p-8 rounded-xl bg-amber-50/20`}>
              <div
                className={`flex flex-col ${
                  hdrCfg.headerAlignment === 'center'
                    ? 'items-center text-center'
                    : 'sm:flex-row sm:items-start justify-between'
                } gap-4 border-b-2 border-amber-800/40 pb-5`}
              >
                <div className={`flex items-center gap-4 ${hdrCfg.headerAlignment === 'center' ? 'flex-col' : ''}`}>
                  {hdrCfg.showLogo && billSettings.hotelLogoUrl && (
                    <img
                      src={billSettings.hotelLogoUrl}
                      alt="Kamal Hotel Logo"
                      className="h-16 w-16 object-contain rounded-lg border border-amber-900/20 bg-white p-1"
                    />
                  )}
                  <div>
                    <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-amber-950 uppercase">
                      {billSettings.hotelLegalName}
                    </h1>
                    {hdrCfg.showAddress && (
                      <p className="text-xs text-amber-900/80 font-medium">
                        {billSettings.addressLine || 'Kamalpokhari Marg, Ward No. 1, Kathmandu, Nepal'}
                      </p>
                    )}
                    <div className="text-[11px] text-amber-800/70 font-mono mt-1">
                      {hdrCfg.showPanVat && (
                        <span>
                          PAN/VAT Reg: <span className="font-bold text-amber-950">{billSettings.panVatNumber}</span>
                        </span>
                      )}
                      {hdrCfg.showContactPhone && billSettings.contactSupportPhone && (
                        <span> · Ph: {billSettings.contactSupportPhone}</span>
                      )}
                      {hdrCfg.showContactEmail && billSettings.contactEmail && (
                        <span> · {billSettings.contactEmail}</span>
                      )}
                    </div>
                    {hdrCfg.customBannerNote && (
                      <p className="text-[11px] font-semibold text-amber-900 mt-1">{hdrCfg.customBannerNote}</p>
                    )}
                  </div>
                </div>

                <div className="text-left sm:text-right font-mono">
                  <div className="inline-block px-3 py-1 bg-amber-900 text-amber-100 text-xs font-bold uppercase tracking-wider rounded">
                    TAX INVOICE {ftrCfg.showCopyLabel ? `· ${copyLabel}` : ''}
                  </div>
                  {hdrCfg.showWatermarkBanner && billSettings.watermarkText && (
                    <div className="text-[9px] text-amber-800/60 uppercase font-mono tracking-widest mt-0.5">
                      {billSettings.watermarkText}
                    </div>
                  )}
                  {metaCfg.showInvoiceNumber && (
                    <div className="text-sm font-bold text-amber-950 mt-1">{invoice.invoiceNumber}</div>
                  )}
                  {metaCfg.showIssuedAt && <div className="text-xs text-stone-500">Date: {invoice.issuedAt}</div>}
                  {metaCfg.showBookingCode && (
                    <div className="text-xs text-stone-500">
                      Booking Ref: <span className="font-bold text-stone-800">{invoice.bookingCode}</span>
                    </div>
                  )}
                  {metaCfg.showOperatorActor && (
                    <div className="text-[10px] text-stone-500">Operator: {actorLabel}</div>
                  )}
                </div>
              </div>

              {/* Guest & Room Details Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-amber-100/40 p-4 rounded-lg text-xs">
                <div>
                  <span className="text-stone-500 block uppercase font-mono text-[10px]">Guest Name</span>
                  <span className="font-bold text-stone-900 text-sm">{invoice.guestName}</span>
                  {metaCfg.showGuestContact && (
                    <span className="block text-[10px] text-stone-500">{invoice.guestPhone}</span>
                  )}
                </div>
                {metaCfg.showRoomNumber && (
                  <div>
                    <span className="text-stone-500 block uppercase font-mono text-[10px]">Allocated Room</span>
                    <span className="font-bold text-amber-900 text-sm">{invoice.roomNumber}</span>
                  </div>
                )}
                {metaCfg.showStayDates && (
                  <div>
                    <span className="text-stone-500 block uppercase font-mono text-[10px]">Check-In / Out</span>
                    <span className="font-mono text-stone-800">
                      {invoice.checkInDate} &rarr; {invoice.checkOutDate}
                    </span>
                  </div>
                )}
                {metaCfg.showPaymentStatusBadge && (
                  <div>
                    <span className="text-stone-500 block uppercase font-mono text-[10px]">Payment Status</span>
                    <span
                      className={`font-bold uppercase font-mono ${
                        invoice.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      ● {invoice.paymentStatus} ({invoice.paymentMethod})
                    </span>
                  </div>
                )}
              </div>

              {renderLineItemsTable('bg-amber-900 text-amber-50', 'divide-amber-900/10', 'text-amber-800')}

              <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-4 border-t-2 border-amber-900/20">
                <div className="max-w-xs text-[11px] text-stone-500 space-y-2">
                  {invoice.notes && <p className="font-medium text-stone-600">{invoice.notes}</p>}
                  <p className="text-[10px] font-mono">
                    {hdrCfg.showContactEmail && billSettings.contactEmail
                      ? `Accounts: ${billSettings.contactEmail}`
                      : ''}
                  </p>
                </div>
                {renderSummaryBlock('bg-amber-50/60 border border-amber-900/15', 'text-amber-950')}
              </div>

              {renderFooterBlock()}
            </div>
          )}

          {/* ==================== TEMPLATE 2: EXECUTIVE MODERN ==================== */}
          {template === 'executive-modern' && (
            <div className={`${spacingClass} ${frameBorderClass} p-5 sm:p-7 bg-white rounded-lg`}>
              <div className="flex justify-between items-start border-b-2 border-stone-900 pb-5">
                <div className="flex items-start gap-3">
                  {hdrCfg.showLogo && billSettings.hotelLogoUrl && (
                    <img src={billSettings.hotelLogoUrl} alt="Logo" className="w-12 h-12 object-contain border p-1 rounded" />
                  )}
                  <div>
                    <h1 className="text-3xl font-black tracking-tight text-stone-900 uppercase">INVOICE</h1>
                    <p className="text-xs font-bold text-stone-700 mt-1">{billSettings.hotelLegalName}</p>
                    {hdrCfg.showAddress && (
                      <p className="text-xs text-stone-500">{billSettings.addressLine || 'Kamalpokhari, Kathmandu, Nepal'}</p>
                    )}
                    {hdrCfg.showPanVat && (
                      <p className="text-xs text-stone-500 font-mono">VAT: {billSettings.panVatNumber}</p>
                    )}
                    {hdrCfg.showContactPhone && (
                      <p className="text-[11px] text-stone-500 font-mono">{billSettings.contactSupportPhone}</p>
                    )}
                  </div>
                </div>
                <div className="text-right font-mono text-xs space-y-1">
                  {ftrCfg.showCopyLabel && (
                    <span className="inline-block px-2 py-0.5 bg-stone-900 text-white text-[10px] font-bold rounded">
                      {copyLabel}
                    </span>
                  )}
                  {metaCfg.showInvoiceNumber && (
                    <div className="text-base font-bold text-stone-900">#{invoice.invoiceNumber}</div>
                  )}
                  {metaCfg.showIssuedAt && <div>Issued: {invoice.issuedAt}</div>}
                  {metaCfg.showRoomNumber && (
                    <div>
                      Room: <span className="font-bold">{invoice.roomNumber}</span>
                    </div>
                  )}
                  {metaCfg.showOperatorActor && <div className="text-[10px] text-stone-500">By: {actorLabel}</div>}
                  {metaCfg.showPaymentStatusBadge && (
                    <div
                      className={`font-bold uppercase ${
                        invoice.paymentStatus === 'paid' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      Status: {invoice.paymentStatus}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs bg-stone-50 p-4 rounded-lg">
                <div>
                  <span className="text-stone-400 font-mono uppercase text-[10px] block">Billed To</span>
                  <span className="font-bold text-sm text-stone-900">{invoice.guestName}</span>
                  {metaCfg.showGuestContact && (
                    <>
                      <span className="block text-stone-500">{invoice.guestEmail}</span>
                      <span className="block text-stone-500">{invoice.guestPhone}</span>
                    </>
                  )}
                </div>
                <div className="text-right">
                  {metaCfg.showStayDates && (
                    <>
                      <span className="text-stone-400 font-mono uppercase text-[10px] block">Reservation Dates</span>
                      <span className="font-mono">
                        {invoice.checkInDate} to {invoice.checkOutDate}
                      </span>
                    </>
                  )}
                  {metaCfg.showBookingCode && (
                    <span className="block text-stone-500 font-mono">Code: {invoice.bookingCode}</span>
                  )}
                </div>
              </div>

              {renderLineItemsTable('bg-stone-900 text-white', 'divide-stone-200', 'text-stone-600')}

              <div className="flex justify-end pt-2">
                {renderSummaryBlock('bg-stone-50 border border-stone-300', 'text-stone-900')}
              </div>

              {renderFooterBlock()}
            </div>
          )}

          {/* ==================== TEMPLATE 3: MINIMALIST CLEAN ==================== */}
          {template === 'minimalist-clean' && (
            <div className={`${spacingClass} text-stone-800 font-sans p-5 border border-stone-200 rounded-lg`}>
              <div className="flex justify-between items-center pb-4 border-b border-stone-200">
                <div className="flex items-center gap-3">
                  {hdrCfg.showLogo && billSettings.hotelLogoUrl && (
                    <img src={billSettings.hotelLogoUrl} alt="Logo" className="w-10 h-10 object-contain" />
                  )}
                  <div>
                    <h2 className="text-xl font-light tracking-wide text-stone-900 uppercase">
                      {billSettings.hotelLegalName}
                    </h2>
                    <p className="text-xs text-stone-400">
                      {hdrCfg.showAddress ? billSettings.addressLine : 'Kathmandu'}
                      {hdrCfg.showPanVat ? ` · VAT ${billSettings.panVatNumber}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono text-xs">
                  {ftrCfg.showCopyLabel && <span className="block text-[9px] text-stone-500">{copyLabel}</span>}
                  {metaCfg.showInvoiceNumber && <span className="font-bold">{invoice.invoiceNumber}</span>}
                  {metaCfg.showIssuedAt && <span className="block text-[10px] text-stone-400">{invoice.issuedAt}</span>}
                </div>
              </div>

              <div className="text-xs flex flex-wrap justify-between py-1 text-stone-600 gap-2">
                <div>
                  Guest: <strong className="text-stone-900">{invoice.guestName}</strong>{' '}
                  {metaCfg.showRoomNumber ? `(${invoice.roomNumber})` : ''}
                </div>
                {metaCfg.showStayDates && (
                  <div>
                    Dates: {invoice.checkInDate} — {invoice.checkOutDate}
                  </div>
                )}
                {metaCfg.showOperatorActor && <div className="font-mono text-[10px]">Staff: {actorLabel}</div>}
              </div>

              {renderLineItemsTable('bg-stone-100 text-stone-700', 'divide-stone-100', 'text-stone-500')}

              <div className="flex justify-end">
                {renderSummaryBlock('bg-white border border-stone-200', 'text-stone-900')}
              </div>

              {renderFooterBlock()}
            </div>
          )}

          {/* ==================== TEMPLATE 4: REGAL HIMALAYAN ==================== */}
          {template === 'regal-himalayan' && (
            <div className={`${spacingClass} p-6 sm:p-8 rounded-xl bg-gradient-to-br from-rose-950/5 via-stone-50 to-amber-950/5 border-2 border-rose-900/30`}>
              <div className="flex justify-between items-center border-b-2 border-rose-900 pb-4">
                <div className="flex items-center gap-3">
                  {hdrCfg.showLogo && billSettings.hotelLogoUrl && (
                    <img src={billSettings.hotelLogoUrl} alt="Logo" className="w-14 h-14 object-contain rounded" />
                  )}
                  <div>
                    <h2 className="font-serif text-2xl font-bold text-rose-950 tracking-wider uppercase">
                      {billSettings.hotelLegalName || themeConfig.hotelName}
                    </h2>
                    {hdrCfg.showAddress && (
                      <p className="text-xs text-rose-900/70">
                        {billSettings.addressLine || 'Kamalpokhari Heritage District, Kathmandu'}
                      </p>
                    )}
                    {hdrCfg.showPanVat && (
                      <p className="text-[11px] font-mono text-rose-900/70">PAN/VAT: {billSettings.panVatNumber}</p>
                    )}
                  </div>
                </div>
                <div className="text-right font-mono text-xs">
                  {ftrCfg.showCopyLabel && (
                    <span className="inline-block px-2 py-0.5 bg-rose-950 text-white text-[10px] rounded mb-1">
                      {copyLabel}
                    </span>
                  )}
                  {metaCfg.showInvoiceNumber && (
                    <div className="text-rose-900 font-bold text-sm">FOLIO: {invoice.invoiceNumber}</div>
                  )}
                  {metaCfg.showIssuedAt && <div className="text-stone-500">{invoice.issuedAt}</div>}
                  {metaCfg.showOperatorActor && <div className="text-[10px] text-stone-500">{actorLabel}</div>}
                </div>
              </div>

              {renderLineItemsTable('bg-rose-950 text-white', 'divide-rose-950/10', 'text-rose-900')}

              <div className="flex justify-end pt-3 border-t-2 border-rose-900/30">
                {renderSummaryBlock('bg-rose-50/60 border border-rose-900/20', 'text-rose-950')}
              </div>

              {renderFooterBlock()}
            </div>
          )}

          {/* ==================== TEMPLATE 5: COMPACT POS THERMAL (58mm / 80mm / Thermal) ==================== */}
          {template === 'compact-pos-thermal' && (
            <div
              className={`${
                printerProfile === 'thermal_58mm' ? 'max-w-[215px] text-[10px]' : 'max-w-[300px] text-[11px]'
              } mx-auto font-mono space-y-2.5 p-3 border border-dashed border-stone-400 bg-white rounded`}
            >
              <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-stone-400">
                {ftrCfg.showCopyLabel && (
                  <div className="font-bold text-[10px] tracking-widest">[ {copyLabel} ]</div>
                )}
                <div className="font-bold text-sm uppercase">{billSettings.hotelLegalName}</div>
                {hdrCfg.showAddress && (
                  <div className="text-[10px] text-stone-600">{billSettings.addressLine || 'Kamalpokhari, Kathmandu'}</div>
                )}
                {hdrCfg.showPanVat && <div className="text-[10px] text-stone-600">PAN/VAT: {billSettings.panVatNumber}</div>}
                {hdrCfg.showContactPhone && <div className="text-[10px] text-stone-600">Tel: {billSettings.contactSupportPhone}</div>}
                {hdrCfg.customBannerNote && <div className="text-[10px] font-bold">{hdrCfg.customBannerNote}</div>}
                {metaCfg.showInvoiceNumber && <div className="text-[10px] font-bold">RCPT #{invoice.invoiceNumber}</div>}
                {metaCfg.showIssuedAt && <div className="text-[10px]">{invoice.issuedAt}</div>}
              </div>

              <div className="space-y-0.5 border-b border-dashed border-stone-400 pb-2 text-[10px]">
                <div>GUEST: {invoice.guestName}</div>
                {metaCfg.showRoomNumber && <div>ROOM: {invoice.roomNumber}</div>}
                {metaCfg.showBookingCode && <div>REF: {invoice.bookingCode}</div>}
                {metaCfg.showOperatorActor && <div>STAFF: {actorLabel}</div>}
              </div>

              <div className="space-y-1 border-b border-dashed border-stone-400 pb-2">
                {invoice.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate">
                      {liCfg.showCodeColumn && it.itemCode ? `[${it.itemCode}] ` : ''}
                      {liCfg.showQuantityColumn ? `${it.quantity}x ` : ''}
                      {it.description}
                    </span>
                    <span className="font-bold shrink-0">{fmtMoney(it.amountUSD)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                {sumCfg.showSubtotal && (
                  <div className="flex justify-between">
                    <span>SUBTOTAL:</span>
                    <span>{fmtMoney(invoice.subtotalUSD)}</span>
                  </div>
                )}
                {sumCfg.showDiscount && invoice.discountAmountUSD > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>DISC ({invoice.discountPercent}%):</span>
                    <span>-{fmtMoney(invoice.discountAmountUSD)}</span>
                  </div>
                )}
                {sumCfg.showServiceCharge && (
                  <div className="flex justify-between">
                    <span>{billSettings.serviceChargeLabel || 'SVC'} ({invoice.serviceChargePercent}%):</span>
                    <span>+{fmtMoney(invoice.serviceChargeAmountUSD)}</span>
                  </div>
                )}
                {sumCfg.showTaxBreakdown && (
                  <div className="flex justify-between">
                    <span>{billSettings.taxLabel || 'VAT'} ({invoice.taxPercent}%):</span>
                    <span>+{fmtMoney(invoice.taxAmountUSD)}</span>
                  </div>
                )}
                {sumCfg.showRoundingAdjustment && Boolean(invoice.roundingAdjustmentUSD) && (
                  <div className="flex justify-between">
                    <span>ROUNDING:</span>
                    <span>{fmtMoney(invoice.roundingAdjustmentUSD || 0)}</span>
                  </div>
                )}
                {sumCfg.showGrandTotal && (
                  <div className="flex justify-between font-bold text-xs pt-1 border-t border-dashed border-stone-400">
                    <span>TOTAL ({activeCurrency}):</span>
                    <span>{fmtMoney(invoice.grandTotalUSD)}</span>
                  </div>
                )}
                {payCfg.showAmountPaid && (
                  <div className="flex justify-between">
                    <span>PAID ({invoice.paymentMethod}):</span>
                    <span>{fmtMoney(invoice.amountPaidUSD)}</span>
                  </div>
                )}
                {payCfg.showBalanceDue && (
                  <div className="flex justify-between font-bold">
                    <span>BAL DUE:</span>
                    <span>{fmtMoney(invoice.balanceDueUSD)}</span>
                  </div>
                )}
                {payCfg.showChangeReturned && Boolean(invoice.changeReturnedUSD) && (
                  <div className="flex justify-between">
                    <span>CHANGE:</span>
                    <span>{fmtMoney(invoice.changeReturnedUSD || 0)}</span>
                  </div>
                )}
                {payCfg.showReferenceId && invoice.paymentReferenceId && (
                  <div className="flex justify-between text-[9px]">
                    <span>TXN REF:</span>
                    <span>{invoice.paymentReferenceId}</span>
                  </div>
                )}
              </div>

              {sumCfg.showAmountInWords && (
                <div className="text-[9px] pt-1 border-t border-dashed border-stone-300 text-stone-700">
                  {amountInWords}
                </div>
              )}

              {ftrCfg.showBarcode && (
                <div className="pt-2 text-center">
                  <DeterministicBarcodeSvg code={invoice.invoiceNumber} compact />
                </div>
              )}

              {ftrCfg.showQrCode && (
                <div className="flex justify-center pt-1">
                  <DeterministicQrSvg value={qrPayload} size={46} />
                </div>
              )}

              {ftrCfg.showRemarksNote && billSettings.footerNote && (
                <div className="text-center text-[9.5px] text-stone-500 pt-1 italic">
                  {billSettings.footerNote}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
