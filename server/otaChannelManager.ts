import crypto from 'crypto';
import type {
  Booking,
  HotelThemeConfig,
  OtaPlatformId,
  OperationalAlert,
  Room,
} from '../src/types/hotel';
import { INITIAL_THEME } from '../src/data/seedCatalog.ts';
import {
  getKvSetting,
  getSqliteDb,
  listCollection,
  setKvSetting,
  upsertCollectionItem,
} from './db.ts';
import {
  assertSafeExternalHttpUrl,
  decryptSecretValue,
  encryptSecretValue,
} from './security.ts';
import {
  computeNightsBetween,
  createBookingTransactional,
  getAvailableUnitsForDateRange,
  isValidIsoDate,
  transitionBookingStatus,
} from './bookingEngine.ts';
import { broadcastRealtimeEvent } from './realtime.ts';

export type OtaChannelProvider = 'ical_only' | 'channex' | 'beds24' | 'custom_webhook';

export interface OtaInboundIcalFeed {
  id: string;
  partnerId: OtaPlatformId;
  roomTypeId: string;
  icalUrl: string;
  label?: string;
  lastSyncedAt?: string;
  lastSyncStatus?: 'success' | 'error';
  lastSyncMessage?: string;
}

export interface OtaSyncLogEntry {
  id: string;
  timestamp: string;
  direction: 'outbound_ari' | 'outbound_ical' | 'inbound_ical' | 'inbound_webhook';
  channel: string;
  status: 'success' | 'skipped' | 'error';
  summary: string;
}

export interface StoredOtaChannelConfig {
  provider: OtaChannelProvider;
  apiBaseUrl: string;
  apiKeyEncrypted: string;
  webhookSecretEncrypted: string;
  hotelPropertyId: string;
  autoSyncIcal: boolean;
  partnerPropertyIds: Partial<Record<OtaPlatformId, string>>;
  icalFeeds: OtaInboundIcalFeed[];
  syncLogs: OtaSyncLogEntry[];
  updatedAt: string;
}

export interface RedactedOtaChannelConfig {
  provider: OtaChannelProvider;
  apiBaseUrl: string;
  hotelPropertyId: string;
  autoSyncIcal: boolean;
  hasApiKey: boolean;
  apiKeyMask: string;
  hasWebhookSecret: boolean;
  webhookEndpointTemplate: string;
  partnerPropertyIds: Partial<Record<OtaPlatformId, string>>;
  icalFeeds: OtaInboundIcalFeed[];
  icalExportFeeds: {
    roomId: string;
    roomName: string;
    roomType: string;
    exportUrl: string;
    activeBookingsCount: number;
  }[];
  syncLogs: OtaSyncLogEntry[];
  apiConfigured: boolean;
  webhookConfigured: boolean;
  updatedAt: string;
}

const VALID_PLATFORMS: Set<string> = new Set([
  'booking_com',
  'agoda',
  'expedia',
  'hotels_com',
  'tripadvisor',
  'airbnb',
  'makemytrip',
  'goibibo',
]);

const DEFAULT_STORED_OTA_CONFIG: StoredOtaChannelConfig = {
  provider: 'ical_only',
  apiBaseUrl: '',
  apiKeyEncrypted: '',
  webhookSecretEncrypted: '',
  hotelPropertyId: '',
  autoSyncIcal: true,
  partnerPropertyIds: {
    booking_com: '',
    agoda: '',
    expedia: '',
  },
  icalFeeds: [],
  syncLogs: [],
  updatedAt: new Date(0).toISOString(),
};

function getStoredOtaConfig(): StoredOtaChannelConfig {
  const stored = getKvSetting<Partial<StoredOtaChannelConfig>>(
    'otaChannelConfig',
    DEFAULT_STORED_OTA_CONFIG
  );
  return {
    provider: stored.provider || 'ical_only',
    apiBaseUrl: String(stored.apiBaseUrl || ''),
    apiKeyEncrypted: String(stored.apiKeyEncrypted || ''),
    webhookSecretEncrypted: String(stored.webhookSecretEncrypted || ''),
    hotelPropertyId: String(stored.hotelPropertyId || ''),
    autoSyncIcal: stored.autoSyncIcal !== false,
    partnerPropertyIds: {
      booking_com: stored.partnerPropertyIds?.booking_com ?? (process.env.BOOKING_COM_HOTEL_ID || ''),
      agoda: stored.partnerPropertyIds?.agoda ?? (process.env.AGODA_HOTEL_ID || ''),
      expedia: stored.partnerPropertyIds?.expedia ?? (process.env.EXPEDIA_HOTEL_ID || ''),
      ...stored.partnerPropertyIds,
    },
    icalFeeds: Array.isArray(stored.icalFeeds) ? stored.icalFeeds : [],
    syncLogs: Array.isArray(stored.syncLogs) ? stored.syncLogs : [],
    updatedAt: stored.updatedAt || new Date().toISOString(),
  };
}

