const { Op } = require('sequelize');
const { User } = require('../../../models');
const { reverseGeocode } = require('../../../services/geocodingService');

const DEFAULT_RADIUS_KM = 5;
const MAX_RADIUS_KM = 50;
const KM_PER_DEGREE = 111.32;

/* ----------------------------- helpers ----------------------------- */

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

// Returns { latitude, longitude } as numbers, or null if missing/invalid.
const parseCoordinates = (lat, lng) => {
  if (isBlank(lat) || isBlank(lng)) return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
};

const toRad = (deg) => (deg * Math.PI) / 180;

// Great-circle distance in km (Haversine formula).
const distanceKm = (lat1, lng1, lat2, lng2) => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const round = (n, places) => Number(n.toFixed(places));

/* ------------------------------ page ------------------------------ */

// GET /discovery/tutors
exports.showMap = (req, res) => {
  const user = res.locals.currentUser;
  let savedLocation = null;
  if (user && user.latitude !== null && user.longitude !== null) {
    savedLocation = {
      latitude: Number(user.latitude),
      longitude: Number(user.longitude),
      area: user.area || null,
    };
  }
  res.render('discovery/tutor-map', {
    title: 'Find Nearby Tutors | OTMS',
    savedLocation,
    defaultRadius: DEFAULT_RADIUS_KM,
  });
};

/* ------------------------- Feature 2.2: nearby ------------------------- */

// GET /api/discovery/tutors/nearby?lat=&lng=&radius=
// Falls back to the logged-in user's saved location when lat/lng are omitted.
exports.findNearby = async (req, res) => {
  try {
    const me = res.locals.currentUser;
    let center = parseCoordinates(req.query.lat, req.query.lng);

    if (!center && isBlank(req.query.lat) && isBlank(req.query.lng)) {
      if (me && me.latitude !== null && me.longitude !== null) {
        center = { latitude: Number(me.latitude), longitude: Number(me.longitude) };
      } else {
        return res.status(400).json({
          success: false,
          message: 'Pick a point on the map or save your location first.',
        });
      }
    }
    if (!center) {
      return res.status(400).json({ success: false, message: 'Invalid latitude or longitude.' });
    }

    const radiusKm = isBlank(req.query.radius) ? DEFAULT_RADIUS_KM : Number(req.query.radius);
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_RADIUS_KM) {
      return res.status(400).json({
        success: false,
        message: `Radius must be greater than 0 and at most ${MAX_RADIUS_KM} km.`,
      });
    }

    // Cheap bounding-box filter in SQL, exact distance check in JavaScript.
    const latDelta = radiusKm / KM_PER_DEGREE;
    const lngDelta =
      radiusKm / (KM_PER_DEGREE * Math.max(Math.cos(toRad(center.latitude)), 0.01));

    const candidates = await User.findAll({
      where: {
        role: 'tutor',
        isActive: true,
        latitude: { [Op.between]: [center.latitude - latDelta, center.latitude + latDelta] },
        longitude: { [Op.between]: [center.longitude - lngDelta, center.longitude + lngDelta] },
      },
      // Never select phone/email/password: this endpoint is public.
      attributes: [
        'id',
        'name',
        'area',
        'qualification',
        'subjects',
        'verificationStatus',
        'latitude',
        'longitude',
      ],
    });

    const tutors = candidates
      .map((t) => {
        const lat = Number(t.latitude);
        const lng = Number(t.longitude);
        return {
          id: t.id,
          name: t.name,
          area: t.area,
          qualification: t.qualification,
          subjects: t.subjects,
          verificationStatus: t.verificationStatus,
          // ~110 m precision so a tutor's exact home location is not exposed.
          latitude: round(lat, 3),
          longitude: round(lng, 3),
          distanceKm: round(distanceKm(center.latitude, center.longitude, lat, lng), 2),
        };
      })
      .filter((t) => t.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    return res.json({
      success: true,
      data: { center, radiusKm, count: tutors.length, tutors },
    });
  } catch (err) {
    console.error('Nearby tutors error:', err);
    return res.status(500).json({ success: false, message: 'Failed to search for nearby tutors.' });
  }
};

/* ---------------------- Feature 2.1: set location ---------------------- */

// PUT /api/discovery/tutors/location  { latitude, longitude }
exports.setLocation = async (req, res) => {
  try {
    const coords = parseCoordinates(req.body.latitude, req.body.longitude);
    if (!coords) {
      return res.status(400).json({ success: false, message: 'Invalid latitude or longitude.' });
    }

    const user = await User.findByPk(res.locals.currentUser.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // OpenStreetMap Nominatim, via the services layer.
    const areaName = await reverseGeocode(coords.latitude, coords.longitude);

    user.latitude = coords.latitude;
    user.longitude = coords.longitude;
    if (areaName) user.area = areaName;
    await user.save();

    return res.json({
      success: true,
      message: areaName
        ? `Location saved: ${areaName}.`
        : 'Location saved, but the area name could not be looked up.',
      data: {
        latitude: coords.latitude,
        longitude: coords.longitude,
        area: user.area,
        areaLookedUp: Boolean(areaName),
      },
    });
  } catch (err) {
    console.error('Set location error:', err);
    return res.status(500).json({ success: false, message: 'Could not save your location.' });
  }
};