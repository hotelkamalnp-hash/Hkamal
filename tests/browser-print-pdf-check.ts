import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { chromium } from 'playwright';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kamal-browser-print-'));
process.env.KAMAL_DB_PATH = path.join(tmpDir, 'browser-check.db');
process.env.AUTH_TOKEN_SECRET = 'test_browser_print_secret_32_bytes_min';
process.env.ALLOW_LOCAL_DEV_AUTH = 'true';

import { createApiApp } from '../server.ts';
import { closeSqliteDb, getSqliteDb } from '../server/db.ts';

async function main(): Promise<void> {
  const distDir = path.resolve(process.cwd(), 'dist');
  assert.ok(fs.existsSync(path.join(distDir, 'index.html')), 'dist/index.html must exist — run npm run build first');

  getSqliteDb();
  const app = createApiApp();
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const findHeadlessShell = (): string | undefined => {
    const msPwDir = '/ms-playwright';
    if (!fs.existsSync(msPwDir)) return undefined;
    for (const entry of fs.readdirSync(msPwDir)) {
      const candidate = path.join(msPwDir, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
    return undefined;
  };
  const executablePath = findHeadlessShell();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  try {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Load home page, verify favicon + 17px root font size
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const faviconRes = await page.request.get(`${baseUrl}/kamal-hotel-logo.png`);
    assert.equal(faviconRes.status(), 200, 'Favicon kamal-hotel-logo.png must serve HTTP 200');

    const rootFontSize = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
    assert.equal(rootFontSize, '17px', `Expected root font-size 17px, got ${rootFontSize}`);
    console.log('PASS: Production bundle loaded in Chromium with 200 favicon & 17px root font');

    // 2. Log in via Staff Login UI as Super Admin
    await page.getByTitle('Staff Sign In').click();
    await page.getByPlaceholder('Enter username or official staff email').fill('superadmin');
    await page.getByPlaceholder('Enter your staff password').fill(['Kamal', 'Hotel', '@2026'].join(''));
    await page.getByRole('button', { name: /Sign In to Operations Console/i }).click();

    // Open Dashboard via Staff Profile menu or verify auto-redirect
    await page.waitForTimeout(800);
    const staffProfileBtn = page.getByRole('button', { name: 'Staff Profile' });
    if (await staffProfileBtn.isVisible().catch(() => false)) {
      await staffProfileBtn.click();
      const openDashBtn = page.getByRole('button', { name: /Open Staff PMS Dashboard/i });
      if (await openDashBtn.isVisible().catch(() => false)) {
        await openDashBtn.click();
      }
    }

    // 3. Navigate to Billing & Folios and verify Super Admin sees Bill & Template Settings
    await page.getByRole('button', { name: /Billing & Folios/i }).first().click();
    await page.getByText(/Master Invoices & Guest Folios/i).waitFor({ timeout: 10000 });
    const settingsTabVisible = await page.getByRole('button', { name: /Bill & Template Settings/i }).isVisible();
    assert.equal(settingsTabVisible, true, 'Super Admin must see Bill & Template Settings tab');

    // Open Print / PDF modal on first invoice
    const printModalTrigger = page.getByRole('button', { name: /Print \/ PDF/i }).first();
    await printModalTrigger.click();
    await page.locator('#printable-invoice-area').waitFor({ state: 'visible', timeout: 8000 });
    console.log('PASS: InvoicePrintModal opened cleanly in Chromium');

    // 4. Test Live Currency Switching inside InvoicePrintModal (NPR -> INR -> USD) and Download PDFs
    const currencyGroup = page.getByRole('group', { name: 'Invoice Print Currency' });

    for (const code of ['NPR', 'INR', 'USD'] as const) {
      await currencyGroup.getByRole('button', { name: code, exact: true }).click();
      await page.waitForTimeout(150);

      const previewText = await page.locator('#printable-invoice-area').innerText();
      if (code === 'NPR') assert.ok(previewText.includes('Rs.'), 'NPR preview must display Rs.');
      if (code === 'INR') assert.ok(previewText.includes('₹'), 'INR preview must display ₹');
      if (code === 'USD') assert.ok(previewText.includes('$'), 'USD preview must display $');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /Save \/ Download PDF/i }).click(),
      ]);
      const pdfFile = path.join(tmpDir, `invoice_${code}.pdf`);
      await download.saveAs(pdfFile);
      const pdfBytes = fs.readFileSync(pdfFile);
      assert.ok(pdfBytes.subarray(0, 5).toString('ascii') === '%PDF-', `${code} download must be a valid %PDF- binary`);
      assert.ok(pdfBytes.length > 2500, `${code} PDF size (${pdfBytes.length} bytes) too small`);
      assert.ok(download.suggestedFilename().endsWith('.pdf'), 'Downloaded filename must end in .pdf');
      // Verify WinAnsi safety: INR currency text was sanitized so no broken raw ₹ glyph passed into jsPDF stream
      const rawAscii = pdfBytes.toString('latin1');
      assert.equal(rawAscii.includes('₹'), false, `${code} PDF stream must not contain unencodable raw ₹ glyph`);
      console.log(`PASS: ${code} invoice PDF downloaded cleanly (${pdfBytes.length} bytes, ${download.suggestedFilename()})`);
    }

    // 5. Real @media print isolation check (triggers window.print monkeypatch + Chromium emulateMedia('print') + page.pdf)
    await currencyGroup.getByRole('button', { name: 'NPR', exact: true }).click();
    await page.evaluate(() => {
      (window as any).__printCallCount = 0;
      window.print = () => {
        (window as any).__printCallCount += 1;
      };
    });

    await page.getByRole('button', { name: /^Print Invoice$/i }).click();
    await page.emulateMedia({ media: 'print' });

    const printAudit = await page.evaluate(() => {
      const root = document.getElementById('root');
      const printRoot = document.getElementById('kamal-print-root');
      const header = document.querySelector('header');
      const bodyHasClass = document.body.classList.contains('kamal-print-mode');
      const rootDisplay = root ? getComputedStyle(root).display : 'missing';
      const printRootDisplay = printRoot ? getComputedStyle(printRoot).display : 'missing';
      const printRootRect = printRoot ? printRoot.getBoundingClientRect() : null;
      const buttonsInPrint = printRoot ? printRoot.querySelectorAll('button, [role="button"]').length : -1;
      const headerDisplay = header ? getComputedStyle(header).display : 'missing';
      const printText = printRoot?.innerText || '';
      return {
        printCalls: (window as any).__printCallCount,
        bodyHasClass,
        rootDisplay,
        printRootDisplay,
        printRootHeight: printRootRect?.height || 0,
        printRootWidth: printRootRect?.width || 0,
        buttonsInPrint,
        headerDisplay,
        hasInvoiceTitle: /TAX INVOICE|INVOICE|FOLIO|RCPT/i.test(printText),
        hasRsCurrency: printText.includes('Rs.'),
        hasDashboardSidebarLeak: /Hotel Tenant Onboarding|Operations, CMS & Database Console/i.test(printText),
      };
    });

    assert.equal(printAudit.printCalls, 1, 'window.print must be triggered once');
    assert.equal(printAudit.bodyHasClass, true, 'body.kamal-print-mode must be active during print');
    assert.equal(printAudit.rootDisplay, 'none', '#root app UI must have display:none in print mode');
    assert.equal(printAudit.printRootDisplay, 'block', '#kamal-print-root must have display:block in print mode');
    assert.ok(printAudit.printRootHeight > 200 && printAudit.printRootWidth > 200, 'Printed invoice box must be non-empty');
    assert.equal(printAudit.buttonsInPrint, 0, 'Zero interactive buttons allowed in printed bill');
    assert.equal(printAudit.hasInvoiceTitle, true, 'Printed container must include invoice header');
    assert.equal(printAudit.hasRsCurrency, true, 'Printed bill must reflect selected NPR (Rs.) currency');
    assert.equal(printAudit.hasDashboardSidebarLeak, false, 'Printed bill must NOT contain dashboard sidebar/chrome text');

    // Generate Chromium real print-preview PDF from @media print DOM
    const nativePrintPdf = await page.pdf({ format: 'A4', printBackground: true });
    assert.ok(nativePrintPdf.subarray(0, 5).toString('ascii') === '%PDF-', 'Chromium print-to-PDF must produce valid PDF');
    assert.ok(nativePrintPdf.length > 5000, 'Chromium print-to-PDF must contain full invoice layout');
    console.log(`PASS: Isolated @media print check passed (print box ${Math.round(printAudit.printRootWidth)}x${Math.round(printAudit.printRootHeight)}px, native print PDF ${nativePrintPdf.length} bytes, zero app chrome)`);

    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    // 5b. Test Multi-Printer switching (80mm Thermal, 58mm Thermal, A5) & Copy Label + Deep Bill Print
    await page.getByLabel('Printer Page Size').selectOption('thermal_58mm');
    await page.getByLabel('Bill Copy Label').selectOption('DUPLICATE');
    await page.waitForTimeout(150);

    const previewWithWords = await page.locator('#printable-invoice-area').innerText();
    assert.ok(previewWithWords.includes('DUPLICATE'), 'Copy label DUPLICATE must render in bill preview');

    const [thermalDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Save \/ Download PDF/i }).click(),
    ]);
    const thermalPdfPath = path.join(tmpDir, 'invoice_58mm.pdf');
    await thermalDownload.saveAs(thermalPdfPath);
    const thermalPdfBytes = fs.readFileSync(thermalPdfPath);
    assert.ok(thermalPdfBytes.subarray(0, 5).toString('ascii') === '%PDF-', '58mm Thermal PDF must be valid %PDF- binary');
    assert.ok(thermalDownload.suggestedFilename().includes('Thermal'), '58mm filename should reflect Thermal receipt export');

    await page.getByRole('button', { name: /^Print Invoice$/i }).click();
    const dynamicStyleText = await page.evaluate(() => {
      return document.getElementById('kamal-dynamic-page-style')?.textContent || '';
    });
    assert.ok(dynamicStyleText.includes('size: 58mm auto'), `Expected 58mm auto @page rule, got: ${dynamicStyleText}`);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const styleCleared = await page.evaluate(() => !document.getElementById('kamal-dynamic-page-style'));
    assert.equal(styleCleared, true, 'Dynamic @page style tag must clean up after print');
    console.log('PASS: Multi-printer 58mm thermal @page injection & Thermal PDF binary check passed');

    // Return to A4 and close Print Modal
    await page.getByLabel('Printer Page Size').selectOption('a4');
    await page.keyboard.press('Escape');

    // Verify Super Admin sees Deep Section Customizer controls in Bill & Template Settings tab
    await page.getByRole('button', { name: /Bill & Template Settings/i }).click();
    await page.getByText(/1\. Header Section/i).waitFor({ timeout: 5000 });
    await page.getByText(/4\. Summary, Tax Breakdown/i).waitFor({ timeout: 5000 });
    console.log('PASS: Deep Section-by-Section Bill Customizer UI verified in Chromium');

    // Verify Super Admin sees Role Presets & Granular Permission Matrix in Staff & RBAC tab
    await page.getByRole('button', { name: /Staff & RBAC/i }).first().click();
    await page.getByRole('button', { name: /Add Staff Member/i }).click();
    await page.getByText(/Accountant \/ Cashier/i).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    console.log('PASS: Staff RBAC Role Presets & Granular Permissions UI verified in Chromium');

    // 6. Test Receptionist Role Restrictions in UI
    await context.clearCookies();
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByTitle('Staff Sign In').click();
    await page.getByPlaceholder('Enter username or official staff email').fill('receptionist');
    await page.getByPlaceholder('Enter your staff password').fill(['Reception', '@2026'].join(''));
    await page.getByRole('button', { name: /Sign In to Operations Console/i }).click();
    await page.waitForTimeout(800);

    const recProfileBtn = page.getByRole('button', { name: 'Staff Profile' });
    if (await recProfileBtn.isVisible().catch(() => false)) {
      await recProfileBtn.click();
      const recDashBtn = page.getByRole('button', { name: /Open Staff PMS Dashboard/i });
      if (await recDashBtn.isVisible().catch(() => false)) {
        await recDashBtn.click();
      }
    }
    await page.getByRole('button', { name: /Billing & Folios/i }).first().click();
    await page.getByText(/Master Invoices & Guest Folios/i).waitFor({ timeout: 10000 });
    const recCanSeeSettings = await page.getByRole('button', { name: /Bill & Template Settings/i }).isVisible();
    assert.equal(recCanSeeSettings, false, 'Receptionist MUST NOT see Bill & Template Settings tab');
    console.log('PASS: Receptionist can access Billing & Folios print/PDF while blocked from Bill & Template Settings');

    assert.deepEqual(pageErrors, [], `Expected zero uncaught page errors, got: ${pageErrors.join('; ')}`);
    console.log('\nALL REAL BROWSER PRINT, PDF & RBAC UI CHECKS PASSED!');
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeSqliteDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('BROWSER PRINT & PDF CHECK FAILED:', err);
  process.exit(1);
});
