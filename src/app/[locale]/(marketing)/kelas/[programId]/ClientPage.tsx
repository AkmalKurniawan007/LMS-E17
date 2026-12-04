"use client";

import React, { useState, useEffect, useId, useRef, useTransition } from "react";
import { 
  PlayCircle, 
  ArrowLeft, 
  Clock, 
  MonitorPlay, 
  ChevronLeft, 
  ChevronRight, 
  Lock, 
  Sparkles, 
  CalendarDays,
  AlertCircle,
  FolderOpen
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { 
  MarketingLearnerSyllabusDTO,
  SafeLearnerLessonDTO,
  SafeLearnerCurriculumItemDTO
} from "@/lib/marketing-learning.server";
import { fetchAuthorizedVideoAction } from "./actions";

interface FlatPlaylistItem {
  id: string;
  moduleId?: string | null;
  moduleTitle?: string;
  title: string;
  description: string | null;
  duration: string | null;
  sortOrder: number;
  isLocked: boolean;
  type: 'modular' | 'legacy';
}

export default function ClassVideoPlayer({ 
  syllabus,
  locale
}: { 
  syllabus: MarketingLearnerSyllabusDTO;
  locale: string;
}) {
  const t = useTranslations("ClassPlayer");
  const { program, userAccess, modules, curriculumItems, curriculumType } = syllabus;

  // Build flattened playlist from modules or legacy curriculum
  const playlist: FlatPlaylistItem[] = React.useMemo(() => {
    const items: FlatPlaylistItem[] = [];

    if (modules && modules.length > 0) {
      for (const mod of modules) {
        for (const les of mod.lessons) {
          items.push({
            id: les.id,
            moduleId: mod.id,
            moduleTitle: mod.title,
            title: les.title,
            description: les.description,
            duration: les.duration,
            sortOrder: les.sortOrder,
            isLocked: les.isLocked,
            type: 'modular',
          });
        }
      }
    }

    if (curriculumItems && curriculumItems.length > 0) {
      for (const cur of curriculumItems) {
        items.push({
          id: cur.id,
          moduleId: null,
          moduleTitle: undefined,
          title: cur.title,
          description: cur.description,
          duration: cur.duration,
          sortOrder: cur.sortOrder,
          isLocked: cur.isLocked,
          type: 'legacy',
        });
      }
    }

    return items;
  }, [modules, curriculumItems]);

  // Initial active item: first unlocked item, or first item overall
  const initialItem = playlist.find(i => !i.isLocked) || playlist[0] || null;
  const [activeItemId, setActiveItemId] = useState<string | null>(initialItem?.id || null);

  const activeItem = playlist.find(i => i.id === activeItemId) || null;
  const activeIndex = playlist.findIndex(i => i.id === activeItemId);
  const description = activeItem?.description || program.description;
  const descriptionId = useId();
  const descriptionRef = useRef<HTMLParagraphElement>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [descriptionOverflows, setDescriptionOverflows] = useState(false);

  useEffect(() => {
    const paragraph = descriptionRef.current;
    if (!paragraph) {
      setDescriptionOverflows(false);
      return;
    }

    const measure = () => {
      const previewHeight = 3 * parseFloat(getComputedStyle(paragraph).lineHeight);
      setDescriptionOverflows(paragraph.scrollHeight > Math.ceil(previewHeight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(paragraph);
    return () => observer.disconnect();
  }, [description]);

  const selectLesson = (id: string) => {
    if (id === activeItemId) return;
    setDescriptionExpanded(false);
    setActiveItemId(id);
  };

  const activeModuleId = activeItem?.type === 'modular' && !activeItem.isLocked
    ? activeItem.moduleId?.toLowerCase()
    : undefined;
  const accessExpiresAt = userAccess.isFullAccess
    ? userAccess.expiresAt
    : activeModuleId ? userAccess.moduleExpiries[activeModuleId] : undefined;
  const showAccessStatus = userAccess.role === 'admin' || userAccess.role === 'mentor' || accessExpiresAt !== undefined;

  // Video playback state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Fetch authorized video on server when activeItem changes
  useEffect(() => {
    if (!activeItem) {
      setVideoUrl(null);
      setVideoError(null);
      return;
    }

    if (activeItem.isLocked) {
      setVideoUrl(null);
      setVideoLoading(false);
      setVideoError(t("locked_error"));
      return;
    }

    setVideoLoading(true);
    setVideoError(null);

    startTransition(async () => {
      try {
        const res = await fetchAuthorizedVideoAction({
          programId: program.id,
          lessonId: activeItem.id,
          moduleId: activeItem.moduleId,
          type: activeItem.type,
        });

        if (res.ok) {
          setVideoUrl(res.data.videoUrl);
          setVideoError(null);
        } else {
          setVideoUrl(null);
          setVideoError(locale === "en" ? t("err_load_video") : res.error || t("err_load_video"));
        }
      } catch (err: any) {
        setVideoUrl(null);
        setVideoError(locale === "en" ? t("err_verify_access") : err.message || t("err_verify_access"));
      } finally {
        setVideoLoading(false);
      }
    });
  }, [activeItem?.id, activeItem?.moduleId, activeItem?.type, activeItem?.isLocked, program.id]);

  const getEmbedUrl = (url: string) => {
    if (!url) return "";
    try {
      if (url.includes('youtube.com') || url.includes('youtu.be')) {
        let videoId = "";
        if (url.includes('youtu.be')) {
          videoId = url.split('/').pop()?.split('?')[0] || "";
        } else {
          videoId = new URL(url).searchParams.get('v') || "";
        }
        return `https://www.youtube.com/embed/${videoId}?autoplay=0`;
      }
      if (url.includes('vimeo.com')) {
        const videoId = url.split('/').pop()?.split('?')[0];
        return `https://player.vimeo.com/video/${videoId}?color=f97316&title=0&byline=0&portrait=0`;
      }
    } catch (e) {
      console.error("Invalid video URL format", e);
    }
    return url;
  };

  const embedUrl = videoUrl ? getEmbedUrl(videoUrl) : "";
  const lessonHeading = (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <span className="bg-[var(--color-signal)] text-[var(--color-ink)] text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full">
          {activeItem?.moduleTitle ? `${activeItem.moduleTitle} • ` : ''}Sesi {activeIndex >= 0 ? activeIndex + 1 : 1}
        </span>
        {activeItem?.duration && (
          <span className="text-white/60 text-sm font-medium flex items-center gap-1.5">
            <Clock className="w-4 h-4" /> {activeItem.duration}
          </span>
        )}
        {activeItem?.isLocked && (
          <span className="bg-white/10 text-white/70 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full flex items-center gap-1 border border-white/10">
            <Lock className="w-3 h-3 text-[var(--color-signal)]" /> {t("locked")}
          </span>
        )}
      </div>
      <h1 className="text-3xl md:text-4xl font-extrabold text-white leading-tight mb-4 tracking-tight">
        {activeItem?.title || program.name}
      </h1>
    </>
  );

  return (
    <div className="min-h-screen bg-[var(--color-ink)] flex flex-col font-sans selection:bg-[var(--color-signal)] selection:text-[var(--color-ink)]">
      
      {/* CINEMATIC HEADER */}
      <header className="h-20 bg-transparent flex items-center px-6 lg:px-10 absolute top-0 w-full z-50 justify-between bg-gradient-to-b from-black/80 to-transparent">
        <Link 
          href={`/${locale}/pembeli/kelas-saya`} 
          className="flex items-center text-white/80 hover:text-white transition-colors group"
        >
          <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center mr-3 group-hover:bg-[var(--color-signal)] group-hover:text-[var(--color-ink)] transition-all backdrop-blur-sm">
            <ArrowLeft className="w-5 h-5" />
          </div>
          <span className="text-sm font-bold tracking-wide uppercase">{t("my_classes")}</span>
        </Link>
        <div className="flex items-center gap-4">
          {userAccess.tier && (
            <div className="flex items-center gap-2 px-4 py-1.5 bg-white/10 backdrop-blur-md border border-white/20 rounded-full">
              <Sparkles className="w-4 h-4 text-[var(--color-signal)]" />
              <span className="text-xs font-bold text-white uppercase tracking-widest">
                {userAccess.tier === 'modular' ? t("module_access") : t("tier_access", { tier: userAccess.tier })}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* THEATER STAGE (Video Player Area) */}
      <div className="w-full bg-black relative pt-20 pb-8 lg:pt-24 lg:pb-12 shadow-2xl">
        <div className="absolute inset-0 bg-gradient-to-b from-[var(--color-ink)]/20 via-transparent to-[var(--color-ink)] pointer-events-none" />
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="lg:hidden">{lessonHeading}</div>

          {/* Main Player Container */}
          <div className="w-full bg-[#0a0f1c] aspect-video rounded-2xl overflow-hidden border border-white/10 shadow-[0_0_50px_rgba(0,0,0,0.5)] relative group">
            {videoLoading || isPending ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-6 bg-gradient-to-br from-[#0a0f1c] to-[var(--color-ink)]">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[var(--color-signal)] mb-4"></div>
                <p className="text-sm text-white/70">{t("verifying")}</p>
              </div>
            ) : activeItem?.isLocked ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-gradient-to-br from-[#0a0f1c] to-[var(--color-ink)]">
                <div className="w-20 h-20 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-6">
                  <Lock className="w-10 h-10 text-[var(--color-signal)]" />
                </div>
                <h3 className="text-2xl font-black text-white mb-2">{t("locked_title")}</h3>
                <p className="text-sm text-white/60 max-w-md mb-6 leading-relaxed">
                  {videoError || t("locked_desc")}
                </p>
                <Link href={`/${locale}/program/${program.slug || program.id}`}>
                  <Button className="bg-[var(--color-signal)] text-[var(--color-ink)] hover:bg-[var(--color-signal-hover)] font-bold px-6 py-2.5 rounded-full text-xs uppercase tracking-wider">
                    {t("see_packages")}
                  </Button>
                </Link>
              </div>
            ) : videoError ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-gradient-to-br from-[#0a0f1c] to-[var(--color-ink)]">
                <div className="w-20 h-20 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mb-6">
                  <AlertCircle className="w-10 h-10 text-rose-400" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">{t("play_failed")}</h3>
                <p className="text-sm text-white/60 max-w-md">{videoError}</p>
              </div>
            ) : embedUrl ? (
              <iframe
                src={embedUrl}
                className="w-full h-full absolute inset-0"
                frameBorder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                title={activeItem?.title || t("video_title")}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-6 bg-gradient-to-br from-[#0a0f1c] to-[var(--color-ink)]">
                <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center mb-6">
                  <PlayCircle className="w-10 h-10 text-white/20" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">{t("no_video")}</h3>
                <p className="text-sm text-white/50">{t("no_video_desc")}</p>
              </div>
            )}
          </div>
          
          {/* Video Metadata Panel */}
          <div className="mt-8 flex flex-col lg:flex-row gap-8 items-start justify-between">
            <div className="w-full lg:w-auto flex-1">
              <div className="hidden lg:block">{lessonHeading}</div>
              {description?.trim() && (
                <>
                  <p
                    id={descriptionId}
                    ref={descriptionRef}
                    className={`text-lg text-white/70 leading-relaxed max-w-3xl font-light${descriptionExpanded ? "" : " max-lg:line-clamp-3"}`}
                  >
                    {description}
                  </p>
                  {descriptionOverflows && (
                    <button
                      type="button"
                      className="min-h-11 text-sm font-semibold text-[var(--color-signal)] underline focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden"
                      aria-expanded={descriptionExpanded}
                      aria-controls={descriptionId}
                      onClick={() => setDescriptionExpanded(expanded => !expanded)}
                    >
                      {t(descriptionExpanded ? "show_less" : "read_more")}
                    </button>
                  )}
                </>
              )}
            </div>
            
            {/* Action / Expiry Card */}
            {showAccessStatus && <div className="w-full lg:w-[320px] shrink-0 flex flex-col gap-4">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-5 backdrop-blur-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-[var(--color-signal)]/10 blur-[30px] rounded-full translate-x-1/2 -translate-y-1/2" />
                
                <h4 className="text-[11px] font-black uppercase tracking-widest text-white/50 mb-4 flex items-center gap-2">
                  <CalendarDays className="w-4 h-4" /> {t("access_status")}
                </h4>
                
                {userAccess.role === 'admin' ? (
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[var(--color-mint)]/20 flex items-center justify-center">
                      <MonitorPlay className="w-5 h-5 text-[var(--color-mint)]" />
                    </div>
                    <div>
                      <div className="text-white font-bold">{t("admin_access")}</div>
                      <div className="text-[var(--color-mint)] text-xs font-semibold">{t("all_modules")}</div>
                    </div>
                  </div>
                ) : userAccess.role === 'mentor' ? (
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-sky-500/20 flex items-center justify-center">
                      <MonitorPlay className="w-5 h-5 text-sky-400" />
                    </div>
                    <div>
                      <div className="text-white font-bold">{t("mentor_access")}</div>
                      <div className="text-sky-400 text-xs font-semibold">{t("related_batch")}</div>
                    </div>
                  </div>
                ) : accessExpiresAt ? (
                  <div>
                    <div className="text-3xl font-black text-white tracking-tighter mb-1">
                      {new Date(accessExpiresAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                    </div>
                    <div className="text-[var(--color-signal)] text-sm font-semibold">
                      {t("year", { year: new Date(accessExpiresAt).getFullYear() })}
                    </div>
                  </div>
                ) : accessExpiresAt === null && (
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[var(--color-signal)]/20 flex items-center justify-center">
                      <Sparkles className="w-5 h-5 text-[var(--color-signal)]" />
                    </div>
                    <div>
                      <div className="text-white font-bold text-lg">{t("lifetime")}</div>
                      <div className="text-[var(--color-signal)] text-xs font-semibold uppercase tracking-wider">{t("forever")}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>}
          </div>
        </div>
      </div>

      {/* EPISODES & CURRICULUM GALLERY */}
      <div className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="flex items-end justify-between mb-8">
          <div>
            <h2 className="text-2xl font-black text-white tracking-tight mb-2">{t("lesson_list")}</h2>
            <p className="text-white/50 text-sm">{t("pick_lesson")}</p>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <Button 
              variant="outline"
              className="bg-transparent border-white/20 text-white hover:bg-white/10 w-10 h-10 p-0 rounded-full disabled:opacity-30"
              onClick={() => {
                if (activeIndex > 0) selectLesson(playlist[activeIndex - 1].id);
              }}
              disabled={activeIndex <= 0}
              title={t("prev")}
            >
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <Button 
              variant="outline"
              className="bg-transparent border-white/20 text-white hover:bg-white/10 w-10 h-10 p-0 rounded-full disabled:opacity-30"
              onClick={() => {
                if (activeIndex < playlist.length - 1) selectLesson(playlist[activeIndex + 1].id);
              }}
              disabled={activeIndex >= playlist.length - 1}
              title={t("next")}
            >
              <ChevronRight className="w-5 h-5" />
            </Button>
          </div>
        </div>

        {/* Gallery Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-6">
          {playlist.length === 0 ? (
            <div className="col-span-full py-12 text-center border border-white/10 rounded-2xl bg-white/5 text-white/50">
              {t("no_lessons")}
            </div>
          ) : playlist.map((item, idx) => {
            const isActive = item.id === activeItemId;
            const isLocked = item.isLocked;

            return (
              <button 
                key={item.id}
                onClick={() => selectLesson(item.id)}
                className={`group text-left relative bg-[#131936] rounded-2xl border p-5 flex flex-col h-[190px] transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl hover:shadow-[var(--color-signal)]/10 overflow-hidden cursor-pointer ${
                  isActive 
                    ? "border-[var(--color-signal)] ring-1 ring-[var(--color-signal)]" 
                    : isLocked
                    ? "border-white/5 opacity-70 hover:opacity-100 hover:border-white/20"
                    : "border-white/10 hover:border-white/30"
                }`}
              >
                {/* Background glow on active */}
                {isActive && <div className="absolute inset-0 bg-gradient-to-t from-[var(--color-signal)]/10 to-transparent pointer-events-none" />}
                
                <div className="flex justify-between items-start mb-auto relative z-10 w-full">
                  <span className={`text-4xl font-black transition-colors ${
                    isActive ? "text-[var(--color-signal)]/30" : "text-white/10 group-hover:text-white/20"
                  }`}>
                    {idx + 1}
                  </span>
                  
                  {isActive ? (
                    <div className="w-8 h-8 rounded-full bg-[var(--color-signal)] text-[var(--color-ink)] flex items-center justify-center shadow-lg shadow-[var(--color-signal)]/40 shrink-0">
                      <div className="w-2 h-2 rounded-full bg-[var(--color-ink)] animate-pulse" />
                    </div>
                  ) : isLocked ? (
                    <div className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4 text-white/40 group-hover:text-[var(--color-signal)] transition-colors" />
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-white/20 transition-colors shrink-0">
                      <PlayCircle className="w-4 h-4 text-white" />
                    </div>
                  )}
                </div>
                
                <div className="relative z-10 mt-2">
                  {item.moduleTitle && (
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-signal)]/70 mb-1 truncate">
                      {item.moduleTitle}
                    </div>
                  )}
                  <h4 className={`text-sm md:text-[15px] line-clamp-2 mb-2 transition-colors ${
                    isActive ? "text-white font-extrabold" : "text-white/80 font-bold group-hover:text-white"
                  }`}>
                    {item.title}
                  </h4>
                  <div className="flex items-center text-xs text-white/50 font-medium">
                    {item.duration ? (
                      <>
                        <Clock className="w-3.5 h-3.5 mr-1.5" />
                        {item.duration}
                      </>
                    ) : isLocked ? (
                      <span className="text-white/40">{t("locked2")}</span>
                    ) : (
                      <span className="text-[var(--color-signal)]/80">{t("ready")}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      
      {/* Dark Footer variant */}
      <div className="mt-auto border-t border-white/5 bg-[#0a0e1a]">
        <div className="max-w-[1280px] mx-auto px-6 py-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center">
            <img src="/assets/logo-wide.png" alt="E17 Course" className="h-6 md:h-8 object-contain" />
          </div>
          <p className="text-white/40 text-sm font-medium text-center">
            © {new Date().getFullYear()} E17 Course. {t("copyright")}
          </p>
        </div>
      </div>
    </div>
  );
}
