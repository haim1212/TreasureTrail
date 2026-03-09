(function () {
  const MODE_RADII_METERS = {
    city: 100,
    country: 7000,
    world: 100
  };

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
    const earthRadius = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadius * c;
  }

  function getRadiusForMode(mode) {
    return MODE_RADII_METERS[mode] || MODE_RADII_METERS.world;
  }

  function getValidationRadius(target, mode) {
    if (target && Number.isFinite(target.acceptedRadiusMeters) && target.acceptedRadiusMeters > 0) {
      return target.acceptedRadiusMeters;
    }
    return getRadiusForMode(mode);
  }

  function validateGuess(guess, target, mode) {
    const radius = getValidationRadius(target, mode);
    const distance = haversineDistanceMeters(guess.lat, guess.lng, target.lat, target.lng);

    return {
      distanceMeters: distance,
      radiusMeters: radius,
      isCorrect: distance <= radius,
      band: getFeedbackBand(distance, radius)
    };
  }

  function getFeedbackBand(distance, radius) {
    if (distance <= radius) {
      return "correct";
    }
    if (distance <= radius * 1.35) {
      return "very-close";
    }
    if (distance <= radius * 2.5) {
      return "close";
    }
    return "far";
  }

  function formatDistance(meters) {
    if (!Number.isFinite(meters)) {
      return "unknown";
    }

    if (meters < 1000) {
      return Math.round(meters) + " m";
    }

    return (meters / 1000).toFixed(1) + " km";
  }

  function calculateStartView(points, mode) {
    if (!points || points.length === 0) {
      return { lat: 20, lng: 0, zoom: 2 };
    }

    const lats = points.map(function (point) {
      return point.lat;
    });
    const lngs = points.map(function (point) {
      return point.lng;
    });

    const minLat = Math.min.apply(null, lats);
    const maxLat = Math.max.apply(null, lats);
    const minLng = Math.min.apply(null, lngs);
    const maxLng = Math.max.apply(null, lngs);

    const lat = (minLat + maxLat) / 2;
    const lng = (minLng + maxLng) / 2;
    const spread = Math.max(Math.abs(maxLat - minLat), Math.abs(maxLng - minLng));

    let zoom = 2;
    if (mode === "city") {
      zoom = spread < 0.04 ? 14 : spread < 0.08 ? 13 : 12;
    } else if (mode === "country") {
      zoom = spread < 1.5 ? 7 : spread < 3.5 ? 6 : 5;
    } else {
      zoom = spread < 15 ? 3 : 2;
    }

    return { lat: lat, lng: lng, zoom: zoom };
  }

  function fitMapToPoints(map, points, mode) {
    if (!map || !points || points.length === 0 || typeof window.L === "undefined") {
      return;
    }

    if (points.length === 1) {
      map.flyTo([points[0].lat, points[0].lng], mode === "city" ? 13 : mode === "country" ? 6 : 4, {
        duration: 0.8
      });
      return;
    }

    const bounds = window.L.latLngBounds(
      points.map(function (point) {
        return [point.lat, point.lng];
      })
    );

    const maxZoom = mode === "city" ? 13 : mode === "country" ? 6 : 4;
    map.fitBounds(bounds, { padding: [38, 38], maxZoom: maxZoom });
  }

  window.GeoUtils = {
    MODE_RADII_METERS: MODE_RADII_METERS,
    haversineDistanceMeters: haversineDistanceMeters,
    getRadiusForMode: getRadiusForMode,
    getValidationRadius: getValidationRadius,
    validateGuess: validateGuess,
    getFeedbackBand: getFeedbackBand,
    formatDistance: formatDistance,
    calculateStartView: calculateStartView,
    fitMapToPoints: fitMapToPoints
  };
})();
