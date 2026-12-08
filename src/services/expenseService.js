import { requestJson } from "./apiClient.js";

function authHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function fetchTripExpenses(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses`, {
    headers: authHeaders(token),
    ...options,
  });
}

export function fetchTripBalances(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/balances`, {
    headers: authHeaders(token),
    ...options,
  });
}

export function createTripExpense(tripId, payload, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
    ...options,
  });
}

export function updateTripExpense(tripId, expenseId, payload, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}`, {
    method: "PUT",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
    ...options,
  });
}

export function deleteTripExpense(tripId, expenseId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
    ...options,
  });
}

export function fetchTripSettlements(tripId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/settlements`, {
    headers: authHeaders(token),
    ...options,
  });
}

export function recordTripSettlement(tripId, payload, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/settlements`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
    ...options,
  });
}

export function confirmTripSettlement(tripId, settlementId, token, options = {}) {
  return requestJson(`/api/trips/${encodeURIComponent(tripId)}/expenses/settlements/${encodeURIComponent(settlementId)}/confirm`, {
    method: "POST",
    headers: authHeaders(token),
    ...options,
  });
}
