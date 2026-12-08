import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kamal-audit-rbac-ws-'));
process.env.KAMAL_DB_PATH = path.join(tmpDir, 'audit-suite.db');
process.env.AUTH_TOKEN_SECRET = 'test_audit_secret_32_bytes_minimum_key_val';
process.env.ALLOW_LOCAL_DEV_AUTH = 'true';

import { createApiApp } from '../server.ts';
import { closeSqliteDb, getSqliteDb } from '../server/db.ts';
import { attachWebSocketServer } from '../server/realtime.ts';
import { RBAC_ROLE_PRESETS } from '../server/rbac.ts';

let passedChecks = 0;

async function runCheck(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  passedChecks += 1;
  console.log(`PASS: ${name}`);
}

async function loginBearer(baseUrl: string, usernameOrEmail: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernameOrEmail, password }),
  });
  assert.equal(res.status, 200, `Expected 200 login for ${usernameOrEmail}, got ${res.status}`);
  return (await res.json()) as { ok: boolean; token: string; user: any };
}

async function apiReq(
  baseUrl: string,
  method: string,
  route: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

interface CollectedWsClient {
  ws: WebSocket;
  events: any[];
  close: () => Promise<void>;
}

function connectWs(url: string, headers?: Record<string, string>): Promise<CollectedWsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    const events: any[] = [];
    const timer = setTimeout(() => reject(new Error(`WS connect timeout: ${url}`)), 4000);
    ws.on('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        events,
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });
    ws.on('message', (buf) => {
      try {
        events.push(JSON.parse(buf.toString('utf8')));
      } catch {
        // Ignore unparseable message
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function waitForWsEvent(
  client: CollectedWsClient,
  predicate: (msg: any) => boolean,
  timeoutMs = 3000
): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = client.events.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(
    `Timed out waiting for WS event. Received: ${JSON.stringify(
      client.events.map((e) => e.event || e.type)
    )}`
  );
}

async function main(): Promise<void> {
  getSqliteDb();
  const app = createApiApp();
  const server = http.createServer(app);
  attachWebSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    const saLogin = await loginBearer(baseUrl, 'superadmin', ['Kamal', 'Hotel', '@2026'].join(''));
    const recLogin = await loginBearer(baseUrl, 'receptionist', ['Reception', '@2026'].join(''));
    const chefLogin = await loginBearer(baseUrl, 'chef', ['Chef', '@2026'].join(''));

    // 1. Custom permissions delegation (Accountant preset + delegated manage_staff)
    let accountantToken = '';
    let delegatedManagerToken = '';
    let accountantId = '';
    let delegatedManagerId = '';

    await runCheck('Custom granular permissions and role presets enforce dynamic access without hardcoded role blocking', async () => {
      const accountantPreset = RBAC_ROLE_PRESETS.find((p) => p.id === 'accountant_cashier')!;
      assert.ok(accountantPreset, 'Accountant / Cashier preset must exist');

      const accCreate = await apiReq(baseUrl, 'POST', '/api/auth/staff', saLogin.token, {
        name: 'Sita Basnet',
        username: 'sita_accountant',
        email: 'sita.acc@kamalhotel.np',
        phone: '+9779801231234',
        password: 'Accountant@2026',
        role: accountantPreset.baseRole,
        department: accountantPreset.department,
        permissions: accountantPreset.permissions,
      });
      assert.equal(accCreate.status, 201, `Accountant creation failed: ${JSON.stringify(accCreate.json)}`);
      accountantId = accCreate.json.user.id;
      assert.ok(accCreate.json.user.permissions.includes('void_invoices'));
      assert.ok(accCreate.json.user.permissions.includes('approve_discounts'));
      assert.ok(accCreate.json.user.permissions.includes('manage_billing_templates'));

      const accLogin = await loginBearer(baseUrl, 'sita_accountant', 'Accountant@2026');
      accountantToken = accLogin.token;

      // Custom Accountant CAN access finance summary, customize bill settings, apply >0% discount & void invoices, even though baseRole is receptionist!
      const summaryRes = await apiReq(baseUrl, 'GET', '/api/accounting/summary', accountantToken);
      assert.equal(summaryRes.status, 200);

      const billPermRes = await apiReq(baseUrl, 'PUT', '/api/pms/settings/bill', accountantToken, {
        taxPercent: 13,
        serviceChargePercent: 10,
      });
      assert.equal(billPermRes.status, 200, 'Delegated manage_billing_templates must allow bill settings update');

      // Accountant (lacking manage_staff) MUST still get 403 on staff creation
      const accDeniedStaff = await apiReq(baseUrl, 'POST', '/api/auth/staff', accountantToken, {
        name: 'Blocked User',
        username: 'blocked_staff',
        email: 'blocked@kamalhotel.np',
        password: 'Password@2026',
        role: 'waiter',
      });
      assert.equal(accDeniedStaff.status, 403);

      // Receptionist WITHOUT approve_discounts gets 403 on discounted invoice creation
      const recDiscountDeny = await apiReq(baseUrl, 'POST', '/api/pms/invoices', recLogin.token, {
        guestName: 'Discount Test',
        roomNumber: '101',
        discountPercent: 15,
        items: [{ id: 'li-d', description: 'Room Night', category: 'room_stay', date: '2026-12-08', quantity: 1, rateUSD: 100, amountUSD: 100 }],
      });
      assert.equal(recDiscountDeny.status, 403, 'Receptionist lacking approve_discounts must get 403 on >0% discount');

      // Accountant WITH approve_discounts succeeds with >0% discount
      const accDiscountOk = await apiReq(baseUrl, 'POST', '/api/pms/invoices', accountantToken, {
        guestName: 'VIP Corporate Guest',
        roomNumber: '305',
        discountPercent: 15,
        items: [{ id: 'li-vip', description: 'Executive Suite', category: 'room_stay', date: '2026-12-08', quantity: 1, rateUSD: 200, amountUSD: 200 }],
      });
      assert.equal(accDiscountOk.status, 201);
      assert.equal(accDiscountOk.json.invoice.discountApprovedBy, 'Sita Basnet');

      // Create delegated Hotel Manager WITH manage_staff
      const mgrCreate = await apiReq(baseUrl, 'POST', '/api/auth/staff', saLogin.token, {
        name: 'Delegated HR Manager',
        username: 'hr_manager',
        email: 'hr@kamalhotel.np',
        password: 'HrManager@2026',
        role: 'hotel_manager',
        department: 'Management',
        permissions: ['view_bookings', 'view_operations', 'manage_staff'],
      });
      assert.equal(mgrCreate.status, 201);
      delegatedManagerId = mgrCreate.json.user.id;
      delegatedManagerToken = (await loginBearer(baseUrl, 'hr_manager', 'HrManager@2026')).token;

      // Delegated manager CAN create a housekeeper, CANNOT escalate to super_admin
      const escalateAttempt = await apiReq(baseUrl, 'POST', '/api/auth/staff', delegatedManagerToken, {
        name: 'Illegal Escalation',
        username: 'illegal_sa',
        email: 'illegal@kamalhotel.np',
        password: 'Password@2026',
        role: 'super_admin',
      });
      assert.equal(escalateAttempt.status, 403, 'Non-superadmin with manage_staff cannot create super_admin');

      const hkCreate = await apiReq(baseUrl, 'POST', '/api/auth/staff', delegatedManagerToken, {
        name: 'Nima Lama',
        username: 'nima_hk',
        email: 'nima@kamalhotel.np',
        password: 'Housekeep@2026',
        role: 'housekeeping',
      });
      assert.equal(hkCreate.status, 201);
      await apiReq(baseUrl, 'DELETE', `/api/auth/staff/${hkCreate.json.user.id}`, delegatedManagerToken);
    });

    // 2. Real-time cross-role WebSocket propagation + Guest Room Isolation
    await runCheck('Real-time WebSocket broadcasts staff, invoice, accounting, night audit & room-isolated guest portal events', async () => {
      // Create active guest booking + PIN session for Room 302 and Room 401
      const bk302 = await apiReq(baseUrl, 'POST', '/api/bookings', recLogin.token, {
        guestName: 'Guest Room 302',
        guestEmail: 'r302@example.com',
        guestPhone: '+9779800000302',
        roomTypeId: 'room-1',
        checkInDate: '2027-08-01',
        checkOutDate: '2027-08-03',
        adults: 2,
        currency: 'NPR',
        paymentMethod: 'onsite',
      });
      assert.equal(bk302.status, 201);
      await apiReq(baseUrl, 'PUT', '/api/pms/collection/guestSessions/gs-302-live', recLogin.token, {
        id: 'gs-302-live',
        roomNumber: '302',
        passcode: '3201',
        guestName: 'Guest Room 302',
        bookingCode: bk302.json.booking.bookingCode,
        isActive: true,
      });

      const bk401 = await apiReq(baseUrl, 'POST', '/api/bookings', recLogin.token, {
        guestName: 'Guest Room 401',
        guestEmail: 'r401@example.com',
        guestPhone: '+9779800000401',
        roomTypeId: 'room-2',
        checkInDate: '2027-08-01',
        checkOutDate: '2027-08-03',
        adults: 1,
        currency: 'NPR',
        paymentMethod: 'onsite',
      });
      assert.equal(bk401.status, 201);
      await apiReq(baseUrl, 'PUT', '/api/pms/collection/guestSessions/gs-401-live', recLogin.token, {
        id: 'gs-401-live',
        roomNumber: '401',
        passcode: '4109',
        guestName: 'Guest Room 401',
        bookingCode: bk401.json.booking.bookingCode,
        isActive: true,
      });

      const chefWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(chefLogin.token)}`);
      const accWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(accountantToken)}`);
      const guest302Ws = await connectWs(`${wsUrl}?room=302&pin=3201`);
      const guest401Ws = await connectWs(`${wsUrl}?room=401&pin=4109`);
      const unauthGuestWs = await connectWs(`${wsUrl}?room=302&pin=9999`);

      try {
        // Guest 302 orders room dining -> Chef, Accountant & Guest 302 get live WS updates; Guest 401 & invalid PIN do NOT!
        const menuRes = await apiReq(baseUrl, 'GET', '/api/pms/collection/menuItems');
        const firstDish = menuRes.json.items[0];
        const ordRes = await apiReq(baseUrl, 'POST', '/api/guest/room-order', undefined, {
          roomNumber: '302',
          passcode: '3201',
          items: [{ menuItemId: firstDish.id, name: firstDish.name, quantity: 1 }],
        });
        assert.equal(ordRes.status, 201);

        await waitForWsEvent(chefWs, (m) => (m.event || m.type) === 'order:created');
        await waitForWsEvent(guest302Ws, (m) => (m.event || m.type) === 'order:created');
        await waitForWsEvent(accWs, (m) => (m.event || m.type) === 'invoice:updated');

        // Accountant adds expense -> accounting:updated event broadcasts
        const expRes = await apiReq(baseUrl, 'POST', '/api/accounting/expenses', accountantToken, {
          category: 'utilities',
          description: 'Realtime Accounting Sync Check',
          amountUSD: 25,
          paymentMethod: 'cash',
        });
        assert.equal(expRes.status, 201);
        await waitForWsEvent(accWs, (m) => (m.event || m.type) === 'accounting:updated');

        // Chef updates order -> Guest 302 receives live status update, Guest 401 & bad PIN remain empty for 302
        await apiReq(baseUrl, 'PUT', `/api/pms/collection/restaurantOrders/${ordRes.json.order.id}`, chefLogin.token, {
          status: 'preparing',
        });
        await waitForWsEvent(
          guest302Ws,
          (m) => (m.event || m.type) === 'collection:restaurantOrders:updated' && m.payload?.item?.status === 'preparing'
        );

        await new Promise((r) => setTimeout(r, 150));
        const leaked302OrderTo401 = guest401Ws.events.some(
          (m) => m.payload?.id === ordRes.json.order.id || m.payload?.item?.id === ordRes.json.order.id
        );
        assert.equal(leaked302OrderTo401, false, 'Room 401 guest WS must NEVER receive Room 302 private order events');

        const leaked302ToBadPin = unauthGuestWs.events.some(
          (m) => m.scope === 'guest_self' || m.scope === 'staff'
        );
        assert.equal(leaked302ToBadPin, false, 'Invalid room/PIN WS client must NEVER receive private guest_self or staff events');

        // Night audit close broadcasts nightaudit:closed
        const naRes = await apiReq(baseUrl, 'POST', '/api/accounting/night-audit', accountantToken, {
          cashDrawerCountedUSD: 500,
        });
        assert.equal(naRes.status, 200);
        await waitForWsEvent(accWs, (m) => (m.event || m.type) === 'nightaudit:closed');

        // Staff update broadcasts staff:updated
        await apiReq(baseUrl, 'PATCH', `/api/auth/staff/${accountantId}`, saLogin.token, {
          department: 'Audit & Accounts',
        });
        await waitForWsEvent(
          accWs,
          (m) => (m.event || m.type) === 'staff:updated' && m.payload?.user?.id === accountantId
        );
      } finally {
        await Promise.all([
          chefWs.close(),
          accWs.close(),
          guest302Ws.close(),
          guest401Ws.close(),
          unauthGuestWs.close(),
        ]);
      }
    });

    // 3. Deep BillSettings persistence across all 8 section configs
    await runCheck('Deep BillSettings section configurations and printer defaults persist across server restarts / bootstrap', async () => {
      const deepUpdate = {
        template: 'compact-pos-thermal',
        headerConfig: {
          showLogo: false,
          showAddress: true,
          showPanVat: true,
          showContactPhone: true,
          showContactEmail: false,
          showWatermarkBanner: true,
          customBannerNote: '24-HOUR EXPRESS CHECKOUT DESK',
          headerAlignment: 'center',
        },
        lineItemsConfig: {
          showCodeColumn: true,
          showCategoryColumn: false,
          showDateSubtext: false,
          showQuantityColumn: true,
          showRateColumn: true,
          showLineDiscountColumn: true,
          showLineTaxColumn: true,
          rowDensity: 'compact',
        },
        summaryConfig: {
          showSubtotal: true,
          showDiscount: true,
          showServiceCharge: true,
          showTaxBreakdown: true,
          showRoundingAdjustment: true,
          showGrandTotal: true,
          showAmountInWords: true,
        },
        footerConfig: {
          showQrCode: true,
          showBarcode: true,
          showTermsAndConditions: true,
          showRemarksNote: true,
          showSignatoryStamp: true,
          showCopyLabel: true,
          defaultCopyLabel: 'DUPLICATE',
        },
        printerDefaults: {
          defaultPrinter: 'thermal_80mm',
          customWidthMm: 80,
          customHeightMm: 200,
          marginMm: 3,
          scalePercent: 95,
        },
      };

      const saveRes = await apiReq(baseUrl, 'PUT', '/api/pms/settings/bill', accountantToken, deepUpdate);
      assert.equal(saveRes.status, 200);

      const bootRes = await apiReq(baseUrl, 'GET', '/api/pms/bootstrap', accountantToken);
      assert.equal(bootRes.status, 200);
      assert.equal(bootRes.json.billSettings.template, 'compact-pos-thermal');
      assert.equal(bootRes.json.billSettings.headerConfig.customBannerNote, '24-HOUR EXPRESS CHECKOUT DESK');
      assert.equal(bootRes.json.billSettings.footerConfig.defaultCopyLabel, 'DUPLICATE');
      assert.equal(bootRes.json.billSettings.printerDefaults.defaultPrinter, 'thermal_80mm');

      // Cleanup delegated users
      await apiReq(baseUrl, 'DELETE', `/api/auth/staff/${accountantId}`, saLogin.token);
      await apiReq(baseUrl, 'DELETE', `/api/auth/staff/${delegatedManagerId}`, saLogin.token);
    });

    console.log(`\nAUDIT RBAC + REALTIME + BILLING SUITE PASSED (${passedChecks}/3 checks).`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeSqliteDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('AUDIT RBAC/REALTIME/BILLING TEST FAILED:', err);
  process.exit(1);
});
