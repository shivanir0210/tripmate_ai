import { useEffect, useMemo } from "react";
import { divIcon } from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

function FitMapToPlaces({ positions }) {
  const map = useMap();

  useEffect(() => {
    if (positions.length > 0) {
      map.fitBounds(positions, { padding: [36, 36], maxZoom: 14 });
    }
  }, [map, positions]);

  return null;
}

export default function TouristRouteMap({ places = [], geometry }) {
  const validPlaces = useMemo(
    () => (Array.isArray(places) ? places : []).filter(
      (place) => Number.isFinite(Number(place?.latitude)) && Number.isFinite(Number(place?.longitude)),
    ),
    [places],
  );
  const routePositions = useMemo(
    () => (geometry?.coordinates || [])
      .filter((coordinate) => Array.isArray(coordinate) && coordinate.length >= 2
        && Number.isFinite(Number(coordinate[0])) && Number.isFinite(Number(coordinate[1])))
      .map(([longitude, latitude]) => [Number(latitude), Number(longitude)]),
    [geometry],
  );
  const markerPositions = useMemo(
    () => validPlaces.map((place) => [Number(place.latitude), Number(place.longitude)]),
    [validPlaces],
  );
  const boundsPositions = routePositions.length > 0 ? routePositions : markerPositions;

  if (boundsPositions.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-line bg-[#fafbf9] px-4 text-center text-[12px] text-muted">
        Select at least two stops with coordinates to preview your route on the map.
      </div>
    );
  }

  const center = boundsPositions[0];

  return <div className="relative z-0 isolate h-[420px] overflow-hidden rounded-xl border border-line">
    <MapContainer center={center} zoom={12} scrollWheelZoom className="h-full w-full">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {validPlaces.map((place, index) => {
        const markerIcon = divIcon({
          className: "route-number-marker",
          html: `<span>${index + 1}</span>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        return <Marker key={`${place.osmId || "stop"}-${index}`} position={markerPositions[index]} icon={markerIcon}>
          <Popup>
            <strong>{place.name}</strong>
            <br />
            Stop {index + 1} · {place.category}
          </Popup>
        </Marker>;
      })}
      {routePositions.length > 0 && <Polyline positions={routePositions} pathOptions={{ color: "#315b49", weight: 5, opacity: 0.85 }} />}
      <FitMapToPlaces positions={boundsPositions} />
    </MapContainer>
  </div>;
}