function getEffectiveApiKey(cfg: StoredOtaChannelConfig): string {
  const fromDb = cfg.apiKeyEncrypted ? decryptSecretValue(cfg.apiKeyEncrypted) : '';
  return (fromDb || process.env.OTA_CHANNEX_API_KEY || '').trim();
}

function getEffectiveApiBaseUrl(cfg: StoredOtaChannelConfig): string {
  return (cfg.apiBaseUrl || process.env.OTA_CHANNEX_BASE_URL || '').trim();
}

function getEffectiveWebhookSecret(cfg: StoredOtaChannelConfig): string {
  const fromDb = cfg.webhookSecretEncrypted
    ? decryptSecretValue(cfg.webhookSecretEncrypted)
    : '';
  return (fromDb || process.env.OTA_WEBHOOK_SECRET || '').trim();
}

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 6) return '••••••';
  return `••••${secret.slice(-4)}`;
}

function appendSyncLog(entry: Omit<OtaSyncLogEntry, 'id' | 'timestamp'>): OtaSyncLogEntry {
  const cfg = getStoredOtaConfig();
  const fullEntry: OtaSyncLogEntry = {
    id: `ota-log-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  cfg.syncLogs = [fullEntry, ...cfg.syncLogs].slice(0, 50);
  cfg.updatedAt = fullEntry.timestamp;
  setKvSetting('otaChannelConfig', cfg);
  return fullEntry;
}

export function getRedactedOtaConfig(baseOrigin = ''): RedactedOtaChannelConfig {
  const cfg = getStoredOtaConfig();
  const apiKey = getEffectiveApiKey(cfg);
  const apiBaseUrl = getEffectiveApiBaseUrl(cfg);
  const webhookSecret = getEffectiveWebhookSecret(cfg);

  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const rooms = listCollection<Room>('rooms');
  const bookings = listCollection<Booking>('bookings').filter(
    (b) => b.bookingStatus === 'confirmed' || b.bookingStatus === 'checked-in'
  );

  const icalExportFeeds = rooms.map((room) => {
    const activeBookingsCount = bookings.filter(
      (b) => b.roomTypeId === room.id || b.roomType === room.type
    ).length;
    return {
      roomId: room.id,
      roomName: room.name,
      roomType: room.type,
      exportUrl: `${cleanOrigin}/api/ota/ical/${encodeURIComponent(room.id)}.ics`,
      activeBookingsCount,
    };
  });

  return {
    provider: cfg.provider,
    apiBaseUrl,
    hotelPropertyId: cfg.hotelPropertyId,
    autoSyncIcal: cfg.autoSyncIcal,
    hasApiKey: Boolean(apiKey),
    apiKeyMask: maskSecret(apiKey),
    hasWebhookSecret: Boolean(webhookSecret),
    webhookEndpointTemplate: `${cleanOrigin}/api/ota/webhook/{channelId}`,
    partnerPropertyIds: cfg.partnerPropertyIds,
    icalFeeds: cfg.icalFeeds,
    icalExportFeeds,
    syncLogs: cfg.syncLogs,
    apiConfigured: Boolean(apiKey && apiBaseUrl),
    webhookConfigured: Boolean(webhookSecret),
    updatedAt: cfg.updatedAt,
  };
}

export interface SaveOtaConfigInput {
  provider?: OtaChannelProvider;
  apiBaseUrl?: string;
  apiKey?: string;
  webhookSecret?: string;
  hotelPropertyId?: string;
  autoSyncIcal?: boolean;
  partnerPropertyIds?: Partial<Record<OtaPlatformId, string>>;
  icalFeeds?: OtaInboundIcalFeed[];
}

export function saveOtaChannelConfig(
  input: SaveOtaConfigInput,
  actorName: string
): { ok: true; config: RedactedOtaChannelConfig } | { ok: false; error: string } {
  const current = getStoredOtaConfig();

  const nextApiBaseUrl =
    typeof input.apiBaseUrl === 'string' ? input.apiBaseUrl.trim() : current.apiBaseUrl;
  if (nextApiBaseUrl) {
    try {
      assertSafeExternalHttpUrl(nextApiBaseUrl);
    } catch (err) {
      return {
        ok: false,
        error: `API Endpoint rejected: ${err instanceof Error ? err.message : 'Invalid URL'}`,
      };
    }
  }

  let nextFeeds = current.icalFeeds;
  if (Array.isArray(input.icalFeeds)) {
    const validatedFeeds: OtaInboundIcalFeed[] = [];
    for (const feed of input.icalFeeds) {
      const cleanUrl = String(feed.icalUrl || '').trim();
      const partnerId = String(feed.partnerId || '').trim() as OtaPlatformId;
      const roomTypeId = String(feed.roomTypeId || '').trim();
      if (!cleanUrl || !roomTypeId || !VALID_PLATFORMS.has(partnerId)) {
        continue;
      }
      try {
        assertSafeExternalHttpUrl(cleanUrl);
      } catch (err) {
        return {
          ok: false,
          error: `iCal URL for ${partnerId} rejected: ${err instanceof Error ? err.message : 'Invalid URL'}`,
        };
      }
      validatedFeeds.push({
        id: feed.id && feed.id.trim() ? feed.id.trim() : `feed-${crypto.randomUUID().slice(0, 8)}`,
        partnerId,
        roomTypeId,
        icalUrl: cleanUrl,
        label: feed.label ? String(feed.label).trim().slice(0, 80) : undefined,
        lastSyncedAt: feed.lastSyncedAt,
        lastSyncStatus: feed.lastSyncStatus,
        lastSyncMessage: feed.lastSyncMessage,
      });
    }
    nextFeeds = validatedFeeds;
  }

  const nextApiKeyEncrypted =
    typeof input.apiKey === 'string' && input.apiKey.trim()
      ? encryptSecretValue(input.apiKey.trim())
      : current.apiKeyEncrypted;

  const nextWebhookSecretEncrypted =
    typeof input.webhookSecret === 'string' && input.webhookSecret.trim()
      ? encryptSecretValue(input.webhookSecret.trim())
      : current.webhookSecretEncrypted;

  const validProviders: Set<string> = new Set([
    'ical_only',
    'channex',
    'beds24',
    'custom_webhook',
  ]);
  const nextProvider: OtaChannelProvider =
    input.provider && validProviders.has(input.provider) ? input.provider : current.provider;

  const nextConfig: StoredOtaChannelConfig = {
    provider: nextProvider,
    apiBaseUrl: nextApiBaseUrl,
    apiKeyEncrypted: nextApiKeyEncrypted,
    webhookSecretEncrypted: nextWebhookSecretEncrypted,
    hotelPropertyId:
      typeof input.hotelPropertyId === 'string'
        ? input.hotelPropertyId.trim().slice(0, 120)
        : current.hotelPropertyId,
    autoSyncIcal:
      typeof input.autoSyncIcal === 'boolean' ? input.autoSyncIcal : current.autoSyncIcal,
    partnerPropertyIds: {
      ...current.partnerPropertyIds,
      ...(input.partnerPropertyIds || {}),
    },
    icalFeeds: nextFeeds,
    syncLogs: current.syncLogs,
    updatedAt: new Date().toISOString(),
  };

  setKvSetting('otaChannelConfig', nextConfig);
  upsertCollectionItem('auditLogs', `log-${crypto.randomUUID().slice(0, 8)}`, {
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
    actorName,
    actorRole: 'admin',
    action: 'Updated OTA Channel Manager & API Configuration',
    category: 'cms',
    details: `Provider=${nextConfig.provider}; Inbound iCal feeds=${nextConfig.icalFeeds.length}; Endpoint configured=${Boolean(nextConfig.apiBaseUrl)}`,
    ipAddress: 'server',
  });

  return { ok: true, config: getRedactedOtaConfig('') };
}

// ----------------- OUTBOUND RFC 5545 ICAL FEED -----------------
function escapeIcalText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function toIcalDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function toIcalTimestamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function generateRoomIcalFeed(roomIdOrType: string):
  | { ok: true; room: Room; ics: string; eventCount: number }
  | { ok: false; error: string } {
  const rooms = listCollection<Room>('rooms');
  const cleanKey = roomIdOrType.trim().replace(/\.ics$/i, '');
  const room = rooms.find((r) => r.id === cleanKey || r.type === cleanKey || r.slug === cleanKey);
  if (!room) {
    return { ok: false, error: 'Room category not found.' };
  }

  const theme = getKvSetting<HotelThemeConfig>('themeConfig', INITIAL_THEME);
  const hotelName = escapeIcalText(theme.hotelName || 'Kamal Hotel');
  const activeBookings = listCollection<Booking>('bookings').filter(
    (b) =>
      (b.roomTypeId === room.id || b.roomType === room.type) &&
      (b.bookingStatus === 'confirmed' || b.bookingStatus === 'checked-in') &&
      isValidIsoDate(b.checkInDate) &&
      isValidIsoDate(b.checkOutDate)
  );

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kamal Hotel PMS//OTA Channel Manager//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${hotelName} - ${escapeIcalText(room.name)}`,
    'X-WR-TIMEZONE:Asia/Kathmandu',
  ];

  const dtstamp = toIcalTimestamp();
  for (const bk of activeBookings) {
    const channelLabel = bk.bookingSource ? bk.bookingSource.toUpperCase() : 'DIRECT';
    const roomSuffix = bk.assignedRoomNumber ? ` · Unit ${bk.assignedRoomNumber}` : '';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcalText(bk.bookingCode)}@kamalhotel.pms`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;VALUE=DATE:${toIcalDate(bk.checkInDate)}`);
    lines.push(`DTEND;VALUE=DATE:${toIcalDate(bk.checkOutDate)}`);
    lines.push(`SUMMARY:${escapeIcalText(`Reserved (${channelLabel}${roomSuffix})`)}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('TRANSP:OPAQUE');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return {
    ok: true,
    room,
    ics: `${lines.join('\r\n')}\r\n`,
    eventCount: activeBookings.length,
  };
}

// ----------------- INBOUND ICAL PARSER & SYNC ENGINE -----------------
export interface ParsedIcalEvent {
  uid: string;
  summary: string;
  checkInDate: string;
  checkOutDate: string;
}

function parseIcalDateValue(rawVal: string): string | null {
  const cleaned = String(rawVal || '').trim();
  const match = cleaned.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(iso) ? iso : null;
}

export function parseIcalEvents(icsText: string): ParsedIcalEvent[] {
  // Unfold RFC 5545 continuation lines (CRLF + space/tab)
  const unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events: ParsedIcalEvent[] = [];
  let inEvent = false;
  let uid = '';
  let summary = '';
  let dtStart = '';
  let dtEnd = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      dtStart = '';
      dtEnd = '';
      continue;
    }
    if (trimmed === 'END:VEVENT') {
      if (inEvent && dtStart && dtEnd && computeNightsBetween(dtStart, dtEnd) >= 1) {
        events.push({
          uid: uid || `${dtStart}_${dtEnd}`,
          summary: summary || 'OTA Reservation',
          checkInDate: dtStart,
          checkOutDate: dtEnd,
        });
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const rawKey = trimmed.slice(0, colonIdx).toUpperCase();
    const key = rawKey.split(';')[0];
    const value = trimmed.slice(colonIdx + 1).trim();

    if (key === 'UID') uid = value;
    else if (key === 'SUMMARY') summary = value.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
    else if (key === 'DTSTART') dtStart = parseIcalDateValue(value) || '';
    else if (key === 'DTEND') dtEnd = parseIcalDateValue(value) || '';
  }

  return events;
}

export type ExternalFetcher = (url: string, init?: RequestInit) => Promise<Response>;

export async function syncInboundIcalFeeds(
  actorName: string,
  fetcher: ExternalFetcher = fetch
): Promise<{
  ok: boolean;
  feedsProcessed: number;
  importedCount: number;
  skippedCount: number;
  errorCount: number;
  results: Array<{
    feedId: string;
    partnerId: string;
    roomTypeId: string;
    status: 'success' | 'error';
    imported: number;
    skipped: number;
    message: string;
  }>;
}> {
  const cfg = getStoredOtaConfig();
  const todayIso = new Date().toISOString().slice(0, 10);
  const results: Array<{
    feedId: string;
    partnerId: string;
    roomTypeId: string;
    status: 'success' | 'error';
    imported: number;
    skipped: number;
    message: string;
  }> = [];

  let importedTotal = 0;
  let skippedTotal = 0;
  let errorTotal = 0;

  for (const feed of cfg.icalFeeds) {
    let imported = 0;
    let skipped = 0;
    try {
      const safeUrl = assertSafeExternalHttpUrl(feed.icalUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      let resp: Response;
      try {
        resp = await fetcher(safeUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'text/calendar, text/plain' },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const text = await resp.text();
      if (text.length > 2 * 1024 * 1024) {
        throw new Error('Calendar feed exceeds 2MB safety cap.');
      }

      const events = parseIcalEvents(text);
      for (const ev of events) {
        if (ev.checkOutDate <= todayIso) {
          skipped++;
          continue;
        }
        const idempotencyKey = `ota-ical:${feed.partnerId}:${ev.uid}`;
        const created = createBookingTransactional(
          {
            idempotencyKey,
            guestName: ev.summary && !/reserved|not available|blocked/i.test(ev.summary)
              ? ev.summary.slice(0, 60)
              : `${feed.partnerId.replace('_', '.')} Guest`,
            guestEmail: `${feed.partnerId.replace(/[^a-z0-9]/gi, '')}+${crypto
              .createHash('sha1')
              .update(ev.uid)
              .digest('hex')
              .slice(0, 8)}@ota-sync.kamalhotel.local`,
            guestPhone: 'OTA Sync',
            guestCountry: 'International / OTA',
            roomTypeId: feed.roomTypeId,
            checkInDate: ev.checkInDate,
            checkOutDate: ev.checkOutDate,
            adults: 2,
            children: 0,
            currency: 'USD',
            paymentMethod: 'onsite',
            specialRequests: `Imported via iCal (${feed.partnerId}) · UID: ${ev.uid}`,
            bookingSource: `${feed.partnerId}_ical`,
            externalBookingId: ev.uid,
          },
          { initialPaymentStatus: 'pending' }
        );

        if (created.ok && !created.duplicate) {
          imported++;
          broadcastRealtimeEvent('booking:created', { booking: created.booking }, 'staff');
        } else {
          skipped++;
        }
      }

      feed.lastSyncedAt = new Date().toISOString();
      feed.lastSyncStatus = 'success';
      feed.lastSyncMessage = `Imported ${imported}, skipped ${skipped}`;
      importedTotal += imported;
      skippedTotal += skipped;
      results.push({
        feedId: feed.id,
        partnerId: feed.partnerId,
        roomTypeId: feed.roomTypeId,
        status: 'success',
        imported,
        skipped,
        message: feed.lastSyncMessage,
      });
      appendSyncLog({
        direction: 'inbound_ical',
        channel: feed.partnerId,
        status: 'success',
        summary: `${feed.roomTypeId}: +${imported} imported, ${skipped} skipped`,
      });
    } catch (err) {
      errorTotal++;
      const msg = err instanceof Error ? err.message : 'Feed sync failed';
      feed.lastSyncedAt = new Date().toISOString();
      feed.lastSyncStatus = 'error';
      feed.lastSyncMessage = msg;
      results.push({
        feedId: feed.id,
        partnerId: feed.partnerId,
        roomTypeId: feed.roomTypeId,
        status: 'error',
        imported,
        skipped,
        message: msg,
      });
      appendSyncLog({
        direction: 'inbound_ical',
        channel: feed.partnerId,
        status: 'error',
        summary: `${feed.roomTypeId}: ${msg}`,
      });
    }
  }

  // Re-save updated timestamps & messages cleanly
  const latestCfg = getStoredOtaConfig();
  latestCfg.icalFeeds = cfg.icalFeeds;
  latestCfg.updatedAt = new Date().toISOString();
  setKvSetting('otaChannelConfig', latestCfg);

  if (importedTotal > 0) {
    const alert: OperationalAlert = {
      id: `alert-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      title: `OTA iCal Sync: ${importedTotal} New Reservation${importedTotal > 1 ? 's' : ''}`,
      message: `${actorName} synced external calendars: ${importedTotal} imported, ${skippedTotal} skipped.`,
      type: 'booking',
      targetRoles: ['super_admin', 'admin', 'hotel_manager', 'receptionist'],
      isRead: false,
      linkTab: 'bookings',
    };
    upsertCollectionItem('operationalAlerts', alert.id, alert);
    broadcastRealtimeEvent('alert:created', alert, 'staff');
  }

  return {
    ok: errorTotal === 0,
    feedsProcessed: cfg.icalFeeds.length,
    importedCount: importedTotal,
    skippedCount: skippedTotal,
    errorCount: errorTotal,
    results,
  };
}

