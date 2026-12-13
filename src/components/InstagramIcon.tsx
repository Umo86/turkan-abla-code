/**
 * Instagram glyph. lucide-react dropped its brand icons, so this is a plain
 * outline in the same 24px grid and stroke style as the lucide set. It inherits
 * colour from `currentColor` and is always decorative: the link around it
 * carries the accessible name.
 */
export default function InstagramIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
