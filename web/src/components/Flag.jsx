// Country flags as small SVGs (emoji flags do not show on Windows). bn = Bangladesh, en = United Kingdom.
export default function Flag({ code, size = 18 }) {
  const w = Math.round(size * 1.5);
  return code === 'bn' ? (
    <svg className="flag" width={w} height={size} viewBox="0 0 30 20" role="img" aria-label="Bangladesh">
      <rect width="30" height="20" fill="#006a4e" />
      <circle cx="13.5" cy="10" r="6" fill="#f42a41" />
    </svg>
  ) : (
    <svg className="flag" width={w} height={size} viewBox="0 0 60 40" role="img" aria-label="United Kingdom">
      <clipPath id="uk-c"><rect width="60" height="40" /></clipPath>
      <g clipPath="url(#uk-c)">
        <rect width="60" height="40" fill="#012169" />
        <path d="M0 0L60 40M60 0L0 40" stroke="#fff" strokeWidth="8" />
        <path d="M0 0L60 40M60 0L0 40" stroke="#c8102e" strokeWidth="3" />
        <path d="M30 0V40M0 20H60" stroke="#fff" strokeWidth="13" />
        <path d="M30 0V40M0 20H60" stroke="#c8102e" strokeWidth="8" />
      </g>
    </svg>
  );
}
