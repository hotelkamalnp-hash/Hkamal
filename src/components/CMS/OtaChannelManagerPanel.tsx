import React, { useEffect, useState } from 'react';
import { useHotel } from '../../context/HotelContext';
import { DEFAULT_OTA_PARTNERS } from '../../data/seedCatalog';
import { apiFetch } from '../../utils/apiClient';
import { getThemeClasses } from '../../utils/theme';
import type { OtaPartnerListing, OtaPlatformId } from '../../types/hotel';
import { OtaBrandWordmark, sanitizePublicHttpUrl } from '../Common/BookingPartnersStrip';
import {
  AlertTriangle,
  CalendarSync,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
} from 'lucide-react';

interface InboundFeedDraft {
  id: string;
  partnerId: OtaPlatformId;
  roomTypeId: string;
  icalUrl: string;
  label?: string;
  lastSyncedAt?: string;
  lastSyncStatus?: 'success' | 'error';
  lastSyncMessage?: string;
}

interface ExportFeedInfo {
  roomId: string;
  roomName: string;
  roomType: string;
  exportUrl: string;
  activeBookingsCount: number;
}

interface SyncLogRow {
  id: string;
  timestamp: string;
  direction: string;
  channel: string;
  status: 'success' | 'skipped' | 'error';
  summary: string;
}

interface ServerOtaConfigView {
  provider: 'ical_only' | 'channex' | 'beds24' | 'custom_webhook';
  apiBaseUrl: string;
  hotelPropertyId: string;
  autoSyncIcal: boolean;
  hasApiKey: boolean;
  apiKeyMask: string;
  hasWebhookSecret: boolean;
  webhookEndpointTemplate: string;
  partnerPropertyIds: Partial<Record<OtaPlatformId, string>>;
  icalFeeds: InboundFeedDraft[];
  icalExportFeeds: ExportFeedInfo[];
  syncLogs: SyncLogRow[];
  apiConfigured: boolean;
  webhookConfigured: boolean;
}

