import { scrollBehavior } from './motion';

/**
 * Svelte action for the message that replaces a long form after it was sent: the page gets
 * shorter, so the message takes the focus and scrolls into view instead of leaving the reader at
 * the footer. Put `tabindex="-1"` on the node.
 */
export function showResult(node: HTMLElement): void {
  node.focus({ preventScroll: true });
  node.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
}
