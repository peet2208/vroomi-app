# Vroomi V3 Driver Tools — Feature branch only

Base: `feature/vroomi-v3-on-v252` at `3d33e465`. Target: `feature/vroomi-v3-driver-tools`.

- No production deployment, migration or main/backup updates.
- 2×2 large buttons for drivers. Vehicle settings, fuel logs, fuel prices, SOS, maintenance and documents remain in the original panels, accessible through “รถของฉัน & ดูแลรถ”.
- Airport cards only show a real arrival count when the per-airport `updatedAt` is less than 90 minutes old and `arrivalsNextHour` is a verified nonnegative number. No live feed is provided in this stage. Peak-hour fallback is indicative only; it must NOT be interpreted as live demand, guaranteed customer volume or an airport queue forecast.
- Event cards show only events with `verified:true`, an explicit local date (today or tomorrow), venue, title and estimated end time. Production ingestion must verify event sources and record provenance before enabling.
- Data file `public/data/hotspots.json` is served at `/data/hotspots.json`. Example daily GitHub Action validates stale values and removes expired event entries. It is NOT an upstream live-flight/event scraper. Hosted Action schedule is inactive unless explicitly enabled on the default branch; no deployment happens here.
- Fare: distance × (1 or 2) × (current energy price / efficiency + wear rate) + toll/parking + desired profit, rounded up to whole baht. Price is a quote estimate, not guaranteed actual profit. Return trip assumes same total route distance in both directions. Does not silently mutate the user's config or historical logs.
- Test command for standalone checks: `node --test tests/driver-tools.test.mjs`. Full existing browser regression requires Playwright/Chromium and should be run in an environment with project dependencies installed.

**UAT outstanding:** verify bottom sheet mobile focus behavior, copy to LINE, legacy subtab visibility on EV, all existing regression suites, and local mobile Chrome preview before merge.
