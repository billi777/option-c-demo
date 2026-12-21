// Sun path maths (ADR 0050). Pure (no DOM, no Three.js): runs in Node. An approximate UK latitude and the house's orientation only: no address,
// postcode or exact coordinates are used or stored anywhere. The sun is a standard textbook solar position (declination from the day of the year,
// hour angle from the local solar time); it ignores the equation of time (up to 16 min) and the site's longitude, which is fine for daylight studies.
export const UK_LAT_DEG = 52.5;                       // mid-England: the whole UK is within a few degrees of it
const RAD = Math.PI / 180;

export const dayOfYear = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5);
const lastSunday = (y, month0) => { const d = new Date(Date.UTC(y, month0 + 1, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.getUTCDate(); };
/** Is UK clock time one hour ahead of GMT (British Summer Time) on this date? (last Sunday of March .. last Sunday of October; the switch hour is ignored) */
export function isBst(y, m, d) {
  const a = dayOfYear(y, 3, lastSunday(y, 2)), b = dayOfYear(y, 10, lastSunday(y, 9));
  const n = dayOfYear(y, m, d);
  return n >= a && n < b;
}
export const parseDate = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };

/** { elDeg, azDeg } of the sun: elevation above the horizon, azimuth as a compass bearing (0 = north, 90 = east, clockwise).
 *  `hour` is UK clock time (0..24, 14.5 = 14:30). */
export function sunPosition({ latDeg = UK_LAT_DEG, y, m, d, hour }) {
  const n = dayOfYear(y, m, d);
  const decl = 23.44 * Math.sin((360 / 365) * (n - 81) * RAD);                 // degrees
  const solar = hour - (isBst(y, m, d) ? 1 : 0);                               // GMT ~ solar time at longitude 0
  const H = 15 * (solar - 12) * RAD, p = latDeg * RAD, dl = decl * RAD;
  const sinEl = Math.sin(p) * Math.sin(dl) + Math.cos(p) * Math.cos(dl) * Math.cos(H);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const A = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dl) * Math.cos(p));     // from south, towards west
  return { elDeg: el / RAD, azDeg: ((A / RAD + 180) % 360 + 360) % 360, declDeg: decl };
}

/** Unit vector towards the sun in the viewer's glTF frame (x east-ish, y up, z = -plan Y). `northDeg` = clockwise degrees from the plan's +Y
 *  axis to true north (manifest.north.deg): a direction of true bearing b is at plan angle northDeg + b. */
export function sunDirection({ elDeg, azDeg }, northDeg = 0) {
  const th = (northDeg + azDeg) * RAD, el = elDeg * RAD;
  return [Math.sin(th) * Math.cos(el), Math.sin(el), -Math.cos(th) * Math.cos(el)];
}

/** How strong the direct sun is at this elevation (0 below the horizon .. 1 above about 35 degrees), and how warm (1 = low, orange). */
export const sunStrength = (elDeg) => (elDeg <= 0 ? 0 : Math.min(1, Math.sin(elDeg * RAD) / Math.sin(35 * RAD)) ** 0.7);
export const sunWarmth = (elDeg) => Math.max(0, Math.min(1, 1 - elDeg / 30));
/** Ambient light by the sun's height: a little by night, full from about 20 degrees up. */
export const ambientBySun = (elDeg) => (elDeg >= 20 ? 1 : elDeg <= -6 ? 0.3 : 0.3 + 0.7 * ((elDeg + 6) / 26));

/** The one wording for where north comes from (ADR 0068): sun panel and floor plans. null = not confirmed. */
const NORTH_FROM = { drawings: 'North from the drawings', on_site_compass: 'North from on-site compass', map_outline: 'North from the map outline (OpenStreetMap)' };
export const northLabel = (north) => (north?.known ? NORTH_FROM[north.source] ?? NORTH_FROM.drawings : null);

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
export const fmtHour = (h) => { const t = Math.round(h * 4) / 4, hh = Math.floor(t) % 24, mm = Math.round((t - Math.floor(t)) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
/** The quick dates (year-independent day, month): midwinter, spring equinox, midsummer. */
export const QUICK = { midwinter: [12, 21], spring: [3, 20], midsummer: [6, 21] };
