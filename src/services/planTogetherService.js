import { requestJson } from "./apiClient.js";

function authHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function fetchBackendTrips(token, options = {}) {
  return requestJson("/api/trips", {
    headers: authHeaders(token),
    ...options,
  });
}

export function createBackendTrip(payload, token, options = {}) {
  return requestJson("/api/trips", {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
    ...options,
  });
}

export function updateBackendTrip(tripId, payload, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}`, {
    method: "PUT",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
    ...options,
  });
}

export function deleteBackendTrip(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
    ...options,
  });
}

export function fetchPendingInvitations(token, options = {}) {
  return requestJson("/api/plan/invitations/mine", {
    headers: authHeaders(token),
    ...options,
  });
}

export function fetchPlanWorkspace(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan`, {
    headers: authHeaders(token),
    ...options,
  });
}

export function inviteTripMember(tripId, email, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/members`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ email }),
    ...options,
  });
}

export function acceptTripInvitation(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/invitations/accept`, {
    method: "POST",
    headers: authHeaders(token),
    ...options,
  });
}

export function removeTripMember(tripId, email, token, options = {}) {
  const params = new URLSearchParams({ email });
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/members?${params.toString()}`, {
    method: "DELETE",
    headers: authHeaders(token),
    ...options,
  });
}

export function suggestTripPlace(tripId, place, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/suggestions`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(place),
    ...options,
  });
}

export function voteTripSuggestion(tripId, suggestionId, vote, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/suggestions/${encodeURIComponent(suggestionId)}/vote`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ vote }),
    ...options,
  });
}

export function decideTripSuggestion(tripId, suggestionId, status, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/suggestions/${encodeURIComponent(suggestionId)}/decision`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status }),
    ...options,
  });
}

export async function deleteTripSuggestion(tripId, suggestionId, token) {
  const response = await fetch(`/api/trips/${encodeURIComponent(tripId)}/plan/suggestions/${encodeURIComponent(suggestionId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || err.detail || "Could not remove suggestion.");
  }
}

export function generateTripItinerary(tripId, payload, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/itinerary/generate`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload || {}),
    ...options,
  });
}

export function saveTripItineraryEdits(tripId, stops, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/itinerary`, {
    method: "PUT",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ stops }),
    ...options,
  });
}

export function confirmTripItinerary(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/plan/itinerary/confirm`, {
    method: "POST",
    headers: authHeaders(token),
    ...options,
  });
}
