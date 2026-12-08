import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, ArrowUpRight, Bell, CalendarDays, Check,
  ChevronRight, Compass, CreditCard, Ellipsis,
  LayoutDashboard, MapPin, Menu, Plus, Search, Settings, Sparkles, Users,
  Wallet, X, Utensils, BedDouble, TrainFront, Ticket, Send, CloudSun,
  CheckCircle2, Trash2, RotateCcw,
} from "lucide-react";
import { initialTrips, itinerary, tamilNaduDestinations } from "./data.js";
import ExpenseManagement from "./ExpenseManagement.jsx";
import {
  currencyForDestination, expenseInrAmount, formatMoney,
  loadTrips, memberInitials, memberName, resolveCountryCurrencyInfo,
} from "./expense-utils.js";
import { FALLBACK_COUNTRY_CATALOG, fetchCountries } from "./services/currencyService.js";
import { fetchTripBalances, fetchTripExpenses } from "./services/expenseService.js";
import { sendAiChatRequest } from "./services/aiService.js";
import ConversationalDiscovery from "./components/ConversationalDiscovery.jsx";
import Dashboard, {
  DestinationCover, deriveTripPhase, tripPhaseMeta,
} from "./components/Dashboard.jsx";
import PlanTogether from "./components/PlanTogether.jsx";
import {
  createBackendTrip, deleteBackendTrip, fetchBackendTrips,
  fetchPendingInvitations, fetchPlanWorkspace, updateBackendTrip,
} from "./services/planTogetherService.js";

const stored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const formatTripDates = (startDate, endDate) => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const startMonth = new Intl.DateTimeFormat("en-US", { month: "short" }).format(start);
  const endMonth = new Intl.DateTimeFormat("en-US", { month: "short" }).format(end);
  const startDay = new Intl.DateTimeFormat("en-US", { day: "2-digit" }).format(start);
  const endDay = new Intl.DateTimeFormat("en-US", { day: "2-digit" }).format(end);
  const year = new Intl.DateTimeFormat("en-US", { year: "numeric" }).format(end);
  return startMonth === endMonth
    ? `${startMonth} ${startDay} — ${endDay}, ${year}`
    : `${startMonth} ${startDay} — ${endMonth} ${endDay}, ${year}`;
};
const checklistItems = ["Book your flights", "Pick your first dinner", "Check passport expiry"];

const navGroups = [
  { label: "WORKSPACE", items: [{ id: "Overview", icon: LayoutDashboard }, { id: "My trips", icon: MapPin }, { id: "Itinerary", icon: CalendarDays }, { id: "Expenses", icon: CreditCard }, { id: "Discover", icon: Compass }, { id: "Plan together", icon: Users }] },
];

function Avatar({ initials, color = "sage", size = "normal" }) {
  const palettes = { sage: "bg-[#dce9df] text-[#42634e]", peach: "bg-[#f8e5d7] text-[#a66a43]", blue: "bg-[#dce8f2] text-[#4c6e8d]", lilac: "bg-[#eae2f3] text-[#76618f]", dark: "bg-[#315b49] text-white" };
  return <span className={`${size === "small" ? "h-7 w-7 text-[9px]" : "h-8 w-8 text-[10px]"} ${palettes[color] || palettes.sage} inline-flex shrink-0 items-center justify-center rounded-full border-2 border-white font-bold`}>{initials}</span>;
}

function Sidebar({ active, setActive, open, onClose, trips, selectedTripId, onSelectTrip, userProfile }) {
  const displayName = userProfile?.displayName || "Guest Traveler";
  const initials = memberInitials(displayName);
  return <>
    {open && <button aria-label="Close navigation" onClick={onClose} className="fixed inset-0 z-30 bg-black/30 lg:hidden" />}
    <aside className={`app-sidebar fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-line bg-white px-5 pb-5 pt-6 transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="flex items-center justify-between px-1">
        <button className="flex items-center gap-2.5" onClick={() => setActive("Overview")}>
          <span className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-forest text-white"><Compass size={20} strokeWidth={2.2} /></span>
          <span className="text-[20px] font-extrabold tracking-[-1px] text-ink">tripmate<span className="text-[#81a188]">.</span></span>
        </button>
        <button className="icon-btn lg:hidden" aria-label="Close menu" onClick={onClose}><X size={18} /></button>
      </div>
      <button onClick={() => { setActive("Discover"); onClose?.(); window.setTimeout(() => document.dispatchEvent(new CustomEvent("focus-discover-search")), 0); }} className="mt-8 flex h-10 items-center gap-2.5 rounded-xl border border-line px-3 text-left text-[12px] text-muted transition hover:bg-canvas">
        <Search size={15} /><span className="flex-1">Search anything</span><kbd className="rounded border border-line bg-[#fbfcfa] px-1.5 py-0.5 text-[10px]">⌘ K</kbd>
      </button>
      <nav className="mt-8 min-h-0 flex-1 overflow-y-auto">
        {navGroups.map((group) => <div key={group.label} className="mb-8">
          <p className="mb-3 px-2 text-[9px] font-bold tracking-[1.4px] text-[#a0a59f]">{group.label}</p>
          <div className="space-y-1">
            {group.items.map(({ id, icon: Icon }) => {
              const selected = active === id || (id === "My trips" && active === "Trip details");
              return <button key={id} onClick={() => { setActive(id); onClose?.(); }} className={`group flex h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[12px] font-medium transition ${selected ? "bg-[#edf3ee] text-[#315b49]" : "text-[#626b64] hover:bg-canvas"}`}>
                <Icon size={16} strokeWidth={1.8} />
                <span className="flex-1">{id}</span>
              </button>;
            })}
          </div>
        </div>)}
        <div className="mb-8">
          <p className="mb-3 px-2 text-[9px] font-bold tracking-[1.4px] text-[#a0a59f]">YOUR TRIPS</p>
          <div className="space-y-1">
            {trips.map((trip, index) => <button key={trip.id} onClick={() => { onSelectTrip(trip); onClose?.(); }} className={`flex h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[12px] font-medium transition ${active === "Trip details" && selectedTripId === trip.id ? "bg-[#edf3ee] text-[#315b49]" : "text-[#626b64] hover:bg-canvas"}`}>
              <span className={`ml-0.5 h-2.5 w-2.5 rounded-full ${index % 2 ? "bg-[#779b81]" : "bg-[#d68b55]"}`} />
              <span className="flex-1 truncate">{trip.destination}</span>
            </button>)}
            {trips.length === 0 && <p className="px-2 text-[10px] text-muted">Your next trip starts here.</p>}
          </div>
        </div>
      </nav>
      <div className="mb-4 rounded-2xl bg-[#f0f5f0] p-3.5">
        <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-xl bg-white text-forest"><Sparkles size={16} /></div>
        <p className="text-[12px] font-bold text-ink">A little travel magic</p>
        <p className="mt-1 text-[10px] leading-4 text-muted">Let AI turn your ideas into a trip everyone loves.</p>
        <button onClick={() => { setActive("AI planner"); onClose?.(); }} className="mt-3 flex items-center gap-1 text-[10px] font-bold text-forest">Explore AI planner <ArrowRight size={12} /></button>
      </div>
      <button onClick={() => { setActive("Settings"); onClose?.(); }} className="flex items-center gap-2.5 rounded-xl border-t border-line pt-4 text-left hover:bg-canvas/60">
        <Avatar initials={initials} color="peach" />
        <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-bold text-ink">{displayName}</span><span className="text-[10px] text-muted">{userProfile ? "Synced account" : "Local guest mode"}</span></span>
        <Ellipsis size={17} className="text-muted" />
      </button>
    </aside>
  </>;
}

function Header({ title, setActive, onNewTrip, onMenu, inviteCount = 0 }) {
  return <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-line bg-[#f7f8f6]/95 px-5 backdrop-blur md:px-8">
    <div className="flex items-center gap-3"><button onClick={onMenu} aria-label="Open menu" className="icon-btn lg:hidden"><Menu size={19} /></button><div className="hidden items-center gap-2 text-[12px] text-muted sm:flex"><span>Workspace</span><ChevronRight size={14} /><span className="font-semibold text-ink">{title}</span></div><h1 className="text-[16px] font-semibold text-ink sm:hidden">{title}</h1></div>
    <div className="flex items-center gap-2.5"><button onClick={() => setActive("Notifications")} className="icon-btn relative" aria-label={inviteCount > 0 ? `Notifications (${inviteCount} pending)` : "Notifications"}><Bell size={17} />{inviteCount > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#d78b5e] ring-2 ring-canvas" />}</button><button onClick={() => setActive("Settings")} className="icon-btn hidden sm:flex" aria-label="Settings"><Settings size={17} /></button><span className="mx-1 hidden h-6 border-l border-line sm:block" /><button onClick={onNewTrip} className="flex h-9 items-center gap-1.5 rounded-xl bg-forest px-3.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-[#264b39]"><Plus size={15} /> <span className="hidden sm:inline">New trip</span><span className="sm:hidden">New</span></button></div>
  </header>;
}

function SectionTitle({ eyebrow, title, action, onAction }) {
  return <div className="mb-5 flex items-end justify-between"><div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#9ba29a]">{eyebrow}</p><h2 className="font-display text-[20px] font-semibold leading-tight tracking-[-0.03em] text-ink">{title}</h2></div>{action && <button onClick={onAction} className="flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-3 text-[12px] font-semibold text-forest hover:bg-canvas">{action}<ArrowRight size={14} /></button>}</div>;
}

function TripCard({ trip, onClick }) {
  const tripCurrency = trip.currency || currencyForDestination(trip.destination, trip.country);
  const spentValue = Number(trip.spent) || 0;
  const ratio = trip.budget > 0 ? Math.min(100, Math.round((spentValue / trip.budget) * 100)) : 0;
  const members = Array.isArray(trip.members) ? trip.members : [];
  const phaseMeta = tripPhaseMeta(deriveTripPhase(trip));
  return <article role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }} className="group cursor-pointer overflow-hidden rounded-[19px] text-left shadow-soft">
    <DestinationCover trip={trip} heightClass="h-[250px]" scopeKey="trips-page">
      <span className={`absolute left-4 top-4 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold backdrop-blur ${phaseMeta.badgeClass}`}><span className={`h-1.5 w-1.5 rounded-full ${phaseMeta.dotClass}`} />{phaseMeta.label}</span>
      <span className="absolute right-4 top-4 rounded-full bg-black/40 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur">{trip.days} {trip.days === 1 ? "day" : "days"}</span>
      <div className="absolute inset-x-4 bottom-4 text-white">
        <span className="mb-1.5 flex items-center gap-1 text-[11px] text-white/85"><CalendarDays size={12} />{trip.dates}</span>
        <span className="block truncate font-display text-[21px] font-bold tracking-[-.6px]">{trip.destination}</span>
        <span className="mt-3 flex items-center justify-between gap-2 border-t border-white/25 pt-2.5">
          <span className="flex -space-x-2">{members.slice(0, 3).map((person, i) => <Avatar key={`${person}-${i}`} initials={memberInitials(person)} size="small" color={["peach", "sage", "blue"][i % 3]} />)}{members.length > 3 && <span className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white/60 bg-white/20 text-[9px] font-bold text-white">+{members.length - 3}</span>}</span>
          <span className="text-right"><span className="block text-[10px] text-white/75">Budget used</span><span className="text-[11px] font-semibold">{formatMoney(spentValue, tripCurrency)} <span className="font-normal text-white/70">/ {formatMoney(trip.budget, tripCurrency)}</span></span></span>
        </span>
        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/30"><span className={`block h-full rounded-full ${ratio > 85 ? "bg-[#f4bc8c]" : "bg-[#a9d2ad]"}`} style={{ width: `${ratio}%` }} /></span>
      </div>
    </DestinationCover>
  </article>;
}

function loadChecklistEntries() {
  try {
    const raw = JSON.parse(localStorage.getItem("tripmate-checklist-entries"));
    if (Array.isArray(raw)) return raw.filter((item) => item && typeof item.label === "string");
  } catch {}
  return checklistItems.map((label) => ({ label, done: false }));
}

function ChecklistPage() {
  const [checklist, setChecklist] = useState(loadChecklistEntries);
  const [newItem, setNewItem] = useState("");
  const saveList = (next) => {
    setChecklist(next);
    localStorage.setItem("tripmate-checklist-entries", JSON.stringify(next));
  };
  const toggle = (index) => saveList(checklist.map((item, i) => (i === index ? { ...item, done: !item.done } : item)));
  const addItem = (event) => {
    event.preventDefault();
    const trimmed = newItem.trim();
    if (!trimmed) return;
    saveList([...checklist, { label: trimmed, done: false }]);
    setNewItem("");
  };
  const removeItem = (index) => saveList(checklist.filter((_, i) => i !== index));
  const completed = checklist.filter((c) => c.done).length;
  return <div className="mx-auto max-w-[820px] px-5 py-8 md:px-8 md:py-10">
    <div className="mb-7"><p className="mb-1 text-[10px] font-bold tracking-[1.6px] text-muted">FEELING PREPARED</p><h2 className="font-display text-[26px] font-bold tracking-[-1px]">Trip checklist</h2><p className="mt-1 text-[12px] text-muted">{completed} of {checklist.length} essentials checked off.</p></div>
    <form onSubmit={addItem} className="mb-4 flex gap-2">
      <input value={newItem} onChange={(e) => setNewItem(e.target.value)} maxLength={120} placeholder="Add an item (e.g. Pack adapters, Download offline maps)" aria-label="New checklist item" className="h-10 flex-1 rounded-xl border border-line bg-white px-3 text-[12px] outline-none focus:border-forest" />
      <button type="submit" disabled={!newItem.trim()} className="h-10 rounded-xl bg-forest px-4 text-[11px] font-semibold text-white disabled:opacity-55">Add item</button>
    </form>
    {checklist.length > 0 ? (
      <div className="divide-y divide-line rounded-[18px] border border-line bg-white px-4 shadow-soft">{checklist.map((item, index) => <div key={`${item.label}-${index}`} className="flex items-center justify-between gap-3 py-3.5"><button onClick={() => toggle(index)} aria-pressed={item.done} className="flex min-w-0 flex-1 items-center gap-3 text-left"><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${item.done ? "border-forest bg-forest text-white" : "border-[#d8ded8]"}`}>{item.done && <Check size={12} />}</span><span className={`truncate text-[12px] ${item.done ? "text-muted line-through" : "font-medium text-ink"}`}>{item.label}</span></button><button type="button" onClick={() => removeItem(index)} aria-label={`Remove ${item.label}`} className="rounded-lg p-1.5 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"><Trash2 size={14} /></button></div>)}</div>
    ) : (
      <div className="rounded-[18px] border border-dashed border-line bg-white p-8 text-center text-[12px] text-muted">Your checklist is empty. Add your first packing or travel task above.</div>
    )}
  </div>;
}

function TripsPage({ trips, onNewTrip, onDeleteTrip, onSelectTrip }) {
  return <div className="mx-auto max-w-[1250px] px-5 py-8 md:px-8 md:py-10"><div className="mb-7 flex items-end justify-between"><div><p className="mb-1 text-[10px] font-bold tracking-[1.6px] text-muted">YOUR ADVENTURES</p><h2 className="font-display text-[26px] font-bold tracking-[-1px]">All trips</h2><p className="mt-1 text-[12px] text-muted">Every journey starts somewhere.</p></div><button onClick={onNewTrip} className="flex items-center gap-1.5 rounded-xl bg-forest px-3.5 py-2 text-[11px] font-semibold text-white"><Plus size={14} /> New trip</button></div><div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{trips.map((trip) => <div key={trip.id} className="relative"><TripCard trip={trip} onClick={() => onSelectTrip(trip)} /><button onClick={() => onDeleteTrip(trip.id)} className="absolute right-3 top-14 rounded-full bg-black/45 p-2 text-white hover:bg-red-600" aria-label={`Delete ${trip.destination}`}><Trash2 size={13} /></button></div>)}{trips.length === 0 && <div className="flex min-h-[250px] flex-col items-center justify-center gap-2 rounded-[19px] border border-dashed border-[#cbd6cb] bg-white text-center text-[#626b64]"><MapPin size={22} className="text-forest" /><span className="text-[12px] font-semibold">No trips yet</span><span className="text-[11px] text-muted">Start planning your next adventure.</span></div>}<button onClick={onNewTrip} className="flex min-h-[250px] flex-col items-center justify-center gap-2 rounded-[19px] border border-dashed border-[#cbd6cb] bg-white text-forest hover:bg-[#f1f5f0]"><Plus size={22} /><span className="text-[12px] font-semibold">Dream up a new trip</span></button></div></div>;
}

