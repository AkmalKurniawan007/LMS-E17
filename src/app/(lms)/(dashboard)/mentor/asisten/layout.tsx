import { notFound } from 'next/navigation'

// Asisten AI is hidden for the first release (its database objects are not installed yet).
// Delete this file to re-enable the pages once the assistant migrations and GEMINI_API_KEY are in place.
export default function AssistantDisabledLayout(): never {
  notFound()
}
