import { redirect, notFound } from "next/navigation"
import { createClient } from "@/utils/supabase/server"
import { getMarketingLearnerSyllabus } from "@/lib/marketing-learning.server"
import ClientPage from "./ClientPage"

interface PageProps {
  params: Promise<{
    locale: string
    programId: string
  }>
}

export default async function ClassVideoPlayerPage({ params }: PageProps) {
  const { locale, programId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Anonymous user: redirect to localized login with next parameter
  if (!user) {
    redirect(`/${locale}/pembeli/login?next=/kelas/${programId}`)
  }

  // Authoritatively inspect access and fetch safe syllabus DTO (strictly NO video_url in DTO)
  const syllabusRes = await getMarketingLearnerSyllabus(programId, { id: user.id })

  if (!syllabusRes.ok) {
    if (syllabusRes.status === 404) {
      notFound()
    }
    if (syllabusRes.status === 401) {
      redirect(`/${locale}/pembeli/login?next=/kelas/${programId}`)
    }
    // Unauthorized or forbidden -> redirect to Kelas Saya
    redirect(`/${locale}/pembeli/kelas-saya`)
  }

  const syllabus = syllabusRes.data

  // If user does not have access and is not an admin, deny access
  if (!syllabus.userAccess.hasAccess && syllabus.userAccess.role !== 'admin') {
    redirect(`/${locale}/pembeli/kelas-saya`)
  }

  return <ClientPage syllabus={syllabus} locale={locale} />
}