// ----------------- REAL-TIME ARI AVAILABILITY & RATE PUSH -----------------
export interface RoomAriDaySnapshot {
  date: string;
  availableUnits: number;
  rateUSD: number;
  rateNPR: number;
  rateINR: number;
}

export function computeNext30DaysAriInventory(): Array<{
  roomId: string;
  roomName: string;
  roomType: string;
  days: RoomAriDaySnapshot[];
}> {
  const rooms = listCollection<Room>('rooms');
  const theme = getKvSetting<HotelThemeConfig>('themeConfig', INITIAL_THEME);
  const rates = theme.exchangeRates || { USD: 1, NPR: 135, INR: 84.5 };
  const surge =
    Number(theme.seasonalSurgeMultiplier) > 0 ? Number(theme.seasonalSurgeMultiplier) : 1.0;

  const baseDate = new Date();
  baseDate.setUTCHours(0, 0, 0, 0);

  return rooms.map((room) => {
    const rateUSD = Math.round(room.pricePerNightUSD * surge * 100) / 100;
    const rateNPR = Math.round(rateUSD * (rates.NPR || 135));
    const rateINR = Math.round(rateUSD * (rates.INR || 84.5));
    const days: RoomAriDaySnapshot[] = [];

    for (let offset = 0; offset < 30; offset++) {
      const d = new Date(baseDate);
      d.setUTCDate(baseDate.getUTCDate() + offset);
      const checkIn = d.toISOString().slice(0, 10);
      const next = new Date(d);
      next.setUTCDate(d.getUTCDate() + 1);
      const checkOut = next.toISOString().slice(0, 10);

      const freeUnits = getAvailableUnitsForDateRange(room.type, checkIn, checkOut).length;
      days.push({
        date: checkIn,
        availableUnits: freeUnits,
        rateUSD,
        rateNPR,
        rateINR,
      });
    }

    return {
      roomId: room.id,
      roomName: room.name,
      roomType: room.type,
      days,
    };
  });
}

