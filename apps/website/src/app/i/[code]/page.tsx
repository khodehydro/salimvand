import type { Metadata } from 'next';
import { InvoiceDocument, InvoiceUnavailable } from '../../InvoiceDocument';
import { buildInvoiceShareMetadata, fetchPublicInvoice, siteBaseUrl } from '../../invoice-share';

type Props = { params: Promise<{ code: string }> };

/** Short public link (`/i/<code>`) — same document, short-code endpoint. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const base = siteBaseUrl();
  const invoice = await fetchPublicInvoice(`/public/invoices/short/${encodeURIComponent(code)}`);
  return buildInvoiceShareMetadata({
    invoice,
    shareUrl: `${base}/i/${encodeURIComponent(code)}`,
    base,
  });
}

export default async function ShortInvoicePage({ params }: Props) {
  const { code } = await params;
  const api = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
  const siteUrl = siteBaseUrl();
  const invoice = await fetchPublicInvoice(`/public/invoices/short/${encodeURIComponent(code)}`);
  if (!invoice) return <InvoiceUnavailable />;
  return (
    <InvoiceDocument
      invoice={invoice}
      pdfHref={`${api}/public/invoices/short/${encodeURIComponent(code)}/pdf`}
      shareUrl={`${siteUrl}/i/${encodeURIComponent(code)}`}
    />
  );
}
