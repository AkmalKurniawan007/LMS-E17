'use server'

import { createClient } from '@/utils/supabase/server'
import { effectiveEnrollmentTier } from './enrollment-authority.server'
import type { EnrollmentTier } from './access-tier'
import { requireCapability } from './access-tier.server'

type ClassEnrollment = { id: string; user_id: string; batch_id: string; status: 'aktif'; tier: EnrollmentTier | null }
/** Minimal owner-only current class projection. Never exports physical tier/provenance as authority. */
export async function getOwnedClassEnrollments(): Promise<{ data: ClassEnrollment[]; error: null | { message: string } }> {
  try {
    const client = await createClient()
    const auth = await client.auth.getUser()
    const owner = auth?.data?.user?.id
    if (auth?.error !== null || !owner) throw Error('Unauthorized')
    const response = await client.from('enrollments')
      .select('id,user_id,batch_id,status,tier,checkout_order_id,batches!inner(program_id)')
      .eq('user_id',owner).eq('status','aktif')
    if (response.error !== null || !Array.isArray(response.data)) throw Error('Unavailable')
    const result: ClassEnrollment[] = []
    for (const e of response.data) {
      if (e.user_id !== owner || e.status !== 'aktif' || typeof e.id !== 'string' || typeof e.batch_id !== 'string' || !/^[a-f0-9-]{36}$/i.test(e.id) || !/^[a-f0-9-]{36}$/i.test(e.batch_id)) continue
      const batch = Array.isArray(e.batches) ? e.batches[0] : e.batches
      const tier = await effectiveEnrollmentTier(client,e,owner,batch?.program_id,{userId:owner,client})
      result.push({id:e.id,user_id:owner,batch_id:e.batch_id,status:'aktif',tier})
    }
    const final = await client.auth.getUser()
    if (final.error !== null || final.data?.user?.id !== owner) throw Error('Changed owner')
    return {data:result,error:null}
  } catch { return {data:[],error:{message:'Hak kelas belum dapat diverifikasi.'}} }
}

export async function getOwnedClassMaterial(sessionId: string, materialId: string) {
  try {
    if (![sessionId,materialId].every(id=>typeof id==='string' && /^[a-f0-9-]{36}$/i.test(id))) throw Error('Invalid reference')
    const client = await createClient()
    const auth = await client.auth.getUser()
    const owner = auth?.data?.user?.id
    if (auth?.error !== null || !owner) throw Error('Unauthorized')
    const meta = await client.from('sessions').select('id,batch_id').eq('id',sessionId).maybeSingle()
    if (meta.error !== null || meta.data?.id !== sessionId || !meta.data.batch_id) throw Error('Unavailable session')
    await requireCapability(owner,meta.data.batch_id,'live_session')
    const session = await client.from('sessions').select('id,title,session_type').eq('id',sessionId).maybeSingle()
    const material = await client.from('materials').select('id,session_id,title,type,content_url').eq('id',materialId).eq('session_id',sessionId).maybeSingle()
    const final = await client.auth.getUser()
    if (session.error !== null || material.error !== null || material.data?.id !== materialId || material.data.session_id !== sessionId || session.data?.id !== sessionId || final.error !== null || final.data?.user?.id !== owner) throw Error('Unavailable material')
    return {data:{session:{id:session.data.id,title:session.data.title,session_type:session.data.session_type},material:{id:material.data.id,title:material.data.title,type:material.data.type,content_url:material.data.content_url}},error:null}
  } catch { return {data:null,error:{message:'Materi kelas tidak tersedia.'}} }
}

export async function getOwnedClassEnrollment(batchId: string): Promise<{ data: ClassEnrollment | null; error: null | { message: string } }> {
  if (typeof batchId !== 'string' || !/^[a-f0-9-]{36}$/i.test(batchId)) return {data:null,error:{message:'Batch tidak valid.'}}
  const result = await getOwnedClassEnrollments()
  const matches = result.data.filter(e=>e.batch_id===batchId)
  return {data:matches.length===1?matches[0]:null,error:result.error}
}
