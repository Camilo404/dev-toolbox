// TODO: promote to shared — small a11y helpers for the converter/text tools
// (segmented groups, labelled fields, live regions). Kept local to OLA B2 so
// shared/* stays untouched; other waves can adopt it once reviewed.
import { useId } from 'react';

export function segmentedGroupProps(label: string): { role: 'group'; 'aria-label': string } {
  return { role: 'group', 'aria-label': label };
}

export function segmentedButtonProps(active: boolean): { 'aria-pressed': boolean } {
  return { 'aria-pressed': active };
}

export function liveRegionProps(): { role: 'status'; 'aria-live': 'polite' } {
  return { role: 'status', 'aria-live': 'polite' };
}

export function useFieldId(prefix: string): string {
  const raw = useId();
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}
