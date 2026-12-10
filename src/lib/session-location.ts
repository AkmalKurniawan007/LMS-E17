// Mirrors the CHECK on public.sessions.location_maps_url, plus no whitespace (stricter, safe in href).
const MAPS_URL = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.com|(www\.)?google\.com\/maps)(\/|\?|$)/

export function isValidMapsUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= 2048 && !/\s/.test(url) && MAPS_URL.test(url)
}

export type Office = { officeName?: string | null; officeAddress?: string | null; officeMapsUrl?: string | null }
export type SessionLocation = { session_type?: string | null; location_type?: string | null; location_name?: string | null; location_maps_url?: string | null }

export const OFFICE_SELECT = 'data->officeName, data->officeAddress, data->officeMapsUrl'

export function describeSessionLocation(s: SessionLocation, office?: Office | null): { label: string; address?: string; mapsUrl?: string } | null {
  if (s.session_type !== 'offline') return null
  const pick = (name?: string | null, url?: string | null, address?: string | null) =>
    ({ label: name!, ...(address ? { address } : {}), ...(isValidMapsUrl(url) ? { mapsUrl: url } : {}) })
  if (s.location_type === 'luar' && s.location_name) return pick(s.location_name, s.location_maps_url)
  if (s.location_type === 'kantor' && office?.officeName) return pick(office.officeName, office.officeMapsUrl, office.officeAddress)
  return { label: 'Lokasi menyusul' }
}

// Admin form → DB columns. Online / non-offline clears all three.
export function buildLocationPayload(sessionType: string, f: { location_type?: string; location_name?: string; location_maps_url?: string }):
  { ok: true; payload: { location_type: string | null; location_name: string | null; location_maps_url: string | null } } | { ok: false; error: string } {
  const none = { location_type: null, location_name: null, location_maps_url: null }
  if (sessionType !== 'offline') return { ok: true, payload: none }
  if (f.location_type === 'kantor') return { ok: true, payload: { ...none, location_type: 'kantor' } }
  if (f.location_type !== 'luar') return { ok: true, payload: none }
  const name = (f.location_name ?? '').trim()
  const url = (f.location_maps_url ?? '').trim()
  if (!name || name.length > 200) return { ok: false, error: 'Nama tempat wajib diisi (maks. 200 karakter).' }
  if (!isValidMapsUrl(url)) return { ok: false, error: 'Link Google Maps tidak valid (harus https dari Google Maps).' }
  return { ok: true, payload: { location_type: 'luar', location_name: name, location_maps_url: url } }
}
