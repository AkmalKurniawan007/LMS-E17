import { verifyAdminOrMentorSensitiveRead } from "@/lib/sensitive-read-auth.server"
import {
  getLearningAssistantScope,
  listGuideDocuments,
  listQuizDrafts,
} from "@/lib/assistant/learning-assistant.server"
import { AssistantAccessDenied } from "@/components/assistant/AssistantAccessDenied"
import { LearningAssistantWorkspace } from "@/components/assistant/LearningAssistantWorkspace"

export const dynamic = "force-dynamic"

export default async function AdminLearningAssistantPage() {
  const auth = await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok || auth.role !== "admin") return <AssistantAccessDenied />

  const [scope, drafts, guides] = await Promise.all([
    getLearningAssistantScope(),
    listQuizDrafts(),
    listGuideDocuments(),
  ])
  if (!scope.ok) return <AssistantAccessDenied message={scope.error} />

  return (
    <LearningAssistantWorkspace
      initialScope={scope.data}
      initialDrafts={drafts.ok ? drafts.data : []}
      initialGuides={guides.ok ? guides.data : []}
      basePath="/admin/asisten"
    />
  )
}
