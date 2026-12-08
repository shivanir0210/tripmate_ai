import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, BedDouble, CalendarDays, Check, CheckCircle2, CircleAlert,
  Clock, CloudSun, Compass, CreditCard, MapPin, Plus, ReceiptText,
  Sparkles, Ticket, TrainFront, Users, Utensils, Wallet,
} from "lucide-react";
import {
  currencyForDestination, expenseInrAmount, formatMoney, memberInitials, memberName,
} from "../expense-utils.js";
import { resolveDestination, searchTouristPlaces } from "../services/destinationPlacesService.js";
import {
  claimUniqueImageCandidate, evictFailedImageUrl, getPlaceImageCandidates,
} from "../services/imageService.js";

const COVER_PALETTES = [
  { grad: "from-[#214635] via-[#2f5d48] to-[#568168]", pill: "bg-white/95 text-[#274b39]" },
  { grad: "from-[#1e3c4f] via-[#2c5670] to-[#4c7b96]", pill: "bg-white/95 text-[#22465b]" },
  { grad: "from-[#543726] via-[#785038] to-[#a37252]", pill: "bg-white/95 text-[#5b3b28]" },
  { grad: "from-[#3a3356] via-[#514775] to-[#776a9e]", pill: "bg-white/95 text-[#3e365c]" },
  { grad: "from-[#2e4730] via-[#456747] to-[#6d8e6b]", pill: "bg-white/95 text-[#2e4730]" },
];

