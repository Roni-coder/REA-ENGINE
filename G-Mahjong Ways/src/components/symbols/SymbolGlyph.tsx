import type { SymbolId } from '../../types/game';

interface SymbolGlyphProps {
  symbolId: SymbolId;
}

export function SymbolGlyph({ symbolId }: SymbolGlyphProps) {
  switch (symbolId) {
    case 'SYM-WILD':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <defs>
            <linearGradient id="mw-ingot-gold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff4b8" />
              <stop offset="35%" stopColor="#f0bd3f" />
              <stop offset="75%" stopColor="#b87c14" />
              <stop offset="100%" stopColor="#6e4305" />
            </linearGradient>
            <linearGradient id="mw-ingot-top" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#fff9d6" />
              <stop offset="100%" stopColor="#e2a528" />
            </linearGradient>
          </defs>
          <path
            d="M12 46 Q18 28 40 28 Q62 28 68 46 L62 66 Q40 74 18 66 Z"
            fill="url(#mw-ingot-gold)"
            stroke="#5a3504"
            strokeWidth="2.2"
          />
          <ellipse
            cx="40"
            cy="35"
            rx="16"
            ry="10"
            fill="url(#mw-ingot-top)"
            stroke="#7e500a"
            strokeWidth="1.8"
          />
          <path
            d="M18 46 Q40 56 62 46"
            fill="none"
            stroke="#fff0a8"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
          <rect
            x="16"
            y="72"
            width="48"
            height="16"
            rx="5"
            fill="#8b1414"
            stroke="#f5cb5c"
            strokeWidth="1.5"
          />
          <text
            x="40"
            y="84"
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="900"
            fill="#ffe599"
            letterSpacing="0.8"
          >
            WILD
          </text>
        </svg>
      );

    case 'SYM-SCATTER':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <defs>
            <radialGradient id="mw-scatter-bg" cx="50%" cy="42%" r="60%">
              <stop offset="0%" stopColor="#f53f3f" />
              <stop offset="65%" stopColor="#a60f14" />
              <stop offset="100%" stopColor="#5c0609" />
            </radialGradient>
          </defs>
          <rect
            x="8"
            y="10"
            width="64"
            height="62"
            rx="10"
            fill="url(#mw-scatter-bg)"
            stroke="#f5cf6b"
            strokeWidth="2.4"
          />
          <circle cx="40" cy="41" r="21" fill="none" stroke="#ffd878" strokeWidth="1.5" opacity="0.65" />
          <text
            x="40"
            y="52"
            textAnchor="middle"
            fontSize="34"
            fontWeight="800"
            fill="#ffe596"
            fontFamily="serif"
          >
            胡
          </text>
          <rect
            x="11"
            y="74"
            width="58"
            height="15"
            rx="5"
            fill="#3b0709"
            stroke="#f5cb5c"
            strokeWidth="1.4"
          />
          <text
            x="40"
            y="85"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="800"
            fill="#ffd97d"
            letterSpacing="0.6"
          >
            SCATTER
          </text>
        </svg>
      );

    case 'SYM-R1':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <rect x="10" y="10" width="60" height="76" rx="8" fill="none" stroke="#1b7a4b" strokeWidth="2.2" opacity="0.28" />
          <text
            x="40"
            y="63"
            textAnchor="middle"
            fontSize="46"
            fontWeight="900"
            fill="#147a43"
            fontFamily="serif"
          >
            發
          </text>
        </svg>
      );

    case 'SYM-R2':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <rect x="10" y="10" width="60" height="76" rx="8" fill="none" stroke="#b92323" strokeWidth="2.2" opacity="0.28" />
          <text
            x="40"
            y="63"
            textAnchor="middle"
            fontSize="46"
            fontWeight="900"
            fill="#b81d24"
            fontFamily="serif"
          >
            中
          </text>
        </svg>
      );

    case 'SYM-R3':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <rect x="15" y="16" width="50" height="64" rx="7" fill="none" stroke="#1f5c99" strokeWidth="4" />
          <rect x="23" y="24" width="34" height="48" rx="4" fill="none" stroke="#1f5c99" strokeWidth="2" opacity="0.65" />
          <circle cx="40" cy="48" r="7" fill="#1f5c99" opacity="0.85" />
        </svg>
      );

    case 'SYM-R4':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <text
            x="40"
            y="43"
            textAnchor="middle"
            fontSize="30"
            fontWeight="800"
            fill="#1e4d8c"
            fontFamily="serif"
          >
            八
          </text>
          <text
            x="40"
            y="74"
            textAnchor="middle"
            fontSize="30"
            fontWeight="900"
            fill="#b52024"
            fontFamily="serif"
          >
            萬
          </text>
        </svg>
      );

    case 'SYM-R5':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <g fill="#187a4a">
            <rect x="22" y="16" width="9" height="28" rx="4" />
            <rect x="35.5" y="16" width="9" height="28" rx="4" />
            <rect x="49" y="16" width="9" height="28" rx="4" />
            <rect x="22" y="52" width="9" height="28" rx="4" />
            <rect x="35.5" y="52" width="9" height="28" rx="4" />
            <rect x="49" y="52" width="9" height="28" rx="4" />
          </g>
          <g fill="#d9f5e6" opacity="0.65">
            <circle cx="26.5" cy="30" r="2.2" />
            <circle cx="40" cy="30" r="2.2" />
            <circle cx="53.5" cy="30" r="2.2" />
            <circle cx="26.5" cy="66" r="2.2" />
            <circle cx="40" cy="66" r="2.2" />
            <circle cx="53.5" cy="66" r="2.2" />
          </g>
        </svg>
      );

    case 'SYM-R6':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <g stroke="#1b4d8a" strokeWidth="2.4">
            <circle cx="27" cy="24" r="9.5" fill="#d92b2b" />
            <circle cx="53" cy="24" r="9.5" fill="#187a4a" />
            <circle cx="27" cy="48" r="9.5" fill="#187a4a" />
            <circle cx="53" cy="48" r="9.5" fill="#1b4d8a" />
            <circle cx="27" cy="72" r="9.5" fill="#1b4d8a" />
            <circle cx="53" cy="72" r="9.5" fill="#d92b2b" />
          </g>
          <g fill="#fff8e8">
            <circle cx="27" cy="24" r="3" />
            <circle cx="53" cy="24" r="3" />
            <circle cx="27" cy="48" r="3" />
            <circle cx="53" cy="48" r="3" />
            <circle cx="27" cy="72" r="3" />
            <circle cx="53" cy="72" r="3" />
          </g>
        </svg>
      );

    case 'SYM-R7':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <g fill="#187a4a">
            <rect x="35.5" y="16" width="9" height="30" rx="4.5" />
            <rect x="23" y="50" width="9" height="30" rx="4.5" />
            <rect x="48" y="50" width="9" height="30" rx="4.5" />
          </g>
          <rect x="37" y="29" width="6" height="3.5" rx="1.5" fill="#e2f7ec" />
          <rect x="24.5" y="63" width="6" height="3.5" rx="1.5" fill="#e2f7ec" />
          <rect x="49.5" y="63" width="6" height="3.5" rx="1.5" fill="#e2f7ec" />
        </svg>
      );

    case 'SYM-R8':
      return (
        <svg viewBox="0 0 80 96" className="tile-svg" aria-hidden="true">
          <circle cx="40" cy="30" r="14" fill="#1b4d8a" stroke="#0e2c52" strokeWidth="2.4" />
          <circle cx="40" cy="30" r="6" fill="#d92b2b" stroke="#fff7e2" strokeWidth="1.8" />
          <circle cx="40" cy="66" r="14" fill="#187a4a" stroke="#0d4a2c" strokeWidth="2.4" />
          <circle cx="40" cy="66" r="6" fill="#f0b429" stroke="#fff7e2" strokeWidth="1.8" />
        </svg>
      );
  }
}
