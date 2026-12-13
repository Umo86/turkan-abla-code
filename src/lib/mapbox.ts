/**
 * Mapbox GL JS for the /discover map (r48).
 *
 * The token is a PUBLIC Mapbox token (it starts "pk.") read from
 * NEXT_PUBLIC_MAPBOX_TOKEN. It is baked into the browser bundle, so a secret
 * token ("sk.") is refused here: it must never reach the browser. With no
 * usable token the discover page keeps working without Mapbox.
 *
 * The library is NOT an npm dependency: it loads from Mapbox's own CDN, at a
 * pinned version, only when the map is actually on screen, so the home page
 * and the list view never download it (~1.9 MB unzipped).
 */

export const MAPBOX_GL_VERSION = "3.35.4";
const CDN = `https://api.mapbox.com/mapbox-gl-js/v${MAPBOX_GL_VERSION}`;
export const MAPBOX_SCRIPT_URL = `${CDN}/mapbox-gl.js`;
export const MAPBOX_CSS_URL = `${CDN}/mapbox-gl.css`;
/**
 * Subresource Integrity for the two pinned files (sha384 of v3.35.4, checked
 * 6 Dec 2026). The browser refuses a file that does not match, so a changed
 * or tampered CDN file can never run here. Change these with the version:
 *   curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A
 */
export const MAPBOX_SCRIPT_SRI = "sha384-W0io+5W9yvNvtobF0oo3hazw2FH+6wl3hQYo9oisgjzm3GtfsYvC0ubR1ZfmxX1n";
export const MAPBOX_CSS_SRI = "sha384-VGmZ8wDuI0rTlg6/nTK2nvL/m5SskkpZ/7AoUq/Zk3EnuPEbBkRza0p/Hi6LRw4S";
/** Light, minimal base map that suits the black / white / gold look. */
export const MAPBOX_STYLE = "mapbox://styles/mapbox/light-v11";
/** Central London: the default view when there is nothing to fit. */
export const MAPBOX_DEFAULT_CENTER: [number, number] = [-0.1278, 51.5074];

/** Trimmed, first token only (paste accidents), and only a public "pk." token. */
export function mapboxToken(raw: string | undefined = process.env.NEXT_PUBLIC_MAPBOX_TOKEN): string {
  const token = (raw || "").trim().split(/\s+/)[0] || "";
  return token.startsWith("pk.") ? token : "";
}

// ---- The small part of the Mapbox GL JS API this site uses ---------------
export type LngLat = [number, number];
export interface MapboxMarker {
  setLngLat(lngLat: LngLat): MapboxMarker;
  addTo(map: MapboxMap): MapboxMarker;
  remove(): void;
  getElement(): HTMLElement;
}
export interface MapboxPopup {
  setLngLat(lngLat: LngLat): MapboxPopup;
  setDOMContent(node: Node): MapboxPopup;
  addTo(map: MapboxMap): MapboxPopup;
  remove(): void;
  on(event: "close", listener: () => void): MapboxPopup;
  getElement(): HTMLElement | undefined;
}
export interface MapboxBounds {
  extend(lngLat: LngLat): MapboxBounds;
  contains(lngLat: LngLat): boolean;
}
export interface MapboxMap {
  on(event: string, listener: (event?: unknown) => void): void;
  addControl(control: unknown, position?: string): void;
  fitBounds(bounds: MapboxBounds, options?: Record<string, unknown>): void;
  jumpTo(options: { center: LngLat; zoom?: number }): void;
  easeTo(options: { center: LngLat; zoom?: number; duration?: number }): void;
  getBounds(): MapboxBounds;
  getZoom(): number;
  resize(): void;
  remove(): void;
}
export interface MapboxGl {
  accessToken: string;
  supported?: () => boolean;
  Map: new (options: Record<string, unknown>) => MapboxMap;
  Marker: new (options: Record<string, unknown>) => MapboxMarker;
  Popup: new (options: Record<string, unknown>) => MapboxPopup;
  NavigationControl: new (options: Record<string, unknown>) => unknown;
  LngLatBounds: new (sw?: LngLat, ne?: LngLat) => MapboxBounds;
}

let loading: Promise<MapboxGl> | null = null;

/** Adds the pinned CSS + script once per page; resolves with window.mapboxgl. */
export function loadMapboxGl(): Promise<MapboxGl> {
  const existing = (window as typeof window & { mapboxgl?: MapboxGl }).mapboxgl;
  if (existing) return Promise.resolve(existing);
  if (loading) return loading;
  loading = new Promise<MapboxGl>((resolve, reject) => {
    if (!document.querySelector(`link[href="${MAPBOX_CSS_URL}"]`)) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = MAPBOX_CSS_URL;
      css.integrity = MAPBOX_CSS_SRI;
      css.crossOrigin = "anonymous";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = MAPBOX_SCRIPT_URL;
    script.integrity = MAPBOX_SCRIPT_SRI;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = () => {
      const lib = (window as typeof window & { mapboxgl?: MapboxGl }).mapboxgl;
      if (lib) resolve(lib);
      else reject(new Error("Mapbox GL JS did not load"));
    };
    script.onerror = () => {
      loading = null; // a later visit to the map view can try again
      script.remove();
      reject(new Error("Mapbox GL JS did not load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}
