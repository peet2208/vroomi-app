import { isObject, mergeSyncPayload, readSyncInput } from '../src/sync-merge.js';
import {
  AI_SCAN_DEFAULT_RATE_LIMIT,
  AI_SCAN_MAX_BODY_BYTES,
  AI_SCAN_MAX_IMAGES,
  acquireUserConcurrency,
  checkAiRateLimits,
  isAiScanEnabled,
  isPlusEntitled,
  processAiScanRequest,
  releaseUserConcurrency
} from '../src/ai-scan.js';

export const backendOnly = process.argv.includes('--backend-only');

// Execute the whole Worker with real merge & AI scan logic and only the platform mocks
// supplied by each historical Trust suite.
export function evaluateWorker(source, fixture, expose) {
  const bindings = {
    isObject,
    mergeSyncPayload,
    readSyncInput,
    AI_SCAN_DEFAULT_RATE_LIMIT,
    AI_SCAN_MAX_BODY_BYTES,
    AI_SCAN_MAX_IMAGES,
    acquireUserConcurrency,
    checkAiRateLimits,
    isAiScanEnabled,
    isPlusEntitled,
    processAiScanRequest,
    releaseUserConcurrency
  };
  const entry = source
    .replace("import { isObject, mergeSyncPayload, readSyncInput } from './sync-merge.js';", '')
    .replace(/import\s*\{[\s\S]*?\}\s*from\s*'\.\/ai-scan\.js';/, '')
    .replace('export function mapProductToKey', 'function mapProductToKey')
    .replace('export default {', 'const router = {');
  return new Function(...Object.keys(bindings), ...Object.keys(fixture), entry + '\n' + expose)(
    ...Object.values(bindings), ...Object.values(fixture)
  );
}
