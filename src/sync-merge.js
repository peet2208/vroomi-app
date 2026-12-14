// Server-side merge for the V2.4 snapshot and V2.5 revisioned protocols.
export const LEDGERS = { logs: '', liveTrips: 'trip_', fuelLogs: 'fuel_' };
const SETTINGS = ['config', 'carCare', 'sosData', 'darkMode'];
const SNAPSHOTS = ['dailyFixed', 'dailyTax'];
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);
const LEDGER_ONLY_V25 = ['tip', 'tipItems', 'dualMeta', 'tripItems'];
const DUAL_SHIFT_FIELDS = ['fuelId', 'vehicleType', 'km', 'mode', 'energyCost', 'unitPrice', 'effUsed', 'effOverride', 'wearCost', 'wearRate'];
const MAX_FUTURE_SKEW = 10 * 60 * 1000;

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const validKey = (key) => typeof key === 'string' && !RESERVED.has(key);
const validId = (value) => /^[1-9][0-9]*$/.test(String(value)) && Number.isSafeInteger(Number(value));
const validDeleteKey = (key) => /^(?:trip_|fuel_)?[1-9][0-9]*$/.test(key)
  && validId(key.replace(/^(?:trip_|fuel_)/, ''));

function boundedCopy(value, depth = 0) {
  if (depth > 32) throw new Error('invalid_payload');
  if (Array.isArray(value)) return value.map((item) => boundedCopy(item, depth + 1));
  if (!isObject(value)) return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (!validKey(key)) throw new Error('invalid_payload');
    output[key] = boundedCopy(item, depth + 1);
  }
  return output;
}

function timestamp(value, now) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= now + MAX_FUTURE_SKEW ? number : 0;
}

function recordTime(record, now) {
  return timestamp(record.updatedAt, now) || timestamp(record.id, now);
}

function validPatchPath(path) {
  if (!Array.isArray(path) || !path.every(validKey) || !SETTINGS.includes(path[0])) return false;
  if (path[0] === 'darkMode') return path.length === 1;
  if (path.length === 2) return path[0] !== 'config' || !['restDays', 'dailyGoalsByDate'].includes(path[1]);
  return path.length === 3 && path[0] === 'config' && ['restDays', 'dailyGoalsByDate'].includes(path[1])
    && /^\d{4}-\d\d-\d\d$/.test(path[2]);
}

function validSlot(slot) {
  return isObject(slot) && (slot.present === true ? Object.hasOwn(slot, 'value') : slot.present === false);
}

export function readSyncInput(raw, now) {
  const outer = boundedCopy(raw);
  if (!isObject(outer)) throw new Error('invalid_payload');
  const modern = Object.hasOwn(outer, 'syncVersion');
  if (modern && (outer.syncVersion !== 2 || !Number.isSafeInteger(outer.baseUpdatedAt)
    || outer.baseUpdatedAt < 0 || typeof outer.accountId !== 'string'
    || !Array.isArray(outer.edits) || outer.edits.length > 5000)) throw new Error('invalid_payload');
  const payload = modern ? outer.payload : outer;
  if (!isObject(payload)) throw new Error('invalid_payload');
  for (const key of Object.keys(LEDGERS)) {
    if (!Object.hasOwn(payload, key)) continue;
    const records = payload[key];
    if (!Array.isArray(records) || records.some((record) => !isObject(record) || !validId(record.id)
      || (record.updatedAt != null && !timestamp(record.updatedAt, now))
      || (key === 'logs' && record.depreciationUpdatedAt != null && (
        !Number.isSafeInteger(record.depreciationUpdatedAt) || !timestamp(record.depreciationUpdatedAt, now)
        || record.entryType === 'expense' || ![record.km, record.cashFlow, record.wearRate, record.wearCost].every(Number.isFinite)
        || record.km < 0 || record.wearRate < 0 || record.wearCost < 0 || !Number.isFinite(record.cashFlow - record.wearCost)
      )))) throw new Error('invalid_payload');
  }
  for (const key of ['deletedIds', 'restoredIds', ...SNAPSHOTS, ...SETTINGS.filter((name) => name !== 'darkMode')]) {
    if (Object.hasOwn(payload, key) && !isObject(payload[key])) throw new Error('invalid_payload');
  }
  for (const key of ['deletedIds', 'restoredIds']) {
    if (Object.entries(payload[key] || {}).some(([id, time]) => !validDeleteKey(id) || !timestamp(time, now))) {
      throw new Error('invalid_payload');
    }
  }
  const seen = new Set();
  for (const edit of (modern ? outer.edits : [])) {
    if (!isObject(edit) || !validPatchPath(edit.path) || !validSlot(edit.from) || !validSlot(edit.to)) {
      throw new Error('invalid_payload');
    }
    const pathKey = JSON.stringify(edit.path);
    if (seen.has(pathKey)) throw new Error('invalid_payload');
    seen.add(pathKey);
  }
  return { modern, accountId: outer.accountId, baseUpdatedAt: outer.baseUpdatedAt,
    edits: modern ? outer.edits : [], payload };
}

