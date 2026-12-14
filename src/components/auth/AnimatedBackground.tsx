import React from 'react';

interface AnimatedBackgroundProps {
  isDark?: boolean;
}

/**
 * Clean, distraction-free SaaS authentication backdrop.
 * Uses a soft off-white canvas (#F8FAFC) in light mode and deep slate (#080F1D) in dark mode
 * with subtle corner emerald ambient glows and zero distracting map/floating graphics.
 */
export const AnimatedBackground: React.FC<AnimatedBackgroundProps> = ({ isDark = false }) => {
  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 overflow-hidden pointer-events-none select-none z-0 transition-colors duration-300 ${
        isDark ? 'bg-[#080F1D]' : 'bg-[#F8FAFC]'
      }`}
    >
      {/* Subtle top-start emerald corner glow */}
      <div
        className="absolute -top-40 -start-40 w-[30rem] h-[30rem] rounded-full blur-3xl"
        style={{
          background: isDark
            ? 'radial-gradient(circle, rgba(16, 185, 129, 0.14) 0%, rgba(16, 185, 129, 0) 70%)'
            : 'radial-gradient(circle, rgba(16, 185, 129, 0.11) 0%, rgba(16, 185, 129, 0) 70%)',
        }}
      />

      {/* Subtle bottom-end emerald corner glow */}
      <div
        className="absolute -bottom-44 -end-40 w-[32rem] h-[32rem] rounded-full blur-3xl"
        style={{
          background: isDark
            ? 'radial-gradient(circle, rgba(5, 150, 105, 0.12) 0%, rgba(5, 150, 105, 0) 70%)'
            : 'radial-gradient(circle, rgba(5, 150, 105, 0.09) 0%, rgba(5, 150, 105, 0) 70%)',
        }}
      />
    </div>
  );
};
