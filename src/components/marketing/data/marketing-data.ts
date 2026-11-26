import {
  ShieldCheck, Award, Users, BookOpen, Monitor, Briefcase,
  GraduationCap, Zap, Globe, FileCheck, Clock, Headphones, Code, PenTool, Database, TrendingUp
} from "lucide-react";
import type { Tier } from "@/lib/access-tier";

// ============================================
// PROGRAMS / COURSE DATA (BOOTCAMP FOCUS)
// ============================================
export interface CurriculumVideo {
  id: string;
  title: string;
  description: string;
  duration: string;
  videoUrl: string;
}

export interface PricingTier {
  // 4 tier sama dengan LMS (src/lib/access-tier.ts): junior, expert, complete, bootcamp.
  type: Tier;
  label: string;
  price: number;
  originalPrice: number;
  features: string[];
  excludes?: string[];
  badge?: string;
  popular?: boolean;
}

export interface ProgramData {
  id: string;
  name: string;
  shortName: string;
  description: string;
  sessions: number;
  modules: number;
  price: number;
  originalPrice: number;
  rating: number;
  students: number;
  videoUrl: string;
  thumbnailText: string;
  features: string[];
  popular?: boolean;
  curriculum?: CurriculumVideo[];
  tiers?: PricingTier[];
}

