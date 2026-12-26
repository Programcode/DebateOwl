/**
 * Moves focus to a landmark that is focusable only for this jump, so a later click
 * elsewhere in it still leaves focus on body.
 */
export function focusLandmark(target: HTMLElement) {
  if (!target.hasAttribute('tabindex')) {
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
  }
  target.focus({ preventScroll: true });
}
