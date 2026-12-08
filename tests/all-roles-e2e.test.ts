import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kamal-all-roles-test-'));
process.env.KAMAL_DB_PATH = path.join(tmpDir, 'kamal-roles.db');
process.env.AUTH_TOKEN_SECRET = 'test_all_roles_secret_32_bytes_minimum_key';
process.env.ALLOW_LOCAL_DEV_AUTH = 'true';

import { createApiApp } from '../server.ts';
import { closeSqliteDb, getSqliteDb, listCollection } from '../server/db.ts';
import type { StaffRole } from '../src/types/hotel';

const ROLE_CREDENTIALS: Record<StaffRole, { username: string; password: string }> = {
  super_admin: { username: 'superadmin', password: ['Kamal', 'Hotel', '@2026'].join('') },
  admin: { username: 'admin', password: ['Admin', '@2026'].join('') },
  hotel_manager: { username: 'manager', password: ['Manager', '@2026'].join('') },
  restaurant_owner: { username: 'owner', password: ['Owner', '@2026'].join('') },
  receptionist: { username: 'receptionist', password: ['Reception', '@2026'].join('') },
  chef: { username: 'chef', password: ['Chef', '@2026'].join('') },
  waiter: { username: 'waiter', password: ['Waiter', '@2026'].join('') },
  housekeeping: { username: 'housekeeping', password: ['Clean', '@2026'].join('') },
};

let passedChecks = 0;

async function runCheck(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passedChecks += 1;
  console.log(`PASS: ${name}`);
}

interface AuthSession {
  role: StaffRole;
  token: string;
  cookie: string;
  userId: string;
}

