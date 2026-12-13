"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GoogleMap, InfoWindow, Marker, useJsApiLoader } from "@react-google-maps/api";
import { MapPin } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import type { HomeT } from "@/lib/i18n/messages/home";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import {
  loadMapboxGl,
  mapboxToken,
  MAPBOX_DEFAULT_CENTER,
  MAPBOX_STYLE,
  type LngLat,
  type MapboxGl,
  type MapboxMap,
  type MapboxMarker,
  type MapboxPopup,
} from "@/lib/mapbox";

type MapBusiness = {
  id: string;
  name: string;
  primaryCategory: string;
  otherCategory?: string;
  borough: string;
  postcode: string;
  lat: number;
  lng: number;
  /** The business page, for the popup link. */
  href: string;
};

const libraries: "places"[] = ["places"];
const fallbackCenter = { lat: 51.5074, lng: -0.1278 };
const categoryPalette = ["#D4A928", "#D95D39", "#4F7CAC", "#2F855A", "#0a0a0a", "#525252", "#0F766E", "#B45309"];

// Custom SVG path shapes (in the ~[-10,10] coordinate space Google Maps custom
// marker paths expect) so categories are distinguishable by pin shape, not
// just colour - useful for colour-blind users and dense clusters of pins.
const categoryShapes = [
  { path: "M -9,-5 L 0,-10 L 9,-5 L 9,5 L 0,10 L -9,5 Z", scale: 1.1 }, // hexagon
  { path: "M -8,-8 L 8,-8 L 8,8 L -8,8 Z", scale: 1 }, // square
  { path: "M 0,-10 L 10,0 L 0,10 L -10,0 Z", scale: 1.1 }, // diamond
  { path: "M 0,-10 L 10,8 L -10,8 Z", scale: 1.1 }, // triangle
  { path: "M 0,-10 L 6,-3 L 10,7 L 0,2 L -10,7 L -6,-3 Z", scale: 1 }, // 5-point star
  { path: "google.maps.SymbolPath.CIRCLE", scale: 1 }, // circle (uses SymbolPath directly, see categoryShape())
];

function hashString(value: string, seed: number) {
  let hash = seed;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  return Math.abs(hash);
}

function categoryColor(category: string) {
  return categoryPalette[hashString(category, 0) % categoryPalette.length];
}

function categoryShape(category: string) {
  const index = hashString(category, 17) % categoryShapes.length;
  return categoryShapes[index];
}

/**
 * The colour and the shape are keyed off the STORED English category, so the
 * legend keeps its identity across languages; only the label is translated.
 * Same helper the discover listing cards use, so the two can never disagree.
 */
function categoryLabel(t: HomeT, value: string) {
  const key = categoryLabelKey(value);
  return key ? t(key) : value;
}

/**
 * What the map area shows while the map is loading, or when it cannot load at
 * all (no token, blocked, offline), or when no result has a map location. A
 * faint street-grid pattern with a pin and a plain sentence - never a blank
 * grey box, and never a third-party search that shows other salons.
 */
function MapPlaceholder({ state }: { state: "loading" | "unavailable" | "noPins" }) {
  const t = useT(homeMessages);
  const message = state === "loading" ? t("discover.map.loading") : state === "noPins" ? t("discover.map.noPins") : t("discover.map.unavailable");
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#f1f1f1] p-8 text-center"
      style={{
        backgroundImage:
          "linear-gradient(rgba(10,10,10,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(10,10,10,0.05) 1px, transparent 1px)",
        backgroundSize: "44px 44px",
      }}
      role="status"
    >
      <span className={`flex h-14 w-14 items-center justify-center rounded-full bg-black text-accent ${state === "loading" ? "animate-pulse motion-reduce:animate-none" : ""}`}>
        <MapPin size={24} aria-hidden="true" />
      </span>
      <p className="max-w-xs rounded bg-white/90 px-4 py-2 text-sm font-semibold text-gray-800">{message}</p>
    </div>
  );
}

