import React, { useId } from 'react';

interface PakLingoMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PakLingoMarkProps['size']>, string> = {
  xs: 'w-6 h-6 rounded-lg',
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-9 h-9 sm:w-10 sm:h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
  xl: 'w-14 h-14 rounded-2xl',
};

/**
 * PakLingoMark — Original Geometric Emblem for PakLingo AI
 * Strict Emerald Green, Deep Navy & Crisp White palette.
 * Combines a deep-navy architectural crest, sculpted emerald dialogue arc,
 * acoustic multilingual waveform bars, and a crisp AI star node — legible from 16px to hero scale.
 */
export const PakLingoMark: React.FC<PakLingoMarkProps> = ({
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none overflow-hidden shadow-xs ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full block"
      >
        <defs>
          <linearGradient id={`pl-navy-${uid}`} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#071324" />
            <stop offset="58%" stopColor="#0B2239" />
            <stop offset="100%" stopColor="#064E3B" />
          </linearGradient>

          <linearGradient id={`pl-emerald-${uid}`} x1="10" y1="10" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6EE7B7" />
            <stop offset="50%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>

          <linearGradient id={`pl-rim-${uid}`} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.65" />
          </linearGradient>
        </defs>

        {/* Deep Navy & Emerald Architectural Base */}
        <rect width="48" height="48" rx="12" fill={`url(#pl-navy-${uid})`} />

        {/* Subtle Inner Glow */}
        <circle cx="15" cy="14" r="15" fill="#10B981" fillOpacity="0.14" />
        <circle cx="35" cy="34" r="12" fill="#34D399" fillOpacity="0.12" />

        {/* Crisp Inner Rim */}
        <rect
          x="1.25"
          y="1.25"
          width="45.5"
          height="45.5"
          rx="10.75"
          stroke={`url(#pl-rim-${uid})`}
          strokeWidth="1.25"
        />

        {/* Sculpted Multilingual Dialogue Arc (Emerald Crest) */}
        <path
          d="M24 9.5C15.44 9.5 8.5 16.08 8.5 24.2C8.5 27.95 9.98 31.38 12.42 33.98L10.35 39.25L16.35 37.38C18.67 38.36 21.26 38.9 24 38.9C32.56 38.9 39.5 32.32 39.5 24.2C39.5 22.84 39.3 21.52 38.94 20.28"
          stroke={`url(#pl-emerald-${uid})`}
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Inner Acoustic Voice & Translation Harmonics (Crisp White + Mint) */}
        <rect x="16.2" y="21.5" width="3.1" height="6.4" rx="1.55" fill="#6EE7B7" />
        <rect x="21.2" y="17.2" width="3.2" height="14.6" rx="1.6" fill="#FFFFFF" />
        <rect x="26.3" y="19.6" width="3.1" height="10.2" rx="1.55" fill="#34D399" />
        <rect x="31.3" y="22.4" width="3.0" height="5.0" rx="1.5" fill="#FFFFFF" fillOpacity="0.92" />

        {/* AI Neural North Star Node */}
        <path
          d="M35.5 9.2L36.65 12.35L39.8 13.5L36.65 14.65L35.5 17.8L34.35 14.65L31.2 13.5L34.35 12.35L35.5 9.2Z"
          fill="#FFFFFF"
        />
        <circle cx="35.5" cy="13.5" r="1.15" fill="#10B981" />
      </svg>
    </div>
  );
};

interface PakLingoLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  taglineText?: string;
  className?: string;
}

/**
 * PakLingoLogo — Complete Brand Lockup (Emblem + Wordmark + Optional Tagline)
 */
export const PakLingoLogo: React.FC<PakLingoLogoProps> = ({
  size = 'md',
  showTagline = true,
  taglineText = "AI for Pakistan's Languages",
  className = '',
}) => {
  const titleSizeClass =
    size === 'lg'
      ? 'text-lg sm:text-xl'
      : size === 'sm'
      ? 'text-sm sm:text-base'
      : 'text-base sm:text-lg';

  return (
    <div className={`inline-flex items-center gap-2.5 min-w-0 select-none ${className}`}>
      <PakLingoMark size={size} className="transition-transform duration-200" />
      <div className="flex flex-col justify-center min-w-0 text-start">
        <div className="flex items-center gap-1.5 leading-none">
          <span
            className={`${titleSizeClass} font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap leading-none`}
          >
            PakLingo
          </span>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider bg-[#071324] text-emerald-300 border border-emerald-500/40 shadow-2xs leading-none keep-white">
            AI
          </span>
        </div>
        {showTagline && (
          <span className="hidden sm:block text-[10px] sm:text-[11px] text-[var(--text-muted)] font-medium tracking-tight leading-tight whitespace-nowrap mt-1">
            {taglineText}
          </span>
        )}
      </div>
    </div>
  );
};
