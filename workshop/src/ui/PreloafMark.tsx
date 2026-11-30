/** Preloaf/Mark (calendar loaf, brand/default), from site/public/img/preloaf-logo.svg. */
export function PreloafMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={{ flex: 'none' }}>
      <g fill="var(--brand-default)">
        <path fillRule="evenodd" d="M17 10H47C54.2 10 60 15.8 60 23V47C60 54.2 54.2 60 47 60H17C9.8 60 4 54.2 4 47V23C4 15.8 9.8 10 17 10ZM12 42C12 31 21 24 32 24C43 24 52 31 52 42C52 46.5 49 48.5 45 48.5H19C15 48.5 12 46.5 12 42Z" />
        <rect x="18" y="4" width="6" height="12" rx="3" />
        <rect x="40" y="4" width="6" height="12" rx="3" />
        <rect x="21.2" y="31" width="3.6" height="11" rx="1.8" transform="rotate(30 23 36.5)" />
        <rect x="30.2" y="30.5" width="3.6" height="11" rx="1.8" transform="rotate(30 32 36)" />
        <rect x="39.2" y="31" width="3.6" height="11" rx="1.8" transform="rotate(30 41 36.5)" />
      </g>
    </svg>
  );
}
