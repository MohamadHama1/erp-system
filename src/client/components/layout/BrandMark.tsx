// The app's mark: three ruled lines, like a ledger. Drawn in the active design's brand colours.
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
      >
        <path d="M7 6h10M7 12h6M7 18h10" />
      </svg>
    </span>
  );
}
