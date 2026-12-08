import React, { useState, useMemo } from 'react';
import { useHotel } from '../../context/HotelContext';
import {
  MasterInvoice,
  InvoiceTemplateId,
  BillCopyLabel,
  PrinterProfileId,
  BillRowDensity,
  BillTypographyScale,
  BillBorderStyle,
} from '../../types/hotel';
import { formatCurrency, convertPrice, getThemeClasses } from '../../utils/theme';
import { InvoicePrintModal } from './InvoicePrintModal';
import { ModalDismissButton, useModalDismiss } from '../Common/ModalDismissHandler';
import { useRenderTracker } from '../../hooks/useRenderTracker';
import { mergeBillSettings } from '../../services/restaurantBillingData';
import { numberToCurrencyWords } from '../../utils/printUtility';
import {
  Receipt,
  Printer,
  Plus,
  Search,
  CheckCircle2,
  Sliders,
  Calculator,
  Download,
  Ban,
  QrCode,
} from 'lucide-react';
import { DynamicInvoicingStudio } from './DynamicInvoicingStudio';

export const MasterBillingManager: React.FC = () => {
  useRenderTracker('MasterBillingManager');
  const {
    invoices,
    billSettings,
    updateBillSettings,
    updateInvoice,
    generateInvoiceForBooking,
    addPaymentToInvoice,
    bookings,
    currentCurrency,
    themeConfig,
    activeRole,
    activeUser,
  } = useHotel();

  const perms = activeUser?.permissions || [];
  const canEditBillSettings =
    activeRole === 'super_admin' ||
    activeRole === 'admin' ||
    activeRole === 'hotel_manager' ||
    Boolean(
      perms.includes('all_access') ||
        perms.includes('modify_rates') ||
        perms.includes('edit_cms') ||
        perms.includes('manage_billing_templates')
    );

  const canVoidInvoices =
    activeRole === 'super_admin' ||
    activeRole === 'admin' ||
    activeRole === 'hotel_manager' ||
    Boolean(perms.includes('all_access') || perms.includes('void_invoices') || perms.includes('view_finances'));

  const canExportReports =
    activeRole === 'super_admin' ||
    activeRole === 'admin' ||
    activeRole === 'hotel_manager' ||
    Boolean(perms.includes('all_access') || perms.includes('export_reports') || perms.includes('view_finances'));

  const themeClasses = getThemeClasses(themeConfig.palette);

  const [activeSubTab, setActiveSubTab] = useState<'invoices' | 'dynamic' | 'settings'>('invoices');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'refunded' | 'voided'>('all');

  const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState<MasterInvoice | null>(null);
  const [isNewInvoiceOpen, setIsNewInvoiceOpen] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string>(bookings[0]?.id || '');

  useModalDismiss(isNewInvoiceOpen, () => setIsNewInvoiceOpen(false));

  const [settingsForm, setSettingsForm] = useState(() => mergeBillSettings(billSettings));
  const [saveSuccess, setSaveSuccess] = useState(false);

  React.useEffect(() => {
    setSettingsForm(mergeBillSettings(billSettings));
  }, [billSettings]);

  React.useEffect(() => {
    if (!selectedBookingId && bookings.length > 0) {
      setSelectedBookingId(bookings[0].id);
    }
  }, [bookings, selectedBookingId]);

  const filteredInvoices = useMemo(() => {
    const q = search.toLowerCase();
    return invoices.filter((inv) => {
      const matchesSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.guestName.toLowerCase().includes(q) ||
        inv.roomNumber.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || inv.paymentStatus === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [invoices, search, statusFilter]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateBillSettings(settingsForm);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3500);
  };

  const handleExportCsv = () => {
    const headers = [
      'Invoice #',
      'Issued At',
      'Guest Name',
      'Room',
      'Booking Code',
      'Status',
      'Payment Method',
      'Grand Total (USD)',
      'Amount Paid (USD)',
      'Balance Due (USD)',
      'Operator',
    ];
    const escapeCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredInvoices.map((inv) =>
      [
        inv.invoiceNumber,
        inv.issuedAt,
        inv.guestName,
        inv.roomNumber,
        inv.bookingCode,
        inv.paymentStatus,
        inv.paymentMethod,
        inv.grandTotalUSD.toFixed(2),
        inv.amountPaidUSD.toFixed(2),
        inv.balanceDueUSD.toFixed(2),
        inv.operatorName || 'System',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kamal_hotel_invoices_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const templates: { id: InvoiceTemplateId; name: string; desc: string }[] = [
    { id: 'heritage-gold', name: 'Heritage Gold (Nepali Border)', desc: 'Regal maroon & gold frame with authentic Nepali borders and dual QR box' },
    { id: 'executive-modern', name: 'Executive Modern (Corporate)', desc: 'High-contrast bold monochromatic typography with detailed service categorization' },
    { id: 'minimalist-clean', name: 'Minimalist Clean (Boutique)', desc: 'Understated elegance, airy whitespace, and subtle divider rules' },
    { id: 'regal-himalayan', name: 'Regal Himalayan (Burgundy)', desc: 'Rich mountain sapphire & burgundy accents ideal for suite luxury folios' },
    { id: 'compact-pos-thermal', name: 'Compact POS Thermal Slip', desc: '58mm/80mm receipt format for front desk thermal printers and express checkouts' },
  ];

  const hdr = settingsForm.headerConfig!;
  const meta = settingsForm.metadataConfig!;
  const li = settingsForm.lineItemsConfig!;
  const sum = settingsForm.summaryConfig!;
  const pay = settingsForm.paymentConfig!;
  const ftr = settingsForm.footerConfig!;
  const typo = settingsForm.typographyConfig!;
  const prn = settingsForm.printerDefaults!;

  const toggleBox = (label: string, checked: boolean, onChange: (val: boolean) => void) => (
    <label className="flex items-center gap-2 p-2 rounded-lg bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 cursor-pointer text-[11px]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-amber-700 rounded"
      />
      <span className="font-medium text-stone-800 dark:text-stone-200">{label}</span>
    </label>
  );

  return (
    <div className="space-y-6">
      {/* Sub tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-3">
        <div className="flex items-center flex-wrap gap-2">
          <button
            onClick={() => setActiveSubTab('invoices')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'invoices'
                ? 'bg-amber-800 text-white'
                : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Master Invoices & Guest Folios ({invoices.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('dynamic')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'dynamic'
                ? 'bg-amber-800 text-white'
                : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Dynamic Invoicing Studio</span>
          </button>

          {canEditBillSettings && (
            <button
              onClick={() => setActiveSubTab('settings')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeSubTab === 'settings'
                  ? 'bg-amber-800 text-white'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Bill & Template Settings (5 Designs)</span>
            </button>
          )}
        </div>

        {activeSubTab === 'invoices' && (
          <div className="flex items-center gap-2">
            {canExportReports && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 flex items-center gap-1.5 hover:bg-stone-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            )}
            <button
              onClick={() => setIsNewInvoiceOpen(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow ${themeClasses.primary}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Generate Bill from Booking</span>
            </button>
          </div>
        )}
      </div>

      {/* ===================== TAB 1: INVOICES LIST ===================== */}
      {activeSubTab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 max-w-sm">
              <input
                type="text"
                placeholder="Search by invoice #, guest, room..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded bg-white dark:bg-stone-900 border text-xs"
              />
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2" />
            </div>

            <div className="flex items-center flex-wrap gap-1.5 font-medium">
              <span className="text-stone-400">Status:</span>
              {(['all', 'paid', 'pending', 'refunded', 'voided'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded capitalize ${
                    statusFilter === st
                      ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 font-bold'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-stone-600 dark:text-stone-300">
                <thead className="bg-stone-50 dark:bg-stone-800/80 text-[11px] uppercase tracking-wider font-mono border-b">
                  <tr>
                    <th className="py-3 px-4">Invoice # & Date</th>
                    <th className="py-3 px-3">Guest & Room</th>
                    <th className="py-3 px-3">Service Charges & Tax</th>
                    <th className="py-3 px-3">Total Payable</th>
                    <th className="py-3 px-3">Payment Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-stone-50/50 dark:hover:bg-stone-800/40">
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-stone-900 dark:text-stone-100">
                          {inv.invoiceNumber}
                        </div>
                        <div className="text-[11px] text-stone-400 font-mono">Issued: {inv.issuedAt}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-stone-900 dark:text-stone-100">{inv.guestName}</div>
                        <div className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                          {inv.roomNumber} ({inv.checkInDate} &rarr; {inv.checkOutDate})
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px]">
                        <div>
                          Svc ({inv.serviceChargePercent}%): +
                          {formatCurrency(
                            convertPrice(inv.serviceChargeAmountUSD, currentCurrency, themeConfig.exchangeRates),
                            currentCurrency
                          )}
                        </div>
                        <div className="text-stone-400">
                          VAT ({inv.taxPercent}%): +
                          {formatCurrency(
                            convertPrice(inv.taxAmountUSD, currentCurrency, themeConfig.exchangeRates),
                            currentCurrency
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-sm text-stone-900 dark:text-stone-100">
                        {formatCurrency(
                          convertPrice(inv.grandTotalUSD, currentCurrency, themeConfig.exchangeRates),
                          currentCurrency
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-bold ${
                            inv.paymentStatus === 'paid'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : inv.paymentStatus === 'voided'
                              ? 'bg-stone-200 text-stone-800 dark:bg-stone-700 dark:text-stone-200 line-through'
                              : inv.paymentStatus === 'refunded'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          ● {inv.paymentStatus} ({inv.paymentMethod})
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedInvoiceForPrint(inv)}
                            className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center gap-1 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print / PDF</span>
                          </button>
                          {canVoidInvoices && inv.paymentStatus !== 'voided' && (
                            <button
                              onClick={() =>
                                updateInvoice(inv.id, {
                                  paymentStatus: 'voided',
                                  voidReason: 'Voided from billing ledger',
                                  voidedAt: new Date().toISOString(),
                                })
                              }
                              className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1"
                              title="Void invoice"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 2: DYNAMIC INVOICING STUDIO ===================== */}
      {activeSubTab === 'dynamic' && <DynamicInvoicingStudio />}

      {/* ===================== TAB 3: BILL & TEMPLATE SETTINGS ===================== */}
      {activeSubTab === 'settings' && canEditBillSettings && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {saveSuccess && (
            <div className="p-3 bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-500 text-emerald-900 dark:text-emerald-200 rounded-xl text-xs flex items-center justify-between animate-fade-in">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>All section controls, printer defaults, and templates saved & synced in real time!</span>
              </div>
              <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">ACTIVE IN REAL-TIME</span>
            </div>
          )}

          {/* Template Selection Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-serif font-bold text-sm text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-amber-600" />
                <span>Select & Customize Bill Template (5 Preset Designs)</span>
              </h4>
              <span className="text-xs text-stone-500">Live preview dynamically updates below</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSettingsForm({ ...settingsForm, template: tpl.id })}
                  className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                    settingsForm.template === tpl.id
                      ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/40 ring-2 ring-amber-600 shadow-sm'
                      : 'border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 hover:border-stone-400'
                  }`}
                >
                  <div>
                    <span className="font-serif font-bold text-xs text-stone-900 dark:text-stone-100 block">
                      {tpl.name}
                    </span>
                    <p className="text-[11px] text-stone-500 mt-1 leading-snug">{tpl.desc}</p>
                  </div>
                  <span className="mt-3 text-[10px] font-mono text-amber-700 dark:text-amber-400 font-bold uppercase">
                    {settingsForm.template === tpl.id ? '✓ Selected' : 'Choose'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Deep Section-by-Section Controls (7 cols) */}
            <div className="lg:col-span-7 space-y-4 text-xs">
              {/* SECTION 1: HEADER & BRANDING */}
              <div className="bg-white dark:bg-stone-900 rounded-xl p-5 border border-stone-200 dark:border-stone-800 shadow-sm space-y-4">
                <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-400 border-b pb-2">
                  1. Header Section (Identity, PAN/VAT, Contact & Visibility)
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Hotel Legal Name</label>
                    <input
                      type="text"
                      value={settingsForm.hotelLegalName}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotelLegalName: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Nepal PAN / VAT Reg No.</label>
                    <input
                      type="text"
                      value={settingsForm.panVatNumber}
                      onChange={(e) => setSettingsForm({ ...settingsForm, panVatNumber: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Address Line</label>
                    <input
                      type="text"
                      value={settingsForm.addressLine || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, addressLine: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Hotel Logo URL</label>
                    <input
                      type="text"
                      value={settingsForm.hotelLogoUrl}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotelLogoUrl: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Support Phone</label>
                    <input
                      type="text"
                      value={settingsForm.contactSupportPhone}
                      onChange={(e) => setSettingsForm({ ...settingsForm, contactSupportPhone: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Billing Email</label>
                    <input
                      type="email"
                      value={settingsForm.contactEmail || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, contactEmail: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Header Banner Note</label>
                    <input
                      type="text"
                      value={hdr.customBannerNote || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          headerConfig: { ...hdr, customBannerNote: e.target.value },
                        })
                      }
                      placeholder="Optional notice banner in header"
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Header Alignment</label>
                    <select
                      value={hdr.headerAlignment}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          headerConfig: { ...hdr, headerAlignment: e.target.value as 'left' | 'center' },
                        })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    >
                      <option value="left">Left Split Layout</option>
                      <option value="center">Centered Letterhead</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {toggleBox('Show Hotel Logo', hdr.showLogo, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showLogo: v } })
                  )}
                  {toggleBox('Show Address', hdr.showAddress, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showAddress: v } })
                  )}
                  {toggleBox('Show PAN / VAT', hdr.showPanVat, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showPanVat: v } })
                  )}
                  {toggleBox('Show Phone', hdr.showContactPhone, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showContactPhone: v } })
                  )}
                  {toggleBox('Show Email', hdr.showContactEmail, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showContactEmail: v } })
                  )}
                  {toggleBox('Show Watermark', hdr.showWatermarkBanner, (v) =>
                    setSettingsForm({ ...settingsForm, headerConfig: { ...hdr, showWatermarkBanner: v } })
                  )}
                </div>
              </div>

              {/* SECTION 2: METADATA & OPERATOR */}
              <div className="bg-white dark:bg-stone-900 rounded-xl p-5 border border-stone-200 dark:border-stone-800 shadow-sm space-y-3">
                <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-400 border-b pb-2">
                  2. Bill / Transaction Metadata & Actor Fields
                </h5>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {toggleBox('Invoice #', meta.showInvoiceNumber, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showInvoiceNumber: v } })
                  )}
                  {toggleBox('Date / Time', meta.showIssuedAt, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showIssuedAt: v } })
                  )}
                  {toggleBox('Booking Ref', meta.showBookingCode, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showBookingCode: v } })
                  )}
                  {toggleBox('Room Number', meta.showRoomNumber, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showRoomNumber: v } })
                  )}
                  {toggleBox('Stay Dates', meta.showStayDates, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showStayDates: v } })
                  )}
                  {toggleBox('Guest Phone/Email', meta.showGuestContact, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showGuestContact: v } })
                  )}
                  {toggleBox('Operator / Role', meta.showOperatorActor, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showOperatorActor: v } })
                  )}
                  {toggleBox('Status Badge', meta.showPaymentStatusBadge, (v) =>
                    setSettingsForm({ ...settingsForm, metadataConfig: { ...meta, showPaymentStatusBadge: v } })
                  )}
                </div>
              </div>

              {/* SECTION 3: LINE ITEMS COLUMNS & DENSITY */}
              <div className="bg-white dark:bg-stone-900 rounded-xl p-5 border border-stone-200 dark:border-stone-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b pb-2">
                  <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-400">
                    3. Line Items Section (Columns & Row Density)
                  </h5>
                  <select
                    aria-label="Line Item Row Density"
                    value={li.rowDensity}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        lineItemsConfig: { ...li, rowDensity: e.target.value as BillRowDensity },
                      })
                    }
                    className="px-2 py-1 rounded border bg-stone-50 dark:bg-stone-800 font-mono text-[11px]"
                  >
                    <option value="compact">Density: Compact</option>
                    <option value="comfortable">Density: Comfortable</option>
                    <option value="spacious">Density: Spacious</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {toggleBox('Item Code Col', li.showCodeColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showCodeColumn: v } })
                  )}
                  {toggleBox('Category Col', li.showCategoryColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showCategoryColumn: v } })
                  )}
                  {toggleBox('Date Subtext', li.showDateSubtext, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showDateSubtext: v } })
                  )}
                  {toggleBox('Quantity Col', li.showQuantityColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showQuantityColumn: v } })
                  )}
                  {toggleBox('Unit Rate Col', li.showRateColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showRateColumn: v } })
                  )}
                  {toggleBox('Line Disc Col', li.showLineDiscountColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showLineDiscountColumn: v } })
                  )}
                  {toggleBox('Line Tax Col', li.showLineTaxColumn, (v) =>
                    setSettingsForm({ ...settingsForm, lineItemsConfig: { ...li, showLineTaxColumn: v } })
                  )}
                </div>
              </div>

              {/* SECTION 4 & 5: SUMMARY, TAX, TOTALS & PAYMENT */}
              <div className="bg-white dark:bg-stone-900 rounded-xl p-5 border border-stone-200 dark:border-stone-800 shadow-sm space-y-4">
                <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-400 border-b pb-2">
                  4. Summary, Tax Breakdown, Totals & Payment Section
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Tax Display Label</label>
                    <input
                      type="text"
                      value={settingsForm.taxLabel || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, taxLabel: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">VAT Rate (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={settingsForm.taxPercent}
                      onChange={(e) => setSettingsForm({ ...settingsForm, taxPercent: Number(e.target.value) })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Service Charge (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={settingsForm.serviceChargePercent}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, serviceChargePercent: Number(e.target.value) })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Service Charge Display Label</label>
                    <input
                      type="text"
                      value={settingsForm.serviceChargeLabel || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, serviceChargeLabel: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Default Discount (%)</label>
                    <input
                      type="number"
                      value={settingsForm.defaultDiscountPercent}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, defaultDiscountPercent: Number(e.target.value) })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {toggleBox('Show Subtotal', sum.showSubtotal, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showSubtotal: v } })
                  )}
                  {toggleBox('Show Discount', sum.showDiscount, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showDiscount: v } })
                  )}
                  {toggleBox('Service Charge', sum.showServiceCharge, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showServiceCharge: v } })
                  )}
                  {toggleBox('Tax Breakdown', sum.showTaxBreakdown, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showTaxBreakdown: v } })
                  )}
                  {toggleBox('Rounding Adj', sum.showRoundingAdjustment, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showRoundingAdjustment: v } })
                  )}
                  {toggleBox('Amount in Words', sum.showAmountInWords, (v) =>
                    setSettingsForm({ ...settingsForm, summaryConfig: { ...sum, showAmountInWords: v } })
                  )}
                  {toggleBox('Payment Mode', pay.showPaymentMethod, (v) =>
                    setSettingsForm({ ...settingsForm, paymentConfig: { ...pay, showPaymentMethod: v } })
                  )}
                  {toggleBox('Amount Paid', pay.showAmountPaid, (v) =>
                    setSettingsForm({ ...settingsForm, paymentConfig: { ...pay, showAmountPaid: v } })
                  )}
                  {toggleBox('Balance Due', pay.showBalanceDue, (v) =>
                    setSettingsForm({ ...settingsForm, paymentConfig: { ...pay, showBalanceDue: v } })
                  )}
                  {toggleBox('Change Returned', pay.showChangeReturned, (v) =>
                    setSettingsForm({ ...settingsForm, paymentConfig: { ...pay, showChangeReturned: v } })
                  )}
                  {toggleBox('Payment Ref ID', pay.showReferenceId, (v) =>
                    setSettingsForm({ ...settingsForm, paymentConfig: { ...pay, showReferenceId: v } })
                  )}
                </div>
              </div>

              {/* SECTION 6, 7 & 8: FOOTER, TYPOGRAPHY & PRINTER DEFAULTS */}
              <div className="bg-white dark:bg-stone-900 rounded-xl p-5 border border-stone-200 dark:border-stone-800 shadow-sm space-y-4">
                <h5 className="font-serif font-bold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-400 border-b pb-2">
                  5. Footer, Copy Labels, Typography & Printer Defaults
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Authorized Signatory Name</label>
                    <input
                      type="text"
                      value={settingsForm.authorizedSignatoryName}
                      onChange={(e) => setSettingsForm({ ...settingsForm, authorizedSignatoryName: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Signatory Title</label>
                    <input
                      type="text"
                      value={settingsForm.authorizedSignatoryTitle || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, authorizedSignatoryTitle: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Default Copy Label</label>
                    <select
                      value={ftr.defaultCopyLabel}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          footerConfig: { ...ftr, defaultCopyLabel: e.target.value as BillCopyLabel },
                        })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    >
                      {(['ORIGINAL', 'DUPLICATE', 'CUSTOMER COPY', 'MERCHANT COPY', 'KITCHEN COPY'] as BillCopyLabel[]).map(
                        (lbl) => (
                          <option key={lbl} value={lbl}>
                            {lbl}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Default Printer Profile</label>
                    <select
                      value={prn.defaultPrinter}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          printerDefaults: { ...prn, defaultPrinter: e.target.value as PrinterProfileId },
                        })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    >
                      <option value="a4">A4 Standard (210×297mm)</option>
                      <option value="a5">A5 Half-Sheet (148×210mm)</option>
                      <option value="letter">US Letter (8.5×11 in)</option>
                      <option value="thermal_80mm">80mm Thermal POS</option>
                      <option value="thermal_58mm">58mm Thermal POS</option>
                      <option value="custom">Custom Dimensions</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Typography Scale</label>
                    <select
                      value={typo.fontScale}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          typographyConfig: { ...typo, fontScale: e.target.value as BillTypographyScale },
                        })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    >
                      <option value="compact">Compact</option>
                      <option value="standard">Standard</option>
                      <option value="large">Large Readability</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Border Framing Style</label>
                    <select
                      value={typo.borderStyle}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          typographyConfig: { ...typo, borderStyle: e.target.value as BillBorderStyle },
                        })
                      }
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                    >
                      <option value="classic">Classic Double Frame</option>
                      <option value="minimal">Minimal Hairline</option>
                      <option value="dashed">POS Dashed Rule</option>
                      <option value="none">Borderless Clean</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Page Margin (mm) & Scale (%)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={prn.marginMm}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            printerDefaults: { ...prn, marginMm: Number(e.target.value) },
                          })
                        }
                        className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                      />
                      <input
                        type="number"
                        min={60}
                        max={125}
                        step={5}
                        value={prn.scalePercent}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            printerDefaults: { ...prn, scalePercent: Number(e.target.value) },
                          })
                        }
                        className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Watermark Text</label>
                    <input
                      type="text"
                      value={settingsForm.watermarkText || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, watermarkText: e.target.value })}
                      className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {toggleBox('Payment QR Code', ftr.showQrCode, (v) =>
                    setSettingsForm({
                      ...settingsForm,
                      showQrCodeForPayment: v,
                      footerConfig: { ...ftr, showQrCode: v },
                    })
                  )}
                  {toggleBox('Folio Barcode', ftr.showBarcode, (v) =>
                    setSettingsForm({ ...settingsForm, footerConfig: { ...ftr, showBarcode: v } })
                  )}
                  {toggleBox('Copy Label Badge', ftr.showCopyLabel, (v) =>
                    setSettingsForm({ ...settingsForm, footerConfig: { ...ftr, showCopyLabel: v } })
                  )}
                  {toggleBox('Terms & Policy', ftr.showTermsAndConditions, (v) =>
                    setSettingsForm({ ...settingsForm, footerConfig: { ...ftr, showTermsAndConditions: v } })
                  )}
                  {toggleBox('Greeting Note', ftr.showRemarksNote, (v) =>
                    setSettingsForm({ ...settingsForm, footerConfig: { ...ftr, showRemarksNote: v } })
                  )}
                  {toggleBox('Signatory & Stamp', ftr.showSignatoryStamp, (v) =>
                    setSettingsForm({ ...settingsForm, footerConfig: { ...ftr, showSignatoryStamp: v } })
                  )}
                </div>

                <div>
                  <label className="block font-semibold mb-1">Footer Hospitality Greeting</label>
                  <input
                    type="text"
                    value={settingsForm.footerNote}
                    onChange={(e) => setSettingsForm({ ...settingsForm, footerNote: e.target.value })}
                    className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Terms & Conditions Disclaimer</label>
                  <textarea
                    value={settingsForm.termsAndConditions}
                    onChange={(e) => setSettingsForm({ ...settingsForm, termsAndConditions: e.target.value })}
                    rows={2}
                    className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className={`px-5 py-2.5 rounded-lg font-semibold text-xs shadow ${themeClasses.primary} flex items-center gap-1.5`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Save Invoice Customization Settings</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Live Interactive Bill Preview (5 cols) */}
            <div className="lg:col-span-5 space-y-3 sticky top-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400 uppercase flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>Live Template Preview</span>
                </span>
                <span className="text-[10px] font-mono text-stone-400">
                  {settingsForm.template.toUpperCase()} · {prn.defaultPrinter.toUpperCase()}
                </span>
              </div>

              <div className="bg-white text-stone-900 rounded-2xl border-2 border-stone-300 dark:border-stone-700 p-5 shadow-lg text-[11px] space-y-3 overflow-hidden">
                <div className="flex items-start justify-between border-b pb-3">
                  <div className="flex items-center gap-2.5">
                    {hdr.showLogo && settingsForm.hotelLogoUrl && (
                      <img
                        src={settingsForm.hotelLogoUrl}
                        alt="Logo"
                        className="w-9 h-9 object-contain rounded border p-0.5"
                      />
                    )}
                    <div>
                      <h4 className="font-serif font-bold text-xs uppercase text-stone-900">
                        {settingsForm.hotelLegalName}
                      </h4>
                      {hdr.showAddress && (
                        <p className="text-[10px] text-stone-500">
                          {settingsForm.addressLine || 'Kamalpokhari, Kathmandu'}
                        </p>
                      )}
                      {hdr.showPanVat && (
                        <p className="text-[9px] font-mono text-stone-400">PAN: {settingsForm.panVatNumber}</p>
                      )}
                    </div>
                  </div>

                  <div className="text-right font-mono text-[10px]">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold uppercase text-[9px]">
                      TAX INVOICE {ftr.showCopyLabel ? `· ${ftr.defaultCopyLabel}` : ''}
                    </span>
                    {meta.showInvoiceNumber && <div className="font-bold mt-1">#INV-2026-089</div>}
                    {meta.showRoomNumber && <div className="text-stone-400">Room 302</div>}
                    {meta.showOperatorActor && (
                      <div className="text-[9px] text-stone-400">By: {activeUser?.name || 'Reception'}</div>
                    )}
                  </div>
                </div>

                {hdr.showWatermarkBanner && settingsForm.watermarkText && (
                  <div className="py-0.5 px-2 rounded bg-amber-50 border border-amber-200/60 text-[9px] font-mono font-bold text-amber-900 text-center tracking-wider">
                    {settingsForm.watermarkText}
                  </div>
                )}

                {(() => {
                  const pRoomUSD = 170;
                  const pFoodUSD = 24;
                  const pTransferUSD = 18;
                  const pSubUSD = pRoomUSD + pFoodUSD + pTransferUSD;
                  const pDiscUSD = (pSubUSD * (settingsForm.defaultDiscountPercent || 0)) / 100;
                  const pAfterDiscUSD = Math.max(0, pSubUSD - pDiscUSD);
                  const pScUSD = (pAfterDiscUSD * (settingsForm.serviceChargePercent ?? 10)) / 100;
                  const pVatUSD = ((pAfterDiscUSD + pScUSD) * (settingsForm.taxPercent ?? 13)) / 100;
                  const pGrandUSD = pAfterDiscUSD + pScUSD + pVatUSD;
                  const fmtPrev = (usd: number) =>
                    formatCurrency(convertPrice(usd, currentCurrency, themeConfig.exchangeRates), currentCurrency);

                  return (
                    <>
                      <div className="space-y-1.5 border-b pb-3 text-[10px]">
                        <div className="flex justify-between font-bold text-stone-400 uppercase font-mono text-[9px]">
                          <span>{li.showCodeColumn ? '[Code] ' : ''}Particulars</span>
                          <span>Amount ({currentCurrency})</span>
                        </div>
                        <div className="flex justify-between">
                          <span>{li.showCodeColumn ? '[RM] ' : ''}Deluxe Suite (2 Nights)</span>
                          <span className="font-mono">{fmtPrev(pRoomUSD)}</span>
                        </div>
                        <div className="flex justify-between text-stone-600">
                          <span>{li.showCodeColumn ? '[FB] ' : ''}Himalayan Sizzler (x2)</span>
                          <span className="font-mono">{fmtPrev(pFoodUSD)}</span>
                        </div>
                      </div>

                      <div className="space-y-1 text-[10px] font-mono">
                        {sum.showSubtotal && (
                          <div className="flex justify-between text-stone-500">
                            <span>Subtotal:</span>
                            <span>{fmtPrev(pSubUSD)}</span>
                          </div>
                        )}
                        {sum.showDiscount && settingsForm.defaultDiscountPercent > 0 && (
                          <div className="flex justify-between text-rose-600">
                            <span>Discount ({settingsForm.defaultDiscountPercent}%):</span>
                            <span>-{fmtPrev(pDiscUSD)}</span>
                          </div>
                        )}
                        {sum.showServiceCharge && (
                          <div className="flex justify-between text-stone-600">
                            <span>{settingsForm.serviceChargeLabel || 'Service Charge'} ({settingsForm.serviceChargePercent}%):</span>
                            <span>+{fmtPrev(pScUSD)}</span>
                          </div>
                        )}
                        {sum.showTaxBreakdown && (
                          <div className="flex justify-between text-stone-600">
                            <span>{settingsForm.taxLabel || 'VAT'} ({settingsForm.taxPercent}%):</span>
                            <span>+{fmtPrev(pVatUSD)}</span>
                          </div>
                        )}
                        {sum.showGrandTotal && (
                          <div className="flex justify-between text-xs font-bold text-stone-900 pt-1.5 border-t border-stone-200 font-sans">
                            <span>Grand Total Due ({currentCurrency}):</span>
                            <span>{fmtPrev(pGrandUSD)}</span>
                          </div>
                        )}
                      </div>

                      {sum.showAmountInWords && (
                        <div className="text-[9px] text-amber-900 bg-amber-50 px-2 py-1 rounded border border-amber-200/70">
                          {numberToCurrencyWords(convertPrice(pGrandUSD, currentCurrency, themeConfig.exchangeRates), currentCurrency)}
                        </div>
                      )}
                    </>
                  );
                })()}

                <div className="pt-2 border-t text-[10px] flex items-end justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {ftr.showQrCode && <QrCode className="w-7 h-7 text-stone-800 shrink-0" />}
                    {ftr.showRemarksNote && (
                      <div className="text-[9px] text-stone-400 max-w-[150px] italic">
                        “{settingsForm.footerNote}”
                      </div>
                    )}
                  </div>
                  {ftr.showSignatoryStamp && (
                    <div className="text-right">
                      <div className="w-20 h-4 border-b border-stone-300 ml-auto mb-0.5"></div>
                      <span className="font-semibold block text-[10px] text-stone-800">
                        {settingsForm.authorizedSignatoryName}
                      </span>
                      <span className="text-[8px] font-mono uppercase text-stone-400 block">
                        {settingsForm.authorizedSignatoryTitle || 'Authorized Signatory'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Generate Bill Modal */}
      {isNewInvoiceOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsNewInvoiceOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-xl max-w-md w-full max-h-[85vh] overflow-y-auto border border-stone-200 dark:border-stone-800 p-5 space-y-4 text-xs relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-2.5 gap-2">
              <h4 className="font-serif font-bold text-base text-stone-900 dark:text-stone-50">
                Generate Master Invoice from Booking
              </h4>
              <ModalDismissButton onClose={() => setIsNewInvoiceOpen(false)} ariaLabel="Close Bill Generator" />
            </div>

            <div>
              <label className="block font-semibold mb-1">Select Confirmed Reservation</label>
              <select
                value={selectedBookingId}
                onChange={(e) => setSelectedBookingId(e.target.value)}
                className="w-full p-2 rounded bg-stone-50 dark:bg-stone-800 border font-mono"
              >
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingCode} · {b.guestName} ({b.roomName})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                type="button"
                onClick={() => setIsNewInvoiceOpen(false)}
                className="px-3.5 py-1.5 rounded border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const inv = generateInvoiceForBooking(selectedBookingId);
                  setIsNewInvoiceOpen(false);
                  setSelectedInvoiceForPrint(inv);
                }}
                className={`px-4 py-1.5 rounded font-semibold ${themeClasses.primary}`}
              >
                Compile & View Bill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Print & Preview Modal */}
      {selectedInvoiceForPrint && (
        <InvoicePrintModal
          invoice={selectedInvoiceForPrint}
          billSettings={billSettings}
          currency={currentCurrency}
          onClose={() => setSelectedInvoiceForPrint(null)}
          onUpdateInvoice={(updated) => {
            updateInvoice(updated.id, updated);
            setSelectedInvoiceForPrint(updated);
          }}
          onMarkPaid={() => {
            addPaymentToInvoice(selectedInvoiceForPrint.id, selectedInvoiceForPrint.balanceDueUSD, 'onsite');
            setSelectedInvoiceForPrint(null);
          }}
        />
      )}
    </div>
  );
};
