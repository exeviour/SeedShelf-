export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="48" height="48" rx="11" fill="#0f766e" />
      <path d="M24 31V19" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M24 21c0-5 3.5-8 9-8 0 5-3.5 8-9 8Z" fill="#fbbf24" />
      <path d="M24 25c0-4-3-6.5-8-6.5 0 4.2 3 6.5 8 6.5Z" fill="#a7f3d0" />
      <rect x="10" y="33" width="28" height="4" rx="2" fill="#ffffff" />
    </svg>
  );
}
