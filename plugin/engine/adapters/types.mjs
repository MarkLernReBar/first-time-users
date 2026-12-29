// Canonical SurfaceAdapter boundary contract and domain enums.

export const SURFACES = [
  'web',
  'cli_tui',
  'mobile_ios',
  'mobile_android',
  'desktop_linux',
  'desktop_macos',
  'desktop_windows',
];

export const LIFECYCLE_STAGES = [
  'cold_stranger',
  'returning_user',
  'logged_in_operator',
  'power_user',
];

export const MUTATION_POLICIES = [
  'sandbox_full',
  'tenant_jailed',
  'read_only',
];

const REQUIRED_METHODS = [
  'open',
  'snapshotState',
  'restoreState',
  'startCapture',
  'stopCapture',
  'screenshot',
  'act',
  'inspectGuard',
  'telemetry',
  'close',
];

export function assertAdapterContract(adapter) {
  if (!adapter || typeof adapter !== 'object') {
    throw new Error('SurfaceAdapter must be an object.');
  }
  if (!SURFACES.includes(adapter.surface)) {
    throw new Error(`Unsupported adapter surface "${adapter.surface}". Expected one of: ${SURFACES.join(', ')}`);
  }
  for (const method of REQUIRED_METHODS) {
    if (typeof adapter[method] !== 'function') {
      throw new Error(`SurfaceAdapter "${adapter.surface}" is missing required method "${method}()".`);
    }
  }
  return adapter;
}
