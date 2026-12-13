import type { ReactNode } from "react";
import Monogram from "@/components/Monogram";
import { avatarSrc, isLogoAvatar } from "@/lib/avatars";

/**
 * r44: a person's stored picture as a circle, the one way every list draws it
 * (customer dashboard, salon customer card, booking lists, the team on the
 * business page).
 *
 * - Nothing chosen ("", null, "default_t") -> the initials Monogram.
 * - The logo preset -> the gold T centred on a black disc, never cropped.
 * - Man / Woman presets (and the legacy values that now mean them), an
 *   uploaded photo or an older URL -> object-cover in the circle.
 *
 * A plain <img>: presets are small static files and photos are data: URLs or
 * hosts the image optimizer cannot fetch, so next/image would add nothing.
 */
export default function PersonAvatar({
  value,
  name,
  size = 40,
  alt = "",
  icon,
  className = "",
}: {
  value: unknown;
  /** For the initials when there is no picture. */
  name: string;
  /** Diameter in CSS pixels. */
  size?: number;
  /** "" when the name is already next to it (decorative). */
  alt?: string;
  /** Drawn instead of the initials when there is no picture. */
  icon?: ReactNode;
  className?: string;
}) {
  const src = avatarSrc(value);
  if (!src) {
    return alt ? (
      <span role="img" aria-label={alt} className={`inline-flex shrink-0 ${className}`}>
        <Monogram name={name} size={size} icon={icon} />
      </span>
    ) : (
      <Monogram name={name} size={size} icon={icon} className={className} />
    );
  }
  const logo = isLogoAvatar(value);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static presets and data: URLs, see above
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      data-avatar={logo ? "logo" : "photo"}
      style={{ width: size, height: size }}
      className={`block shrink-0 rounded-full bg-black ${logo ? "object-contain" : "object-cover"} ${className}`}
    />
  );
}
