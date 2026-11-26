// Filter langganan Supabase Realtime untuk tabel public.messages.
// Hanya ruang yang sudah lolos pemeriksaan akses di server (daftar dari getChatRooms) yang didengarkan,
// jadi klien tidak lagi berlangganan seluruh tabel. RLS messages_select tetap menjadi penjaga utama.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Batas nilai filter `in` Supabase Realtime. */
export const MAX_REALTIME_ROOMS = 100

/** Id ruang yang sah, tanpa duplikat, ruang aktif didahulukan, paling banyak MAX_REALTIME_ROOMS. */
export function realtimeRoomIds(roomIds: readonly unknown[], activeRoomId?: string | null): string[] {
  const allowed = Array.from(new Set(
    roomIds.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map(id => id.toLowerCase()),
  ))
  const active = typeof activeRoomId === 'string' ? activeRoomId.toLowerCase() : null
  // Ruang aktif hanya didahulukan bila memang ada di daftar ruang yang diizinkan.
  const ordered = active && allowed.includes(active) ? [active, ...allowed.filter(id => id !== active)] : allowed
  return ordered.slice(0, MAX_REALTIME_ROOMS)
}

/** Nilai `filter` postgres_changes untuk kolom room_id, atau null bila tidak ada ruang yang boleh didengar. */
export function messagesRoomFilter(roomIds: readonly string[]): string | null {
  if (roomIds.length === 0) return null
  if (roomIds.length === 1) return `room_id=eq.${roomIds[0]}`
  return `room_id=in.(${roomIds.join(',')})`
}
