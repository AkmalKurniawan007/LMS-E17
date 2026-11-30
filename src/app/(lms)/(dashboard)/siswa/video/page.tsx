'use client'

import * as React from 'react'
import Link from 'next/link'
import { AlertCircle, CalendarClock, CheckCircle2, ChevronDown, ChevronLeft, Clock, Loader2, Lock, PlayCircle, Video } from 'lucide-react'
import { fetchLearnerSyllabusAction, fetchAuthorizedVideoAction } from '@/app/[locale]/(marketing)/kelas/[programId]/actions'
import { fetchOwnedVideoProgramsAction } from './actions'
import { formatAccessDate } from '@/lib/video-access-expiry'
import type { MarketingLearnerSyllabusDTO, OwnedVideoProgramDTO } from '@/lib/marketing-learning.server'

type Lesson = { id: string; title: string; duration: string | null; isLocked: boolean; moduleId?: string | null; type: 'legacy' | 'modular' }
type Group = { key: string; title: string; note: string | null; tone: 'ok' | 'ended' | 'plain'; lessons: Lesson[] }

const accessLabel = (until: string | null) => (until ? `Akses sampai ${formatAccessDate(until)}` : 'Akses selamanya')

function programBadge(p: OwnedVideoProgramDTO): { text: string; tone: 'ok' | 'limited' | 'ended' } {
  if (p.status === 'expired') return { text: p.expiredAt ? `Berakhir ${formatAccessDate(p.expiredAt)}` : 'Akses berakhir', tone: 'ended' }
  if (p.isAdmin) return { text: 'Akses admin', tone: 'ok' }
  if (p.isFullAccess) return { text: accessLabel(p.accessUntil), tone: p.accessUntil ? 'limited' : 'ok' }
  const dated = p.modules.filter(m => !m.expired && m.accessUntil)
  return { text: dated.length ? `${p.modules.filter(m => !m.expired).length} modul • sebagian berbatas waktu` : `${p.modules.filter(m => !m.expired).length} modul • selamanya`, tone: dated.length ? 'limited' : 'ok' }
}

const TONE: Record<string, string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  limited: 'bg-blue-50 text-blue-800 border-blue-200',
  ended: 'bg-red-50 text-red-800 border-red-200',
  plain: 'bg-slate-50 text-slate-700 border-slate-200',
}