function hashString(input = "") {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function extractCityName(destination = "") {
  return String(destination || "").split(",")[0].trim();
}

export function deriveTripPhase(trip) {
  if (!trip) return "UPCOMING";
  const rawStatus = String(trip.status || "").trim().toUpperCase();
  if (rawStatus === "COMPLETED") return "COMPLETED";
  const todayIso = new Date().toLocaleDateString("en-CA");
  const start = trip.startDate ? String(trip.startDate).slice(0, 10) : "";
  const end = trip.endDate ? String(trip.endDate).slice(0, 10) : "";
  if (end && end < todayIso) return "COMPLETED";
  if (start && start <= todayIso && (!end || end >= todayIso)) return "ONGOING";
  return "UPCOMING";
}

export function tripPhaseMeta(phase) {
  if (phase === "ONGOING") {
    return {
      label: "Ongoing",
      dotClass: "bg-[#2f7d4f]",
      badgeClass: "bg-[#eaf5ee] text-[#225c39] border-[#c8e3d1]",
    };
  }
  if (phase === "COMPLETED") {
    return {
      label: "Completed",
      dotClass: "bg-[#566473]",
      badgeClass: "bg-[#eef2f6] text-[#3a4958] border-[#d6dfe8]",
    };
  }
  return {
    label: "Upcoming",
    dotClass: "bg-[#b66d32]",
    badgeClass: "bg-[#fdf3e7] text-[#8a4f1f] border-[#efd6ba]",
  };
}

export function resolveCompletedSettlementInfo(trip, balanceEntry, tripExpenses = [], currentUserEmail = "") {
  if (!balanceEntry || balanceEntry.status !== "ready" || !balanceEntry.data) {
    return {
      state: "UNAVAILABLE",
      badge: "Settlement not available yet",
      badgeClass: "bg-[#f3f5f3] text-[#556157] border-[#dde2dd]",
      detail: trip?.backendTripId
        ? "Open expenses to sync settlement details."
        : "Sync trip expenses to view settlements.",
      actionLabel: "View settlement",
      totalOpenInr: 0,
      viewerNetInr: null,
    };
  }

  const data = balanceEntry.data;
  const suggestions = Array.isArray(data.settlementSuggestions) ? data.settlementSuggestions : [];
  const totalOpenInr = suggestions.reduce((sum, item) => sum + Number(item.amountInr || 0), 0);

  let viewerNetInr = null;
  const targetEmail = String(currentUserEmail || "").trim().toLowerCase();
  if (targetEmail && data.memberBalancesInr) {
    const matchedEntry = Object.entries(data.memberBalancesInr)
      .find(([member]) => member.trim().toLowerCase() === targetEmail);
    if (matchedEntry) {
      viewerNetInr = Number(matchedEntry[1]);
    }
  }

  if (suggestions.length > 0 && totalOpenInr > 0.005) {
    let detail = `${formatMoney(totalOpenInr, "INR")} pending across group`;
    if (viewerNetInr != null && viewerNetInr < -0.005) {
      detail = `You owe ${formatMoney(Math.abs(viewerNetInr), "INR")}`;
    } else if (viewerNetInr != null && viewerNetInr > 0.005) {
      detail = `Owed to you: ${formatMoney(viewerNetInr, "INR")}`;
    }
    return {
      state: "DUE",
      badge: "Settlement due",
      badgeClass: "bg-[#fbf0e5] text-[#9b5b4b] border-[#ebd0be]",
      detail,
      actionLabel: "Settle up",
      totalOpenInr,
      viewerNetInr,
    };
  }

  return {
    state: "SETTLED",
    badge: "Settled",
    badgeClass: "bg-[#eaf2ec] text-forest border-[#cbe0cf]",
    detail: tripExpenses.length > 0
      ? "All balances cleared · ₹0.00 due"
      : "No shared balances due",
    actionLabel: "View settlement",
    totalOpenInr: 0,
    viewerNetInr,
  };
}

export function DestinationCover({
  trip,
  heightClass = "h-[154px]",
  scopeKey = "dashboard-trips",
  children,
}) {
  const destination = extractCityName(trip?.destination || "");
  const palette = COVER_PALETTES[hashString(destination || String(trip?.id || "")) % COVER_PALETTES.length];
  const placeProbe = useMemo(() => ({
    name: destination || "Travel destination",
    category: "attraction",
    osmId: `trip-${trip?.id || destination}`,
  }), [destination, trip?.id]);
  const rejectedRef = useRef(new Set());
  const [candidates, setCandidates] = useState([]);
  const [activeUrl, setActiveUrl] = useState(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    rejectedRef.current = new Set();
    setImgLoaded(false);

    const seeded = [];
    if (typeof trip?.image === "string" && /^https?:\/\//i.test(trip.image) && !trip.image.includes("photo-1501785888041-af3ef285b470")) {
      seeded.push(trip.image.trim());
    }
    if (trip?.selectedSpot?.imageSource && typeof trip?.selectedSpot?.image === "string" && /^https?:\/\//i.test(trip.selectedSpot.image)) {
      if (!seeded.includes(trip.selectedSpot.image.trim())) seeded.push(trip.selectedSpot.image.trim());
    }

    if (!destination) {
      setCandidates(seeded);
      setActiveUrl(claimUniqueImageCandidate(scopeKey, String(trip?.id || "notrip"), seeded, rejectedRef.current));
      return () => controller.abort();
    }

    getPlaceImageCandidates(placeProbe, trip?.country || "", { signal: controller.signal })
      .then((urls) => {
        if (controller.signal.aborted) return;
        const merged = [...seeded];
        for (const u of urls || []) {
          if (u && !merged.includes(u)) merged.push(u);
        }
        setCandidates(merged);
        setActiveUrl(claimUniqueImageCandidate(scopeKey, String(trip?.id || destination), merged, rejectedRef.current));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCandidates(seeded);
        setActiveUrl(claimUniqueImageCandidate(scopeKey, String(trip?.id || destination), seeded, rejectedRef.current));
      });

    return () => controller.abort();
  }, [destination, trip?.id, trip?.country, trip?.image, trip?.selectedSpot?.image, trip?.selectedSpot?.imageSource, scopeKey, placeProbe]);

  return (
    <div className={`relative w-full overflow-hidden bg-gradient-to-br ${palette.grad} ${heightClass}`}>
      {/* Deterministic illustrative skyline/horizon backdrop when loading or unavailable */}
      <svg
        viewBox="0 0 360 140"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
        preserveAspectRatio="none"
      >
        <circle cx="292" cy="34" r="22" fill="#ffffff" fillOpacity="0.35" />
        <path d="M0 112L58 64L108 98L178 46L242 94L296 62L360 110V140H0V112Z" fill="#0d1b14" fillOpacity="0.45" />
        <path d="M0 124L84 90L154 118L228 84L312 116L360 98V140H0V124Z" fill="#0d1b14" fillOpacity="0.35" />
      </svg>

      {activeUrl && (
        <img
          key={activeUrl}
          src={activeUrl}
          alt={destination || "Trip destination"}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setImgLoaded(true)}
          onError={() => {
            setImgLoaded(false);
            evictFailedImageUrl(placeProbe, trip?.country || "", activeUrl);
            rejectedRef.current.add(activeUrl);
            setActiveUrl(claimUniqueImageCandidate(scopeKey, String(trip?.id || destination), candidates, rejectedRef.current));
          }}
          className={`absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.03] ${imgLoaded ? "opacity-100" : "opacity-0"}`}
        />
      )}

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101d17]/82 via-[#101d17]/22 to-black/15" />
      {children}
    </div>
  );
}

