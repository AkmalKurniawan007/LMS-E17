'use client'

import * as React from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import { fetchLearnerSyllabusAction, fetchAuthorizedVideoAction } from '@/app/[locale]/(marketing)/kelas/[programId]/actions'
import type { MarketingLearnerSyllabusDTO } from '@/lib/marketing-learning.server'

type Lesson = { id: string; title: string; duration: string | null; isLocked: boolean; moduleId?: string | null; type: 'legacy' | 'modular' }

export default function VideoPortalPage() {
  const [programs, setPrograms] = React.useState<Array<{id: string; name: string}>>([])
  const [programId, setProgramId] = React.useState('')
  const [syllabus, setSyllabus] = React.useState<MarketingLearnerSyllabusDTO | null>(null)
  const [selected, setSelected] = React.useState<Lesson | null>(null)
  const [playback, setPlayback] = React.useState<{ programId: string; lessonId: string; url: string } | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    let cancelled = false
    // Canonical database IDs only, never CMS/static paid video links.
    createClient().from('marketing_programs').select('id, name').eq('is_active', true).order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) { setError('Gagal memuat katalog.'); setLoading(false); return }
        setPrograms(data || [])
        setProgramId(data?.[0]?.id || '')
        if (!data?.length) setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    setSyllabus(null)
    setSelected(null)
    setPlayback(null)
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
    // Entitlement is freshly checked for THIS lesson, never trusted from the catalog.
    fetchAuthorizedVideoAction({ programId, lessonId: selected.id, moduleId: selected.moduleId, type: selected.type })
      .then(result => {
        if (cancelled) return
        if (!result.ok) { setError(result.error); return }
        if (result.data.videoUrl) setPlayback({ programId, lessonId: selected.id, url: result.data.videoUrl })
        else setError('Video belum tersedia.')
      }).catch(() => { if (!cancelled) setError('Gagal memuat video.') })
    return () => { cancelled = true }
  }, [programId, selected])

  const lessons: Lesson[] = syllabus ? [
    ...syllabus.modules.flatMap(m => m.lessons.map(l => ({ ...l, moduleId: m.id, type: 'modular' as const }))),
    ...syllabus.curriculumItems.map(l => ({ ...l, type: 'legacy' as const })),
  ] : []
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
  return <main className="max-w-6xl mx-auto p-6 space-y-6">
    <Link href="/siswa" className="text-sm text-slate-500">← Kembali ke Dashboard</Link>
    <h1 className="text-2xl font-bold">Video Pembelajaran</h1>
    <label className="block">Program
      <select className="block border rounded p-2 mt-2" value={programId} onChange={e => { setPlayback(null); setSelected(null); setProgramId(e.target.value) }}>
        {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
    {loading && <p>Memuat materi…</p>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    <div className="grid lg:grid-cols-3 gap-6">
      <section className="lg:col-span-2">
        {embedUrl ? <iframe key={`${programId}/${selected?.id}`} src={embedUrl} title={selected?.title || 'Video'} className="w-full aspect-video rounded-xl bg-black" allowFullScreen /> : <div className="aspect-video rounded-xl bg-slate-900 text-white flex items-center justify-center">Pilih materi yang tersedia</div>}
      </section>
      <section className="space-y-2" aria-label="Daftar materi">
        {lessons.map(l => <button key={`${l.type}/${l.id}`} disabled={l.isLocked} onClick={() => { setPlayback(null); setSelected(l) }} className={`block w-full text-left p-3 border rounded-lg ${l.isLocked ? 'opacity-50' : ''}`}>
          {l.isLocked ? '🔒 ' : '▶ '}{l.title} <span className="text-xs text-slate-500">{l.duration}</span>
        </button>)}
        {!loading && !lessons.length && <p>Belum ada materi yang tersedia.</p>}
      </section>
    </div>
  </main>
}