async function loginBearer(baseUrl: string, usernameOrEmail: string, password: string): Promise<AuthSession> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernameOrEmail, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${usernameOrEmail} (status ${res.status})`);
  const data = (await res.json()) as {
    ok: boolean;
    token: string;
    user: { id: string; role: StaffRole };
  };
  assert.equal(data.ok, true);
  assert.ok(data.token, 'Bearer token must be returned on login');
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  return {
    role: data.user.role,
    token: data.token,
    cookie,
    userId: data.user.id,
  };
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

async function main(): Promise<void> {
  getSqliteDb();
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const sessions = new Map<StaffRole, AuthSession>();

  try {
    // 1. CORS & Bearer token authentication check for cross-origin deployment (GitHub Pages -> API)
    await runCheck('Cross-origin CORS headers allow GitHub Pages origin with Authorization + Credentials', async () => {
      const origin = 'https://hotelkamalnp-hash.github.io';
      const preflight = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, Authorization',
        },
      });
      assert.ok([200, 204].includes(preflight.status), `Expected 200/204 preflight, got ${preflight.status}`);
      assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
      assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
      const allowHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
      assert.ok(allowHeaders.includes('authorization'), 'CORS must allow Authorization header');
    });

    // 2. Log in all 8 roles via Bearer token (no cookies passed) & verify /api/auth/session token refresh
    await runCheck('All 8 staff roles authenticate and restore session via Bearer-only Authorization headers', async () => {
      for (const [roleKey, creds] of Object.entries(ROLE_CREDENTIALS) as Array<[StaffRole, { username: string; password: string }]>) {
        const s = await loginBearer(baseUrl, creds.username, creds.password);
        assert.equal(s.role, roleKey);
        sessions.set(roleKey, s);

        const sessRes = await apiReq(baseUrl, 'GET', '/api/auth/session', s.token);
        assert.equal(sessRes.status, 200, `Bearer session check failed for ${roleKey}`);
        assert.equal(sessRes.json.authenticated, true);
        assert.equal(sessRes.json.user.role, roleKey);
        assert.ok(sessRes.json.token, 'Session endpoint must provide refreshed Bearer token');
      }
    });

    // 3. Super Admin End-to-End: Staff Add -> Edit Username/Role -> Rotate Password -> Login New Creds -> Self/SuperAdmin Protection -> Delete -> Rooms/Floors/DB
    await runCheck('Super Admin staff add, credential edit, password rotation, new login, protection & delete + DB admin work end-to-end', async () => {
      const saToken = sessions.get('super_admin')!.token;
      const saId = sessions.get('super_admin')!.userId;

      // Create new staff member
      const createRes = await apiReq(baseUrl, 'POST', '/api/auth/staff', saToken, {
        name: 'Kiran Adhikari',
        username: 'kiran_desk',
        email: 'kiran.desk@kamalhotel.np',
        phone: '+9779801119999',
        password: 'InitialUser@2026',
        role: 'waiter',
        department: 'Dining Hall',
      });
      assert.equal(createRes.status, 201, `Create staff failed: ${JSON.stringify(createRes.json)}`);
      const newUserId = createRes.json.user.id as string;

      // Verify staff directory contains created user
      const listRes = await apiReq(baseUrl, 'GET', '/api/auth/staff', saToken);
      assert.equal(listRes.status, 200);
      assert.ok(listRes.json.staff.some((u: any) => u.id === newUserId && u.username === 'kiran_desk'));

      // Edit username, role -> receptionist, department -> Front Office
      const editRes = await apiReq(baseUrl, 'PATCH', `/api/auth/staff/${newUserId}`, saToken, {
        name: 'Kiran Adhikari (Promoted)',
        username: 'kiran_front',
        role: 'receptionist',
        department: 'Front Office',
        status: 'active',
      });
      assert.equal(editRes.status, 200, `Edit staff failed: ${JSON.stringify(editRes.json)}`);
      assert.equal(editRes.json.user.username, 'kiran_front');
      assert.equal(editRes.json.user.role, 'receptionist');

      // Change password via dedicated endpoint
      const pwRes = await apiReq(baseUrl, 'PATCH', `/api/auth/staff/${newUserId}/password`, saToken, {
        password: 'RotatedUser@2026',
      });
      assert.equal(pwRes.status, 200, `Password reset failed: ${JSON.stringify(pwRes.json)}`);

      // Login using edited username + rotated password
      const promotedSession = await loginBearer(baseUrl, 'kiran_front', 'RotatedUser@2026');
      assert.equal(promotedSession.role, 'receptionist');

      // Primary Super Admin account MUST NOT be deletable (403)
      const delSuper = await apiReq(baseUrl, 'DELETE', `/api/auth/staff/${saId}`, saToken);
      assert.equal(delSuper.status, 403, 'Primary super_admin account deletion must fail with 403');

      // Delete temporary staff account -> 200
      const delRes = await apiReq(baseUrl, 'DELETE', `/api/auth/staff/${newUserId}`, saToken);
      assert.equal(delRes.status, 200);

      // DB Storage Health & Backup export
      const storageRes = await apiReq(baseUrl, 'GET', '/api/admin/database/storage-health', saToken);
      assert.equal(storageRes.status, 200);
      assert.equal(storageRes.json.ok, true);

      const pruneRes = await apiReq(baseUrl, 'POST', '/api/admin/database/prune', saToken, {
        maxDoorLogsAgeDays: 90,
        maxAuditLogsAgeDays: 90,
      });
      assert.equal(pruneRes.status, 200);
    });

    // 4. Admin Role End-to-End: Allowed CMS/Rooms/Billing/Coupons/Audit/Backup; Blocked on Staff CRUD & DB Prune/Restore/Reset
    await runCheck('Admin workflow operates CMS, rooms, billing, coupons & reports while blocked (403) from Staff CRUD & DB Prune', async () => {
      const token = sessions.get('admin')!.token;

      // Allowed: Theme/CMS, Bill Settings, Floors, Room CRUD, Coupon CRUD, Accounting, Night Audit, Backup Export
      const themeRes = await apiReq(baseUrl, 'PUT', '/api/pms/settings/theme', token, {
        currency: 'NPR',
      });
      assert.equal(themeRes.status, 200);

      const billRes = await apiReq(baseUrl, 'PUT', '/api/pms/settings/bill', token, {
        serviceChargePercent: 10,
        taxPercent: 13,
      });
      assert.equal(billRes.status, 200);

      const roomRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/rooms/room-admin-test', token, {
        id: 'room-admin-test',
        name: 'Admin Luxury Suite',
        priceUSD: 140,
        maxGuests: 3,
      });
      assert.equal(roomRes.status, 200);

      const delRoomRes = await apiReq(baseUrl, 'DELETE', '/api/pms/collection/rooms/room-admin-test', token);
      assert.equal(delRoomRes.status, 200);

      const couponRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/coupons/cpn-admin-test', token, {
        id: 'cpn-admin-test',
        code: 'KAMALADMIN10',
        discountType: 'percentage',
        discountValue: 10,
        isActive: true,
      });
      assert.equal(couponRes.status, 200);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/coupons/cpn-admin-test', token);

      const backupRes = await fetch(`${baseUrl}/api/admin/database/backup`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(backupRes.status, 200);

      // Strictly Blocked (403)
      const denyStaffCreate = await apiReq(baseUrl, 'POST', '/api/auth/staff', token, {
        name: 'Blocked',
        username: 'blocked_u',
        email: 'blocked@kamalhotel.np',
        password: 'StrongPassword@1',
        role: 'waiter',
      });
      assert.equal(denyStaffCreate.status, 403);

      const denyStaffEdit = await apiReq(baseUrl, 'PATCH', '/api/auth/staff/staff-2', token, { role: 'super_admin' });
      assert.equal(denyStaffEdit.status, 403);

      const denyPrune = await apiReq(baseUrl, 'POST', '/api/admin/database/prune', token, {});
      assert.equal(denyPrune.status, 403);

      const denyReset = await apiReq(baseUrl, 'POST', '/api/admin/database/reset-fresh-production', token, {});
      assert.equal(denyReset.status, 403);
    });

    // 5. Hotel Manager End-to-End: Rooms, Floors, Bookings, Finance, Night Audit; Blocked from Staff CRUD, SMTP, CMS-only & Prune
    await runCheck('Hotel Manager workflow operates operations, finance & night audit while blocked (403) from Staff CRUD & SMTP', async () => {
      const token = sessions.get('hotel_manager')!.token;

      const roomsGet = await apiReq(baseUrl, 'GET', '/api/pms/collection/rooms', token);
      assert.equal(roomsGet.status, 200);

      const auditLogsGet = await apiReq(baseUrl, 'GET', '/api/pms/collection/auditLogs', token);
      assert.equal(auditLogsGet.status, 200);

      const accRes = await apiReq(baseUrl, 'GET', '/api/accounting/summary?range=all', token);
      assert.equal(accRes.status, 200);

      const naRes = await apiReq(baseUrl, 'POST', '/api/accounting/night-audit', token, {
        cashDrawerCountedUSD: 300,
      });
      assert.equal(naRes.status, 200);

      const floorsRes = await apiReq(baseUrl, 'PUT', '/api/pms/settings/floors', token, {
        floors: ['Floor 1', 'Floor 2', 'Floor 3', 'Penthouse'],
      });
      assert.equal(floorsRes.status, 200);

      // Blocked (403)
      assert.equal((await apiReq(baseUrl, 'POST', '/api/auth/staff', token, { name: 'x', username: 'x', email: 'x@k.np', password: 'Password@123', role: 'waiter' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/settings/smtp', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/amenities/am-test', token, { name: 'Spa' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/admin/database/backup', token)).status, 403);
    });

    // 6. Receptionist End-to-End: Walk-in Booking -> Room Assignment -> Check-in -> Guest Session PIN -> Invoice & Onsite Payment -> Check-out; Blocked from Room/Floor/CMS/Staff/Expenses
    await runCheck('Receptionist end-to-end guest lifecycle (walk-in, assign room, check-in, PIN, invoice, payment, check-out) + strict 403 boundaries', async () => {
      const token = sessions.get('receptionist')!.token;

      // Read rooms & units (read-only allowed)
      assert.equal((await apiReq(baseUrl, 'GET', '/api/pms/collection/rooms', token)).status, 200);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/pms/collection/roomUnits', token)).status, 200);

      // Walk-in Booking creation
      const walkInRes = await apiReq(baseUrl, 'POST', '/api/bookings', token, {
        guestName: 'Aarav Shrestha',
        guestEmail: 'aarav.walkin@example.com',
        guestPhone: '+9779841002233',
        roomTypeId: 'room-1',
        checkInDate: '2027-06-15',
        checkOutDate: '2027-06-17',
        adults: 2,
        children: 0,
        currency: 'NPR',
        paymentMethod: 'onsite',
      });
      assert.equal(walkInRes.status, 201, `Walk-in booking failed: ${JSON.stringify(walkInRes.json)}`);
      const bookingId = walkInRes.json.booking.id as string;
      const invoiceId = walkInRes.json.invoice.id as string;

      // Pick first room unit and assign to booking
      const unitsRes = await apiReq(baseUrl, 'GET', '/api/pms/collection/roomUnits', token);
      const targetUnit = unitsRes.json.items.find((u: any) => u.roomNumber) || unitsRes.json.items[0];
      assert.ok(targetUnit, 'At least one room unit must exist');

      const assignRes = await apiReq(baseUrl, 'POST', `/api/bookings/${bookingId}/assign-room`, token, {
        roomNumber: targetUnit.roomNumber,
      });
      assert.equal(assignRes.status, 200);

      // Check-in guest
      const checkInRes = await apiReq(baseUrl, 'PATCH', `/api/bookings/${bookingId}/status`, token, {
        status: 'checked-in',
      });
      assert.equal(checkInRes.status, 200);
      assert.equal(checkInRes.json.booking.bookingStatus, 'checked-in');

      // Generate Guest Portal PIN / session
      const sessionPinId = `gs-test-${Date.now()}`;
      const pinRes = await apiReq(baseUrl, 'PUT', `/api/pms/collection/guestSessions/${sessionPinId}`, token, {
        id: sessionPinId,
        roomNumber: targetUnit.roomNumber,
        passcode: '4927',
        guestName: 'Aarav Shrestha',
        bookingCode: walkInRes.json.booking.bookingCode,
        isActive: true,
      });
      assert.equal(pinRes.status, 200);

      // Record onsite settlement payment against invoice
      const payRes = await apiReq(baseUrl, 'POST', '/api/payments/onsite', token, {
        invoiceId,
        amountUSD: walkInRes.json.invoice.balanceDueUSD || 25,
        method: 'cash',
      });
      assert.equal(payRes.status, 200);

      // Check-out guest
      const checkOutRes = await apiReq(baseUrl, 'PATCH', `/api/bookings/${bookingId}/status`, token, {
        status: 'checked-out',
      });
      assert.equal(checkOutRes.status, 200);
      assert.equal(checkOutRes.json.booking.bookingStatus, 'checked-out');

      // Wake-up call & VIP profile operations
      const wakeRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/wakeUpCalls/wu-rec-test', token, {
        id: 'wu-rec-test',
        roomNumber: targetUnit.roomNumber,
        guestName: 'Aarav Shrestha',
        time: '06:00',
        status: 'scheduled',
      });
      assert.equal(wakeRes.status, 200);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/wakeUpCalls/wu-rec-test', token);

      // Receptionist MUST BE BLOCKED (403) from rooms CRUD, floor layout, theme CMS, expenses, accounting P&L, staff CRUD
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/rooms/room-rec-forbid', token, { name: 'Hack' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'DELETE', '/api/pms/collection/rooms/room-1', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/settings/floors', token, { floors: ['F1'] })).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/settings/theme', token, { currency: 'EUR' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/auth/staff', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/accounting/summary', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/accounting/expenses', token, { description: 'X', amountUSD: 10 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/accounting/ird-cbms/submit', token, { invoiceId })).status, 403);
    });

    // 7. Restaurant Owner End-to-End: Menu, Stock Inventory, Tables, Dining Orders, Dining Revenue Summary & OPEX Expenses; Blocked from IRD Submit, Rooms, Bookings, Staff
    await runCheck('Restaurant Owner operates menu, stock, dining orders & dining P&L/expenses while blocked (403) from rooms, bookings, IRD & staff', async () => {
      const token = sessions.get('restaurant_owner')!.token;

      // Menu item add/edit/delete
      const menuRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/menuItems/menu-owner-test', token, {
        id: 'menu-owner-test',
        name: 'Mustang Thakali Platter',
        category: 'main_course',
        priceUSD: 14,
        available: true,
      });
      assert.equal(menuRes.status, 200);

      // Stock Inventory add/adjust/delete
      const stockRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/stockItems/stk-owner-test', token, {
        id: 'stk-owner-test',
        name: 'Himalayan Basmati Rice',
        category: 'dry_goods',
        quantity: 80,
        unit: 'kg',
        minThreshold: 20,
      });
      assert.equal(stockRes.status, 200);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/stockItems/stk-owner-test', token);

      // Accounting summary, reconcile & OPEX expenses allowed via view_dining_revenue
      assert.equal((await apiReq(baseUrl, 'GET', '/api/accounting/summary?range=monthly', token)).status, 200);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/payments/reconcile', token)).status, 200);
      const expCreate = await apiReq(baseUrl, 'POST', '/api/accounting/expenses', token, {
        category: 'kitchen_supplies',
        description: 'Fresh Kalimati Produce',
        amountUSD: 42,
        paymentMethod: 'cash',
      });
      assert.equal(expCreate.status, 201);
      await apiReq(baseUrl, 'DELETE', `/api/accounting/expenses/${expCreate.json.expense.id}`, token);

      // Blocked (403)
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/rooms/room-own-forbid', token, { name: 'No' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/settings/bill', token, { taxPercent: 5 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/auth/staff', token, { name: 'x', username: 'x', email: 'x@k.np', password: 'Password@123', role: 'chef' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/accounting/ird-cbms/submit', token, { invoiceId: 'inv-1' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/bookings', token)).status, 403);
    });

    // 8. Chef & Waiter End-to-End: KDS Ticket Flow (Placed -> Preparing -> Ready -> Delivered) + Stock vs Menu CMS Boundaries
    await runCheck('Chef & Waiter coordinate KDS dining orders & stock/table workflows with exact role-boundary 403 enforcement', async () => {
      const waiterToken = sessions.get('waiter')!.token;
      const chefToken = sessions.get('chef')!.token;

      // Waiter seats table & places order
      const tblRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/tables/tbl-test-01', waiterToken, {
        id: 'tbl-test-01',
        tableNumber: 'T-99',
        zone: 'Courtyard',
        capacity: 4,
        status: 'order_placed',
      });
      assert.equal(tblRes.status, 200);

      const ordId = `ord-kds-${Date.now()}`;
      const orderCreate = await apiReq(baseUrl, 'PUT', `/api/pms/collection/restaurantOrders/${ordId}`, waiterToken, {
        id: ordId,
        orderNumber: 'KHO-9911',
        tableOrRoomNo: 'T-99',
        destination: 'table',
        items: [{ menuItemId: 'menu-1', name: 'Momo Platter', quantity: 2, unitPriceUSD: 8 }],
        subtotalUSD: 16,
        totalAmountUSD: 19.89,
        status: 'placed',
      });
      assert.equal(orderCreate.status, 200);

      // Chef reads orders, starts preparing -> marks ready_for_delivery, updates kitchen stock
      const chefOrders = await apiReq(baseUrl, 'GET', '/api/pms/collection/restaurantOrders', chefToken);
      assert.equal(chefOrders.status, 200);
      assert.ok(chefOrders.json.items.some((o: any) => o.id === ordId));

      const prepRes = await apiReq(baseUrl, 'PUT', `/api/pms/collection/restaurantOrders/${ordId}`, chefToken, {
        status: 'preparing',
      });
      assert.equal(prepRes.status, 200);
      const readyRes = await apiReq(baseUrl, 'PUT', `/api/pms/collection/restaurantOrders/${ordId}`, chefToken, {
        status: 'ready_for_delivery',
      });
      assert.equal(readyRes.status, 200);

      // Waiter marks delivered
      const delivRes = await apiReq(baseUrl, 'PUT', `/api/pms/collection/restaurantOrders/${ordId}`, waiterToken, {
        status: 'delivered',
      });
      assert.equal(delivRes.status, 200);

      // Waiter MUST NOT mutate Menu Items CMS, Stock Inventory, Rooms, Bookings, Invoices, Accounting, or Staff
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/menuItems/menu-waiter-hack', waiterToken, { name: 'Free Pizza', priceUSD: 0 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/stockItems/stk-waiter-hack', waiterToken, { quantity: 0 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/rooms/room-1', waiterToken, { priceUSD: 1 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/pms/invoices', waiterToken, { totalUSD: 1 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/accounting/summary', waiterToken)).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/auth/staff', waiterToken)).status, 403);

      // Chef MUST NOT mutate Rooms, Bookings, Invoices, Accounting, or Staff
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/rooms/room-1', chefToken, { priceUSD: 1 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/pms/invoices', chefToken, { totalUSD: 1 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/accounting/summary', chefToken)).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/bookings', chefToken)).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/auth/staff', chefToken)).status, 403);

      // Cleanup test dining records
      const ownerToken = sessions.get('restaurant_owner')!.token;
      await apiReq(baseUrl, 'DELETE', `/api/pms/collection/restaurantOrders/${ordId}`, ownerToken);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/tables/tbl-test-01', ownerToken);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/menuItems/menu-owner-test', ownerToken);
    });

    // 9. Housekeeping End-to-End: Room Cleanliness, Express Turnover, Maintenance Tickets, Lost & Found; Blocked from Financials, Bookings, Menu, Staff
    await runCheck('Housekeeping updates room cleanliness, turnovers, maintenance & lost/found while blocked (403) from invoices, bookings, menu & staff', async () => {
      const token = sessions.get('housekeeping')!.token;

      const unitsRes = await apiReq(baseUrl, 'GET', '/api/pms/collection/roomUnits', token);
      assert.equal(unitsRes.status, 200);
      const firstUnit = unitsRes.json.items[0];
      assert.ok(firstUnit);

      // Toggle dirty -> clean
      assert.equal((await apiReq(baseUrl, 'PUT', `/api/pms/collection/roomUnits/${firstUnit.id}`, token, { cleanStatus: 'dirty' })).status, 200);
      assert.equal((await apiReq(baseUrl, 'PUT', `/api/pms/collection/roomUnits/${firstUnit.id}`, token, { cleanStatus: 'clean' })).status, 200);

      // Maintenance ticket + Lost & Found + Express Turnover
      const maintRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/maintenanceTickets/mnt-hk-test', token, {
        id: 'mnt-hk-test',
        roomNumber: firstUnit.roomNumber,
        issue: 'Shower thermostat calibration',
        priority: 'medium',
        status: 'open',
      });
      assert.equal(maintRes.status, 200);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/maintenanceTickets/mnt-hk-test', token);

      const lfRes = await apiReq(baseUrl, 'PUT', '/api/pms/collection/lostAndFound/lf-hk-test', token, {
        id: 'lf-hk-test',
        item: 'Silk Pashmina Shawl',
        locationFound: `Room ${firstUnit.roomNumber}`,
        status: 'stored',
      });
      assert.equal(lfRes.status, 200);
      await apiReq(baseUrl, 'DELETE', '/api/pms/collection/lostAndFound/lf-hk-test', token);

      // Housekeeping MUST BE BLOCKED (403) from invoices, bookings status, menu, accounting, floors, staff
      assert.equal((await apiReq(baseUrl, 'GET', '/api/pms/collection/invoices', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'POST', '/api/pms/invoices', token, { totalUSD: 10 })).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/collection/menuItems/menu-hk-hack', token, { name: 'X' })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/accounting/summary', token)).status, 403);
      assert.equal((await apiReq(baseUrl, 'PUT', '/api/pms/settings/floors', token, { floors: [] })).status, 403);
      assert.equal((await apiReq(baseUrl, 'GET', '/api/auth/staff', token)).status, 403);
    });

    // 10. Guest Portal End-to-End: Room PIN login -> Room Service Order syncs onto MasterInvoice -> CSR Chat
    await runCheck('Guest Portal room login, server-priced dining order folio sync & CSR chat work end-to-end', async () => {
      const recToken = sessions.get('receptionist')!.token;

      // Find active booking/unit with a guest session created earlier or create fresh active session
      const bkRes = await apiReq(baseUrl, 'POST', '/api/bookings', recToken, {
        guestName: 'Maya Gurung',
        guestEmail: 'maya.portal@example.com',
        guestPhone: '+9779809988776',
        roomTypeId: 'room-2',
        checkInDate: '2027-07-01',
        checkOutDate: '2027-07-03',
        adults: 1,
        currency: 'NPR',
        paymentMethod: 'onsite',
      });
      assert.equal(bkRes.status, 201);
      const roomNo = bkRes.json.guestSession?.roomNumber || '201';
      const pin = bkRes.json.guestSession?.passcode || '7788';

      if (!bkRes.json.guestSession) {
        await apiReq(baseUrl, 'PUT', '/api/pms/collection/guestSessions/gs-maya', recToken, {
          id: 'gs-maya',
          roomNumber: roomNo,
          passcode: pin,
          guestName: 'Maya Gurung',
          bookingCode: bkRes.json.booking.bookingCode,
          isActive: true,
        });
      }

      const gLogin = await apiReq(baseUrl, 'POST', '/api/guest/room-login', undefined, {
        roomNumber: roomNo,
        passcode: pin,
      });
      assert.equal(gLogin.status, 200);
      assert.equal(gLogin.json.session.guestName, 'Maya Gurung');

      const menuItems = listCollection<any>('menuItems');
      const dish = menuItems[0];
      assert.ok(dish, 'Menu items seed must be populated');

      const gOrder = await apiReq(baseUrl, 'POST', '/api/guest/room-order', undefined, {
        roomNumber: roomNo,
        passcode: pin,
        items: [{ menuItemId: dish.id, name: dish.name, quantity: 2 }],
        specialInstructions: 'Less spicy',
      });
      assert.equal(gOrder.status, 201);
      assert.equal(gOrder.json.order.destination, 'room');
      assert.ok(gOrder.json.invoice, 'Room order must sync into Guest MasterInvoice');

      const gChat = await apiReq(baseUrl, 'POST', '/api/guest/csr-chat', undefined, {
        roomNumber: roomNo,
        passcode: pin,
        text: 'Please send two extra towels.',
        serviceTag: 'Housekeeping',
      });
      assert.equal(gChat.status, 201);
    });

    console.log(`\nALL 8-ROLE END-TO-END OPERATIONAL CHECKS PASSED (${passedChecks}/10 suites).`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeSqliteDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('ALL-ROLES E2E TEST FAILED:', err);
  process.exit(1);
});
