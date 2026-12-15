const VALIDATION_ATTEMPT = 'form-feedback-attempt';

/** Calls `onattempt` whenever the form is submitted or validated, e.g. to show errors again. */
export function onFormAttempt(form: HTMLFormElement, onattempt: () => void): () => void {
  form.addEventListener('submit', onattempt);
  form.addEventListener(VALIDATION_ATTEMPT, onattempt);
  return () => {
    form.removeEventListener('submit', onattempt);
    form.removeEventListener(VALIDATION_ATTEMPT, onattempt);
  };
}

/** Starts feedback for a validating action that does not submit the form itself. */
export function beginFormFeedback(form: HTMLFormElement): void {
  form.dispatchEvent(new Event(VALIDATION_ATTEMPT));
}

/** Announces invalid fields after an attempted save and focuses the first correction. */
export function observeFormFeedback(
  form: HTMLFormElement,
  announce: (count: number) => void
): () => void {
  let attempted = false;
  let awaitingErrors = false;
  let frame = 0;
  let lastCount = 0;

  function update(): void {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!attempted || !form.isConnected) return;
      const fields = [
        ...form.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-form-error="true"]'),
      ].filter((field) => !field.closest('[inert], [hidden]') && field.getClientRects().length > 0);
      // Several choices can share one correction, e.g. selecting at least one scout group.
      const count = new Set(
        fields.map((field) => field.closest('[data-form-error-group]') ?? field)
      ).size;
      if (count !== lastCount || awaitingErrors) announce(count);
      lastCount = count;
      if (awaitingErrors && fields.length > 0) {
        awaitingErrors = false;
        fields[0].focus({ preventScroll: true });
        fields[0].scrollIntoView({ block: 'nearest' });
      }
    });
  }
  function submitted(): void {
    attempted = true;
    awaitingErrors = true;
    announce(0);
    update();
  }
  const observer = new MutationObserver(update);
  observer.observe(form, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-invalid', 'data-form-error', 'inert'],
  });
  const stopListening = onFormAttempt(form, submitted);
  return () => {
    stopListening();
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