function MarkerGoogleMap({ businesses, apiKey, selectedBusinessId, onSelectBusiness }: { businesses: MapBusiness[]; apiKey: string; selectedBusinessId: string; onSelectBusiness: (businessId: string) => void }) {
  const t = useT(homeMessages);
  const [authFailed, setAuthFailed] = useState(false);
  const { isLoaded, loadError } = useJsApiLoader({ id: "google-map-script", googleMapsApiKey: apiKey, libraries });
  const center = useMemo(() => businesses[0] ? { lat: businesses[0].lat, lng: businesses[0].lng } : fallbackCenter, [businesses]);
  const visibleCategories = useMemo(() => [...new Set(businesses.map((business) => business.primaryCategory))].slice(0, 8), [businesses]);
  const selected = businesses.find((business) => business.id === selectedBusinessId) || null;

  useEffect(() => {
    const browserWindow = window as typeof window & { gm_authFailure?: () => void };
    const previous = browserWindow.gm_authFailure;
    browserWindow.gm_authFailure = () => setAuthFailed(true);
    return () => { browserWindow.gm_authFailure = previous; };
  }, []);

  if (loadError || authFailed) {
    return <MapPlaceholder state="unavailable" />;
  }
  if (!isLoaded) {
    return <MapPlaceholder state="loading" />;
  }

  return (
    <div className="relative h-full w-full">
      <GoogleMap
        mapContainerStyle={{ width: "100%", height: "100%" }}
        center={center}
        zoom={13}
        options={{ disableDefaultUI: true, zoomControl: true, gestureHandling: "cooperative" }}
      >
        {businesses.map((business) => {
          const isSelected = selected?.id === business.id;
          return (
            <Marker
              key={business.id}
              position={{ lat: business.lat, lng: business.lng }}
              title={t("discover.map.markerTitle", { name: business.name, category: business.otherCategory || categoryLabel(t, business.primaryCategory) })}
              zIndex={isSelected ? 1000 : undefined}
              icon={(() => {
                const shape = categoryShape(business.primaryCategory);
                const baseScale = isSelected ? 1.3 : 1;
                return {
                  path: shape.path === "google.maps.SymbolPath.CIRCLE" ? google.maps.SymbolPath.CIRCLE : shape.path,
                  fillColor: categoryColor(business.primaryCategory),
                  fillOpacity: 1,
                  strokeColor: isSelected ? "#111111" : "#ffffff",
                  strokeWeight: isSelected ? 3 : 2,
                  scale: shape.path === "google.maps.SymbolPath.CIRCLE" ? (isSelected ? 12 : 9) : shape.scale * baseScale * (isSelected ? 1.7 : 1.4),
                };
              })()}
              onClick={() => onSelectBusiness(business.id)}
            />
          );
        })}
        {selected ? (
          <InfoWindow position={{ lat: selected.lat, lng: selected.lng }} onCloseClick={() => onSelectBusiness("")}>
            <div className="p-1 text-sm font-bold text-gray-900">{selected.name}</div>
          </InfoWindow>
        ) : null}
      </GoogleMap>

      <div className="absolute left-3 top-3 max-w-[calc(100%-5rem)] rounded-2xl bg-white/95 p-3 shadow-lg backdrop-blur-sm" aria-label={t("discover.map.legendAria")}>
        <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-gray-500">{t("discover.map.legendTitle")}</p>
        <div className="flex flex-wrap gap-x-3 gap-y-2">
          {visibleCategories.map((category) => <span key={category} className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(category) }} />{categoryLabel(t, category)}</span>)}
        </div>
      </div>
    </div>
  );
}


// ---- Mapbox (r48) ----------------------------------------------------------

