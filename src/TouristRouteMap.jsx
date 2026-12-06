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

export default function TouristRouteMap({ places, geometry }) {
  const routePositions = useMemo(
    () => (geometry?.coordinates || [])
      .filter((coordinate) => Array.isArray(coordinate) && coordinate.length >= 2)
      .map(([longitude, latitude]) => [latitude, longitude]),
    [geometry],
  );
  const markerPositions = useMemo(
    () => places.map((place) => [place.latitude, place.longitude]),
    [places],
  );
  const boundsPositions = routePositions.length > 0 ? routePositions : markerPositions;
  const center = markerPositions[0] || [0, 0];

  return <div className="h-[420px] overflow-hidden rounded-xl border border-line">
    <MapContainer center={center} zoom={12} scrollWheelZoom className="h-full w-full">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {places.map((place, index) => {
        const markerIcon = divIcon({
          className: "route-number-marker",
          html: `<span>${index + 1}</span>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        return <Marker key={place.osmId} position={markerPositions[index]} icon={markerIcon}>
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
