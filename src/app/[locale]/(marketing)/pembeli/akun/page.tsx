import React from "react";
import { redirect } from "next/navigation";
import { getMarketingSession } from "@/utils/marketing-auth";
import { getAccountAuthInfo, getBuyerProfile } from "@/lib/marketing-account.server";
import { getOwnedLearnerCards } from "@/lib/learner-cards.server";
import { summarizeAccountPackages } from "@/lib/account-packages";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import FooterSection from "@/components/marketing/sections/FooterSection";
import AccountFormClient from "./AccountFormClient";
import AccountPackagesCard from "./AccountPackagesCard";
import AccountSecurityClient from "./AccountSecurityClient";
import { localizedPath } from "@/lib/seo";

export default async function BuyerAccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const loginRedirect = `${localizedPath("/pembeli/login", locale)}?next=${encodeURIComponent(localizedPath("/pembeli/akun", locale))}`;
  const session = await getMarketingSession();

  if (!session.isLoggedIn || !session.userId) {
    redirect(loginRedirect);
  }

  const [profile, auth, cards] = await Promise.all([
    getBuyerProfile(),
    getAccountAuthInfo(),
    getOwnedLearnerCards(),
  ]);

  if (!profile || !auth || auth.userId !== profile.id) {
    // Fail-closed fallback if auth exists but record query fails
    redirect(loginRedirect);
  }

  const packagesOk = cards.success && cards.ownerId === auth.userId;
  const packages = packagesOk ? summarizeAccountPackages(cards) : [];

  return (
    <div className="min-h-screen bg-[var(--color-paper,#F8FAFC)] flex flex-col font-sans">
      <MarketingHeader
        isLoggedIn={session.isLoggedIn}
        purchasedProgramId={session.purchasedProgramId}
        userRole={session.role}
        hasLmsAccess={session.hasLmsAccess}
      />
      <main className="flex-1 pt-24 pb-16">
        <AccountFormClient
          initialProfile={profile}
          authEmail={auth.email}
          packages={<AccountPackagesCard items={packages} loadFailed={!packagesOk} />}
          security={<AccountSecurityClient auth={auth} />}
        />
      </main>
      <FooterSection />
    </div>
  );
}
