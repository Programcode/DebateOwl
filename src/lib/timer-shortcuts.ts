const INTERACTIVE_SELECTOR = [
  'select',
  'input',
  'textarea',
  '[role="menu"]',
  '[role="menuitem"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="dialog"]',
  '[role="combobox"]',
].join(', ');

/**
 * Timer keys are on the window. They must stay out of controls that already use
 * them: Space on a focused button, and every key in a field or an open menu.
 */
export function timerShortcutBlocked(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (event.code === 'Space' && target.closest('button, a, summary')) return true;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}
