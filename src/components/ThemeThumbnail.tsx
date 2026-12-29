import type { ThemeFamilyId } from "../lib/themes";

interface ThemeThumbnailProps {
  family: ThemeFamilyId;
  dark: boolean;
}

/** Crisp inline SVG mini-UI illustrations so each of the 5 theme families reads unmistakably at a glance. */
export function ThemeThumbnail({ family, dark }: ThemeThumbnailProps) {
  if (family === "primer") {
    const bg = dark ? "#0d1117" : "#f6f8fa";
    const card = dark ? "#161b22" : "#ffffff";
    const bar = dark ? "#010409" : "#ffffff";
    const line = dark ? "#30363d" : "#d0d7de";
    const fg = dark ? "#8b949e" : "#57606a";
    const accent = dark ? "#4493f8" : "#0969da";
    const cta = dark ? "#238636" : "#1f883d";
    return (
      <svg viewBox="0 0 76 50" className="theme-thumb" aria-hidden="true">
        <rect x="0.5" y="0.5" width="75" height="49" rx="4" fill={bg} stroke={line} />
        <rect x="0.5" y="0.5" width="75" height="11" rx="4" fill={bar} stroke={line} />
        <rect x="1" y="7" width="74" height="4.5" fill={bar} />
        <rect x="5" y="4.2" width="12" height="3" rx="1.5" fill={fg} opacity="0.6" />
        <rect x="26" y="4.2" width="12" height="3" rx="1.5" fill={accent} />
        <rect x="25" y="10.2" width="14" height="1.5" fill={accent} />
        <rect x="58" y="3.5" width="13" height="5" rx="2.5" fill={cta} />
        <rect x="5" y="16" width="16" height="29" rx="2" fill={card} stroke={line} />
        <rect x="8" y="20" width="10" height="2.2" rx="1" fill={fg} opacity="0.7" />
        <rect x="8" y="25" width="8" height="2.2" rx="1" fill={accent} opacity="0.9" />
        <rect x="8" y="30" width="10" height="2.2" rx="1" fill={fg} opacity="0.5" />
        <rect x="25" y="16" width="46" height="29" rx="2" fill={card} stroke={line} />
        <rect x="29" y="21" width="22" height="2.6" rx="1" fill={fg} opacity="0.75" />
        <rect x="29" y="26.5" width="34" height="2.2" rx="1" fill={fg} opacity="0.45" />
        <rect x="29" y="31.5" width="28" height="2.2" rx="1" fill={fg} opacity="0.45" />
        <rect x="29" y="37" width="16" height="4.5" rx="2" fill={accent} opacity="0.2" />
        <rect x="31" y="38.5" width="12" height="1.5" rx="0.75" fill={accent} />
      </svg>
    );
  }

  if (family === "spectrum") {
    const canvas = dark ? "#161616" : "#f8f8f8";
    const panel = dark ? "#2c2c2c" : "#e8e8e8";
    const card = dark ? "#383838" : "#ffffff";
    const border = dark ? "#4a4a4a" : "#cacaca";
    const fg = dark ? "#b2b2b2" : "#505050";
    const accent = dark ? "#378ef0" : "#0265dc";
    return (
      <svg viewBox="0 0 76 50" className="theme-thumb" aria-hidden="true">
        <rect x="0.5" y="0.5" width="75" height="49" rx="5" fill={canvas} stroke={border} />
        <rect x="4" y="4" width="68" height="8" rx="3" fill={panel} stroke={border} strokeWidth="0.75" />
        <circle cx="9" cy="8" r="2" fill={accent} />
        <rect x="14" y="6.6" width="16" height="2.8" rx="1.4" fill={fg} opacity="0.55" />
        <rect x="55" y="5.6" width="14" height="4.8" rx="2.4" fill={accent} />
        <rect x="4" y="15" width="11" height="31" rx="3" fill={panel} stroke={border} strokeWidth="0.75" />
        <rect x="6.5" y="18" width="6" height="6" rx="2" fill={accent} opacity="0.25" />
        <rect x="7.5" y="20" width="4" height="2" rx="1" fill={accent} />
        <rect x="7" y="27" width="5" height="4" rx="1.2" fill={fg} opacity="0.45" />
        <rect x="7" y="34" width="5" height="4" rx="1.2" fill={fg} opacity="0.35" />
        <rect x="18" y="15" width="33" height="31" rx="3" fill={card} stroke={border} strokeWidth="0.75" />
        <rect x="22" y="19" width="25" height="12" rx="2" fill={panel} />
        <rect x="22" y="35" width="25" height="2" rx="1" fill={border} />
        <rect x="22" y="35" width="15" height="2" rx="1" fill={accent} />
        <circle cx="37" cy="36" r="2.8" fill={card} stroke={accent} strokeWidth="1.2" />
        <rect x="54" y="15" width="18" height="31" rx="3" fill={panel} stroke={border} strokeWidth="0.75" />
        <rect x="57" y="19" width="12" height="5" rx="2.5" fill={card} stroke={border} strokeWidth="0.7" />
        <rect x="57" y="27" width="12" height="2.2" rx="1" fill={fg} opacity="0.5" />
        <rect x="57" y="32" width="10" height="2.2" rx="1" fill={fg} opacity="0.4" />
        <rect x="57" y="37" width="12" height="5" rx="2.5" fill={card} stroke={accent} strokeWidth="0.8" />
      </svg>
    );
  }

  if (family === "paper") {
    return (
      <svg viewBox="0 0 76 50" className="theme-thumb" aria-hidden="true">
        <rect x="0.5" y="0.5" width="75" height="49" rx="2" fill="#f6f2e7" stroke="#c8bfa9" />
        {/* Hand-drawn notebook card */}
        <path
          d="M6 8 L69 7 Q71 25 70 43 L6 44 Q5 25 6 8 Z"
          fill="#fffdf8"
          stroke="#41403e"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {/* Ruled lines */}
        <line x1="12" y1="16" x2="64" y2="16.4" stroke="#cfc6b4" strokeWidth="0.8" />
        <line x1="12" y1="23" x2="64" y2="22.6" stroke="#cfc6b4" strokeWidth="0.8" />
        <line x1="12" y1="30" x2="64" y2="30.2" stroke="#cfc6b4" strokeWidth="0.8" />
        <line x1="12" y1="37" x2="64" y2="36.8" stroke="#cfc6b4" strokeWidth="0.8" />
        {/* Blue ink highlighter bar + sketchy text */}
        <path d="M13 13 L35 12.5 L34.5 16.5 L12.5 17 Z" fill="#0b74d5" opacity="0.22" />
        <path d="M14 14.8 L32 14.5" stroke="#0b74d5" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M14 21.5 L50 21.2" stroke="#41403e" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M14 28.5 L42 28.8" stroke="#41403e" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
        <path d="M51 35 L62 34.8 L62.3 39.5 L50.7 39.8 Z" fill="#fffdf8" stroke="#41403e" strokeWidth="1.2" />
        <line x1="53.5" y1="37.2" x2="59.5" y2="37.2" stroke="#0b74d5" strokeWidth="1.3" />
      </svg>
    );
  }

  if (family === "win98") {
    return (
      <svg viewBox="0 0 76 50" className="theme-thumb" aria-hidden="true">
        <defs>
          <linearGradient id="win98-tb" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#000080" />
            <stop offset="100%" stopColor="#1084d0" />
          </linearGradient>
        </defs>
        {/* Classic teal desktop backdrop */}
        <rect width="76" height="50" fill="#008080" />
        {/* Outer beveled 98 window */}
        <rect x="6" y="5" width="64" height="40" fill="#c0c0c0" />
        <path d="M6 45 V5 H70" fill="none" stroke="#ffffff" strokeWidth="1.5" />
        <path d="M70 5 V45 H6" fill="none" stroke="#404040" strokeWidth="1.5" />
        <path d="M69 6 V44 H7" fill="none" stroke="#808080" strokeWidth="1" />
        {/* Title bar */}
        <rect x="9" y="8" width="58" height="9" fill="url(#win98-tb)" />
        <rect x="12" y="11" width="22" height="3" fill="#ffffff" />
        {/* _ □ × caption buttons */}
        <rect x="49" y="9.5" width="5.5" height="6" fill="#c0c0c0" stroke="#404040" strokeWidth="0.6" />
        <rect x="55.2" y="9.5" width="5.5" height="6" fill="#c0c0c0" stroke="#404040" strokeWidth="0.6" />
        <rect x="61.4" y="9.5" width="5.5" height="6" fill="#c0c0c0" stroke="#404040" strokeWidth="0.6" />
        <line x1="62.7" y1="10.8" x2="65.6" y2="14.2" stroke="#000000" strokeWidth="0.9" />
        <line x1="65.6" y1="10.8" x2="62.7" y2="14.2" stroke="#000000" strokeWidth="0.9" />
        {/* Sunken white inner pane */}
        <rect x="10" y="20" width="56" height="16" fill="#ffffff" />
        <path d="M10 36 V20 H66" fill="none" stroke="#808080" strokeWidth="1.2" />
        <rect x="13" y="23" width="26" height="2.5" fill="#000080" />
        <rect x="13" y="28" width="42" height="2" fill="#808080" />
        <rect x="13" y="31.5" width="32" height="2" fill="#808080" />
        {/* Beveled gray button */}
        <rect x="49" y="38" width="17" height="5" fill="#c0c0c0" stroke="#404040" strokeWidth="0.8" />
        <path d="M49 43 V38 H66" fill="none" stroke="#ffffff" strokeWidth="0.8" />
      </svg>
    );
  }

  // PSX (PlayStation 1 / FF7 BIOS cobalt-navy window + gold pointer)
  return (
    <svg viewBox="0 0 76 50" className="theme-thumb" aria-hidden="true">
      <defs>
        <linearGradient id="psx-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b42c8" />
          <stop offset="100%" stopColor="#070a48" />
        </linearGradient>
      </defs>
      <rect width="76" height="50" fill="#04051c" />
      <rect x="3" y="3" width="70" height="44" rx="2" fill="url(#psx-bg)" stroke="#e6e9f2" strokeWidth="1.6" />
      <rect x="5" y="5" width="66" height="40" rx="1" fill="none" stroke="#7d90d6" strokeWidth="0.7" />
      {/* Gold classic RPG cursor arrow */}
      <polygon points="10,16 18,19.5 10,23" fill="#f3de4c" stroke="#111338" strokeWidth="0.6" />
      {/* Menu lines */}
      <rect x="21" y="12" width="26" height="2.6" rx="0.5" fill="#ffffff" opacity="0.85" />
      <rect x="21" y="18.2" width="34" height="2.6" rx="0.5" fill="#f3de4c" />
      <rect x="21" y="24.5" width="28" height="2.6" rx="0.5" fill="#ffffff" opacity="0.75" />
      <rect x="21" y="30.8" width="22" height="2.6" rx="0.5" fill="#b4c3f5" opacity="0.65" />
      {/* Subtle bottom HP-like status bar */}
      <rect x="10" y="38.5" width="56" height="2.5" rx="0.5" fill="#0b1557" stroke="#b9c6f2" strokeWidth="0.6" />
      <rect x="11" y="39.2" width="38" height="1.1" fill="#67d9f7" />
    </svg>
  );
}
