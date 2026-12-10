'use server'

import { confirmUpload, getDocumentSession, prepareUpload, readMissingDocuments, saveOwnBirthDate } from '@/lib/bootcamp-documents.server'

export async function prepareDocumentUpload(kind: unknown, mime: unknown, size: unknown) {
  return prepareUpload(kind, mime, size)
}

export async function confirmDocumentUpload(kind: unknown, path: unknown) {
  return confirmUpload(kind, path)
}

export async function saveBirthDate(value: unknown) {
  return saveOwnBirthDate(value)
}

export async function readDocumentUploadStatus() {
  const session = await getDocumentSession()
  return session ? readMissingDocuments(session.client) : null
}