function fillMissing(stored, incoming) {
  if (!isObject(stored)) return stored === undefined ? incoming : stored;
  if (!isObject(incoming)) return stored;
  const result = { ...stored };
  for (const [key, value] of Object.entries(incoming)) {
    if (validKey(key)) result[key] = fillMissing(stored[key], value);
  }
  return result;
}

function readSlot(object, path) {
  let value = object;
  for (const key of path) {
    if (!isObject(value) || !Object.hasOwn(value, key)) return { present: false };
    value = value[key];
  }
  return { present: true, value };
}

function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}

function writeSlot(object, path, slot) {
  let target = object;
  for (const key of path.slice(0, -1)) {
    target[key] = { ...(isObject(target[key]) ? target[key] : {}) };
    target = target[key];
  }
  const key = path.at(-1);
  if (slot.present) target[key] = slot.value;
  else delete target[key];
}

// BEGIN WEAR FIELD MERGE
// A historical correction owns only the rate and its derived values. Never advance
// the shift clock, copy other fields from the correction, or revive a deleted ID.
function mergeDepreciation(row, a, b) {
  const left = a?.depreciationUpdatedAt || 0;
  const right = b?.depreciationUpdatedAt || 0;
  if ((!left && !right) || row.entryType === 'expense') return row;
  // Same-millisecond independent corrections converge even when delivery order differs.
  const source = left === right
    ? (a.wearRate > b.wearRate || (a.wearRate === b.wearRate && a.wearCost >= b.wearCost) ? a : b)
    : (left > right ? a : b);
  const wearRate = source.wearRate;
  const wearCost = row.km === source.km ? source.wearCost : row.km * wearRate;
  const net = row.cashFlow - wearCost;
  if (!Number.isSafeInteger(source.depreciationUpdatedAt) || source.depreciationUpdatedAt <= 0
      || ![row.km, row.cashFlow, wearRate, wearCost, net].every(Number.isFinite)
      || row.km < 0 || wearRate < 0 || wearCost < 0) throw Error('invalid_payload');
  return { ...row, depreciationUpdatedAt: source.depreciationUpdatedAt, wearRate, wearCost, net };
}
// END WEAR FIELD MERGE

function mergeRecords(stored, incoming, prefix, deleted, restored, modern, now) {
  const records = new Map();
  for (const record of (Array.isArray(stored) ? stored : [])) {
    // Retain pre-existing rows with a legacy identifier even if a modern client could not create them.
    if (isObject(record) && record.id != null && !deleted[prefix + String(record.id)]) records.set(String(record.id), record);
  }
  for (const record of (incoming || [])) {
    const id = String(record.id);
    const key = prefix + id;
    if (deleted[key]) continue;
    const previous = records.get(id);
    const version = recordTime(record, now);
    if (restored[key] && version <= restored[key]) continue;
    if (!previous) {
      records.set(id, prefix === '' ? mergeDepreciation(record, undefined, record) : record);
      continue;
    }
    // Equal timestamps preserve the saved value while filling fields only the other client knows.
    const wins = version > recordTime(previous, now);
    if (!wins) {
      // A stale payload cannot re-create a field removed by a newer edit.
      const row = version === recordTime(previous, now) ? fillMissing(previous, record) : previous;
      records.set(id, prefix === '' ? mergeDepreciation(row, previous, record) : row);
      continue;
    }
    const next = { ...previous, ...record };
    if (!modern && prefix === '') {
      for (const field of LEDGER_ONLY_V25) {
        if (Object.hasOwn(previous, field)) next[field] = previous[field];
      }
      if (previous.dualMeta) {
        for (const field of DUAL_SHIFT_FIELDS) if (Object.hasOwn(previous, field)) next[field] = previous[field];
      }
      if (previous.tripItems?.length) {
        next.isoDate = previous.isoDate;
        next.date = previous.date ?? previous.isoDate;
        next.payout = Math.max(Number(next.payout) || 0,
          previous.tripItems.reduce((sum, trip) => sum + (Number(trip?.amount) || 0), 0));
      }
      const tip = Number(next.tip) || 0;
      if ((tip > 0 || previous.dualMeta || previous.tripItems?.length) && next.entryType !== 'expense') {
        next.cashFlow = (Number(next.payout) || 0) + tip - (Number(next.energyCost) || 0) - (Number(next.extra) || 0);
        next.net = next.cashFlow - (Number(next.wearCost) || 0);
      }
    }
    records.set(id, prefix === '' ? mergeDepreciation(next, previous, record) : next);
  }
  return Array.from(records.values());
}

