import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, BedDouble, Check, CheckCircle2, Compass,
  ExternalLink, MapPin, Mountain, Navigation, Phone, RefreshCw,
  Search, Sparkles, Star, Utensils, X,
} from "lucide-react";
import {
  resolveDestination, searchAccommodations, searchRestaurants, searchTouristPlaces,
} from "../services/destinationPlacesService.js";
import { planTouristRoute } from "../services/routeService.js";
import {
  claimUniqueImageCandidate,
  clearDestinationImageCache,
  clearScopeImageClaims,
  evictFailedImageUrl,
  getPlaceImageCandidates,
} from "../services/imageService.js";
import TouristRouteMap from "../TouristRouteMap.jsx";

const DISTANCE_FILTERS = [
  { label: "Within 2 km", meters: 2000, km: 2 },
  { label: "Within 5 km", meters: 5000, km: 5 },
  { label: "Within 10 km", meters: 10000, km: 10 },
  { label: "Any distance", meters: 25000, km: Infinity },
];

const TOURIST_FILTERS = [
  { label: "All places", matches: () => true },
  { label: "Attractions", matches: (cat) => /^(attraction|tourist|museum|gallery|theme_park|zoo|aquarium)$/.test(cat) },
  { label: "Temples & Heritage", matches: (cat) => /^(place_of_worship|monument|castle|ruins|archaeological_site|memorial|fort)$/.test(cat) },
  { label: "Viewpoints", matches: (cat) => /^(viewpoint|lookout)$/.test(cat) },
  { label: "Parks & Nature", matches: (cat) => /^(park|garden|nature_reserve|peak|waterfall|cave|beach|hot_spring)$/.test(cat) },
];

const hasValidPlaces = (response) => Array.isArray(response?.places)
  && response.places.every((place) => place
    && typeof place.name === "string"
    && typeof place.category === "string"
    && Number.isFinite(place.latitude)
    && Number.isFinite(place.longitude)
    && typeof place.osmId === "string");

export function computeDistanceKm(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every((n) => Number.isFinite(Number(n)))) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

