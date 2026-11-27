import { verifyAdminOrMentorSensitiveRead } from "@/lib/sensitive-read-auth.server"
import { AssistantAccessDenied } from "@/components/assistant/AssistantAccessDenied"
import { AssistantPicker } from "@/components/assistant/AssistantPicker"

export const dynamic = "force-dynamic"

export default async function MentorAssistantPage() {
  const auth = await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok || auth.role !== "mentor") return <AssistantAccessDenied />
  return <AssistantPicker role="mentor" />
}
