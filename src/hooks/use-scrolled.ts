import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true });
  return () => window.removeEventListener('scroll', onChange);
}

/** Whether the page has scrolled, for a header whose edge appears once content passes under it. */
export function useScrolled() {
  return useSyncExternalStore(subscribe, () => window.scrollY > 0, () => false);
}
