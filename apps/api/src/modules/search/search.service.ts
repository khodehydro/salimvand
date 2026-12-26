import { BadRequestException, Injectable } from '@nestjs/common';
import {
  scoreProductMatch,
  tokenizeSearchQuery,
  type ProductSearchFields,
} from '@salimvand/shared';
import { productSearchAndWhere, searchTokenAndWhere } from '../../common/search/prisma-search';
import { PrismaService } from '../../prisma.service';

const insensitive = (variant: string) => ({ contains: variant, mode: 'insensitive' as const });

/** How many token candidates to score before keeping the panel's top 8. */
const PRODUCT_CANDIDATE_LIMIT = 100;

type ProductCandidate = {
  id: string;
  name: string;
  code: string;
  partNumber: string | null;
  description: string | null;
  seoKeywords: string[];
  createdAt: Date;
  category: { name: string } | null;
  compatibilities: Array<{
    model: { name: string; make: { name: string } };
    trim: { name: string } | null;
  }>;
  inventoryItems: Array<{
    quantity: number;
    barcode: string | null;
    brand: { name: string } | null;
  }>;
};

function productSearchFields(product: ProductCandidate): ProductSearchFields {
  return {
    name: product.name,
    code: product.code,
    partNumber: product.partNumber,
    description: product.description,
    categoryName: product.category?.name,
    brandNames: product.inventoryItems.map((item) => item.brand?.name),
    barcodes: product.inventoryItems.map((item) => item.barcode),
    vehicleNames: product.compatibilities.flatMap((compat) => [
      `${compat.model.make.name} ${compat.model.name}`,
      compat.trim?.name,
    ]),
    keywords: product.seoKeywords ?? [],
  };
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Global panel search. Product matching is token-based and independent of
   * word order (see the shared `product-search` engine): every query token
   * must hit somewhere in the product fields, and the best-scoring hits —
   * exact codes first — fill the panel's eight slots.
   */
  async all(query: string) {
    const q = query.trim();
    if (q.length > 100) throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const tokens = tokenizeSearchQuery(q);
    if (!q || tokens.length === 0)
      return {
        ok: true,
        data: { products: [], customers: [], invoices: [], brands: [], locations: [] },
      };
    const [candidates, customers, invoices, brands, locations] = await Promise.all([
      this.prisma.product.findMany({
        where: { deletedAt: null, AND: productSearchAndWhere(tokens) },
        take: PRODUCT_CANDIDATE_LIMIT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          name: true,
          code: true,
          slug: true,
          partNumber: true,
          description: true,
          seoKeywords: true,
          createdAt: true,
          category: { select: { name: true } },
          compatibilities: {
            select: {
              model: { select: { name: true, make: { select: { name: true } } } },
              trim: { select: { name: true } },
            },
          },
          inventoryItems: {
            select: { quantity: true, barcode: true, brand: { select: { name: true } } },
          },
        },
      }),
      this.prisma.customer.findMany({
        where: {
          isActive: true,
          AND: searchTokenAndWhere(tokens, (variant) => [
            { name: insensitive(variant) },
            { mobile: { contains: variant } },
          ]),
        },
        take: 8,
        select: { id: true, name: true, mobile: true },
      }),
      this.prisma.invoice.findMany({
        where: {
          AND: searchTokenAndWhere(tokens, (variant) => [
            { number: insensitive(variant) },
            { customerName: insensitive(variant) },
            { customerMobile: { contains: variant } },
          ]),
        },
        take: 8,
        orderBy: { issuedAt: 'desc' },
        select: { id: true, number: true, customerName: true, total: true, paymentStatus: true },
      }),
      this.prisma.brand.findMany({
        where: {
          isActive: true,
          AND: searchTokenAndWhere(tokens, (variant) => [{ name: insensitive(variant) }]),
        },
        take: 8,
        select: { id: true, name: true },
      }),
      this.prisma.location.findMany({
        where: {
          AND: searchTokenAndWhere(tokens, (variant) => [
            { name: insensitive(variant) },
            { code: insensitive(variant) },
          ]),
        },
        take: 8,
        select: { id: true, name: true, code: true },
      }),
    ]);
    const products = (candidates as unknown as ProductCandidate[])
      .map((product) => ({
        product,
        score: scoreProductMatch(tokens, productSearchFields(product)),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const byDate =
          new Date(b.product.createdAt).getTime() - new Date(a.product.createdAt).getTime();
        if (byDate !== 0) return byDate;
        return a.product.id < b.product.id ? 1 : -1;
      })
      .slice(0, 8)
      .map((entry) => entry.product);
    return { ok: true, data: { products, customers, invoices, brands, locations } };
  }
}