export const programs: ProgramData[] = [
  {
    id: "outsystems-developer",
    name: "OutSystems Developer",
    shortName: "OutSystems",
    description: "Kuasai low-code enterprise terdepan dari arsitektur data hingga sertifikasi resmi.",
    sessions: 4,
    modules: 12,
    price: 1990000,
    originalPrice: 2990000,
    rating: 4.9,
    students: 120,
    videoUrl: "",
    thumbnailText: "OutSystems",
    features: ["Akses Semua Video", "Live Mentoring", "Bimbingan Mentor", "Sertifikasi BNSP"],
    popular: true,
    curriculum: [
      { id: "v1", title: "Pengenalan OutSystems & Reactive Web", description: "Arsitektur dasar low-code dan ekosistem OutSystems.", duration: "25:00", videoUrl: "" },
      { id: "v2", title: "Data Modeling & Entities", description: "Membuat database entities, relasi data, dan agregasi data.", duration: "32:00", videoUrl: "" },
      { id: "v3", title: "Logic & Client Actions", description: "Penerapan business logic, validasi formulir, dan event handling.", duration: "40:00", videoUrl: "" }
    ],
    tiers: [
      {
        type: 'junior',
        label: 'Self Paced',
        price: 299000,
        originalPrice: 499000,
        features: ["Akses semua video pembelajaran", "Akses materi selama 2 bulan"],
      },
      {
        type: 'expert',
        label: 'Mentoring Plus',
        price: 899000,
        originalPrice: 1299000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Sertifikat Digital Resmi E17"],
      },
      {
        type: 'complete',
        label: 'Pro Bootcamp (BNSP)',
        price: 1990000,
        originalPrice: 2990000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Grup diskusi & tanya jawab intensif", "Ujian & Sertifikasi Resmi BNSP"],
        popular: true,
      }
    ]
  },
  {
    id: "ui-ux",
    name: "UI/UX Research & Design",
    shortName: "UI/UX Design",
    description: "Dari User Research, Wireframing, hingga High-Fidelity Prototype menggunakan Figma.",
    sessions: 16,
    modules: 28,
    price: 1990000,
    originalPrice: 2990000,
    rating: 4.8,
    students: 380,
    videoUrl: "",
    thumbnailText: "UI/UX Design",
    features: ["Figma Mastery", "Real Case Studies", "Design Portfolio", "Mentoring 1-on-1", "Hiring Partners"],
    curriculum: [
      { id: "v1", title: "Pengenalan UI/UX", description: "Memahami perbedaan mendasar antara User Interface dan User Experience serta pentingnya dalam pengembangan produk.", duration: "15:20", videoUrl: "" },
      { id: "v2", title: "Design Thinking Framework", description: "Langkah-langkah praktis dalam menerapkan design thinking: Empathize, Define, Ideate, Prototype, Test.", duration: "22:45", videoUrl: "" },
      { id: "v3", title: "Pengenalan Figma", description: "Mengenal antarmuka Figma, dasar-dasar artboard, dan penggunaan tools utama.", duration: "18:10", videoUrl: "" },
      { id: "v4", title: "Wireframing Dasar", description: "Membuat kerangka desain kasar (Lo-Fi) untuk memetakan alur pengguna (user flow).", duration: "25:30", videoUrl: "" }
    ],
    tiers: [
      {
        type: 'junior',
        label: 'Self Paced',
        price: 299000,
        originalPrice: 499000,
        features: ["Akses semua video pembelajaran", "Akses materi selama 2 bulan"],
      },
      {
        type: 'expert',
        label: 'Mentoring Plus',
        price: 899000,
        originalPrice: 1299000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Sertifikat Digital Resmi E17"],
      },
      {
        type: 'complete',
        label: 'Pro Bootcamp (BNSP)',
        price: 1990000,
        originalPrice: 2990000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Grup diskusi & tanya jawab intensif", "Ujian & Sertifikasi Resmi BNSP"],
        popular: true,
      }
    ]
  },
  {
    id: "fullstack-web",
    name: "Fullstack Web Development",
    shortName: "Fullstack Web",
    description: "Bangun aplikasi web modern dari nol hingga deploy dengan stack MERN/Next.js.",
    sessions: 24,
    modules: 40,
    price: 1990000,
    originalPrice: 2990000,
    rating: 4.9,
    students: 450,
    videoUrl: "",
    thumbnailText: "Fullstack Web",
    features: ["Project Real-World", "24 Sesi Live Mentoring", "Career Preparation", "Code Review", "Portfolio Siap Kerja"],
    popular: true,
    curriculum: [
      { id: "v1", title: "Fundamental HTML & CSS", description: "Memahami struktur dasar web dan cara melakukan styling dasar menggunakan HTML5 dan CSS3.", duration: "20:15", videoUrl: "" },
      { id: "v2", title: "Javascript Modern (ES6+)", description: "Konsep penting Javascript seperti Arrow Function, Destructuring, Promises, dan Async/Await.", duration: "35:10", videoUrl: "" },
      { id: "v3", title: "Pengenalan React & Next.js", description: "Cara kerja React component dan keunggulan menggunakan Next.js App Router.", duration: "42:05", videoUrl: "" },
      { id: "v4", title: "State Management", description: "Mengelola data di dalam aplikasi React menggunakan useState, useEffect, dan Context API.", duration: "28:50", videoUrl: "" },
      { id: "v5", title: "Backend API dengan Node.js", description: "Membangun REST API sederhana menggunakan Express.js dan menghubungkannya ke frontend.", duration: "45:20", videoUrl: "" }
    ],
    tiers: [
      {
        type: 'junior',
        label: 'Self Paced',
        price: 299000,
        originalPrice: 499000,
        features: ["Akses semua video pembelajaran", "Akses materi selama 2 bulan"],
      },
      {
        type: 'expert',
        label: 'Mentoring Plus',
        price: 899000,
        originalPrice: 1299000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Sertifikat Digital Resmi E17"],
      },
      {
        type: 'complete',
        label: 'Pro Bootcamp (BNSP)',
        price: 1990000,
        originalPrice: 2990000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Grup diskusi & tanya jawab intensif", "Ujian & Sertifikasi Resmi BNSP"],
        popular: true,
      }
    ]
  },
  {
    id: "data-science",
    name: "Data Science & AI",
    shortName: "Data Science",
    description: "Pelajari analisis data dari dasar hingga visualisasi menggunakan tools industri terkemuka.",
    sessions: 20,
    modules: 35,
    price: 1990000,
    originalPrice: 2990000,
    rating: 4.7,
    students: 210,
    videoUrl: "",
    thumbnailText: "Data Science",
    features: ["Python & SQL", "Machine Learning", "Capstone Project", "Kaggle Competitions", "Job Connector"],
    tiers: [
      {
        type: 'junior',
        label: 'Self Paced',
        price: 299000,
        originalPrice: 499000,
        features: ["Akses semua video pembelajaran", "Akses materi selama 2 bulan"],
      },
      {
        type: 'expert',
        label: 'Mentoring Plus',
        price: 899000,
        originalPrice: 1299000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Sertifikat Digital Resmi E17"],
      },
      {
        type: 'complete',
        label: 'Pro Bootcamp (BNSP)',
        price: 1990000,
        originalPrice: 2990000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Grup diskusi & tanya jawab intensif", "Ujian & Sertifikasi Resmi BNSP"],
        popular: true,
      }
    ]
  },
  {
    id: "digital-marketing",
    name: "Performance Digital Marketing",
    shortName: "Digital Marketing",
    description: "SEO, SEM, Social Media Ads, dan Analytics untuk strategi pemasaran digital.",
    sessions: 16,
    modules: 25,
    price: 1990000,
    originalPrice: 2990000,
    rating: 4.8,
    students: 520,
    videoUrl: "",
    thumbnailText: "Digital Marketing",
    features: ["Meta & Google Ads", "SEO Optimization", "Budgeting Strategy", "Live Campaign", "Career Support"],
    tiers: [
      {
        type: 'junior',
        label: 'Self Paced',
        price: 299000,
        originalPrice: 499000,
        features: ["Akses semua video pembelajaran", "Akses materi selama 2 bulan"],
      },
      {
        type: 'expert',
        label: 'Mentoring Plus',
        price: 899000,
        originalPrice: 1299000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Sertifikat Digital Resmi E17"],
      },
      {
        type: 'complete',
        label: 'Pro Bootcamp (BNSP)',
        price: 1990000,
        originalPrice: 2990000,
        features: ["Akses semua video pembelajaran", "4x sesi Live Mentoring interaktif", "Bimbingan tugas langsung dari mentor", "Grup diskusi & tanya jawab intensif", "Ujian & Sertifikasi Resmi BNSP"],
        popular: true,
      }
    ]
  }
];

