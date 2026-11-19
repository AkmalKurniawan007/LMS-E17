'use server';
import { getOwnedLearnerCards } from '@/lib/learner-cards.server';
export async function getOwnedLearnerCardsAction() { return await getOwnedLearnerCards(); }