export const OtaChannelManagerPanel: React.FC = () => {
  const { themeConfig, updateThemeConfig, rooms, showToast, refreshBootstrapFromServer } = useHotel();
  const themeClasses = getThemeClasses(themeConfig.palette);

  // 1. Public Footer OTA Branding State
  const [showOtaFooterBar, setShowOtaFooterBar] = useState<boolean>(
    themeConfig.showOtaFooterBar !== false
  );
  const [otaHeadline, setOtaHeadline] = useState<string>(
    themeConfig.otaFooterHeadline || 'Connected Across Global Booking Channels'
  );
  const [otaSubtext, setOtaSubtext] = useState<string>(
    themeConfig.otaFooterSubtext ||
      'Kamal Hotel is synced across leading international booking platforms — book direct here for our guaranteed lowest rate.'
  );
  const [partnersDraft, setPartnersDraft] = useState<OtaPartnerListing[]>(() =>
    themeConfig.otaPartners && themeConfig.otaPartners.length > 0
      ? themeConfig.otaPartners
      : DEFAULT_OTA_PARTNERS
  );

  // 2. Server Channel Manager & API State
  const [serverConfig, setServerConfig] = useState<ServerOtaConfigView | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [backendUnavailable, setBackendUnavailable] = useState(false);

  const [provider, setProvider] =
    useState<ServerOtaConfigView['provider']>('ical_only');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [hotelPropertyId, setHotelPropertyId] = useState('');
  const [partnerPropertyIds, setPartnerPropertyIds] = useState<Partial<Record<OtaPlatformId, string>>>({});
  const [autoSyncIcal, setAutoSyncIcal] = useState(true);
  const [icalFeeds, setIcalFeeds] = useState<InboundFeedDraft[]>([]);
  const [showSecrets, setShowSecrets] = useState(false);

  const [savingFooter, setSavingFooter] = useState(false);
  const [savingApi, setSavingApi] = useState(false);
  const [syncingIcal, setSyncingIcal] = useState(false);
  const [pushingAri, setPushingAri] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setShowOtaFooterBar(themeConfig.showOtaFooterBar !== false);
    setOtaHeadline(
      themeConfig.otaFooterHeadline || 'Connected Across Global Booking Channels'
    );
    setOtaSubtext(
      themeConfig.otaFooterSubtext ||
        'Kamal Hotel is synced across leading international booking platforms — book direct here for our guaranteed lowest rate.'
    );
    if (themeConfig.otaPartners && themeConfig.otaPartners.length > 0) {
      setPartnersDraft(themeConfig.otaPartners);
    }
  }, [themeConfig]);

  const loadServerConfig = async () => {
    setLoadingServer(true);
    try {
      const resp = await apiFetch('/api/ota/config');
      if (!resp.ok) {
        setBackendUnavailable(true);
        return;
      }
      const data = await resp.json();
      if (data?.ok && data?.config) {
        const cfg: ServerOtaConfigView = data.config;
        setServerConfig(cfg);
        setBackendUnavailable(false);
        setProvider(cfg.provider || 'ical_only');
        setApiBaseUrl(cfg.apiBaseUrl || '');
        setHotelPropertyId(cfg.hotelPropertyId || '');
        setPartnerPropertyIds(cfg.partnerPropertyIds || {});
        setAutoSyncIcal(cfg.autoSyncIcal !== false);
        setIcalFeeds(Array.isArray(cfg.icalFeeds) ? cfg.icalFeeds : []);
      }
    } catch {
      setBackendUnavailable(true);
    } finally {
      setLoadingServer(false);
    }
  };

  useEffect(() => {
    void loadServerConfig();
  }, []);

  const handleCopy = (id: string, text: string) => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const handlePartnerChange = (
    id: OtaPlatformId,
    patch: Partial<OtaPartnerListing>
  ) => {
    setPartnersDraft((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
    );
  };

  const handleSaveFooterPartners = () => {
    setSavingFooter(true);
    try {
      // Validate URLs before persisting to public footer
      const cleaned = partnersDraft.map((p) => ({
        ...p,
        listingUrl: p.listingUrl?.trim() ? sanitizePublicHttpUrl(p.listingUrl) || '' : '',
      }));
      const invalidPartner = partnersDraft.find(
        (p) => p.listingUrl?.trim() && !sanitizePublicHttpUrl(p.listingUrl)
      );
      if (invalidPartner) {
        showToast(
          'Invalid Partner URL',
          `${invalidPartner.name} listing URL must start with https:// or http://`,
          'error'
        );
        return;
      }
      updateThemeConfig({
        showOtaFooterBar,
        otaFooterHeadline: otaHeadline.trim(),
        otaFooterSubtext: otaSubtext.trim(),
        otaPartners: cleaned,
      });
      setPartnersDraft(cleaned);
      showToast(
        'Booking Partners Updated',
        'Footer brand strip & direct listing links are now live.',
        'success'
      );
    } finally {
      setSavingFooter(false);
    }
  };

  const handleAddInboundFeed = () => {
    const defaultRoom = rooms[0]?.id || 'room-1';
    setIcalFeeds((prev) => [
      ...prev,
      {
        id: `feed-${Date.now().toString(36)}`,
        partnerId: 'booking_com',
        roomTypeId: defaultRoom,
        icalUrl: '',
        label: 'Booking.com Calendar',
      },
    ]);
  };

  const handleUpdateInboundFeed = (
    id: string,
    patch: Partial<InboundFeedDraft>
  ) => {
    setIcalFeeds((prev) =>
      prev.map((f) => (f.id === id ? { ...f, ...patch } : f))
    );
  };

  const handleRemoveInboundFeed = (id: string) => {
    setIcalFeeds((prev) => prev.filter((f) => f.id !== id));
  };

  const handleSaveChannelApiConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingApi(true);
    setActionFeedback(null);
    try {
      const resp = await apiFetch('/api/ota/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          apiBaseUrl: apiBaseUrl.trim(),
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
          ...(webhookSecretInput.trim()
            ? { webhookSecret: webhookSecretInput.trim() }
            : {}),
          hotelPropertyId: hotelPropertyId.trim(),
          autoSyncIcal,
          partnerPropertyIds,
          icalFeeds,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        const msg = data?.error || `Failed saving OTA configuration (HTTP ${resp.status})`;
        setActionFeedback({ ok: false, message: msg });
        showToast('Save Failed', msg, 'error');
        return;
      }
      setServerConfig(data.config);
      setIcalFeeds(data.config.icalFeeds || []);
      setApiKeyInput('');
      setWebhookSecretInput('');
      setActionFeedback({
        ok: true,
        message: 'OTA Channel Manager settings & encrypted keys saved.',
      });
      showToast('OTA API Saved', 'Channel configuration encrypted & saved on server.', 'success');
    } catch {
      setActionFeedback({
        ok: false,
        message: 'Could not reach server API.',
      });
    } finally {
      setSavingApi(false);
    }
  };

  const handleSyncIcalNow = async () => {
    setSyncingIcal(true);
    setActionFeedback(null);
    try {
      const resp = await apiFetch('/api/ota/ical/sync', { method: 'POST' });
      const data = await resp.json().catch(() => ({}));
      const msg =
        data?.feedsProcessed === 0
          ? 'No inbound .ics calendar feeds configured yet. Add a Booking.com / Agoda / Airbnb .ics URL and save first.'
          : `Synced ${data.feedsProcessed} feeds: ${data.importedCount || 0} bookings imported, ${data.skippedCount || 0} skipped, ${data.errorCount || 0} errors.`;
      setActionFeedback({ ok: Boolean(data?.ok), message: msg });
      showToast(data?.ok ? 'iCal Sync Complete' : 'iCal Sync Warning', msg, data?.ok ? 'success' : 'error');
      await loadServerConfig();
      if ((data?.importedCount || 0) > 0) {
        await refreshBootstrapFromServer();
      }
    } catch {
      setActionFeedback({ ok: false, message: 'Failed running iCal calendar sync.' });
    } finally {
      setSyncingIcal(false);
    }
  };

  const handlePushAriNow = async () => {
    setPushingAri(true);
    setActionFeedback(null);
    try {
      const resp = await apiFetch('/api/ota/push-ari', { method: 'POST' });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        const msg = 'Live 30-day availability & rates (ARI) pushed to Channel Manager API.';
        setActionFeedback({ ok: true, message: msg });
        showToast('ARI Push Success', msg, 'success');
      } else {
        const msg =
          data?.error ||
          'Partner API endpoint/key not configured yet — public iCal feeds remain active.';
        setActionFeedback({ ok: false, message: msg });
        showToast('Partner API Not Configured', msg, 'info');
      }
      await loadServerConfig();
    } catch {
      setActionFeedback({ ok: false, message: 'Network error pushing availability & rates.' });
    } finally {
      setPushingAri(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-gradient-to-br from-slate-50 via-stone-50 to-amber-50/40 dark:from-stone-800/80 dark:to-stone-900 border border-stone-200 dark:border-stone-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase text-amber-700 dark:text-amber-400">
            <Globe className="w-3.5 h-3.5" />
            <span>Global OTA Channels &amp; Real-Time Channel Manager</span>
          </div>
          <h4 className="text-base sm:text-lg font-serif font-bold text-stone-900 dark:text-stone-100 mt-0.5">
            Booking.com, Agoda, Expedia, Airbnb &amp; Two-Way API / iCal Connectivity
          </h4>
          <p className="text-xs text-stone-600 dark:text-stone-300 mt-1 max-w-3xl">
            Manage the verified booking platform logos displayed in your public footer, export live RFC 5545 <code className="px-1 py-0.5 rounded bg-stone-200/70 dark:bg-stone-800">.ics</code> availability feeds to OTAs immediately, sync external calendars back into Front Desk, and connect encrypted Channel Manager REST API + Webhooks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 ${
              serverConfig?.apiConfigured
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                serverConfig?.apiConfigured ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {serverConfig?.apiConfigured ? 'REST API Connected' : 'iCal Sync Active · API Optional'}
          </span>
        </div>
      </div>

      {/* SECTION 1: FOOTER BOOKING PARTNER LOGOS & VERIFIED PROPERTY LINKS */}
      <div className="p-5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h5 className="text-sm font-serif font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-amber-600" />
              <span>1. Website Footer Partner Badges &amp; Listing Links</span>
            </h5>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Toggle which global booking platforms appear in your website footer and attach your verified property page URL (must start with <code className="font-mono">https://</code>).
            </p>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={showOtaFooterBar}
              onChange={(e) => setShowOtaFooterBar(e.target.checked)}
              className="w-4 h-4 accent-amber-600"
            />
            <span>Show Partner Strip in Footer</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold mb-1">Footer Strip Headline</label>
            <input
              type="text"
              value={otaHeadline}
              onChange={(e) => setOtaHeadline(e.target.value)}
              className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Footer Strip Subtext</label>
            <input
              type="text"
              value={otaSubtext}
              onChange={(e) => setOtaSubtext(e.target.value)}
              className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {partnersDraft.map((partner) => (
            <div
              key={partner.id}
              className="p-3.5 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="px-2.5 py-1 rounded bg-[#14110E] inline-flex items-center">
                  <OtaBrandWordmark id={partner.id} compact />
                </div>
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={partner.enabled}
                    onChange={(e) =>
                      handlePartnerChange(partner.id, { enabled: e.target.checked })
                    }
                    className="w-3.5 h-3.5 accent-amber-600"
                  />
                  <span>Visible</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 mb-0.5">
                    Hotel Listing URL (optional)
                  </label>
                  <input
                    type="url"
                    value={partner.listingUrl || ''}
                    onChange={(e) =>
                      handlePartnerChange(partner.id, { listingUrl: e.target.value })
                    }
                    placeholder={`https://www.${partner.name.toLowerCase().replace(/[^a-z.]/g, '')}/hotel/np/...`}
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded p-1.5 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-stone-500 mb-0.5">
                    Badge Text
                  </label>
                  <input
                    type="text"
                    value={partner.badgeText || ''}
                    onChange={(e) =>
                      handlePartnerChange(partner.id, { badgeText: e.target.value })
                    }
                    placeholder="Verified Partner"
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded p-1.5 text-[11px]"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-2 border-t border-stone-200 dark:border-stone-700">
          <button
            type="button"
            onClick={handleSaveFooterPartners}
            disabled={savingFooter}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${themeClasses.primary}`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingFooter ? 'Saving...' : 'Save Footer Partners & Links'}</span>
          </button>
        </div>
      </div>

      {/* SECTION 2 & 3: LIVE ICAL TWO-WAY SYNC & PARTNER REST API */}
      {backendUnavailable ? (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-stone-900 dark:text-stone-100">
              Live Channel Manager Server Not Connected
            </div>
            <p className="text-stone-600 dark:text-stone-300 mt-0.5">
              Public footer partner badges work everywhere. Two-way iCal feeds, webhook verification, and encrypted Channel Manager API sync activate automatically when running on your Node PMS backend (<code className="font-mono">/api/ota/*</code>).
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {actionFeedback && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${
                actionFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              {actionFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <span>{actionFeedback.message}</span>
            </div>
          )}

          {/* TWO-WAY ICAL CALENDAR SYNC */}
          <div className="p-5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-serif font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                  <CalendarSync className="w-4 h-4 text-emerald-600" />
                  <span>2. Live Two-Way iCal (.ics) Sync (Ready Immediately — No Approval Needed)</span>
                </h5>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  Copy your hotel’s live <code className="font-mono">.ics</code> export URL into Booking.com Extranet, Agoda YCS, Airbnb, or Expedia to prevent double-bookings, and paste their external <code className="font-mono">.ics</code> URLs below to import OTA bookings automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncIcalNow}
                disabled={syncingIcal || loadingServer}
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingIcal ? 'animate-spin' : ''}`} />
                <span>{syncingIcal ? 'Syncing Calendars...' : 'Sync External iCals Now'}</span>
              </button>
            </div>

            {/* Outbound .ics Export Links */}
            <div className="space-y-2">
              <div className="font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider text-[11px]">
                Outbound Room Availability Feeds (Paste into Booking.com / Agoda / Airbnb)
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {(serverConfig?.icalExportFeeds || []).map((feed) => (
                  <div
                    key={feed.roomId}
                    className="p-3 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {feed.roomName}{' '}
                        <span className="text-[10px] font-normal text-stone-500">
                          ({feed.activeBookingsCount} active blocks)
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-stone-500 truncate mt-0.5">
                        {feed.exportUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(feed.roomId, feed.exportUrl)}
                      className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedId === feed.roomId ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy .ics</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Inbound .ics Import Links */}
            <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-stone-700">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider text-[11px]">
                  Inbound OTA Calendar Import Links ({icalFeeds.length})
                </div>
                <button
                  type="button"
                  onClick={handleAddInboundFeed}
                  className="px-2.5 py-1 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Inbound .ics URL</span>
                </button>
              </div>

              {icalFeeds.length === 0 ? (
                <p className="text-[11px] text-stone-500 italic">
                  No inbound OTA calendar feeds configured yet. Click “Add Inbound .ics URL” to connect your Booking.com, Agoda, or Airbnb export URL.
                </p>
              ) : (
                <div className="space-y-2">
                  {icalFeeds.map((feed) => (
                    <div
                      key={feed.id}
                      className="p-3 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                    >
                      <div className="sm:col-span-3">
                        <select
                          value={feed.partnerId}
                          onChange={(e) =>
                            handleUpdateInboundFeed(feed.id, {
                              partnerId: e.target.value as OtaPlatformId,
                            })
                          }
                          className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded p-1.5 font-semibold"
                        >
                          <option value="booking_com">Booking.com</option>
                          <option value="agoda">Agoda</option>
                          <option value="expedia">Expedia</option>
                          <option value="airbnb">Airbnb</option>
                          <option value="hotels_com">Hotels.com</option>
                          <option value="makemytrip">MakeMyTrip</option>
                          <option value="goibibo">Goibibo</option>
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <select
                          value={feed.roomTypeId}
                          onChange={(e) =>
                            handleUpdateInboundFeed(feed.id, { roomTypeId: e.target.value })
                          }
                          className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded p-1.5"
                        >
                          {rooms.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-5">
                        <input
                          type="url"
                          value={feed.icalUrl}
                          onChange={(e) =>
                            handleUpdateInboundFeed(feed.id, { icalUrl: e.target.value })
                          }
                          placeholder="https://admin.booking.com/hotel/.../ical/..."
                          className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded p-1.5 font-mono text-[11px]"
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveInboundFeed(feed.id)}
                          className="p-1.5 text-stone-400 hover:text-rose-600 cursor-pointer"
                          title="Remove feed"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* CHANNEL MANAGER REST API & WEBHOOK CREDENTIALS */}
          <form
            onSubmit={handleSaveChannelApiConfig}
            className="p-5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-serif font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-blue-600" />
                  <span>3. Channel Manager Partner REST API &amp; Real-Time Webhooks</span>
                </h5>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  Connect Channex, Beds24, or direct Booking.com/Expedia partner APIs for instant rate &amp; inventory pushes plus real-time signed booking webhooks. Secrets are AES-256-GCM encrypted on the server.
                </p>
              </div>
              <button
                type="button"
                onClick={handlePushAriNow}
                disabled={pushingAri || loadingServer}
                className="px-3.5 py-2 rounded-lg bg-stone-900 dark:bg-stone-700 hover:bg-stone-800 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{pushingAri ? 'Pushing ARI...' : 'Push 30-Day Rates & Availability'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Integration Provider</label>
                <select
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as ServerOtaConfigView['provider'])
                  }
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-semibold"
                >
                  <option value="ical_only">Direct iCal Sync Only (Zero Fees)</option>
                  <option value="channex">Channex.io Partner Channel API</option>
                  <option value="beds24">Beds24 REST Channel API</option>
                  <option value="custom_webhook">Custom Direct Partner Endpoint</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Partner API Base URL</label>
                <input
                  type="url"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  placeholder="https://app.channex.io/api/v1"
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Master Hotel Property ID</label>
                <input
                  type="text"
                  value={hotelPropertyId}
                  onChange={(e) => setHotelPropertyId(e.target.value)}
                  placeholder="e.g. chx-prop-98123"
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Booking.com Hotel ID</label>
                <input
                  type="text"
                  value={partnerPropertyIds.booking_com || ''}
                  onChange={(e) =>
                    setPartnerPropertyIds((p) => ({ ...p, booking_com: e.target.value }))
                  }
                  placeholder="e.g. 10948210"
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Agoda Property ID</label>
                <input
                  type="text"
                  value={partnerPropertyIds.agoda || ''}
                  onChange={(e) =>
                    setPartnerPropertyIds((p) => ({ ...p, agoda: e.target.value }))
                  }
                  placeholder="e.g. 4829102"
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Expedia / Hotels.com ID</label>
                <input
                  type="text"
                  value={partnerPropertyIds.expedia || ''}
                  onChange={(e) =>
                    setPartnerPropertyIds((p) => ({ ...p, expedia: e.target.value }))
                  }
                  placeholder="e.g. 8839201"
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1 flex items-center justify-between">
                  <span>API Key / Bearer Token</span>
                  {serverConfig?.hasApiKey && (
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono">
                      Stored ({serverConfig.apiKeyMask})
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      serverConfig?.hasApiKey ? 'Leave blank to keep stored key' : 'Enter Channel API key'
                    }
                    className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 pr-8 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecrets((s) => !s)}
                    className="absolute right-2 top-2 text-stone-400 hover:text-stone-700 cursor-pointer"
                    aria-label={showSecrets ? 'Hide secrets' : 'Show secrets'}
                  >
                    {showSecrets ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1 flex items-center justify-between">
                  <span>Webhook HMAC Signing Secret</span>
                  {serverConfig?.hasWebhookSecret && (
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono">
                      Stored
                    </span>
                  )}
                </label>
                <input
                  type={showSecrets ? 'text' : 'password'}
                  value={webhookSecretInput}
                  onChange={(e) => setWebhookSecretInput(e.target.value)}
                  placeholder={
                    serverConfig?.hasWebhookSecret
                      ? 'Leave blank to keep stored secret'
                      : 'Minimum 24-char random secret'
                  }
                  className="w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Incoming Webhook Receiver URL
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={
                      serverConfig?.webhookEndpointTemplate ||
                      '/api/ota/webhook/{channelId}'
                    }
                    className="w-full bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg p-2 font-mono text-[11px] text-stone-600 dark:text-stone-300"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        'webhook-url',
                        serverConfig?.webhookEndpointTemplate || '/api/ota/webhook/booking_com'
                      )
                    }
                    className="px-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 cursor-pointer shrink-0"
                    title="Copy webhook URL"
                  >
                    {copiedId === 'webhook-url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-200 dark:border-stone-700">
              <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  SSRF-protected URLs · Timing-safe HMAC <code className="font-mono">X-OTA-Signature</code> webhook validation
                </span>
              </div>
              <button
                type="submit"
                disabled={savingApi}
                className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${themeClasses.primary}`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingApi ? 'Saving...' : 'Save Channel API & iCal Feeds'}</span>
              </button>
            </div>
          </form>

          {/* SYNC ACTIVITY LOGS */}
          {serverConfig && serverConfig.syncLogs && serverConfig.syncLogs.length > 0 && (
            <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 space-y-2.5">
              <div className="font-bold text-stone-800 dark:text-stone-200 uppercase tracking-wider text-[11px]">
                Recent OTA Channel Sync Activity ({serverConfig.syncLogs.length})
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
                {serverConfig.syncLogs.slice(0, 12).map((log) => (
                  <div
                    key={log.id}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono uppercase text-[10px] font-bold shrink-0 ${
                          log.status === 'success'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : log.status === 'skipped'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {log.status}
                      </span>
                      <span className="font-mono text-stone-500 shrink-0">{log.channel}</span>
                      <span className="text-stone-800 dark:text-stone-200 truncate">
                        {log.summary}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-stone-400 shrink-0">
                      {log.timestamp.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
