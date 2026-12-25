import type { Metadata } from 'next';
import { InvoiceDocument, InvoiceUnavailable } from '../../InvoiceDocument';
import { buildInvoiceShareMetadata, fetchPublicInvoice, siteBaseUrl } from '../../invoice-share';

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const base = siteBaseUrl();
  const invoice = await fetchPublicInvoice(`/public/invoices/${encodeURIComponent(token)}`);
  return buildInvoiceShareMetadata({
    invoice,
    shareUrl: `${base}/invoice/${encodeURIComponent(token)}`,
    base,
  });
}

export default async function InvoicePage({ params }: Props) {
  const { token } = await params;
  const api = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
  const siteUrl = siteBaseUrl();
  const invoice = await fetchPublicInvoice(`/public/invoices/${encodeURIComponent(token)}`);
  if (!invoice) return <InvoiceUnavailable />;
  return (
    <InvoiceDocument
      invoice={invoice}
      pdfHref={`${api}/public/invoices/${encodeURIComponent(token)}/pdf`}
      shareUrl={`${siteUrl}/invoice/${encodeURIComponent(token)}`}
    />
  );
}