function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE[tone] ?? TONE.plain}`}>{children}</span>
}

export default function VideoPortalPage() {
  const [programs, setPrograms] = React.useState<OwnedVideoProgramDTO[] | null>(null)
  const [programId, setProgramId] = React.useState('')
  const [syllabus, setSyllabus] = React.useState<MarketingLearnerSyllabusDTO | null>(null)
  const [selected, setSelected] = React.useState<Lesson | null>(null)
  const [playback, setPlayback] = React.useState<{ programId: string; lessonId: string; url: string } | null>(null)
  const [opened, setOpened] = React.useState<string[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    let cancelled = false
    // Server-owned list: only programs this account actually owns (or owned), with end dates.
    fetchOwnedVideoProgramsAction().then(result => {
      if (cancelled) return
      if (!result.ok) { setError(result.error); setPrograms([]); setLoading(false); return }
      setPrograms(result.data)
      const first = result.data.find(p => p.status === 'active') ?? result.data[0]
      setProgramId(first?.programId || '')
      if (!first) setLoading(false)
    }).catch(() => { if (!cancelled) { setError('Gagal memuat program Anda.'); setPrograms([]); setLoading(false) } })
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    setSyllabus(null)
    setSelected(null)
    setPlayback(null)
    setOpened([])
    if (!programId) return () => { cancelled = true }
    setLoading(true)
    setError('')
    fetchLearnerSyllabusAction(programId).then(result => {
      if (cancelled) return
      setLoading(false)
      if (!result.ok) { setError(result.error); return }
      setSyllabus(result.data)
    }).catch(() => { if (!cancelled) { setLoading(false); setError('Gagal memuat materi.') } })
    return () => { cancelled = true }
  }, [programId])

  React.useEffect(() => {
    let cancelled = false
    setPlayback(null)
    if (!selected || selected.isLocked) return () => { cancelled = true }
    setError('')
    // Entitlement (including expiry) is freshly checked on the server for THIS lesson, never trusted from the catalog.
    fetchAuthorizedVideoAction({ programId, lessonId: selected.id, moduleId: selected.moduleId, type: selected.type })
      .then(result => {
        if (cancelled) return
        if (!result.ok) { setError(result.error); return }
        if (result.data.videoUrl) { setPlayback({ programId, lessonId: selected.id, url: result.data.videoUrl }); setOpened(o => o.includes(selected.id) ? o : [...o, selected.id]) }
        else setError('Video belum tersedia.')
      }).catch(() => { if (!cancelled) setError('Gagal memuat video.') })
    return () => { cancelled = true }
  }, [programId, selected])

  const program = programs?.find(p => p.programId === programId) ?? null
  const groups: Group[] = []
  if (syllabus) {
    // Videos are grouped under the module the Admin linked them to. Playback route is unchanged:
    // module lessons play as 'modular', Kurikulum entries as 'legacy' (server re-authorizes each play).
    const moduleIds = new Set(syllabus.modules.map(m => m.id))
    const linked = (l: { moduleGroup?: { id: string } | null }) => l.moduleGroup && moduleIds.has(l.moduleGroup.id) ? l.moduleGroup.id : null
    for (const m of [...syllabus.modules].sort((x, y) => x.sortOrder - y.sortOrder)) {
      const entries: Array<{ order: number; lesson: Lesson }> = [
        ...m.lessons.map(l => ({ order: l.sortOrder, lesson: { ...l, moduleId: m.id, type: 'modular' as const } })),
        ...syllabus.curriculumItems.filter(c => linked(c) === m.id)
          .map(c => ({ order: c.moduleGroup?.lessonSortOrder ?? c.sortOrder, lesson: { ...c, type: 'legacy' as const } })),
      ].sort((x, y) => x.order - y.order)
      if (!entries.length) continue
      const key = m.id.toLowerCase()
      const endedModule = program?.modules.find(x => x.id.toLowerCase() === key && x.expired)
      const until = syllabus.userAccess.moduleExpiries?.[key]
      const note = endedModule ? `Berakhir ${formatAccessDate(endedModule.expiredAt ?? '')}`
        : !syllabus.userAccess.isFullAccess && m.isOwned ? accessLabel(until ?? null) : null
      groups.push({ key: `m/${m.id}`, title: m.title, note, tone: endedModule ? 'ended' : note ? 'ok' : 'plain', lessons: entries.map(e => e.lesson) })
    }
    const rest = syllabus.curriculumItems.filter(c => !linked(c))
    if (rest.length) groups.push({ key: 'legacy', title: 'Materi lainnya', note: null, tone: 'plain',
      lessons: rest.map(l => ({ ...l, type: 'legacy' as const })) })
  }
  const lessons = groups.flatMap(g => g.lessons)
  const unlocked = lessons.filter(l => !l.isLocked)
  const doneCount = unlocked.filter(l => opened.includes(l.id)).length

  // Identity gating also hides old URLs during the render BEFORE effect cleanup.
  const url = playback?.programId === programId && playback?.lessonId === selected?.id ? playback?.url : null
  let embedUrl = url
  if (url) {
    try {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new Error('URL video tidak aman')
      }
      const videoId = parsed.hostname === 'youtu.be' ? parsed.pathname.slice(1) : /(^|\.)youtube\.com$/.test(parsed.hostname) ? parsed.searchParams.get('v') : null
      if (videoId) embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`
    } catch { embedUrl = null }
  }

  const choose = (id: string) => { setPlayback(null); setSelected(null); setError(''); setProgramId(id) }
  const ended = program?.status === 'expired'

  return <main className="mx-auto w-full max-w-screen-2xl space-y-6 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
    <Link href="/siswa" className="inline-flex items-center gap-1 min-h-11 text-sm font-medium text-slate-600 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 rounded">
      <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Kembali ke Dashboard
    </Link>
    <header className="space-y-1">
      <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Akses Video</h1>
      <p className="text-sm text-slate-600">Video dari program yang sudah Anda beli. Masa akses tiap program tertera di bawah.</p>
    </header>

    {programs === null && <div role="status" aria-busy="true" className="flex items-center gap-2 text-slate-600"><Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden="true" /> Memuat program Anda…</div>}

    {programs && programs.length === 0 && !error && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
      <Video className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
      <p className="font-semibold text-slate-900">Belum ada program dengan akses video</p>
      <p className="text-sm text-slate-600">Video akan muncul di sini setelah pembayaran program Anda terverifikasi.</p>
    </div>}

    {programs && programs.length > 0 && <nav aria-label="Program Anda" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {programs.map(p => {
        const badge = programBadge(p)
        const current = p.programId === programId
        return <button key={p.programId} type="button" aria-current={current ? 'true' : undefined} onClick={() => choose(p.programId)}
          className={`min-h-11 text-left rounded-xl border p-4 shadow-sm transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${current ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
          <span className="block font-bold text-slate-900">{p.name}</span>
          <span className="mt-2 block"><Chip tone={badge.tone}>{badge.tone === 'ended' ? <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> : p.accessUntil || badge.tone === 'limited' ? <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}{badge.text}</Chip></span>
        </button>
      })}
    </nav>}

    {loading && programId && <div role="status" aria-busy="true" className="flex items-center gap-2 text-slate-600"><Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden="true" /> Memuat materi…</div>}
    {error && <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />{error}</p>}
    {ended && <div role="status" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 space-y-1">
      <p className="font-semibold">{program?.expiredAt ? `Masa akses video Anda telah berakhir pada ${formatAccessDate(program.expiredAt)}.` : 'Masa akses video Anda telah berakhir.'}</p>
      <p>Hubungi admin untuk memperpanjang akses. Materi di bawah terkunci.</p>
    </div>}

    {programId && <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)]">
      <section className="min-w-0 space-y-3" aria-label="Pemutar video">
        {embedUrl ? <iframe key={`${programId}/${selected?.id}`} src={embedUrl} title={selected?.title || 'Video'} className="aspect-video w-full rounded-xl bg-black shadow-sm" allowFullScreen />
          : <div className="aspect-video w-full rounded-xl bg-slate-900 text-slate-100 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <PlayCircle className="w-10 h-10 text-slate-400" aria-hidden="true" />
            <span>{ended ? 'Akses berakhir' : 'Pilih materi yang tersedia'}</span>
          </div>}
        {selected && <h2 className="text-lg font-bold text-slate-900 break-words">{selected.title}</h2>}
      </section>
      {/* Wide: column height follows the player row (absolute inner scrolls). Narrow: stacked, capped height. */}
      <section className="min-w-0 lg:relative lg:min-h-80 lg:self-stretch" aria-label="Daftar materi">
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto overscroll-contain lg:absolute lg:inset-0 lg:max-h-none">
          {unlocked.length > 0 && <div className="shrink-0">
            <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Materi dibuka</span><span>{doneCount} dari {unlocked.length}</span></div>
            <div className="mt-1 h-2 rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={unlocked.length} aria-valuenow={doneCount} aria-label="Progres materi dibuka">
              <div className="h-2 rounded-full bg-blue-600 motion-safe:transition-all" style={{ width: `${Math.round((doneCount / unlocked.length) * 100)}%` }} />
            </div>
          </div>}
          {groups.map(g => <details key={g.key} open className="group shrink-0 rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 motion-safe:transition-transform group-open:rotate-0 -rotate-90" aria-hidden="true" />
                <span className="break-words">{g.title}</span>
                <span className="text-xs font-medium text-slate-500">({g.lessons.length} video)</span>
              </span>
              {g.note && <Chip tone={g.tone === 'ended' ? 'ended' : 'limited'}><Clock className="w-3.5 h-3.5" aria-hidden="true" />{g.note}</Chip>}
            </summary>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {g.lessons.map((l, i) => <li key={`${l.type}/${l.id}`}>
                <button type="button" disabled={l.isLocked} aria-current={selected?.id === l.id ? 'true' : undefined} onClick={() => { setPlayback(null); setSelected(l) }}
                  className={`flex w-full min-h-11 items-center gap-3 px-4 py-3 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 ${l.isLocked ? 'cursor-not-allowed bg-slate-50 text-slate-500' : 'hover:bg-slate-50 text-slate-900'} ${selected?.id === l.id ? 'bg-blue-50 font-semibold' : ''}`}>
                  {l.isLocked ? <Lock className="w-4 h-4 shrink-0" aria-hidden="true" /> : opened.includes(l.id) ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" /> : <PlayCircle className="w-4 h-4 shrink-0 text-blue-600" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 break-words">{i + 1}. {l.title}{l.isLocked && <span className="sr-only"> (terkunci)</span>}</span>
                  {l.duration && <span className="shrink-0 text-xs text-slate-500">{l.duration}</span>}
                </button>
              </li>)}
            </ul>
          </details>)}
          {!loading && !lessons.length && programId && <p className="text-sm text-slate-600">Belum ada materi yang tersedia.</p>}
        </div>
      </section>
    </div>}
  </main>
}
