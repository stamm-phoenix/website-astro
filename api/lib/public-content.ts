let listener: (() => void) | undefined;

/** Lets the server drop its rendered public pages when their content changes. */
export function onPublicContentChange(callback: () => void): void {
  listener = callback;
}

/** Called after a change in a Pflege form that appears on the public pages. */
export function publicContentChanged(): void {
  listener?.();
}
