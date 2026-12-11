import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import FooterSection from "@/components/marketing/sections/FooterSection";
import WhatsAppFAB from "@/components/marketing/sections/WhatsAppFAB";
import ProgramContentView from "@/components/marketing/sections/ProgramContentView";
import { type MarketingCurriculumItem } from "@/app/(lms)/(dashboard)/admin/marketing/program-actions";
import { getMarketingSession, checkProgramAccess } from "@/utils/marketing-auth";
import { localizedAlternates } from "@/lib/seo";
import { getTranslations } from "next-intl/server";

export async function generateMetadata({ params }: { params: Promise<{ slug: string; locale: string }> }) {
  const resolvedParams = await params;
  const supabase = await createClient();
  const { data } = await supabase
    .from('marketing_programs')
    .select('name, description')
    .eq('slug', resolvedParams.slug)
    .eq('is_active', true)
    .maybeSingle();
  
  if (!data) {
    const tc = await getTranslations({ locale: resolvedParams.locale, namespace: "Common" });
    return { title: tc("not_found_title"), robots: { index: false } };
  }
  
  return {
    title: `${data.name} | E17 Course`,
    description: data.description,
    alternates: localizedAlternates(`/program/${resolvedParams.slug}`, resolvedParams.locale),
  };
}

export default async function ProgramDetailPage({ params }: { params: Promise<{ slug: string; locale: string }> }) {
  const resolvedParams = await params;
  const [tc, supabase, { isLoggedIn, userId, purchasedProgramId, role, hasLmsAccess }] = await Promise.all([
    getTranslations({ locale: resolvedParams.locale, namespace: "Common" }),
    createClient(),
    getMarketingSession(),
  ]);
  
  // 1. Fetch Program Data (safe column projection)
  const { data: program, error: programError } = await supabase
    .from('marketing_programs')
    .select(`
      id, slug, name, short_name, description, is_active, lms_program_id, rating, students_count, modules_count, sessions_count, thumbnail_text,
      curriculum: marketing_program_curriculum(id, program_id, title, description, duration, preview_video_url, sort_order, access_tiers, program_session_id)
    `)
    .eq('slug', resolvedParams.slug)
    .single();

  if (programError) {
    console.error("Supabase Error fetching program:", programError);
  }

  if (!program || !program.is_active) {
    notFound();
  }

  // 2. Fetch Tiers + 4. kepemilikan akses (bersamaan; keduanya hanya butuh program)
  const [{ data: tiers }, hasPurchased] = await Promise.all([
    supabase
      .from('marketing_program_tiers')
      .select('tier_type, label, price, original_price, features, sort_order, is_popular')
      .eq('program_id', program.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    isLoggedIn && userId ? checkProgramAccess(userId, program, role) : false,
  ]);

  // 3. Process Curriculum for outline
  const outline = Array.isArray(program.curriculum) ? program.curriculum : [];
  
  // Calculate total sessions and duration
  let totalSeconds = 0;
  outline.forEach((mat: { duration?: string | null }) => {
    if (mat.duration) {
      const parts = mat.duration.split(':');
      if (parts.length === 2) {
        totalSeconds += (parseInt(parts[0]) || 0) * 60 + (parseInt(parts[1]) || 0);
      } else if (parts.length === 3) {
        totalSeconds += (parseInt(parts[0]) || 0) * 3600 + (parseInt(parts[1]) || 0) * 60 + (parseInt(parts[2]) || 0);
      }
    }
  });
  
  let totalDurationFormatted = "";
  if (totalSeconds > 0) {
    const totalMinutes = Math.round(totalSeconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    totalDurationFormatted = hours > 0 ? tc("duration_hm_long", { h: hours, m: mins }) : tc("duration_m_long", { m: mins });
  }

  const descriptionParagraphs = (program as any).full_description 
    ? (program as any).full_description.split('\n\n').filter((p: string) => p.trim().length > 0)
    : (program.description ? program.description.split('\n\n').filter((p: string) => p.trim().length > 0) : []);

  return (
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)] font-sans relative">
      <MarketingHeader isLoggedIn={isLoggedIn} purchasedProgramId={purchasedProgramId} userRole={role} hasLmsAccess={hasLmsAccess} />

      <ProgramContentView 
        program={program}
        tiers={tiers || []}
        outline={outline}
        totalDurationFormatted={totalDurationFormatted}
        descriptionParagraphs={descriptionParagraphs}
        isLoggedIn={isLoggedIn}
        hasPurchased={hasPurchased}
      />
      
      <FooterSection />
      <WhatsAppFAB programName={program.name} />
    </div>
  );
}
