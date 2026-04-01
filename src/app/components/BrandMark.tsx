import { CLIENT_BRAND } from "../brand";

interface BrandMarkProps {
  compact?: boolean;
  initials?: string;
  logoAlt?: string;
  logoSrc?: string;
  subtitle?: string;
  title?: string;
}

export function BrandMark({
  compact = false,
  initials,
  logoAlt,
  logoSrc,
  subtitle,
  title,
}: BrandMarkProps) {
  const contentSubtitle = subtitle ?? CLIENT_BRAND.platformLabel;
  const contentTitle = title ?? CLIENT_BRAND.clientName;
  const contentInitials = initials ?? CLIENT_BRAND.logoInitials;
  const contentLogoAlt = logoAlt ?? CLIENT_BRAND.logoAlt;
  const contentLogoSrc = logoSrc ?? CLIENT_BRAND.logoSrc;

  return (
    <div className={`flex items-center ${compact ? "gap-3" : "gap-4"}`}>
      {contentLogoSrc ? (
        <img
          src={contentLogoSrc}
          alt={contentLogoAlt}
          className={compact ? "h-10 w-10 rounded-2xl object-cover" : "h-14 w-14 rounded-[22px] object-cover"}
        />
      ) : (
        <div
          className={`flex items-center justify-center rounded-[22px] bg-[linear-gradient(135deg,#10324c_0%,#18a0a7_52%,#f5b546_100%)] text-white shadow-[0_18px_40px_rgba(0,0,0,0.22)] ${
            compact ? "h-10 w-10 text-sm font-bold" : "h-14 w-14 text-base font-bold"
          }`}
        >
          {contentInitials}
        </div>
      )}

      <div>
        <div className={`${compact ? "text-sm" : "text-lg"} font-semibold text-white`}>
          {contentTitle}
        </div>
        <div
          className={`${
            compact ? "text-[10px]" : "text-[11px]"
          } uppercase tracking-[0.24em] text-[#b6d8df]`}
        >
          {contentSubtitle}
        </div>
      </div>
    </div>
  );
}
