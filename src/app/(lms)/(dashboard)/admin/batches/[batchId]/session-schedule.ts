// scheduled_at is a UTC calendar-date token. Start/end are separate wall-clock times.
export function sessionDateToken(scheduledAt: string | null): string {
  const date = scheduledAt ? new Date(scheduledAt) : null
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ""
}

export function sessionDateToStorage(day: string): string | null {
  return day ? `${day}T00:00:00.000Z` : null
}

export function formatSessionDate(scheduledAt: string | null, options: Intl.DateTimeFormatOptions): string {
  const day = sessionDateToken(scheduledAt)
  return day ? new Date(`${day}T00:00:00.000Z`).toLocaleDateString("id-ID", { ...options, timeZone: "UTC" }) : ""
}

export function adminMeetingLinkUpdate(previous: string | null | undefined, input: string) {
  if ((previous ?? "") === input) return {}
  const link = input.trim() || null
  if (previous === link) return {}
  return { meeting_link: link, meeting_link_status: link ? "approved" : "pending", meeting_link_provider: "admin" }
}
