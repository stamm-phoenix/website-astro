/**
 * Svelte attachment for a block that fills the window down to its lower edge: writes the distance
 * from the top of the page to the block into `--oben`, so CSS can take the rest
 * (`calc(100dvh - var(--oben))`). Follows changes above the block, e.g. a notice that appears.
 */
export function platzNachUnten(node: HTMLElement): () => void {
  let zuletzt = -1;
  const messen = (): void => {
    const oben = Math.round(node.getBoundingClientRect().top + window.scrollY);
    if (oben === zuletzt) return;
    zuletzt = oben;
    node.style.setProperty('--oben', `${oben}px`);
  };
  messen();
  // Whatever grows or shrinks above the block also changes the height of the page
  // In the next frame, because the new height changes the page the observer is watching
  let frame = 0;
  const beobachter = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(messen);
  });
  beobachter.observe(document.body);
  return () => {
    cancelAnimationFrame(frame);
    beobachter.disconnect();
  };
}
