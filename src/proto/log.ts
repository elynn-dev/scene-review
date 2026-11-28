// ?debug: every transition the prototype starts, with its Figma timing ({ t: ms, what, ... }) in window.__flowLog
export const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
export function log(what: string, data: Record<string, unknown>) {
  if (!DEBUG) return;
  const w = window as unknown as { __flowLog?: unknown[] };
  (w.__flowLog ||= []).push({ t: Math.round(performance.now() - t0), what, ...data });
}