function formatDistance(km) {
  if (!Number.isFinite(km)) return null;
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function formatCategoryLabel(category = "") {
  return String(category).replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatCuisineLabel(cuisine = "") {
  if (!cuisine) return "";
  return cuisine
    .split(/[;,]/)
    .map((part) => part.trim().replaceAll("_", " "))
    .filter(Boolean)
    .slice(0, 3)
    .map((part) => part.replace(/\b\w/g, (c) => c.toUpperCase()))
    .join(" · ");
}

function buildPlaceDescription(place, destination, kind = "spot") {
  if (place?.description) return place.description;
  const label = formatCategoryLabel(place?.category || "").toLowerCase();
  const area = place?.address ? `near ${place.address.split(",")[0]}` : `in ${destination}`;
  if (kind === "accommodation") {
    return `${formatCategoryLabel(place?.category || "accommodation")} located ${area}.`;
  }
  if (kind === "restaurant") {
    const cuisine = formatCuisineLabel(place?.cuisine);
    return cuisine ? `${cuisine} dining ${area}.` : `${formatCategoryLabel(place?.category || "restaurant")} ${area}.`;
  }
  if (label === "place of worship") return `Sacred heritage site and cultural landmark ${area}.`;
  if (label === "viewpoint" || label === "lookout") return `Scenic overlook offering panoramic views ${area}.`;
  if (label === "waterfall" || label === "peak" || label === "cave") return `Natural landmark worth exploring ${area}.`;
  return `Notable ${label || "destination spot"} ${area}.`;
}

const FALLBACK_PALETTES = [
  { bg: "from-[#e6efe8] via-[#edf4ee] to-[#dbe9de]", accent: "text-[#2c5441]", badge: "bg-white/90 text-[#2c5441]" },
  { bg: "from-[#eaf0f6] via-[#f1f5f9] to-[#dce7f2]", accent: "text-[#32546d]", badge: "bg-white/90 text-[#32546d]" },
  { bg: "from-[#f7eee6] via-[#fbf5ef] to-[#f1dfce]", accent: "text-[#8e5232]", badge: "bg-white/90 text-[#8e5232]" },
  { bg: "from-[#eeeaf5] via-[#f4f1f9] to-[#e2daf0]", accent: "text-[#5c4b7d]", badge: "bg-white/90 text-[#5c4b7d]" },
  { bg: "from-[#eef3ea] via-[#f5f8f2] to-[#dfe9d8]", accent: "text-[#426142]", badge: "bg-white/90 text-[#426142]" },
];

function hashPlaceSeed(str = "") {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

function FallbackIllustration({ kind, category, className = "" }) {
  const cat = String(category || "").toLowerCase();
  if (kind === "accommodation") {
    return (
      <svg viewBox="0 0 120 72" fill="none" className={className} aria-hidden="true">
        <rect x="18" y="20" width="84" height="44" rx="6" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
        <path d="M12 24L60 8L108 24" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="30" y="30" width="12" height="10" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="54" y="30" width="12" height="10" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="78" y="30" width="12" height="10" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="52" y="47" width="16" height="17" rx="2" fill="currentColor" fillOpacity="0.32" />
      </svg>
    );
  }
  if (kind === "restaurant") {
    return (
      <svg viewBox="0 0 120 72" fill="none" className={className} aria-hidden="true">
        <circle cx="60" cy="40" r="22" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
        <circle cx="60" cy="40" r="14" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.5" />
        <path d="M26 20V58M22 20V32C22 35 26 35 26 35C26 35 30 35 30 32V20" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
        <path d="M94 20V58M94 20C98 24 98 34 94 38" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (/viewpoint|peak|waterfall|mountain|nature|park|garden/.test(cat)) {
    return (
      <svg viewBox="0 0 120 72" fill="none" className={className} aria-hidden="true">
        <circle cx="88" cy="20" r="9" fill="currentColor" fillOpacity="0.22" />
        <path d="M10 60L42 22L64 46L80 28L110 60H10Z" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    );
  }
  // Heritage / temple / attraction architectural silhouette
  return (
    <svg viewBox="0 0 120 72" fill="none" className={className} aria-hidden="true">
      <path d="M24 62H96M32 62V40H88V62M42 40V26H78V40M52 26V14H68V26M60 8L64 14H56L60 8Z" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2" strokeLinejoin="round" />
      <rect x="54" y="46" width="12" height="16" rx="2" fill="currentColor" fillOpacity="0.28" />
    </svg>
  );
}

function PlacePhoto({ place, city, kind = "spot", heightClass = "h-[190px]", scopeKey = "", skipRemoteFallback = false }) {
  const placeKey = `${place?.osmId || ""}_${place?.name || ""}`;
  const rejectedUrlsRef = useRef(new Set());
  const [candidates, setCandidates] = useState([]);
  const [activeUrl, setActiveUrl] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    rejectedUrlsRef.current = new Set();
    setImgLoaded(false);

    const seeded = [];
    if (place?.imageSource) {
      if (typeof place?.image === "string" && /^https?:\/\//i.test(place.image)) {
        seeded.push(place.image.trim());
      }
      if (Array.isArray(place?.imageCandidates)) {
        for (const u of place.imageCandidates) {
          if (typeof u === "string" && /^https?:\/\//i.test(u) && !seeded.includes(u.trim())) {
            seeded.push(u.trim());
          }
        }
      }
    }

    if (seeded.length > 0 || skipRemoteFallback) {
      setCandidates(seeded);
      setActiveUrl(claimUniqueImageCandidate(scopeKey, placeKey, seeded, rejectedUrlsRef.current));
      setResolving(false);
      return () => { controller.abort(); };
    }

    setCandidates([]);
    setActiveUrl(null);
    setResolving(true);

    getPlaceImageCandidates(place, city, { signal: controller.signal })
      .then((urls) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(urls) ? urls : [];
        setCandidates(list);
        setActiveUrl(claimUniqueImageCandidate(scopeKey, placeKey, list, rejectedUrlsRef.current));
        setResolving(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCandidates([]);
        setActiveUrl(null);
        setResolving(false);
      });

    return () => { controller.abort(); };
  }, [place?.osmId, place?.name, place?.image, city, scopeKey, skipRemoteFallback]);

  const cat = (place?.category || "").toLowerCase();
  const Icon = kind === "accommodation"
    ? BedDouble
    : kind === "restaurant"
      ? Utensils
      : /viewpoint|peak|waterfall|mountain/.test(cat)
        ? Mountain
        : Compass;

  const badgeText = kind === "accommodation"
    ? formatCategoryLabel(place?.category || "Stay")
    : kind === "restaurant"
      ? formatCategoryLabel(place?.category || "Dining")
      : formatCategoryLabel(place?.category || "Attraction");

  const seed = hashPlaceSeed(`${place?.osmId || ""}:${place?.name || ""}`);
  const palette = FALLBACK_PALETTES[seed % FALLBACK_PALETTES.length];
  const initials = (place?.name || "TM")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");

  // Category-specific placeholder shown immediately and retained if no authentic image exists
  return (
    <div className={`relative flex ${heightClass} w-full flex-col justify-between overflow-hidden bg-gradient-to-br ${palette.bg} p-4 ${palette.accent}`}>
      {(!activeUrl || !imgLoaded) && (
        <>
          <div className="relative z-10 flex items-center justify-between">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold shadow-xs ${palette.badge}`}>
              <Icon size={12} /> {badgeText}
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/80 font-display text-[11px] font-bold shadow-xs">
              {initials}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center py-1">
            <FallbackIllustration kind={kind} category={place?.category} className="h-[72px] w-[120px]" />
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-[#556358]">
            <span className="truncate font-medium">
              {place?.address || `${city} · ${Number(place?.latitude).toFixed(3)}, ${Number(place?.longitude).toFixed(3)}`}
            </span>
            <span className="shrink-0 rounded bg-white/75 px-1.5 py-0.5 text-[9px] font-semibold">
              {resolving || (activeUrl && !imgLoaded) ? "Loading photo..." : "Photo unavailable"}
            </span>
          </div>
        </>
      )}

      {activeUrl && (
        <>
          <img
            key={activeUrl}
            src={activeUrl}
            alt={place?.name || "Place photo"}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={() => {
              setImgLoaded(false);
              evictFailedImageUrl(place, city, activeUrl);
              rejectedUrlsRef.current.add(activeUrl);
              setActiveUrl(claimUniqueImageCandidate(scopeKey, placeKey, candidates, rejectedUrlsRef.current));
            }}
            className={`absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.03] ${imgLoaded ? "opacity-100" : "opacity-0"}`}
          />
          {imgLoaded && (
            <>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
              <span className="absolute bottom-3 left-3 z-10 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-forest shadow-sm backdrop-blur-sm">
                {badgeText}
              </span>
            </>
          )}
        </>
      )}
    </div>
  );
}

function DiscoverySkeletonGrid({ count = 4, label = "Finding places..." }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="overflow-hidden rounded-[20px] border border-line bg-white shadow-soft">
            <div className="h-[180px] w-full animate-pulse bg-[#edf1ed]" />
            <div className="space-y-2.5 p-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-[#e8ede8]" />
              <div className="h-3 w-full animate-pulse rounded bg-[#f0f3f0]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-[#f0f3f0]" />
              <div className="mt-3 flex gap-2 pt-2">
                <div className="h-9 flex-1 animate-pulse rounded-xl bg-[#e8ede8]" />
                <div className="h-9 flex-1 animate-pulse rounded-xl bg-[#dce7dd]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PlaceDetailsModal({ place, city, kind, scopeKey = "", distanceLabel, onClose, onPrimaryAction, primaryLabel, isSelected }) {
  useEffect(() => {
    if (!place) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [place, onClose]);

  if (!place) return null;
  const mapsUrl = `https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=16/${place.latitude}/${place.longitude}`;
  const directionsUrl = `https://www.openstreetmap.org/directions?to=${place.latitude},${place.longitude}`;
  const bookingUrl = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(`${place.name} ${city || ""}`)}`;

  return (
    <div
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#132018]/45 p-4 backdrop-blur-[2px]"
    >
      <div role="dialog" aria-modal="true" aria-labelledby="place-detail-title" className="max-h-[90dvh] w-full max-w-[540px] overflow-y-auto rounded-[22px] bg-white shadow-2xl">
        <div className="relative">
          <PlacePhoto key={`modal_${place.osmId}_${place.name}_${city}`} place={place} city={city} kind={kind} scopeKey={scopeKey} heightClass="h-[220px]" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-ink shadow-md hover:bg-white"
          >
            <X size={17} />
          </button>
        </div>
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 id="place-detail-title" className="font-display text-[20px] font-bold text-ink">{place.name}</h3>
              <p className="mt-1 text-[11px] font-medium text-muted">
                {formatCategoryLabel(place.category)}
                {place.cuisine ? ` · ${formatCuisineLabel(place.cuisine)}` : ""}
                {place.stars ? ` · ${place.stars}★` : ""}
                {distanceLabel ? ` · ${distanceLabel}` : ""}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[12px] leading-5 text-[#4e5b52]">{buildPlaceDescription(place, city, kind)}</p>

          <div className="mt-4 space-y-2 rounded-xl border border-line bg-[#fafbf9] p-3.5 text-[11px] text-[#526057]">
            <p className="flex items-start gap-2">
              <MapPin size={14} className="mt-0.5 shrink-0 text-forest" />
              <span>{place.address || `${city} (${Number(place.latitude).toFixed(4)}, ${Number(place.longitude).toFixed(4)})`}</span>
            </p>
            {place.phone && (
              <p className="flex items-center gap-2">
                <Phone size={14} className="shrink-0 text-forest" />
                <span>{place.phone}</span>
              </p>
            )}
            <p className="flex items-center gap-2 text-[10px] text-muted">
              <Compass size={13} className="shrink-0" />
              <span>Coordinates: {Number(place.latitude).toFixed(5)}, {Number(place.longitude).toFixed(5)}</span>
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
            <a href={mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 font-semibold text-forest hover:bg-canvas">
              <MapPin size={13} /> Map <ExternalLink size={11} />
            </a>
            <a href={directionsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 font-semibold text-forest hover:bg-canvas">
              <Navigation size={13} /> Directions <ExternalLink size={11} />
            </a>
            {place.website && (
              <a href={place.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 font-semibold text-[#355870] hover:bg-canvas">
                Website <ExternalLink size={11} />
              </a>
            )}
            {kind === "accommodation" && (
              <a href={bookingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 font-semibold text-[#003580] hover:bg-canvas">
                Check rates <ExternalLink size={11} />
              </a>
            )}
          </div>

          {onPrimaryAction && (
            <button
              type="button"
              onClick={() => { onPrimaryAction(place); onClose(); }}
              className={`mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[12px] font-semibold transition ${
                isSelected ? "bg-[#264b39] text-white" : "bg-forest text-white hover:bg-[#264b39]"
              }`}
            >
              {isSelected && <Check size={15} />}
              {primaryLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ConversationalDiscovery({
  initialDestination = "",
  embedded = false,
  trip = null,
  onDestinationChange,
  onSelectSpot,
  onSelectAccommodation,
  onSelectRestaurants,
}) {
  const [searchInput, setSearchInput] = useState(initialDestination);
  const [activeDestination, setActiveDestination] = useState("");
  const [destCoords, setDestCoords] = useState(null);

  // Sequential discovery state: "spots" | "spotSelected" | "accommodation" | "staySelected" | "restaurants" | "summary"
  const [stage, setStage] = useState("spots");
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");

  // Step 1: Tourist spots
  const [touristState, setTouristState] = useState({ destination: "", places: [] });
  const [touristLoading, setTouristLoading] = useState(false);
  const [touristError, setTouristError] = useState("");
  const [touristFilter, setTouristFilter] = useState("All places");
  const [showAllSpots, setShowAllSpots] = useState(false);
  const [selectedSpot, setSelectedSpot] = useState(() => (
    trip?.selectedSpot && (!initialDestination || trip.selectedSpot.destination?.toLowerCase() === initialDestination.trim().toLowerCase())
      ? trip.selectedSpot
      : null
  ));
  const [savedSpots, setSavedSpots] = useState(() => (
    trip?.selectedSpot && (!initialDestination || trip.selectedSpot.destination?.toLowerCase() === initialDestination.trim().toLowerCase())
      ? [trip.selectedSpot]
      : []
  ));

  // Step 3: Nearby accommodations
  const [accommodationState, setAccommodationState] = useState({ key: "", places: [] });
  const [accommodationLoading, setAccommodationLoading] = useState(false);
  const [accommodationError, setAccommodationError] = useState("");
  const [distanceFilterMeters, setDistanceFilterMeters] = useState(10000);
  const [showAllStays, setShowAllStays] = useState(false);
  const [selectedAccommodation, setSelectedAccommodation] = useState(() => (
    trip?.selectedAccommodation && (!initialDestination || trip.selectedAccommodation.destination?.toLowerCase() === initialDestination.trim().toLowerCase())
      ? trip.selectedAccommodation
      : null
  ));

  // Step 4: Nearby restaurants
  const [restaurantState, setRestaurantState] = useState({ key: "", places: [] });
  const [restaurantLoading, setRestaurantLoading] = useState(false);
  const [restaurantError, setRestaurantError] = useState("");
  const [restaurantRadiusMeters, setRestaurantRadiusMeters] = useState(5000);
  const [restaurantRefMode, setRestaurantRefMode] = useState("spot"); // "spot" | "stay"
  const [showAllRestaurants, setShowAllRestaurants] = useState(false);
  const [selectedRestaurants, setSelectedRestaurants] = useState(() => (
    Array.isArray(trip?.selectedRestaurants) ? trip.selectedRestaurants : []
  ));

  // Details modal + route planning
  const [detailModal, setDetailModal] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [routeResult, setRouteResult] = useState(null);

  const abortRef = useRef(null);
  const nearbyAbortRef = useRef(null);
  const requestIdRef = useRef(0);
  const nearbyReqIdRef = useRef(0);

  useEffect(() => {
    const focusSearch = () => document.getElementById("discover-search")?.focus();
    document.addEventListener("focus-discover-search", focusSearch);
    return () => document.removeEventListener("focus-discover-search", focusSearch);
  }, []);

  useEffect(() => () => {
    abortRef.current?.abort();
    nearbyAbortRef.current?.abort();
  }, []);

  const appendMessage = (role, text) => {
    setMessages((prev) => [...prev, { role, text }]);
  };

  const resetForDestination = (nextDest) => {
    const normalizedNext = String(nextDest || "").trim().toLowerCase();
    if (activeDestination && activeDestination.trim().toLowerCase() !== normalizedNext) {
      clearDestinationImageCache(activeDestination);
    }
    clearScopeImageClaims(`spots:${normalizedNext}`);
    const matchingSpot = trip?.selectedSpot && trip.selectedSpot.destination?.trim().toLowerCase() === normalizedNext
      ? trip.selectedSpot
      : null;
    const matchingStay = matchingSpot && trip?.selectedAccommodation && trip.selectedAccommodation.destination?.trim().toLowerCase() === normalizedNext
      ? trip.selectedAccommodation
      : null;
    const matchingRestaurants = matchingSpot && Array.isArray(trip?.selectedRestaurants)
      ? trip.selectedRestaurants
      : [];

    setActiveDestination(nextDest);
    setDestCoords(null);
    setStage("spots");
    setTouristState({ destination: "", places: [] });
    setTouristError("");
    setTouristFilter("All places");
    setShowAllSpots(false);
    setSelectedSpot(matchingSpot);
    setSavedSpots(matchingSpot ? [matchingSpot] : []);
    setAccommodationState({ key: "", places: [] });
    setAccommodationError("");
    setDistanceFilterMeters(10000);
    setShowAllStays(false);
    setSelectedAccommodation(matchingStay);
    setRestaurantState({ key: "", places: [] });
    setRestaurantError("");
    setRestaurantRadiusMeters(5000);
    setRestaurantRefMode("spot");
    setShowAllRestaurants(false);
    setSelectedRestaurants(matchingRestaurants);
    setDetailModal(null);
    setRouteResult(null);
    setRouteError("");
    setMessages(
      nextDest
        ? [{ role: "assistant", text: `✨ Here are some interesting places to explore in ${nextDest}.\nTake a look and select the place you'd like to visit first.` }]
        : [],
    );
  };

  const loadTouristSpots = async (destinationTerm, shouldNotifyParent = false) => {
    const trimmed = String(destinationTerm || "").trim();
    if (!trimmed) return;

    if (shouldNotifyParent && onDestinationChange) {
      onDestinationChange(trimmed);
    }

    abortRef.current?.abort();
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestIdRef.current;

    resetForDestination(trimmed);
    setTouristLoading(true);

    try {
      const location = await resolveDestination(trimmed, { signal: controller.signal });
      if (controller.signal.aborted || reqId !== requestIdRef.current) return;

      const resolvedName = (location.destination || trimmed).trim();
      const coords = { latitude: location.latitude, longitude: location.longitude };
      setActiveDestination(resolvedName);
      setDestCoords(coords);
      setMessages([
        { role: "assistant", text: `✨ Here are some interesting places to explore in ${resolvedName}.\nTake a look and select the place you'd like to visit first.` },
      ]);

      const res = await searchTouristPlaces(resolvedName, coords, { signal: controller.signal });
      if (controller.signal.aborted || reqId !== requestIdRef.current) return;

      if (hasValidPlaces(res)) {
        setTouristState({ destination: res.destination || resolvedName, places: res.places });
      } else {
        setTouristError("We couldn't fetch places right now. Please try again.");
      }
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted || reqId !== requestIdRef.current) return;
      setTouristError(err instanceof TypeError
        ? "We couldn't fetch places right now. Please try again."
        : err.message || "We couldn't fetch places right now. Please try again.");
    } finally {
      if (!controller.signal.aborted && reqId === requestIdRef.current) {
        setTouristLoading(false);
      }
    }
  };

  useEffect(() => {
    const trimmed = initialDestination.trim();
    setSearchInput(trimmed);
    if (!trimmed) {
      abortRef.current?.abort();
      nearbyAbortRef.current?.abort();
      resetForDestination("");
      setTouristLoading(false);
      return;
    }
    if (trimmed.toLowerCase() === activeDestination.trim().toLowerCase() && (touristState.places.length > 0 || touristLoading)) {
      return;
    }
    void loadTouristSpots(trimmed, false);
    return () => {
      abortRef.current?.abort();
      nearbyAbortRef.current?.abort();
    };
  }, [initialDestination]);

  const fetchNearbyAccommodations = async (spot, radiusMeters = distanceFilterMeters) => {
    if (!spot) return;
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    nearbyAbortRef.current = controller;
    const reqId = ++nearbyReqIdRef.current;

    const targetDest = activeDestination || initialDestination || spot.destination || "Selected area";
    const reqKey = `${spot.osmId}:${radiusMeters}`;
    setAccommodationLoading(true);
    setAccommodationError("");
    setShowAllStays(false);

    try {
      const res = await searchAccommodations(
        targetDest,
        { latitude: spot.latitude, longitude: spot.longitude, radiusMeters },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || reqId !== nearbyReqIdRef.current) return;

      if (hasValidPlaces(res)) {
        const enriched = res.places.map((item) => ({
          ...item,
          distanceKm: Number.isFinite(item.distanceKm)
            ? item.distanceKm
            : computeDistanceKm(spot.latitude, spot.longitude, item.latitude, item.longitude),
        })).sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
        setAccommodationState({ key: reqKey, places: enriched });
      } else {
        setAccommodationError("The server returned an invalid accommodation response.");
      }
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted || reqId !== nearbyReqIdRef.current) return;
      setAccommodationError(err instanceof TypeError
        ? "We couldn't fetch places right now. Please try again."
        : err.message || "We couldn't fetch places right now. Please try again.");
    } finally {
      if (!controller.signal.aborted && reqId === nearbyReqIdRef.current) {
        setAccommodationLoading(false);
      }
    }
  };

  const fetchNearbyRestaurants = async (refPlace, radiusMeters = restaurantRadiusMeters) => {
    if (!refPlace) return;
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    nearbyAbortRef.current = controller;
    const reqId = ++nearbyReqIdRef.current;

    const targetDest = activeDestination || initialDestination || refPlace.destination || "Selected area";
    clearScopeImageClaims(`rest:${refPlace.osmId}`);
    const reqKey = `${refPlace.osmId}:${radiusMeters}`;
    setRestaurantLoading(true);
    setRestaurantError("");
    setShowAllRestaurants(false);

    try {
      const res = await searchRestaurants(
        targetDest,
        { latitude: refPlace.latitude, longitude: refPlace.longitude, radiusMeters },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || reqId !== nearbyReqIdRef.current) return;

      if (hasValidPlaces(res)) {
        const enriched = res.places.map((item) => ({
          ...item,
          distanceKm: Number.isFinite(item.distanceKm)
            ? item.distanceKm
            : computeDistanceKm(refPlace.latitude, refPlace.longitude, item.latitude, item.longitude),
        })).sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
        setRestaurantState({ key: reqKey, places: enriched });
      } else {
        setRestaurantError("The server returned an invalid restaurants response.");
      }
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted || reqId !== nearbyReqIdRef.current) return;
      setRestaurantError(err instanceof TypeError
        ? "We couldn't fetch places right now. Please try again."
        : err.message || "We couldn't fetch places right now. Please try again.");
    } finally {
      if (!controller.signal.aborted && reqId === nearbyReqIdRef.current) {
        setRestaurantLoading(false);
      }
    }
  };

  const handleSelectSpot = (spot) => {
    const savedSpot = { ...spot, destination: activeDestination || initialDestination };
    setSelectedSpot(savedSpot);
    setSavedSpots((prev) => (prev.some((item) => item.osmId === savedSpot.osmId) ? prev : [...prev, savedSpot]));
    setSelectedAccommodation(null);
    setSelectedRestaurants([]);
    setAccommodationState({ key: "", places: [] });
    setRestaurantState({ key: "", places: [] });
    setRouteResult(null);
    setRouteError("");
    clearScopeImageClaims(`stays:${savedSpot.osmId}`);
    onSelectSpot?.(savedSpot);
    onSelectAccommodation?.(null);
    onSelectRestaurants?.([]);
    setStage("spotSelected");
    appendMessage("user", `I'd like to visit ${spot.name}`);
    appendMessage("assistant", `Great choice! You've selected ${spot.name} 📍\nWould you like me to find accommodations near this spot?`);
  };

  const handleStartAccommodations = (radiusMeters = distanceFilterMeters) => {
    if (!selectedSpot) return;
    setDistanceFilterMeters(radiusMeters);
    setStage("accommodation");
    appendMessage("user", "Yes, find nearby accommodations");
    appendMessage("assistant", `Here are some places to stay near ${selectedSpot.name}.`);
    void fetchNearbyAccommodations(selectedSpot, radiusMeters);
  };

  const handleDistanceFilterChange = (filterOption) => {
    setDistanceFilterMeters(filterOption.meters);
    if (selectedSpot) {
      void fetchNearbyAccommodations(selectedSpot, filterOption.meters);
    }
  };

  const handleSelectAccommodation = (stay) => {
    const distanceKm = Number.isFinite(stay.distanceKm)
      ? stay.distanceKm
      : selectedSpot
        ? computeDistanceKm(selectedSpot.latitude, selectedSpot.longitude, stay.latitude, stay.longitude)
        : null;
    const savedStay = { ...stay, distanceKm, destination: activeDestination || initialDestination };
    setSelectedAccommodation(savedStay);
    setRouteResult(null);
    setRouteError("");
    onSelectAccommodation?.(savedStay);
    setStage("staySelected");
    appendMessage("user", `Select ${stay.name}`);
    const distNote = distanceKm != null && selectedSpot ? ` (${formatDistance(distanceKm)} from ${selectedSpot.name})` : "";
    appendMessage("assistant", `Great choice! I've saved ${stay.name}${distNote} as your accommodation. Would you like me to find restaurants near your selected spot or accommodation?`);
  };

  const handleStartRestaurants = (mode = selectedSpot ? "spot" : "stay", radiusMeters = restaurantRadiusMeters) => {
    const refPlace = mode === "stay" && selectedAccommodation ? selectedAccommodation : selectedSpot;
    if (!refPlace) return;
    setRestaurantRefMode(mode);
    setRestaurantRadiusMeters(radiusMeters);
    setStage("restaurants");
    appendMessage("user", `Find restaurants near ${refPlace.name}`);
    appendMessage("assistant", `Here are restaurants near ${refPlace.name}. Select any spots you'd like to include in your trip!`);
    void fetchNearbyRestaurants(refPlace, radiusMeters);
  };

  const handleRestaurantRadiusChange = (filterOption) => {
    setRestaurantRadiusMeters(filterOption.meters);
    const refPlace = restaurantRefMode === "stay" && selectedAccommodation ? selectedAccommodation : selectedSpot;
    if (refPlace) {
      void fetchNearbyRestaurants(refPlace, filterOption.meters);
    }
  };

  const handleRestaurantRefToggle = (mode) => {
    const refPlace = mode === "stay" && selectedAccommodation ? selectedAccommodation : selectedSpot;
    if (!refPlace) return;
    setRestaurantRefMode(mode);
    void fetchNearbyRestaurants(refPlace, restaurantRadiusMeters);
  };

  const toggleSelectRestaurant = (restaurant) => {
    setSelectedRestaurants((prev) => {
      const exists = prev.some((item) => item.osmId === restaurant.osmId);
      const next = exists ? prev.filter((item) => item.osmId !== restaurant.osmId) : [...prev, restaurant];
      onSelectRestaurants?.(next);
      return next;
    });
    setRouteResult(null);
    setRouteError("");
  };

  const handleChatSubmit = (event) => {
    event.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    setChatInput("");
    const lower = text.toLowerCase();

    if (/^(yes|yeah|yep|sure|ok|okay)\b/.test(lower)) {
      if (stage === "spotSelected" && selectedSpot) {
        handleStartAccommodations(distanceFilterMeters);
        return;
      }
      if (stage === "staySelected" && (selectedSpot || selectedAccommodation)) {
        handleStartRestaurants(selectedSpot ? "spot" : "stay", restaurantRadiusMeters);
        return;
      }
    }

    if (/^(no|nope|skip)\b/.test(lower) || /skip\s+(hotel|accommodation|stay|restaurant|dining)/.test(lower)) {
      if (stage === "spotSelected" || /skip\s+(hotel|accommodation|stay)/.test(lower)) {
        if (selectedSpot) {
          handleStartRestaurants("spot", restaurantRadiusMeters);
          return;
        }
      }
      if (stage === "staySelected" || stage === "restaurants" || /skip\s+(restaurant|dining)/.test(lower)) {
        if (selectedSpot) {
          setStage("summary");
          appendMessage("user", text);
          appendMessage("assistant", `No problem! Here is your discovery summary for ${activeDestination}.`);
          return;
        }
      }
    }

    if (/^(change|back|other)\s*(spot|place)?$/.test(lower) || /(different|another|back to)\s*(tourist\s*)?spot/.test(lower)) {
      setStage("spots");
      appendMessage("user", text);
      appendMessage("assistant", `✨ Here are the tourist spots in ${activeDestination}. Pick another place you'd like to visit.`);
      return;
    }

    const changeDestMatch = text.match(/(?:change\s+destination\s+to|switch\s+(?:destination\s+)?to|explore|discover|go\s+to|visit|search\s+for|search)\s+([A-Za-z][A-Za-z\s.-]{1,40})$/i);
    if (changeDestMatch) {
      const nextDest = changeDestMatch[1].trim();
      setSearchInput(nextDest);
      void loadTouristSpots(nextDest, true);
      return;
    }

    if (/(hotel|resort|stay|accommodation|room)/.test(lower) && selectedSpot) {
      handleStartAccommodations(distanceFilterMeters);
      return;
    }
    if (/(restaurant|food|eat|dining|cafe)/.test(lower) && (selectedSpot || selectedAccommodation)) {
      const mode = /stay|hotel|resort|accommodation/.test(lower) && selectedAccommodation ? "stay" : "spot";
      handleStartRestaurants(mode, restaurantRadiusMeters);
      return;
    }
    if (/(summary|route|finish|done)/.test(lower) && selectedSpot) {
      setStage("summary");
      appendMessage("user", text);
      appendMessage("assistant", `Here is your discovery plan for ${activeDestination}.`);
      return;
    }

    if (!embedded && /^[A-Za-z][A-Za-z\s.-]{1,35}$/.test(text)) {
      setSearchInput(text);
      void loadTouristSpots(text, true);
      return;
    }

    appendMessage("user", text);
    appendMessage("assistant", selectedSpot
      ? `You can type "yes" to find stays, "restaurants" for nearby dining, "back" to change ${selectedSpot.name}, or "change destination to <city>".`
      : `Select one of the tourist spots in ${activeDestination} above to unlock nearby accommodations and restaurants.`);
  };

  const normalizedDest = activeDestination.trim().toLowerCase();
  const touristPlaces = touristState.destination.trim().toLowerCase() === normalizedDest ? touristState.places : [];
  const filteredTouristPlaces = useMemo(() => {
    const fn = TOURIST_FILTERS.find((item) => item.label === touristFilter)?.matches || (() => true);
    return touristPlaces.filter((place) => fn(place.category));
  }, [touristPlaces, touristFilter]);
  const visibleTouristPlaces = showAllSpots ? filteredTouristPlaces : filteredTouristPlaces.slice(0, 6);

  const activeDistanceFilter = DISTANCE_FILTERS.find((d) => d.meters === distanceFilterMeters) || DISTANCE_FILTERS[2];
  const nearbyAccommodations = useMemo(() => {
    if (!selectedSpot) return [];
    const expectedPrefix = `${selectedSpot.osmId}:`;
    if (!accommodationState.key.startsWith(expectedPrefix)) return [];
    return accommodationState.places
      .filter((item) => item.distanceKm == null || item.distanceKm <= activeDistanceFilter.km)
      .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }, [accommodationState, selectedSpot, activeDistanceFilter]);
  const visibleStays = showAllStays ? nearbyAccommodations : nearbyAccommodations.slice(0, 6);

  const restaurantRefPlace = restaurantRefMode === "stay" && selectedAccommodation ? selectedAccommodation : selectedSpot;
  const activeRestFilter = DISTANCE_FILTERS.find((d) => d.meters === restaurantRadiusMeters) || DISTANCE_FILTERS[1];
  const nearbyRestaurants = useMemo(() => {
    if (!restaurantRefPlace) return [];
    const expectedPrefix = `${restaurantRefPlace.osmId}:`;
    if (!restaurantState.key.startsWith(expectedPrefix)) return [];
    return restaurantState.places
      .filter((item) => item.distanceKm == null || item.distanceKm <= activeRestFilter.km)
      .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }, [restaurantState, restaurantRefPlace, activeRestFilter]);
  const visibleRestaurants = showAllRestaurants ? nearbyRestaurants : nearbyRestaurants.slice(0, 6);

  const routeStops = useMemo(() => {
    const list = [];
    for (const sp of savedSpots) {
      if (sp && !list.some((x) => x.osmId === sp.osmId)) list.push(sp);
    }
    if (selectedSpot && !list.some((x) => x.osmId === selectedSpot.osmId)) list.push(selectedSpot);
    if (selectedAccommodation && !list.some((x) => x.osmId === selectedAccommodation.osmId)) list.push(selectedAccommodation);
    for (const r of selectedRestaurants) {
      if (!list.some((x) => x.osmId === r.osmId)) list.push(r);
    }
    return list;
  }, [savedSpots, selectedSpot, selectedAccommodation, selectedRestaurants]);

  const handlePlanRoute = async () => {
    if (routeLoading || routeStops.length < 2) return;
    setRouteLoading(true);
    setRouteError("");
    setRouteResult(null);
    try {
      const response = await planTouristRoute(routeStops.map(({ name, latitude, longitude }) => ({ name, latitude, longitude })));
      setRouteResult(response);
    } catch (err) {
      setRouteError(err instanceof TypeError
        ? "Could not reach TripMate. Check that the Spring Boot backend is running."
        : err.message || "A driving route could not be planned.");
    } finally {
      setRouteLoading(false);
    }
  };

  const stepItems = [
    { id: "spots", label: "1. Tourist spot", done: Boolean(selectedSpot) },
    { id: "accommodation", label: "2. Nearby stay", done: Boolean(selectedAccommodation) },
    { id: "restaurants", label: "3. Nearby dining", done: selectedRestaurants.length > 0 },
  ];

  const latestAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant")?.text || "";

  return (
    <div className={`${embedded ? "w-full pt-4" : "mx-auto max-w-[980px] px-4 py-7 sm:px-6 md:px-8 md:py-10"}`}>
      {/* Top heading & standalone destination search */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#8f9b90]">CONVERSATIONAL DISCOVERY</p>
          <h2 className="font-display text-[24px] font-bold tracking-[-0.03em] text-ink sm:text-[28px]">
            {activeDestination ? `Explore places in ${activeDestination}` : "Find your somewhere"}
          </h2>
          <p className="mt-1 text-[12px] text-muted">
            One step at a time: choose an attraction first, then discover nearby stays and restaurants around it.
          </p>
        </div>
        {!embedded && (
          <form
            onSubmit={(e) => { e.preventDefault(); void loadTouristSpots(searchInput, true); }}
            className="flex w-full gap-2 sm:w-auto sm:min-w-[320px]"
          >
            <div className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-line bg-white px-3">
              <Search size={15} className="shrink-0 text-muted" />
              <input
                id="discover-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search destination (e.g. Kumbakonam)"
                className="w-full bg-transparent text-[12px] outline-none placeholder:text-[#a0a7a0]"
              />
            </div>
            <button
              type="submit"
              disabled={!searchInput.trim() || touristLoading}
              className="h-10 shrink-0 rounded-xl bg-forest px-4 text-[11px] font-semibold text-white disabled:opacity-60"
            >
              {touristLoading ? "Exploring..." : "Explore"}
            </button>
          </form>
        )}
      </div>

      {/* Step progress indicator */}
      {activeDestination && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          {stepItems.map((s) => {
            const isCurrent = (s.id === "spots" && stage === "spots")
              || (s.id === "accommodation" && (stage === "spotSelected" || stage === "accommodation"))
              || (s.id === "restaurants" && (stage === "staySelected" || stage === "restaurants" || stage === "summary"));
            const canClick = s.id === "spots"
              || (s.id === "accommodation" && Boolean(selectedSpot))
              || (s.id === "restaurants" && Boolean(selectedSpot));
            return (
              <button
                key={s.id}
                type="button"
                disabled={!canClick}
                onClick={() => {
                  if (s.id === "spots") setStage("spots");
                  else if (s.id === "accommodation" && selectedSpot) handleStartAccommodations(distanceFilterMeters);
                  else if (s.id === "restaurants" && selectedSpot) handleStartRestaurants("spot", restaurantRadiusMeters);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                  isCurrent
                    ? "bg-forest text-white shadow-xs"
                    : s.done
                      ? "border border-[#cbe0cf] bg-[#edf5ef] text-forest hover:bg-[#e1efe4]"
                      : "border border-line bg-white text-muted disabled:opacity-50"
                }`}
              >
                {s.done && !isCurrent && <Check size={12} />}
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Conversational AI thread container */}
      {activeDestination && (
        <div className="overflow-hidden rounded-[22px] border border-line bg-[#fcfdfb] shadow-[0_14px_45px_rgba(37,55,45,.07)]">
          {/* Selected context bar */}
          {(selectedSpot || selectedAccommodation || selectedRestaurants.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-[#f4f8f4] px-4 py-3 sm:px-6">
              {selectedSpot && (
                <div className="inline-flex items-center gap-2 rounded-full border border-[#c7decb] bg-white px-3 py-1 text-[11px]">
                  <CheckCircle2 size={13} className="text-forest" />
                  <span className="font-semibold text-ink">Your selected spot: {selectedSpot.name}</span>
                  <button type="button" onClick={() => setStage("spots")} className="text-[10px] font-semibold text-forest hover:underline">
                    Change
                  </button>
                </div>
              )}
              {selectedAccommodation && (
                <div className="inline-flex items-center gap-2 rounded-full border border-[#c7decb] bg-white px-3 py-1 text-[11px]">
                  <BedDouble size={13} className="text-forest" />
                  <span className="font-semibold text-ink">Stay: {selectedAccommodation.name}</span>
                  <button type="button" onClick={() => handleStartAccommodations(distanceFilterMeters)} className="text-[10px] font-semibold text-forest hover:underline">
                    Change
                  </button>
                </div>
              )}
              {selectedRestaurants.length > 0 && (
                <div className="inline-flex items-center gap-2 rounded-full border border-[#c7decb] bg-white px-3 py-1 text-[11px]">
                  <Utensils size={13} className="text-forest" />
                  <span className="font-semibold text-ink">{selectedRestaurants.length} dining {selectedRestaurants.length === 1 ? "spot" : "spots"}</span>
                </div>
              )}
            </div>
          )}

          {/* Active AI guide prompt */}
          <div className="border-b border-line bg-white px-4 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#edf3ee] text-forest">
                <Sparkles size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8d9a90]">TripMate Discovery Guide</p>
                <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-[#3f4a42]">{latestAssistantMsg}</p>

                {/* Decision prompts for transition stages */}
                {stage === "spotSelected" && selectedSpot && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleStartAccommodations(distanceFilterMeters)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-[12px] font-semibold text-white transition hover:bg-[#264b39]"
                    >
                      <BedDouble size={14} /> Yes, find nearby accommodations <ArrowRight size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartRestaurants("spot", restaurantRadiusMeters)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-[12px] font-semibold text-ink hover:bg-canvas"
                    >
                      <Utensils size={14} /> No, skip to restaurants
                    </button>
                    <button
                      type="button"
                      onClick={() => setStage("spots")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2 text-[12px] font-semibold text-muted hover:text-ink"
                    >
                      <ArrowLeft size={13} /> Choose another spot
                    </button>
                  </div>
                )}

                {stage === "staySelected" && selectedAccommodation && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedSpot && (
                      <button
                        type="button"
                        onClick={() => handleStartRestaurants("spot", restaurantRadiusMeters)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-[12px] font-semibold text-white transition hover:bg-[#264b39]"
                      >
                        <Utensils size={14} /> Yes, restaurants near {selectedSpot.name} <ArrowRight size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartRestaurants("stay", restaurantRadiusMeters)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-[12px] font-semibold text-ink hover:bg-canvas"
                    >
                      <MapPin size={14} /> Restaurants near {selectedAccommodation.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStage("summary")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2 text-[12px] font-semibold text-forest hover:bg-canvas"
                    >
                      No, skip to summary
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Active Stage Body — strictly ONE category at a time */}
          <div className="p-4 sm:p-6">
            {/* STAGE 1: TOURIST SPOTS */}
            {stage === "spots" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {TOURIST_FILTERS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        aria-pressed={touristFilter === item.label}
                        onClick={() => { setTouristFilter(item.label); setShowAllSpots(false); }}
                        className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-semibold transition ${
                          touristFilter === item.label ? "bg-forest text-white" : "border border-line bg-white text-[#5d6860] hover:bg-canvas"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  {!touristLoading && !touristError && (
                    <span className="text-[11px] text-muted">{filteredTouristPlaces.length} places found</span>
                  )}
                </div>

                {touristLoading && <DiscoverySkeletonGrid count={4} label={`Finding places in ${activeDestination}...`} />}

                {!touristLoading && touristError && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3.5 text-[12px] text-[#8f4e3d]">
                    <span>{touristError}</span>
                    <button type="button" onClick={() => void loadTouristSpots(activeDestination, false)} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#8f4e3d] shadow-xs">
                      <RefreshCw size={12} /> Retry
                    </button>
                  </div>
                )}

                {!touristLoading && !touristError && filteredTouristPlaces.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-[#cbd6cb] bg-white p-8 text-center">
                    <p className="text-[13px] font-semibold text-ink">No places found for this category. Try another category or search.</p>
                    {touristFilter !== "All places" && (
                      <button type="button" onClick={() => setTouristFilter("All places")} className="mt-3 rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white">
                        Show all places
                      </button>
                    )}
                  </div>
                )}

                {!touristLoading && !touristError && visibleTouristPlaces.length > 0 && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {visibleTouristPlaces.map((place) => {
                        const isSelected = selectedSpot?.osmId === place.osmId;
                        const isSaved = savedSpots.some((s) => s.osmId === place.osmId);
                        const distText = formatDistance(place.distanceKm);
                        return (
                          <article
                            key={place.osmId}
                            className={`group flex flex-col justify-between overflow-hidden rounded-[20px] border bg-white transition ${
                              isSelected ? "border-forest ring-2 ring-forest/25" : "border-line shadow-soft hover:border-[#bdd0bf]"
                            }`}
                          >
                            <div>
                              <PlacePhoto
                                key={`${place.osmId}_${place.name}_${activeDestination}`}
                                place={place}
                                city={activeDestination}
                                kind="spot"
                                heightClass="h-[190px]"
                                scopeKey={`spots:${normalizedDest}`}
                              />
                              <div className="p-4">
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="font-display text-[16px] font-bold leading-snug text-ink">{place.name}</h3>
                                  {(isSelected || isSaved) && (
                                    <span className="shrink-0 rounded-full bg-forest px-2.5 py-0.5 text-[9px] font-bold text-white">
                                      {isSelected ? "Selected" : "In trip"}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="rounded-md bg-[#edf3ee] px-2 py-0.5 font-semibold text-forest">
                                    {formatCategoryLabel(place.category)}
                                  </span>
                                  {distText && <span className="text-muted">{distText} from center</span>}
                                </div>
                                <p className="mt-2 line-clamp-2 text-[12px] leading-5 text-[#56635a]">
                                  {buildPlaceDescription(place, activeDestination, "spot")}
                                </p>
                              </div>
                            </div>
                            <div className="flex gap-2 border-t border-line px-4 py-3">
                              <button
                                type="button"
                                onClick={() => setDetailModal({ place, kind: "spot", distanceLabel: distText ? `${distText} from center` : "" })}
                                className="flex-1 rounded-xl border border-line bg-white py-2 text-[11px] font-semibold text-ink hover:bg-canvas"
                              >
                                View details
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSelectSpot(place)}
                                className={`flex-1 rounded-xl py-2 text-[11px] font-semibold transition ${
                                  isSelected ? "bg-[#264b39] text-white" : "bg-forest text-white hover:bg-[#264b39]"
                                }`}
                              >
                                {isSelected ? "Selected ✓" : "Select this spot"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    {filteredTouristPlaces.length > 6 && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => setShowAllSpots((v) => !v)}
                          className="rounded-xl border border-line bg-white px-5 py-2 text-[11px] font-semibold text-forest hover:bg-canvas"
                        >
                          {showAllSpots ? "Show fewer places" : `Show more places (${filteredTouristPlaces.length - 6} more)`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* STAGE 3: NEARBY HOTELS & RESORTS */}
            {stage === "accommodation" && selectedSpot && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-ink">Hotels & Resorts near {selectedSpot.name}</h3>
                    <p className="text-[11px] text-muted">Sorted by distance from {selectedSpot.name}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DISTANCE_FILTERS.map((df) => (
                      <button
                        key={df.label}
                        type="button"
                        aria-pressed={distanceFilterMeters === df.meters}
                        onClick={() => handleDistanceFilterChange(df)}
                        className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                          distanceFilterMeters === df.meters ? "bg-forest text-white" : "border border-line bg-white text-[#5d6860] hover:bg-canvas"
                        }`}
                      >
                        {df.label}
                      </button>
                    ))}
                  </div>
                </div>

                {accommodationLoading && (
                  <DiscoverySkeletonGrid count={4} label={`Finding hotels & resorts near ${selectedSpot.name}...`} />
                )}

                {!accommodationLoading && accommodationError && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3.5 text-[12px] text-[#8f4e3d]">
                    <span>{accommodationError}</span>
                    <button type="button" onClick={() => void fetchNearbyAccommodations(selectedSpot, distanceFilterMeters)} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#8f4e3d] shadow-xs">
                      <RefreshCw size={12} /> Retry
                    </button>
                  </div>
                )}

                {!accommodationLoading && !accommodationError && nearbyAccommodations.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-[#cbd6cb] bg-white p-8 text-center">
                    <p className="text-[13px] font-semibold text-ink">
                      No accommodations found {activeDistanceFilter.label.toLowerCase()} of {selectedSpot.name}.
                    </p>
                    <p className="mt-1 text-[11px] text-muted">Try expanding your search radius or explore nearby restaurants.</p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {distanceFilterMeters < 25000 && (
                        <button
                          type="button"
                          onClick={() => handleDistanceFilterChange(DISTANCE_FILTERS[3])}
                          className="rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white"
                        >
                          Search any distance
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartRestaurants("spot", restaurantRadiusMeters)}
                        className="rounded-xl border border-line bg-white px-4 py-2 text-[11px] font-semibold text-ink"
                      >
                        Skip to restaurants
                      </button>
                    </div>
                  </div>
                )}

                {!accommodationLoading && !accommodationError && visibleStays.length > 0 && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {visibleStays.map((stay) => {
                        const isSelected = selectedAccommodation?.osmId === stay.osmId;
                        const distText = formatDistance(stay.distanceKm);
                        const distLabel = distText ? `${distText} from ${selectedSpot.name}` : "";
                        const mapsUrl = `https://www.openstreetmap.org/directions?to=${stay.latitude},${stay.longitude}`;
                        const bookingUrl = stay.website || `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(`${stay.name} ${activeDestination}`)}`;
                        return (
                          <article
                            key={stay.osmId}
                            className={`group flex flex-col justify-between overflow-hidden rounded-[20px] border bg-white transition ${
                              isSelected ? "border-forest ring-2 ring-forest/25" : "border-line shadow-soft hover:border-[#bdd0bf]"
                            }`}
                          >
                            <div>
                              <PlacePhoto
                                key={`${stay.osmId}_${stay.name}_${activeDestination}`}
                                place={stay}
                                city={activeDestination}
                                kind="accommodation"
                                heightClass="h-[180px]"
                                scopeKey={`stays:${selectedSpot.osmId}`}
                              />
                              <div className="p-4">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="font-display text-[16px] font-bold leading-snug text-ink">{stay.name}</h4>
                                  {stay.stars && (
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fdf5e6] px-2 py-0.5 text-[10px] font-bold text-[#9a631b]">
                                      <Star size={10} className="fill-current" /> {stay.stars}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="rounded-md bg-[#edf3ee] px-2 py-0.5 font-semibold text-forest">
                                    {formatCategoryLabel(stay.category)}
                                  </span>
                                  {distLabel && <span className="font-semibold text-ink">{distLabel}</span>}
                                </div>
                                <p className="mt-2.5 flex items-start gap-1.5 text-[11px] text-muted">
                                  <MapPin size={12} className="mt-0.5 shrink-0 text-forest" />
                                  <span>{stay.address || `${activeDestination} (${Number(stay.latitude).toFixed(4)}, ${Number(stay.longitude).toFixed(4)})`}</span>
                                </p>
                                <div className="mt-3 flex flex-wrap gap-3 text-[11px]">
                                  <a href={bookingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#003580] hover:underline">
                                    {stay.website ? "Property site" : "Check booking rates"} <ExternalLink size={10} />
                                  </a>
                                  <a href={mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-forest hover:underline">
                                    Map & directions <ExternalLink size={10} />
                                  </a>
                                </div>
                              </div>
                            </div>
                            <div className="flex gap-2 border-t border-line px-4 py-3">
                              <button
                                type="button"
                                onClick={() => setDetailModal({ place: stay, kind: "accommodation", distanceLabel: distLabel })}
                                className="flex-1 rounded-xl border border-line bg-white py-2 text-[11px] font-semibold text-ink hover:bg-canvas"
                              >
                                View details
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSelectAccommodation(stay)}
                                className={`flex-1 rounded-xl py-2 text-[11px] font-semibold transition ${
                                  isSelected ? "bg-[#264b39] text-white" : "bg-forest text-white hover:bg-[#264b39]"
                                }`}
                              >
                                {isSelected ? "Selected ✓" : "Select accommodation"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    {nearbyAccommodations.length > 6 && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => setShowAllStays((v) => !v)}
                          className="rounded-xl border border-line bg-white px-5 py-2 text-[11px] font-semibold text-forest hover:bg-canvas"
                        >
                          {showAllStays ? "Show fewer stays" : `Show more stays (${nearbyAccommodations.length - 6} more)`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* STAGE 4: NEARBY RESTAURANTS */}
            {stage === "restaurants" && restaurantRefPlace && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-ink">Restaurants near {restaurantRefPlace.name}</h3>
                    <p className="text-[11px] text-muted">Sorted by distance from {restaurantRefPlace.name}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedSpot && selectedAccommodation && (
                      <div className="flex rounded-full border border-line bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleRestaurantRefToggle("spot")}
                          className={`rounded-full px-3 py-1 font-semibold ${restaurantRefMode === "spot" ? "bg-forest text-white" : "text-muted"}`}
                        >
                          Near spot
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRestaurantRefToggle("stay")}
                          className={`rounded-full px-3 py-1 font-semibold ${restaurantRefMode === "stay" ? "bg-forest text-white" : "text-muted"}`}
                        >
                          Near stay
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {DISTANCE_FILTERS.map((df) => (
                        <button
                          key={df.label}
                          type="button"
                          aria-pressed={restaurantRadiusMeters === df.meters}
                          onClick={() => handleRestaurantRadiusChange(df)}
                          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                            restaurantRadiusMeters === df.meters ? "bg-forest text-white" : "border border-line bg-white text-[#5d6860] hover:bg-canvas"
                          }`}
                        >
                          {df.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {restaurantLoading && (
                  <DiscoverySkeletonGrid count={4} label={`Finding restaurants near ${restaurantRefPlace.name}...`} />
                )}

                {!restaurantLoading && restaurantError && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3.5 text-[12px] text-[#8f4e3d]">
                    <span>{restaurantError}</span>
                    <button type="button" onClick={() => void fetchNearbyRestaurants(restaurantRefPlace, restaurantRadiusMeters)} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#8f4e3d] shadow-xs">
                      <RefreshCw size={12} /> Retry
                    </button>
                  </div>
                )}

                {!restaurantLoading && !restaurantError && nearbyRestaurants.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-[#cbd6cb] bg-white p-8 text-center">
                    <p className="text-[13px] font-semibold text-ink">
                      No restaurants found {activeRestFilter.label.toLowerCase()} of {restaurantRefPlace.name}.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRestaurantRadiusChange(DISTANCE_FILTERS[3])}
                      className="mt-3 rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white"
                    >
                      Search any distance
                    </button>
                  </div>
                )}

                {!restaurantLoading && !restaurantError && visibleRestaurants.length > 0 && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {visibleRestaurants.map((rest) => {
                        const isSelected = selectedRestaurants.some((r) => r.osmId === rest.osmId);
                        const distText = formatDistance(rest.distanceKm);
                        const distLabel = distText ? `${distText} from ${restaurantRefPlace.name}` : "";
                        const mapsUrl = `https://www.openstreetmap.org/directions?to=${rest.latitude},${rest.longitude}`;
                        const cuisineLabel = formatCuisineLabel(rest.cuisine);
                        return (
                          <article
                            key={rest.osmId}
                            className={`group flex flex-col justify-between overflow-hidden rounded-[20px] border bg-white transition ${
                              isSelected ? "border-forest ring-2 ring-forest/25" : "border-line shadow-soft hover:border-[#bdd0bf]"
                            }`}
                          >
                            <div>
                              <PlacePhoto
                                key={`${rest.osmId}_${rest.name}_${activeDestination}`}
                                place={rest}
                                city={activeDestination}
                                kind="restaurant"
                                heightClass="h-[175px]"
                                scopeKey={`rest:${restaurantRefPlace.osmId}`}
                              />
                              <div className="p-4">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="font-display text-[16px] font-bold leading-snug text-ink">{rest.name}</h4>
                                  {rest.stars && (
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fdf5e6] px-2 py-0.5 text-[10px] font-bold text-[#9a631b]">
                                      <Star size={10} className="fill-current" /> {rest.stars}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="rounded-md bg-[#fbf0e5] px-2 py-0.5 font-semibold text-[#9c5332]">
                                    {cuisineLabel || formatCategoryLabel(rest.category)}
                                  </span>
                                  {distLabel && <span className="font-semibold text-ink">{distLabel}</span>}
                                </div>
                                <p className="mt-2.5 flex items-start gap-1.5 text-[11px] text-muted">
                                  <MapPin size={12} className="mt-0.5 shrink-0 text-forest" />
                                  <span>{rest.address || `${activeDestination} (${Number(rest.latitude).toFixed(4)}, ${Number(rest.longitude).toFixed(4)})`}</span>
                                </p>
                                <div className="mt-3 flex flex-wrap gap-3 text-[11px]">
                                  <a href={mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-forest hover:underline">
                                    Map & directions <ExternalLink size={10} />
                                  </a>
                                  {rest.website && (
                                    <a href={rest.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#355870] hover:underline">
                                      Website <ExternalLink size={10} />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex gap-2 border-t border-line px-4 py-3">
                              <button
                                type="button"
                                onClick={() => setDetailModal({ place: rest, kind: "restaurant", distanceLabel: distLabel })}
                                className="flex-1 rounded-xl border border-line bg-white py-2 text-[11px] font-semibold text-ink hover:bg-canvas"
                              >
                                View details
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSelectRestaurant(rest)}
                                className={`flex-1 rounded-xl py-2 text-[11px] font-semibold transition ${
                                  isSelected ? "bg-[#264b39] text-white" : "bg-forest text-white hover:bg-[#264b39]"
                                }`}
                              >
                                {isSelected ? "Selected ✓" : "Select restaurant"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      {nearbyRestaurants.length > 6 && (
                        <button
                          type="button"
                          onClick={() => setShowAllRestaurants((v) => !v)}
                          className="rounded-xl border border-line bg-white px-4 py-2 text-[11px] font-semibold text-forest hover:bg-canvas"
                        >
                          {showAllRestaurants ? "Show fewer restaurants" : `Show more restaurants (${nearbyRestaurants.length - 6} more)`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStage("summary")}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-forest px-5 py-2.5 text-[12px] font-semibold text-white hover:bg-[#264b39]"
                      >
                        Continue to trip summary <ArrowRight size={14} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* STAGE 5: SUMMARY & ROUTE PLANNING */}
            {stage === "summary" && (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Primary Spot</p>
                    <p className="mt-1.5 font-display text-[15px] font-bold text-ink">{selectedSpot?.name || "None selected"}</p>
                    <button type="button" onClick={() => setStage("spots")} className="mt-2 text-[11px] font-semibold text-forest hover:underline">
                      Change spot
                    </button>
                  </div>
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Accommodation</p>
                    <p className="mt-1.5 font-display text-[15px] font-bold text-ink">{selectedAccommodation?.name || "Not selected"}</p>
                    <button type="button" onClick={() => handleStartAccommodations(distanceFilterMeters)} className="mt-2 text-[11px] font-semibold text-forest hover:underline">
                      {selectedAccommodation ? "Change stay" : "Find nearby stays"}
                    </button>
                  </div>
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Restaurants</p>
                    <p className="mt-1.5 font-display text-[15px] font-bold text-ink">
                      {selectedRestaurants.length > 0 ? selectedRestaurants.map((r) => r.name).join(", ") : "None selected"}
                    </p>
                    <button type="button" onClick={() => handleStartRestaurants("spot", restaurantRadiusMeters)} className="mt-2 text-[11px] font-semibold text-forest hover:underline">
                      {selectedRestaurants.length > 0 ? "Edit restaurants" : "Find nearby restaurants"}
                    </button>
                  </div>
                </div>

                {routeStops.length >= 2 && (
                  <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-[14px] font-bold text-ink">Driving route between your selected places</h4>
                        <p className="text-[11px] text-muted">{routeStops.map((s) => s.name).join(" → ")}</p>
                      </div>
                      <button
                        type="button"
                        onClick={handlePlanRoute}
                        disabled={routeLoading}
                        className="rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white disabled:opacity-60"
                      >
                        {routeLoading ? "Planning route..." : "Plan My Route"}
                      </button>
                    </div>
                    {routeError && <p role="alert" className="mt-3 rounded-xl bg-[#fbf0e5] px-4 py-3 text-[11px] text-[#9b5b4b]">{routeError}</p>}
                    {routeResult && (
                      <div className="mt-4 space-y-3 border-t border-line pt-4">
                        <p className="text-[12px] text-muted">
                          Total distance: <strong className="text-ink">{routeResult.route.totalDistanceKm} km</strong> · Estimated driving time:{" "}
                          <strong className="text-ink">{routeResult.route.totalDurationFormatted}</strong>
                        </p>
                        <TouristRouteMap places={routeStops} geometry={routeResult.route.geometry} />
                        {Array.isArray(routeResult.legs) && routeResult.legs.length > 0 && (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {routeResult.legs.map((leg, legIdx) => (
                              <div key={`${leg.from}-${leg.to}-${legIdx}`} className="rounded-xl border border-line bg-[#fafbf9] px-3 py-2 text-[11px]">
                                <p className="font-semibold text-ink">{legIdx + 1}. {leg.from} → {leg.to}</p>
                                <p className="mt-0.5 text-muted">
                                  {leg.distanceKm != null ? `${leg.distanceKm} km` : ""}
                                  {leg.durationFormatted ? ` · ${leg.durationFormatted}` : ""}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Conversational follow-up bar */}
          <form onSubmit={handleChatSubmit} className="border-t border-line bg-white px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2 rounded-xl border border-[#dfe5de] bg-[#fbfcfa] p-1.5">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={selectedSpot
                  ? `Ask for hotels, restaurants near ${selectedSpot.name}, or change spot...`
                  : `Type a destination or select a tourist spot in ${activeDestination}...`}
                className="h-9 min-w-0 flex-1 bg-transparent px-3 text-[12px] text-ink outline-none placeholder:text-[#9fa79f]"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="rounded-lg bg-forest px-3.5 py-2 text-[11px] font-semibold text-white disabled:opacity-45"
              >
                Ask
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Details modal */}
      <PlaceDetailsModal
        place={detailModal?.place}
        city={activeDestination}
        kind={detailModal?.kind}
        scopeKey={detailModal?.kind === "spot"
          ? `spots:${normalizedDest}`
          : detailModal?.kind === "accommodation"
            ? `stays:${selectedSpot?.osmId || normalizedDest}`
            : `rest:${restaurantRefPlace?.osmId || normalizedDest}`}
        distanceLabel={detailModal?.distanceLabel}
        onClose={() => setDetailModal(null)}
        onPrimaryAction={
          detailModal?.kind === "spot"
            ? handleSelectSpot
            : detailModal?.kind === "accommodation"
              ? handleSelectAccommodation
              : toggleSelectRestaurant
        }
        primaryLabel={
          detailModal?.kind === "spot"
            ? (selectedSpot?.osmId === detailModal?.place?.osmId ? "Selected ✓" : "Select this spot")
            : detailModal?.kind === "accommodation"
              ? (selectedAccommodation?.osmId === detailModal?.place?.osmId ? "Selected ✓" : "Select accommodation")
              : (selectedRestaurants.some((r) => r.osmId === detailModal?.place?.osmId) ? "Selected ✓" : "Select restaurant")
        }
        isSelected={
          detailModal?.kind === "spot"
            ? selectedSpot?.osmId === detailModal?.place?.osmId
            : detailModal?.kind === "accommodation"
              ? selectedAccommodation?.osmId === detailModal?.place?.osmId
              : selectedRestaurants.some((r) => r.osmId === detailModal?.place?.osmId)
        }
      />
    </div>
  );
}
