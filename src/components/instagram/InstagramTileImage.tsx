"use client";

import { useState } from "react";
import InstagramIcon from "@/components/InstagramIcon";

/**
 * The image inside one feed tile. Instagram CDN URLs expire; if one has gone
 * stale before the feed revalidates, the tile falls back to the branded
 * placeholder instead of showing a broken image.
 */
export default function InstagramTileImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span role="img" aria-label={alt} className="flex h-full w-full items-center justify-center bg-black">
        <InstagramIcon className="h-8 w-8 text-accent" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Instagram CDN URLs are short-lived; the optimiser would cache and re-serve them, and remotePatterns would need every regional CDN host.
    <img
      src={src}
      alt={alt}
      width={320}
      height={320}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
    />
  );
}
