import React from 'react';

const RTL_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR_REGEX = /[A-Za-z]/;

/**
 * Determines base paragraph direction from the first strong directional character
 * (aligned with Unicode Bidirectional Algorithm P2/P3).
 */
export function detectTextDir(text?: string, fallback: 'ltr' | 'rtl' = 'ltr'): 'rtl' | 'ltr' {
  if (!text) return fallback;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (RTL_CHAR_REGEX.test(ch)) return 'rtl';
    if (LTR_CHAR_REGEX.test(ch)) return 'ltr';
  }
  return fallback;
}

/**
 * Bidirectional isolation wrapper for inline English, Roman Urdu, codes, emails,
 * numbers, aspect ratios, or mixed-direction strings embedded inside RTL sentences.
 */
export const Bdi: React.FC<{
  children: React.ReactNode;
  dir?: 'ltr' | 'rtl' | 'auto';
  className?: string;
}> = ({ children, dir = 'ltr', className = '' }) => (
  <bdi dir={dir} className={className}>
    {children}
  </bdi>
);
