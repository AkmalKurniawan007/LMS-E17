export default function Loading() {
  return (
    <div role="status" className="space-y-6 max-w-7xl mx-auto motion-safe:animate-pulse">
      <span className="sr-only">Memuat…</span>
      <div className="h-8 w-64 rounded-lg bg-slate-200" />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-32 rounded-xl border border-slate-100 bg-slate-100" />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-slate-100 bg-slate-100" />
    </div>
  )
}
