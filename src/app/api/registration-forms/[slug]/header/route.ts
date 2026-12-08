import { readRegistrationHeader } from '@/lib/registration-public.server'

export const dynamic = 'force-dynamic'

const safeHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const header = await readRegistrationHeader(slug)
    if (header) return new Response(new Uint8Array(header.bytes), {
      headers: { ...safeHeaders, 'Cache-Control': 'public, max-age=60, s-maxage=60', 'Content-Type': header.mime },
    })
  } catch {
    // Do not disclose private Storage errors or paths.
  }
  return new Response(null, { status: 404, headers: safeHeaders })
}