// ============================================
// VALUE PROPOSITIONS
// ============================================
export interface ValueProp {
  icon: string;
  title: string;
  description: string;
}

export const valueProps: ValueProp[] = [
  {
    icon: "play-circle",
    title: "Akses Video Materi & LMS Secara Instan",
    description: "Setelah pembelian berhasil, Anda langsung mendapatkan akses ke dalam sistem LMS (Learning Management System) untuk mulai belajar detik itu juga.",
  },
  {
    icon: "monitor",
    title: "Tatap Muka dengan Mentor, Tiap Minggu (Khusus Paket Komplit)",
    description: "Belajar bareng mentor lewat Zoom, bisa tanya langsung saat stuck. Beda jauh dari nonton video sendiri jam 2 pagi.",
  },
  {
    icon: "users",
    title: "Mentor yang Masih Aktif Merekrut (Khusus Paket Komplit)",
    // TODO: Verifikasi klaim "aktif merekrut" ini kebenarannya dengan user
    description: "Bukan pengajar penuh waktu. Mereka praktisi yang tiap bulan mewawancarai kandidat, jadi tahu persis apa yang bikin CV lolos atau ditolak.",
  },
  {
    icon: "award",
    title: "Sertifikat Kelulusan Resmi",
    description: "Dapatkan sertifikat kelulusan yang diakui untuk memvalidasi skill baru Anda setelah menyelesaikan seluruh materi kelas.",
  },
];

// ============================================
// FAQ DATA
// ============================================
export interface FAQData {
  question: string;
  answer: string;
}

export const faqData: FAQData[] = [
  {
    question: "Apakah kelas ini cocok untuk pemula atau yang bukan dari jurusan IT?",
    answer: "Sangat cocok. Kurikulum kami dirancang dari nol, jadi siapa pun bisa ikut walau tanpa dasar coding. Jika kamu memilih Paket Complete, mentor akan membimbingmu perlahan sampai kamu benar-benar paham.",
  },
  {
    question: "Bagaimana sistem belajarnya di E17 Course?",
    answer: "Kamu akan belajar mandiri lewat video materi berkualitas di LMS kami kapan saja. Jika kamu mengambil Paket Complete, kamu mendapat tambahan bimbingan mentor untuk membantu pengerjaan proyek dan portofolio.",
  },
  {
    question: "Apa bedanya Paket Junior, Expert, dan Complete?",
    answer: "Junior untuk materi video tingkat dasar, Expert untuk materi video tingkat lanjutan (keduanya belajar mandiri). Complete adalah paket penuh berisi seluruh video, akses kelas bootcamp LMS, bimbingan mentor, dan pengerjaan portofolio.",
  },
  {
    question: "Berapa lama masa akses materinya?",
    answer: "Untuk Paket Junior dan Expert, kamu mendapat masa akses 6 bulan. Khusus Paket Complete, masa aksesmu adalah 1 tahun.",
  },
  {
    question: "Bagaimana cara pembayaran dan konfirmasi aksesnya?",
    answer: "Pembayaran dapat dilakukan melalui metode transfer yang tersedia. Setelah kamu melakukan pembayaran, admin kami akan memverifikasinya. Setelah dikonfirmasi, akses kelasmu akan terbuka di akun LMS.",
  },
  {
    question: "Apakah saya akan mendapat sertifikat dan portofolio?",
    answer: "Sertifikat dan bimbingan pembuatan portofolio tersedia untuk pendaftar Paket Complete.",
  },
  {
    question: "Apakah saya perlu laptop spesifikasi tinggi untuk ikut kelas ini?",
    answer: "Tidak perlu. Komputer standar yang bisa menjalankan browser dan code editor ringan sudah cukup untuk mulai belajar.",
  },
  {
    question: "Bagaimana kalau saya stuck dan butuh bantuan saat belajar?",
    answer: "Jika kamu mengambil Paket Complete, kamu akan mendapatkan bimbingan mentor. Kami tidak akan membiarkanmu bingung sendirian.",
  },
];

