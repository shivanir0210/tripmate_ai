import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, CalendarDays, Check, CheckCircle2, Clock, Compass,
  Info, LoaderCircle, Lock, MapPin, Plus, RefreshCw, Search, Sparkles,
  ThumbsDown, ThumbsUp, Trash2, UserPlus, Users, X,
} from "lucide-react";
import { resolveDestination, searchTouristPlaces } from "../services/destinationPlacesService.js";
import {
  acceptTripInvitation, confirmTripItinerary, createBackendTrip,
  decideTripSuggestion, deleteTripSuggestion, fetchPendingInvitations,
  fetchPlanWorkspace, generateTripItinerary, inviteTripMember,
  removeTripMember, saveTripItineraryEdits, suggestTripPlace,
  voteTripSuggestion,
} from "../services/planTogetherService.js";

function formatCategory(cat = "") {
  return String(cat || "place").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function preferenceBadge(pref) {
  if (pref === "FAVORED") return { label: "Group leans yes", cls: "bg-[#eaf2ec] text-forest" };
  if (pref === "OPPOSED") return { label: "Group leans no", cls: "bg-[#fbf0e5] text-[#9b5b4b]" };
  if (pref === "TIED") return { label: "Split vote (tied)", cls: "bg-[#f3f0f8] text-[#6d5b8e]" };
  return { label: "No votes yet", cls: "bg-[#f2f4f2] text-muted" };
}

function decisionBadge(status) {
  if (status === "SELECTED") return { label: "Selected for trip", cls: "bg-forest text-white" };
  if (status === "REJECTED") return { label: "Rejected", cls: "bg-[#9b5b4b] text-white" };
  return { label: "Open for voting", cls: "bg-[#edf1ed] text-[#4e5b52]" };
}

export default function PlanTogether({
  trips,
  selectedTrip,
  selectedTripId,
  onSelectTripId,
  onLinkBackendTrip,
  onSyncBackendTrips,
  onOpenSettings,
  onOpenNewTrip,
  token,
}) {
  const [workspace, setWorkspace] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [syncingTrip, setSyncingTrip] = useState(false);

  // Member invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);

  // Discovery places & suggestion form
  const [discoveredPlaces, setDiscoveredPlaces] = useState([]);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");
  const [placeSearch, setPlaceSearch] = useState("");
  const [chosenDiscoveryPlace, setChosenDiscoveryPlace] = useState(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualCategory, setManualCategory] = useState("attraction");
  const [manualAddress, setManualAddress] = useState("");
  const [suggestionNote, setSuggestionNote] = useState("");
  const [submittingSuggestion, setSubmittingSuggestion] = useState(false);
  const [suggestionFilter, setSuggestionFilter] = useState("ALL");

  // Voting / decision busy state
  const [busySuggestionId, setBusySuggestionId] = useState(null);

  // Itinerary builder & manual editing
  const [hoursPerDay, setHoursPerDay] = useState("");
  const [preferencesNote, setPreferencesNote] = useState("");
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [confirmRegenPrompt, setConfirmRegenPrompt] = useState(false);
  const [editableStops, setEditableStops] = useState([]);
  const [stopsDirty, setStopsDirty] = useState(false);
  const [savingStops, setSavingStops] = useState(false);
  const [confirmingPlan, setConfirmingPlan] = useState(false);

  const backendTripId = selectedTrip?.backendTripId || null;

  const loadWorkspace = async (targetBackendId = backendTripId) => {
    if (!token || !targetBackendId) {
      setWorkspace(null);
      return;
    }
    setWorkspace((prev) => (prev && String(prev.tripId) === String(targetBackendId) ? prev : null));
    setLoading(true);
    setError("");
    try {
      const data = await fetchPlanWorkspace(targetBackendId, token);
      setWorkspace(data);
      setEditableStops(data.itinerary?.stops || []);
      setStopsDirty(false);
    } catch (err) {
      setError(err.message || "Could not load group planning workspace.");
      setWorkspace(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setInvitations([]);
      setWorkspace(null);
      return;
    }
    fetchPendingInvitations(token)
      .then((list) => setInvitations(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [token, selectedTripId]);

  useEffect(() => {
    if (token && backendTripId) {
      void loadWorkspace(backendTripId);
    } else {
      setWorkspace(null);
      setEditableStops([]);
    }
  }, [token, backendTripId]);

  useEffect(() => {
    const dest = workspace?.destination || selectedTrip?.destination;
    if (!token || !backendTripId || !dest) {
      setDiscoveredPlaces([]);
      return;
    }
    const cleanDest = String(dest).split(",")[0].trim();
    if (!cleanDest) return;

    const controller = new AbortController();
    setDiscoveryLoading(true);
    setDiscoveryError("");
    resolveDestination(cleanDest, { signal: controller.signal })
      .then((loc) => searchTouristPlaces(loc.destination || cleanDest, { latitude: loc.latitude, longitude: loc.longitude }, { signal: controller.signal }))
      .then((res) => {
        if (!controller.signal.aborted) {
          setDiscoveredPlaces(Array.isArray(res?.places) ? res.places : []);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError" && !controller.signal.aborted) {
          setDiscoveryError(err.message || "Could not load tourist spots for suggestions.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiscoveryLoading(false);
      });

    return () => controller.abort();
  }, [token, backendTripId, workspace?.destination]);

  const handleLinkCurrentTrip = async () => {
    if (!selectedTrip || !token || syncingTrip) return;
    setSyncingTrip(true);
    setError("");
    try {
      const startDate = selectedTrip.startDate || new Date().toISOString().slice(0, 10);
      const endDate = selectedTrip.endDate || startDate;
      const created = await createBackendTrip({
        destination: selectedTrip.destination,
        country: selectedTrip.country || "India",
        startDate,
        endDate,
        budget: Number(selectedTrip.budget) > 0 ? Number(selectedTrip.budget) : 1000,
      }, token);
      onLinkBackendTrip?.(selectedTrip.id, created);
      setBanner("Trip enabled for multi-user group planning.");
    } catch (err) {
      setError(err.message || "Could not sync trip to server.");
    } finally {
      setSyncingTrip(false);
    }
  };

  const handleAcceptInvite = async (invite) => {
    setError("");
    try {
      await acceptTripInvitation(invite.tripId, token);
      setInvitations((prev) => prev.filter((item) => item.tripId !== invite.tripId));
      setBanner(`Joined trip to ${invite.destination}.`);
      await onSyncBackendTrips?.(invite.tripId);
    } catch (err) {
      setError(err.message || "Could not accept trip invitation.");
    }
  };

  const handleInviteMember = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !backendTripId || inviting) return;
    setInviting(true);
    setError("");
    setBanner("");
    try {
      const updated = await inviteTripMember(backendTripId, inviteEmail.trim(), token);
      setWorkspace(updated);
      setInviteEmail("");
      setBanner("Invitation sent and member added to this trip.");
      void onSyncBackendTrips?.();
    } catch (err) {
      setError(err.message || "Could not invite friend.");
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (memberEmail) => {
    if (!backendTripId) return;
    setError("");
    setBanner("");
    try {
      const updated = await removeTripMember(backendTripId, memberEmail, token);
      setWorkspace(updated);
      setBanner(`Removed ${memberEmail} from trip.`);
      void onSyncBackendTrips?.();
    } catch (err) {
      setError(err.message || "Could not remove member.");
    }
  };

  const handleSuggestSubmit = async (e) => {
    e.preventDefault();
    if (!backendTripId || submittingSuggestion) return;
    const payload = manualMode
      ? {
          name: manualName.trim(),
          category: manualCategory.trim() || "attraction",
          address: manualAddress.trim() || null,
          note: suggestionNote.trim() || null,
        }
      : chosenDiscoveryPlace
        ? {
            name: chosenDiscoveryPlace.name,
            category: chosenDiscoveryPlace.category,
            latitude: chosenDiscoveryPlace.latitude,
            longitude: chosenDiscoveryPlace.longitude,
            address: chosenDiscoveryPlace.address,
            osmId: chosenDiscoveryPlace.osmId,
            note: suggestionNote.trim() || null,
          }
        : null;

    if (!payload || !payload.name) {
      setError("Select a discovered place or enter a place name first.");
      return;
    }

    setSubmittingSuggestion(true);
    setError("");
    setBanner("");
    try {
      const created = await suggestTripPlace(backendTripId, payload, token);
      setChosenDiscoveryPlace(null);
      setManualName("");
      setManualAddress("");
      setSuggestionNote("");
      setBanner(`Suggested "${payload.name}" for the group.`);
      setWorkspace((prev) => (prev
        ? { ...prev, suggestions: [...prev.suggestions, created] }
        : prev));
    } catch (err) {
      setError(err.message || "Could not add suggestion.");
    } finally {
      setSubmittingSuggestion(false);
    }
  };

  const handleVote = async (suggestionId, voteType) => {
    if (!backendTripId || busySuggestionId) return;
    setBusySuggestionId(suggestionId);
    setError("");
    try {
      const updated = await voteTripSuggestion(backendTripId, suggestionId, voteType, token);
      setWorkspace((prev) => prev
        ? { ...prev, suggestions: prev.suggestions.map((s) => (s.id === suggestionId ? updated : s)) }
        : prev);
    } catch (err) {
      setError(err.message || "Could not record vote.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const handleDecision = async (suggestionId, status) => {
    if (!backendTripId || busySuggestionId) return;
    setBusySuggestionId(suggestionId);
    setError("");
    setBanner("");
    try {
      const updated = await decideTripSuggestion(backendTripId, suggestionId, status, token);
      setWorkspace((prev) => prev
        ? { ...prev, suggestions: prev.suggestions.map((s) => (s.id === suggestionId ? updated : s)) }
        : prev);
      setBanner(`Updated place status to ${status.toLowerCase()}.`);
    } catch (err) {
      setError(err.message || "Could not update decision.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const handleDeleteSuggestion = async (suggestionId, name) => {
    if (!backendTripId || busySuggestionId) return;
    setBusySuggestionId(suggestionId);
    setError("");
    try {
      await deleteTripSuggestion(backendTripId, suggestionId, token);
      setWorkspace((prev) => prev
        ? { ...prev, suggestions: prev.suggestions.filter((s) => s.id !== suggestionId) }
        : prev);
      setBanner(`Removed "${name}" from suggestions.`);
    } catch (err) {
      setError(err.message || "Could not remove suggestion.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const handleGenerateItinerary = async (confirmOverwrite = false) => {
    if (!backendTripId || generatingPlan) return;
    if (hoursPerDay !== "") {
      const parsedHours = Number(hoursPerDay);
      if (!Number.isFinite(parsedHours) || parsedHours < 1 || parsedHours > 16) {
        setError("Hours per day must be between 1 and 16.");
        return;
      }
    }
    const existing = workspace?.itinerary;
    if (!confirmOverwrite && existing && (existing.manuallyEdited || existing.status === "CONFIRMED")) {
      setConfirmRegenPrompt(true);
      return;
    }
    setConfirmRegenPrompt(false);
    setGeneratingPlan(true);
    setError("");
    setBanner("");
    try {
      const res = await generateTripItinerary(backendTripId, {
        availableHoursPerDay: hoursPerDay ? Number(hoursPerDay) : null,
        preferencesNote: preferencesNote.trim() || null,
        confirmOverwrite,
      }, token);
      setWorkspace((prev) => (prev ? { ...prev, itinerary: res } : prev));
      setEditableStops(res.stops || []);
      setStopsDirty(false);
      setBanner("Generated smart day-by-day itinerary suggestion.");
    } catch (err) {
      if (String(err.message || "").toLowerCase().includes("manual edits") || String(err.message || "").toLowerCase().includes("confirm regeneration")) {
        setConfirmRegenPrompt(true);
      } else {
        setError(err.message || "Could not generate itinerary.");
      }
    } finally {
      setGeneratingPlan(false);
    }
  };

  const moveStopWithinList = (stopIdx, direction) => {
    setEditableStops((prev) => {
      const copy = [...prev];
      const current = copy[stopIdx];
      const sameDayIndices = copy
        .map((st, idx) => (st.dayNumber === current.dayNumber ? idx : -1))
        .filter((idx) => idx !== -1);
      const posInDay = sameDayIndices.indexOf(stopIdx);
      const targetPos = posInDay + direction;
      if (targetPos < 0 || targetPos >= sameDayIndices.length) return prev;
      const swapIdx = sameDayIndices[targetPos];
      [copy[stopIdx], copy[swapIdx]] = [copy[swapIdx], copy[stopIdx]];
      return reindexStops(copy);
    });
    setStopsDirty(true);
  };

  const changeStopDay = (stopIdx, nextDay) => {
    setEditableStops((prev) => {
      const copy = prev.map((st, idx) => (idx === stopIdx ? { ...st, dayNumber: Number(nextDay) } : st));
      return reindexStops(copy);
    });
    setStopsDirty(true);
  };

  const removeEditableStop = (stopIdx) => {
    setEditableStops((prev) => reindexStops(prev.filter((_, idx) => idx !== stopIdx)));
    setStopsDirty(true);
  };

  const updateStopNotes = (stopIdx, notes) => {
    setEditableStops((prev) => prev.map((st, idx) => (idx === stopIdx ? { ...st, notes } : st)));
    setStopsDirty(true);
  };

  const reindexStops = (list) => {
    const dayCounters = {};
    const sorted = [...list].sort((a, b) => a.dayNumber - b.dayNumber);
    return sorted.map((st) => {
      const order = dayCounters[st.dayNumber] ?? 0;
      dayCounters[st.dayNumber] = order + 1;
      return { ...st, stopOrder: order };
    });
  };

  const handleSaveEdits = async () => {
    if (!backendTripId || savingStops) return;
    setSavingStops(true);
    setError("");
    setBanner("");
    try {
      const payload = reindexStops(editableStops).map((st) => ({
        dayNumber: st.dayNumber,
        stopOrder: st.stopOrder,
        suggestionId: st.suggestionId ?? null,
        placeName: st.placeName,
        category: st.category || null,
        latitude: st.latitude ?? null,
        longitude: st.longitude ?? null,
        address: st.address || null,
        osmId: st.osmId || null,
        notes: st.notes || null,
      }));
      const res = await saveTripItineraryEdits(backendTripId, payload, token);
      setWorkspace((prev) => (prev ? { ...prev, itinerary: res } : prev));
      setEditableStops(res.stops || []);
      setStopsDirty(false);
      setBanner("Saved your itinerary changes.");
    } catch (err) {
      setError(err.message || "Could not save itinerary edits.");
    } finally {
      setSavingStops(false);
    }
  };

  const handleConfirmPlan = async () => {
    if (!backendTripId || confirmingPlan) return;
    setConfirmingPlan(true);
    setError("");
    setBanner("");
    try {
      if (stopsDirty) {
        await saveTripItineraryEdits(
          backendTripId,
          reindexStops(editableStops).map((st) => ({
            dayNumber: st.dayNumber,
            stopOrder: st.stopOrder,
            suggestionId: st.suggestionId ?? null,
            placeName: st.placeName,
            category: st.category || null,
            latitude: st.latitude ?? null,
            longitude: st.longitude ?? null,
            address: st.address || null,
            osmId: st.osmId || null,
            notes: st.notes || null,
          })),
          token,
        );
      }
      const res = await confirmTripItinerary(backendTripId, token);
      setWorkspace((prev) => (prev ? { ...prev, itinerary: res } : prev));
      setEditableStops(res.stops || []);
      setStopsDirty(false);
      setBanner("Itinerary marked as group confirmed.");
    } catch (err) {
      setError(err.message || "Could not confirm itinerary.");
    } finally {
      setConfirmingPlan(false);
    }
  };

  useEffect(() => {
    if (!confirmRegenPrompt) return undefined;
    const onKeyDown = (e) => { if (e.key === "Escape") setConfirmRegenPrompt(false); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirmRegenPrompt]);

  const filteredDiscovered = useMemo(() => {
    const q = placeSearch.trim().toLowerCase();
    const list = q
      ? discoveredPlaces.filter((p) => p.name.toLowerCase().includes(q) || (p.category || "").toLowerCase().includes(q))
      : discoveredPlaces;
    return list.slice(0, 12);
  }, [discoveredPlaces, placeSearch]);

  const filteredSuggestions = useMemo(() => {
    const list = workspace?.suggestions || [];
    if (suggestionFilter === "ALL") return list;
    return list.filter((s) => s.status === suggestionFilter);
  }, [workspace?.suggestions, suggestionFilter]);

  const selectedCount = (workspace?.suggestions || []).filter((s) => s.status === "SELECTED").length;
  const totalDays = workspace?.totalDays || selectedTrip?.days || 1;
  const dayNumbers = Array.from({ length: Math.max(1, totalDays) }, (_, i) => i + 1);

  if (!token) {
    return (
      <div className="mx-auto max-w-[820px] px-5 py-12 md:px-8">
        <div className="rounded-[22px] border border-line bg-white p-7 text-center shadow-soft sm:p-10">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf3ee] text-forest">
            <Lock size={22} />
          </span>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f9b90]">PLAN TOGETHER</p>
          <h2 className="mt-1 font-display text-[24px] font-bold text-ink">Sign in to plan with your group</h2>
          <p className="mx-auto mt-2 max-w-[460px] text-[12px] leading-5 text-muted">
            Group invitations, place voting, and shared itineraries are verified on the server so only invited trip members can participate.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-[12px] font-semibold text-white hover:bg-[#264b39]"
          >
            Sign in or create account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] px-5 py-8 md:px-8 md:py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f9b90]">COLLABORATIVE PLANNING</p>
          <h2 className="font-display text-[28px] font-bold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">
            Plan together
          </h2>
          <p className="mt-1 text-[12px] text-muted">
            Invite friends, suggest real spots, vote as a group, and build a realistic day-by-day itinerary.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {trips.length > 0 && (
            <select
              aria-label="Select trip for Plan Together"
              value={selectedTrip?.id || ""}
              onChange={(e) => onSelectTripId?.(e.target.value)}
              className="h-10 max-w-[230px] rounded-xl border border-line bg-white px-3 text-[12px] font-semibold text-ink"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>{t.destination}</option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={onOpenNewTrip}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-forest px-3.5 text-[11px] font-semibold text-white"
          >
            <Plus size={14} /> New trip
          </button>
        </div>
      </div>

      {invitations.length > 0 && (
        <div className="mb-6 rounded-[18px] border border-[#c7decb] bg-[#f2f8f3] p-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-forest">Trip invitations waiting for you</p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {invitations.map((inv) => (
              <div key={inv.invitationId} className="flex items-center justify-between gap-3 rounded-xl border border-[#d6e7d9] bg-white p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-ink">{inv.destination}</p>
                  <p className="mt-0.5 break-words text-[11px] text-muted">Invited by {inv.invitedByName} ({inv.invitedByEmail})</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAcceptInvite(inv)}
                  className="shrink-0 rounded-lg bg-forest px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Join trip
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3 text-[12px] text-[#9b5b4b]">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error" className="text-[#9b5b4b]">
            <X size={15} />
          </button>
        </div>
      )}

      {banner && (
        <div role="status" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#cbe0cf] bg-[#edf5ef] px-4 py-3 text-[12px] text-forest">
          <span className="flex items-center gap-2"><CheckCircle2 size={15} /> {banner}</span>
          <button type="button" onClick={() => setBanner("")} aria-label="Dismiss notice">
            <X size={14} />
          </button>
        </div>
      )}

      {!selectedTrip && (
        <div className="rounded-[20px] border border-dashed border-[#cbd6cb] bg-white p-10 text-center">
          <MapPin size={24} className="mx-auto text-forest" />
          <p className="mt-3 text-[14px] font-bold text-ink">No trip selected yet</p>
          <p className="mt-1 text-[11px] text-muted">Create a trip first to invite friends, suggest places, and plan an itinerary together.</p>
          <button type="button" onClick={onOpenNewTrip} className="mt-4 rounded-xl bg-forest px-4 py-2 text-[11px] font-semibold text-white">
            Create your first trip
          </button>
        </div>
      )}

      {selectedTrip && !backendTripId && (
        <div className="rounded-[20px] border border-line bg-white p-8 text-center shadow-soft">
          <Users size={24} className="mx-auto text-forest" />
          <p className="mt-3 font-display text-[18px] font-bold text-ink">Enable group planning for {selectedTrip.destination}</p>
          <p className="mx-auto mt-1 max-w-[440px] text-[12px] text-muted">
            This trip was saved locally on your device. Save it to your account to invite friends, vote, and store a shared itinerary.
          </p>
          <button
            type="button"
            disabled={syncingTrip}
            onClick={() => void handleLinkCurrentTrip()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-[12px] font-semibold text-white disabled:opacity-60"
          >
            {syncingTrip && <LoaderCircle size={14} className="animate-spin" />}
            Enable Plan Together
          </button>
        </div>
      )}

      {selectedTrip && backendTripId && loading && !workspace && (
        <div role="status" className="flex items-center justify-center gap-2 rounded-[20px] border border-line bg-white p-12 text-[12px] text-muted">
          <LoaderCircle size={16} className="animate-spin text-forest" /> Loading group planning workspace...
        </div>
      )}

      {workspace && (
        <div className="space-y-6">
          {/* Row 1: Trip Members + Suggest Place */}
          <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
            {/* Members Card */}
            <section className="rounded-[20px] border border-line bg-white p-5 shadow-soft">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">TRIP GROUP</p>
                  <h3 className="font-display text-[18px] font-bold text-ink">Members ({workspace.members.length})</h3>
                </div>
                <span className="rounded-full bg-[#edf3ee] px-2.5 py-1 text-[10px] font-semibold text-forest">
                  {workspace.destination}
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {workspace.members.map((m) => (
                  <div key={m.email} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-[#fbfcfa] px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold text-ink">
                        {m.displayName}
                        {m.email === workspace.currentUserEmail && <span className="ml-1 text-[10px] text-forest">(you)</span>}
                      </p>
                      <p className="truncate text-[10px] text-muted">{m.email}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                        m.participationStatus === "CREATOR"
                          ? "bg-forest text-white"
                          : m.participationStatus === "JOINED"
                            ? "bg-[#eaf2ec] text-forest"
                            : "bg-[#fdf5e6] text-[#9a631b]"
                      }`}>
                        {m.participationStatus === "CREATOR" ? "Creator" : m.participationStatus === "JOINED" ? "Joined" : "Invited"}
                      </span>
                      {workspace.isCreator && m.role !== "CREATOR" && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveMember(m.email)}
                          aria-label={`Remove ${m.email}`}
                          className="rounded-lg p-1.5 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {workspace.isCreator ? (
                <form onSubmit={handleInviteMember} className="mt-4 border-t border-line pt-4">
                  <label className="block text-[10px] font-semibold text-ink">
                    Invite friend by email
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="invite-member-email"
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="friend@example.com"
                        className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 text-[12px] outline-none focus:border-forest"
                      />
                      <button
                        type="submit"
                        disabled={inviting || !inviteEmail.trim()}
                        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-forest px-3 text-[11px] font-semibold text-white disabled:opacity-55"
                      >
                        <UserPlus size={13} /> {inviting ? "Adding..." : "Invite"}
                      </button>
                    </div>
                  </label>
                </form>
              ) : (
                <p className="mt-4 border-t border-line pt-3 text-[10px] text-muted">
                  Only the trip creator can invite or remove members.
                </p>
              )}
            </section>

            {/* Suggest a Place Card */}
            <section className="rounded-[20px] border border-line bg-white p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">STEP 1 · SUGGEST PLACES</p>
                  <h3 className="font-display text-[18px] font-bold text-ink">Suggest a place for {workspace.destination}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => { setManualMode((v) => !v); setChosenDiscoveryPlace(null); }}
                  className="text-[11px] font-semibold text-forest hover:underline"
                >
                  {manualMode ? "Pick from discovered places" : "Enter custom place instead"}
                </button>
              </div>

              <form onSubmit={handleSuggestSubmit} className="mt-4 space-y-3">
                {!manualMode ? (
                  <div>
                    <div className="flex items-center gap-2 rounded-xl border border-line bg-[#fbfcfa] px-3">
                      <Search size={14} className="shrink-0 text-muted" />
                      <input
                        aria-label={`Filter discovered places in ${workspace.destination}`}
                        value={placeSearch}
                        onChange={(e) => setPlaceSearch(e.target.value)}
                        placeholder={`Filter real places in ${workspace.destination}...`}
                        className="h-9 w-full bg-transparent text-[12px] outline-none"
                      />
                    </div>

                    {discoveryLoading && (
                      <p role="status" className="mt-2.5 flex items-center gap-2 text-[11px] text-muted">
                        <LoaderCircle size={13} className="animate-spin text-forest" /> Loading discovered spots in {workspace.destination}...
                      </p>
                    )}

                    {discoveryError && (
                      <p role="alert" className="mt-2.5 text-[11px] text-[#9b5b4b]">{discoveryError} You can switch to custom place entry above.</p>
                    )}

                    {!discoveryLoading && filteredDiscovered.length > 0 && (
                      <div className="mt-2.5 grid max-h-[210px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                        {filteredDiscovered.map((p) => {
                          const picked = chosenDiscoveryPlace?.osmId === p.osmId;
                          return (
                            <button
                              key={p.osmId}
                              type="button"
                              aria-pressed={picked}
                              onClick={() => setChosenDiscoveryPlace(picked ? null : p)}
                              className={`flex flex-col rounded-xl border p-2.5 text-left transition ${
                                picked ? "border-forest bg-[#edf3ee]" : "border-line bg-white hover:border-[#bdd0bf]"
                              }`}
                            >
                              <span className="line-clamp-1 text-[12px] font-semibold text-ink">{p.name}</span>
                              <span className="mt-0.5 line-clamp-1 text-[10px] text-muted">
                                {formatCategory(p.category)}{p.address ? ` · ${p.address}` : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {!discoveryLoading && !discoveryError && filteredDiscovered.length === 0 && (
                      <p className="mt-2.5 text-[11px] text-muted">No matching discovered places found. Try clearing your filter or entering a custom place.</p>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-[10px] font-semibold">
                      Place name
                      <input
                        required
                        maxLength={160}
                        value={manualName}
                        onChange={(e) => setManualName(e.target.value)}
                        placeholder={`Spot in ${workspace.destination}`}
                        className="form-input"
                      />
                    </label>
                    <label className="block text-[10px] font-semibold">
                      Category
                      <input
                        maxLength={60}
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value)}
                        placeholder="attraction, temple, park..."
                        className="form-input"
                      />
                    </label>
                    <label className="block text-[10px] font-semibold sm:col-span-2">
                      Area / Address (optional)
                      <input
                        maxLength={300}
                        value={manualAddress}
                        onChange={(e) => setManualAddress(e.target.value)}
                        placeholder="Neighborhood or landmark"
                        className="form-input"
                      />
                    </label>
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="block flex-1 text-[10px] font-semibold">
                    Why do you suggest this place? (optional)
                    <input
                      id="suggestion-note-input"
                      maxLength={500}
                      value={suggestionNote}
                      onChange={(e) => setSuggestionNote(e.target.value)}
                      placeholder="e.g. Great sunset viewpoint or family favorite"
                      className="form-input"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submittingSuggestion || (!manualMode && !chosenDiscoveryPlace) || (manualMode && !manualName.trim())}
                    className="h-10 shrink-0 rounded-xl bg-forest px-4 text-[11px] font-semibold text-white disabled:opacity-55"
                  >
                    {submittingSuggestion ? "Suggesting..." : "Suggest place"}
                  </button>
                </div>
              </form>
            </section>
          </div>

          {/* Row 2: Suggestions & Voting */}
          <section className="rounded-[20px] border border-line bg-white p-5 shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">STEP 2 · VOTE & DECIDE</p>
                <h3 className="font-display text-[18px] font-bold text-ink">
                  Suggested places ({workspace.suggestions.length}) · Selected ({selectedCount})
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  ["ALL", `All (${workspace.suggestions.length})`],
                  ["SELECTED", `Selected (${selectedCount})`],
                  ["PENDING", `Pending (${workspace.suggestions.filter((s) => s.status === "PENDING").length})`],
                  ["REJECTED", `Rejected (${workspace.suggestions.filter((s) => s.status === "REJECTED").length})`],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={suggestionFilter === key}
                    onClick={() => setSuggestionFilter(key)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                      suggestionFilter === key ? "bg-forest text-white" : "border border-line bg-white text-[#5d6860]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredSuggestions.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-[#cbd6cb] p-8 text-center">
                <Compass size={22} className="mx-auto text-forest" />
                <p className="mt-2 text-[13px] font-semibold text-ink">No suggested places in this view yet</p>
                <p className="mt-1 text-[11px] text-muted">Suggest a spot above so group members can vote and finalize the trip list.</p>
              </div>
            ) : (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {filteredSuggestions.map((s) => {
                  const pref = preferenceBadge(s.groupPreference);
                  const dec = decisionBadge(s.status);
                  const busy = busySuggestionId === s.id;
                  return (
                    <article
                      key={s.id}
                      className={`flex flex-col justify-between rounded-[18px] border p-4 transition ${
                        s.status === "SELECTED"
                          ? "border-forest bg-[#f9fcfa]"
                          : s.status === "REJECTED"
                            ? "border-[#ebd3c5] bg-[#fdfaf8]"
                            : "border-line bg-white"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-display text-[16px] font-bold text-ink">{s.name}</h4>
                            <p className="mt-0.5 text-[11px] text-muted">
                              {formatCategory(s.category)}
                              {s.address ? ` · ${s.address}` : ""}
                              {Number.isFinite(s.latitude) && Number.isFinite(s.longitude)
                                ? ` · (${Number(s.latitude).toFixed(3)}, ${Number(s.longitude).toFixed(3)})`
                                : ""}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${dec.cls}`}>
                            {dec.label}
                          </span>
                        </div>

                        <p className="mt-2 text-[11px] text-[#4e5b52]">
                          Suggested by <strong className="text-ink">{s.suggestedByName}</strong>
                        </p>
                        {s.note && (
                          <p className="mt-1.5 rounded-xl bg-[#f6f8f6] px-3 py-2 text-[11px] italic text-[#4d5950]">
                            “{s.note}”
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${pref.cls}`}>
                            {pref.label}
                          </span>
                          <span className="font-semibold text-forest">For: {s.votesFor}</span>
                          <span className="font-semibold text-[#9b5b4b]">Against: {s.votesAgainst}</span>
                          <span className="text-muted">Not voted: {s.notVotedCount}</span>
                        </div>
                        {s.notVotedMembers?.length > 0 && (
                          <p className="mt-1 text-[10px] text-muted">
                            Awaiting vote: {s.notVotedMembers.map((m) => m.displayName).join(", ")}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={s.currentUserVote === "FOR"}
                            onClick={() => void handleVote(s.id, "FOR")}
                            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition ${
                              s.currentUserVote === "FOR"
                                ? "bg-forest text-white"
                                : "border border-line bg-white text-ink hover:bg-[#eff5ef]"
                            }`}
                          >
                            <ThumbsUp size={12} /> Vote for
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={s.currentUserVote === "AGAINST"}
                            onClick={() => void handleVote(s.id, "AGAINST")}
                            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition ${
                              s.currentUserVote === "AGAINST"
                                ? "bg-[#9b5b4b] text-white"
                                : "border border-line bg-white text-ink hover:bg-[#fbf0e5]"
                            }`}
                          >
                            <ThumbsDown size={12} /> Vote against
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {s.status !== "SELECTED" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDecision(s.id, "SELECTED")}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#edf3ee] px-2.5 py-1.5 text-[10px] font-bold text-forest hover:bg-[#dce9de]"
                            >
                              <Check size={12} /> Select
                            </button>
                          )}
                          {s.status !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDecision(s.id, "REJECTED")}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#fbf0e5] px-2.5 py-1.5 text-[10px] font-bold text-[#9b5b4b] hover:bg-[#f4dfd0]"
                            >
                              <X size={12} /> Reject
                            </button>
                          )}
                          {s.status !== "PENDING" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDecision(s.id, "PENDING")}
                              className="rounded-xl border border-line px-2.5 py-1.5 text-[10px] font-semibold text-muted hover:text-ink"
                            >
                              Reset
                            </button>
                          )}
                          {(workspace.isCreator || s.suggestedByEmail === workspace.currentUserEmail) && (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Delete suggestion ${s.name}`}
                              onClick={() => void handleDeleteSuggestion(s.id, s.name)}
                              className="rounded-xl p-1.5 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Row 3: Selected Places Summary & Smart Editable Itinerary */}
          <section className="rounded-[20px] border border-line bg-white p-5 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">STEP 3 · SMART ITINERARY</p>
                <h3 className="font-display text-[18px] font-bold text-ink">
                  Schedule from selected places ({selectedCount}) · {totalDays} day{totalDays === 1 ? "" : "s"}
                </h3>
                <p className="mt-1 text-[11px] text-muted">
                  Groups selected spots by proximity without inventing opening hours or travel times.
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="block text-[10px] font-semibold">
                  Hours / day (optional)
                  <input
                    id="itinerary-hours-input"
                    type="number"
                    min="1"
                    max="16"
                    value={hoursPerDay}
                    onChange={(e) => setHoursPerDay(e.target.value)}
                    placeholder="e.g. 6"
                    className="mt-1 h-9 w-[105px] rounded-xl border border-line bg-white px-2.5 text-[12px]"
                  />
                </label>
                <label className="block text-[10px] font-semibold">
                  Focus note (optional)
                  <input
                    maxLength={200}
                    value={preferencesNote}
                    onChange={(e) => setPreferencesNote(e.target.value)}
                    placeholder="e.g. Temples in morning"
                    className="mt-1 h-9 w-full rounded-xl border border-line bg-white px-2.5 text-[12px] sm:w-[180px]"
                  />
                </label>
                <button
                  type="button"
                  disabled={selectedCount === 0 || generatingPlan}
                  onClick={() => void handleGenerateItinerary(false)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-forest px-4 text-[11px] font-semibold text-white disabled:opacity-55"
                >
                  {generatingPlan ? <LoaderCircle size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  {workspace.itinerary ? "Regenerate itinerary" : "Generate itinerary"}
                </button>
              </div>
            </div>

            {confirmRegenPrompt && (
              <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3 text-[11px] text-[#8f4e3d]">
                <span>You have manual edits or a group-confirmed itinerary. Regenerating will replace your current schedule.</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleGenerateItinerary(true)}
                    className="rounded-lg bg-[#9b5b4b] px-3 py-1.5 text-[10px] font-semibold text-white"
                  >
                    Yes, regenerate
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRegenPrompt(false)}
                    className="rounded-lg bg-white px-3 py-1.5 text-[10px] font-semibold text-ink"
                  >
                    Keep current
                  </button>
                </div>
              </div>
            )}

            {!workspace.itinerary && (
              <div className="mt-5 rounded-2xl border border-dashed border-[#cbd6cb] bg-[#fbfcfa] p-6 text-center">
                <CalendarDays size={22} className="mx-auto text-forest" />
                <p className="mt-2 text-[13px] font-semibold text-ink">No group itinerary generated yet</p>
                <p className="mx-auto mt-1 max-w-[460px] text-[11px] text-muted">
                  {selectedCount === 0
                    ? "Mark at least one suggested place as Selected above to unlock smart day-by-day itinerary generation."
                    : `${selectedCount} place${selectedCount === 1 ? "" : "s"} selected and ready. Click "Generate itinerary" above to group stops by proximity.`}
                </p>
              </div>
            )}

            {workspace.itinerary && (
              <div className="mt-5 space-y-4 border-t border-line pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-3 py-1 text-[10px] font-bold ${
                      workspace.itinerary.status === "CONFIRMED"
                        ? "bg-forest text-white"
                        : "bg-[#fdf5e6] text-[#9a631b]"
                    }`}>
                      {workspace.itinerary.status === "CONFIRMED" ? "Group Confirmed Itinerary" : "AI / Smart Suggestion (Draft)"}
                    </span>
                    {workspace.itinerary.manuallyEdited && (
                      <span className="rounded-full border border-line bg-[#f7f8f6] px-2.5 py-0.5 text-[10px] font-semibold text-ink">
                        Manually edited
                      </span>
                    )}
                    <span className="text-[10px] text-muted">
                      Source: {workspace.itinerary.generationSource}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {stopsDirty && (
                      <button
                        type="button"
                        disabled={savingStops}
                        onClick={() => void handleSaveEdits()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c5441] px-4 py-2 text-[11px] font-semibold text-white disabled:opacity-60"
                      >
                        {savingStops ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />}
                        Save changes
                      </button>
                    )}
                    {workspace.itinerary.status !== "CONFIRMED" && editableStops.length > 0 && (
                      <button
                        type="button"
                        disabled={confirmingPlan}
                        onClick={() => void handleConfirmPlan()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-forest bg-[#edf3ee] px-4 py-2 text-[11px] font-semibold text-forest hover:bg-[#dce9de] disabled:opacity-60"
                      >
                        <CheckCircle2 size={13} /> {confirmingPlan ? "Confirming..." : "Confirm itinerary"}
                      </button>
                    )}
                  </div>
                </div>

                {workspace.itinerary.summaryNote && (
                  <div className="flex items-start gap-2 rounded-xl border border-line bg-[#fafbf9] px-3.5 py-2.5 text-[11px] leading-5 text-[#526057]">
                    <Info size={14} className="mt-0.5 shrink-0 text-forest" />
                    <span>{workspace.itinerary.summaryNote}</span>
                  </div>
                )}

                {editableStops.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line p-6 text-center text-[12px] text-muted">
                    All stops were removed. Regenerate the itinerary or add stops again from Selected places.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {dayNumbers.map((dayNum) => {
                      const dayStopsWithIndex = editableStops
                        .map((st, idx) => ({ st, idx }))
                        .filter(({ st }) => st.dayNumber === dayNum);
                      if (dayStopsWithIndex.length === 0) {
                        return (
                          <div key={dayNum} className="rounded-2xl border border-dashed border-line bg-[#fcfdfb] px-4 py-3 text-[11px] text-muted">
                            <strong className="text-ink">Day {dayNum}</strong> — Open day (move any stop here using the Day selector)
                          </div>
                        );
                      }
                      return (
                        <div key={dayNum} className="rounded-2xl border border-line bg-[#fcfdfb] p-4">
                          <div className="mb-3 flex items-center justify-between">
                            <h4 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                              <CalendarDays size={15} className="text-forest" /> Day {dayNum}
                            </h4>
                            <span className="text-[11px] text-muted">{dayStopsWithIndex.length} stop{dayStopsWithIndex.length === 1 ? "" : "s"}</span>
                          </div>
                          <div className="space-y-2.5">
                            {dayStopsWithIndex.map(({ st, idx }, posInDay) => (
                              <div key={st.id || st.suggestionId || st.osmId || st.placeName} className="rounded-xl border border-line bg-white p-3.5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#edf3ee] text-[10px] font-bold text-forest">
                                        {posInDay + 1}
                                      </span>
                                      <p className="text-[13px] font-bold text-ink">{st.placeName}</p>
                                      {st.category && (
                                        <span className="rounded-md bg-[#f3f5f3] px-2 py-0.5 text-[10px] font-semibold text-[#5d6860]">
                                          {formatCategory(st.category)}
                                        </span>
                                      )}
                                    </div>
                                    {st.address && (
                                      <p className="mt-1 text-[11px] text-muted">{st.address}</p>
                                    )}
                                    {posInDay > 0 && (
                                      <p className="mt-1 flex items-center gap-1.5 text-[10px] text-[#556358]">
                                        <Clock size={11} className="text-forest" />
                                        {st.distanceSource === "OSRM_DRIVING"
                                          ? `From previous stop: ${st.travelDistanceFromPrevKm} km · ${st.travelDurationFromPrevText}`
                                          : st.distanceSource === "STRAIGHT_LINE"
                                            ? `Straight-line from previous stop: ~${st.travelDistanceFromPrevKm} km (road duration unavailable)`
                                            : "Travel distance unavailable (missing coordinates)"}
                                      </p>
                                    )}
                                    <input
                                      aria-label={`Note for ${st.placeName}`}
                                      maxLength={300}
                                      value={st.notes || ""}
                                      onChange={(e) => updateStopNotes(idx, e.target.value)}
                                      placeholder="Add stop note (timing check, meetup spot...)"
                                      className="mt-2 h-8 w-full rounded-lg border border-line bg-[#fbfcfa] px-2.5 text-[11px] outline-none focus:border-forest"
                                    />
                                  </div>

                                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={posInDay === 0}
                                      onClick={() => moveStopWithinList(idx, -1)}
                                      aria-label={`Move ${st.placeName} up`}
                                      className="rounded-lg border border-line p-1.5 text-muted hover:text-ink disabled:opacity-35"
                                    >
                                      <ArrowUp size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={posInDay === dayStopsWithIndex.length - 1}
                                      onClick={() => moveStopWithinList(idx, 1)}
                                      aria-label={`Move ${st.placeName} down`}
                                      className="rounded-lg border border-line p-1.5 text-muted hover:text-ink disabled:opacity-35"
                                    >
                                      <ArrowDown size={13} />
                                    </button>
                                    <select
                                      aria-label={`Move ${st.placeName} to day`}
                                      value={st.dayNumber}
                                      onChange={(e) => changeStopDay(idx, e.target.value)}
                                      className="h-8 rounded-lg border border-line bg-white px-2 text-[10px] font-semibold text-ink"
                                    >
                                      {dayNumbers.map((d) => (
                                        <option key={d} value={d}>Day {d}</option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      aria-label={`Remove ${st.placeName}`}
                                      onClick={() => removeEditableStop(idx)}
                                      className="rounded-lg p-1.5 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
