import {NextIntlClientProvider} from 'next-intl';
import {getMessages} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {routing} from '@/i18n/routing';
import PageTracker from '@/components/marketing/PageTracker';
import MotionPreferences from '@/components/marketing/MotionPreferences';

export default async function LocaleLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{locale: string}>;
}) {
  const {locale} = await params;
  
  // Ensure that the incoming `locale` is valid
  if (!routing.locales.includes(locale as any)) {
    notFound();
  }
 
  // Providing all messages to the client
  // side is the easiest way to get started
  const messages = await getMessages();
 
  return (
    <NextIntlClientProvider messages={messages}>
      {/* Pelacak page view hanya untuk halaman marketing (bukan LMS/admin). */}
      <PageTracker />
      <MotionPreferences>{children}</MotionPreferences>
    </NextIntlClientProvider>
  );
}
