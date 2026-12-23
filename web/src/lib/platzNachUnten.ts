/**
 * Svelte attachment for a block that fills the window down to its lower edge: writes the distance
 * from the top of the page to the block into `--oben`, so CSS can take the rest
 * (`calc(100dvh - var(--oben))`). While its content still needs more than that, the block carries
 * `data-zu-hoch`. Follows changes above and in the block, e.g. a notice that appears.
 */
export function platzNachUnten(node: HTMLElement): () => void {
  const messen = (): void => {
    const oben = Math.round(node.getBoundingClientRect().top + window.scrollY);
    node.style.setProperty('--oben', `${oben}px`);
    // Read after `--oben` is set, so it is the height that results from it
    const unten = node.getBoundingClientRect().bottom + window.scrollY;
    node.toggleAttribute('data-zu-hoch', unten > window.innerHeight);
  };
  messen();
  // In the next frame, because the new height changes the page the observer is watching
  let frame = 0;
  const spaeter = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(messen);
  };
  // Whatever grows or shrinks above the block also changes the height of the page
  const beobachter = new ResizeObserver(spaeter);
  beobachter.observe(document.body);
  beobachter.observe(node);
  window.addEventListener('resize', spaeter);
  return () => {
    cancelAnimationFrame(frame);
    beobachter.disconnect();
    window.removeEventListener('resize', spaeter);
  };
}