// ============================================
// WHATSAPP CONFIG
// ============================================
export const whatsappNumber = "6281399271717"; // [REAL DATA] 0813-9927-1717
export const getWhatsAppUrl = (programName?: string, locale?: string) => {
  const message = locale === "en"
    ? programName
      ? `Hello, I'm interested in the *${programName}* program at E17 Course. Could you share more information?`
      : `Hello, I'm interested in joining a program at E17 Course. Could you share more information?`
    : programName
    ? `Halo, saya tertarik dengan program *${programName}* di E17 Course. Mohon info lebih lanjut.`
    : `Halo, saya tertarik mendaftar program di E17 Course. Mohon info lebih lanjut.`;
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
};

// ============================================
// FORMATTING HELPERS
// ============================================
export const formatPrice = (price: number) => {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(price);
};

export const getDiscountPercent = (original: number, current: number) => {
  return Math.round(((original - current) / original) * 100);
};

export const useCasesData = [
  {
    icon: "GraduationCap",
    title: "Mahasiswa",
    description: "Lengkapi skill yang tidak diajarkan di kampus dengan praktik langsung.",
  },
  {
    icon: "Briefcase",
    title: "Profesional",
    description: "Tingkatkan kompetensi untuk promosi atau perpindahan karir yang lebih baik.",
  },
  {
    icon: "Laptop",
    title: "Freelancer",
    description: "Tambah portofolio dengan project nyata untuk menarik lebih banyak klien.",
  },
  {
    icon: "Compass",
    title: "Career Switcher",
    description: "Mulai dari nol hingga mahir dengan bimbingan mentor yang berpengalaman.",
  },
  {
    icon: "BookOpen",
    title: "Pelajar SMA/SMK",
    description: "Curi start belajar skill industri sebelum masuk dunia perkuliahan.",
  },
  {
    icon: "Building",
    title: "Tim Perusahaan",
    description: "Upskill tim Anda dengan materi terstruktur dan terpantau lewat dashboard.",
  },
];

export const featureShowcaseData = [
  {
    title: "Video Materi Berkualitas HD",
    description: "Belajar mandiri kapan saja dengan ratusan video materi yang direkam secara profesional.",
    points: [
      "Kualitas video dan audio jernih",
      "Materi selalu di-update secara berkala",
      "Akses penuh sesuai masa aktif paket (6 Bulan / 1 Tahun)"
    ],
    imageType: "video",
    align: "left"
  },
  {
    title: "Live Class via Zoom",
    description: "Interaksi langsung dengan instruktur profesional. Tanyakan hal yang membingungkan secara real-time.",
    points: [
      "Jadwal fleksibel (malam hari/weekend)",
      "Rekaman sesi tersedia di LMS",
      "Diskusi interaktif dengan peserta lain"
    ],
    imageType: "live",
    align: "right"
  },
  {
    title: "Dashboard Progress Belajar",
    description: "Pantau perkembangan belajar Anda dengan mudah. Sistem LMS kami terintegrasi secara otomatis.",
    points: [
      "Tracking penyelesaian modul",
      "Kumpulan nilai tugas dan kuis",
      "Akses instan setelah pembelian"
    ],
    imageType: "dashboard",
    align: "left"
  },
  {
    title: "Sertifikat Resmi",
    description: "Validasi skill Anda dengan sertifikat kelulusan yang diakui industri setelah menyelesaikan kelas.",
    points: [
      "Sertifikat digital dengan ID unik",
      "Dapat langsung diunggah ke LinkedIn",
      "Meningkatkan kredibilitas profesional Anda"
    ],
    imageType: "certificate",
    align: "right"
  }
];

export const testimonialsData: any[] = [];
