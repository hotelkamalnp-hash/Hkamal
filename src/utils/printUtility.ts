import { jsPDF } from 'jspdf';
import {
  BillCopyLabel,
  BillSettings,
  CurrencyCode,
  DigitalKeycard,
  GuestRoomSession,
  LostAndFoundItem,
  MasterInvoice,
  PrinterProfileId,
} from '../types/hotel';
import { convertPrice, formatCurrency } from './theme';

export interface PrinterPrintOptions {
  printerProfile?: PrinterProfileId;
  customWidthMm?: number;
  customHeightMm?: number;
  marginMm?: number;
  scalePercent?: number;
  copyLabel?: BillCopyLabel;
}

export interface PrinterPaperSpec {
  id: PrinterProfileId;
  label: string;
  widthMm: number;
  heightMm: number | null;
  isThermal: boolean;
  cssPageSize: string;
  defaultMarginMm: number;
}

export function getPrinterPaperSpec(options?: PrinterPrintOptions): PrinterPaperSpec {
  const profile = options?.printerProfile || 'a4';
  switch (profile) {
    case 'thermal_58mm':
      return {
        id: 'thermal_58mm',
        label: '58mm Thermal Receipt',
        widthMm: 58,
        heightMm: null,
        isThermal: true,
        cssPageSize: '58mm auto',
        defaultMarginMm: 2,
      };
    case 'thermal_80mm':
      return {
        id: 'thermal_80mm',
        label: '80mm Thermal POS',
        widthMm: 80,
        heightMm: null,
        isThermal: true,
        cssPageSize: '80mm auto',
        defaultMarginMm: 3,
      };
    case 'a5':
      return {
        id: 'a5',
        label: 'A5 Sheet (148×210mm)',
        widthMm: 148,
        heightMm: 210,
        isThermal: false,
        cssPageSize: 'A5 portrait',
        defaultMarginMm: 8,
      };
    case 'letter':
      return {
        id: 'letter',
        label: 'US Letter (8.5×11 in)',
        widthMm: 215.9,
        heightMm: 279.4,
        isThermal: false,
        cssPageSize: 'letter portrait',
        defaultMarginMm: 10,
      };
    case 'custom': {
      const w = Math.min(420, Math.max(48, Number(options?.customWidthMm || 210)));
      const h = options?.customHeightMm ? Math.min(600, Math.max(60, Number(options.customHeightMm))) : null;
      return {
        id: 'custom',
        label: `Custom (${w}mm${h ? `×${h}mm` : ' continuous'})`,
        widthMm: w,
        heightMm: h,
        isThermal: w <= 90,
        cssPageSize: h ? `${w}mm ${h}mm` : `${w}mm auto`,
        defaultMarginMm: w <= 90 ? 3 : 8,
      };
    }
    case 'a4':
    default:
      return {
        id: 'a4',
        label: 'A4 Standard (210×297mm)',
        widthMm: 210,
        heightMm: 297,
        isThermal: false,
        cssPageSize: 'A4 portrait',
        defaultMarginMm: 10,
      };
  }
}

export function numberToCurrencyWords(amount: number, currency: CurrencyCode): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const underThousand = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
    return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${underThousand(n % 100)}` : ''}`;
  };

  const toWords = (n: number): string => {
    if (n <= 0) return 'Zero';
    const scales = ['', 'Thousand', 'Million', 'Billion'];
    let idx = 0;
    const parts: string[] = [];
    let rem = Math.floor(n);
    while (rem > 0 && idx < scales.length) {
      const chunk = rem % 1000;
      if (chunk > 0) {
        parts.unshift(`${underThousand(chunk)}${scales[idx] ? ` ${scales[idx]}` : ''}`.trim());
      }
      rem = Math.floor(rem / 1000);
      idx += 1;
    }
    return parts.join(' ');
  };

  const rounded = Math.round(Math.max(0, amount) * 100);
  const whole = Math.floor(rounded / 100);
  const fraction = rounded % 100;
  const currencyName = currency === 'NPR' ? 'Nepalese Rupees' : currency === 'INR' ? 'Indian Rupees' : 'US Dollars';
  const subUnit = currency === 'USD' ? 'Cents' : 'Paisa';

  const wholeWords = toWords(whole);
  if (fraction > 0) {
    return `${currencyName} ${wholeWords} and ${toWords(fraction)} ${subUnit} Only`;
  }
  return `${currencyName} ${wholeWords} Only`;
}

/**
 * Robust Cross-Browser & Iframe-Resilient Print & Real PDF Engine
 * - Properly clones live canvases (QR codes) into raster <img> tags for printing.
 * - Uses full-layout offscreen dimensions (820x1120) so Chrome/Safari render content instead of blank 0x0 frames.
 * - Generates genuine binary `.pdf` files (`application/pdf`) via jsPDF for all Download actions.
 */

function buildIsolatedPrintNode(targetEl: HTMLElement): HTMLElement {
  const clone = targetEl.cloneNode(true) as HTMLElement;

  // Replace empty cloned <canvas> elements with crisp PNG images from live canvases
  const origCanvases = Array.from(targetEl.querySelectorAll('canvas'));
  const cloneCanvases = Array.from(clone.querySelectorAll('canvas'));

  origCanvases.forEach((origCanvas, idx) => {
    const cloneCanvas = cloneCanvases[idx];
    if (!cloneCanvas || !cloneCanvas.parentNode) return;
    try {
      const dataUrl = origCanvas.toDataURL('image/png');
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = 'QR Code';
      img.className = cloneCanvas.className;
      img.style.width = `${origCanvas.width || 180}px`;
      img.style.height = `${origCanvas.height || 180}px`;
      img.style.display = 'block';
      cloneCanvas.parentNode.replaceChild(img, cloneCanvas);
    } catch {
      // Ignore tainted canvas errors
    }
  });

  // Remove interactive screen-only elements from print clone
  clone.querySelectorAll('.print\\:hidden, button, [role="button"], .no-print').forEach((el) => {
    el.remove();
  });

  // Ensure light paper contrast inside clone regardless of dark mode
  clone.classList.remove('dark', 'overflow-y-auto', 'max-h-[92vh]');
  clone.style.maxHeight = 'none';
  clone.style.overflow = 'visible';
  clone.style.backgroundColor = '#ffffff';
  clone.style.color = '#111827';
  clone.querySelectorAll('.dark').forEach((el) => el.classList.remove('dark'));

  return clone;
}

