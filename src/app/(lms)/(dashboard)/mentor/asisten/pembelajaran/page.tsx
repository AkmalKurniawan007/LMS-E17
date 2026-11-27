import { verifyAdminOrMentorSensitiveRead } from "@/lib/sensitive-read-auth.server"
import { getLearningAssistantScope, listQuizDrafts } from "@/lib/assistant/learning-assistant.server"
import { AssistantAccessDenied } from "@/components/assistant/AssistantAccessDenied"
import { LearningAssistantWorkspace } from "@/components/assistant/LearningAssistantWorkspace"

export const dynamic = "force-dynamic"

export default async function MentorLearningAssistantPage() {
  const auth = await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok || auth.role !== "mentor") return <AssistantAccessDenied />

  // Ruang lingkup & draf sudah disaring ke batch di batch_mentors (server + RLS).
  const [scope, drafts] = await Promise.all([getLearningAssistantScope(), listQuizDrafts()])
  if (!scope.ok) return <AssistantAccessDenied message={scope.error} />

  return (
    <LearningAssistantWorkspace
      initialScope={scope.data}
      initialDrafts={drafts.ok ? drafts.data : []}
      initialGuides={null}
      basePath="/mentor/asisten"
    />
  )
}
