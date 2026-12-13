/**
 * r34: what a dashboard tab shows while its code (loaded on demand with
 * next/dynamic) arrives. Tall enough to cover the fold, so the tab's own
 * content replaces it in place instead of pushing anything around.
 */
export default function TabSkeleton({ className = "min-h-[60vh]" }: { className?: string }) {
  return <div aria-hidden="true" className={`w-full animate-pulse rounded-2xl border border-gray-100 bg-white shadow-sm ${className}`} />;
}
