import { requestJson } from "./apiClient.js";

export function resolveDestination(destination, options = {}) {
  const params = new URLSearchParams({ destination });
  return requestJson(`/api/places/location?${params.toString()}`, options);
}

function searchPlaces(path, destination, location, options = {}) {
  const params = new URLSearchParams({ destination });
  if (location && Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude))) {
    params.set("latitude", String(location.latitude));
    params.set("longitude", String(location.longitude));
  }
  if (location?.radiusMeters != null && Number.isFinite(Number(location.radiusMeters))) {
    params.set("radiusMeters", String(location.radiusMeters));
  }
  return requestJson(`/api/places/${path}?${params.toString()}`, options);
}

export function searchTouristPlaces(destination, location, options = {}) {
  return searchPlaces("tourist", destination, location, options);
}

export function searchAccommodations(destination, location, options = {}) {
  return searchPlaces("accommodation", destination, location, options);
}

export function searchRestaurants(destination, location, options = {}) {
  return searchPlaces("restaurants", destination, location, options);
}
