/**
 * «فرسان الفجر» — the mosque's dawn-prayer initiative.
 *
 * Every student who attends صلاة الفجر in the mosque earns a fixed reward,
 * once per calendar day, credited to the ACTIVE course's balance. The
 * initiative is independent of the halaqa schedule: any day of the week
 * counts, and it never touches the attendance table or its statistics.
 */
export const FAJR_RULES = {
  /** Points per attended Fajr. */
  points: 5,
  /** points_log.source_type — how a Fajr row is recognised. */
  sourceType: 'FAJR',
  /** What the student and parents read in the points history. */
  description: 'حضور صلاة الفجر — فرسان الفجر',
  /** The label shown beside the entry in the points history. */
  displayLabel: 'فرسان الفجر',
} as const;