function TripDetailsPage({ trip, onGoToTrips, setActive }) {
  if (!trip) return <div className="mx-auto max-w-[780px] px-5 py-16 text-center"><h2 className="font-display text-[22px] font-bold">Trip not found</h2><p className="mt-2 text-[12px] text-muted">This trip may have been removed.</p><button onClick={onGoToTrips} className="mt-4 rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white">Back to trips</button></div>;
  const tripCurrency = trip.currency || currencyForDestination(trip.destination, trip.country);
  const percent = trip.budget > 0 ? Math.min(100, Math.round(((Number(trip.spent) || 0) / trip.budget) * 100)) : 0;
  const phaseMeta = tripPhaseMeta(deriveTripPhase(trip));
  return <div className="mx-auto max-w-[980px] px-5 py-8 md:px-8 md:py-10">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
      <button onClick={onGoToTrips} className="text-[11px] font-semibold text-forest hover:underline">← All trips</button>
      <div className="flex items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${phaseMeta.badgeClass}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${phaseMeta.dotClass}`} />
          {phaseMeta.label}
        </span>
        <span className="rounded-full bg-[#edf3ee] px-3 py-1 text-[11px] font-semibold text-forest">
          {trip.country || "India"} · {tripCurrency}
        </span>
      </div>
    </div>
    <DestinationCover trip={trip} heightClass="h-[230px] sm:h-[280px]" scopeKey="trip-details">
      <div className="absolute bottom-5 left-5 text-white sm:bottom-7 sm:left-7"><p className="flex items-center gap-1.5 text-[11px] text-white/85"><CalendarDays size={13} />{trip.dates}</p><h2 className="mt-1 font-display text-[25px] font-bold tracking-[-.7px] sm:text-[30px]">{trip.destination}</h2></div>
    </DestinationCover>
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-[16px] border border-line bg-white p-4"><p className="text-[10px] font-bold tracking-[1px] text-muted">STARTING FROM</p><p className="mt-2 truncate font-display text-[20px] font-bold">{trip.startingLocation || "Not set"}</p><p className="mt-1 text-[11px] text-muted">{trip.transport ? `By ${trip.transport}` : "Open route"}</p></div>
      <div className="rounded-[16px] border border-line bg-white p-4"><p className="text-[10px] font-bold tracking-[1px] text-muted">GROUP BUDGET</p><p className="mt-2 font-display text-[22px] font-bold">{formatMoney(trip.budget, tripCurrency)}</p><p className="mt-1 text-[11px] text-muted">{formatMoney(trip.spent || 0, tripCurrency)} spent · {percent}% used</p><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#edf1ed]"><span className={`block h-full rounded-full ${percent > 85 ? "bg-[#d99568]" : "bg-[#6d9776]"}`} style={{ width: `${percent}%` }} /></div></div>
      <div className="rounded-[16px] border border-line bg-white p-4"><p className="text-[10px] font-bold tracking-[1px] text-muted">TRIP LENGTH</p><p className="mt-2 font-display text-[22px] font-bold">{trip.days} {trip.days === 1 ? "day" : "days"}</p><p className="mt-1 text-[11px] text-muted">{phaseMeta.label}</p></div>
      <div className="rounded-[16px] border border-line bg-white p-4"><p className="text-[10px] font-bold tracking-[1px] text-muted">TRAVEL BUDDIES</p><div className="mt-2 flex flex-wrap gap-1">{trip.members.slice(0, 6).map((member, index) => <Avatar key={`${member}-${index}`} initials={memberInitials(member)} color={["peach", "sage", "blue", "lilac"][index % 4]} />)}</div><p className="mt-2 text-[11px] text-muted">{trip.members.length} travelers</p></div>
    </div>
    {(trip.selectedSpot || trip.selectedAccommodation || (trip.selectedRestaurants || []).length > 0) && (
      <div className="mt-6 rounded-[16px] border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] font-bold text-ink">Saved discovery selections</p>
          <button onClick={() => setActive("Discover")} className="text-[11px] font-semibold text-forest hover:underline">Open Discover →</button>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3 text-[11px]">
          <div className="rounded-xl border border-line bg-[#fafbf9] p-3"><p className="text-[10px] text-muted">Tourist Spot</p><p className="mt-1 font-semibold text-ink">{trip.selectedSpot?.name || "None selected"}</p></div>
          <div className="rounded-xl border border-line bg-[#fafbf9] p-3"><p className="text-[10px] text-muted">Stay</p><p className="mt-1 font-semibold text-ink">{trip.selectedAccommodation?.name || "None selected"}</p></div>
          <div className="rounded-xl border border-line bg-[#fafbf9] p-3"><p className="text-[10px] text-muted">Dining</p><p className="mt-1 font-semibold text-ink">{(trip.selectedRestaurants || []).length > 0 ? trip.selectedRestaurants.map((r) => r.name).join(", ") : "None selected"}</p></div>
        </div>
      </div>
    )}
    <div className="mt-6 grid gap-3 sm:grid-cols-3"><button onClick={() => setActive("Itinerary")} className="flex items-center justify-between rounded-[16px] border border-line bg-white p-4 text-left hover:border-[#cbd9cc]"><span><span className="block text-[12px] font-bold">View itinerary</span><span className="mt-1 block text-[11px] text-muted">See the days taking shape.</span></span><ArrowRight size={16} className="text-forest" /></button><button onClick={() => setActive("Plan together")} className="flex items-center justify-between rounded-[16px] border border-line bg-white p-4 text-left hover:border-[#cbd9cc]"><span><span className="block text-[12px] font-bold">Plan together</span><span className="mt-1 block text-[11px] text-muted">Invite friends & vote on spots.</span></span><ArrowRight size={16} className="text-forest" /></button><button onClick={() => setActive("Expenses")} className="flex items-center justify-between rounded-[16px] border border-line bg-white p-4 text-left hover:border-[#cbd9cc]"><span><span className="block text-[12px] font-bold">Trip expenses</span><span className="mt-1 block text-[11px] text-muted">Keep group spending in view.</span></span><ArrowRight size={16} className="text-forest" /></button></div>
  </div>;
}

