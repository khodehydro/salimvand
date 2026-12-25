import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PARTNER_PORTAL_VISIBLE } from '../partner-portal';
import { PublicSubHeader, PublicFooter } from '../PublicSubHeader';
import { WholesalePortalClient } from './WholesalePortalClient';

export const metadata: Metadata = {
  title: 'پنل همکاران و تعمیرکاران | فروشگاه سلیم‌وند',
  description: 'ورود همکاران و تعمیرکاران برای مشاهده قیمت‌های اختصاصی و ثبت سفارش مستقیم از موبایل',
  robots: { index: false, follow: true },
  alternates: { canonical: 'https://salimvand.ir/wholesale' },
};

export default function WholesalePortalPage() {
  if (!PARTNER_PORTAL_VISIBLE) notFound();
  return (
    <main className="shell">
      <PublicSubHeader context="پنل همکاران و تعمیرکاران" />
      <section className="catalog">
        <WholesalePortalClient />
      </section>
      <PublicFooter />
    </main>
  );
}