export async function pushAvailabilityRatesInventory(
  actorName: string,
  fetcher: ExternalFetcher = fetch
): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  ariSnapshot: ReturnType<typeof computeNext30DaysAriInventory>;
}> {
  const cfg = getStoredOtaConfig();
  const ariSnapshot = computeNext30DaysAriInventory();
  const apiBaseUrl = getEffectiveApiBaseUrl(cfg);
  const apiKey = getEffectiveApiKey(cfg);

  if (!apiBaseUrl || !apiKey) {
    appendSyncLog({
      direction: 'outbound_ari',
      channel: cfg.provider,
      status: 'skipped',
      summary:
        '30-day ARI computed locally; partner API endpoint/key not configured yet (public iCal export remains live).',
    });
    return {
      ok: false,
      status: 503,
      code: 'CHANNEL_API_UNCONFIGURED',
      error:
        'Channel Manager / Partner API credentials are not configured yet. Configure Endpoint URL & API Key in CMS or share live .ics calendar feeds directly.',
      ariSnapshot,
    };
  }

  let targetUrl: URL;
  try {
    targetUrl = assertSafeExternalHttpUrl(apiBaseUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid Channel API URL';
    appendSyncLog({
      direction: 'outbound_ari',
      channel: cfg.provider,
      status: 'error',
      summary: msg,
    });
    return { ok: false, status: 400, code: 'INVALID_CHANNEL_URL', error: msg, ariSnapshot };
  }

  const endpoint = `${targetUrl.toString().replace(/\/+$/, '')}/ari`;
  const payload = JSON.stringify({
    provider: cfg.provider,
    hotelPropertyId: cfg.hotelPropertyId,
    partnerPropertyIds: cfg.partnerPropertyIds,
    triggeredBy: actorName,
    generatedAt: new Date().toISOString(),
    inventory: ariSnapshot,
  });

  const webhookSecret = getEffectiveWebhookSecret(cfg);
  const signature = webhookSecret
    ? crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex')
    : undefined;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(signature ? { 'X-OTA-Signature': `sha256=${signature}` } : {}),
      },
      body: payload,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      const msg = `Channel API returned HTTP ${resp.status}${txt ? `: ${txt.slice(0, 120)}` : ''}`;
      appendSyncLog({
        direction: 'outbound_ari',
        channel: cfg.provider,
        status: 'error',
        summary: msg,
      });
      return { ok: false, status: 502, code: 'CHANNEL_UPSTREAM_ERROR', error: msg, ariSnapshot };
    }

    appendSyncLog({
      direction: 'outbound_ari',
      channel: cfg.provider,
      status: 'success',
      summary: `Pushed 30-day availability & rates for ${ariSnapshot.length} room categories`,
    });
    return { ok: true, status: 200, ariSnapshot };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed connecting to Channel API';
    appendSyncLog({
      direction: 'outbound_ari',
      channel: cfg.provider,
      status: 'error',
      summary: msg,
    });
    return { ok: false, status: 502, code: 'CHANNEL_NETWORK_ERROR', error: msg, ariSnapshot };
  } finally {
    clearTimeout(timeout);
  }
}