const PIN_SVG =
  '<svg viewBox="0 0 26 34" width="26" height="34" aria-hidden="true" focusable="false">' +
  '<path class="ta-pin-body" d="M13 1C6.4 1 1 6.3 1 12.9 1 21.6 13 33 13 33s12-11.4 12-20.1C25 6.3 19.6 1 13 1z"/>' +
  '<circle class="ta-pin-dot" cx="13" cy="13" r="4"/></svg>';

/** Popup: category, name, link to the business page. Built as DOM, never HTML strings. */
function popupContent(business: MapBusiness, category: string, linkText: string) {
  const root = document.createElement("div");
  root.className = "ta-popup-body";
  const kind = document.createElement("p");
  kind.className = "ta-popup-kind";
  kind.textContent = category;
  const name = document.createElement("p");
  name.className = "ta-popup-name";
  name.textContent = business.name;
  const link = document.createElement("a");
  link.className = "ta-popup-link";
  link.href = business.href;
  link.textContent = linkText;
  root.append(kind, name, link);
  return root;
}

function MapboxDiscoverMap({ businesses, token, selectedBusinessId, onSelectBusiness }: { businesses: MapBusiness[]; token: string; selectedBusinessId: string; onSelectBusiness: (businessId: string) => void }) {
  const t = useT(homeMessages);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const libRef = useRef<MapboxGl | null>(null);
  const markersRef = useRef(new globalThis.Map<string, MapboxMarker>());
  const popupRef = useRef<MapboxPopup | null>(null);
  const closingInCode = useRef(false);
  const onSelectRef = useRef(onSelectBusiness);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { onSelectRef.current = onSelectBusiness; }, [onSelectBusiness]);

  // The library (CDN, pinned) is fetched only once the map box is on screen.
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver !== "function") { setVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const markers = markersRef.current;
    loadMapboxGl().then((lib) => {
      if (cancelled || !containerRef.current) return;
      if (lib.supported && !lib.supported()) { setFailed(true); return; }
      lib.accessToken = token;
      libRef.current = lib;
      const map = new lib.Map({
        container: containerRef.current,
        style: MAPBOX_STYLE,
        center: MAPBOX_DEFAULT_CENTER,
        zoom: 10,
        // One finger scrolls the page on phones, plain wheel scrolls on desktop:
        // the map never traps the page.
        cooperativeGestures: true,
        attributionControl: true,
        dragRotate: false,
        // Mapbox's own control labels and gesture hints in the page language
        // (they are English otherwise, over a Turkish page).
        locale: {
          "NavigationControl.ZoomIn": t("discover.map.zoomIn"),
          "NavigationControl.ZoomOut": t("discover.map.zoomOut"),
          "ScrollZoomBlocker.CtrlMessage": t("discover.map.ctrlScroll"),
          "ScrollZoomBlocker.CmdMessage": t("discover.map.cmdScroll"),
          "TouchPanBlocker.Message": t("discover.map.twoFingers"),
          "AttributionControl.ToggleAttribution": t("discover.map.attribution"),
          "LogoControl.Title": t("discover.map.logo"),
          "Map.Title": t("discover.map.aria"),
        },
        pitchWithRotate: false,
        touchPitch: false,
      });
      map.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
      let loaded = false;
      map.on("load", () => { loaded = true; if (!cancelled) setReady(true); });
      // A bad/expired token or a blocked request before the style loads: fall back.
      map.on("error", () => { if (!loaded && !cancelled) setFailed(true); });
      mapRef.current = map;
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      markers.forEach((marker) => marker.remove());
      markers.clear();
      popupRef.current?.remove();
      popupRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [visible, token, t]);

  // One stable key for the set of pins, so a re-render of the page with the
  // same results does not rebuild every marker.
  const pinsKey = businesses.map((business) => `${business.id}:${business.lat},${business.lng}`).join("|");

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib) return;
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();
    for (const business of businesses) {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "ta-pin";
      element.innerHTML = PIN_SVG;
      element.setAttribute("aria-label", t("discover.map.markerTitle", { name: business.name, category: business.otherCategory || categoryLabel(t, business.primaryCategory) }));
      element.addEventListener("click", (event) => { event.stopPropagation(); onSelectRef.current(business.id); });
      const marker = new lib.Marker({ element, anchor: "bottom" }).setLngLat([business.lng, business.lat]).addTo(map);
      markersRef.current.set(business.id, marker);
    }
    // Fit the results; one result (or none) gets a sensible street-level view.
    if (businesses.length > 1) {
      const bounds = new lib.LngLatBounds();
      businesses.forEach((business) => bounds.extend([business.lng, business.lat]));
      map.fitBounds(bounds, { padding: 64, maxZoom: 14, duration: 0 });
    } else if (businesses.length === 1) {
      map.jumpTo({ center: [businesses[0].lng, businesses[0].lat], zoom: 14 });
    } else {
      map.jumpTo({ center: MAPBOX_DEFAULT_CENTER, zoom: 10 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pinsKey stands for `businesses`
  }, [ready, pinsKey, t]);

  // Selection: gold pin, a small popup, and the pin brought into view.
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib) return;
    markersRef.current.forEach((marker, id) => {
      const element = marker.getElement();
      const active = id === selectedBusinessId;
      element.classList.toggle("is-active", active);
      element.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (popupRef.current) {
      closingInCode.current = true;
      popupRef.current.remove();
      closingInCode.current = false;
      popupRef.current = null;
    }
    const business = businesses.find((item) => item.id === selectedBusinessId);
    if (!business) return;
    const lngLat: LngLat = [business.lng, business.lat];
    const popup = new lib.Popup({ offset: 30, closeButton: true, closeOnClick: true, maxWidth: "260px", className: "ta-popup" })
      .setLngLat(lngLat)
      .setDOMContent(popupContent(business, business.otherCategory || categoryLabel(t, business.primaryCategory), t("listing.viewServices")))
      .addTo(map);
    // Mapbox labels its close button "Close popup" in English, whatever the page language.
    popup.getElement()?.querySelector(".mapboxgl-popup-close-button")?.setAttribute("aria-label", t("discover.map.popupClose"));
    popup.on("close", () => { if (!closingInCode.current) onSelectRef.current(""); });
    popupRef.current = popup;
    if (!map.getBounds().contains(lngLat)) map.easeTo({ center: lngLat, duration: 400 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pinsKey stands for `businesses`
  }, [ready, selectedBusinessId, pinsKey, t]);

  if (failed) return <MapPlaceholder state="unavailable" />;
  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="ta-map h-full w-full" role="region" aria-label={t("discover.map.aria")} />
      {!ready ? <div className="pointer-events-none absolute inset-0"><MapPlaceholder state="loading" /></div> : null}
    </div>
  );
}

/**
 * The /discover map. Mapbox when NEXT_PUBLIC_MAPBOX_TOKEN holds a public
 * token; otherwise the Google marker map if that is switched on; otherwise a
 * calm placeholder. Never the keyless Google search embed (r43: it pinned
 * other salons all over the area). The list beside it stays the main way to
 * browse, for keyboard and screen-reader users too.
 */
export default function DiscoverMap({ businesses, apiKey, selectedBusinessId, onSelectBusiness }: { businesses: MapBusiness[]; apiKey: string; selectedBusinessId: string; onSelectBusiness: (businessId: string) => void }) {
  const token = mapboxToken();
  if (businesses.length === 0) return <MapPlaceholder state="noPins" />;
  if (token) return <MapboxDiscoverMap businesses={businesses} token={token} selectedBusinessId={selectedBusinessId} onSelectBusiness={onSelectBusiness} />;
  if (apiKey) return <MarkerGoogleMap businesses={businesses} apiKey={apiKey} selectedBusinessId={selectedBusinessId} onSelectBusiness={onSelectBusiness} />;
  return <MapPlaceholder state="unavailable" />;
}

