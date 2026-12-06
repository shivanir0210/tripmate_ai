import { requestJson } from "./apiClient.js";

export function planTouristRoute(places) {
  return requestJson("/api/routes/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ places }),
  });
}
