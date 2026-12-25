/** A picture with an arrow going in (a screenshot read into the bag or the blessings) or out (the bag copied as a picture). */
export function ShotIcon({ dir }: { dir: 'in' | 'out' }) {
  return (
    <svg className="bag-tool-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="13" height="13" rx="2" />
      <path d="M6 15l3-3 2 2 2-2 2 2" />
      {dir === 'in' ? <path d="M22 3l-6 6M16 5v4h4" /> : <path d="M16 9l6-6M18 3h4v4" />}
    </svg>
  );
}
