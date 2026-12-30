/**
 * Keeps answers in the order of their requests: one that was sent before the request already shown
 * is out of date, however late it arrives. For pages where several checks can run at once.
 */
export class NeuesteAntwort {
  private gesendet = 0;
  private gezeigt = 0;

  /** Call when sending; the result says once whether the answer may still be shown. */
  sende(): () => boolean {
    const nummer = ++this.gesendet;
    return () => {
      if (nummer < this.gezeigt) return false;
      this.gezeigt = nummer;
      return true;
    };
  }
}
