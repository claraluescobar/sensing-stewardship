/** Approximate seasonal alignment from the supplied Yahuarcaca community calendar.
 * Its illustrated water cycle is not a dated hydrological measurement.
 * The guided loop begins in November and closes the following October so
 * rising water leads into the high-water months of January–April.
 */
export const calendarMonths = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
export const phaseStarts = [0, 2 / 12, 7 / 12, 9 / 12] as const;
/** Free exploration opens in May, while the flood pulse is still high. */
export const exploreStartProgress = 6 / 12;

export function monthAt(progress: number) {
  return (10 + Math.min(11, Math.floor(Math.max(0, Math.min(progress, 1)) * 12))) % 12;
}

export function phaseAt(progress: number) {
  const p = Math.max(0, Math.min(progress, 1));
  return p < phaseStarts[1] ? 0 : p < phaseStarts[2] ? 1 : p < phaseStarts[3] ? 2 : 3;
}
