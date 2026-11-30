import type { PackageFilter } from '@/components/ui/mentoring-package-filter'

type Filterable = { student: string; studentEmail: string; task: string; batch: string; package: string; status: 'pending' | 'graded' }

/** Counts use the package + search filters; only the status tab narrows the list further. */
export function filterMentorSubmissions<T extends Filterable>(
  items: T[],
  f: { query: string; packageFilter: PackageFilter; status: 'all' | 'pending' | 'graded' },
) {
  const q = f.query.toLowerCase()
  const base = items.filter(s =>
    (f.packageFilter === 'all' || s.package === f.packageFilter) &&
    (s.student.toLowerCase().includes(q) || s.studentEmail.toLowerCase().includes(q) ||
      s.task.toLowerCase().includes(q) || s.batch.toLowerCase().includes(q)))
  return {
    items: f.status === 'all' ? base : base.filter(s => s.status === f.status),
    counts: {
      pending: base.filter(s => s.status === 'pending').length,
      graded: base.filter(s => s.status === 'graded').length,
      all: base.length,
    },
  }
}
