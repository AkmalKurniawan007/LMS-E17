# Graph Report - src  (2026-11-19)

## Corpus Check
- 278 files · ~239,809 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: .ico 1, .css 1)

## Summary
- 1425 nodes · 5086 edges · 55 communities (52 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 2 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Module Authoring & Commerce
- Midtrans Checkout & Webhook
- Marketing Auth & OAuth
- Public Portfolio & Certificates
- Manual Checkout Flow
- Duitku Callback Core
- Marketing Program Pages
- Class Reminders & Email
- Admin Batch Management
- Mentor Chat & Access
- Password Recovery
- Bundle Placement & Admin Payment
- Gateway Checkout Actions
- Duitku Checkout Server
- Video Access & Curriculum Admin
- Marketing Admin Actions
- Student Dashboard & Tiers
- Marketing Landing Sections
- Admin Sessions & Grades
- Students & BNSP Assignments
- Marketing Leads CRM
- Session & Root Layout
- Checkout Routing & Admin Orders
- BNSP Assessment
- Checkout Confirmation
- Duitku Webhook Fulfillment
- Batch Detail & Tier Updates
- Student Assignment Submission
- i18n Routing & Header
- Audit & System Settings
- Internal User Management
- Mentor Assignment Grading
- Mentor Project Grading
- Marketing Pricing Data
- Buyer Account Profile
- Auth Layout & Manual Access
- LMS Layout & Navigation
- Duitku Validation
- In-App Notifications
- Admin Helpdesk
- Mentor Management
- Admin Reports & Dates
- Mentor Helpdesk
- Portfolio Review Detail
- Student Helpdesk
- Learner Cards & My Classes
- Admin Programs
- Enrollment Authority
- Broadcast
- Admin Portfolios
- Mentor Portfolio Review
- Marketing Order Stats
- Tier Mapping
- Learning Material Viewer

## God Nodes (most connected - your core abstractions)
1. `createClient()` - 199 edges
2. `Button` - 127 edges
3. `createClient()` - 91 edges
4. `createAdminClient()` - 85 edges
5. `verifyMarketingAdmin()` - 59 edges
6. `isEnrollmentTier()` - 52 edges
7. `logAction()` - 38 edges
8. `Input` - 33 edges
9. `isValidUuid()` - 31 edges
10. `CheckoutForm()` - 29 edges

## Surprising Connections (you probably didn't know these)
- `submitMarketingLead()` --calls--> `createClient()`  [EXTRACTED]
  app/(lms)/(dashboard)/admin/marketing/leads-actions.ts → utils/supabase/server.ts
- `deleteProgram()` --calls--> `createClient()`  [EXTRACTED]
  app/(lms)/(dashboard)/admin/programs/actions.ts → utils/supabase/server.ts
- `getGatewayPaymentAction()` --calls--> `getGatewayPayment()`  [EXTRACTED]
  app/[locale]/(marketing)/checkout/actions.ts → lib/payments/duitku-checkout.server.ts
- `cancelGatewayCheckoutAction()` --calls--> `cancelGatewayCheckout()`  [EXTRACTED]
  app/[locale]/(marketing)/checkout/actions.ts → lib/payments/duitku-checkout.server.ts
- `getMyNotifications()` --calls--> `createClient()`  [EXTRACTED]
  app/actions/notification-actions.ts → utils/supabase/server.ts

## Import Cycles
- None detected.

## Communities (55 total, 3 thin omitted)

### Community 0 - "Module Authoring & Commerce"
Cohesion: 0.06
Nodes (86): AdminActionResult, AdminModuleWithLessons, archiveCourseModuleAction(), archiveCourseModuleLessonAction(), createCourseModuleAction(), CreateCourseModuleInput, createCourseModuleLessonAction(), CreateCourseModuleLessonInput (+78 more)

### Community 1 - "Midtrans Checkout & Webhook"
Cohesion: 0.07
Nodes (84): POST(), runtime, cancelMidtransCheckoutAction(), assertMidtransCheckoutConfig(), getMidtransCheckoutConfig(), issued, MidtransCheckoutConfig, argsFor() (+76 more)

### Community 2 - "Marketing Auth & OAuth"
Cohesion: 0.07
Nodes (69): GET(), GET(), GET(), resolveServerRedirectOrigin(), GET(), login(), initialState, LoginForm() (+61 more)

### Community 3 - "Public Portfolio & Certificates"
Cohesion: 0.05
Nodes (72): getMyPortfolioPublicationStatusAction(), setMyPortfolioPublicationOptInAction(), getAdminPortfolioTargetStatusAction(), setAdminPortfolioSuspensionAction(), ProfileSettingsPage(), PublicPortfolioPage(), DetailRow(), VerifyCertificatePage() (+64 more)

### Community 4 - "Manual Checkout Flow"
Cohesion: 0.07
Nodes (60): cancelCheckoutOrder(), createCheckoutOrder(), getCheckoutPaymentAccounts(), getOrderForPayment(), getUserPendingOrder(), isCanonicalCheckoutOrder(), uploadPaymentProof(), confirmModularOrder() (+52 more)

### Community 5 - "Duitku Callback Core"
Cohesion: 0.09
Nodes (41): getDuitkuCheckoutConfig(), getKnownChannelsMap(), CallbackBodyInput, CallbackResultStatus, checkTransactionStatus(), CheckTransactionStatusInput, CheckTransactionStatusResult, computeCallbackSignature() (+33 more)

### Community 6 - "Marketing Program Pages"
Cohesion: 0.12
Nodes (25): clearSessionActivity(), getActiveMarketingPrograms(), MarketingCurriculumItem, BelajarMandiriLandingPage(), BelajarMandiriPageProps, ResolvedProgram, KurikulumPage(), Home() (+17 more)

### Community 7 - "Class Reminders & Email"
Cohesion: 0.10
Nodes (28): getTodayScheduledClassesWithStatus(), getTodayWibDateString(), sendDailyClassReminders(), GET(), handleCronTrigger(), POST(), AdminDashboardPage(), MentorDashboardClient() (+20 more)

### Community 8 - "Admin Batch Management"
Cohesion: 0.11
Nodes (25): AdminCreateBatchPage(), CreateBatchForm(), AdminBatchesPage(), AdminCertificatesPage(), Certificate, ProgramCurriculumBuilder(), Session, AdminAttendanceRecapPage() (+17 more)

### Community 9 - "Mentor Chat & Access"
Cohesion: 0.13
Nodes (28): ChatMessage, ChatRoom, createDirectMessageRoom(), getAvailableStudentsForMentor(), getChatRooms(), getRoomMessages(), sendMessage(), MentorMessagesPage() (+20 more)

### Community 10 - "Password Recovery"
Cohesion: 0.20
Nodes (26): resetPassword(), ForgotPasswordForm(), ForgotPasswordPage(), updatePassword(), metadata, UpdatePasswordPage(), UpdatePasswordForm(), ambiguousReturn() (+18 more)

### Community 11 - "Bundle Placement & Admin Payment"
Cohesion: 0.16
Nodes (26): listBundlePlacementBatchesAction(), placeCheckoutBundleAction(), getAdminMidtransPaymentAction(), reconcileMidtransPaymentAction(), OrderItem, MidtransAdminPanel(), mutate(), MidtransPaymentPanel() (+18 more)

### Community 12 - "Gateway Checkout Actions"
Cohesion: 0.09
Nodes (28): cancelGatewayCheckoutAction(), CreateMidtransCheckoutInput, getGatewayPaymentAction(), reconcileGatewayPaymentAction(), GatewayPaymentPanel(), canUseInstructionsNow(), copyVa(), reconcile() (+20 more)

### Community 13 - "Duitku Checkout Server"
Cohesion: 0.30
Nodes (30): bindConfig(), cancelGatewayCheckout(), clock(), config(), createGatewayCheckout(), creation(), failed(), getGatewayPayment() (+22 more)

### Community 14 - "Video Access & Curriculum Admin"
Cohesion: 0.16
Nodes (28): getUserVideoAccess(), revokeVideoAccess(), addCurriculumItem(), createMarketingProgram(), deleteCurriculumItem(), deleteMarketingProgram(), getAllLmsPrograms(), getAllMarketingPrograms() (+20 more)

### Community 15 - "Marketing Admin Actions"
Cohesion: 0.13
Nodes (26): checkoutInFlightUsers, createPaymentAccount(), deletePaymentAccount(), getActivePaymentAccounts(), getAllMarketingContent(), getAllPaymentAccounts(), getMarketingSection(), getMyVideoAccess() (+18 more)

### Community 16 - "Student Dashboard & Tiers"
Cohesion: 0.13
Nodes (21): SiswaDashboardClient(), CoursesContent(), SiswaCoursesPage(), revalidate, SiswaDashboardPage(), BnspLockedBanner(), BnspLockedBannerProps, UPGRADE_URL (+13 more)

### Community 17 - "Marketing Landing Sections"
Cohesion: 0.17
Nodes (17): FAQData, faqData, whatsappNumber, MarketingView(), Benefit, BenefitCard(), BenefitsSection(), FAQItem() (+9 more)

### Community 18 - "Admin Sessions & Grades"
Cohesion: 0.15
Nodes (11): CertificateManagerProps, AdminSessionDetailPage(), AdminGradesPage(), StudentGrade, MentorBatchDetailPage(), MentorSessionDetailPage(), QuizBuilderClient(), MentorBatchesPage() (+3 more)

### Community 19 - "Students & BNSP Assignments"
Cohesion: 0.26
Nodes (13): addManualStudent(), SiswaAssignmentLayout(), dynamic, SiswaBnspPage(), SiswaProjectLayout(), getBnspQuizQuestions(), submitBnspQuiz(), SiswaQuizLayout() (+5 more)

### Community 20 - "Marketing Leads CRM"
Cohesion: 0.15
Nodes (17): deleteLead(), getMarketingLeads(), MarketingLead, MarketingLeadCrm, submitMarketingLead(), updateLeadNotes(), updateLeadStatus(), LeadsClientPage() (+9 more)

### Community 21 - "Session & Root Layout"
Cohesion: 0.16
Nodes (15): touchSession(), archivo, jetbrainsMono, metadata, plusJakarta, RootLayout(), recordPageView(), PageTracker() (+7 more)

### Community 22 - "Checkout Routing & Admin Orders"
Cohesion: 0.19
Nodes (21): CheckoutOrder, getAllOrders(), AdminOrdersPage(), formatPrice(), OrderModal(), handleCanonicalReconcile(), StatCard(), STATUS_MAP (+13 more)

### Community 23 - "BNSP Assessment"
Cohesion: 0.18
Nodes (17): assessBnspStudent(), AssessBnspStudentPayload, BnspBatchOption, BnspStudentDetail, BnspTaskSubmissionDetail, getBnspStudentsForBatch(), AdminBnspPage(), dynamic (+9 more)

### Community 24 - "Checkout Confirmation"
Cohesion: 0.11
Nodes (17): confirmCheckoutOrder(), ALLOWED_STATUS_TRANSITIONS, CANONICAL_ENROLLMENT_TIERS, CANONICAL_VIDEO_TIERS, ClassifiedReceipt, classifyConfirmationReceipt(), ConfirmationOutcome, ConfirmCheckoutOrderResult (+9 more)

### Community 25 - "Duitku Webhook Fulfillment"
Cohesion: 0.16
Nodes (18): DuitkuWebhookDependencies, getDuitkuWebhookConfig(), handleDuitkuWebhook(), POST(), readBoundedRequestBody(), DuitkuCheckoutDeps, fulfillDuitkuOrder(), FulfillDuitkuOrderOptions (+10 more)

### Community 26 - "Batch Detail & Tier Updates"
Cohesion: 0.15
Nodes (14): CertificateManager(), AdminBatchDetailPage(), updateStudentTier(), BulkImportResult, getActiveBatches(), processBulkImport(), AdminBulkImportPage(), BatchOption (+6 more)

### Community 27 - "Student Assignment Submission"
Cohesion: 0.32
Nodes (14): AssignmentSubmissionPage(), ClockIcon(), submitBnspTask(), MessageSquare(), SiswaAssignmentsPage(), MessageSquare(), SiswaProjectsPage(), ProjectSubmissionPage() (+6 more)

### Community 28 - "i18n Routing & Header"
Cohesion: 0.19
Nodes (11): BuyerPortfolioPublicationPage(), HeroSection(), ProgramTrackCard(), getPathname, Link, redirect, routing, usePathname (+3 more)

### Community 29 - "Audit & System Settings"
Cohesion: 0.17
Nodes (12): AuditPage(), defaultSettings, getSettings(), SystemSettings, updateSettings(), AdminSettingsPage(), loadSettings(), Tab (+4 more)

### Community 30 - "Internal User Management"
Cohesion: 0.26
Nodes (16): assignBatchesToMentor(), createInternalUser(), getAdminAndMentorUsers(), revokeUserAccess(), updateUserRole(), AdminUsersPage(), User, createPortfolio() (+8 more)

### Community 31 - "Mentor Assignment Grading"
Cohesion: 0.21
Nodes (15): formatDateTime(), formatRelativeTime(), getMentorSubmissions(), getSubmissionDetail(), gradeSubmission(), SubmissionDetail, SubmissionItem, AssignmentDetailClient() (+7 more)

### Community 32 - "Mentor Project Grading"
Cohesion: 0.21
Nodes (15): formatDateTime(), formatRelativeTime(), getMentorSubmissions(), getSubmissionDetail(), gradeSubmission(), SubmissionDetail, SubmissionItem, dynamic (+7 more)

### Community 33 - "Marketing Pricing Data"
Cohesion: 0.18
Nodes (16): CurriculumVideo, featureShowcaseData, formatPrice(), getDiscountPercent(), PricingTier, ProgramData, testimonialsData, useCasesData (+8 more)

### Community 34 - "Buyer Account Profile"
Cohesion: 0.30
Nodes (11): AccountFormClient(), AccountFormClientProps, handleGetProfile(), handleUpdateProfile(), BuyerAccountPage(), BuyerProfileActionResult, BuyerProfileDTO, BuyerProfileUpdateReceipt (+3 more)

### Community 35 - "Auth Layout & Manual Access"
Cohesion: 0.19
Nodes (6): backgrounds, BackgroundSlider(), AuthLayout(), ChatHistoryClient(), ChatHistoryClientProps, BuyerChatHistoryPage()

### Community 36 - "LMS Layout & Navigation"
Cohesion: 0.27
Nodes (10): checkAndSyncStudentRole(), LmsLayout(), Sidebar(), SidebarProps, UserRole, Topbar(), TopbarProps, filterAndSortValidEnrollmentTiers() (+2 more)

### Community 37 - "Duitku Validation"
Cohesion: 0.18
Nodes (12): BINDING_KEYS, checkBinding(), date(), instant(), INTENT_COLUMNS, INVOICE_COLUMNS, invoiceStates, ITEM_COLUMNS (+4 more)

### Community 38 - "In-App Notifications"
Cohesion: 0.31
Nodes (8): getMyNotifications(), InAppNotification, markAllNotificationsAsRead(), markNotificationAsRead(), NotificationBell(), NotificationBellProps, NotificationItem, isSafeActionUrl()

### Community 39 - "Admin Helpdesk"
Cohesion: 0.40
Nodes (7): getAllTickets(), replyToTicketAsAdmin(), resolveTicket(), AdminHelpdeskClient(), TicketData, TicketStatus, HelpdeskPage()

### Community 40 - "Mentor Management"
Cohesion: 0.38
Nodes (7): assignBatchesToMentor(), createMentorAccount(), getMentorDetailWithStats(), removeMentor(), MentorDetailPage(), AdminMentorsPage(), Mentor

### Community 41 - "Admin Reports & Dates"
Cohesion: 0.36
Nodes (7): AdminReportsPage(), StatCard(), daysInMonth(), formatAdminCertificateDateLong(), formatAdminCertificateDateShort(), isLeapYear(), parseAdminCertificateDate()

### Community 42 - "Mentor Helpdesk"
Cohesion: 0.40
Nodes (7): createTicket(), getMentorTickets(), replyToTicket(), MentorHelpdeskClient(), TicketData, TicketStatus, MentorHelpdeskPage()

### Community 43 - "Portfolio Review Detail"
Cohesion: 0.24
Nodes (5): MOCK_PORTFOLIO, fadeInUp, ProgramContentViewProps, staggerContainer, ProgramCurriculumGallery()

### Community 44 - "Student Helpdesk"
Cohesion: 0.40
Nodes (7): createTicket(), getMentorTickets(), replyToTicket(), SiswaHelpdeskClient(), TicketData, TicketStatus, SiswaHelpdeskPage()

### Community 45 - "Learner Cards & My Classes"
Cohesion: 0.38
Nodes (8): getOwnedMidtransPaymentAction(), getOwnedLearnerCardsAction(), data(), getOwnedLearnerCards(), live(), sourceRows(), uuid(), getOwnedMidtransPayment()

### Community 46 - "Admin Programs"
Cohesion: 0.42
Nodes (6): createProgram(), deleteProgram(), updateProgram(), AdminProgramsPage(), ProgramsClient(), ProgramType

### Community 47 - "Enrollment Authority"
Cohesion: 0.42
Nodes (8): getAvailableStudentsForMentorSession(), Client, data(), effectiveEnrollmentTier(), Enrollment, parsedTier(), serviceEffectiveEnrollmentTier(), uuid()

### Community 48 - "Broadcast"
Cohesion: 0.46
Nodes (6): BroadcastHistory, getBatches(), getBroadcastHistory(), sendBroadcast(), BroadcastHistory, BroadcastPage()

### Community 49 - "Admin Portfolios"
Cohesion: 0.62
Nodes (5): AdminPortfolio, deletePortfolioAdmin(), getAllPortfolios(), toggleShowcase(), AdminPortfoliosPage()

### Community 50 - "Mentor Portfolio Review"
Cohesion: 0.67
Nodes (4): getPendingPortfolios(), PendingPortfolio, reviewPortfolio(), MentorPortfolioReviewPage()

### Community 51 - "Marketing Order Stats"
Cohesion: 0.70
Nodes (4): getOrderStats(), formatPrice(), MarketingDashboardPage(), StatCard()

## Knowledge Gaps
- **1 isolated node(s):** `RFC-4122`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 282 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `createClient()` connect `Marketing Admin Actions` to `Module Authoring & Commerce`, `Midtrans Checkout & Webhook`, `Marketing Auth & OAuth`, `Public Portfolio & Certificates`, `Manual Checkout Flow`, `Marketing Program Pages`, `Class Reminders & Email`, `Mentor Chat & Access`, `Password Recovery`, `Bundle Placement & Admin Payment`, `Duitku Checkout Server`, `Video Access & Curriculum Admin`, `Student Dashboard & Tiers`, `Students & BNSP Assignments`, `Marketing Leads CRM`, `Session & Root Layout`, `Checkout Routing & Admin Orders`, `BNSP Assessment`, `Batch Detail & Tier Updates`, `Student Assignment Submission`, `i18n Routing & Header`, `Audit & System Settings`, `Internal User Management`, `Mentor Assignment Grading`, `Mentor Project Grading`, `Buyer Account Profile`, `Auth Layout & Manual Access`, `LMS Layout & Navigation`, `In-App Notifications`, `Admin Helpdesk`, `Mentor Helpdesk`, `Student Helpdesk`, `Learner Cards & My Classes`, `Admin Programs`, `Enrollment Authority`, `Broadcast`, `Admin Portfolios`, `Mentor Portfolio Review`, `Marketing Order Stats`, `Learning Material Viewer`?**
  _High betweenness centrality (0.191) - this node is a cross-community bridge._
- **What connects `RFC-4122` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `Module Authoring & Commerce` be split into smaller, more focused modules?**
  _Cohesion score 0.05916305916305916 - nodes in this community are weakly interconnected._
- **Why does `Button` connect `Admin Batch Management` to `Module Authoring & Commerce`, `Marketing Auth & OAuth`, `Public Portfolio & Certificates`, `Manual Checkout Flow`, `Class Reminders & Email`, `Password Recovery`, `Bundle Placement & Admin Payment`, `Video Access & Curriculum Admin`, `Marketing Admin Actions`, `Student Dashboard & Tiers`, `Admin Sessions & Grades`, `Students & BNSP Assignments`, `Checkout Routing & Admin Orders`, `BNSP Assessment`, `Batch Detail & Tier Updates`, `Student Assignment Submission`, `Audit & System Settings`, `Internal User Management`, `LMS Layout & Navigation`, `Admin Helpdesk`, `Mentor Management`, `Admin Reports & Dates`, `Mentor Helpdesk`, `Student Helpdesk`, `Admin Programs`, `Broadcast`, `Admin Portfolios`, `Mentor Portfolio Review`, `Learning Material Viewer`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Should `Midtrans Checkout & Webhook` be split into smaller, more focused modules?**
  _Cohesion score 0.06853303471444569 - nodes in this community are weakly interconnected._
- **Why does `createAdminClient()` connect `Students & BNSP Assignments` to `Module Authoring & Commerce`, `Midtrans Checkout & Webhook`, `Public Portfolio & Certificates`, `Manual Checkout Flow`, `Class Reminders & Email`, `Admin Batch Management`, `Mentor Chat & Access`, `Duitku Checkout Server`, `Video Access & Curriculum Admin`, `Marketing Admin Actions`, `Marketing Leads CRM`, `BNSP Assessment`, `Checkout Confirmation`, `Duitku Webhook Fulfillment`, `Batch Detail & Tier Updates`, `Student Assignment Submission`, `Internal User Management`, `Mentor Management`, `Enrollment Authority`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Should `Marketing Auth & OAuth` be split into smaller, more focused modules?**
  _Cohesion score 0.07465667915106117 - nodes in this community are weakly interconnected._