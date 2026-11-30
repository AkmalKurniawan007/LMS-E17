import 'server-only'

import { isValidUuid, validateVideoUrl } from './module-commerce'

// Keep the lesson placement and its current source in the same database read.
export const PRIVATE_MODULE_LESSON_FIELDS = 'id, module_id, program_id, title, video_url, is_published, curriculum_source_id, source:marketing_program_curriculum!fk_module_lesson_curriculum_source(id, program_id, video_url, access_tiers)'

export interface PrivateModuleLesson {
  id: string
  module_id: string
  program_id: string
  title: string
  video_url: string | null
  is_published: boolean
  curriculum_source_id: string | null
  source: { id: string; program_id: string; video_url: string | null; access_tiers: unknown } | null
}

export function validSourceTiers(tiers: unknown): tiers is string[] | null {
  return tiers === null || (Array.isArray(tiers) && tiers.every(tier => typeof tier === 'string'))
}

export function resolveModuleLessonVideo(lesson: PrivateModuleLesson):
  { ok: true; videoUrl: string | null; sourceTiers?: string[] | null } | { ok: false; status: 500; error: string } {
  if (lesson.curriculum_source_id == null && lesson.source == null) {
    return { ok: true, videoUrl: lesson.video_url || null }
  }
  const { source } = lesson
  const invalid = { ok: false, status: 500, error: 'Video Full Kurikulum tidak tersedia atau tidak valid' } as const
  if (lesson.video_url !== null || !isValidUuid(lesson.curriculum_source_id) || !source ||
    source.id !== lesson.curriculum_source_id || source.program_id !== lesson.program_id ||
    !validSourceTiers(source.access_tiers)) return invalid
  try {
    const videoUrl = validateVideoUrl(source.video_url, 'Video Full Kurikulum')
    return videoUrl ? { ok: true, videoUrl, sourceTiers: source.access_tiers } : invalid
  } catch {
    return invalid
  }
}
