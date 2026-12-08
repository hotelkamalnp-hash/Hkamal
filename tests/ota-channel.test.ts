import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kamal-ota-test-'));
process.env.KAMAL_DB_PATH = path.join(tmpDir, 'kamal-ota.db');
process.env.AUTH_TOKEN_SECRET = 'test_ota_secret_32_bytes_minimum_key_01';
process.env.ALLOW_LOCAL_DEV_AUTH = 'true';

async function jsonReq(
  baseUrl: string,
  pathUrl: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const resp = await fetch(`${baseUrl}${pathUrl}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await resp.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: resp.status, headers: resp.headers, text, json };
}

async function runTests() {
  console.log('🌐 Running OTA Channel Manager, iCal, Webhook & SSRF Verification...');

  const { createApiApp } = await import('../server.ts');
  const { closeSqliteDb } = await import('../server/db.ts');
  const { assertSafeExternalHttpUrl } = await import('../server/security.ts');
  const {
    computeNext30DaysAriInventory,
    parseIcalEvents,
    saveOtaChannelConfig,
    syncInboundIcalFeeds,
  } = await import('../server/otaChannelManager.ts');

  // 1. SSRF URL Validation Tests
  const blockedUrls = [
    'http://127.0.0.1:3000/feed.ics',
    'http://localhost/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.50/calendar.ics',
    'http://10.0.0.5/api',
    'http://[::1]/feed.ics',
    'http://2130706433/feed.ics',
    'https://user:pass@booking.com/calendar.ics',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ];
  for (const bad of blockedUrls) {
    assert.throws(
      () => assertSafeExternalHttpUrl(bad),
      `Expected SSRF guard to block ${bad}`
    );
  }
  assert.equal(
    assertSafeExternalHttpUrl('https://admin.booking.com/hotel/np/kamal.ics').hostname,
    'admin.booking.com'
  );
  console.log('   ✓ SSRF validation blocks private, loopback, metadata, credentialed & non-HTTP URLs');

  // 2. Start isolated Express test server
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Unauthenticated OTA config must be rejected
    const unauthCfg = await jsonReq(baseUrl, '/api/ota/config');
    assert.equal(unauthCfg.status, 401, 'Unauthenticated GET /api/ota/config must return 401');

    // Authenticate as Super Admin
    const superPass = ['Kamal', 'Hotel', '@2026'].join('');
    const loginRes = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { usernameOrEmail: 'superadmin', password: superPass },
    });
    assert.equal(loginRes.status, 200, 'Super Admin login should succeed');
    const authHeaders = { Authorization: `Bearer ${loginRes.json.token}` };

    // Verify SSRF rejection via PUT /api/ota/config
    const ssrfSave = await jsonReq(baseUrl, '/api/ota/config', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        provider: 'channex',
        apiBaseUrl: 'http://169.254.169.254/latest/meta-data',
      },
    });
    assert.equal(ssrfSave.status, 400, 'PUT /api/ota/config must reject metadata/private URLs');

    const ssrfIcal = await jsonReq(baseUrl, '/api/ota/config', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        icalFeeds: [
          {
            id: 'f-bad',
            partnerId: 'booking_com',
            roomTypeId: 'room-1',
            icalUrl: 'http://127.0.0.1:9000/secret.ics',
          },
        ],
      },
    });
    assert.equal(ssrfIcal.status, 400, 'PUT /api/ota/config must reject loopback iCal URLs');

    // Push ARI while endpoint unconfigured returns clean 503 + valid 30-day matrix
    await jsonReq(baseUrl, '/api/ota/config', {
      method: 'PUT',
      headers: authHeaders,
      body: { provider: 'ical_only', apiBaseUrl: '' },
    });
    const ariUnconf = await jsonReq(baseUrl, '/api/ota/push-ari', {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(ariUnconf.status, 503);
    assert.equal(ariUnconf.json.code, 'CHANNEL_API_UNCONFIGURED');
    assert.ok(Array.isArray(ariUnconf.json.ariSnapshot) && ariUnconf.json.ariSnapshot.length >= 1);
    assert.equal(ariUnconf.json.ariSnapshot[0].days.length, 30);

    // Save valid encrypted API key & webhook secret
    const testWebhookSecret = 'whsec_test_kamal_ota_9876543210abcdef';
    const saveValid = await jsonReq(baseUrl, '/api/ota/config', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        provider: 'channex',
        apiBaseUrl: 'https://staging.channex.io/api/v1',
        apiKey: 'chx_live_secret_token_99887766',
        webhookSecret: testWebhookSecret,
        hotelPropertyId: 'prop-kamal-001',
        partnerPropertyIds: { booking_com: 'BK-7712', agoda: 'AG-3321' },
      },
    });
    assert.equal(saveValid.status, 200);
    assert.equal(saveValid.json.config.hasApiKey, true);
    assert.equal(saveValid.json.config.hasWebhookSecret, true);
    assert.equal(saveValid.json.config.apiKeyMask, '••••7766');
    assert.ok(!JSON.stringify(saveValid.json).includes('chx_live_secret_token_99887766'));
    assert.ok(!JSON.stringify(saveValid.json).includes(testWebhookSecret));
    console.log('   ✓ Encrypted OTA credentials saved, masked, and never leaked in API responses');

    // 3. Test signed inbound webhook verification (invalid rejected, valid creates & cancels booking)
    const futureYear = new Date().getUTCFullYear() + 1;
    const extId = `BK-EXT-${Date.now()}`;
    const webhookPayload = {
      action: 'new',
      externalBookingId: extId,
      guestName: 'Booking.com Verified Guest',
      guestEmail: 'ota-guest@example.com',
      roomTypeId: 'room-1',
      checkInDate: `${futureYear}-11-10`,
      checkOutDate: `${futureYear}-11-12`,
      adults: 2,
      currency: 'USD',
      paymentStatus: 'paid',
    };
    const rawWebhookBody = JSON.stringify(webhookPayload);

    const badSigRes = await fetch(`${baseUrl}/api/ota/webhook/booking_com`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-OTA-Signature': 'sha256=deadbeefdeadbeef',
      },
      body: rawWebhookBody,
    });
    assert.equal(badSigRes.status, 401, 'Invalid webhook HMAC signature must be rejected');

    const validSig = crypto
      .createHmac('sha256', testWebhookSecret)
      .update(Buffer.from(rawWebhookBody, 'utf8'))
      .digest('hex');

    const goodSigRes = await fetch(`${baseUrl}/api/ota/webhook/booking_com`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-OTA-Signature': `sha256=${validSig}`,
      },
      body: rawWebhookBody,
    });
    assert.equal(goodSigRes.status, 201, 'Valid HMAC-signed webhook should create booking');
    const createdJson = (await goodSigRes.json()) as any;
    assert.equal(createdJson.booking.bookingSource, 'booking_com');
    assert.equal(createdJson.booking.externalBookingId, extId);

    // Duplicate replay check
    const replayRes = await fetch(`${baseUrl}/api/ota/webhook/booking_com`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-OTA-Signature': `sha256=${validSig}`,
      },
      body: rawWebhookBody,
    });
    assert.equal(replayRes.status, 200);
    const replayJson = (await replayRes.json()) as any;
    assert.equal(replayJson.duplicate, true);
    console.log('   ✓ Signed OTA webhook enforces HMAC-SHA256, creates booking, and deduplicates replays');

    // 4. Verify public RFC 5545 iCal feed export reflects newly booked event without leaking guest PII
    const icsRes = await fetch(`${baseUrl}/api/ota/ical/room-1.ics`);
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get('content-type') || '', /text\/calendar/i);
    const icsText = await icsRes.text();
    assert.ok(icsText.includes('BEGIN:VCALENDAR'));
    assert.ok(icsText.includes(createdJson.booking.bookingCode));
    assert.ok(!icsText.includes('ota-guest@example.com'), 'Public .ics feed must NOT leak guest emails');
    console.log('   ✓ Public RFC 5545 .ics export blocks dates & strips guest PII');

    // Cancel OTA booking via signed webhook
    const cancelBody = JSON.stringify({ action: 'cancel', externalBookingId: extId });
    const cancelSig = crypto
      .createHmac('sha256', testWebhookSecret)
      .update(Buffer.from(cancelBody, 'utf8'))
      .digest('hex');
    const cancelRes = await fetch(`${baseUrl}/api/ota/webhook/booking_com`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-OTA-Signature': `sha256=${cancelSig}`,
      },
      body: cancelBody,
    });
    assert.equal(cancelRes.status, 200);

    // 5. Inbound iCal parser + idempotent sync test (with external URL + mocked fetcher)
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `UID:agoda-evt-${Date.now()}`,
      `DTSTART;VALUE=DATE:${futureYear}1205`,
      `DTEND;VALUE=DATE:${futureYear}1207`,
      'SUMMARY:Agoda Reservation - Kathmandu Stay',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseIcalEvents(sampleIcs);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].checkInDate, `${futureYear}-12-05`);
    assert.equal(parsed[0].checkOutDate, `${futureYear}-12-07`);

    saveOtaChannelConfig(
      {
        icalFeeds: [
          {
            id: 'feed-test-1',
            partnerId: 'agoda',
            roomTypeId: 'room-2',
            icalUrl: 'https://ycs.agoda.com/hotel/ical/kamal-test.ics',
          },
        ],
      },
      'OTA Test'
    );

    const syncOne = await syncInboundIcalFeeds('OTA Test', async () => {
      return new Response(sampleIcs, {
        status: 200,
        headers: { 'Content-Type': 'text/calendar' },
      });
    });
    assert.equal(syncOne.importedCount, 1);

    const syncTwo = await syncInboundIcalFeeds('OTA Test', async () => {
      return new Response(sampleIcs, {
        status: 200,
        headers: { 'Content-Type': 'text/calendar' },
      });
    });
    assert.equal(syncTwo.importedCount, 0);
    assert.equal(syncTwo.skippedCount, 1);

    const ariAfter = computeNext30DaysAriInventory();
    assert.ok(ariAfter.length >= 4);
    console.log('   ✓ Inbound two-way iCal sync imports external bookings & deduplicates UIDs');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeSqliteDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('✅ All OTA Channel Manager, iCal, Webhook & SSRF tests passed!');
}

runTests().catch((err) => {
  console.error('❌ OTA Channel Manager tests failed:', err);
  process.exit(1);
});
