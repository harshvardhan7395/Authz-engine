// ABAC gates layered on top of ReBac relations. A relation tuple is a durable
// historical fact ("Schmidt was enrolled in this cohort"); these attributes
// decide whether that fact still grants *live* access right now.

export interface EnrollmentWindow {
  readonly startDate: Date
  readonly endDate: Date
}

export const isWithinWindow = (window: EnrollmentWindow, now: Date): boolean =>
  now >= window.startDate && now <= window.endDate

export type UserStatus = "active" | "suspended"

export const isActive = (status: UserStatus): boolean => status === "active"