function ItineraryPage({ trip, token, onOpenPlanTogether }) {
  const [groupPlan, setGroupPlan] = useState(null);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupError, setGroupError] = useState("");
  const daysKey = trip ? `tripmate-itinerary-days-${trip.id}` : "tripmate-itinerary-days-none";
  const doneKey = trip ? `tripmate-itinerary-done-${trip.id}` : "tripmate-itinerary-done-none";
  const [day, setDay] = useState(0);
  const [days, setDays] = useState(() => (trip ? stored(daysKey, []) : []));
  const [done, setDone] = useState(() => (trip ? stored(doneKey, {}) : {}));
  const [newActivity, setNewActivity] = useState({ title: "", time: "10:00 AM", type: "Sightseeing" });

  useEffect(() => {
    let active = true;
    if (!trip?.backendTripId || !token) {
      setGroupPlan(null);
      setGroupError("");
      setGroupLoading(false);
      return;
    }
    setGroupLoading(true);
    setGroupError("");
    fetchPlanWorkspace(trip.backendTripId, token)
      .then((ws) => {
        if (active) setGroupPlan(ws?.itinerary || null);
      })
      .catch((err) => {
        if (active) {
          setGroupPlan(null);
          setGroupError(err?.message || "Could not load synced group itinerary.");
        }
      })
      .finally(() => {
        if (active) setGroupLoading(false);
      });
    return () => { active = false; };
  }, [trip?.backendTripId, token]);

  if (!trip) return <div className="mx-auto max-w-[780px] px-5 py-16 text-center"><h2 className="font-display text-[22px] font-bold">No trip selected</h2><p className="mt-2 text-[12px] text-muted">Select or create a trip to view its itinerary.</p></div>;

  const saveDays = (next) => {
    setDays(next);
    localStorage.setItem(daysKey, JSON.stringify(next));
  };
  const addDay = () => {
    if (days.length >= Math.max(1, trip.days || 1)) return;
    const date = new Date(`${trip.startDate || initialTrips[0].startDate}T00:00:00`);
    date.setDate(date.getDate() + days.length);
    const dayLabel = Number.isNaN(date.getTime())
      ? ""
      : new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(date);
    const next = [...days, { day: `Day ${days.length + 1}`, date: dayLabel, name: "An open day", mood: "Add your chosen spots or activities", events: [] }];
    saveDays(next);
    setDay(next.length - 1);
  };
  const addActivityToDay = (e) => {
    e.preventDefault();
    const title = newActivity.title.trim();
    if (!title) return;
    let workingDays = [...days];
    if (workingDays.length === 0) {
      workingDays = [{ day: "Day 1", date: "", name: `${trip.destination} highlights`, mood: "Curated activities", events: [] }];
    }
    const targetIdx = Math.min(day, workingDays.length - 1);
    const emoji = newActivity.type === "Dining" ? "🍽️" : newActivity.type === "Stay" ? "🏨" : newActivity.type === "Transit" ? "🚆" : "📍";
    workingDays[targetIdx] = {
      ...workingDays[targetIdx],
      events: [...workingDays[targetIdx].events, { title, time: newActivity.time.trim() || "Anytime", type: newActivity.type, emoji }],
    };
    saveDays(workingDays);
    setNewActivity({ title: "", time: "10:00 AM", type: "Sightseeing" });
  };
  const importDiscoverySelections = () => {
    const imported = [];
    if (trip.selectedSpot) imported.push({ title: trip.selectedSpot.name, time: "09:30 AM", type: "Sightseeing", emoji: "📍" });
    if (trip.selectedAccommodation) imported.push({ title: `Check in: ${trip.selectedAccommodation.name}`, time: "02:00 PM", type: "Stay", emoji: "🏨" });
    (trip.selectedRestaurants || []).forEach((r) => imported.push({ title: r.name, time: "07:30 PM", type: "Dining", emoji: "🍽️" }));
    if (imported.length === 0) return;
    let workingDays = [...days];
    if (workingDays.length === 0) {
      workingDays = [{ day: "Day 1", date: "", name: `${trip.destination} highlights`, mood: "Imported from Discover", events: [] }];
    }
    const targetIdx = Math.min(day, workingDays.length - 1);
    const existingTitles = new Set(workingDays[targetIdx].events.map((ev) => ev.title));
    const uniqueNew = imported.filter((ev) => !existingTitles.has(ev.title));
    if (uniqueNew.length === 0) return;
    workingDays[targetIdx] = { ...workingDays[targetIdx], events: [...workingDays[targetIdx].events, ...uniqueNew] };
    saveDays(workingDays);
  };
  const removeEvent = (eventIndex) => {
    const targetIdx = Math.min(day, days.length - 1);
    if (!days[targetIdx]) return;
    const next = days.map((d, i) => (i === targetIdx ? { ...d, events: d.events.filter((_, ei) => ei !== eventIndex) } : d));
    saveDays(next);
  };
  const toggleDone = (title) => setDone((current) => {
    const next = { ...current, [title]: !current[title] };
    localStorage.setItem(doneKey, JSON.stringify(next));
    return next;
  });
  const activeDay = days[Math.min(day, days.length - 1)] || {
    day: "Day 1",
    date: "",
    name: "No days planned",
    mood: "Add a day or activity below to build your personal schedule",
    events: [],
  };
  const groupStopsByDay = (groupPlan?.stops || []).reduce((acc, stop) => {
    const k = stop.dayNumber || 1;
    if (!acc[k]) acc[k] = [];
    acc[k].push(stop);
    return acc;
  }, {});
  const groupDayKeys = Object.keys(groupStopsByDay).map(Number).sort((a, b) => a - b);
  const hasDiscoveryItems = Boolean(trip.selectedSpot || trip.selectedAccommodation || (trip.selectedRestaurants || []).length > 0);
  return <div className="mx-auto max-w-[1050px] px-5 py-8 md:px-8 md:py-10"><div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-1 text-[10px] font-bold tracking-[1.6px] text-muted">THE DAYS YOU'LL REMEMBER</p><h2 className="font-display text-[26px] font-bold tracking-[-1px]">{trip.destination} itinerary</h2><p className="mt-1 flex items-center gap-1 text-[12px] text-muted"><MapPin size={12} /> {trip.destination} · {trip.dates}</p></div><div className="flex flex-wrap items-center gap-2">{hasDiscoveryItems && <button type="button" onClick={importDiscoverySelections} className="flex items-center gap-1.5 rounded-xl bg-forest px-3 py-2 text-[11px] font-semibold text-white"><Plus size={13} /> Add selected spots</button>}<button onClick={() => onOpenPlanTogether?.()} className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-[11px] font-semibold text-forest"><Users size={13} /> Plan together</button><button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-[11px] font-semibold text-forest"><ArrowUpRight size={13} /> Print / save PDF</button></div></div>
    {groupLoading && <p role="status" className="mb-4 text-[12px] text-muted">Syncing group itinerary...</p>}
    {groupError && <p role="alert" className="mb-4 rounded-xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-2.5 text-[11px] text-[#9b5b4b]">{groupError}</p>}
    {groupDayKeys.length > 0 && (
      <div className="mb-7 rounded-[18px] border border-[#cfe0d2] bg-[#f7fbf8] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="rounded-full bg-[#eaf2ec] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-forest">
              Group Itinerary · {groupPlan.status}
            </span>
            <p className="mt-2 text-[11px] text-muted">{groupPlan.summaryNote || "Synced from Plan Together group collaboration."}</p>
          </div>
          <button onClick={() => onOpenPlanTogether?.()} className="rounded-xl bg-forest px-3 py-2 text-[10px] font-semibold text-white">Edit in Plan together</button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {groupDayKeys.map((dayNum) => (
            <div key={dayNum} className="rounded-xl border border-line bg-white p-4">
              <p className="mb-2.5 text-[11px] font-bold text-forest">Day {dayNum}</p>
              <div className="space-y-2">
                {groupStopsByDay[dayNum].map((stop, idx) => (
                  <div key={`${stop.id || stop.placeName}-${idx}`} className="rounded-lg border border-line px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-ink">{idx + 1}. {stop.placeName}</p>
                      {stop.category && <span className="shrink-0 rounded-full bg-[#f2f4f2] px-2 py-0.5 text-[9px] text-muted">{stop.category}</span>}
                    </div>
                    {idx > 0 && (stop.travelDistanceFromPrevKm != null || stop.travelDurationFromPrevText) && (
                      <p className="mt-1 text-[9px] text-muted">
                        From previous: {stop.travelDistanceFromPrevKm != null ? `${stop.travelDistanceFromPrevKm} km` : ""}
                        {stop.travelDurationFromPrevText ? ` · ${stop.travelDurationFromPrevText}` : ""}
                        {stop.distanceSource ? ` (${stop.distanceSource})` : ""}
                      </p>
                    )}
                    {stop.notes && <p className="mt-1 text-[10px] text-[#556157]">{stop.notes}</p>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    )}
    <div className="mb-6 flex gap-2 overflow-x-auto pb-2">{days.map((item, i) => <button key={`${item.day}-${i}`} onClick={() => setDay(i)} className={`min-w-[118px] rounded-xl border px-3 py-2 text-left ${day === i ? "border-forest bg-forest text-white" : "border-line bg-white text-ink"}`}><span className="block text-[9px] font-semibold opacity-70">{item.date}</span><span className="mt-1 block text-[11px] font-bold">{item.day}</span></button>)}<button onClick={addDay} disabled={days.length >= trip.days} className="flex min-w-[98px] items-center justify-center gap-1 rounded-xl border border-dashed border-[#cbd6cb] text-[10px] font-semibold text-forest disabled:cursor-not-allowed disabled:opacity-50"><Plus size={13} /> Add day</button></div>
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]"><div className="rounded-[18px] border border-line bg-white p-5 md:p-7"><div className="mb-6 flex items-start justify-between"><div><span className="rounded-full bg-[#edf3ee] px-2 py-1 text-[9px] font-bold text-forest">{activeDay.day.toUpperCase()}</span><h3 className="mt-2 font-display text-[19px] font-bold">{activeDay.name}</h3><p className="mt-1 text-[10px] text-muted">{activeDay.mood}</p></div></div>
      {activeDay.events.length > 0 ? <div className="space-y-0">{activeDay.events.map((event, i) => <div key={`${event.title}-${i}`} className="relative flex gap-4 pb-6 last:pb-0"><div className="flex w-[64px] shrink-0 flex-col items-end pt-1"><span className="text-[10px] font-semibold text-muted">{event.time}</span></div><div className="relative flex flex-col items-center"><span className={`z-10 flex h-8 w-8 items-center justify-center rounded-xl text-sm ${done[event.title] ? "bg-[#eaf2ec]" : "bg-[#f3f5f2]"}`}>{event.emoji}</span>{i < activeDay.events.length - 1 && <span className="absolute top-8 h-full border-l border-dashed border-[#dce2dc]" />}</div><div className="min-w-0 flex-1 rounded-xl border border-line p-3.5"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-words text-[12px] font-semibold">{event.title}</p><p className="mt-1 text-[10px] text-muted">{event.type}{trip?.destination ? ` · ${trip.destination.split(",")[0]}` : ""}</p></div><div className="flex shrink-0 items-center gap-1.5"><button aria-label={`Mark activity ${event.title} ${done[event.title] ? "incomplete" : "complete"}`} aria-pressed={Boolean(done[event.title])} onClick={() => toggleDone(event.title)} className={`flex h-5 w-5 items-center justify-center rounded-full border ${done[event.title] ? "border-forest bg-forest text-white" : "border-[#d9dfd9] text-transparent hover:text-muted"}`}><Check size={11} /></button><button type="button" aria-label={`Remove ${event.title}`} onClick={() => removeEvent(i)} className="rounded p-1 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"><Trash2 size={12} /></button></div></div></div></div>)}</div> : <div className="rounded-xl border border-dashed border-[#dce2dc] p-8 text-center"><CalendarDays size={20} className="mx-auto text-forest" /><p className="mt-2 text-[12px] font-semibold">This day is open</p><p className="mt-1 text-[11px] text-muted">Add an activity below or import your selected spots from Discover.</p></div>}
      <form onSubmit={addActivityToDay} className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
        <input value={newActivity.title} onChange={(e) => setNewActivity({ ...newActivity, title: e.target.value })} placeholder="Add stop or activity..." aria-label="Activity title" className="h-9 min-w-[180px] flex-1 rounded-xl border border-line bg-[#fbfcfa] px-3 text-[12px] outline-none focus:border-forest" />
        <input value={newActivity.time} onChange={(e) => setNewActivity({ ...newActivity, time: e.target.value })} placeholder="Time" aria-label="Activity time" className="h-9 w-[100px] rounded-xl border border-line bg-[#fbfcfa] px-2.5 text-[12px] outline-none focus:border-forest" />
        <select value={newActivity.type} onChange={(e) => setNewActivity({ ...newActivity, type: e.target.value })} aria-label="Activity category" className="h-9 rounded-xl border border-line bg-white px-2.5 text-[11px] font-semibold">
          <option value="Sightseeing">Sightseeing</option>
          <option value="Dining">Dining</option>
          <option value="Stay">Stay</option>
          <option value="Transit">Transit</option>
        </select>
        <button type="submit" disabled={!newActivity.title.trim()} className="h-9 rounded-xl bg-forest px-3.5 text-[11px] font-semibold text-white disabled:opacity-55">Add</button>
      </form>
    </div><aside className="space-y-4">    <div className="rounded-[18px] border border-line bg-white p-4"><p className="text-[11px] font-bold">A few helpful details</p><div className="mt-4 space-y-3 text-[11px]"><p className="flex items-center gap-2 text-[#626c63]"><CloudSun size={14} className="text-[#d39b62]" /> Check the local forecast closer to departure</p><p className="flex items-center gap-2 text-[#626c63]"><Wallet size={14} className="text-forest" /> Group budget · {formatMoney(trip?.budget || 0, trip?.currency || currencyForDestination(trip?.destination, trip?.country))}</p><p className="flex items-center gap-2 text-[#626c63]"><Users size={14} className="text-[#80709d]" /> {(trip?.members || []).length} travelers</p></div></div><div className="rounded-[18px] bg-[#315b49] p-4 text-white"><Sparkles size={17} /><p className="mt-3 text-[12px] font-bold">Make this day yours</p><p className="mt-1 text-[11px] leading-4 text-white/75">Ask AI to find a rainy-day alternative or add a little more adventure.</p><button className="mt-3 flex items-center gap-1 text-[11px] font-semibold" onClick={() => document.dispatchEvent(new CustomEvent("open-ai"))}>Ask your AI planner <ArrowRight size={12} /></button></div></aside></div>
  </div>;
}


const nextAiStep = (answers) => {
  if (!answers.destination) return "destination";
  if (!answers.startingLocation) return "startingLocation";
  if (!answers.transport) return "transport";
  if (!answers.departureDate || !answers.returnDate) return "dates";
  if (!answers.travellers) return "travellers";
  if (Number(answers.travellers) > 1 && !answers.travellingWith) return "travellingWith";
  if (answers.budget == null) return "budget";
  if (!answers.travelStyle) return "travelStyle";
  if (answers.accommodationNeeded == null) return "accommodationNeeded";
  if (answers.accommodationNeeded && !answers.accommodation) return "accommodation";
  if (answers.accommodationNeeded && answers.accommodationBudget == null) return "accommodationBudget";
  if (!answers.foodPreference) return "foodPreference";
  if (answers.activities == null) return "activities";
  return "complete";
};

const questionForAiStep = (step, answers = {}) => {
  const questions = {
    destination: "Where would you like to travel?",
    startingLocation: answers.destination ? `Great choice visiting ${answers.destination}! Where are you starting from?` : "Where are you starting from?",
    transport: answers.startingLocation && answers.destination
      ? `How would you like to travel from ${answers.startingLocation} to ${answers.destination}?`
      : "How would you like to travel?",
    dates: "When are you planning to travel, and when will you return?",
    travellers: "How many people will be travelling?",
    travellingWith: "Who are you travelling with?",
    budget: "What is your approximate total budget for this trip?",
    travelStyle: "What kind of trip would you prefer? Choose all that apply, then tap Done.",
    accommodationNeeded: "Do you need accommodation?",
    accommodation: "What type of accommodation would you prefer?",
    accommodationBudget: "What is your accommodation budget per night?",
    foodPreference: "What food do you prefer?",
    activities: "Are there any activities or places you definitely want to visit?",
    complete: "Thanks! I've collected your trip preferences.",
  };
  return questions[step] || questions.complete;
};

const optionsForAiStep = (step) => ({
  transport: ["Bus", "Train", "Car", "Bike", "Flight", "Other"],
  travellers: ["1", "2", "3", "4", "5"],
  travellingWith: ["Friends", "Family", "Couple", "Others"],
  accommodationNeeded: ["Yes", "No"],
  accommodation: ["Hotel", "Resort", "Homestay", "Hostel", "Guest house", "Any"],
  foodPreference: ["Vegetarian", "Non-vegetarian", "Both", "Local cuisine", "No preference"],
  activities: ["No specific activities"],
}[step] || []);

const normalizeTravelCompanion = (value) => {
  const companion = String(value || "").toLowerCase();
  if (/\bfamily\b/.test(companion)) return "Family";
  if (/\bfriends?\b/.test(companion)) return "Friends";
  if (/\b(couple|partner|spouse|wife|husband)\b/.test(companion)) return "Couple";
  if (/\b(alone|solo|by myself)\b/.test(companion)) return "Solo";
  if (/\b(colleagues?|coworkers?|office|team)\b/.test(companion)) return "Colleagues";
  if (/\b(others?)\b/.test(companion)) return "Others";
  return "";
};

const monthMap = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

const extractDateRange = (text) => {
  if (!text) return null;
  const currentYear = new Date().getFullYear();
  const d1Match = text.match(/\b(?:from\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?\s+(?:to|until|till|-)\s+(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?\b/i);
  if (d1Match) {
    const [, d1, m1Raw, y1Raw, d2, m2Raw, y2Raw] = d1Match;
    const m1 = monthMap[m1Raw.toLowerCase()];
    const m2 = monthMap[m2Raw.toLowerCase()];
    if (m1 && m2) {
      const year1 = y1Raw || y2Raw || String(currentYear);
      const year2 = y2Raw || y1Raw || String(currentYear);
      const day1 = d1.padStart(2, "0");
      const day2 = d2.padStart(2, "0");
      return {
        departureDate: `${year1}-${m1}-${day1}`,
        returnDate: `${year2}-${m2}-${day2}`,
      };
    }
  }

  const d2Match = text.match(/\b(?:from\s+)?([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\s+(?:to|until|till|-)\s+([A-Za-z]+)?\s*(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b/i);
  if (d2Match) {
    const [, m1Raw, d1, y1Raw, m2Raw, d2, y2Raw] = d2Match;
    const m1 = monthMap[m1Raw.toLowerCase()];
    const m2 = monthMap[(m2Raw || m1Raw).toLowerCase()];
    if (m1 && m2) {
      const year1 = y1Raw || y2Raw || String(currentYear);
      const year2 = y2Raw || y1Raw || String(currentYear);
      const day1 = d1.padStart(2, "0");
      const day2 = d2.padStart(2, "0");
      return {
        departureDate: `${year1}-${m1}-${day1}`,
        returnDate: `${year2}-${m2}-${day2}`,
      };
    }
  }

  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\s*(?:to|until|till|-)\s*(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return { departureDate: isoMatch[1], returnDate: isoMatch[2] };
  }

  return null;
};

const cleanPlaceName = (name) => {
  if (!name) return "";
  const cleaned = String(name)
    .replace(/^(?:we\s+are\s+(?:starting|leaving|coming)(?:\s+from)?|i\s+am\s+(?:starting|leaving|coming)(?:\s+from)?|i'm\s+(?:starting|leaving|coming)(?:\s+from)?)\s+/i, "")
    .replace(/^(?:we\s+are|i\s+am|i'm|we're|they\s+are|we|i)\s+/i, "")
    .replace(/^(?:starting|leaving|coming)?\s*from\s+/i, "")
    .replace(/^(?:to|visit|go|travel|head|starting|leaving)\s+/i, "")
    .replace(/\s+(?:from|to|with|by|on|for|starting|leaving)(?:\s+.*)?$/i, "")
    .replace(/\s+(?:please|pls|thanks|thank you)$/i, "")
    .trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

const knownDestinationSet = new Set([
  ...tamilNaduDestinations.map((item) => item.split(",")[0].trim().toLowerCase()),
  "kumbakonam", "rameswaram", "thanjavur", "pondicherry", "puducherry",
  "munnar", "coorg", "goa", "mysore", "mysuru", "bengaluru", "bangalore",
  "hyderabad", "mumbai", "delhi", "new delhi", "kochi", "varkala", "alleppey",
  "tirupati", "vellore", "salem", "erode", "namakkal", "karur", "trichy",
  "tiruchirappalli", "tirunelveli", "nagercoil", "pollachi", "dindigul",
  "coonoor", "kotagiri", "kollam", "trivandrum", "thiruvananthapuram",
  "jaipur", "udaipur", "manali", "shimla", "rishikesh", "varanasi", "agra",
  "darjeeling", "gangtok", "hampi", "gokarna", "leh", "ladakh", "srinagar",
  "paris", "london", "tokyo", "dubai", "singapore", "bali", "bangkok",
]);

const isKnownDestinationName = (name) => knownDestinationSet.has(String(name || "").trim().toLowerCase());

const extractNaturalLanguagePreferences = (rawInput) => {
  const text = String(rawInput || "").trim();
  const lower = text.toLowerCase();
  const extracted = {};

  // Check if message is a general question or conversational greeting (don't swallow step-specific answers like "no")
  const isQuestionOrGeneral = /\?$/.test(text)
    || /^(when|how|what|why|who|where|which|can you|could you|tell me|is it|should i|do i|will)\b/i.test(text)
    || /^(hi|hello|hey|help|thanks|thank you)$/i.test(text);

  if (isQuestionOrGeneral) {
    extracted.isGeneralQuestion = true;
  }

  // Dates
  const dateRange = extractDateRange(text);
  if (dateRange) {
    extracted.departureDate = dateRange.departureDate;
    extracted.returnDate = dateRange.returnDate;
  }

  // Travelling with
  const companionMatch = text.match(/\b(?:with\s+(?:my\s+)?)?(family|friends?|couple|partner|spouse|wife|husband|colleagues?|coworkers?|team)\b/i);
  if (companionMatch) {
    extracted.travellingWith = normalizeTravelCompanion(companionMatch[1]);
  } else if (/\b(alone|solo|by myself)\b/i.test(text)) {
    extracted.travellingWith = "Solo";
    extracted.travellers = 1;
  }

  // Travellers count
  const travellersMatch = text.match(/\b(\d+)\s*(?:travellers?|travelers?|people|persons?|members?|guests?|adults?)\b/i)
    || text.match(/\b(?:the\s+)?(?:number\s+of\s+(?:persons?|people|travellers?|travelers?|members?|guests?)(?:\s+(?:is|are|=|:))?)\s*(\d+)\b/i)
    || text.match(/\b(?:we are|group of|total of)\s*(\d+)\b/i);
  if (travellersMatch) {
    extracted.travellers = parseInt(travellersMatch[1], 10);
  } else if (extracted.travellingWith === "Couple") {
    extracted.travellers = 2;
  }

  // Transport
  const transportMatch = text.match(/\b(?:by|via|taking|in\s+a|using\s+a)?\s*(bus|train|flight|flight\s+tickets?|car|cab|taxi|bike|self-drive|drive)\b/i);
  if (transportMatch) {
    const rawTransport = transportMatch[1].toLowerCase();
    if (rawTransport.includes("bus")) extracted.transport = "Bus";
    else if (rawTransport.includes("train")) extracted.transport = "Train";
    else if (rawTransport.includes("flight")) extracted.transport = "Flight";
    else if (rawTransport.includes("bike")) extracted.transport = "Bike";
    else if (rawTransport.includes("car") || rawTransport.includes("cab") || rawTransport.includes("taxi") || rawTransport.includes("drive")) extracted.transport = "Car";
  }

  // Budget (only treat 4-digit numbers as budget when accompanied by currency/budget clue and not inside YYYY-MM-DD)
  const textNoDates = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
  const textNoCommas = textNoDates.replace(/,/g, "");
  const explicitBudgetMatch = textNoCommas.match(/(?:budget|cost|fund|around|approx|upto|up\s*to)\s*(?:is|of|:|=)?\s*(?:₹|rs\.?|inr|\$|usd|eur|gbp|aed|jpy)?\s*(\d{3,7})\b/i)
    || textNoCommas.match(/(?:₹|rs\.?|inr|\$|usd|eur|gbp|aed|jpy)\s*(\d{3,7})\b/i)
    || textNoCommas.match(/\b(\d{3,7})\s*(?:₹|rs\.?|inr|usd|eur|gbp|aed|jpy|\/-)\b/i);
  if (explicitBudgetMatch && parseInt(explicitBudgetMatch[1], 10) >= 100) {
    extracted.budget = parseInt(explicitBudgetMatch[1], 10);
  }

  // Travel style
  const styles = [];
  if (/\b(relax|relaxing|chill|peaceful)\b/i.test(lower)) styles.push("Relaxing");
  if (/\b(adventure|trek|trekking|hiking|camp|camping)\b/i.test(lower)) styles.push("Adventure");
  if (/\b(sightseeing|tour|attractions?)\b/i.test(lower)) styles.push("Sightseeing");
  if (/\b(nature|scenic|greenery|hills|mountains|waterfalls?)\b/i.test(lower)) styles.push("Nature");
  if (/\b(culture|cultural|heritage|temple|temples|history|historical)\b/i.test(lower)) styles.push("Cultural");
  if (styles.length > 0) {
    extracted.travelStyle = styles.join(", ");
  }

  // Food / Restaurants
  if (/\b(vegetarian|veg)\b/i.test(lower) && !/\bnon[-\s]?veg\b/i.test(lower)) extracted.foodPreference = "Vegetarian";
  else if (/\b(non[-\s]?veg|non-vegetarian)\b/i.test(lower)) extracted.foodPreference = "Non-vegetarian";
  else if (/\b(local|traditional|south indian|north indian|authentic)\b/i.test(lower)) extracted.foodPreference = "Local cuisine";

  // Accommodation
  if (/\b(resort|resorts)\b/i.test(lower)) {
    extracted.accommodationNeeded = true;
    extracted.accommodation = "Resort";
  } else if (/\b(hotel|hotels|lodge|lodging)\b/i.test(lower)) {
    extracted.accommodationNeeded = true;
    extracted.accommodation = "Hotel";
  } else if (/\b(homestay|homestays)\b/i.test(lower)) {
    extracted.accommodationNeeded = true;
    extracted.accommodation = "Homestay";
  } else if (/\b(hostel|hostels|dorm)\b/i.test(lower)) {
    extracted.accommodationNeeded = true;
    extracted.accommodation = "Hostel";
  } else if (/\b(no\s+stay|no\s+hotel|no\s+accommodation|day\s+trip)\b/i.test(lower)) {
    extracted.accommodationNeeded = false;
    extracted.accommodation = null;
  }

  // 1. Explicit destination change: 'Change destination to Chennai', 'Switch to Kumbakonam', 'New destination: Madurai'
  const changeMatch = text.match(/\b(?:change|switch|update|set)(?:\s+(?:the|my|our))?(?:\s+trip)?\s+destination(?:\s+to|\s*[:=])?\s+([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i)
    || text.match(/\b(?:change|switch|update)(?:\s+(?:the|my|our))?(?:\s+trip)?\s+to\s+([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i)
    || text.match(/\b(?:new\s+destination|make\s+it|instead(?:\s+let's|\s+lets|\s+we\s+want\s+to)?(?:\s+go|\s+visit|\s+travel|\s+head)?(?:\s+to)?)\s*[:=]?\s*([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i)
    || text.match(/\bactually(?:\s+let's|\s+lets|\s+we\s+want\s+to)?\s+(?:go|travel|head|visit)?\s*(?:to\s+)?([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);
  if (changeMatch && !/^(?:starting|leaving|coming|origin|start|from)\b/i.test(changeMatch[1].trim())) {
    const candidate = cleanPlaceName(changeMatch[1]);
    if (candidate && !/^(?:destination|trip|place|city)$/i.test(candidate)) {
      extracted.destination = candidate;
      extracted.explicitChange = true;
      return extracted;
    }
  }

  // 2. Explicit destination statement: 'My destination is Chennai' / 'Destination: Karur' / 'Destination Kumbakonam'
  const explicitDestMatch = text.match(/\b(?:my|our|new)?\s*destination\s*(?:is|to|=|:|\s)\s*([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);
  if (explicitDestMatch) {
    const candidate = cleanPlaceName(explicitDestMatch[1]);
    if (candidate && !/^(?:not set|none|empty)$/i.test(candidate)) {
      extracted.destination = candidate;
      extracted.destinationIntent = true;
      return extracted;
    }
  }

  // 1b. Explicit starting location change: 'Change starting location to Namakkal', 'Update origin to Velur'
  const changeStartMatch = text.match(/\b(?:change|switch|update|set)(?:\s+my)?(?:\s+trip)?\s+(?:starting\s+(?:location|city|point)|origin|start)\s+to\s+([A-Za-z\s]+?)(?=[,.!?]|$)/i);
  if (changeStartMatch) {
    extracted.startingLocation = cleanPlaceName(changeStartMatch[1]);
    extracted.explicitStartChange = true;
    return extracted;
  }

  // 2b. Explicit starting location statement: 'My starting location is Chennai' / 'Starting location: Namakkal'
  const explicitStartMatch = text.match(/\b(?:my|our)?\s*(?:starting\s+(?:location|city|point)|origin|start)\s*(?:is|to|=|:)\s*([A-Za-z\s]+?)(?=\s+to|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);
  if (explicitStartMatch) {
    extracted.startingLocation = cleanPlaceName(explicitStartMatch[1]);
  }

  // Clean non-location clauses for route matching
  const cleanedText = text
    .replace(/\b(?:from\s+)?\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+\d{4})?\s+(?:to|until|till|-)\s+\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+\d{4})?\b/ig, " ")
    .replace(/\b(?:from\s+)?[A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+\d{4})?\s+(?:to|until|till|-)\s+[A-Za-z]*\s*\d{1,2}(?:st|nd|rd|th)?(?:\s+\d{4})?\b/ig, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\s*(?:to|until|till|-)\s*\d{4}-\d{2}-\d{2}\b/ig, " ")
    .replace(/\b(?:the\s+)?(?:number\s+of\s+(?:persons?|people|travellers?|travelers?|members?|guests?)(?:\s+(?:is|are|=|:))?)\s*\d+/ig, " ")
    .replace(/\b(?:with\s+)?(?:budget|cost|around|approx|is)\s*(?:₹|rs\.?|inr)?\s*[\d,]+/ig, " ")
    .replace(/\bwith\s+(?:my\s+)?[a-z0-9_-]+/ig, " ")
    .replace(/\b(?:by|via|on|in)\s+(?:bus|train|car|cab|bike|flight)/ig, " ")
    .replace(/\b(?:travel|go)\s+by\s+[a-z]+/ig, " ")
    .replace(/\s+/g, " ")
    .trim();

  // 3. Explicit intent to destination: 'I want to go to Karur', 'I want to plan a trip to Kumbakonam', 'Plan a trip to Ooty', 'Trip to Kumbakonam', 'Visit Kumbakonam'
  const intentMatch = cleanedText.match(/\b(?:(?:i|we)\s+)?(?:want|would like)\s+to\s+(?:plan\s+(?:a\s+)?(?:trip|vacation|tour|holiday)\s+to|visit|go\s+to|travel\s+to|head\s+to)\s+([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i)
    || cleanedText.match(/\b(?:(?:i\s+)?(?:planning|plan|going|heading)\s+to\s+(?:visit|go\s+to|travel\s+to|head\s+to)?|(?:plan|planning)\s+(?:a\s+)?(?:trip|vacation|tour|holiday)\s+(?:to|for)|(?:a\s+)?(?:trip|vacation|tour|holiday)\s+to|(?:let's|lets)\s+(?:go\s+to|visit|head\s+to)|(?:visit|go\s+to|travel\s+to|head\s+to|heading\s+to|going\s+to))\s+([A-Za-z][A-Za-z\s.-]*?)(?=\s+from|\s+on|\s+between|\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);

  // 4. Starting location only: 'I am starting from Karur', 'starting from Coimbatore', 'from velur'
  const fromOnly = cleanedText.match(/\b(?:(?:we\s+are\s+|i\s+am\s+|i'm\s+|we're\s+)?(?:starting|leaving|coming)\s+from|from)\s+([A-Za-z\s]+?)(?=\s+\d|\s+to|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);

  // 5. Dual route: from <origin> to <dest>
  const fromTo = cleanedText.match(/\b(?:starting|leaving|coming\s+)?from\s+([A-Za-z\s]+?)\s+(?:to|heading\s+to)\s+([A-Za-z\s]+?)(?=\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);
  // Dual route: to <dest> from <origin>
  const toFrom = cleanedText.match(/\b(?:to|(?:go|travel|head|trip|visit)\s+(?:to\s+)?)\s*([A-Za-z\s]+?)\s+(?:starting\s+)?from\s+([A-Za-z\s]+?)(?=\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);
  const strippedOfPronouns = cleanedText.replace(/^(?:we\s+are|i\s+am|i'm|we're|they\s+are|we|i|leaving|starting|coming)\s+/i, "").trim();
  const destFromOrigin = strippedOfPronouns.match(/^([A-Za-z\s]+?)\s+(?:starting\s+|leaving\s+|coming\s+)?from\s+([A-Za-z\s]+?)(?=\s+\d|\s+for|\s+with|\s+by|\s+in|[,.!?]|$)/i);

  if (fromTo) {
    extracted.startingLocation = cleanPlaceName(fromTo[1]);
    extracted.destination = cleanPlaceName(fromTo[2]);
    extracted.destinationIntent = true;
  } else if (toFrom) {
    extracted.destination = cleanPlaceName(toFrom[1]);
    extracted.startingLocation = cleanPlaceName(toFrom[2]);
    extracted.destinationIntent = true;
  } else if (destFromOrigin && !/^(?:starting|leaving|coming|from)$/i.test(destFromOrigin[1].trim())) {
    extracted.destination = cleanPlaceName(destFromOrigin[1]);
    extracted.startingLocation = cleanPlaceName(destFromOrigin[2]);
    extracted.destinationIntent = true;
  } else {
    if (intentMatch) {
      extracted.destination = cleanPlaceName(intentMatch[1]);
      extracted.destinationIntent = true;
    }
    if (fromOnly) extracted.startingLocation = cleanPlaceName(fromOnly[1]);
  }

  // Standalone place name fallback ONLY when not a question, greeting, transport, budget, food, or accommodation
  const hasOtherPreference = extracted.transport || extracted.budget || extracted.travelStyle || extracted.foodPreference || extracted.accommodationNeeded !== undefined || extracted.travellers || extracted.travellingWith;
  if (!extracted.destination && !extracted.startingLocation && !hasOtherPreference && !extracted.isGeneralQuestion) {
    const raw = cleanedText
      .replace(/^(?:i\s+)?(?:want|would like|need|plan|am planning|am going|am travelling|am traveling)\s+/i, "")
      .replace(/^(?:to\s+)?(?:go|travel|visit|head)\s+(?:to\s+)?/i, "")
      .replace(/^(?:we\s+are\s+|i\s+am\s+|i'm\s+)?(?:starting|coming|leaving)\s+(?:from\s+)?/i, "")
      .replace(/^(?:a\s+)?(?:trip|tour|journey|vacation)\s+(?:to\s+)?/i, "")
      .replace(/^to\s+/i, "")
      .replace(/^from\s+/i, "")
      .replace(/[,.!?]+$/g, "")
      .trim();
    if (raw.length >= 2 && !/^(yes|no|hi|hello|hey|help|thanks|sure|ok|okay)$/i.test(raw)) {
      extracted.locationOnly = cleanPlaceName(raw);
    }
  }

  return extracted;
};

const extractRouteDetails = extractNaturalLanguagePreferences;

const parseDateOnly = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
};

const formatChatDate = (date) => {
  const parsedDate = parseDateOnly(date);
  if (!parsedDate) return "—";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(parsedDate);
};

const extractLocationString = (val) => {
  if (!val) return "";
  let str = "";
  if (typeof val === "string") {
    str = val;
  } else if (typeof val === "object" && val !== null) {
    str = val.name || val.label || val.city || val.value || "";
  }
  str = String(str).trim();
  if (!str) return "";
  return cleanPlaceName(str.split(",")[0].trim());
};

const buildInitialAnswers = (t) => {
  const ans = {};
  if (!t || typeof t !== "object") return ans;

  // 1. Destination
  const rawDest = t.destination
    ?? t.dest
    ?? t.destinationCity
    ?? t.targetCity
    ?? t.to
    ?? t.destination_city;
  const cleanDest = extractLocationString(rawDest);
  if (cleanDest) {
    ans.destination = cleanDest;
  }

  // 2. Starting location / Origin
  const rawStart = t.startingLocation
    ?? t.startLocation
    ?? t.startingCity
    ?? t.startCity
    ?? t.startingPoint
    ?? t.startPoint
    ?? t.origin
    ?? t.from
    ?? t.source
    ?? t.departureCity
    ?? t.departureLocation
    ?? t.departure
    ?? t.starting_location
    ?? t.start_location
    ?? t.starting_city;
  const cleanStart = extractLocationString(rawStart);
  if (cleanStart) {
    ans.startingLocation = cleanStart;
  }

  // 3. Dates
  const startDate = t.startDate || t.departureDate || "";
  const endDate = t.endDate || t.returnDate || "";
  if (startDate && endDate) {
    ans.departureDate = startDate;
    ans.returnDate = endDate;
  }

  // 4. Budget
  const budget = t.budget ?? t.totalBudget ?? t.groupBudget;
  if (budget != null && Number(budget) > 0) {
    ans.budget = Number(budget);
  }

  // 5. Transport
  const transport = t.transport || t.travelMode || t.mode;
  if (transport && typeof transport === "string" && transport.trim()) {
    ans.transport = transport.trim();
  }

  // 6. Travellers & Travelling With
  if (t.travellers && Number(t.travellers) > 0) {
    ans.travellers = Number(t.travellers);
  }
  if (t.travellingWith && typeof t.travellingWith === "string" && t.travellingWith.trim()) {
    ans.travellingWith = t.travellingWith.trim();
  }

  // 7. Travel style, food, accommodation, activities
  if (t.travelStyle && typeof t.travelStyle === "string" && t.travelStyle.trim()) {
    ans.travelStyle = t.travelStyle.trim();
  }
  if (t.foodPreference && typeof t.foodPreference === "string" && t.foodPreference.trim()) {
    ans.foodPreference = t.foodPreference.trim();
  }
  if (t.accommodationNeeded !== undefined && t.accommodationNeeded !== null) {
    ans.accommodationNeeded = Boolean(t.accommodationNeeded);
  }
  if (t.accommodation && typeof t.accommodation === "string" && t.accommodation.trim()) {
    ans.accommodation = t.accommodation.trim();
  }
  if (t.accommodationBudget && Number(t.accommodationBudget) > 0) {
    ans.accommodationBudget = Number(t.accommodationBudget);
  }
  if (t.activities && typeof t.activities === "string" && t.activities.trim()) {
    ans.activities = t.activities.trim();
  }
  return ans;
};

function AIPage({ trip, onUpdateTrip, onNewTrip, onClose }) {
  const [answers, setAnswers] = useState(() => buildInitialAnswers(trip));
  const [currentStep, setCurrentStep] = useState(() => nextAiStep(buildInitialAnswers(trip)));
  const [messages, setMessages] = useState(() => {
    const initAns = buildInitialAnswers(trip);
    const step = nextAiStep(initAns);
    const question = questionForAiStep(step, initAns);
    return [
      { role: "assistant", text: `Hey! I'm your TripMate AI travel planner ✨\n\nI'll help you plan a trip around your preferences.\n\n${question}`, time: "Just now" },
    ];
  });
  const [history, setHistory] = useState([]);
  const [styleChoices, setStyleChoices] = useState([]);
  const [dateInputs, setDateInputs] = useState(() => {
    const initAns = buildInitialAnswers(trip);
    return { departureDate: initAns.departureDate || "", returnDate: initAns.returnDate || "" };
  });
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [sendingPreferences, setSendingPreferences] = useState(false);
  const [preferencesSent, setPreferencesSent] = useState(false);
  const requestInFlightRef = useRef(false);
  const answerInFlightRef = useRef(false);
  const responseTimeoutRef = useRef(null);
  const chatEndRef = useRef(null);
  const buildTripSyncKey = (t) => `${t?.id || ""}_${t?.destination || ""}_${t?.startingLocation || t?.startLocation || t?.origin || ""}_${t?.startDate || ""}_${t?.endDate || ""}_${t?.budget || ""}`;
  const internalUpdateRef = useRef(false);
  const tripSyncKey = buildTripSyncKey(trip);
  const lastSyncKeyRef = useRef(tripSyncKey);
  const complete = currentStep === "complete";
  const destination = extractLocationString(trip?.destination) || answers.destination || "";
  const selectedStyles = styleChoices;

  const syncTripUpdate = (fields) => {
    if (trip) {
      lastSyncKeyRef.current = buildTripSyncKey({ ...trip, ...fields });
    } else {
      internalUpdateRef.current = true;
    }
    onUpdateTrip?.(fields);
  };

  const buildTripUpdatesFromAnswers = (ans) => {
    const tripUpdates = {};
    if (ans.destination) {
      tripUpdates.destination = ans.destination;
      if (trip?.country) {
        tripUpdates.country = trip.country;
        tripUpdates.currency = trip.currency || currencyForDestination(ans.destination, trip.country);
      } else {
        tripUpdates.currency = currencyForDestination(ans.destination);
      }
    }
    if (ans.startingLocation) tripUpdates.startingLocation = ans.startingLocation;
    if (ans.transport) tripUpdates.transport = ans.transport;
    if (ans.departureDate && ans.returnDate) {
      tripUpdates.startDate = ans.departureDate;
      tripUpdates.endDate = ans.returnDate;
      tripUpdates.dates = formatTripDates(ans.departureDate, ans.returnDate);
      const dayCount = Math.round((new Date(`${ans.returnDate}T00:00:00`) - new Date(`${ans.departureDate}T00:00:00`)) / 86400000) + 1;
      if (Number.isFinite(dayCount) && dayCount > 0) tripUpdates.days = dayCount;
    }
    if (ans.travellers != null) tripUpdates.travellers = ans.travellers;
    if (ans.travellingWith) tripUpdates.travellingWith = ans.travellingWith;
    if (ans.budget != null) tripUpdates.budget = ans.budget;
    if (ans.travelStyle) tripUpdates.travelStyle = ans.travelStyle;
    if (ans.accommodationNeeded != null) tripUpdates.accommodationNeeded = ans.accommodationNeeded;
    if (ans.accommodation !== undefined) tripUpdates.accommodation = ans.accommodation;
    if (ans.accommodationBudget !== undefined) tripUpdates.accommodationBudget = ans.accommodationBudget;
    if (ans.foodPreference) tripUpdates.foodPreference = ans.foodPreference;
    if (ans.activities != null) tripUpdates.activities = ans.activities;
    return tripUpdates;
  };

  useEffect(() => {
    if (internalUpdateRef.current) {
      internalUpdateRef.current = false;
      lastSyncKeyRef.current = tripSyncKey;
      return;
    }
    if (tripSyncKey !== lastSyncKeyRef.current) {
      lastSyncKeyRef.current = tripSyncKey;
      const initAns = buildInitialAnswers(trip);
      const step = nextAiStep(initAns);
      const question = questionForAiStep(step, initAns);
      setAnswers(initAns);
      setCurrentStep(step);
      setHistory([]);
      setStyleChoices([]);
      setDateInputs({ departureDate: initAns.departureDate || "", returnDate: initAns.returnDate || "" });
      setInput("");
      setTyping(false);
      setPreferencesSent(false);
      setMessages([
        { role: "assistant", text: `Hey! I'm your TripMate AI travel planner ✨\n\nI'll help you plan a trip around your preferences.\n\n${question}`, time: "Just now" },
      ]);
    }
  }, [tripSyncKey, trip]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, typing, sendingPreferences, complete]);

  useEffect(() => {
    const inputId = currentStep === "dates" ? "tripmate-departure-date" : "tripmate-chat-input";
    document.getElementById(inputId)?.focus();
  }, [currentStep, typing, complete]);

  useEffect(() => () => {
    if (responseTimeoutRef.current) window.clearTimeout(responseTimeoutRef.current);
  }, []);

  const addAssistantMessage = (text) => {
    setMessages((items) => [...items, { role: "assistant", text, time: "Just now" }]);
  };

  const answerForStep = (value) => {
    const answer = typeof value === "string" ? value.trim() : value;
    const updated = { ...answers };
    const extracted = typeof answer === "string" ? extractRouteDetails(answer) : {};
    const prevDestination = updated.destination;
    const prevStartingLocation = updated.startingLocation;

    // 1. Explicit destination change, intent, or standalone destination switch (at complete step or known destination mid-flow)
    const bareDestinationSwitch = extracted.locationOnly
      && currentStep !== "destination"
      && currentStep !== "startingLocation"
      && (complete || isKnownDestinationName(extracted.locationOnly));
    if (extracted.destination && (extracted.explicitChange || extracted.destinationIntent || currentStep === "destination" || !updated.destination)) {
      updated.destination = extracted.destination;
    } else if (bareDestinationSwitch) {
      updated.destination = extracted.locationOnly;
    }

    // 1b. Explicit starting location change at any step: e.g. "Change starting location to Namakkal"
    if (extracted.startingLocation && (extracted.explicitStartChange || currentStep === "startingLocation" || !updated.startingLocation)) {
      updated.startingLocation = extracted.startingLocation;
    }

    // 2. Transport
    if (extracted.transport) {
      updated.transport = extracted.transport;
    }

    // 3. Dates from natural language (e.g. "from 1 Dec to 5 Dec")
    if (extracted.departureDate && extracted.returnDate) {
      updated.departureDate = extracted.departureDate;
      updated.returnDate = extracted.returnDate;
      setDateInputs({ departureDate: extracted.departureDate, returnDate: extracted.returnDate });
    }

    // 4. Travellers count
    if (extracted.travellers != null) {
      updated.travellers = extracted.travellers;
      if (extracted.travellers === 1 && !updated.travellingWith) updated.travellingWith = "Solo";
      else if (updated.travellingWith === "Solo" && extracted.travellers > 1) delete updated.travellingWith;
    }

    // 5. Travelling with
    if (extracted.travellingWith) {
      updated.travellingWith = extracted.travellingWith;
    }

    // 6. Budget
    if (extracted.budget != null && currentStep !== "accommodationBudget") {
      updated.budget = extracted.budget;
    }

    // 7. Travel style
    if (extracted.travelStyle) {
      updated.travelStyle = extracted.travelStyle;
    }

    // 8. Food preference
    if (extracted.foodPreference) {
      updated.foodPreference = extracted.foodPreference;
    }

    // 9. Accommodation
    if (extracted.accommodationNeeded != null) {
      updated.accommodationNeeded = extracted.accommodationNeeded;
    }
    if (extracted.accommodation) {
      updated.accommodation = extracted.accommodation;
    }

    const destinationChanged = Boolean(updated.destination && updated.destination !== prevDestination);
    const startingLocationChanged = Boolean(updated.startingLocation && updated.startingLocation !== prevStartingLocation);
    const updatedViaIntent = destinationChanged || startingLocationChanged;

    // Step-specific validations & fallbacks (skip rejecting an unrelated currentStep when user switched destination/origin):
    if (currentStep === "destination") {
      let resolvedDestination = extracted.destination || extracted.locationOnly;
      if (!resolvedDestination && typeof answer === "string" && answer.length >= 2 && !extracted.startingLocation && !extracted.transport && !extracted.budget) {
        resolvedDestination = cleanPlaceName(answer);
      }
      if (resolvedDestination) {
        updated.destination = resolvedDestination;
      } else if (extracted.startingLocation || updated.startingLocation) {
        // user provided starting location instead
      } else {
        throw new Error("Please enter a valid destination city or place (e.g. Karur, Chennai, Paris).");
      }
    }

    if (currentStep === "startingLocation" && !updatedViaIntent) {
      let resolvedStartingLocation = extracted.startingLocation || extracted.locationOnly;
      if (!resolvedStartingLocation && typeof answer === "string" && answer.length >= 2 && !extracted.destination) {
        resolvedStartingLocation = cleanPlaceName(answer);
      }
      if (!resolvedStartingLocation && !updated.startingLocation) {
        throw new Error("Please enter a valid starting city or town (e.g. Namakkal, Velur, Coimbatore).");
      }
      if (resolvedStartingLocation) {
        updated.startingLocation = resolvedStartingLocation;
      }
    }

    if (currentStep === "transport" && !updated.transport && !updatedViaIntent) {
      updated.transport = extracted.transport || answer;
    }

    if (currentStep === "travellers" && updated.travellers == null && !updatedViaIntent) {
      const travellerCount = /\b(solo|alone|by myself)\b/i.test(answer)
        ? 1
        : Number(String(answer).match(/\d+/)?.[0]);
      if (!Number.isSafeInteger(travellerCount) || travellerCount < 1) {
        throw new Error("Enter a whole number of travellers greater than zero.");
      }
      updated.travellers = travellerCount;
      if (travellerCount === 1) updated.travellingWith = "Solo";
      else if (updated.travellingWith === "Solo") delete updated.travellingWith;
    }

    if (currentStep === "travellingWith" && !updated.travellingWith && !updatedViaIntent) {
      const companion = normalizeTravelCompanion(answer) || answer;
      if (/^solo$/i.test(companion) && Number(updated.travellers) > 1) {
        throw new Error("You entered more than one traveller. Choose Friends, Family, Couple, or Others.");
      }
      updated.travellingWith = companion;
    }

    if (currentStep === "dates" && (!updated.departureDate || !updated.returnDate) && !updatedViaIntent) {
      updated.departureDate = value.departureDate;
      updated.returnDate = value.returnDate;
    }

    if (currentStep === "budget" && updated.budget == null && !updatedViaIntent) {
      const amount = Number(String(answer).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Enter a budget amount greater than zero.");
      }
      updated.budget = amount;
    }

    if (currentStep === "accommodationBudget" && updated.accommodationBudget == null && !updatedViaIntent) {
      const amount = Number(String(answer).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Enter an accommodation budget per night greater than zero.");
      }
      updated.accommodationBudget = amount;
    }

    if (currentStep === "travelStyle" && !updated.travelStyle && !updatedViaIntent) {
      if (Array.isArray(answer)) {
        if (answer.length === 0) throw new Error("Choose at least one travel style.");
        updated.travelStyle = answer.join(", ");
      } else {
        updated.travelStyle = answer;
      }
    }

    if (currentStep === "accommodationNeeded" && updated.accommodationNeeded == null && !updatedViaIntent) {
      const needsAccommodation = /^yes$/i.test(answer);
      updated.accommodationNeeded = needsAccommodation;
      if (!needsAccommodation) {
        updated.accommodation = null;
        updated.accommodationBudget = null;
      }
    }

    if (currentStep === "accommodation" && !updated.accommodation && !updatedViaIntent) {
      updated.accommodation = answer;
    }

    if (currentStep === "foodPreference" && !updated.foodPreference && !updatedViaIntent) {
      updated.foodPreference = answer;
    }

    if (currentStep === "activities" && updated.activities == null && !updatedViaIntent) {
      updated.activities = answer;
    }

    // Synchronize all updated preferences to the selected trip in main application state
    const tripUpdates = buildTripUpdatesFromAnswers(updated);

    if (Object.keys(tripUpdates).length > 0) {
      syncTripUpdate(tripUpdates);
    }

    return updated;
  };

  const submitAnswer = (value) => {
    if (answerInFlightRef.current || typing || sendingPreferences) return;
    if (complete && typeof value === "string") {
      const text = value.trim();
      if (!text) return;
      const probe = extractRouteDetails(text);
      const hasPrefUpdate = Boolean(probe.destination || probe.locationOnly || probe.startingLocation || probe.transport || probe.budget || probe.departureDate || probe.travellers || probe.travellingWith || probe.accommodationNeeded !== undefined || probe.foodPreference || probe.travelStyle);
      if (!hasPrefUpdate || probe.isGeneralQuestion) {
        const tripCurrency = trip?.currency || currencyForDestination(answers.destination || trip?.destination, trip?.country);
        answerInFlightRef.current = true;
        setInput("");
        setMessages((items) => [...items, { role: "user", text, time: "Just now" }]);
        setTyping(true);
        sendAiChatRequest({
          message: text,
          tripId: trip?.id ? String(trip.id) : null,
          tripPreferences: {
            destination: answers.destination,
            departureDate: answers.departureDate,
            returnDate: answers.returnDate,
            budget: answers.budget,
            travellers: answers.travellers,
            travellingWith: answers.travellingWith,
            startingLocation: answers.startingLocation,
            transport: answers.transport,
            travelStyle: answers.travelStyle,
            accommodation: answers.accommodation,
            accommodationBudget: answers.accommodationNeeded ? answers.accommodationBudget : null,
            foodPreference: answers.foodPreference,
            activities: answers.activities,
            currency: tripCurrency,
          },
        })
          .then((res) => {
            const reply = typeof res?.reply === "string" ? res.reply : "I'm ready to help—try asking about places, routes, or budgets.";
            addAssistantMessage(reply);
          })
          .catch(() => {
            addAssistantMessage("TripMate AI couldn't reach the backend right now. You can still discover places, stays, and dining below.");
          })
          .finally(() => {
            answerInFlightRef.current = false;
            setTyping(false);
          });
        return;
      }
    } else if (complete) {
      return;
    }
    if (currentStep === "dates" && typeof value === "object" && value !== null) {
      const departureDate = parseDateOnly(value?.departureDate);
      const returnDate = parseDateOnly(value?.returnDate);
      if (!departureDate) {
        addAssistantMessage("Choose a valid departure date.");
        return;
      }
      if (!returnDate) {
        addAssistantMessage("Choose a valid return date.");
        return;
      }
      if (value.returnDate < value.departureDate) {
        addAssistantMessage("Your return date cannot be before your departure date.");
        return;
      }
    }

    const answerText = Array.isArray(value)
      ? value.join(", ")
      : typeof value === "string"
        ? value.trim()
        : `${formatChatDate(value.departureDate)} to ${formatChatDate(value.returnDate)}`;
    if (!answerText) return;

    const extracted = typeof value === "string" ? extractRouteDetails(value) : {};

    // General question: only intercept when no explicit destination/origin update was requested
    const isAccommodationYesNo = currentStep === "accommodationNeeded" && /^(yes|no)$/i.test(answerText);
    if (extracted.isGeneralQuestion && !isAccommodationYesNo && !extracted.destination && !extracted.startingLocation && !extracted.explicitChange) {
      answerInFlightRef.current = true;
      setMessages((items) => [...items, { role: "user", text: answerText, time: "Just now" }]);
      setInput("");
      setTyping(true);
      const destText = answers.destination ? ` for ${answers.destination}` : "";
      const reply = `Here's a quick tip${destText}: check seasonal weather closer to departure and pick your destination preferences step by step. Whenever you're ready, let's continue:`;
      responseTimeoutRef.current = window.setTimeout(() => {
        try {
          addAssistantMessage(`${reply}\n\n${questionForAiStep(currentStep, answers)}`);
        } finally {
          answerInFlightRef.current = false;
          responseTimeoutRef.current = null;
          setTyping(false);
        }
      }, 350);
      return;
    }

    let updatedAnswers;
    try {
      updatedAnswers = answerForStep(value);
    } catch (error) {
      addAssistantMessage(error.message);
      return;
    }
    const nextStep = nextAiStep(updatedAnswers);
    answerInFlightRef.current = true;
    setHistory((items) => [...items, { answers, currentStep, styleChoices, dateInputs }]);
    setAnswers(updatedAnswers);
    setPreferencesSent(false);
    if (currentStep === "travelStyle") setStyleChoices([]);
    setInput("");
    setMessages((items) => [...items, { role: "user", text: answerText, time: "Just now" }]);
    setTyping(true);
    responseTimeoutRef.current = window.setTimeout(() => {
      try {
        setCurrentStep(nextStep);
        let prefix = "";
        if (updatedAnswers.destination && updatedAnswers.destination !== answers.destination) {
          prefix = `Got it! I've updated your destination to ${updatedAnswers.destination} 🎯\n\n`;
        } else if (updatedAnswers.startingLocation && updatedAnswers.startingLocation !== answers.startingLocation) {
          prefix = `Got it! I've updated your starting location to ${updatedAnswers.startingLocation} 📍\n\n`;
        }
        addAssistantMessage(`${prefix}${questionForAiStep(nextStep, updatedAnswers)}`);
      } finally {
        answerInFlightRef.current = false;
        responseTimeoutRef.current = null;
        setTyping(false);
      }
    }, 350);
  };

  const toggleTravelStyle = (style) => {
    setStyleChoices((current) => current.includes(style)
      ? current.filter((item) => item !== style)
      : [...current, style]);
  };

  const restart = () => {
    if (requestInFlightRef.current || typing) return;
    if (responseTimeoutRef.current) window.clearTimeout(responseTimeoutRef.current);
    const initAns = buildInitialAnswers(trip);
    const firstStep = nextAiStep(initAns);
    const firstQuestion = questionForAiStep(firstStep, initAns);
    setCurrentStep(firstStep);
    setAnswers(initAns);
    setHistory([]);
    setStyleChoices([]);
    setDateInputs({ departureDate: initAns.departureDate || "", returnDate: initAns.returnDate || "" });
    setInput("");
    setTyping(false);
    setPreferencesSent(false);
    setMessages([{ role: "assistant", text: `Hey! I'm your TripMate AI travel planner ✨\n\nI'll help you plan a trip around your preferences.\n\n${firstQuestion}`, time: "Just now" }]);
  };

  const goBack = () => {
    if (typing || history.length === 0 || requestInFlightRef.current) return;
    const previous = history[history.length - 1];
    setHistory((items) => items.slice(0, -1));
    setAnswers(previous.answers);
    setCurrentStep(previous.currentStep);
    setStyleChoices(previous.styleChoices);
    setDateInputs(previous.dateInputs);
    setInput("");
    setMessages((items) => items.slice(0, -2));
    const tripUpdates = buildTripUpdatesFromAnswers(previous.answers);
    if (Object.keys(tripUpdates).length > 0) {
      syncTripUpdate(tripUpdates);
    }
  };

  const sendPreferences = async () => {
    if (requestInFlightRef.current || preferencesSent) return;
    const tripCurrency = trip?.currency || currencyForDestination(answers.destination || trip?.destination, trip?.country);
    const tripPreferences = {
      destination: answers.destination,
      departureDate: answers.departureDate,
      returnDate: answers.returnDate,
      budget: answers.budget,
      travellers: answers.travellers,
      travellingWith: answers.travellingWith,
      startingLocation: answers.startingLocation,
      transport: answers.transport,
      travelStyle: answers.travelStyle,
      accommodation: answers.accommodation,
      accommodationBudget: answers.accommodationNeeded ? answers.accommodationBudget : null,
      foodPreference: answers.foodPreference,
      activities: answers.activities,
      currency: tripCurrency,
    };

    requestInFlightRef.current = true;
    setSendingPreferences(true);
    setMessages((items) => [...items, {
      role: "user",
      text: "Send my trip preferences",
      time: "Just now",
    }]);
    try {
      const response = await sendAiChatRequest({
        message: "Help me plan my trip with the preferences I provided",
        tripId: trip?.id ? String(trip.id) : null,
        tripPreferences,
      });
      const responseText = typeof response === "string"
        ? response
        : typeof response?.reply === "string"
          ? response.reply
          : JSON.stringify(response, null, 2);
      setMessages((items) => [...items, { role: "assistant", text: responseText, time: "Just now" }]);
      setPreferencesSent(true);
    } catch (error) {
      setMessages((items) => [...items, {
        role: "assistant",
        text: error instanceof TypeError
          ? "I couldn't connect to TripMate's server. Please make sure the Spring Boot backend is running, then try again."
          : error.message || "Your trip preferences could not be sent. Please try again.",
        time: "Just now",
      }]);
    } finally {
      requestInFlightRef.current = false;
      setSendingPreferences(false);
    }
  };

  const aiCurrency = trip?.currency || currencyForDestination(destination || trip?.destination, trip?.country);
  const tripDates = answers.departureDate && answers.returnDate
    ? `${formatChatDate(answers.departureDate)}${answers.departureDate === answers.returnDate ? "" : ` — ${formatChatDate(answers.returnDate)}`}`
    : "Not set";
  const tripBudget = answers.budget ? formatMoney(answers.budget, aiCurrency) : "Not set";
  const progress = complete ? 100 : Math.min(95, Math.round((history.length / 11) * 100));
  const options = optionsForAiStep(currentStep);
  const inputPlaceholders = {
    destination: "For example: Karur, Chennai, Paris...",
    startingLocation: "For example: Namakkal, Velur, Coimbatore...",
    transport: "Choose a mode or enter another",
    travellers: "Enter the number of travellers",
    travellingWith: "Friends, family, couple, or others",
    budget: `Enter your total budget in ${aiCurrency}`,
    accommodation: "Choose accommodation type",
    accommodationBudget: `Enter amount in ${aiCurrency} per night`,
    foodPreference: "Choose or enter your food preference",
    activities: "Example: temples, hikes, or local markets",
  };

  return <div className="mx-auto flex min-h-[calc(100vh-72px)] max-w-[1180px] flex-col px-4 py-5 md:px-8 md:py-7">
    <header className="mb-5 flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onClose} aria-label="Close trip planner" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-[#68716a] transition hover:border-[#bdcbbf] hover:text-forest"><ArrowRight size={17} className="rotate-180" /></button>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-forest text-white shadow-[0_8px_24px_rgba(49,91,73,.18)]"><Sparkles size={20} /></span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#91a096]">TripMate AI</p>
          <h1 className="truncate font-display text-[18px] font-bold tracking-[-0.03em] text-ink sm:text-[22px]">{destination ? `Planning your ${destination.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())} adventure` : "Plan your next trip"}</h1>
          <p className="mt-0.5 truncate text-[11px] text-muted">{tripDates} · Budget {tripBudget}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {onNewTrip && (
          <button onClick={onNewTrip} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-[11px] font-semibold text-forest transition hover:bg-canvas">
            <Plus size={14} /> New trip
          </button>
        )}
        <button onClick={restart} className="hidden h-10 items-center gap-2 rounded-xl border border-line bg-white px-3 text-[11px] font-semibold text-[#68716a] transition hover:bg-canvas sm:flex">
          <RotateCcwIcon /> Restart
        </button>
      </div>
    </header>

    <div className="flex min-h-0 flex-1 overflow-hidden rounded-[22px] border border-line bg-[#fdfdfb] shadow-[0_18px_55px_rgba(37,55,45,.08)]">
      <aside className="hidden w-[250px] shrink-0 flex-col border-r border-line bg-[#f8faf7] p-5 lg:flex">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#95a096]">Trip details</p>
        <div className="mt-4 space-y-4">
          <div className="flex gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e8f1ea] text-forest"><MapPin size={16} /></span><div><p className="text-[10px] text-muted">Destination</p><p className="mt-0.5 text-[12px] font-semibold text-ink">{destination || "Not set"}</p></div></div>
          <div className="flex gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e8f1ea] text-forest"><MapPin size={16} /></span><div><p className="text-[10px] text-muted">Starting from</p><p className="mt-0.5 text-[12px] font-semibold text-ink">{answers.startingLocation || "Not set"}</p></div></div>
          <div className="flex gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f5eee6] text-[#a66a43]"><CalendarDays size={16} /></span><div><p className="text-[10px] text-muted">Dates</p><p className="mt-0.5 text-[12px] font-semibold text-ink">{tripDates}</p></div></div>
          <div className="flex gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eceff7] text-[#68709a]"><Wallet size={16} /></span><div><p className="text-[10px] text-muted">Budget</p><p className="mt-0.5 text-[12px] font-semibold text-ink">{tripBudget}</p></div></div>
        </div>
        <div className="mt-auto border-t border-line pt-4">
          <div className="mb-2 flex items-center justify-between text-[10px]"><span className="font-semibold text-[#68716a]">Planning progress</span><span className="text-muted">{progress}%</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#e7ece7]"><div className="h-full rounded-full bg-forest transition-all duration-500" style={{ width: `${progress}%` }} /></div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center justify-between border-b border-line px-4 sm:px-6">
          <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#67a274] ring-4 ring-[#edf4ef]" /><span className="text-[11px] font-semibold text-forest">TripMate AI is ready</span></div>
          <div className="flex items-center gap-2">
            {history.length > 0 && !complete && <button onClick={goBack} disabled={typing || sendingPreferences} className="rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-[#68716a] hover:bg-canvas disabled:opacity-50">Back</button>}
            <button onClick={restart} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-[#68716a] hover:bg-canvas sm:hidden"><RotateCcwIcon /> Restart</button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-[#f8faf7] px-4 py-2.5 text-[11px] lg:hidden">
          <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-ink border border-line">{destination || "Destination not set"}</span>
          {answers.startingLocation && <span className="rounded-full bg-white px-2.5 py-1 text-muted border border-line">From {answers.startingLocation}</span>}
          <span className="ml-auto font-semibold text-forest">{progress}%</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 md:px-8">
          <div className="mx-auto max-w-[760px] space-y-5">
            {messages.map((message, index) => <div key={index} className={`flex items-end gap-2.5 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
              {message.role === "assistant" && <span className="mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#edf3ee] text-forest"><Sparkles size={15} /></span>}
              <div className={`max-w-[85%] sm:max-w-[82%] ${message.role === "user" ? "items-end" : "items-start"} flex flex-col`}>
                <div className={`whitespace-pre-line rounded-[18px] px-4 py-3 text-[13px] leading-6 ${message.role === "user" ? "rounded-br-md bg-forest text-white shadow-sm" : "rounded-bl-md border border-[#edf0ec] bg-[#f7f8f5] text-[#4b554d]"}`}>{message.text}</div>
                <span className="mt-1.5 px-1 text-[10px] text-muted">{message.time}</span>
              </div>
            </div>)}

            {(typing || sendingPreferences) && <div role="status" aria-label={sendingPreferences ? "Sending trip preferences" : "TripMate is responding"} className="flex items-end gap-2.5"><span className="mb-1 flex h-8 w-8 items-center justify-center rounded-xl bg-[#edf3ee] text-forest"><Sparkles size={15} /></span><div className="flex h-11 items-center gap-1.5 rounded-[18px] rounded-bl-md border border-[#edf0ec] bg-[#f7f8f5] px-4"><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8aa395]" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8aa395] [animation-delay:120ms]" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8aa395] [animation-delay:240ms]" /></div></div>}

            {!typing && !sendingPreferences && !complete && currentStep === "travelStyle" && <div className="flex flex-wrap gap-2 sm:ml-10">
              {["Relaxing", "Adventure", "Sightseeing", "Nature", "Cultural", "Mixed"].map((style) => <button key={style} aria-pressed={selectedStyles.includes(style)} onClick={() => toggleTravelStyle(style)} className={`rounded-full border px-3.5 py-2 text-[12px] font-semibold transition ${selectedStyles.includes(style) ? "border-forest bg-[#edf3ee] text-forest" : "border-[#d9e3da] bg-white text-[#526157] hover:border-forest hover:bg-[#edf3ee] hover:text-forest"}`}>{style}</button>)}
              <button onClick={() => submitAnswer(selectedStyles)} disabled={selectedStyles.length === 0} className="rounded-full bg-forest px-4 py-2 text-[12px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">Done</button>
            </div>}

            {!typing && !sendingPreferences && !complete && options.length > 0 && <div className="flex flex-wrap gap-2 sm:ml-10">{options.map((option) => <button key={option} onClick={() => submitAnswer(option)} className="rounded-full border border-[#d9e3da] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#526157] shadow-[0_4px_14px_rgba(49,91,73,.05)] transition hover:border-forest hover:bg-[#edf3ee] hover:text-forest">{option}</button>)}</div>}

            {complete && <div className="rounded-[18px] border border-[#dde7de] bg-white p-5 shadow-[0_10px_35px_rgba(49,91,73,.07)] sm:ml-10">
              <p className="font-display text-[17px] font-bold text-ink">Your preferences look great! ✨</p>
              <p className="mt-1 text-[11px] text-muted">Trip preferences collected</p>
              <div className="mt-4 grid gap-x-5 gap-y-3 border-t border-line pt-4 sm:grid-cols-2">
                {[
                  ["Destination", destination || "—"],
                  ["Dates", tripDates],
                  ["Budget", tripBudget],
                  ["Travellers", answers.travellers ?? "—"],
                  ["Travelling with", answers.travellingWith || "—"],
                  ["Starting location", answers.startingLocation || "—"],
                  ["Transport", answers.transport || "—"],
                  ["Travel style", answers.travelStyle || "—"],
                  ["Accommodation", answers.accommodationNeeded ? answers.accommodation || "—" : "Not needed"],
                  ["Accommodation budget", answers.accommodationNeeded && answers.accommodationBudget ? `${formatMoney(answers.accommodationBudget, aiCurrency)}/night` : "—"],
                  ["Food", answers.foodPreference || "—"],
                  ["Activities", answers.activities || "—"],
                ].map(([label, value]) => <div key={label} className="flex items-start justify-between gap-3 border-b border-[#f0f2ef] pb-2 text-[11px]"><span className="shrink-0 text-muted">{label}</span><span className="text-right font-semibold text-[#4e5b52]">{value}</span></div>)}
              </div>
              <button onClick={sendPreferences} disabled={sendingPreferences || preferencesSent} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest text-[12px] font-bold text-white shadow-[0_10px_24px_rgba(49,91,73,.16)] transition hover:bg-[#264b39] disabled:cursor-not-allowed disabled:opacity-60">{sendingPreferences ? "Sending your trip preferences..." : preferencesSent ? "Trip preferences sent" : "Continue to Hotel Discovery"}{!sendingPreferences && !preferencesSent && <ArrowRight size={15} />}</button>
            </div>}
            {(preferencesSent || complete) && destination && (
              <ConversationalDiscovery
                key={trip?.id || "notrip"}
                initialDestination={destination}
                trip={trip}
                embedded
                onDestinationChange={(nextDest) => {
                  setAnswers((prev) => ({ ...prev, destination: nextDest }));
                  syncTripUpdate({
                    destination: nextDest,
                    currency: trip?.country ? (trip.currency || currencyForDestination(nextDest, trip.country)) : currencyForDestination(nextDest),
                    selectedSpot: null,
                    selectedAccommodation: null,
                    selectedRestaurants: [],
                  });
                }}
                onSelectSpot={(spot) => syncTripUpdate({ selectedSpot: spot, selectedAccommodation: null, selectedRestaurants: [] })}
                onSelectAccommodation={(stay) => syncTripUpdate({ selectedAccommodation: stay })}
                onSelectRestaurants={(list) => syncTripUpdate({ selectedRestaurants: list })}
              />
            )}
            <div ref={chatEndRef} />
          </div>
        </div>

        {!complete && currentStep === "dates" && <form onSubmit={(event) => { event.preventDefault(); submitAnswer(dateInputs); }} className="border-t border-line bg-white px-4 py-3 sm:px-6">
          <div className="mx-auto grid max-w-[760px] gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <label className="text-[10px] font-semibold text-[#68716a]">Departure<input id="tripmate-departure-date" required type="date" value={dateInputs.departureDate} onChange={(event) => setDateInputs((current) => ({ ...current, departureDate: event.target.value, returnDate: current.returnDate && current.returnDate < event.target.value ? "" : current.returnDate }))} className="form-input" /></label>
            <label className="text-[10px] font-semibold text-[#68716a]">Return<input required type="date" min={dateInputs.departureDate || undefined} value={dateInputs.returnDate} onChange={(event) => setDateInputs((current) => ({ ...current, returnDate: event.target.value }))} className="form-input" /></label>
            <button type="submit" disabled={!dateInputs.departureDate || !dateInputs.returnDate || typing} className="mt-5 flex h-10 items-center justify-center rounded-[10px] bg-forest px-4 text-white disabled:opacity-50"><Send size={16} /></button>
          </div>
          <p className="mx-auto mt-2 max-w-[760px] text-center text-[9px] text-[#a1a79f]">Choose the same date for a one-day trip.</p>
        </form>}
        {currentStep !== "dates" && <form onSubmit={(event) => { event.preventDefault(); submitAnswer(input); }} className="border-t border-line bg-white px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-[760px] items-center gap-2 rounded-[14px] border border-[#dfe5de] bg-[#fbfcfa] p-1.5 focus-within:border-[#94aa98] focus-within:ring-3 focus-within:ring-[#edf3ee]">
            <input id="tripmate-chat-input" value={input} onChange={(event) => setInput(event.target.value)} disabled={typing || sendingPreferences} type="text" placeholder={complete ? "Ask a follow-up or change destination (e.g. Change destination to Madurai)" : (inputPlaceholders[currentStep] || "Type your answer...")} className="h-10 min-w-0 flex-1 bg-transparent px-3 text-[13px] text-ink outline-none placeholder:text-[#7e877f]" />
            <button type="submit" disabled={!input.trim() || typing || sendingPreferences} aria-label="Send message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-forest text-white transition hover:bg-[#264b39] disabled:cursor-not-allowed disabled:bg-[#cbd4cc]"><Send size={16} /></button>
          </div>
          <p className="mx-auto mt-2 max-w-[760px] text-center text-[9px] text-[#a1a79f]">Press Enter to send</p>
        </form>}
      </main>
    </div>
  </div>;
}

function RotateCcwIcon() {
  return <RotateCcw size={13} />;
}

function NotificationsPage({ invitations, token, onOpenPlanTogether, onOpenSettings }) {
  return <div className="mx-auto max-w-[820px] px-5 py-8 md:px-8 md:py-10">
    <div className="mb-7"><p className="mb-1 text-[10px] font-bold tracking-[1.6px] text-muted">THE LATEST</p><h2 className="font-display text-[26px] font-bold tracking-[-1px]">Notifications</h2><p className="mt-1 text-[12px] text-muted">Group trip invitations and collaboration alerts.</p></div>
    {!token ? (
      <div className="rounded-[18px] border border-line bg-white p-8 text-center shadow-soft">
        <Bell size={24} className="mx-auto text-forest" />
        <p className="mt-3 text-[14px] font-bold text-ink">Sign in to check invitations</p>
        <p className="mt-1 text-[12px] text-muted">Shared group invitations sync when you are signed in.</p>
        <button onClick={onOpenSettings} className="mt-4 rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white">Sign in</button>
      </div>
    ) : invitations.length > 0 ? (
      <div className="space-y-3">
        {invitations.map((inv) => (
          <div key={inv.invitationId} className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#c7decb] bg-[#f4faf5] p-4">
            <div>
              <p className="text-[13px] font-bold text-ink">Trip invitation: {inv.destination}</p>
              <p className="mt-0.5 text-[11px] text-muted">Invited by {inv.invitedByName} ({inv.invitedByEmail})</p>
            </div>
            <button onClick={onOpenPlanTogether} className="rounded-xl bg-forest px-3.5 py-2 text-[11px] font-semibold text-white">Open Plan together</button>
          </div>
        ))}
      </div>
    ) : (
      <div className="rounded-[18px] border border-line bg-white p-8 text-center shadow-soft">
        <Bell size={24} className="mx-auto text-forest" />
        <p className="mt-3 text-[14px] font-bold text-ink">You're all caught up</p>
        <p className="mt-1 text-[12px] text-muted">No pending trip invitations right now.</p>
      </div>
    )}
  </div>;
}

function SettingsPage({ onAuthChange }) {
  const [token, setToken] = useState(() => localStorage.getItem("tripmate-token") || "");
  const [profile, setProfile] = useState(null);
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ displayName: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Your session has expired. Please sign in again.");
        setProfile(await response.json());
      })
      .catch((error) => { setMessage(error.message); setToken(""); localStorage.removeItem("tripmate-token"); onAuthChange?.(""); });
  }, [token, onAuthChange]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/auth/${mode === "register" ? "register" : "login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "register" ? form : { email: form.email, password: form.password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || result.message || "Could not sign in. Check your details and try again.");
      localStorage.setItem("tripmate-token", result.token);
      setToken(result.token); onAuthChange?.(result.token); setProfile(result.user); setForm({ displayName: "", email: "", password: "" });
    } catch (error) {
      setMessage(error instanceof TypeError ? "Can't reach the TripMate API. Start the backend to use account features." : error.message);
    } finally { setBusy(false); }
  };

  const updateName = async (event) => {
    event.preventDefault(); setMessage("");
    try {
      const response = await fetch("/api/auth/me", {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ displayName: form.displayName || profile.displayName }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not update your profile.");
      setProfile(result); setForm({ ...form, displayName: "" }); setMessage("Profile updated.");
    } catch (error) { setMessage(error instanceof TypeError ? "Can't reach the TripMate API. Try again when it's available." : error.message); }
  };

  return <div className="mx-auto max-w-[820px] px-5 py-8 md:px-8 md:py-10">
    <div className="mb-7"><p className="mb-1 text-[9px] font-bold tracking-[1.6px] text-[#9ba29a]">MAKE IT YOURS</p><h2 className="font-display text-[26px] font-bold tracking-[-1px]">Your account</h2><p className="mt-1 text-[11px] text-muted">Sign in to sync your trips and travel with your group.</p></div>
    <div className="max-w-[520px] rounded-[18px] border border-line bg-white p-5 shadow-soft md:p-6">
      {profile ? <>
        <div className="flex items-center gap-3 border-b border-line pb-5"><Avatar initials={profile.displayName.split(" ").map((word) => word[0]).join("").slice(0, 2).toUpperCase()} color="peach" /><div><p className="text-[12px] font-bold">{profile.displayName}</p><p className="mt-0.5 text-[10px] text-muted">{profile.email}</p></div></div>
        <form onSubmit={updateName} className="mt-5"><label className="block text-[10px] font-semibold">Display name<input required maxLength={100} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder={profile.displayName} className="form-input" /></label><button className="mt-3 rounded-xl bg-forest px-4 py-2.5 text-[10px] font-semibold text-white">Save profile</button></form>
        <button onClick={() => { localStorage.removeItem("tripmate-token"); setToken(""); onAuthChange?.(""); setProfile(null); setMessage("You have been signed out."); }} className="mt-5 border-t border-line pt-4 text-[10px] font-semibold text-[#9b5b4b]">Sign out</button>
      </> : <>
        <div className="mb-5 flex gap-2 rounded-xl bg-canvas p-1">{["login", "register"].map((item) => <button key={item} onClick={() => { setMode(item); setMessage(""); }} className={`flex-1 rounded-lg py-2 text-[10px] font-semibold capitalize ${mode === item ? "bg-white text-forest shadow-sm" : "text-muted"}`}>{item === "login" ? "Sign in" : "Create account"}</button>)}</div>
        <form onSubmit={submit} className="space-y-3">{mode === "register" && <label className="block text-[10px] font-semibold">Your name<input required maxLength={100} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Alex Morgan" className="form-input" /></label>}<label className="block text-[10px] font-semibold">Email address<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" className="form-input" /></label><label className="block text-[10px] font-semibold">Password<input required minLength={mode === "register" ? 8 : undefined} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={mode === "register" ? "At least 8 characters" : "Your password"} className="form-input" /></label><button disabled={busy} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-forest text-[11px] font-semibold text-white disabled:opacity-60">{busy ? "One moment..." : mode === "register" ? "Create your account" : "Sign in"} <ArrowRight size={14} /></button></form>
      </>}
      {message && <p role="status" className={`mt-4 rounded-lg px-3 py-2 text-[10px] ${message.includes("updated") || message.includes("signed out") ? "bg-[#edf3ee] text-forest" : "bg-[#fbf0e5] text-[#9b5b4b]"}`}>{message}</p>}
      <p className="mt-4 text-[9px] leading-4 text-muted">Account access requires the Spring Boot API. Your password is sent securely over the local API and stored only as a BCrypt hash; the session token stays in this browser.</p>
    </div>
  </div>;
}

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const handleKeyDown = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);
  return <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-[#16241c]/35 p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div role="dialog" aria-modal="true" aria-labelledby="modal-title" className="max-h-[calc(100dvh-2rem)] w-full max-w-[430px] overflow-y-auto rounded-[20px] bg-white p-5 shadow-2xl sm:p-6"><div className="mb-5 flex items-center justify-between"><h3 id="modal-title" className="font-display text-[18px] font-bold">{title}</h3><button aria-label="Close dialog" onClick={onClose} className="icon-btn"><X size={17} /></button></div>{children}</div></div>;
}

export default function App() {
  const [trips, setTrips] = useState(loadTrips);
  const [expenses, setExpenses] = useState([]);
  const [profiles, setProfiles] = useState(() => stored("tripmate-payment-profiles", {}));
  const [selectedTripId, setSelectedTripId] = useState(() => stored("tripmate-selected-trip", ""));
  const [aiSessionKey, setAiSessionKey] = useState(() => stored("tripmate-selected-trip", "") || "empty");
  const [active, setActive] = useState("Overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [modal, setModal] = useState("");
  const [notice, setNotice] = useState("");
  const [countries, setCountries] = useState(FALLBACK_COUNTRY_CATALOG);
  const [authToken, setAuthToken] = useState(() => localStorage.getItem("tripmate-token") || "");
  const [userProfile, setUserProfile] = useState(null);
  const [pendingInvites, setPendingInvites] = useState([]);
  const [balancesByTripId, setBalancesByTripId] = useState({});
  const [tripForm, setTripForm] = useState({ destination: "", country: "India", countryManual: false, startingLocation: "", startDate: "", endDate: "", budget: "" });
  useEffect(() => {
    let active = true;
    fetchCountries()
      .then((list) => { if (active && Array.isArray(list) && list.length > 0) setCountries(list); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => { localStorage.setItem("tripmate-trips", JSON.stringify(trips)); }, [trips]);
  useEffect(() => { localStorage.setItem("tripmate-payment-profiles", JSON.stringify(profiles)); }, [profiles]);
  useEffect(() => {
    const currentTripExists = trips.some((trip) => trip.id === selectedTripId);
    const nextTripId = currentTripExists ? selectedTripId : trips[0]?.id || "";
    setSelectedTripId(nextTripId);
    localStorage.setItem("tripmate-selected-trip", nextTripId);
  }, [trips, selectedTripId]);
  useEffect(() => { if (notice) { const id = window.setTimeout(() => setNotice(""), 3000); return () => window.clearTimeout(id); } }, [notice]);
  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setActive("Discover");
        window.setTimeout(() => document.dispatchEvent(new CustomEvent("focus-discover-search")), 0);
      }
    };
    const handleOpenAi = () => setActive("AI planner");
    document.addEventListener("keydown", handleShortcut);
    document.addEventListener("open-ai", handleOpenAi);
    return () => {
      document.removeEventListener("keydown", handleShortcut);
      document.removeEventListener("open-ai", handleOpenAi);
    };
  }, []);
  const titles = useMemo(() => ({ Overview: "Overview", "My trips": "My trips", Expenses: "Expenses", Discover: "Discover", "Plan together": "Plan together", "Trip details": "Trip details", "AI planner": "AI planner", Itinerary: "Itinerary", Notifications: "Notifications", Settings: "Settings", Checklist: "Checklist" }), []);
  const handleLinkBackendTrip = (localTripId, backendTrip) => {
    if (!backendTrip?.id) return;
    setTrips((all) => all.map((t) => (t.id === localTripId
      ? {
          ...t,
          backendTripId: backendTrip.id,
          members: Array.isArray(backendTrip.members) && backendTrip.members.length > 0 ? backendTrip.members : t.members,
        }
      : t)));
  };
  const handleExpensesSynced = (localTripId, loadedList) => {
    const mapped = (Array.isArray(loadedList) ? loadedList : []).map((item) => ({ ...item, tripId: localTripId }));
    setExpenses((prev) => [...mapped, ...prev.filter((e) => e.tripId !== localTripId)]);
    const targetTrip = trips.find((t) => t.id === localTripId);
    if (authToken && targetTrip?.backendTripId != null) {
      fetchTripBalances(targetTrip.backendTripId, authToken)
        .then((data) => {
          setBalancesByTripId((prev) => ({
            ...prev,
            [localTripId]: { status: "ready", data },
          }));
        })
        .catch(() => {
          setBalancesByTripId((prev) => ({
            ...prev,
            [localTripId]: { status: "unavailable", data: null },
          }));
        });
    }
  };
  const syncBackendTrips = async (selectBackendTripId) => {
    if (!authToken) return;
    try {
      const [backendTrips, invites] = await Promise.all([
        fetchBackendTrips(authToken),
        fetchPendingInvitations(authToken).catch(() => []),
      ]);
      if (Array.isArray(invites)) setPendingInvites(invites);
      if (!Array.isArray(backendTrips)) return;
      const selectStr = selectBackendTripId != null ? String(selectBackendTripId) : "";
      let resolvedSelectId = "";
      setTrips((current) => {
        const backendIds = new Set(backendTrips.map((b) => String(b.id)));
        const filtered = current.filter((t) => !String(t.id).startsWith("backend-") || (t.backendTripId != null && backendIds.has(String(t.backendTripId))));
        const byBackendId = new Map();
        filtered.forEach((t) => {
          if (t.backendTripId != null) byBackendId.set(String(t.backendTripId), t);
        });
        const nextList = filtered.map((t) => {
          const bt = t.backendTripId != null ? backendTrips.find((b) => String(b.id) === String(t.backendTripId)) : null;
          if (!bt) return t;
          const startDate = bt.startDate || t.startDate || "";
          const endDate = bt.endDate || t.endDate || startDate;
          const dayCount = startDate && endDate
            ? Math.max(1, Math.round((new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`)) / 86400000) + 1)
            : (t.days || 1);
          return {
            ...t,
            backendTripId: bt.id,
            destination: bt.destination || t.destination,
            country: bt.country || t.country,
            currency: bt.currency || t.currency,
            startDate,
            endDate,
            dates: startDate && endDate ? formatTripDates(startDate, endDate) : t.dates,
            budget: Number(bt.budget ?? t.budget ?? 0),
            members: Array.isArray(bt.members) && bt.members.length > 0 ? bt.members : t.members,
            days: dayCount,
          };
        });
        backendTrips.forEach((bt) => {
          if (byBackendId.has(String(bt.id))) return;
          const startDate = bt.startDate || "";
          const endDate = bt.endDate || startDate;
          const dayCount = startDate && endDate
            ? Math.max(1, Math.round((new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`)) / 86400000) + 1)
            : 1;
          const localId = `backend-${bt.id}`;
          nextList.unshift({
            id: localId,
            backendTripId: bt.id,
            destination: bt.destination,
            country: bt.country || "India",
            startingLocation: "",
            dates: startDate && endDate ? formatTripDates(startDate, endDate) : "Dates not set",
            startDate,
            endDate,
            currency: bt.currency || currencyForDestination(bt.destination, bt.country),
            members: Array.isArray(bt.members) && bt.members.length > 0 ? bt.members : ["AM", "JL"],
            budget: Number(bt.budget || 0),
            spent: 0,
            status: bt.status || "Planning",
            image: "",
            days: dayCount,
          });
        });
        return nextList;
      });
      if (selectStr) {
        const existingLocal = trips.find((t) => String(t.backendTripId) === selectStr);
        resolvedSelectId = existingLocal ? existingLocal.id : `backend-${selectStr}`;
        setSelectedTripId(resolvedSelectId);
      }
    } catch {
      // Ignore sync failures so offline/local workflows keep running
    }
  };
  useEffect(() => {
    if (!authToken) {
      setUserProfile(null);
      setPendingInvites([]);
      setExpenses([]);
      setBalancesByTripId({});
      return;
    }
    let active = true;
    fetch("/api/auth/me", { headers: { Authorization: `Bearer ${authToken}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((profile) => { if (active) setUserProfile(profile); })
      .catch(() => { if (active) setUserProfile(null); });
    syncBackendTrips();
    return () => { active = false; };
  }, [authToken]);
  useEffect(() => {
    if (!authToken) return;
    const syncedTrips = trips.filter((t) => t.backendTripId != null);
    if (syncedTrips.length === 0) return;
    let active = true;
    Promise.all(
      syncedTrips.map(async (t) => {
        const [list, balanceResult] = await Promise.all([
          fetchTripExpenses(t.backendTripId, authToken)
            .then((items) => (Array.isArray(items) ? items.map((item) => ({ ...item, tripId: t.id })) : []))
            .catch(() => []),
          fetchTripBalances(t.backendTripId, authToken)
            .then((data) => ({ status: "ready", data }))
            .catch(() => ({ status: "unavailable", data: null })),
        ]);
        return { tripId: t.id, list, balanceResult };
      }),
    ).then((results) => {
      if (!active) return;
      setExpenses(results.flatMap((entry) => entry.list));
      setBalancesByTripId(Object.fromEntries(results.map((entry) => [entry.tripId, entry.balanceResult])));
    });
    return () => { active = false; };
  }, [authToken, trips.map((t) => `${t.id}:${t.backendTripId || ""}`).join("|")]);
  const tripsWithSpend = useMemo(() => trips.map((trip) => {
    const tripCurrency = trip.currency || currencyForDestination(trip.destination, trip.country);
    const matching = expenses.filter((e) => e.tripId === trip.id);
    const spent = tripCurrency === "INR"
      ? matching.reduce((sum, e) => sum + expenseInrAmount(e), 0)
      : matching
        .filter((e) => (e.originalCurrency || "INR") === tripCurrency)
        .reduce((sum, e) => sum + Number(e.originalAmount ?? e.amount ?? 0), 0);
    return { ...trip, currency: tripCurrency, spent };
  }), [trips, expenses]);
  const selectedTrip = tripsWithSpend.find((trip) => trip.id === selectedTripId) || tripsWithSpend[0] || null;
  const selectTrip = (trip) => { setSelectedTripId(trip.id); setAiSessionKey(trip.id); setActive("Trip details"); };
  const handleUpdateTrip = (updatedFields) => {
    if (selectedTrip) {
      let mergedForBackend = null;
      setTrips((all) => all.map((t) => {
        if (t.id !== selectedTrip.id) return t;
        const nextFields = { ...updatedFields };
        if (updatedFields.destination && extractLocationString(updatedFields.destination).toLowerCase() !== extractLocationString(t.destination).toLowerCase()) {
          nextFields.selectedSpot = null;
          nextFields.selectedAccommodation = null;
          nextFields.selectedRestaurants = [];
        }
        const merged = { ...t, ...nextFields };
        if (t.backendTripId) mergedForBackend = merged;
        return merged;
      }));
      if (authToken && selectedTrip.backendTripId) {
        const nextDest = (updatedFields.destination ?? selectedTrip.destination ?? "").trim();
        const nextCountry = updatedFields.country ?? selectedTrip.country ?? "India";
        const nextStart = updatedFields.startDate ?? selectedTrip.startDate;
        const nextEnd = updatedFields.endDate ?? selectedTrip.endDate;
        const nextBudget = Number(updatedFields.budget ?? selectedTrip.budget ?? 0);
        if (nextDest && nextStart && nextEnd && nextBudget > 0) {
          updateBackendTrip(selectedTrip.backendTripId, {
            destination: nextDest,
            country: nextCountry,
            startDate: nextStart,
            endDate: nextEnd,
            budget: nextBudget,
          }, authToken).catch(() => {});
        }
      }
    } else if (updatedFields.destination || updatedFields.startingLocation) {
      const destination = (updatedFields.destination || "").trim();
      const startingLocation = (updatedFields.startingLocation || "").trim();
      const trip = {
        id: `${Date.now()}`,
        destination,
        startingLocation,
        dates: updatedFields.dates || "Dates not set",
        startDate: updatedFields.startDate || "",
        endDate: updatedFields.endDate || "",
        currency: currencyForDestination(destination),
        members: ["AM", "JL"],
        budget: updatedFields.budget || 0,
        spent: 0,
        status: "Planning",
        image: "",
        days: 1,
        ...updatedFields,
      };
      setTrips((all) => [trip, ...all]);
      setSelectedTripId(trip.id);
    }
  };
  const newTrip = (e) => {
    e.preventDefault();
    if (!tripForm.destination.trim() || !tripForm.startDate || !tripForm.endDate || tripForm.endDate < tripForm.startDate || Number(tripForm.budget) <= 0) return;
    const dayCount = Math.round((new Date(`${tripForm.endDate}T00:00:00`) - new Date(`${tripForm.startDate}T00:00:00`)) / 86400000) + 1;
    const destination = tripForm.destination.trim();
    const countryInfo = resolveCountryCurrencyInfo(tripForm.country, countries);
    const startingLocation = (tripForm.startingLocation || "").trim();
    const tripId = typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const trip = {
      id: tripId,
      destination,
      country: countryInfo.countryName,
      startingLocation,
      dates: formatTripDates(tripForm.startDate, tripForm.endDate),
      startDate: tripForm.startDate,
      endDate: tripForm.endDate,
      currency: countryInfo.currencyCode,
      members: ["AM", "JL"],
      budget: Number(tripForm.budget),
      spent: 0,
      status: "Planning",
      image: "",
      days: dayCount,
    };
    setTrips((all) => [trip, ...all]); setSelectedTripId(trip.id); setAiSessionKey(trip.id); setModal(""); setTripForm({ destination: "", country: "India", startingLocation: "", startDate: "", endDate: "", budget: "" }); setActive("AI planner"); setNotice("Your trip is ready — tell TripMate AI how you like to travel!");
    if (authToken) {
      createBackendTrip({
        destination,
        country: countryInfo.countryName,
        startDate: trip.startDate,
        endDate: trip.endDate,
        budget: Number(trip.budget),
      }, authToken).then((created) => {
        if (created?.id) handleLinkBackendTrip(tripId, created);
      }).catch(() => {});
    }
  };
  const deleteTrip = (id) => {
    if (!window.confirm("Remove this trip from your plans?")) return;
    const victim = trips.find((trip) => trip.id === id);
    const remaining = trips.filter((trip) => trip.id !== id);
    setTrips(remaining);
    setExpenses((all) => all.filter((expense) => expense.tripId !== id));
    if (authToken && victim?.backendTripId) {
      deleteBackendTrip(victim.backendTripId, authToken).catch(() => {});
    }
    if (selectedTripId === id) {
      setAiSessionKey(remaining[0]?.id || "empty");
      if (active === "Trip details") setActive("My trips");
    }
  };
  const openExpenseForm = () => {
    setActive("Expenses");
    window.setTimeout(() => document.dispatchEvent(new CustomEvent("open-expense-form")), 0);
  };
  const openSettlementsForTrip = (trip) => {
    if (trip) {
      setSelectedTripId(trip.id);
      setAiSessionKey(trip.id);
    }
    setActive("Expenses");
    window.setTimeout(() => document.dispatchEvent(new CustomEvent("open-settlements")), 0);
  };
  const openDiscoverForTrip = (trip) => {
    if (trip) {
      setSelectedTripId(trip.id);
      setAiSessionKey(trip.id);
    }
    setActive("Discover");
  };
  const openNewTripModal = () => {
    setTripForm({ destination: "", country: "India", countryManual: false, startingLocation: "", startDate: "", endDate: "", budget: "" });
    setModal("trip");
  };
  const selectedCountryInfo = resolveCountryCurrencyInfo(tripForm.country, countries);
  const discoverDestination = extractLocationString(selectedTrip?.destination) || selectedTrip?.destination || "";
  const page = active === "Overview" ? (
    <Dashboard
      trips={tripsWithSpend}
      expenses={expenses}
      balancesByTripId={balancesByTripId}
      pendingInvites={pendingInvites}
      userProfile={userProfile}
      setActive={setActive}
      onNewTrip={openNewTripModal}
      onAddExpense={openExpenseForm}
      onSelectTrip={selectTrip}
      onOpenSettlements={openSettlementsForTrip}
      onOpenDiscoverForTrip={openDiscoverForTrip}
    />
  ) :
    active === "My trips" ? <TripsPage trips={tripsWithSpend} onNewTrip={openNewTripModal} onDeleteTrip={deleteTrip} onSelectTrip={selectTrip} /> :
      active === "Expenses" ? (
        <ExpenseManagement
          trips={tripsWithSpend}
          selectedTripId={selectedTripId}
          setSelectedTripId={setSelectedTripId}
          profiles={profiles}
          setProfiles={setProfiles}
          token={authToken}
          currentUserEmail={userProfile?.email || ""}
          onOpenSettings={() => setActive("Settings")}
          onLinkBackendTrip={handleLinkBackendTrip}
          onExpensesSynced={handleExpensesSynced}
          onNotice={setNotice}
        />
      ) :
        active === "Discover" ? (
          <ConversationalDiscovery
            key={selectedTrip?.id || "notrip"}
            initialDestination={discoverDestination}
            trip={selectedTrip}
            onDestinationChange={(nextDest) => selectedTrip && handleUpdateTrip({
              destination: nextDest,
              currency: selectedTrip.country ? (selectedTrip.currency || currencyForDestination(nextDest, selectedTrip.country)) : currencyForDestination(nextDest),
              selectedSpot: null,
              selectedAccommodation: null,
              selectedRestaurants: [],
            })}
            onSelectSpot={(spot) => selectedTrip && handleUpdateTrip({ selectedSpot: spot, selectedAccommodation: null, selectedRestaurants: [] })}
            onSelectAccommodation={(stay) => selectedTrip && handleUpdateTrip({ selectedAccommodation: stay })}
            onSelectRestaurants={(list) => selectedTrip && handleUpdateTrip({ selectedRestaurants: list })}
          />
        ) : active === "Plan together" ? (
          <PlanTogether
            trips={tripsWithSpend}
            selectedTrip={selectedTrip}
            selectedTripId={selectedTripId}
            onSelectTripId={(id) => { setSelectedTripId(id); setAiSessionKey(id); }}
            onLinkBackendTrip={handleLinkBackendTrip}
            onSyncBackendTrips={syncBackendTrips}
            onOpenSettings={() => setActive("Settings")}
            onOpenNewTrip={openNewTripModal}
            token={authToken}
          />
        ) : active === "Itinerary" ? <ItineraryPage key={selectedTrip?.id || "default"} trip={selectedTrip} token={authToken} onOpenPlanTogether={() => setActive("Plan together")} /> : active === "Checklist" ? <ChecklistPage /> : active === "AI planner" ? <AIPage key={aiSessionKey} trip={selectedTrip} onUpdateTrip={handleUpdateTrip} onNewTrip={openNewTripModal} onClose={() => setActive("Overview")} /> : active === "Settings" ? <SettingsPage onAuthChange={(next) => setAuthToken(next || "")} /> : active === "Trip details" ? <TripDetailsPage trip={selectedTrip} onGoToTrips={() => setActive("My trips")} setActive={setActive} /> : <NotificationsPage invitations={pendingInvites} token={authToken} onOpenPlanTogether={() => setActive("Plan together")} onOpenSettings={() => setActive("Settings")} />;
  return <div className="min-h-screen bg-canvas text-ink"><Sidebar active={active} setActive={setActive} open={menuOpen} onClose={() => setMenuOpen(false)} trips={tripsWithSpend} selectedTripId={selectedTripId} onSelectTrip={selectTrip} userProfile={userProfile} /><main className="min-h-screen lg:pl-[248px]"><Header title={titles[active] || active} setActive={setActive} onNewTrip={openNewTripModal} onMenu={() => setMenuOpen(true)} inviteCount={pendingInvites.length} />{page}<footer className="border-t border-line px-5 py-4 text-center text-[10px] text-muted md:px-8">Made for the miles, memories & moments in between. <span className="font-semibold text-forest">tripmate.</span></footer></main>
    {modal === "trip" && <Modal title="Start a new adventure" onClose={() => setModal("")}><p className="mb-5 text-[12px] text-muted">The best trips start with a daydream.</p><form onSubmit={newTrip} className="space-y-3"><label className="block text-[11px] font-semibold">Destination country<select id="trip-country-select" value={selectedCountryInfo.countryName} onChange={(e) => setTripForm({ ...tripForm, country: e.target.value, countryManual: true })} className="form-input">{countries.map((c) => <option key={c.countryCode} value={c.countryName}>{c.countryName} ({c.currencyCode})</option>)}</select></label><label className="block text-[11px] font-semibold">Where to?<input required list="destination-list-options" value={tripForm.destination} onChange={(e) => { const nextDest = e.target.value; let nextCountry = tripForm.country; if (!tripForm.countryManual) { const inferredCur = currencyForDestination(nextDest); const matchedCountry = countries.find((c) => c.currencyCode === inferredCur); if (matchedCountry && inferredCur !== "INR") nextCountry = matchedCountry.countryName; } setTripForm({ ...tripForm, destination: nextDest, country: nextCountry }); }} placeholder="Enter city or destination (e.g. Madurai, London, Dubai, Tokyo)..." className="form-input" /><datalist id="destination-list-options">{tamilNaduDestinations.map((destination) => <option key={destination} value={destination} />)}</datalist></label><label className="block text-[11px] font-semibold">Starting location (optional)<input value={tripForm.startingLocation || ""} onChange={(e) => setTripForm({ ...tripForm, startingLocation: e.target.value })} placeholder="e.g. Chennai, Bengaluru, Mumbai..." className="form-input" /></label><div className="grid grid-cols-2 gap-3"><label className="block text-[11px] font-semibold">Leaving<input required type="date" value={tripForm.startDate} onChange={(e) => setTripForm({ ...tripForm, startDate: e.target.value, endDate: tripForm.endDate && tripForm.endDate < e.target.value ? "" : tripForm.endDate })} className="form-input" /></label><label className="block text-[11px] font-semibold">Coming home<input required type="date" min={tripForm.startDate || undefined} value={tripForm.endDate} onChange={(e) => setTripForm({ ...tripForm, endDate: e.target.value })} className="form-input" /></label></div><label className="block text-[11px] font-semibold">Group budget ({selectedCountryInfo.currencyCode} · {selectedCountryInfo.currencySymbol})<input required type="number" min="1" step="1" value={tripForm.budget} onChange={(e) => setTripForm({ ...tripForm, budget: e.target.value })} placeholder={selectedCountryInfo.currencyCode === "INR" ? "e.g. 25000" : `e.g. 2000 (${selectedCountryInfo.currencyCode})`} className="form-input" /></label><button className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-forest text-[12px] font-semibold text-white"><Sparkles size={14} /> Create trip</button></form></Modal>}
    {notice && <div role="status" className="fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-xl bg-[#315b49] px-4 py-3 text-[11px] font-medium text-white shadow-xl"><CheckCircle2 size={15} />{notice}</div>}
  </div>;
}
