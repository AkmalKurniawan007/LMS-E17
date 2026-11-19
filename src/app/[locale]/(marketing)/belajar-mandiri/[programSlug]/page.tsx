import { notFound } from "next/navigation"
import { createClient } from "@/utils/supabase/server"
import MarketingHeader from "@/components/marketing/MarketingHeader"
import FooterSection from "@/components/marketing/sections/FooterSection"
import { ModularLandingClient } from "@/components/marketing/modular/ModularLandingClient"
import { getMarketingSession } from "@/utils/marketing-auth"
import { isValidUuid } from "@/lib/module-commerce"
import { getPublicModuleCatalog } from "@/lib/module-commerce.server"
import { programs as defaultPrograms } from "@/components/marketing/data/marketing-data"
import type { SafePublicModuleDTO } from "@/lib/module-commerce"

interface ResolvedProgram {
  id: string
  slug: string
  name: string
  short_name?: string | null
  description: string
  is_active: boolean
  price?: number
  original_price?: number
}

interface BelajarMandiriPageProps {
  params: Promise<{
    locale: string
    programSlug: string
  }>
}

export async function generateMetadata({ params }: BelajarMandiriPageProps) {
  const { programSlug } = await params
  const supabase = await createClient()

  let programName = ""
  let programDescription = ""

  let { data } = await supabase
    .from("marketing_programs")
    .select("name, description")
    .eq("slug", programSlug)
    .maybeSingle()

  if (!data && isValidUuid(programSlug)) {
    const { data: idData } = await supabase
      .from("marketing_programs")
      .select("name, description")
      .eq("id", programSlug)
      .maybeSingle()
    data = idData
  }

  if (data) {
    programName = data.name
    programDescription = data.description
  } else {
    const fallback = defaultPrograms.find(
      (p) => p.id === programSlug
    )
    if (fallback) {
      programName = fallback.name
      programDescription = fallback.description
    }
  }

  if (!programName) {
    return { title: "Program Tidak Ditemukan | LMS E17" }
  }

  return {
    title: `${programName} - Belajar Mandiri (Self Paced) | LMS E17`,
    description:
      programDescription ||
      `Pilih modul materi ${programName} sesuai kebutuhan belajar mandiri Anda.`,
  }
}

export default async function BelajarMandiriLandingPage({ params }: BelajarMandiriPageProps) {
  const { programSlug } = await params
  const supabase = await createClient()
  const session = await getMarketingSession()

  // 1. Fetch Program Data: by slug first, fallback to id only if valid UUID
  let program: ResolvedProgram | null = null

  const { data: slugData } = await supabase
    .from("marketing_programs")
    .select("id, slug, name, short_name, description, is_active")
    .eq("slug", programSlug)
    .maybeSingle()

  program = slugData as ResolvedProgram | null

  if (!program && isValidUuid(programSlug)) {
    const { data: idData } = await supabase
      .from("marketing_programs")
      .select("id, slug, name, short_name, description, is_active")
      .eq("id", programSlug)
      .maybeSingle()
    program = idData as ResolvedProgram | null
  }

  // Fallback to static default programs if DB does not have it (e.g. legacy/development)
  if (!program) {
    const defaultProg = defaultPrograms.find(
      (p) => p.id === programSlug
    )
    if (defaultProg) {
      program = {
        id: defaultProg.id,
        slug: defaultProg.id,
        name: defaultProg.name,
        short_name: defaultProg.shortName,
        description: defaultProg.description,
        is_active: true,
        price: defaultProg.price,
        original_price: defaultProg.originalPrice,
      }
    }
  }

  if (!program || program.is_active === false) {
    notFound()
  }

  // 2. Fetch public module catalog for authoritative pricing and syllabus
  let modules: SafePublicModuleDTO[] = []
  let catalogError: string | null = null
  if (isValidUuid(program.id)) {
    const catalogRes = await getPublicModuleCatalog(program.id)
    if (catalogRes.ok && Array.isArray(catalogRes.data)) {
      modules = catalogRes.data
    } else if (!catalogRes.ok) {
      catalogError = catalogRes.error || "Gagal memuat katalog modul publik"
    }
  }

  // 3. Check user owned module grants if authenticated
  let ownedModuleIds: string[] = []
  if (session.isLoggedIn && session.userId && isValidUuid(program.id)) {
    try {
      const { data: grants } = await supabase
        .from("module_access_grants")
        .select("module_id")
        .eq("user_id", session.userId)
        .eq("program_id", program.id)
        .eq("is_active", true)

      if (grants && Array.isArray(grants)) {
        ownedModuleIds = grants.map((g: { module_id: string }) => g.module_id)
      }
    } catch {
      // Non-blocking if table not accessible
    }
  }

  return (
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)] font-sans relative">
      <MarketingHeader
        isLoggedIn={session.isLoggedIn}
        purchasedProgramId={session.purchasedProgramId}
        userRole={session.role}
        hasLmsAccess={session.hasLmsAccess}
      />

      <ModularLandingClient
        program={{
          id: program.id,
          slug: program.slug || program.id,
          name: program.name,
          short_name: program.short_name,
          description: program.description,
          price: program.price,
          original_price: program.original_price,
        }}
        modules={modules}
        userOwnedModuleIds={ownedModuleIds}
        catalogError={catalogError}
      />

      <FooterSection />
    </div>
  )
}
