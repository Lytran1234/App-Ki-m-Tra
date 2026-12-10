interface BrandLogoProps {
  compact?: boolean;
  light?: boolean;
}

export function BrandLogo({ compact = false, light = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width={compact ? 32 : 38}
        height={compact ? 32 : 38}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="40" height="40" rx="10" fill={light ? '#1E3A8A' : '#0F172A'} />
        <path
          d="M20 7L32 13V20.5C32 27.1 26.9 32.3 20 34C13.1 32.3 8 27.1 8 20.5V13L20 7Z"
          stroke="#60A5FA"
          strokeWidth="2"
          fill="#1D4ED8"
          fillOpacity="0.28"
        />
        <path
          d="M14.5 20.2L18.3 24L26 16.2"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex flex-col leading-none">
        <span
          className={`font-display font-extrabold tracking-tight whitespace-nowrap ${
            compact ? 'text-base' : 'text-lg'
          } ${light ? 'text-white' : 'text-slate-900'}`}
        >
          SMART EXAM <span className={light ? 'text-blue-300' : 'text-blue-600'}>PRO</span>
        </span>
      </div>
    </div>
  );
}
