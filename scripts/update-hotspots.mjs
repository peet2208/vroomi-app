import { readFile, writeFile } from 'node:fs/promises';

// Daily maintenance, not a live flight/event feed. --dry-run never writes files.
const path = new URL('../public/data/hotspots.json', import.meta.url);
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--dry-run')) {
  throw new Error('Unknown option. Use --dry-run to validate without writing.');
}
const dryRun = args.includes('--dry-run');
const raw = JSON.parse(await readFile(path, 'utf8'));
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
if (!isObject(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.airports) || !Array.isArray(raw.events)) {
  throw new Error('Invalid hotspots schema: refusing to overwrite data.');
}

const airportIds = ['BKK', 'DMK'];
if (!airportIds.every(id => raw.airports.some(a => isObject(a) && a.id === id))) {
  throw new Error('Missing BKK or DMK: refusing to overwrite data.');
}

// Earlier datasets call this array "venues". Keep it, and expose the new
// "majorVenues" alias without dropping the venue metadata on the next run.
const majorVenues = Array.isArray(raw.majorVenues) && raw.majorVenues.length
  ? raw.majorVenues
  : raw.venues;
const requiredVenues = ['IMPACT', 'BITEC', 'QSNCC', 'RAJAMANGALA'];
if (!Array.isArray(majorVenues) || !requiredVenues.every(id =>
  majorVenues.some(v => isObject(v) && v.id === id &&
    typeof v.mapsUrl === 'string' && v.mapsUrl.startsWith('https://www.google.com/maps/dir/?api=1&destination=')))) {
  throw new Error('Missing major venue references or Maps links: refusing to overwrite data.');
}

const now = Date.now();
const date = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
const next = new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '');

const newData = {
  ...raw, // Keep dataType, disclaimerTh, lastReviewedDate, notes and future metadata.
  airports: raw.airports.filter(a => airportIds.includes(a?.id)).map(a => {
    // Only live values can expire; static airport guidance, peakPeriods,
    // locations, map links and source metadata MUST survive every update.
    const { updatedAt, arrivalsNextHour, crowdFrom, ...staticFields } = a;
    const airport = {
      ...staticFields,
      peaks: Array.isArray(a.peaks) ? a.peaks.slice(0, 3) : []
    };
    const updated = Date.parse(updatedAt);
    if (Number.isFinite(updated) && updated <= now + 300000 &&
        now - updated < 5400000 && Number.isFinite(arrivalsNextHour) &&
        arrivalsNextHour >= 0 && validTime(crowdFrom)) {
      Object.assign(airport, { updatedAt, arrivalsNextHour, crowdFrom });
    }
    return airport;
  }),
  // Only dated and verified event records are displayed by V3. Retain any
  // source/provenance fields; never invent events or set verified=true.
  events: raw.events.filter(e => isObject(e) && e.verified === true &&
    [date, next].includes(e.date) && validTime(e.endTime) &&
    typeof e.title === 'string' && typeof e.venue === 'string' &&
    e.title.length > 0 && e.title.length <= 180 &&
    e.venue.length > 0 && e.venue.length <= 180).map(e => ({ ...e })),
  majorVenues: majorVenues.map(v => ({ ...v }))
};

const serialized = JSON.stringify(newData, null, 2) + '\n';
JSON.parse(serialized); // Validate JSON before any write.
const preserved = ['dataType', 'disclaimerTh', 'lastReviewedDate', 'notes',
  'peakTimeStatus', 'peakTimeNoteTh', 'seasonalTimetableSource',
  'eventDisplayRuleTh', 'venues'];
for (const key of preserved) {
  if (Object.hasOwn(raw, key) && JSON.stringify(raw[key]) !== JSON.stringify(newData[key])) {
    throw new Error('Unexpected metadata loss: ' + key);
  }
}
if (dryRun) {
  console.log('DRY-RUN PASS; file not written;', date,
    'airports:', newData.airports.length,
    'majorVenues:', newData.majorVenues.length,
    'verified events:', newData.events.length);
} else {
  await writeFile(path, serialized);
  console.log('Updated public hotspot data for', date,
    'airports:', newData.airports.length,
    'majorVenues:', newData.majorVenues.length,
    'verified events:', newData.events.length);
}
