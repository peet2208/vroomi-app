import { isObject, mergeSyncPayload, readSyncInput } from '../src/sync-merge.js';

export const backendOnly = process.argv.includes('--backend-only');

// Execute the whole Worker with real merge logic and only the platform mocks
// supplied by each historical Trust suite.
export function evaluateWorker(source, fixture, expose) {
  const bindingNames = ['isObject', 'mergeSyncPayload', 'readSyncInput'];
  const entry = source
    .replace("import { isObject, mergeSyncPayload, readSyncInput } from './sync-merge.js';", '')
    .replace('export function mapProductToKey', 'function mapProductToKey')
    .replace('export default {', 'const router = {');
  return new Function(...bindingNames, ...Object.keys(fixture), entry + '\n' + expose)(
    isObject, mergeSyncPayload, readSyncInput, ...Object.values(fixture)
  );
}
