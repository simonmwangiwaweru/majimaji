import React from 'react';

export const SharedSvgDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: 'absolute', overflow: 'hidden' }} aria-hidden="true">
    <defs>
      <pattern id="hatch-ink-light" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
        <line x1="0" y1="0" x2="0" y2="5" stroke="#1E1E1E" strokeWidth="0.95" strokeOpacity="0.38" />
      </pattern>
      <pattern id="hatch-ink-dense" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">
        <line x1="0" y1="0" x2="0" y2="4" stroke="#1E1E1E" strokeWidth="0.9" strokeOpacity="0.52" />
      </pattern>
      <pattern id="stipple-yellow" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="#F6B800" />
        <circle cx="1.4" cy="1.8" r="0.7" fill="#D59800" opacity="0.55" />
        <circle cx="4.6" cy="4.4" r="0.65" fill="#FFE072" opacity="0.58" />
      </pattern>
      <pattern id="stipple-blue" width="5" height="5" patternUnits="userSpaceOnUse">
        <rect width="5" height="5" fill="#1766B5" />
        <circle cx="1.2" cy="1.4" r="0.6" fill="#0E4A87" opacity="0.55" />
        <circle cx="3.8" cy="3.5" r="0.55" fill="#5295D9" opacity="0.45" />
      </pattern>
    </defs>
  </svg>
);

export const MajimajiWordmark: React.FC = () => (
  <svg className="wordmark-svg" viewBox="0 0 278 62" role="img" aria-label="majimaji">
    <text
      x="2"
      y="45"
      fontFamily="Shrikhand, Georgia, serif"
      fontSize="47"
      fill="#F6B800"
      stroke="#1E1E1E"
      strokeWidth="2"
      strokeLinejoin="round"
      paintOrder="stroke fill"
      transform="translate(3, 3)"
    >
      majimaji
    </text>
    <text x="2" y="45" fontFamily="Shrikhand, Georgia, serif" fontSize="47" fill="#155FA8">
      majimaji
    </text>
  </svg>
);

export const BrandHeader: React.FC<{ onHome: () => void }> = ({ onHome }) => (
  <header className="brand-bar">
    <button type="button" className="title-card" onClick={onHome} aria-label="Majimaji home">
      <MajimajiWordmark />
      <span className="brand-subtitle">water book</span>
    </button>
    <div className="ledger-note">
      Tap Ledger
      <svg viewBox="0 0 96 10" aria-hidden="true">
        <path
          d="M3 6 Q 42 2, 93 5"
          fill="none"
          stroke="#F6B800"
          strokeWidth="4.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  </header>
);

export const WaterRipplesSvg: React.FC<{ color: string }> = ({ color }) => (
  <svg viewBox="0 0 116 74" className="w-[78px] h-[50px] block" aria-hidden="true">
    <ellipse cx="58" cy="40" rx="50" ry="26" fill="none" stroke={color} strokeWidth="2" strokeOpacity="0.38" />
    <ellipse cx="58" cy="40" rx="36" ry="19" fill="none" stroke={color} strokeWidth="2" strokeOpacity="0.68" />
    <ellipse cx="58" cy="40" rx="20" ry="11" fill="none" stroke={color} strokeWidth="2.1" />
    <path
      d="M58 28 C62.5 34.2 65 37.6 65 41.2 A7 7 0 1 1 51 41.2 C51 37.6 53.5 34.2 58 28 Z"
      fill="#1E1E1E"
    />
    <path
      d="M54.8 41.2 C54.8 39 56 36.7 57.3 34.8"
      fill="none"
      stroke="#FFFBF2"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const JerrycansArtSvg: React.FC = () => (
  <svg className="w-[126px] h-auto block shrink-0" viewBox="0 0 176 132" aria-hidden="true">
    <path d="M12 121 Q 54 114, 108 119 T 166 116" fill="none" stroke="#155FA8" strokeWidth="1.6" strokeOpacity="0.65" />
    <g transform="translate(14, 12)">
      <path d="M28 4 C36 16 40 22 40 28 A12 12 0 1 1 16 28 C16 22 20 16 28 4 Z" fill="url(#stipple-blue)" stroke="#1E1E1E" strokeWidth="1.5" />
      <path d="M28 6 C35 17 38 22 38 28 A10 10 0 0 1 28 38 Z" fill="url(#hatch-ink-light)" />
      <path d="M21 27 C21 23 23 19 25.5 14" fill="none" stroke="#FFFBF2" strokeWidth="1.9" strokeLinecap="round" />
    </g>
    <g transform="translate(0, 46)">
      <path d="M16 2 C21 10 24 14 24 18 A8 8 0 1 1 8 18 C8 14 11 10 16 2 Z" fill="url(#stipple-blue)" stroke="#1E1E1E" strokeWidth="1.4" />
      <path d="M12 17 C12 14.5 13 12 14.6 9.5" fill="none" stroke="#FFFBF2" strokeWidth="1.5" strokeLinecap="round" />
    </g>
    <g transform="translate(56, 30) rotate(-8)">
      <path d="M10 14 L38 14 L46 22 L46 72 C46 76 43 79 39 79 L9 79 C5 79 2 76 2 72 L2 22 C2 17 5 14 10 14 Z" fill="url(#stipple-yellow)" stroke="#1E1E1E" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M32 14 L38 14 L46 22 L46 72 C46 76 43 79 39 79 L32 79 Z" fill="url(#hatch-ink-light)" />
      <rect x="8" y="21" width="16" height="6" rx="3" fill="#FFFBF2" stroke="#1E1E1E" strokeWidth="1.4" />
      <rect x="30" y="7" width="11" height="8" rx="1.5" fill="#155FA8" stroke="#1E1E1E" strokeWidth="1.5" />
      <rect x="9" y="34" width="30" height="36" rx="4" fill="none" stroke="#1E1E1E" strokeWidth="1.2" strokeOpacity="0.7" />
      <line x1="12" y1="37" x2="36" y2="67" stroke="#1E1E1E" strokeWidth="1.2" strokeOpacity="0.6" />
      <line x1="36" y1="37" x2="12" y2="67" stroke="#1E1E1E" strokeWidth="1.2" strokeOpacity="0.6" />
    </g>
    <g transform="translate(102, 28) rotate(5)">
      <path d="M10 15 L43 15 L53 24 L53 80 C53 85 49 88 44 88 L10 88 C5 88 2 84 2 79 L2 24 C2 19 5 15 10 15 Z" fill="url(#stipple-yellow)" stroke="#1E1E1E" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M35 15 L43 15 L53 24 L53 80 C53 85 49 88 44 88 L35 88 Z" fill="url(#hatch-ink-dense)" />
      <rect x="9" y="22" width="19" height="7" rx="3.5" fill="#FFFBF2" stroke="#1E1E1E" strokeWidth="1.5" />
      <rect x="34" y="6" width="13" height="10" rx="2" fill="#155FA8" stroke="#1E1E1E" strokeWidth="1.6" />
      <path d="M9 36 L44 36 L44 76 L9 76 Z" fill="none" stroke="#1E1E1E" strokeWidth="1.3" strokeOpacity="0.78" />
      <line x1="13" y1="40" x2="40" y2="72" stroke="#1E1E1E" strokeWidth="1.3" strokeOpacity="0.65" />
      <line x1="40" y1="40" x2="13" y2="72" stroke="#1E1E1E" strokeWidth="1.3" strokeOpacity="0.65" />
    </g>
  </svg>
);
