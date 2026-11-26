// Tautan berkas privat. Aman dipakai di komponen klien: hanya membentuk URL ke
// route handler server, yang memeriksa hak akses lalu mengarahkan ke signed URL.

export function taskSubmissionFileHref(submissionId: string): string {
  return `/api/files/task-submissions/${encodeURIComponent(submissionId)}`
}

export function certificateFileHref(certificateId: string): string {
  return `/api/files/certificates/${encodeURIComponent(certificateId)}`
}

// Path objek unggahan tugas: folder pertama wajib id pemilik (dicek storage RLS).
export function taskSubmissionObjectPath(userId: string, taskId: string, fileName: string): string {
  const ext = (fileName.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'bin'
  return `${userId}/${taskId}_${Date.now()}.${ext}`
}
