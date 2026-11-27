import { verifyAdminOrMentorSensitiveRead } from "@/lib/sensitive-read-auth.server"
import { AssistantAccessDenied } from "@/components/assistant/AssistantAccessDenied"
import { AssistantPicker } from "@/components/assistant/AssistantPicker"

export const dynamic = "force-dynamic"

export default async function AdminAssistantPage() {
  // Peran dibaca dari public.users dengan sesi pengguna; bukan dari klien.
  const auth = await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok || auth.role !== "admin") return <AssistantAccessDenied />
  return <AssistantPicker role="admin" />
}
