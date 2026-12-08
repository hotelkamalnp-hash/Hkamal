import React from 'react';
import { ExternalLink, Globe, ShieldCheck } from 'lucide-react';
import type { OtaPartnerListing, OtaPlatformId } from '../../types/hotel';
import { DEFAULT_OTA_PARTNERS } from '../../data/seedCatalog';

interface BookingPartnersStripProps {
  headline?: string;
  subtext?: string;
  partners?: OtaPartnerListing[];
}

export function sanitizePublicHttpUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const OtaBrandWordmark: React.FC<{ id: OtaPlatformId; compact?: boolean }> = ({
  id,
  compact = false,
}) => {
  switch (id) {
    case 'booking_com':
      return (
        <div className="flex items-center gap-2" aria-label="Booking.com">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#003B95" />
            <text
              x="7"
              y="20.5"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="800"
              fontSize="17"
            >
              B
            </text>
            <circle cx="20.5" cy="19.5" r="2.2" fill="#009FE3" />
          </svg>
          <span className="font-sans font-extrabold tracking-tight text-[13px] text-[#FAF7F2]">
            Booking<span className="text-[#4EB5F1]">.com</span>
          </span>
        </div>
      );

    case 'agoda':
      return (
        <div className="flex items-center gap-2" aria-label="Agoda">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#201C18" stroke="#3B332B" strokeWidth="1" />
            <circle cx="8" cy="10" r="2.5" fill="#E12D2D" />
            <circle cx="14.5" cy="8.5" r="2.5" fill="#F5A623" />
            <circle cx="20.5" cy="11" r="2.5" fill="#18B87A" />
            <circle cx="17.5" cy="17.5" r="2.5" fill="#2A7DE1" />
            <circle cx="10.5" cy="17.5" r="2.5" fill="#8B5CF6" />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            agoda
          </span>
        </div>
      );

    case 'expedia':
      return (
        <div className="flex items-center gap-2" aria-label="Expedia">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#001959" />
            <path
              d="M6.5 14L14 6.5L21.5 14L14 21.5L6.5 14Z"
              fill="#FFCC00"
            />
            <path d="M11 14L17 9.5L15.2 14L17 18.5L11 14Z" fill="#001959" />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            Expedia
          </span>
        </div>
      );

    case 'hotels_com':
      return (
        <div className="flex items-center gap-2" aria-label="Hotels.com">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#D32F2F" />
            <path
              d="M9 7.5V20.5M19 7.5V20.5M9 14H19"
              stroke="#FFFFFF"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            Hotels<span className="text-[#F87171]">.com</span>
          </span>
        </div>
      );

    case 'airbnb':
      return (
        <div className="flex items-center gap-2" aria-label="Airbnb">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#FF385C" />
            <path
              d="M14 7C12.2 10.6 9.5 14.5 9.5 17.2C9.5 19.6 11.4 21.3 14 21.3C16.6 21.3 18.5 19.6 18.5 17.2C18.5 14.5 15.8 10.6 14 7ZM14 18.6C12.8 18.6 12 17.8 12 16.8C12 15.6 13.1 14 14 12.6C14.9 14 16 15.6 16 16.8C16 17.8 15.2 18.6 14 18.6Z"
              fill="#FFFFFF"
            />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            airbnb
          </span>
        </div>
      );

    case 'tripadvisor':
      return (
        <div className="flex items-center gap-2" aria-label="Tripadvisor">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#00AA6C" />
            <circle cx="10.2" cy="15" r="3.4" fill="#FFFFFF" />
            <circle cx="17.8" cy="15" r="3.4" fill="#FFFFFF" />
            <circle cx="10.2" cy="15" r="1.4" fill="#14110E" />
            <circle cx="17.8" cy="15" r="1.4" fill="#14110E" />
            <path d="M12.5 17.5L14 19.8L15.5 17.5Z" fill="#14110E" />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            Tripadvisor
          </span>
        </div>
      );

    case 'makemytrip':
      return (
        <div className="flex items-center gap-2" aria-label="MakeMyTrip">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#E31837" />
            <path
              d="M6.5 18.5V9.5L10.5 15L14.5 9.5L18.5 15L21.5 10.5V18.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            MakeMyTrip
          </span>
        </div>
      );

    case 'goibibo':
    default:
      return (
        <div className="flex items-center gap-2" aria-label="Goibibo">
          <svg
            viewBox="0 0 28 28"
            className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'}
            aria-hidden="true"
          >
            <rect width="28" height="28" rx="6" fill="#2276E3" />
            <circle cx="11.5" cy="14" r="4.2" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
            <circle cx="18.2" cy="14" r="4.2" fill="none" stroke="#FF6D38" strokeWidth="2.3" />
          </svg>
          <span className="font-sans font-bold tracking-tight text-[13px] text-[#FAF7F2]">
            go<span className="text-[#FF8A5C]">ibibo</span>
          </span>
        </div>
      );
  }
};

export const BookingPartnersStrip: React.FC<BookingPartnersStripProps> = ({
  headline,
  subtext,
  partners,
}) => {
  const list = (partners && partners.length > 0 ? partners : DEFAULT_OTA_PARTNERS).filter(
    (p) => p.enabled !== false
  );

  if (list.length === 0) return null;

  return (
    <div
      data-testid="booking-partners-strip"
      className="py-8 border-b border-[#2A241E]"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#DFBE88]">
            <Globe className="w-3.5 h-3.5 text-[#D4A76A]" />
            <span>
              {headline?.trim() || 'Connected Across Global Booking Channels'}
            </span>
          </div>
          <p className="text-xs text-[#A59C8F] max-w-2xl leading-relaxed">
            {subtext?.trim() ||
              'Kamal Hotel is connected across major international booking websites with live calendar & availability sync — always book direct here for our guaranteed lowest rate.'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D1813] border border-[#342C24] text-[11px] font-semibold text-[#DFBE88] self-start lg:self-center shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>Direct Best Rate Guaranteed Here</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {list.map((partner) => {
          const safeUrl = sanitizePublicHttpUrl(partner.listingUrl);
          const cardContent = (
            <div className="flex flex-col justify-between h-full gap-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <OtaBrandWordmark id={partner.id} />
                {safeUrl && (
                  <ExternalLink className="w-3 h-3 text-[#8E8477] group-hover:text-[#DFBE88] transition-colors shrink-0" />
                )}
              </div>
              <div className="text-[10px] text-[#8E8477] font-medium flex items-center justify-between">
                <span>{partner.badgeText || 'Connected'}</span>
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
              </div>
            </div>
          );

          if (safeUrl) {
            return (
              <a
                key={partner.id}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${partner.name} listing`}
                className="group rounded-lg border border-[#2C251E] bg-[#1A1612] hover:bg-[#221C16] hover:border-[#96682E]/70 px-3 py-2.5 transition-all"
              >
                {cardContent}
              </a>
            );
          }

          return (
            <div
              key={partner.id}
              className="rounded-lg border border-[#2C251E] bg-[#1A1612]/90 px-3 py-2.5"
            >
              {cardContent}
            </div>
          );
        })}
      </div>
    </div>
  );
};
