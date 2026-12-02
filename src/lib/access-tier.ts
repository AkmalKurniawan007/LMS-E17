/**
 * src/lib/access-tier.ts
 * Pure configuration & helper module for LMS E17 tier system.
 * DILARANG mengimpor modul server-only, Supabase, atau admin client di file ini.
 * File ini aman diimpor oleh client component (seperti Sidebar).
 */

export type Tier = 'junior' | 'expert' | 'complete' | 'bootcamp';

// Enrollment tiers must be explicit. NULL/unknown means not yet verified;
// 'junior' is video-only and must never be promoted into a class enrollment.
export const ENROLLMENT_TIERS = ['expert', 'complete', 'bootcamp'] as const;
export type EnrollmentTier = (typeof ENROLLMENT_TIERS)[number];
export function isEnrollmentTier(value: unknown): value is EnrollmentTier {
  return typeof value === 'string' && (ENROLLMENT_TIERS as readonly string[]).includes(value);
}

export type Capability =
  | 'video_materi'
  | 'live_session'
  | 'class_assignments'
  | 'bnsp_exam'
  | 'bnsp_certificate'
  | 'bootcamp_full';

export type CapabilityAccess = 'granted' | 'locked' | 'hidden';

export type TierConfig = Record<Capability, CapabilityAccess>;

// Hirarki level untuk penentuan resolusi tier tertinggi
export const TIER_RANK: Record<Tier, number> = {
  junior: 1,
  expert: 2,
  complete: 3,
  bootcamp: 4,
};

// Label resmi sesuai marketing_program_tiers
export const TIER_LABELS: Record<Tier, string> = {
  junior: 'Self Paced',
  expert: 'Mentoring Plus',
  complete: 'Pro Bootcamp (BNSP)',
  bootcamp: 'Bootcamp (Kelas Penuh)',
};

// Matriks Hak Akses Utama
export const TIER_MATRIX: Record<Tier, TierConfig> = {
  junior: {
    video_materi: 'granted',
    live_session: 'hidden',
    class_assignments: 'hidden',
    bnsp_exam: 'hidden',
    bnsp_certificate: 'hidden',
    bootcamp_full: 'hidden',
  },
  expert: {
    video_materi: 'granted',
    live_session: 'granted',
    class_assignments: 'locked',
    bnsp_exam: 'locked',        // Tampil dengan gembok & tombol upgrade
    bnsp_certificate: 'locked',
    bootcamp_full: 'hidden',
  },
  complete: {
    video_materi: 'granted',
    live_session: 'granted',
    class_assignments: 'granted',
    bnsp_exam: 'granted',
    bnsp_certificate: 'granted',
    bootcamp_full: 'hidden',
  },
  bootcamp: {
    video_materi: 'granted',
    live_session: 'granted',
    class_assignments: 'granted',
    bnsp_exam: 'granted',
    bnsp_certificate: 'granted',
    bootcamp_full: 'granted',
  },
};

export function getCapabilityAccess(tier: Tier, cap: Capability): CapabilityAccess {
  return TIER_MATRIX[tier]?.[cap] ?? 'hidden';
}

export function hasCapability(tier: Tier, cap: Capability): boolean {
  return getCapabilityAccess(tier, cap) === 'granted';
}

export function isLocked(tier: Tier, cap: Capability): boolean {
  return getCapabilityAccess(tier, cap) === 'locked';
}

export function isHidden(tier: Tier, cap: Capability): boolean {
  return getCapabilityAccess(tier, cap) === 'hidden';
}

export function isEqualOrHigher(tierA: Tier, tierB: Tier): boolean {
  return TIER_RANK[tierA] >= TIER_RANK[tierB];
}

/**
 * Memilih tier dengan rank tertinggi dari kumpulan tier.
 * Digunakan saat siswa memiliki lebih dari satu enrollment aktif (misal di sidebar/layout).
 */
export function getHighestTier(tiers: (Tier | string | null | undefined)[]): Tier {
  let highestTier: Tier = 'junior';
  for (const t of tiers) {
    if (!t) continue;
    const normalized = t.toLowerCase() as Tier;
    if (normalized in TIER_RANK) {
      if (TIER_RANK[normalized] > TIER_RANK[highestTier]) {
        highestTier = normalized;
      }
    }
  }
  return highestTier;
}

/**
 * Memetakan tier pembelian menjadi tier akses video.
 * 'complete' dan 'bootcamp' mendapatkan akses video level 'expert'.
 * Selain itu (mis. 'junior', 'expert') tetap sesuai nilai aslinya.
 */
export function getVideoTier(tier: Tier | string): string {
  if (tier === 'complete' || tier === 'bootcamp') {
    return 'expert';
  }
  return tier;
}

/**
 * Menentukan apakah tier memerlukan enrollment ke batch LMS aktif.
 * 'expert', 'complete', dan 'bootcamp' bernilai true; 'junior' bernilai false.
 */
export function requiresEnrollment(tier: Tier | string): boolean {
  return tier === 'expert' || tier === 'complete' || tier === 'bootcamp';
}

/**
 * Menyaring dan mengurutkan tier enrollment kanonikal yang valid ('expert', 'complete', 'bootcamp').
 * Mengabaikan NULL, string kosong, nilai tidak dikenal, dan 'junior'.
 * Mengembalikan array tier yang diurutkan dari rank tertinggi ke terendah.
 */
export function filterAndSortValidEnrollmentTiers(
  tiers: (string | null | undefined)[]
): EnrollmentTier[] {
  const valid = tiers.filter(isEnrollmentTier);
  return valid.sort((a, b) => TIER_RANK[b] - TIER_RANK[a]);
}

/**
 * Memilih tier enrollment kanonikal tertinggi dari daftar calon tier.
 * Jika tidak ada tier valid, mengembalikan null (bukan default junior atau bootcamp).
 */
export function getHighestValidEnrollmentTier(
  tiers: (string | null | undefined)[]
): EnrollmentTier | null {
  const sorted = filterAndSortValidEnrollmentTiers(tiers);
  return sorted.length > 0 ? sorted[0] : null;
}


