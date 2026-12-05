/** Who locked a visit day of the Nikolausdienst and when; shared with the web, so no imports. */
export interface DayLock {
  /** First name of the person who locked the day. */
  by: string;
  /** When it was locked (ISO). */
  at: string;
}