// ----------------- SIGNED INBOUND WEBHOOK RECEIVER -----------------
function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function handleIncomingOtaWebhook(params: {
  channelId: string;
  rawBody: Buffer | string;
  payload: Record<string, any>;
  signatureHeader?: string;
  secretHeader?: string;
}): {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  duplicate?: boolean;
  booking?: Booking;
} {
  const channelId = String(params.channelId || '').trim().toLowerCase();
  if (!channelId || (!VALID_PLATFORMS.has(channelId) && channelId !== 'channex' && channelId !== 'beds24')) {
    return { ok: false, status: 400, code: 'UNKNOWN_CHANNEL', error: 'Unsupported OTA channel identifier.' };
  }

  const cfg = getStoredOtaConfig();
  const webhookSecret = getEffectiveWebhookSecret(cfg);
  if (!webhookSecret) {
    return {
      ok: false,
      status: 503,
      code: 'WEBHOOK_SECRET_UNCONFIGURED',
      error: 'OTA webhook secret is not configured on the server.',
    };
  }

  const rawBuf = Buffer.isBuffer(params.rawBody)
    ? params.rawBody
    : Buffer.from(String(params.rawBody || ''), 'utf8');
  const expectedSigHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBuf)
    .digest('hex');

  const sigHdr = String(params.signatureHeader || '').trim().replace(/^sha256=/i, '');
  const secHdr = String(params.secretHeader || '').trim();

  const sigValid = Boolean(sigHdr && safeEqualString(sigHdr.toLowerCase(), expectedSigHex.toLowerCase()));
  const tokenValid = Boolean(secHdr && safeEqualString(secHdr, webhookSecret));

  if (!sigValid && !tokenValid) {
    appendSyncLog({
      direction: 'inbound_webhook',
      channel: channelId,
      status: 'error',
      summary: 'Rejected webhook due to invalid signature or secret header.',
    });
    return { ok: false, status: 401, code: 'INVALID_SIGNATURE', error: 'Invalid OTA webhook signature.' };
  }

  const action = String(params.payload?.action || 'new').trim().toLowerCase();
  const externalBookingId = String(
    params.payload?.externalBookingId || params.payload?.reservationId || ''
  ).trim();
  if (!externalBookingId) {
    return { ok: false, status: 400, code: 'MISSING_RESERVATION_ID', error: 'externalBookingId is required.' };
  }

  const db = getSqliteDb();
  const eventKey = `${channelId}:${action}:${externalBookingId}`;
  const existingEvent = db
    .prepare('SELECT event_id FROM webhook_events WHERE gateway = ? AND event_id = ?')
    .get('ota', eventKey) as { event_id: string } | undefined;

  if (action === 'cancel') {
    const allBookings = listCollection<Booking>('bookings');
    const match = allBookings.find(
      (b) => b.externalBookingId === externalBookingId || b.bookingCode === externalBookingId
    );
    if (!match) {
      return { ok: false, status: 404, code: 'BOOKING_NOT_FOUND', error: 'Matching OTA booking not found.' };
    }
    const res = transitionBookingStatus(
      match.id,
      'cancelled',
      `OTA Webhook (${channelId})`
    );
    if (!res.ok) {
      return { ok: false, status: res.status, code: 'TRANSITION_FAILED', error: res.message };
    }
    db.prepare(
      'INSERT OR IGNORE INTO webhook_events (gateway, event_id, signature_valid, payload_json, processed_at) VALUES (?, ?, ?, ?, ?)'
    ).run('ota', eventKey, 1, rawBuf.toString('utf8').slice(0, 4000), new Date().toISOString());

    appendSyncLog({
      direction: 'inbound_webhook',
      channel: channelId,
      status: 'success',
      summary: `Cancelled OTA booking ${externalBookingId} (${match.bookingCode})`,
    });
    return { ok: true, status: 200, booking: res.booking };
  }

  if (existingEvent) {
    const existing = listCollection<Booking>('bookings').find(
      (b) => b.externalBookingId === externalBookingId
    );
    return { ok: true, status: 200, duplicate: true, booking: existing };
  }

  const created = createBookingTransactional(
    {
      idempotencyKey: `ota-wh:${channelId}:${externalBookingId}`,
      guestName: String(params.payload?.guestName || `${channelId} Guest`),
      guestEmail: String(
        params.payload?.guestEmail ||
          `${channelId}.${externalBookingId.replace(/[^a-z0-9]/gi, '')}@ota.kamalhotel.local`
      ),
      guestPhone: String(params.payload?.guestPhone || 'OTA Channel'),
      guestCountry: String(params.payload?.guestCountry || 'International'),
      roomTypeId: String(params.payload?.roomTypeId || 'room-1'),
      checkInDate: String(params.payload?.checkInDate || ''),
      checkOutDate: String(params.payload?.checkOutDate || ''),
      adults: Number(params.payload?.adults || 2),
      children: Number(params.payload?.children || 0),
      currency:
        params.payload?.currency === 'NPR' || params.payload?.currency === 'INR'
          ? params.payload.currency
          : 'USD',
      paymentMethod: params.payload?.paymentStatus === 'paid' ? 'card' : 'onsite',
      specialRequests: params.payload?.notes
        ? String(params.payload.notes)
        : `Booked via ${channelId} (${externalBookingId})`,
      bookingSource: channelId,
      externalBookingId,
    },
    {
      initialPaymentStatus: params.payload?.paymentStatus === 'paid' ? 'paid' : 'pending',
    }
  );

  if (!created.ok) {
    appendSyncLog({
      direction: 'inbound_webhook',
      channel: channelId,
      status: 'error',
      summary: `Webhook create failed for ${externalBookingId}: ${created.message}`,
    });
    return { ok: false, status: created.status, code: created.code, error: created.message };
  }

  db.prepare(
    'INSERT OR IGNORE INTO webhook_events (gateway, event_id, signature_valid, payload_json, processed_at) VALUES (?, ?, ?, ?, ?)'
  ).run('ota', eventKey, 1, rawBuf.toString('utf8').slice(0, 4000), new Date().toISOString());

  appendSyncLog({
    direction: 'inbound_webhook',
    channel: channelId,
    status: 'success',
    summary: `Confirmed OTA booking ${externalBookingId} -> ${created.booking.bookingCode} (Room ${created.booking.assignedRoomNumber})`,
  });

  if (!created.duplicate) {
    broadcastRealtimeEvent('booking:created', { booking: created.booking }, 'staff');
    const alert: OperationalAlert = {
      id: `alert-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      title: `New ${channelId.replace('_', '.').toUpperCase()} Booking`,
      message: `${created.booking.guestName} · ${created.booking.roomName} (Room ${created.booking.assignedRoomNumber})`,
      type: 'booking',
      targetRoles: ['super_admin', 'admin', 'hotel_manager', 'receptionist'],
      isRead: false,
      bookingCode: created.booking.bookingCode,
      roomNumber: created.booking.assignedRoomNumber,
      linkTab: 'bookings',
    };
    upsertCollectionItem('operationalAlerts', alert.id, alert);
    broadcastRealtimeEvent('alert:created', alert, 'staff');
  }

  return { ok: true, status: created.duplicate ? 200 : 201, duplicate: created.duplicate, booking: created.booking };
}
