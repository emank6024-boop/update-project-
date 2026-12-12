import React from 'react';
import { useTheme } from '../context/ThemeContext';

interface WorkspaceAnimatedBackgroundProps {
  reducedMotion?: boolean;
}

const AMBIENT_MOTES = [
  { id: 1, top: '14%', left: '16%', size: 4, delay: '0s', duration: '10s' },
  { id: 2, top: '22%', left: '84%', size: 5, delay: '1.2s', duration: '12s' },
  { id: 3, top: '42%', left: '9%', size: 3.5, delay: '2.1s', duration: '11s' },
  { id: 4, top: '56%', left: '91%', size: 4, delay: '0.6s', duration: '13s' },
  { id: 5, top: '76%', left: '18%', size: 4.5, delay: '1.8s', duration: '10.5s' },
  { id: 6, top: '82%', left: '80%', size: 3.5, delay: '0.9s', duration: '11.5s' },
];

/**
 * Calm GPU-composited workspace backdrop:
 * - Layered emerald, deep navy, and subtle gold radial washes
 * - Pure-transform drifting orbs & geometric lattice lines
 * - Zero ghost watermark text & automatic pause when reduced-motion is enabled
 */
export const WorkspaceAnimatedBackground: React.FC<WorkspaceAnimatedBackgroundProps> = ({
  reducedMotion = false,
}) => {
  const { isDark, accentColor } = useTheme();
  const primaryGlow = accentColor || (isDark ? '#10b981' : '#059669');
  const goldGlow = isDark ? '#fbbf24' : '#d97706';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Base ambient radial gradients */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          background: isDark
            ? `radial-gradient(circle at 18% 18%, color-mix(in srgb, ${primaryGlow} 14%, transparent) 0%, transparent 46%),
               radial-gradient(circle at 84% 24%, rgba(30, 58, 138, 0.22) 0%, transparent 48%),
               radial-gradient(circle at 82% 84%, color-mix(in srgb, ${goldGlow} 9%, transparent) 0%, transparent 45%),
               linear-gradient(145deg, #070d1a 0%, #0b1526 55%, #08101f 100%)`
            : `radial-gradient(circle at 18% 18%, color-mix(in srgb, ${primaryGlow} 10%, transparent) 0%, transparent 45%),
               radial-gradient(circle at 84% 22%, rgba(15, 23, 42, 0.05) 0%, transparent 46%),
               radial-gradient(circle at 82% 84%, color-mix(in srgb, ${goldGlow} 8%, transparent) 0%, transparent 44%),
               linear-gradient(145deg, #f8fafc 0%, #f4f8f6 55%, #f8fafc 100%)`,
        }}
      />

      {/* Soft GPU-composited floating orbs */}
      <div
        className={`absolute -top-28 -left-24 w-[28rem] h-[28rem] rounded-full blur-3xl ${
          reducedMotion ? '' : 'pak-animate-orb-a'
        }`}
        style={{
          background: `radial-gradient(circle, ${primaryGlow} 0%, transparent 72%)`,
          opacity: isDark ? 0.14 : 0.09,
        }}
      />

      <div
        className={`absolute -bottom-32 -right-24 w-[30rem] h-[30rem] rounded-full blur-3xl ${
          reducedMotion ? '' : 'pak-animate-orb-b'
        }`}
        style={{
          background: `radial-gradient(circle, ${goldGlow} 0%, ${primaryGlow} 55%, transparent 74%)`,
          opacity: isDark ? 0.11 : 0.08,
        }}
      />

      {/* Subtle architectural geometric pattern & flowing horizon wave */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className={`absolute inset-0 w-full h-full ${reducedMotion ? '' : 'pak-animate-curve'}`}
      >
        <defs>
          <pattern id="pakWorkspaceGrid" width="96" height="96" patternUnits="userSpaceOnUse">
            <path
              d="M 96 0 L 0 0 0 96"
              fill="none"
              stroke={primaryGlow}
              strokeWidth="0.6"
              strokeOpacity={isDark ? 0.08 : 0.05}
            />
            <circle
              cx="48"
              cy="48"
              r="1.2"
              fill={primaryGlow}
              fillOpacity={isDark ? 0.16 : 0.11}
            />
          </pattern>
          <linearGradient id="pakWaveLineA" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={primaryGlow} stopOpacity="0" />
            <stop offset="35%" stopColor={primaryGlow} stopOpacity={isDark ? 0.28 : 0.18} />
            <stop offset="70%" stopColor={goldGlow} stopOpacity={isDark ? 0.22 : 0.15} />
            <stop offset="100%" stopColor={primaryGlow} stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect width="1440" height="900" fill="url(#pakWorkspaceGrid)" />

        <path
          d="M -60 140 C 320 60, 620 200, 960 120 C 1190 65, 1340 155, 1500 100"
          fill="none"
          stroke="url(#pakWaveLineA)"
          strokeWidth="1.5"
        />
        <path
          d="M -60 770 C 340 690, 660 835, 1020 755 C 1220 710, 1360 795, 1500 740"
          fill="none"
          stroke="url(#pakWaveLineA)"
          strokeWidth="1.3"
        />
      </svg>

      {/* Subtle peripheral ambient motes */}
      {!reducedMotion &&
        AMBIENT_MOTES.map((mote) => (
          <span
            key={mote.id}
            className="absolute rounded-full hidden md:block pak-animate-mote"
            style={{
              top: mote.top,
              left: mote.left,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              backgroundColor: mote.id % 2 === 0 ? goldGlow : primaryGlow,
              animationDelay: mote.delay,
              animationDuration: mote.duration,
            }}
          />
        ))}
    </div>
  );
};
