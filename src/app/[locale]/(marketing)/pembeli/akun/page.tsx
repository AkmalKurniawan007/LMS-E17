import React from "react";
import { redirect } from "next/navigation";
import { getMarketingSession } from "@/utils/marketing-auth";
import { getBuyerProfile } from "@/lib/marketing-account.server";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import FooterSection from "@/components/marketing/sections/FooterSection";
import AccountFormClient from "./AccountFormClient";

export default async function BuyerAccountPage() {
  const session = await getMarketingSession();

  if (!session.isLoggedIn || !session.userId) {
    redirect("/pembeli/login?next=/pembeli/akun");
  }

  const profile = await getBuyerProfile();

  if (!profile) {
    // Fail-closed fallback if auth exists but record query fails
    redirect("/pembeli/login?next=/pembeli/akun");
  }

  return (
    <div className="min-h-screen bg-[var(--color-paper,#F8FAFC)] flex flex-col font-sans">
      <MarketingHeader
        isLoggedIn={session.isLoggedIn}
        purchasedProgramId={session.purchasedProgramId}
        userRole={session.role}
        hasLmsAccess={session.hasLmsAccess}
      />
      <main className="flex-1 pt-24 pb-16">
        <AccountFormClient initialProfile={profile} />
      </main>
      <FooterSection />
    </div>
  );
}
