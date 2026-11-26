import type { Tier } from '@/lib/access-tier'

// Tier marketing dan tier akses LMS memakai 4 nilai yang sama (lihat src/lib/access-tier.ts):
// junior = belajar mandiri, expert = kelas tanpa BNSP, complete = kelas + BNSP, bootcamp = program bootcamp.
export type MarketingTier = Tier
export type AccessTier = Tier

/**
 * Maps a tier name from the marketing database (`marketing_program_tiers`) 
 * to the actual access tier used by the LMS system (`user_package_access`).
 * 
 * Always use this function when transitioning a user from Marketing/Checkout
 * into an enrolled student to prevent future schema mismatches.
 */
export function mapMarketingTierToAccessTier(marketingTier: string): AccessTier {
  const mapping: Record<string, AccessTier> = {
    'junior': 'junior',
    'expert': 'expert',
    'complete': 'complete',
    // Bootcamp adalah tier tersendiri, tidak lagi digabung ke complete.
    'bootcamp': 'bootcamp',
  };

  const normalized = (marketingTier || '').trim().toLowerCase();
  const mapped = mapping[normalized];
  
  if (!mapped) {
    console.warn(`[Tier Mapping] Unknown marketing tier: "${marketingTier}", defaulting to junior`);
    return 'junior'; // Safe fallback
  }
  
  return mapped;
}
