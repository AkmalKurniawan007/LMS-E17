"use client"

import * as React from "react"
import { MapPin } from "lucide-react"
import { createClient } from "@/utils/supabase/client"
import { describeSessionLocation, isValidMapsUrl, OFFICE_SELECT, type Office, type SessionLocation as Loc } from "@/lib/session-location"

// Office data is fetched with only the three office keys: settings.data also holds secrets.
export function SessionLocation({ session }: { session: Loc }) {
  const [office, setOffice] = React.useState<Office | null>(null)
  const needsOffice = session.session_type === 'offline' && session.location_type === 'kantor'
  React.useEffect(() => {
    if (!needsOffice) return
    createClient().from('global_settings').select(OFFICE_SELECT).eq('id', 1).maybeSingle().then(({ data }) => setOffice(data as Office | null))
  }, [needsOffice])
  const loc = describeSessionLocation(session, office)
  if (!loc) return null
  return (
    <div className="flex flex-wrap items-start gap-2 text-sm text-slate-700">
      <MapPin className="h-4 w-4 mt-0.5 shrink-0" />
      <div>
        <p className="font-medium">{loc.label}</p>
        {loc.address && <p className="text-xs text-slate-500">{loc.address}</p>}
      </div>
      {loc.mapsUrl && (
        <a href={loc.mapsUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-blue-600 hover:underline">Buka Maps</a>
      )}
    </div>
  )
}

type LocForm = { location_type?: string; location_name?: string; location_maps_url?: string }

// Admin inputs for an offline session. Validation lives in buildLocationPayload.
export function SessionLocationFields<T extends LocForm>({ form, onChange }: { form: T; onChange: (next: T) => void }) {
  const t = form.location_type || ''
  const url = form.location_maps_url || ''
  return (
    <div className="space-y-2 text-sm">
      <div className="flex gap-4">
        {[['kantor', 'Di Kantor'], ['luar', 'Di Luar Kantor']].map(([v, l]) => (
          <label key={v} className="flex items-center gap-1.5">
            <input type="radio" name="location_type" checked={t === v} onChange={() => onChange({ ...form, location_type: v })} /> {l}
          </label>
        ))}
      </div>
      {t === 'luar' && (
        <>
          <input required maxLength={200} placeholder="Nama Tempat" value={form.location_name || ''} onChange={e => onChange({ ...form, location_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm" />
          <input required type="url" placeholder="Link Google Maps (https://maps.app.goo.gl/...)" value={url} onChange={e => onChange({ ...form, location_maps_url: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm" />
          {url && !isValidMapsUrl(url.trim()) && <p className="text-xs text-red-600">Link harus https dari Google Maps.</p>}
        </>
      )}
    </div>
  )
}
