// External API: OpenStreetMap Nominatim (reverse geocoding).
// Turns a point picked on the map into a readable area name.
// Controllers call this service; they never talk to Nominatim directly.
// Usage policy: https://operations.osmfoundation.org/policies/nominatim/
//   - max 1 request per second  -> enforced by the throttle below
//   - identifying User-Agent    -> USER_AGENT below

const NOMINATIM_URL =
  process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/reverse';
const USER_AGENT = process.env.NOMINATIM_USER_AGENT || 'OTMS-CSE471-StudentProject/1.0';
const MIN_INTERVAL_MS = 1100;
const TIMEOUT_MS = 6000;

// Serialises calls and spaces them at least MIN_INTERVAL_MS apart.
let queue = Promise.resolve();
let lastCallAt = 0;
const throttle = (task) => {
  const run = queue.then(async () => {
    const wait = lastCallAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();
    return task();
  });
  queue = run.catch(() => {});
  return run;
};

// Builds e.g. "Mirpur, Dhaka" from Nominatim's address parts.
const formatArea = (data) => {
  const a = data.address || {};
  const local =
    a.neighbourhood || a.suburb || a.city_district || a.quarter || a.village || a.hamlet;
  const city = a.city || a.town || a.municipality || a.county || a.state_district || a.state;
  const parts = [local, city].filter(Boolean);
  const unique = parts.filter((p, i) => parts.indexOf(p) === i);
  if (unique.length > 0) return unique.join(', ').slice(0, 150);
  if (data.display_name) return data.display_name.split(',').slice(0, 2).join(',').trim().slice(0, 150);
  return null;
};

/**
 * @returns {Promise<string|null>} readable area name, or null if the lookup
 *          failed or the point has no name (e.g. open sea). Never throws.
 */
const reverseGeocode = (latitude, longitude) =>
  throttle(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const url =
        `${NOMINATIM_URL}?format=jsonv2&addressdetails=1&zoom=16` +
        `&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`;
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' },
        signal: controller.signal,
      });
      if (!response.ok) {
        console.error('Nominatim responded with status', response.status);
        return null;
      }
      const data = await response.json();
      if (data.error) return null;
      return formatArea(data);
    } catch (err) {
      console.error('Nominatim reverse geocoding failed:', err.message);
      return null;
    } finally {
      clearTimeout(timer);
    }
  });

module.exports = { reverseGeocode };