function DashboardPlaceThumb({ place, city, scopeKey }) {
  const placeKey = `${place?.osmId || ""}_${place?.name || ""}`;
  const palette = COVER_PALETTES[hashString(place?.name || city || "") % COVER_PALETTES.length];
  const rejectedRef = useRef(new Set());
  const [candidates, setCandidates] = useState([]);
  const [activeUrl, setActiveUrl] = useState(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    rejectedRef.current = new Set();
    setImgLoaded(false);

    getPlaceImageCandidates(place, city, { signal: controller.signal })
      .then((urls) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(urls) ? urls : [];
        setCandidates(list);
        setActiveUrl(claimUniqueImageCandidate(scopeKey, placeKey, list, rejectedRef.current));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCandidates([]);
        setActiveUrl(null);
      });

    return () => controller.abort();
  }, [place, city, scopeKey, placeKey]);

  const categoryLabel = String(place?.category || "attraction").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className={`relative h-[118px] w-full overflow-hidden bg-gradient-to-br ${palette.grad}`}>
      <svg viewBox="0 0 240 100" fill="none" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-25">
        <circle cx="192" cy="26" r="14" fill="#ffffff" fillOpacity="0.4" />
        <path d="M0 84L44 48L92 74L146 38L204 72L240 52V100H0V84Z" fill="#0d1b14" fillOpacity="0.4" />
      </svg>
      {activeUrl && (
        <img
          key={activeUrl}
          src={activeUrl}
          alt={place?.name || "Tourist attraction"}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setImgLoaded(true)}
          onError={() => {
            setImgLoaded(false);
            evictFailedImageUrl(place, city, activeUrl);
            rejectedRef.current.add(activeUrl);
            setActiveUrl(claimUniqueImageCandidate(scopeKey, placeKey, candidates, rejectedRef.current));
          }}
          className={`absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
      <span className="absolute bottom-2.5 left-2.5 z-10 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-forest shadow-xs">
        {categoryLabel}
      </span>
    </div>
  );
}

function DashboardSectionHeader({ eyebrow, title, count, actionLabel, onAction }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
      <div>
        {eyebrow && <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{eyebrow}</p>}
        <div className="flex items-center gap-2">
          <h3 className="font-display text-[19px] font-bold leading-tight tracking-[-0.025em] text-ink">{title}</h3>
          {count != null && (
            <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-bold text-ink">
              {count}
            </span>
          )}
        </div>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-3 text-[11px] font-semibold text-forest transition hover:border-[#bdd0bf] hover:bg-canvas"
        >
          {actionLabel} <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
}

function AvatarStack({ members = [] }) {
  const palettes = [
    "bg-[#f8e5d7] text-[#a66a43]",
    "bg-[#dce9df] text-[#42634e]",
    "bg-[#dce8f2] text-[#4c6e8d]",
    "bg-[#eae2f3] text-[#76618f]",
  ];
  return (
    <div className="flex items-center -space-x-2">
      {members.slice(0, 3).map((person, i) => (
        <span
          key={`${person}-${i}`}
          title={memberName(person)}
          className={`${palettes[i % palettes.length]} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white text-[9px] font-bold`}
        >
          {memberInitials(person)}
        </span>
      ))}
      {members.length > 3 && (
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-[#eef1ee] text-[9px] font-bold text-ink">
          +{members.length - 3}
        </span>
      )}
    </div>
  );
}

function DashboardTripCard({
  trip,
  phase,
  settlementInfo,
  onSelectTrip,
  onOpenSettlements,
}) {
  const meta = tripPhaseMeta(phase);
  const tripCurrency = trip.currency || currencyForDestination(trip.destination, trip.country);
  const spentValue = Number(trip.spent) || 0;
  const ratio = trip.budget > 0 ? Math.min(100, Math.round((spentValue / trip.budget) * 100)) : 0;
  const members = Array.isArray(trip.members) ? trip.members : [];

  const handleCardKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectTrip(trip);
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`Open ${trip.destination} trip details`}
      onClick={() => onSelectTrip(trip)}
      onKeyDown={handleCardKeyDown}
      className="group flex min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-[20px] border border-line bg-white shadow-soft transition hover:-translate-y-0.5 hover:border-[#bdd0bf] focus-visible:outline-2 focus-visible:outline-[#6f9576]"
    >
      <div>
        <DestinationCover trip={trip} heightClass="h-[146px]" scopeKey="dashboard-trips">
          <div className="absolute left-3.5 right-3.5 top-3.5 flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold shadow-xs ${meta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
              {meta.label}
            </span>
            <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
              {trip.days} {trip.days === 1 ? "day" : "days"}
            </span>
          </div>
          <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
            <p className="flex items-center gap-1 text-[11px] text-white/85">
              <CalendarDays size={12} /> {trip.dates}
            </p>
            <h4 className="mt-0.5 truncate font-display text-[19px] font-bold tracking-[-0.02em]">
              {trip.destination}
            </h4>
          </div>
        </DestinationCover>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <AvatarStack members={members} />
            <span className="text-[11px] font-medium text-muted">
              {members.length} {members.length === 1 ? "member" : "members"}
            </span>
          </div>

          <div className="rounded-xl border border-line bg-[#fafbf9] p-3">
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-muted">Budget</span>
              <span className="font-semibold tabular-nums text-ink">
                {formatMoney(spentValue, tripCurrency)}{" "}
                <span className="font-normal text-muted">/ {formatMoney(trip.budget, tripCurrency)}</span>
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e6ece6]">
              <span
                className={`block h-full rounded-full ${ratio > 85 ? "bg-[#cf805e]" : "bg-[#5f916c]"}`}
                style={{ width: `${ratio}%` }}
              />
            </div>
          </div>

          {phase === "COMPLETED" && settlementInfo && (
            <div className="rounded-xl border border-line bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${settlementInfo.badgeClass}`}>
                  {settlementInfo.state === "SETTLED" && <CheckCircle2 size={11} />}
                  {settlementInfo.state === "DUE" && <CircleAlert size={11} />}
                  {settlementInfo.badge}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] font-medium text-ink">{settlementInfo.detail}</p>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectTrip(trip);
          }}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-line bg-white px-3 py-2 text-[11px] font-semibold text-ink transition hover:bg-canvas"
        >
          View trip
        </button>
        {phase === "COMPLETED" && settlementInfo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSettlements(trip);
            }}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-3 py-2 text-[11px] font-semibold transition ${
              settlementInfo.state === "DUE"
                ? "bg-forest text-white hover:bg-[#264b39]"
                : "border border-[#cbe0cf] bg-[#edf5ef] text-forest hover:bg-[#e1efe4]"
            }`}
          >
            {settlementInfo.actionLabel}
          </button>
        )}
      </div>
    </article>
  );
}

function loadChecklistEntries() {
  try {
    const raw = JSON.parse(localStorage.getItem("tripmate-checklist-entries"));
    if (Array.isArray(raw)) return raw.filter((item) => item && typeof item.label === "string");
  } catch {}
  return ["Book your flights", "Pick your first dinner", "Check passport expiry"].map((label) => ({ label, done: false }));
}

export default function Dashboard({
  trips,
  expenses,
  balancesByTripId = {},
  pendingInvites = [],
  userProfile,
  setActive,
  onNewTrip,
  onAddExpense,
  onSelectTrip,
  onOpenSettlements,
  onOpenDiscoverForTrip,
}) {
  const [checklist, setChecklist] = useState(loadChecklistEntries);
  const toggleChecklist = (index) => setChecklist((current) => {
    const next = current.map((item, i) => (i === index ? { ...item, done: !item.done } : item));
    localStorage.setItem("tripmate-checklist-entries", JSON.stringify(next));
    return next;
  });

  const currentUserEmail = userProfile?.email || "";
  const firstName = userProfile?.displayName ? userProfile.displayName.split(" ")[0] : "Traveler";

  const groupedTrips = useMemo(() => {
    const ongoing = [];
    const upcoming = [];
    const completed = [];
    for (const trip of trips) {
      const phase = deriveTripPhase(trip);
      if (phase === "ONGOING") ongoing.push(trip);
      else if (phase === "COMPLETED") completed.push(trip);
      else upcoming.push(trip);
    }
    upcoming.sort((a, b) => (a.startDate || "9999").localeCompare(b.startDate || "9999"));
    completed.sort((a, b) => (b.endDate || "").localeCompare(a.endDate || ""));
    return { ongoing, upcoming, completed };
  }, [trips]);

  const completedSettlementsMap = useMemo(() => {
    const map = {};
    for (const trip of groupedTrips.completed) {
      const tripExpenses = expenses.filter((e) => e.tripId === trip.id);
      map[trip.id] = resolveCompletedSettlementInfo(
        trip,
        balancesByTripId[trip.id],
        tripExpenses,
        currentUserEmail,
      );
    }
    return map;
  }, [groupedTrips.completed, balancesByTripId, expenses, currentUserEmail]);

  const outstandingSettlementTrips = useMemo(() => {
    const items = [];
    for (const trip of trips) {
      const entry = balancesByTripId[trip.id];
      if (!entry || entry.status !== "ready" || !entry.data) continue;
      const tripExpenses = expenses.filter((e) => e.tripId === trip.id);
      const info = resolveCompletedSettlementInfo(trip, entry, tripExpenses, currentUserEmail);
      if (info.state === "DUE") {
        items.push({ trip, info });
      }
    }
    return items;
  }, [trips, balancesByTripId, expenses, currentUserEmail]);

  const unfinishedChecklist = checklist
    .map((item, idx) => ({ ...item, idx }))
    .filter((item) => !item.done);

  const discoverSourceTrip = groupedTrips.ongoing[0] || groupedTrips.upcoming[0] || groupedTrips.completed[0] || null;
  const discoverDest = extractCityName(discoverSourceTrip?.destination || "");
  const [discoverPlaces, setDiscoverPlaces] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState("");

  useEffect(() => {
    if (!discoverDest) {
      setDiscoverPlaces([]);
      setDiscoverLoading(false);
      setDiscoverError("");
      return;
    }
    const controller = new AbortController();
    setDiscoverLoading(true);
    setDiscoverError("");

    resolveDestination(discoverDest, { signal: controller.signal })
      .then((loc) => {
        if (controller.signal.aborted) return null;
        return searchTouristPlaces(loc.destination || discoverDest, {
          latitude: loc.latitude,
          longitude: loc.longitude,
          radiusMeters: 10000,
        }, { signal: controller.signal });
      })
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        const list = Array.isArray(res.places) ? res.places.slice(0, 3) : [];
        setDiscoverPlaces(list);
      })
      .catch((err) => {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setDiscoverPlaces([]);
        setDiscoverError(err?.message || "Could not load attractions right now.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiscoverLoading(false);
      });

    return () => controller.abort();
  }, [discoverDest]);

  const groupSpendInr = expenses.reduce((sum, item) => sum + expenseInrAmount(item), 0);
  const nextUpcoming = groupedTrips.upcoming.find((t) => t.startDate);
  const daysUntil = nextUpcoming
    ? Math.max(0, Math.ceil((new Date(`${nextUpcoming.startDate}T00:00:00`) - new Date(new Date().toDateString())) / 86400000))
    : null;
  const completedDueCount = groupedTrips.completed.filter((t) => completedSettlementsMap[t.id]?.state === "DUE").length;

  const categoryIcons = { "Food & drink": Utensils, Stay: BedDouble, Transport: TrainFront, Activities: Ticket };
  const categoryColors = {
    "Food & drink": "bg-[#fbf0e5] text-[#b77b45]",
    Stay: "bg-[#ece8f5] text-[#78689a]",
    Transport: "bg-[#e7eff5] text-[#6186a1]",
    Activities: "bg-[#eaf2e9] text-[#648269]",
  };

  return (
    <div className="mx-auto max-w-[1250px] px-5 py-7 md:px-8 md:py-9">
      {/* Greeting & Primary Actions */}
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[12px] text-muted">
            {new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date())}
            <CloudSun size={15} className="text-[#c89461]" />
          </p>
          <h2 className="font-display text-[28px] font-bold leading-tight tracking-[-0.035em] text-ink sm:text-[32px]">
            Good day, {firstName} <span>✦</span>
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            Track ongoing adventures, upcoming departures, and post-trip settlements in one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActive("AI planner")}
            className="flex h-10 items-center gap-2 rounded-xl border border-[#dce7dc] bg-white px-3.5 text-[12px] font-semibold text-forest shadow-sm transition hover:bg-mint"
          >
            <Sparkles size={15} /> Plan with AI
          </button>
          <button
            type="button"
            onClick={onNewTrip}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-forest px-4 text-[12px] font-semibold text-white shadow-sm transition hover:bg-[#264b39]"
          >
            <Plus size={15} /> New trip
          </button>
        </div>
      </div>

      {/* Compact Status Summary Strip */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            label: "ONGOING TRIPS",
            value: String(groupedTrips.ongoing.length).padStart(2, "0"),
            sub: groupedTrips.ongoing[0]?.destination || "No active trip today",
            icon: Compass,
            color: "bg-[#eaf5ee] text-[#225c39]",
          },
          {
            label: "UPCOMING TRIPS",
            value: String(groupedTrips.upcoming.length).padStart(2, "0"),
            sub: daysUntil != null
              ? `${nextUpcoming.destination} in ${daysUntil}d`
              : "None scheduled",
            icon: CalendarDays,
            color: "bg-[#fdf3e7] text-[#a66a43]",
          },
          {
            label: "COMPLETED TRIPS",
            value: String(groupedTrips.completed.length).padStart(2, "0"),
            sub: completedDueCount > 0
              ? `${completedDueCount} settlement${completedDueCount === 1 ? "" : "s"} due`
              : groupedTrips.completed.length > 0
                ? "Check settlement status"
                : "No past trips yet",
            icon: CheckCircle2,
            color: "bg-[#eef2f6] text-[#3a4958]",
          },
          {
            label: "GROUP SPEND (INR)",
            value: formatMoney(groupSpendInr, "INR"),
            sub: `${expenses.length} synced expense${expenses.length === 1 ? "" : "s"}`,
            icon: Wallet,
            color: "bg-[#f6ede4] text-[#b27d4f]",
          },
        ].map(({ label, value, sub, icon: Icon, color }) => (
          <div key={label} className="flex min-h-[120px] min-w-0 flex-col justify-between rounded-[16px] border border-line bg-white p-4 shadow-soft sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon size={15} /></span>
            </div>
            <p className="mt-2.5 truncate font-display text-[22px] font-bold leading-tight tracking-[-0.03em] tabular-nums text-ink sm:text-[24px]">
              {value}
            </p>
            <p className="mt-1 truncate text-[11px] text-muted">{sub}</p>
          </div>
        ))}
      </div>

      {/* Main Content + Focused Side Rail */}
      <div className="grid gap-8 lg:grid-cols-[1.65fr_1fr]">
        <div className="min-w-0 space-y-8">
          {trips.length === 0 ? (
            <section className="rounded-[20px] border border-dashed border-[#cbd6cb] bg-white p-10 text-center shadow-soft">
              <MapPin size={26} className="mx-auto text-forest" />
              <h3 className="mt-3 font-display text-[19px] font-bold text-ink">No trips planned yet</h3>
              <p className="mx-auto mt-1 max-w-[400px] text-[12px] text-muted">
                Create your first trip to organize ongoing, upcoming, and completed adventures with shared expenses.
              </p>
              <button
                type="button"
                onClick={onNewTrip}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2.5 text-[12px] font-semibold text-white"
              >
                <Plus size={14} /> Plan your first trip
              </button>
            </section>
          ) : (
            <>
              {/* ONGOING TRIPS */}
              <section aria-labelledby="dash-ongoing-heading">
                <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">ACTIVE NOW</p>
                    <div className="flex items-center gap-2">
                      <h3 id="dash-ongoing-heading" className="font-display text-[19px] font-bold tracking-[-0.025em] text-ink">Ongoing trips</h3>
                      <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-bold text-ink">{groupedTrips.ongoing.length}</span>
                    </div>
                  </div>
                  <button type="button" onClick={() => setActive("My trips")} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-3 text-[11px] font-semibold text-forest hover:bg-canvas">
                    All trips <ArrowRight size={13} />
                  </button>
                </div>
                {groupedTrips.ongoing.length > 0 ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {groupedTrips.ongoing.map((trip) => (
                      <DashboardTripCard
                        key={trip.id}
                        trip={trip}
                        phase="ONGOING"
                        onSelectTrip={onSelectTrip}
                        onOpenSettlements={onOpenSettlements}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-2xl border border-dashed border-line bg-white/75 px-4 py-4 text-[12px] text-muted">
                    No ongoing trips right now. Your upcoming trips appear below.
                  </p>
                )}
              </section>

              {/* UPCOMING TRIPS */}
              <section aria-labelledby="dash-upcoming-heading">
                <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">ON THE CALENDAR</p>
                    <div className="flex items-center gap-2">
                      <h3 id="dash-upcoming-heading" className="font-display text-[19px] font-bold tracking-[-0.025em] text-ink">Upcoming trips</h3>
                      <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-bold text-ink">{groupedTrips.upcoming.length}</span>
                    </div>
                  </div>
                </div>
                {groupedTrips.upcoming.length > 0 ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {groupedTrips.upcoming.map((trip) => (
                      <DashboardTripCard
                        key={trip.id}
                        trip={trip}
                        phase="UPCOMING"
                        onSelectTrip={onSelectTrip}
                        onOpenSettlements={onOpenSettlements}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-white/75 px-4 py-4 text-[12px] text-muted">
                    <span>No upcoming trips scheduled yet.</span>
                    <button type="button" onClick={onNewTrip} className="font-semibold text-forest hover:underline">
                      + Add trip
                    </button>
                  </div>
                )}
              </section>

              {/* COMPLETED TRIPS */}
              <section aria-labelledby="dash-completed-heading">
                <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">PAST TRIPS & SETTLEMENTS</p>
                    <div className="flex items-center gap-2">
                      <h3 id="dash-completed-heading" className="font-display text-[19px] font-bold tracking-[-0.025em] text-ink">Completed trips</h3>
                      <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-bold text-ink">{groupedTrips.completed.length}</span>
                    </div>
                  </div>
                </div>
                {groupedTrips.completed.length > 0 ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {groupedTrips.completed.map((trip) => (
                      <DashboardTripCard
                        key={trip.id}
                        trip={trip}
                        phase="COMPLETED"
                        settlementInfo={completedSettlementsMap[trip.id]}
                        onSelectTrip={onSelectTrip}
                        onOpenSettlements={onOpenSettlements}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-2xl border border-dashed border-line bg-white/75 px-4 py-4 text-[12px] text-muted">
                    Completed trips and their settlement statuses will appear here once travel dates end or a trip is marked completed.
                  </p>
                )}
              </section>
            </>
          )}

          {/* DISCOVER PLACES */}
          <section aria-labelledby="dash-discover-heading">
            <DashboardSectionHeader
              eyebrow={discoverDest ? `EXPLORE ${discoverDest.toUpperCase()}` : "DISCOVER PLACES"}
              title={discoverDest ? `Discover places in ${discoverDest}` : "Discover places"}
              actionLabel="Discover places"
              onAction={() => {
                if (discoverSourceTrip) onOpenDiscoverForTrip(discoverSourceTrip);
                else setActive("Discover");
              }}
            />

            {!discoverDest ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-dashed border-[#cbd6cb] bg-white p-6">
                <div>
                  <p className="text-[13px] font-semibold text-ink">Explore real attractions anywhere</p>
                  <p className="mt-1 text-[12px] text-muted">Search any city in Discover to browse verified attractions, stays, and dining.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActive("Discover")}
                  className="rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white"
                >
                  Discover places
                </button>
              </div>
            ) : discoverLoading ? (
              <div role="status" className="grid gap-3.5 sm:grid-cols-3">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="overflow-hidden rounded-[16px] border border-line bg-white">
                    <div className="h-[118px] animate-pulse bg-[#edf1ed]" />
                    <div className="space-y-2 p-3.5">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-[#e8ede8]" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-[#f0f3f0]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : discoverError || discoverPlaces.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-dashed border-line bg-white p-5">
                <p className="text-[12px] text-muted">
                  {discoverError || `No attractions cached yet for ${discoverDest}. Open Discover to search live places.`}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenDiscoverForTrip(discoverSourceTrip)}
                  className="rounded-xl border border-line bg-canvas px-3.5 py-2 text-[11px] font-semibold text-forest hover:bg-mint"
                >
                  Open Discover
                </button>
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-3">
                {discoverPlaces.map((place) => (
                  <article
                    key={place.osmId || place.name}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenDiscoverForTrip(discoverSourceTrip)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        onOpenDiscoverForTrip(discoverSourceTrip);
                      }
                    }}
                    className="group flex cursor-pointer flex-col justify-between overflow-hidden rounded-[16px] border border-line bg-white shadow-soft transition hover:-translate-y-0.5 hover:border-[#bdd0bf]"
                  >
                    <div>
                      <DashboardPlaceThumb
                        place={place}
                        city={discoverDest}
                        scopeKey={`dash-discover:${discoverDest.toLowerCase()}`}
                      />
                      <div className="p-3.5">
                        <h4 className="line-clamp-1 font-display text-[14px] font-bold text-ink">{place.name}</h4>
                        <p className="mt-1 line-clamp-1 text-[11px] text-muted">
                          {place.address || (place.distanceKm != null ? `${Number(place.distanceKm).toFixed(1)} km from center` : discoverDest)}
                        </p>
                      </div>
                    </div>
                    <div className="border-t border-line px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest group-hover:underline">
                        View in Discover <ArrowRight size={12} />
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Side Rail: Needs Your Attention + Recent Expenses */}
        <aside className="min-w-0 space-y-6">
          {/* NEEDS YOUR ATTENTION */}
          <section className="rounded-[18px] border border-line bg-white p-5 shadow-soft" aria-labelledby="dash-attention-heading">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">ACTION ITEMS</p>
                <h3 id="dash-attention-heading" className="mt-0.5 font-display text-[18px] font-bold text-ink">Needs your attention</h3>
              </div>
              <button
                type="button"
                onClick={() => setActive("Checklist")}
                className="text-[11px] font-semibold text-forest hover:underline"
              >
                Manage checklist
              </button>
            </div>

            <div className="space-y-3">
              {outstandingSettlementTrips.map(({ trip, info }) => (
                <div key={`att-set-${trip.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ebd0be] bg-[#fbf4ee] p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-bold text-ink">{trip.destination} settlement due</p>
                    <p className="mt-0.5 text-[11px] text-[#8f4e3d]">{info.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSettlements(trip)}
                    className="shrink-0 rounded-lg bg-forest px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#264b39]"
                  >
                    Settle up
                  </button>
                </div>
              ))}

              {pendingInvites.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#c7decb] bg-[#f2f8f3] p-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-bold text-ink">
                      {pendingInvites.length} trip invitation{pendingInvites.length === 1 ? "" : "s"}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">Waiting in Plan together</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActive("Plan together")}
                    className="shrink-0 rounded-lg bg-forest px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    Review
                  </button>
                </div>
              )}

              {unfinishedChecklist.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Checklist</p>
                  {unfinishedChecklist.slice(0, 4).map((item) => (
                    <button
                      key={`${item.label}-${item.idx}`}
                      type="button"
                      onClick={() => toggleChecklist(item.idx)}
                      aria-pressed={item.done}
                      className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-[#fbfcfa] px-3 py-2.5 text-left transition hover:border-[#cbd9cc]"
                    >
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#cfd8cf]" />
                      <span className="truncate text-[12px] font-medium text-ink">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {outstandingSettlementTrips.length === 0 && pendingInvites.length === 0 && unfinishedChecklist.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#cbd6cb] bg-[#fbfcfa] p-5 text-center">
                  <CheckCircle2 size={20} className="mx-auto text-forest" />
                  <p className="mt-2 text-[12px] font-semibold text-ink">Everything is on track</p>
                  <p className="mt-0.5 text-[11px] text-muted">No pending settlements or unfinished checklist items.</p>
                </div>
              )}
            </div>
          </section>

          {/* RECENT EXPENSES */}
          <section className="rounded-[18px] border border-line bg-white p-5 shadow-soft" aria-labelledby="dash-expenses-heading">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">EXPENSE LEDGER</p>
                <h3 id="dash-expenses-heading" className="mt-0.5 font-display text-[18px] font-bold text-ink">Recent expenses</h3>
              </div>
              <button
                type="button"
                onClick={onAddExpense}
                className="flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-[11px] font-semibold text-forest hover:bg-canvas"
              >
                <Plus size={13} /> Add
              </button>
            </div>

            {expenses.length > 0 ? (
              <div className="space-y-3">
                {expenses.slice(0, 4).map((expense) => {
                  const Icon = categoryIcons[expense.category] || ReceiptText;
                  const payerLabel = memberName(expense.paidBy || expense.person || "");
                  return (
                    <div key={expense.id} className="flex items-center gap-3 rounded-xl border border-line/70 bg-[#fbfcfa] px-3 py-2.5">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${categoryColors[expense.category] || "bg-canvas text-muted"}`}>
                        <Icon size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-ink">{expense.title}</span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted">
                          {payerLabel} · {expense.expenseDate || expense.date || ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-[12px] font-bold tabular-nums text-ink">
                        {formatMoney(expenseInrAmount(expense), "INR")}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line bg-[#fbfcfa] p-5 text-center text-[11px] text-muted">
                No synced expenses recorded yet.
              </div>
            )}

            <button
              type="button"
              onClick={() => setActive("Expenses")}
              className="mt-4 flex w-full items-center justify-between border-t border-line pt-3 text-[12px] font-semibold text-forest hover:underline"
            >
              <span>View all expenses</span>
              <ArrowRight size={13} />
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
