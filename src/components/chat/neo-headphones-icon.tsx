/**
 * Multicolor Neo Logo Wearing Studio Headphones
 *
 * Blends all 5 Neo Cash logo palette colors from src/assets/:
 *   Purple (#7C3AED), Blue (#2563EB), Emerald (#10B981),
 *   Sunset Orange (#D35400), and Maroon (#9F1239)
 */
export function NeoHeadphonesIcon({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="neo-multi-grad" x1="8" y1="14" x2="56" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C3AED" />
          <stop offset="28%" stopColor="#2563EB" />
          <stop offset="55%" stopColor="#10B981" />
          <stop offset="80%" stopColor="#D35400" />
          <stop offset="100%" stopColor="#9F1239" />
        </linearGradient>
        <linearGradient id="neo-band-grad" x1="10" y1="12" x2="54" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E1B2E" />
          <stop offset="50%" stopColor="#3B2F4A" />
          <stop offset="100%" stopColor="#1E1B2E" />
        </linearGradient>
      </defs>

      {/* Headphone arc */}
      <path
        d="M12 33C12 19.7452 20.9543 10 32 10C43.0457 10 52 19.7452 52 33"
        stroke="url(#neo-band-grad)"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      {/* Headphone inner cushion highlight */}
      <path
        d="M16 29C17.2 19.8 23.8 13.8 32 13.8C40.2 13.8 46.8 19.8 48 29"
        stroke="#7C3AED"
        strokeOpacity="0.45"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Left earcup */}
      <rect x="6.5" y="28" width="8.5" height="16" rx="4.25" fill="#1E1B2E" />
      <rect x="8.5" y="31" width="3.5" height="10" rx="1.75" fill="#2563EB" />

      {/* Right earcup */}
      <rect x="49" y="28" width="8.5" height="16" rx="4.25" fill="#1E1B2E" />
      <rect x="52" y="31" width="3.5" height="10" rx="1.75" fill="#D35400" />

      {/* Neo speech-bubble body */}
      <path
        d="M17 24C17 19.5817 20.5817 16 25 16H39C43.4183 16 47 19.5817 47 24V40C47 44.4183 43.4183 48 39 48H27L20.5 54.5C19.6 55.4 18 54.76 18 53.5V46.7C17.36 44.7 17 42.4 17 40V24Z"
        fill="url(#neo-multi-grad)"
      />

      {/* Crisp Neo wordmark */}
      <text
        x="32"
        y="36.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="Nunito Sans, system-ui, sans-serif"
        fontSize="14"
        fontWeight="900"
        letterSpacing="-0.5"
      >
        Neo
      </text>
    </svg>
  );
}