function isDrivingShift(record) {
  return isObject(record) && typeof record.isoDate === 'string' && record.isoDate.length > 0 && record.entryType !== 'expense';
}

function mergeDailySnapshots(storedMap, incomingMap, mergedLogs, storedLogs, incomingLogs, deleted, modern, now) {
  const storedObj = isObject(storedMap) ? storedMap : {};
  const incomingHasMap = isObject(incomingMap);
  const incomingObj = incomingHasMap ? incomingMap : {};
  const activeDays = new Set();
  const storedLatest = new Map();
  const incomingLatest = new Map();
  const storedDeletedDays = new Set();

  for (const r of (Array.isArray(mergedLogs) ? mergedLogs : [])) {
    if (isDrivingShift(r)) activeDays.add(r.isoDate);
  }
  for (const r of (Array.isArray(storedLogs) ? storedLogs : [])) {
    if (!isDrivingShift(r)) continue;
    const id = String(r.id);
    const t = recordTime(r, now);
    if (deleted[id] && t <= Number(deleted[id])) {
      storedDeletedDays.add(r.isoDate);
      continue;
    }
    storedLatest.set(r.isoDate, Math.max(storedLatest.get(r.isoDate) || 0, t));
  }
  for (const r of (Array.isArray(incomingLogs) ? incomingLogs : [])) {
    if (!isDrivingShift(r)) continue;
    const id = String(r.id);
    const t = recordTime(r, now);
    if (deleted[id] && t <= Number(deleted[id])) continue;
    incomingLatest.set(r.isoDate, Math.max(incomingLatest.get(r.isoDate) || 0, t));
  }

  const out = {};
  const allDays = new Set([...Object.keys(storedObj), ...Object.keys(incomingObj)]);
  for (const iso of allDays) {
    if (!activeDays.has(iso)) continue;
    const hasStored = Object.hasOwn(storedObj, iso);
    const hasIncoming = Object.hasOwn(incomingObj, iso);
    const sTs = storedLatest.get(iso) || 0;
    const iTs = incomingLatest.get(iso) || 0;
    const incomingWins = modern && incomingHasMap && (iTs > sTs || (storedDeletedDays.has(iso) && iTs > 0));
    if (incomingWins) {
      if (hasIncoming) out[iso] = incomingObj[iso];
    } else if (hasStored) {
      out[iso] = storedObj[iso];
    } else if (hasIncoming) {
      out[iso] = incomingObj[iso];
    }
  }
  return out;
}