export function printElement(
  elementId: string,
  documentTitle: string = 'Document',
  options?: PrinterPrintOptions
): boolean {
  const DYNAMIC_STYLE_ID = 'kamal-dynamic-page-style';
  try {
    const targetEl = document.getElementById(elementId);
    if (!targetEl) {
      console.warn(`Print target #${elementId} not found, falling back to window.print()`);
      window.print();
      return true;
    }

    const existingRoot = document.getElementById('kamal-print-root');
    if (existingRoot) existingRoot.remove();
    const existingStyle = document.getElementById(DYNAMIC_STYLE_ID);
    if (existingStyle) existingStyle.remove();

    const spec = getPrinterPaperSpec(options);
    const marginMm = Math.max(0, Math.min(30, Number(options?.marginMm ?? spec.defaultMarginMm)));
    const scalePercent = Math.max(50, Math.min(130, Number(options?.scalePercent ?? 100)));
    const scaleRatio = scalePercent / 100;

    const dynamicStyle = document.createElement('style');
    dynamicStyle.id = DYNAMIC_STYLE_ID;
    dynamicStyle.textContent = `
      @page {
        size: ${spec.cssPageSize};
        margin: ${marginMm}mm;
      }
      @media print {
        body.kamal-print-mode #kamal-print-root {
          width: 100% !important;
          max-width: ${spec.isThermal ? `${Math.max(40, spec.widthMm - marginMm * 2)}mm` : `${spec.widthMm}mm`} !important;
          margin: 0 auto !important;
          padding: 0 !important;
          ${scalePercent !== 100 ? `zoom: ${scaleRatio};` : ''}
        }
        body.kamal-print-mode #kamal-print-root * {
          ${spec.isThermal ? 'font-size: 92% !important; line-height: 1.25 !important;' : ''}
        }
      }
    `;
    document.head.appendChild(dynamicStyle);

    const printRoot = document.createElement('div');
    printRoot.id = 'kamal-print-root';
    printRoot.setAttribute('data-printer-profile', spec.id);
    const clonedContent = buildIsolatedPrintNode(targetEl);
    printRoot.appendChild(clonedContent);
    document.body.appendChild(printRoot);

    const previousTitle = document.title;
    document.title = documentTitle;
    document.body.classList.add('kamal-print-mode');

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      document.body.classList.remove('kamal-print-mode');
      document.title = previousTitle;
      const rootEl = document.getElementById('kamal-print-root');
      if (rootEl) rootEl.remove();
      const styleEl = document.getElementById(DYNAMIC_STYLE_ID);
      if (styleEl) styleEl.remove();
    };

    window.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(cleanup, 120000);

    window.focus();
    window.print();
    return true;
  } catch (err) {
    document.body.classList.remove('kamal-print-mode');
    const rootEl = document.getElementById('kamal-print-root');
    if (rootEl) rootEl.remove();
    const styleEl = document.getElementById(DYNAMIC_STYLE_ID);
    if (styleEl) styleEl.remove();
    console.warn('Isolated print failed:', err);
    return false;
  }
}

/* ==========================================================================
   REAL BINARY PDF GENERATORS (jsPDF — genuine .pdf downloads)
   ========================================================================== */

function pdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/रु\.?/g, 'Rs.')
    .replace(/→/g, '->')
    .replace(/[•·]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\xFF\n\r]/g, '');
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/\.html$/i, '').replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '_');
  return `${cleaned}.pdf`;
}

function drawPdfHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  rightBadge: string,
  hotelName: string,
  addressLine: string,
  metaLine: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Warm gold top bar
  doc.setFillColor(146, 64, 14); // amber-800
  doc.rect(0, 0, pageWidth, 6, 'F');

  // Hotel title
  doc.setTextColor(28, 25, 23); // stone-900
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text(pdfText(hotelName.toUpperCase()), 16, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(87, 83, 78); // stone-600
  doc.text(pdfText(addressLine), 16, 28);
  if (metaLine) {
    doc.text(pdfText(metaLine), 16, 33);
  }

  // Right document badge
  doc.setFillColor(245, 245, 244); // stone-100
  doc.setDrawColor(214, 211, 209); // stone-300
  doc.roundedRect(pageWidth - 78, 13, 62, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(146, 64, 14);
  doc.text(pdfText(subtitle.toUpperCase()), pageWidth - 47, 19, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(pdfText(rightBadge), pageWidth - 47, 26, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text(pdfText(title), pageWidth - 47, 31.5, { align: 'center' });

  // Rule
  doc.setDrawColor(146, 64, 14);
  doc.setLineWidth(0.5);
  doc.line(16, 40, pageWidth - 16, 40);

  return 48;
}

export interface VoucherPdfPayload {
  bookingCode: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  guestCountry?: string;
  roomName: string;
  assignedRoomNumber?: string;
  checkInDate: string;
  checkOutDate: string;
  checkInTime: string;
  checkOutTime: string;
  nights: number;
  adults: number;
  children: number;
  paymentMethod: string;
  paymentStatus: string;
  currency: CurrencyCode;
  roomSubtotalFormatted: string;
  addons?: { name: string; priceFormatted: string }[];
  couponCode?: string;
  discountFormatted?: string;
  serviceChargeFormatted: string;
  taxFormatted: string;
  totalAmountFormatted: string;
  specialRequests?: string;
  hotelName: string;
  hotelAddress: string;
  hotelPhone: string;
  hotelEmail: string;
  panVatNumber?: string;
}

export function downloadBookingVoucherPdf(data: VoucherPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawPdfHeader(
    doc,
    'Official Stay Confirmation',
    'Reservation Voucher',
    data.bookingCode,
    data.hotelName,
    data.hotelAddress,
    `Tel: ${data.hotelPhone}  |  Email: ${data.hotelEmail}${data.panVatNumber ? `  |  PAN/VAT: ${data.panVatNumber}` : ''}`
  );

  // Guaranteed status strip
  doc.setFillColor(236, 253, 245); // emerald-50
  doc.setDrawColor(167, 243, 208); // emerald-200
  doc.roundedRect(16, y, pageWidth - 32, 13, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(6, 95, 70);
  doc.text('GUARANTEED RESERVATION VOUCHER', 21, y + 8);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `ROOM: ${data.assignedRoomNumber ? `Room ${data.assignedRoomNumber}` : 'Front Desk Allocation'}`,
    pageWidth - 21,
    y + 8,
    { align: 'right' }
  );

  y += 20;

  // Guest & Accommodation 2-column grid
  const colW = (pageWidth - 38) / 2;
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(231, 229, 228);
  doc.roundedRect(16, y, colW, 38, 2, 2, 'FD');
  doc.roundedRect(22 + colW, y, colW, 38, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text('GUEST INFORMATION', 21, y + 7);
  doc.text('STAY ITINERARY', 27 + colW, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(data.guestName, 21, y + 14);
  doc.text(data.roomName, 27 + colW, y + 14, { maxWidth: colW - 10 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(68, 64, 60);
  doc.text(`Email: ${data.guestEmail}`, 21, y + 21);
  doc.text(`Phone: ${data.guestPhone}`, 21, y + 26.5);
  if (data.guestCountry) {
    doc.text(`Country: ${data.guestCountry}`, 21, y + 32);
  }

  doc.text(`Check-In:  ${data.checkInDate} (${data.checkInTime})`, 27 + colW, y + 21);
  doc.text(`Check-Out: ${data.checkOutDate} (${data.checkOutTime})`, 27 + colW, y + 26.5);
  doc.text(
    `Duration:  ${data.nights} Night(s) · ${data.adults} Adult(s)${data.children ? `, ${data.children} Child` : ''}`,
    27 + colW,
    y + 32
  );

  y += 46;

  // Charges Breakdown Header
  doc.setFillColor(28, 25, 23);
  doc.rect(16, y, pageWidth - 32, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('RESERVATION CHARGES & STATUTORY TAXES', 20, y + 6);
  doc.text(`AMOUNT (${data.currency})`, pageWidth - 20, y + 6, { align: 'right' });

  y += 14;

  const drawRow = (label: string, value: string, bold = false, accentColor?: [number, number, number]) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10.5 : 9.5);
    doc.setTextColor(...(accentColor || [41, 37, 36]));
    doc.text(pdfText(label), 20, y);
    doc.setFont('courier', bold ? 'bold' : 'normal');
    doc.text(pdfText(value), pageWidth - 20, y, { align: 'right' });
    y += 6.5;
    doc.setDrawColor(231, 229, 228);
    doc.setLineWidth(0.2);
    doc.line(16, y - 2.2, pageWidth - 16, y - 2.2);
  };

  drawRow(`${data.roomName} (${data.nights} Night${data.nights > 1 ? 's' : ''})`, data.roomSubtotalFormatted);

  if (data.addons && data.addons.length > 0) {
    data.addons.forEach((a) => {
      drawRow(`Add-On: ${a.name}`, a.priceFormatted);
    });
  }

  if (data.couponCode && data.discountFormatted) {
    drawRow(`Promo Voucher Savings (${data.couponCode})`, `-${data.discountFormatted}`, false, [5, 150, 105]);
  }

  drawRow('Hotel Service Charge (10%)', data.serviceChargeFormatted);
  drawRow('Nepal Statutory VAT (13% IRD)', data.taxFormatted);

  y += 2;
  doc.setFillColor(254, 243, 199); // amber-100
  doc.roundedRect(16, y - 4, pageWidth - 32, 12, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(120, 53, 15);
  doc.text(`TOTAL (${data.paymentStatus.toUpperCase()} - ${data.paymentMethod.toUpperCase()})`, 20, y + 3.5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(pdfText(data.totalAmountFormatted), pageWidth - 20, y + 3.5, { align: 'right' });

  y += 18;

  if (data.specialRequests) {
    doc.setFillColor(250, 250, 249);
    doc.setDrawColor(214, 211, 209);
    const noteLines = doc.splitTextToSize(pdfText(`Special Requests / Notes: ${data.specialRequests}`), pageWidth - 40);
    const boxH = Math.max(14, noteLines.length * 5 + 7);
    doc.roundedRect(16, y, pageWidth - 32, boxH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(68, 64, 60);
    doc.text(noteLines, 20, y + 6.5);
    y += boxH + 8;
  }

  // Arrival Policies Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(28, 25, 23);
  doc.text('Check-In & Cancellation Policy', 16, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(87, 83, 78);
  const policyLines = [
    pdfText(`- Standard Check-in is from ${data.checkInTime}; Check-out until ${data.checkOutTime}. Present a valid Passport or Government ID at Front Desk.`),
    '- Complimentary high-speed Wi-Fi & 24/7 Front Desk concierge assistance included.',
    '- Free cancellation up to 48 hours prior to scheduled arrival date.',
  ];
  doc.text(policyLines, 16, y + 6);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(120, 113, 108);
  doc.text(pdfText(`Issued by ${data.hotelName} - ${data.hotelAddress} - ${data.hotelPhone}`), pageWidth / 2, 282, {
    align: 'center',
  });

  doc.save(safeFilename(`Kamal_Hotel_Voucher_${data.bookingCode}`));
}

export function downloadInvoicePdf(
  invoice: MasterInvoice,
  billSettings: BillSettings,
  currency: CurrencyCode,
  exchangeRates?: { USD: number; NPR: number; INR: number },
  printOptions?: PrinterPrintOptions
): void {
  const resolvedProfile: PrinterProfileId =
    printOptions?.printerProfile ||
    billSettings.printerDefaults?.templatePrinterMap?.[billSettings.template] ||
    billSettings.printerDefaults?.defaultPrinter ||
    'a4';

  const spec = getPrinterPaperSpec({
    ...printOptions,
    printerProfile: resolvedProfile,
    customWidthMm: printOptions?.customWidthMm ?? billSettings.printerDefaults?.customWidthMm,
    customHeightMm: printOptions?.customHeightMm ?? billSettings.printerDefaults?.customHeightMm,
  });

  const hdrCfg = billSettings.headerConfig;
  const metaCfg = billSettings.metadataConfig;
  const liCfg = billSettings.lineItemsConfig;
  const sumCfg = billSettings.summaryConfig;
  const payCfg = billSettings.paymentConfig;
  const ftrCfg = billSettings.footerConfig;

  const activeCopyLabel = printOptions?.copyLabel || invoice.copyLabel || ftrCfg?.defaultCopyLabel || 'ORIGINAL';
  const fmt = (usd: number) => pdfText(formatCurrency(convertPrice(usd, currency, exchangeRates), currency));
  const convertedGrandTotal = convertPrice(invoice.grandTotalUSD, currency, exchangeRates);

  if (spec.isThermal) {
    const estHeight = Math.max(165, 118 + invoice.items.length * 10);
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [spec.widthMm, estHeight] });
    const pw = doc.internal.pageSize.getWidth();
    const m = Math.max(2, Math.min(5, Number(printOptions?.marginMm ?? spec.defaultMarginMm)));
    let y = 7;

    if (ftrCfg?.showCopyLabel !== false) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(6.5);
      doc.text(pdfText(`[ ${activeCopyLabel} ]`), pw / 2, y, { align: 'center' });
      y += 4;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(spec.widthMm <= 60 ? 9 : 11);
    doc.text(pdfText((billSettings.hotelLegalName || 'KAMAL HOTEL').toUpperCase()), pw / 2, y, { align: 'center' });
    y += 4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    if (hdrCfg?.showAddress !== false && billSettings.addressLine) {
      const addrLines = doc.splitTextToSize(pdfText(billSettings.addressLine), pw - m * 2);
      doc.text(addrLines, pw / 2, y, { align: 'center' });
      y += addrLines.length * 3;
    }
    if (hdrCfg?.showPanVat !== false && billSettings.panVatNumber) {
      doc.text(pdfText(`PAN/VAT: ${billSettings.panVatNumber}`), pw / 2, y, { align: 'center' });
      y += 3.2;
    }
    if (hdrCfg?.showContactPhone !== false && billSettings.contactSupportPhone) {
      doc.text(pdfText(`Tel: ${billSettings.contactSupportPhone}`), pw / 2, y, { align: 'center' });
      y += 3.2;
    }
    if (hdrCfg?.customBannerNote) {
      doc.setFont('helvetica', 'bold');
      doc.text(pdfText(hdrCfg.customBannerNote), pw / 2, y, { align: 'center' });
      y += 3.5;
    }

    if (invoice.paymentStatus === 'voided') {
      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(185, 28, 28);
      doc.text('*** VOIDED FOLIO ***', pw / 2, y, { align: 'center' });
      doc.setTextColor(0, 0, 0);
      y += 4;
    }

    doc.setLineDashPattern([1, 1], 0);
    doc.line(m, y, pw - m, y);
    y += 4;

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    if (metaCfg?.showInvoiceNumber !== false) {
      doc.text(pdfText(`RCPT: ${invoice.invoiceNumber}`), m, y);
      y += 3.3;
    }
    if (metaCfg?.showIssuedAt !== false) {
      doc.text(pdfText(`DATE: ${invoice.issuedAt}`), m, y);
      y += 3.3;
    }
    if (metaCfg?.showRoomNumber !== false) {
      doc.text(pdfText(`GUEST: ${invoice.guestName} (${invoice.roomNumber})`), m, y);
      y += 3.3;
    }
    if (metaCfg?.showOperatorActor !== false && invoice.operatorName) {
      doc.text(pdfText(`CASHIER: ${invoice.operatorName} (${invoice.operatorRole || 'staff'})`), m, y);
      y += 3.3;
    }

    doc.line(m, y, pw - m, y);
    y += 4;

    invoice.items.forEach((it) => {
      const label = `${liCfg?.showCodeColumn && it.itemCode ? `[${it.itemCode}] ` : ''}${liCfg?.showQuantityColumn !== false ? `${it.quantity}x ` : ''}${it.description}`;
      const lines = doc.splitTextToSize(pdfText(label), pw - m * 2 - 18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.text(lines, m, y);
      doc.setFont('courier', 'bold');
      doc.text(fmt(it.amountUSD), pw - m, y, { align: 'right' });
      y += Math.max(4, lines.length * 3.2);
    });

    doc.line(m, y, pw - m, y);
    y += 4;

    const thermalRow = (k: string, v: string, bold = false) => {
      doc.setFont('courier', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 8 : 6.8);
      doc.text(pdfText(k), m, y);
      doc.text(pdfText(v), pw - m, y, { align: 'right' });
      y += bold ? 4.5 : 3.4;
    };

    if (sumCfg?.showSubtotal !== false) thermalRow('SUBTOTAL', fmt(invoice.subtotalUSD));
    if (sumCfg?.showDiscount !== false && invoice.discountAmountUSD > 0) {
      thermalRow(`DISC (${invoice.discountPercent}%)`, `-${fmt(invoice.discountAmountUSD)}`);
    }
    if (sumCfg?.showServiceCharge !== false) {
      thermalRow(`SVC (${invoice.serviceChargePercent}%)`, `+${fmt(invoice.serviceChargeAmountUSD)}`);
    }
    if (sumCfg?.showTaxBreakdown !== false) {
      thermalRow(`VAT (${invoice.taxPercent}%)`, `+${fmt(invoice.taxAmountUSD)}`);
    }
    if (sumCfg?.showRoundingAdjustment && invoice.roundingAdjustmentUSD) {
      thermalRow('ROUNDING', fmt(invoice.roundingAdjustmentUSD));
    }
    if (sumCfg?.showGrandTotal !== false) {
      thermalRow(`TOTAL (${currency})`, fmt(invoice.grandTotalUSD), true);
    }
    if (payCfg?.showAmountPaid !== false) thermalRow('PAID', fmt(invoice.amountPaidUSD));
    if (payCfg?.showBalanceDue !== false) thermalRow('BAL DUE', fmt(invoice.balanceDueUSD));
    if (payCfg?.showChangeReturned && invoice.changeReturnedUSD) {
      thermalRow('CHANGE', fmt(invoice.changeReturnedUSD));
    }
    if (payCfg?.showReferenceId && invoice.paymentReferenceId) {
      thermalRow('TXN REF', invoice.paymentReferenceId);
    }

    doc.setLineDashPattern([], 0);
    y += 2;
    if (ftrCfg?.showBarcode !== false) {
      const bx = m + 4;
      const bw = pw - m * 2 - 8;
      doc.setDrawColor(20, 20, 20);
      for (let i = 0; i < 28; i++) {
        const xPos = bx + (i / 28) * bw;
        doc.setLineWidth(i % 3 === 0 ? 0.55 : 0.25);
        doc.line(xPos, y, xPos, y + 6);
      }
      y += 8.5;
    }

    if (ftrCfg?.showRemarksNote !== false && billSettings.footerNote) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.2);
      const footLines = doc.splitTextToSize(pdfText(billSettings.footerNote), pw - m * 2);
      doc.text(footLines, pw / 2, y, { align: 'center' });
    }

    doc.save(safeFilename(`Kamal_Hotel_Thermal_${invoice.invoiceNumber}`));
    return;
  }

  const pageFormat: any =
    spec.id === 'custom'
      ? [spec.widthMm, spec.heightMm || 297]
      : spec.id === 'a5'
      ? 'a5'
      : spec.id === 'letter'
      ? 'letter'
      : 'a4';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: pageFormat });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = Math.max(8, Math.min(20, Number(printOptions?.marginMm ?? spec.defaultMarginMm)));

  let y = drawPdfHeader(
    doc,
    metaCfg?.showIssuedAt !== false ? `Issued: ${invoice.issuedAt}` : 'Official Record',
    ftrCfg?.showCopyLabel !== false ? `Tax Invoice · ${activeCopyLabel}` : 'Tax Invoice / Folio',
    metaCfg?.showInvoiceNumber !== false ? invoice.invoiceNumber : invoice.bookingCode,
    billSettings.hotelLegalName || 'Kamal Hotel Pvt. Ltd.',
    hdrCfg?.showAddress !== false ? billSettings.addressLine || 'Kamalpokhari Marg, Kathmandu 44600, Nepal' : '',
    [
      hdrCfg?.showPanVat !== false ? `PAN/VAT Reg: ${billSettings.panVatNumber}` : '',
      hdrCfg?.showContactPhone !== false ? `Tel: ${billSettings.contactSupportPhone}` : '',
      hdrCfg?.showContactEmail !== false && billSettings.contactEmail ? billSettings.contactEmail : '',
    ]
      .filter(Boolean)
      .join('  |  ')
  );

  if (invoice.paymentStatus === 'voided') {
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(239, 68, 68);
    doc.roundedRect(margin, y - 4, pageWidth - margin * 2, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(185, 28, 28);
    doc.text(
      pdfText(`VOIDED INVOICE${invoice.voidReason ? ` — Reason: ${invoice.voidReason}` : ''}`),
      pageWidth / 2,
      y + 1.8,
      { align: 'center' }
    );
    y += 9;
  }

  // Guest / Folio Info box
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(231, 229, 228);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 26, 2, 2, 'FD');

  const col2X = margin + (pageWidth - margin * 2) * 0.42;
  const col3X = margin + (pageWidth - margin * 2) * 0.66;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(120, 113, 108);
  doc.text('BILLED TO GUEST', margin + 4, y + 6);
  if (metaCfg?.showRoomNumber !== false) doc.text('ALLOCATED ROOM', col2X, y + 6);
  if (metaCfg?.showStayDates !== false) doc.text('STAY DATES', col3X, y + 6);
  if (metaCfg?.showPaymentStatusBadge !== false) doc.text('STATUS', pageWidth - margin - 4, y + 6, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text(pdfText(invoice.guestName), margin + 4, y + 12.5);
  if (metaCfg?.showRoomNumber !== false) doc.text(pdfText(invoice.roomNumber), col2X, y + 12.5);
  if (metaCfg?.showStayDates !== false) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8.5);
    doc.text(pdfText(`${invoice.checkInDate} -> ${invoice.checkOutDate}`), col3X, y + 12.5);
  }
  if (metaCfg?.showPaymentStatusBadge !== false) {
    doc.setFont('courier', 'bold');
    doc.setTextColor(invoice.paymentStatus === 'paid' ? 5 : 180, invoice.paymentStatus === 'paid' ? 150 : 83, 9);
    doc.text(
      pdfText(`${invoice.paymentStatus.toUpperCase()}${payCfg?.showPaymentMethod !== false ? ` (${invoice.paymentMethod.toUpperCase()})` : ''}`),
      pageWidth - margin - 4,
      y + 12.5,
      { align: 'right' }
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(87, 83, 78);
  if (metaCfg?.showGuestContact !== false) {
    doc.text(pdfText(`${invoice.guestEmail} | ${invoice.guestPhone}`), margin + 4, y + 19.5);
  }
  if (metaCfg?.showBookingCode !== false) {
    doc.text(pdfText(`Booking Ref: ${invoice.bookingCode}`), col3X, y + 19.5);
  }
  if (metaCfg?.showOperatorActor !== false && invoice.operatorName) {
    doc.text(pdfText(`Actor: ${invoice.operatorName}`), margin + 4, y + 24);
  }

  y += 33;

  // Table header
  doc.setFillColor(120, 53, 15);
  doc.rect(margin, y, pageWidth - margin * 2, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  const qtyColX = pageWidth - margin - 52;
  const rateColX = pageWidth - margin - 26;
  doc.text(pdfText(liCfg?.showCodeColumn ? 'CODE / PARTICULARS' : 'PARTICULARS / DESCRIPTION'), margin + 4, y + 5.7);
  if (liCfg?.showQuantityColumn !== false) doc.text('QTY', qtyColX, y + 5.7, { align: 'center' });
  if (liCfg?.showRateColumn !== false) doc.text(`RATE (${currency})`, rateColX, y + 5.7, { align: 'right' });
  doc.text(`AMOUNT (${currency})`, pageWidth - margin - 4, y + 5.7, { align: 'right' });

  y += 12.5;
  const descMaxWidth = qtyColX - margin - 12;

  invoice.items.forEach((item) => {
    if (y > pageHeight - 55) {
      doc.addPage();
      y = margin + 8;
    }
    const labelText = `${liCfg?.showCodeColumn && item.itemCode ? `[${item.itemCode}] ` : ''}${item.description}`;
    const descLines = doc.splitTextToSize(pdfText(labelText), descMaxWidth);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(28, 25, 23);
    doc.text(descLines, margin + 4, y);

    doc.setFont('courier', 'normal');
    if (liCfg?.showQuantityColumn !== false) doc.text(String(item.quantity), qtyColX, y, { align: 'center' });
    if (liCfg?.showRateColumn !== false) doc.text(fmt(item.rateUSD), rateColX, y, { align: 'right' });
    doc.setFont('courier', 'bold');
    doc.text(fmt(item.amountUSD), pageWidth - margin - 4, y, { align: 'right' });

    const densityExtra = liCfg?.rowDensity === 'compact' ? 1.5 : liCfg?.rowDensity === 'spacious' ? 5 : 3;
    const rowHeight = Math.max(6.5, descLines.length * 4.2 + densityExtra);
    doc.setDrawColor(231, 229, 228);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowHeight - 2.2, pageWidth - margin, y + rowHeight - 2.2);
    y += rowHeight;
  });

  y += 5;

  // Totals Card on Right
  const boxW = Math.min(82, (pageWidth - margin * 2) * 0.54);
  const boxX = pageWidth - margin - boxW;
  const leftNotesW = boxX - margin - 6;

  let summaryRows = 1;
  if (sumCfg?.showSubtotal !== false) summaryRows++;
  if (sumCfg?.showDiscount !== false && invoice.discountAmountUSD > 0) summaryRows++;
  if (sumCfg?.showServiceCharge !== false) summaryRows++;
  if (sumCfg?.showTaxBreakdown !== false) summaryRows++;
  if (sumCfg?.showRoundingAdjustment && invoice.roundingAdjustmentUSD) summaryRows++;
  if (payCfg?.showAmountPaid !== false) summaryRows++;
  if (payCfg?.showBalanceDue !== false) summaryRows++;
  if (payCfg?.showChangeReturned && invoice.changeReturnedUSD) summaryRows++;

  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(214, 211, 209);
  doc.roundedRect(boxX, y, boxW, Math.max(36, summaryRows * 6 + 8), 2, 2, 'FD');

  let ty = y + 7;
  const drawTotalLine = (lbl: string, val: string, isBold = false) => {
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setFontSize(isBold ? 9.5 : 8);
    doc.setTextColor(28, 25, 23);
    doc.text(pdfText(lbl), boxX + 3.5, ty);
    doc.setFont('courier', isBold ? 'bold' : 'normal');
    doc.text(pdfText(val), boxX + boxW - 3.5, ty, { align: 'right' });
    ty += 5.8;
  };

  if (sumCfg?.showSubtotal !== false) drawTotalLine('Subtotal:', fmt(invoice.subtotalUSD));
  if (sumCfg?.showDiscount !== false && invoice.discountAmountUSD > 0) {
    drawTotalLine(`Discount (${invoice.discountPercent}%):`, `-${fmt(invoice.discountAmountUSD)}`);
  }
  if (sumCfg?.showServiceCharge !== false) {
    drawTotalLine(`${billSettings.serviceChargeLabel || 'Service Charge'} (${invoice.serviceChargePercent}%):`, `+${fmt(invoice.serviceChargeAmountUSD)}`);
  }
  if (sumCfg?.showTaxBreakdown !== false) {
    drawTotalLine(`${billSettings.taxLabel || 'VAT'} (${invoice.taxPercent}%):`, `+${fmt(invoice.taxAmountUSD)}`);
  }
  if (sumCfg?.showRoundingAdjustment && invoice.roundingAdjustmentUSD) {
    drawTotalLine('Rounding Adj:', fmt(invoice.roundingAdjustmentUSD));
  }

  doc.setDrawColor(146, 64, 14);
  doc.line(boxX + 3.5, ty - 2, boxX + boxW - 3.5, ty - 2);
  ty += 2;
  if (sumCfg?.showGrandTotal !== false) drawTotalLine('GRAND TOTAL:', fmt(invoice.grandTotalUSD), true);
  if (payCfg?.showAmountPaid !== false) drawTotalLine('Amount Paid:', fmt(invoice.amountPaidUSD));
  if (payCfg?.showBalanceDue !== false) drawTotalLine('Balance Due:', fmt(invoice.balanceDueUSD), true);
  if (payCfg?.showChangeReturned && invoice.changeReturnedUSD) {
    drawTotalLine('Change Returned:', fmt(invoice.changeReturnedUSD));
  }

  // Left Amount in Words + Terms & Remarks
  let leftY = y + 5;
  if (sumCfg?.showAmountInWords !== false) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 53, 15);
    const wordsLines = doc.splitTextToSize(pdfText(`In Words: ${numberToCurrencyWords(convertedGrandTotal, currency)}`), leftNotesW);
    doc.text(wordsLines, margin, leftY);
    leftY += wordsLines.length * 4 + 3;
  }

  if (payCfg?.showReferenceId && invoice.paymentReferenceId) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(68, 64, 60);
    doc.text(pdfText(`Payment Ref: ${invoice.paymentReferenceId}`), margin, leftY);
    leftY += 5;
  }

  if (ftrCfg?.showRemarksNote !== false && billSettings.footerNote) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    const footerNoteLines = doc.splitTextToSize(pdfText(`"${billSettings.footerNote}"`), leftNotesW);
    doc.text(footerNoteLines, margin, leftY);
    leftY += footerNoteLines.length * 4 + 3;
  }

  if (ftrCfg?.showTermsAndConditions !== false && billSettings.termsAndConditions) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 113, 108);
    doc.text(doc.splitTextToSize(pdfText(billSettings.termsAndConditions), leftNotesW), margin, leftY);
  }

  const footerTopY = Math.max(ty + 14, leftY + 14, y + 48);

  if (ftrCfg?.showBarcode !== false) {
    doc.setDrawColor(41, 37, 36);
    for (let i = 0; i < 34; i++) {
      doc.setLineWidth(i % 4 === 0 ? 0.6 : 0.25);
      doc.line(margin + i * 1.4, footerTopY - 2, margin + i * 1.4, footerTopY + 7);
    }
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(87, 83, 78);
    doc.text(pdfText(`${invoice.invoiceNumber} · ${activeCopyLabel}`), margin, footerTopY + 10.5);
  }

  if (ftrCfg?.showSignatoryStamp !== false) {
    doc.setDrawColor(168, 162, 158);
    doc.setLineWidth(0.3);
    doc.line(pageWidth - margin - 52, footerTopY + 2, pageWidth - margin, footerTopY + 2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(28, 25, 23);
    doc.text(pdfText(billSettings.authorizedSignatoryName || 'Authorized Signatory'), pageWidth - margin - 26, footerTopY + 6.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 113, 108);
    doc.text(pdfText(billSettings.authorizedSignatoryTitle || 'Front Office Manager'), pageWidth - margin - 26, footerTopY + 10.5, { align: 'center' });
  }

  doc.save(safeFilename(`Kamal_Hotel_Invoice_${invoice.invoiceNumber}`));
}

export function downloadKeycardSlipPdf(
  session: GuestRoomSession,
  qrCanvas: HTMLCanvasElement | null,
  hotelName: string = 'Kamal Hotel',
  hotelAddress: string = 'Kamalpokhari Marg, Kathmandu 44600, Nepal',
  hotelPhone: string = '+977-1-4523678'
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawPdfHeader(
    doc,
    'In-Room Portal & Wi-Fi',
    'Guest Keycard Slip',
    `ROOM ${session.roomNumber}`,
    hotelName,
    hotelAddress,
    `24/7 Front Desk: ${hotelPhone}`
  );

  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(214, 211, 209);
  doc.roundedRect(16, y, pageWidth - 32, 30, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text('GUEST NAME', 22, y + 7);
  doc.text('BOOKING REFERENCE', 95, y + 7);
  doc.text('STAY DATES', 148, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(session.guestName, 22, y + 15);
  doc.setFont('courier', 'bold');
  doc.text(session.bookingCode, 95, y + 15);
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.text(`${session.checkInDate} -> ${session.checkOutDate}`, 148, y + 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(87, 83, 78);
  doc.text('Scan QR or enter your In-Room Portal PIN to order ground-floor dining, inspect your live folio, or call reception.', 22, y + 23.5);

  y += 38;

  // QR + PIN card
  doc.setDrawColor(146, 64, 14);
  doc.roundedRect(16, y, pageWidth - 32, 68, 3, 3, 'D');

  if (qrCanvas) {
    try {
      const qrData = qrCanvas.toDataURL('image/png');
      doc.addImage(qrData, 'PNG', 26, y + 9, 48, 48);
    } catch {
      // Skip if canvas empty
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(120, 113, 108);
  doc.text('IN-ROOM PORTAL ACCESS PIN', 88, y + 18);

  doc.setFillColor(245, 158, 11);
  doc.roundedRect(88, y + 22, 56, 16, 2, 2, 'F');
  doc.setFont('courier', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(28, 25, 23);
  doc.text(session.passcode, 116, y + 33, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(68, 64, 60);
  doc.text('- Order Room Dining & Ground-Floor Grill', 88, y + 46);
  doc.text('- Audio Intercom directly to Reception', 88, y + 52);
  doc.text('- Live Folios & Housekeeping Requests', 88, y + 58);

  y += 78;

  // WiFi Box
  doc.setFillColor(28, 25, 23);
  doc.roundedRect(16, y, pageWidth - 32, 26, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(251, 191, 36);
  doc.text('Complimentary High-Speed Guest Wi-Fi', 22, y + 8);
  doc.setFont('courier', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(245, 245, 244);
  doc.text('Network (SSID): KamalHotel_Guest_5G', 22, y + 15.5);
  doc.text('Password:       kamalpokhari#2025', 22, y + 21.5);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text('For security, this passkey automatically expires upon formal checkout.', pageWidth / 2, y + 36, { align: 'center' });

  doc.save(safeFilename(`Kamal_Hotel_Keycard_Room_${session.roomNumber}`));
}

export function downloadDigitalKeycardPdf(
  card: DigitalKeycard,
  qrCanvas: HTMLCanvasElement | null,
  hotelName: string = 'Kamal Hotel'
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawPdfHeader(
    doc,
    'Cryptographic Smart Lock Key',
    'Digital Keycard Pass',
    card.keyToken,
    hotelName,
    'Kamalpokhari, Kathmandu, Nepal',
    `Booking Ref: ${card.bookingCode}`
  );

  doc.setFillColor(28, 25, 23);
  doc.roundedRect(24, y, pageWidth - 48, 92, 4, 4, 'F');

  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(251, 191, 36);
  doc.text(`${hotelName.toUpperCase()} · SMART ACCESS KEY`, 34, y + 12);

  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  doc.text(card.roomNumber, 34, y + 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(214, 211, 209);
  doc.text(`Guest: ${card.guestName}`, 34, y + 29);

  if (qrCanvas) {
    try {
      const qrData = qrCanvas.toDataURL('image/png');
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(34, y + 35, 48, 48, 2, 2, 'F');
      doc.addImage(qrData, 'PNG', 36, y + 37, 44, 44);
    } catch {
      // Ignore canvas serialization error
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(168, 162, 158);
  doc.text('KEY TOKEN', 92, y + 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(252, 211, 77);
  doc.text(card.keyToken, 92, y + 49);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(168, 162, 158);
  doc.text('ACCESS SCOPE', 92, y + 60);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(245, 245, 244);
  doc.text(card.accessScope.replace(/_/g, ' ').toUpperCase(), 92, y + 66);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(168, 162, 158);
  doc.text('EXPIRES AT', 92, y + 76);
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(245, 245, 244);
  doc.text(new Date(card.expiresAt).toLocaleString(), 92, y + 82);

  doc.save(safeFilename(`DigitalKey_${card.keyToken}`));
}

export function downloadLostFoundSlipPdf(
  item: LostAndFoundItem,
  hotelName: string,
  address: string,
  phone: string,
  email: string
): void {
  const refId = item.referenceId || `LF-${item.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8)}`;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawPdfHeader(
    doc,
    'Official Custody Voucher',
    'Lost & Found Slip',
    refId,
    hotelName,
    address,
    `Tel: ${phone}  |  Email: ${email}`
  );

  doc.setFillColor(245, 245, 244);
  doc.roundedRect(16, y, pageWidth - 32, 10, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(28, 25, 23);
  doc.text('LOST & FOUND GUEST RECOVERY SLIP', 20, y + 6.5);
  doc.setFont('courier', 'bold');
  doc.text(
    `STATUS: ${item.status === 'claimed' ? 'RELEASED TO GUEST' : item.status.toUpperCase()}`,
    pageWidth - 20,
    y + 6.5,
    { align: 'right' }
  );

  y += 16;

  doc.setDrawColor(214, 211, 209);
  doc.roundedRect(16, y, pageWidth - 32, 22, 1.5, 1.5, 'D');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text('ITEM DESCRIPTION', 20, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(item.itemDescription, 20, y + 13);
  if (item.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(87, 83, 78);
    doc.text(`Remarks: ${item.notes}`, 20, y + 18.5);
  }

  y += 28;

  const colW = (pageWidth - 36) / 2;
  const fields: [string, string][] = [
    ['LOCATION FOUND', /^\d+$/.test(item.roomNumber) ? `Room ${item.roomNumber}` : item.roomNumber],
    ['CATEGORY & DATE', `${item.category} · ${item.foundDate}`],
    ['LOGGED BY STAFF', item.foundBy],
    ['VAULT CUSTODY SHELF', item.storageLocation],
  ];

  fields.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = 16 + col * (colW + 4);
    const fy = y + row * 18;
    doc.setDrawColor(214, 211, 209);
    doc.roundedRect(fx, fy, colW, 15, 1.5, 1.5, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(f[0], fx + 4, fy + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(28, 25, 23);
    doc.text(f[1], fx + 4, fy + 11.5);
  });

  y += 42;

  doc.setDrawColor(168, 162, 158);
  doc.roundedRect(16, y, pageWidth - 32, 24, 1.5, 1.5, 'D');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text('GUEST CLAIMANT VERIFICATION', 20, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(28, 25, 23);
  doc.text(`Claimant Name: ${item.claimedByGuestName || '_______________________'}`, 20, y + 14);
  doc.text(`Passport / ID #: ${item.claimedByIdNumber || '__________________'}`, 95, y + 14);
  doc.text(`Phone: ${item.contactPhone || '__________________'}`, 148, y + 14);

  y += 38;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(87, 83, 78);
  doc.text(
    `I hereby acknowledge receipt of the above-described property in satisfactory condition from ${hotelName} Front Desk Custody.`,
    16,
    y,
    { maxWidth: pageWidth - 32 }
  );

  y += 24;
  doc.line(16, y, 86, y);
  doc.line(pageWidth - 86, y, pageWidth - 16, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Guest / Recipient Signature', 16, y + 5);
  doc.text('Front Desk / Concierge Officer', pageWidth - 86, y + 5);

  doc.save(safeFilename(`Recovery_Slip_${refId}`));
}

/**
 * Generic element-to-PDF exporter so every download button outputs a real `.pdf` binary file.
 */
export function downloadPrintableHtml(
  elementId: string,
  filename: string,
  title: string = 'Kamal Hotel Document'
): void {
  const targetEl = document.getElementById(elementId);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawPdfHeader(
    doc,
    new Date().toLocaleDateString(),
    'Official Record',
    title.slice(0, 26),
    'Kamal Hotel',
    'Kamalpokhari Marg, Kathmandu 44600, Nepal',
    ''
  );

  const rawText = targetEl?.innerText || 'Document content unavailable.';
  const lines = rawText
    .split('\n')
    .map((l) => pdfText(l.trim()))
    .filter(Boolean);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);

  lines.forEach((line) => {
    const wrapped = doc.splitTextToSize(line, pageWidth - 32);
    wrapped.forEach((wl: string) => {
      if (y > 278) {
        doc.addPage();
        y = 20;
      }
      doc.text(wl, 16, y);
      y += 5.5;
    });
  });

  doc.save(safeFilename(filename));
}