export function mergeSyncPayload(stored, request, now) {
  const { payload, modern, edits } = request;
  const { settingsDeletes: _ignored, ...incoming } = payload;
  const result = fillMissing(stored, incoming);
  // A late device cannot roll back an already shown reminder. Keep one day only.
  const shown = incoming.config?.restShownDay;
  if (typeof shown === 'string' && /^\d{4}-\d\d-\d\d$/.test(shown)
      && shown > (stored.config?.restShownDay || '')) result.config.restShownDay = shown;
  const deleted = { ...stored.deletedIds };
  const restored = { ...stored.restoredIds };
  const storedRecords = new Map();
  for (const [ledger, prefix] of Object.entries(LEDGERS)) {
    for (const record of (Array.isArray(stored[ledger]) ? stored[ledger] : [])) {
      if (isObject(record) && record.id != null) storedRecords.set(prefix + String(record.id), record);
    }
  }
  for (const [id, time] of Object.entries(payload.deletedIds || {})) {
    const previous = storedRecords.get(id);
    if (Number(time) > (Number(restored[id]) || 0) && (!previous || Number(time) >= recordTime(previous, now))) {
      deleted[id] = Math.max(Number(deleted[id]) || 0, Number(time));
    }
  }
  if (modern) {
    for (const [ledger, prefix] of Object.entries(LEDGERS)) {
      for (const record of (payload[ledger] || [])) {
        const key = prefix + String(record.id);
        const restoreTime = Number(payload.restoredIds?.[key]);
        if (restoreTime > (Number(restored[key]) || 0)
          && (!deleted[key] || restoreTime === Number(deleted[key]))
          && recordTime(record, now) > restoreTime) {
          restored[key] = restoreTime;
          delete deleted[key];
        }
      }
    }
  }
  result.deletedIds = deleted;
  if (Object.keys(restored).length > 0) result.restoredIds = restored;
  else delete result.restoredIds;
  for (const [key, prefix] of Object.entries(LEDGERS)) {
    if (stored[key] !== undefined || payload[key] !== undefined) {
      result[key] = mergeRecords(stored[key], payload[key], prefix, deleted, restored, modern, now);
    }
  }
  if (stored.logs !== undefined || payload.logs !== undefined) {
    for (const key of SNAPSHOTS) {
      if (stored[key] !== undefined || payload[key] !== undefined) {
        result[key] = mergeDailySnapshots(stored[key], payload[key], result.logs, stored.logs, payload.logs, deleted, modern, now);
      }
    }
  }

  const links = new Map();
  for (const shift of (Array.isArray(result.logs) ? result.logs : [])) {
    for (const trip of (Array.isArray(shift.tripItems) ? shift.tripItems : [])) {
      if (!validId(trip?.id)) continue;
      const id = String(trip.id);
      if (links.has(id) && String(links.get(id).id) !== String(shift.id)) throw new Error('trip_conflict');
      links.set(id, shift);
    }
  }
  if (Array.isArray(result.liveTrips)) {
    result.liveTrips = result.liveTrips.map((trip) => {
      const id = String(trip.id);
      const shift = links.get(id);
      if (shift && String(trip.closedShiftId) !== String(shift.id)) {
        return { ...trip, closedShiftId: shift.id, updatedAt: Math.max(recordTime(trip, now), recordTime(shift, now)) };
      }
      const deletedShiftAt = Number(deleted[String(trip.closedShiftId)]) || 0;
      return deletedShiftAt > 0
        ? { ...trip, closedShiftId: null, updatedAt: Math.max(recordTime(trip, now), deletedShiftAt) }
        : trip;
    });
  }

  // Legacy snapshots have no settings revision, so only fill previously unset preferences.
  // Patch fields are compared with the canonical row, before any fill from the submitted snapshot.
  const conflicts = [];
  const settingsDeletes = { ...stored.settingsDeletes };
  for (const key of Object.keys(settingsDeletes)) {
    const path = JSON.parse(key);
    if (validPatchPath(path)) writeSlot(result, path, { present: false });
  }
  for (const edit of edits) {
    // AUD-02: fillMissing already merged closed months. A legacy whole-map edit
    // must never replace or delete a previously saved month.
    if (edit.path[0] === 'config' && ['monthlyFixedByMonth', 'pocketEntries', 'restShownDay'].includes(edit.path[1])) continue;
    const key = JSON.stringify(edit.path);
    const current = readSlot(stored, edit.path);
    if (sameValue(current, edit.to) || sameValue(current, edit.from) || (!current.present && !settingsDeletes[key])) {
      writeSlot(result, edit.path, edit.to);
      if (edit.to.present) delete settingsDeletes[key];
      else settingsDeletes[key] = true;
    } else {
      conflicts.push({ path: edit.path, current });
      writeSlot(result, edit.path, current);
    }
  }
  // An older client can edit individual rental fields without knowing about payoff.
  // Only an explicit re-enable clears the marker through the normal revision check.
  if (result.config?.installmentPaidOff === true) {
    result.config = { ...result.config, rentalMode:'monthly', rentalOn:false,
      rentalMonthlyAmt:0, rentalAmt:0, rentalDueDay:0 };
  }
  if (Object.keys(settingsDeletes).length > 0) result.settingsDeletes = settingsDeletes;
  else delete result.settingsDeletes;
  return { payload: result, conflicts, changed: !sameValue(stored, result) };
}
