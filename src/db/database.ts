import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AdminNotification,
  AdminStaffUser,
  AnalyticsEvent,
  AuditLog,
  Category,
  Country,
  Customer,
  CustomerCommunication,
  LandingPageConfig,
  LandingVersion,
  Order,
  OrderOnboardingEntry,
  Product,
  ProductBadge,
  SiteSettings,
  StaffTask,
  SupportInquiry,
} from '../types/marketplace.js';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_COUNTRIES,
  DEFAULT_PRODUCTS,
  DEFAULT_SITE_SETTINGS,
} from './seed.js';

export const MIN_SERVICE_PRICE_EUR = 115;

export interface UniversityRecord {
  id: string;
  country: string;
  countryTotalUniv: number;
  name: string;
  website: string;
  type: string;
  scienceSubjects: number;
  commerceSubjects: number;
  artsSubjects: number;
  engineeringSubjects: number;
  tuitionFees: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoTestimonialRecord {
  id: string;
  studentName: string;
  location: string;
  university: string;
  program: string;
  quote: string;
  rating: number;
  videoUrl: string;
  posterUrl: string;
  videoType: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServicePackageRecord {
  id: string;
  name: string;
  priceEur: number;
  advisorCommission: number;
  targetProgram: string;
  description: string;
  inclusions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DirectoryUserRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  assignedAgentId: string;
  assignedAgentName: string;
  assignedAgentEmail: string;
  assignedAgentPhone: string;
  specializationTrack: string;
  advisorCommission: number;
  capacity: number;
  status: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentApplicationRecord {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  nationality: string;
  targetCountry: string;
  serviceTrack: string;
  program: string;
  level: string;
  intake: string;
  status: string;
  assignedAgentId: string;
  assignedAgentName: string;
  assignedAgentEmail: string;
  assignedAgentPhone: string;
  adminNotes: string;
  adminPrivateNotes: string;
  serviceFee: string;
  requiredDepositAmount: string;
  customDueAmount: string;
  paymentDueDate: string;
  depositStatus: string;
  advisorCommission: string;
  payoutStatus: string;
  deposits: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  stepCustomData: Record<string, Record<string, unknown>>;
  stepCompletionTrail: number[];
  submittedAt: string;
  updatedAt: string;
}

export interface UserDocumentRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  docType: string;
  fileName: string;
  mimeType: string;
  base64: string;
  sizeKb: number;
  legalizationState: string;
  notesFromAdmin: string;
  assignedBySuperAdmin: boolean;
  uploadedAt: string;
  updatedAt: string;
}

export function getEffectiveProductPrice(product: Pick<Product, 'priceEur' | 'discountPriceEur' | 'countryPrices'>, countrySlug?: string): number {
  if (countrySlug && product.countryPrices && Number.isFinite(Number(product.countryPrices[countrySlug])) && Number(product.countryPrices[countrySlug]) > 0) {
    return Number(product.countryPrices[countrySlug]);
  }
  if (product.discountPriceEur != null && Number.isFinite(Number(product.discountPriceEur)) && Number(product.discountPriceEur) > 0 && Number(product.discountPriceEur) < Number(product.priceEur)) {
    return Number(product.discountPriceEur);
  }
  return Number(product.priceEur || MIN_SERVICE_PRICE_EUR);
}

export interface MarketplaceDatabase {
  db: DatabaseSync;
  dbPath: string;
  close(): void;
  getMinServicePriceEur(): number;
  listCountries(includeInactive?: boolean): Country[];
  getCountryBySlug(slug: string, includeInactive?: boolean): Country | null;
  upsertCountry(country: Partial<Country> & { slug: string; name: string }): Country;
  deleteCountry(slug: string): boolean;
  listCategories(includeInactive?: boolean): Category[];
  getCategoryById(id: string): Category | null;
  upsertCategory(category: Partial<Category> & { name: string }): Category;
  deleteCategory(id: string): boolean;
  listProducts(filters?: {
    includeUnpublished?: boolean;
    includeArchived?: boolean;
    countrySlug?: string;
    categorySlug?: string;
    search?: string;
    featuredOnly?: boolean;
    packagesOnly?: boolean;
  }): Product[];
  getProductBySlug(slug: string, includeUnpublished?: boolean): Product | null;
  getProductById(id: string): Product | null;
  upsertProduct(product: Partial<Product> & { name: string }): Product;
  reorderProducts(orderedIds: string[]): void;
  duplicateProduct(id: string): Product | null;
  archiveProduct(id: string, archived: boolean): Product | null;
  deleteProduct(id: string): { deleted: boolean; hasOrders?: boolean; orderCount?: number };
  createOrder(input: Omit<Order, 'id' | 'orderRef' | 'onboardingToken' | 'createdAt' | 'updatedAt' | 'receiptSentAt'>): Order;
  getOrderByRef(orderRef: string): Order | null;
  getOrderByStripeSessionId(sessionId: string): Order | null;
  findRecentPendingOrderByEmailAndLink(email: string, paymentLinkUrl?: string): Order | null;
  listOrders(filters?: {
    paymentStatus?: string;
    deliveryStatus?: string;
    countrySlug?: string;
    search?: string;
  }): Order[];
  updateOrder(orderRef: string, patch: Partial<Order>): Order | null;
  addOrderOnboardingEntry(entry: Omit<OrderOnboardingEntry, 'id' | 'createdAt'>): OrderOnboardingEntry;
  listOrderOnboardingEntries(orderRef: string): OrderOnboardingEntry[];
  getSiteSettings(): SiteSettings;
  updateSiteSettings(patch: Partial<SiteSettings>): SiteSettings;
  recordWebhookEvent(stripeEventId: string, eventType: string, status: string, payloadSummary: string): boolean;
  hasWebhookEvent(stripeEventId: string): boolean;
  listWebhookEvents(limit?: number): Array<{ id: string; stripeEventId: string; eventType: string; status: string; payloadSummary: string; processedAt: string }>;
  trackAnalyticsEvent(ev: Omit<AnalyticsEvent, 'id' | 'createdAt'>): AnalyticsEvent;
  getAnalyticsSummary(): {
    totalEvents: number;
    eventCounts: Record<string, number>;
    topCountries: Array<{ countrySlug: string; views: number }>;
    topProducts: Array<{ productSlug: string; views: number; buyClicks: number }>;
    recentEvents: AnalyticsEvent[];
  };
  addAuditLog(log: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog;
  listAuditLogs(limit?: number): AuditLog[];
  hasAdminCredential(): boolean;
  getAdminCredential(email: string): { email: string; passwordHash: string; role: string; updatedAt: string } | null;
  claimFirstAdminCredential(email: string, passwordHash: string, role?: string): boolean;
  upsertAdminCredential(email: string, passwordHash: string, role?: string): void;
  listCustomers(filters?: { search?: string; countrySlug?: string; tag?: string }): Customer[];
  getCustomerById(id: string): Customer | null;
  getCustomerByEmail(email: string): Customer | null;
  upsertCustomer(input: Partial<Customer> & { email: string }): Customer;
  recalculateCustomerStats(email: string): Customer | null;
  addCustomerCommunication(input: Omit<CustomerCommunication, 'id' | 'createdAt'>): CustomerCommunication;
  listCustomerCommunications(customerId: string): CustomerCommunication[];
  createAdminNotification(input: Omit<AdminNotification, 'id' | 'read' | 'createdAt'>): AdminNotification;
  listAdminNotifications(limit?: number): { notifications: AdminNotification[]; unreadCount: number };
  markNotificationRead(id: string): boolean;
  markAllNotificationsRead(): void;
  createSupportInquiry(input: Omit<SupportInquiry, 'id' | 'status' | 'staffReply' | 'createdAt' | 'updatedAt'>): SupportInquiry;
  listSupportInquiries(filters?: { status?: string; type?: string; search?: string }): SupportInquiry[];
  updateSupportInquiry(id: string, patch: Partial<Pick<SupportInquiry, 'status' | 'staffReply'>>): SupportInquiry | null;
  saveLandingVersion(label: string, createdBy: string, landingPage: LandingPageConfig): LandingVersion;
  listLandingVersions(limit?: number): LandingVersion[];
  getLandingVersion(id: string): LandingVersion | null;
  listStaffUsers(): AdminStaffUser[];
  getStaffUserByEmail(email: string): (AdminStaffUser & { passwordHash: string }) | null;
  upsertStaffUser(input: Partial<AdminStaffUser> & { email: string; fullName: string; role: AdminStaffUser['role'] } & { passwordHash?: string }): AdminStaffUser;
  deleteStaffUser(id: string): boolean;
  listStaffTasks(): StaffTask[];
  upsertStaffTask(input: Partial<StaffTask> & { title: string }): StaffTask;
  deleteStaffTask(id: string): boolean;
  listUniversities(filters?: { country?: string; type?: string; search?: string }): UniversityRecord[];
  upsertUniversity(input: Partial<UniversityRecord> & { name: string }): UniversityRecord;
  deleteUniversity(id: string): boolean;
  listVideoTestimonials(): VideoTestimonialRecord[];
  upsertVideoTestimonial(input: Partial<VideoTestimonialRecord> & { studentName: string; videoUrl: string }): VideoTestimonialRecord;
  deleteVideoTestimonial(id: string): boolean;
  listServicePackages(): ServicePackageRecord[];
  upsertServicePackage(input: Partial<ServicePackageRecord> & { name: string }): ServicePackageRecord;
  deleteServicePackage(id: string): boolean;
  listDirectoryUsers(): DirectoryUserRecord[];
  getDirectoryUserById(id: string): DirectoryUserRecord | null;
  upsertDirectoryUser(input: Partial<DirectoryUserRecord>): DirectoryUserRecord;
  deleteDirectoryUser(id: string): boolean;
  listStudentApplications(): StudentApplicationRecord[];
  getStudentApplicationById(id: string): StudentApplicationRecord | null;
  upsertStudentApplication(input: Partial<StudentApplicationRecord> & { id: string }): StudentApplicationRecord;
  deleteStudentApplication(id: string): boolean;
  listUserDocuments(userId?: string): UserDocumentRecord[];
  getUserDocumentById(id: string): UserDocumentRecord | null;
  upsertUserDocument(input: Partial<UserDocumentRecord> & { userId: string }): UserDocumentRecord;
  updateUserDocumentLegalization(id: string, legalizationState: string): UserDocumentRecord | null;
  deleteUserDocument(id: string): boolean;
  exportDatabaseSnapshot(): Record<string, unknown>;
  restoreDatabaseSnapshot(snapshot: Record<string, unknown>): { restoredCounts: Record<string, number> };
}

function nowIso(): string {
  return new Date().toISOString();
}

export function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function initMarketplaceDatabase(dbPath: string): MarketplaceDatabase {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  runMigrations(db);
  seedInitialData(db);

  function mapCountry(row: Record<string, unknown>): Country {
    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      flag: String(row.flag || '🇪🇺'),
      bannerUrl: String(row.banner_url || ''),
      shortIntro: String(row.short_intro || ''),
      requirements: safeJsonParse<string[]>(row.requirements_json as string, []),
      programmeDependentNote: String(row.programme_dependent_note || ''),
      deadlines: String(row.deadlines_text || ''),
      universities: safeJsonParse(row.universities_json as string, []),
      faqs: safeJsonParse(row.faqs_json as string, []),
      studyOpportunities: safeJsonParse<string[]>(row.study_opportunities_json as string, []),
      tuitionInfo: String(row.tuition_info || ''),
      visaInfo: String(row.visa_info || ''),
      seoTitle: String(row.seo_title || ''),
      seoDescription: String(row.seo_description || ''),
      featured: Boolean(row.featured),
      sortOrder: Number(row.sort_order || 0),
      active: Boolean(row.active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  function mapCategory(row: Record<string, unknown>): Category {
    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      description: String(row.description || ''),
      sortOrder: Number(row.sort_order || 0),
      active: Boolean(row.active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  function mapProduct(row: Record<string, unknown>): Product {
    const rawDiscount = row.discount_price_eur;
    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      shortDesc: String(row.short_desc || ''),
      fullDesc: String(row.full_desc || ''),
      priceEur: Number(row.price_eur || MIN_SERVICE_PRICE_EUR),
      discountPriceEur: rawDiscount != null && Number(rawDiscount) > 0 ? Number(rawDiscount) : null,
      countryPrices: safeJsonParse<Record<string, number>>(row.country_prices_json as string, {}),
      currency: 'EUR',
      categoryId: String(row.category_id || ''),
      categoryName: row.category_name ? String(row.category_name) : undefined,
      countrySlugs: safeJsonParse<string[]>(row.country_slugs_json as string, []),
      imageUrl: String(row.image_url || ''),
      iconKey: String(row.icon_key || 'document'),
      stripePaymentLink: String(row.stripe_payment_link || ''),
      countryPaymentLinks: safeJsonParse<Record<string, string>>(row.country_payment_links_json as string, {}),
      stripeProductId: String(row.stripe_product_id || ''),
      stripePriceId: String(row.stripe_price_id || ''),
      priceVerified: Boolean(row.price_verified),
      active: Boolean(row.active),
      published: Boolean(row.published),
      archived: Boolean(row.archived),
      featured: Boolean(row.featured),
      badgeLabel: (row.badge_label ? String(row.badge_label) : '') as ProductBadge,
      processingTime: String(row.processing_time || ''),
      deliverables: safeJsonParse<string[]>(row.deliverables_json as string, []),
      requirements: safeJsonParse<string[]>(row.requirements_json as string, []),
      processSteps: safeJsonParse<string[]>(row.process_steps_json as string, []),
      exclusions: String(row.exclusions_text || ''),
      refundPolicy: String(row.refund_policy_text || ''),
      faqs: safeJsonParse(row.faqs_json as string, []),
      onboardingInstructions: String(row.onboarding_instructions || ''),
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  function mapOrder(row: Record<string, unknown>): Order {
    return {
      id: String(row.id),
      orderRef: String(row.order_ref),
      productId: String(row.product_id),
      productSlug: String(row.product_slug),
      productName: String(row.product_name),
      countrySlug: String(row.country_slug),
      countryName: String(row.country_name),
      amountEur: Number(row.amount_eur),
      currency: 'EUR',
      customerName: String(row.customer_name),
      customerEmail: String(row.customer_email),
      customerPhone: String(row.customer_phone || ''),
      notes: String(row.notes || ''),
      paymentStatus: String(row.payment_status) as Order['paymentStatus'],
      deliveryStatus: String(row.delivery_status) as Order['deliveryStatus'],
      stripeSessionId: String(row.stripe_session_id || ''),
      stripePaymentIntentId: String(row.stripe_payment_intent_id || ''),
      stripePaymentLinkUsed: String(row.stripe_payment_link_used || ''),
      assignedStaff: String(row.assigned_staff || ''),
      internalNotes: String(row.internal_notes || ''),
      onboardingToken: String(row.onboarding_token),
      euWithdrawalConsent: Boolean(row.eu_withdrawal_consent),
      euConsentTimestamp: String(row.eu_consent_timestamp || ''),
      receiptSentAt: String(row.receipt_sent_at || ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  const listCountries = (includeInactive = false): Country[] => {
    const sql = includeInactive
      ? 'SELECT * FROM countries ORDER BY featured DESC, sort_order ASC, name ASC'
      : 'SELECT * FROM countries WHERE active = 1 ORDER BY featured DESC, sort_order ASC, name ASC';
    const rows = db.prepare(sql).all() as Record<string, unknown>[];
    return rows.map(mapCountry);
  };

  const getCountryBySlug = (slug: string, includeInactive = false): Country | null => {
    const sql = includeInactive
      ? 'SELECT * FROM countries WHERE slug = ? LIMIT 1'
      : 'SELECT * FROM countries WHERE slug = ? AND active = 1 LIMIT 1';
    const row = db.prepare(sql).get(slug) as Record<string, unknown> | undefined;
    return row ? mapCountry(row) : null;
  };

  const upsertCountry = (input: Partial<Country> & { slug: string; name: string }): Country => {
    const cleanSlug = slugify(input.slug || input.name);
    const existing = getCountryBySlug(cleanSlug, true);
    const ts = nowIso();
    const id = existing ? existing.id : (input.id || `country_${cleanSlug}`);

    const merged: Country = {
      id,
      slug: cleanSlug,
      name: input.name.trim(),
      flag: input.flag ?? existing?.flag ?? '🇪🇺',
      bannerUrl: input.bannerUrl ?? existing?.bannerUrl ?? '/assets/images/campus-library.jpg',
      shortIntro: input.shortIntro ?? existing?.shortIntro ?? '',
      requirements: input.requirements ?? existing?.requirements ?? [],
      programmeDependentNote:
        input.programmeDependentNote ??
        existing?.programmeDependentNote ??
        'Admission criteria, tuition deposits, and recognition rules depend on the selected university, faculty, and degree programme.',
      deadlines: input.deadlines ?? existing?.deadlines ?? 'Programme-dependent; main European intakes typically occur in September and February.',
      universities: input.universities ?? existing?.universities ?? [],
      faqs: input.faqs ?? existing?.faqs ?? [],
      studyOpportunities: input.studyOpportunities ?? existing?.studyOpportunities ?? [],
      tuitionInfo: input.tuitionInfo ?? existing?.tuitionInfo ?? '',
      visaInfo: input.visaInfo ?? existing?.visaInfo ?? '',
      seoTitle: input.seoTitle ?? existing?.seoTitle ?? '',
      seoDescription: input.seoDescription ?? existing?.seoDescription ?? '',
      featured: input.featured ?? existing?.featured ?? false,
      sortOrder: input.sortOrder ?? existing?.sortOrder ?? 50,
      active: input.active ?? existing?.active ?? true,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };

    db.prepare(
      `INSERT INTO countries (
        id, slug, name, flag, banner_url, short_intro, requirements_json,
        programme_dependent_note, deadlines_text, universities_json, faqs_json,
        study_opportunities_json, tuition_info, visa_info, seo_title, seo_description,
        featured, sort_order, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        flag = excluded.flag,
        banner_url = excluded.banner_url,
        short_intro = excluded.short_intro,
        requirements_json = excluded.requirements_json,
        programme_dependent_note = excluded.programme_dependent_note,
        deadlines_text = excluded.deadlines_text,
        universities_json = excluded.universities_json,
        faqs_json = excluded.faqs_json,
        study_opportunities_json = excluded.study_opportunities_json,
        tuition_info = excluded.tuition_info,
        visa_info = excluded.visa_info,
        seo_title = excluded.seo_title,
        seo_description = excluded.seo_description,
        featured = excluded.featured,
        sort_order = excluded.sort_order,
        active = excluded.active,
        updated_at = excluded.updated_at`
    ).run(
      merged.id,
      merged.slug,
      merged.name,
      merged.flag,
      merged.bannerUrl,
      merged.shortIntro,
      JSON.stringify(merged.requirements),
      merged.programmeDependentNote,
      merged.deadlines,
      JSON.stringify(merged.universities),
      JSON.stringify(merged.faqs),
      JSON.stringify(merged.studyOpportunities || []),
      merged.tuitionInfo || '',
      merged.visaInfo || '',
      merged.seoTitle || '',
      merged.seoDescription || '',
      merged.featured ? 1 : 0,
      merged.sortOrder,
      merged.active ? 1 : 0,
      merged.createdAt,
      merged.updatedAt
    );

    return getCountryBySlug(cleanSlug, true)!;
  };

  const deleteCountry = (slug: string): boolean => {
    const info = db.prepare('DELETE FROM countries WHERE slug = ?').run(slug);
    return Number(info.changes) > 0;
  };

  const listCategories = (includeInactive = false): Category[] => {
    const sql = includeInactive
      ? 'SELECT * FROM categories ORDER BY sort_order ASC, name ASC'
      : 'SELECT * FROM categories WHERE active = 1 ORDER BY sort_order ASC, name ASC';
    return (db.prepare(sql).all() as Record<string, unknown>[]).map(mapCategory);
  };

  const getCategoryById = (id: string): Category | null => {
    const row = db.prepare('SELECT * FROM categories WHERE id = ? OR slug = ? LIMIT 1').get(id, id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapCategory(row) : null;
  };

  const upsertCategory = (input: Partial<Category> & { name: string }): Category => {
    const slug = slugify(input.slug || input.name);
    const existing = input.id ? getCategoryById(input.id) : getCategoryById(slug);
    const ts = nowIso();
    const id = existing ? existing.id : input.id || `cat_${slug}`;

    const merged: Category = {
      id,
      slug,
      name: input.name.trim(),
      description: input.description ?? existing?.description ?? '',
      sortOrder: input.sortOrder ?? existing?.sortOrder ?? 50,
      active: input.active ?? existing?.active ?? true,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };

    db.prepare(
      `INSERT INTO categories (id, slug, name, description, sort_order, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         slug = excluded.slug,
         name = excluded.name,
         description = excluded.description,
         sort_order = excluded.sort_order,
         active = excluded.active,
         updated_at = excluded.updated_at`
    ).run(
      merged.id,
      merged.slug,
      merged.name,
      merged.description,
      merged.sortOrder,
      merged.active ? 1 : 0,
      merged.createdAt,
      merged.updatedAt
    );

    return getCategoryById(merged.id)!;
  };

  const deleteCategory = (id: string): boolean => {
    const info = db.prepare('DELETE FROM categories WHERE id = ? OR slug = ?').run(id, id);
    return Number(info.changes) > 0;
  };

  const listProducts = (filters: {
    includeUnpublished?: boolean;
    includeArchived?: boolean;
    countrySlug?: string;
    categorySlug?: string;
    search?: string;
    featuredOnly?: boolean;
    packagesOnly?: boolean;
  } = {}): Product[] => {
    const clauses: string[] = [];
    if (!filters.includeArchived) clauses.push('p.archived = 0');
    if (!filters.includeUnpublished) clauses.push('p.active = 1 AND p.published = 1');
    if (filters.featuredOnly) clauses.push('p.featured = 1');

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `
      SELECT p.*, c.name AS category_name, c.slug AS category_slug
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      ${whereSql}
      ORDER BY p.sort_order ASC, p.name ASC
    `;

    let items = (db.prepare(sql).all() as Record<string, unknown>[]).map((row) => {
      const mapped = mapProduct(row);
      return { ...mapped, _categorySlug: String(row.category_slug || '') };
    });

    if (filters.countrySlug && filters.countrySlug !== 'all') {
      const target = filters.countrySlug.toLowerCase();
      items = items.filter((p) => p.countrySlugs.length === 0 || p.countrySlugs.includes(target));
    }

    if (filters.categorySlug && filters.categorySlug !== 'all') {
      const targetCat = filters.categorySlug.toLowerCase();
      items = items.filter(
        (p) => p._categorySlug.toLowerCase() === targetCat || p.categoryId.toLowerCase() === targetCat
      );
    }

    if (filters.packagesOnly) {
      items = items.filter((p) => p._categorySlug === 'complete-service-packages');
    }

    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      items = items.filter((p) => {
        const hay = [
          p.name,
          p.shortDesc,
          p.categoryName || '',
          p.countrySlugs.join(' '),
          p.deliverables.join(' '),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    return items.map((item) => {
      const clean = { ...item };
      delete (clean as { _categorySlug?: string })._categorySlug;
      return clean;
    });
  };

  const getProductBySlug = (slug: string, includeUnpublished = false): Product | null => {
    const sql = includeUnpublished
      ? `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.slug = ? LIMIT 1`
      : `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.slug = ? AND p.archived = 0 AND p.active = 1 AND p.published = 1 LIMIT 1`;
    const row = db.prepare(sql).get(slug) as Record<string, unknown> | undefined;
    return row ? mapProduct(row) : null;
  };

  const getProductById = (id: string): Product | null => {
    const row = db
      .prepare(`SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ? LIMIT 1`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapProduct(row) : null;
  };

  const getMinServicePriceEur = (): number => {
    const s = getSiteSettings();
    const configured = Number(s.minServicePriceEur ?? MIN_SERVICE_PRICE_EUR);
    if (!Number.isFinite(configured) || configured <= 0) return MIN_SERVICE_PRICE_EUR;
    return s.allowAdminMinPriceOverride ? configured : Math.max(MIN_SERVICE_PRICE_EUR, configured);
  };

  const upsertProduct = (input: Partial<Product> & { name: string }): Product => {
    const existing = input.id
      ? getProductById(input.id)
      : input.slug
      ? getProductBySlug(input.slug, true)
      : null;

    let cleanSlug = slugify(input.slug || input.name);
    if (!existing) {
      let candidate = cleanSlug;
      let counter = 2;
      while (getProductBySlug(candidate, true)) {
        candidate = `${cleanSlug}-${counter}`;
        counter += 1;
      }
      cleanSlug = candidate;
    }

    const floorPrice = getMinServicePriceEur();
    const rawPrice = Number(input.priceEur ?? existing?.priceEur ?? floorPrice);
    const validatedPrice = Number.isFinite(rawPrice) ? Math.max(floorPrice, Math.round(rawPrice * 100) / 100) : floorPrice;
    const rawDiscount = input.discountPriceEur !== undefined ? input.discountPriceEur : existing?.discountPriceEur;
    const validatedDiscount =
      rawDiscount != null && Number.isFinite(Number(rawDiscount)) && Number(rawDiscount) > 0 && Number(rawDiscount) < validatedPrice
        ? Math.max(1, Math.round(Number(rawDiscount) * 100) / 100)
        : null;
    const rawCountryPrices = input.countryPrices !== undefined ? input.countryPrices : existing?.countryPrices || {};
    const cleanedCountryPrices: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawCountryPrices || {})) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n >= floorPrice) {
        cleanedCountryPrices[slugify(k)] = Math.round(n * 100) / 100;
      }
    }

    const ts = nowIso();
    const id = existing ? existing.id : input.id || `prod_${cleanSlug}`;

    const merged: Product = {
      id,
      slug: existing ? existing.slug : cleanSlug,
      name: input.name.trim(),
      shortDesc: input.shortDesc ?? existing?.shortDesc ?? '',
      fullDesc: input.fullDesc ?? existing?.fullDesc ?? '',
      priceEur: validatedPrice,
      discountPriceEur: validatedDiscount,
      countryPrices: cleanedCountryPrices,
      currency: 'EUR',
      categoryId: input.categoryId ?? existing?.categoryId ?? 'cat_profile-assessment',
      countrySlugs: input.countrySlugs ?? existing?.countrySlugs ?? ['czech-republic', 'poland', 'hungary', 'lithuania', 'latvia'],
      imageUrl: input.imageUrl ?? existing?.imageUrl ?? '/assets/images/campus-library.jpg',
      iconKey: input.iconKey ?? existing?.iconKey ?? 'document',
      stripePaymentLink: input.stripePaymentLink ?? existing?.stripePaymentLink ?? '',
      countryPaymentLinks: input.countryPaymentLinks ?? existing?.countryPaymentLinks ?? {},
      stripeProductId: input.stripeProductId ?? existing?.stripeProductId ?? '',
      stripePriceId: input.stripePriceId ?? existing?.stripePriceId ?? '',
      priceVerified: input.priceVerified ?? existing?.priceVerified ?? false,
      active: input.active ?? existing?.active ?? true,
      published: input.published ?? existing?.published ?? true,
      archived: input.archived ?? existing?.archived ?? false,
      featured: input.featured ?? existing?.featured ?? false,
      badgeLabel: input.badgeLabel ?? existing?.badgeLabel ?? '',
      processingTime: input.processingTime ?? existing?.processingTime ?? 'Varies by university & public authority timeline',
      deliverables: input.deliverables ?? existing?.deliverables ?? [],
      requirements: input.requirements ?? existing?.requirements ?? [],
      processSteps: input.processSteps ?? existing?.processSteps ?? [],
      exclusions:
        input.exclusions ??
        existing?.exclusions ??
        'University tuition fees, application fees, government/embassy fees, notarization, sworn translations, and courier charges are third-party fees not included in professional service fees.',
      refundPolicy:
        input.refundPolicy ??
        existing?.refundPolicy ??
        'Protected under EU consumer rules. Once active advisory, review, or submission work commences with explicit customer consent, completed work stages are non-refundable. See full Refund & Cancellation Policy.',
      faqs: input.faqs ?? existing?.faqs ?? [],
      onboardingInstructions:
        input.onboardingInstructions ??
        existing?.onboardingInstructions ??
        'After payment confirmation, upload your passport copy, academic transcripts, and target institution preferences using your secure Order Status & Onboarding portal.',
      sortOrder: input.sortOrder ?? existing?.sortOrder ?? 100,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };

    if (input.slug && existing && slugify(input.slug) !== existing.slug) {
      const targetSlug = slugify(input.slug);
      if (!getProductBySlug(targetSlug, true)) {
        merged.slug = targetSlug;
      }
    }

    db.prepare(
      `INSERT INTO products (
        id, slug, name, short_desc, full_desc, price_eur, discount_price_eur, country_prices_json, currency, category_id,
        country_slugs_json, image_url, icon_key, stripe_payment_link, country_payment_links_json,
        stripe_product_id, stripe_price_id, price_verified, active, published, archived,
        featured, badge_label, processing_time, deliverables_json, requirements_json,
        process_steps_json, exclusions_text, refund_policy_text, faqs_json,
        onboarding_instructions, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        name = excluded.name,
        short_desc = excluded.short_desc,
        full_desc = excluded.full_desc,
        price_eur = excluded.price_eur,
        discount_price_eur = excluded.discount_price_eur,
        country_prices_json = excluded.country_prices_json,
        category_id = excluded.category_id,
        country_slugs_json = excluded.country_slugs_json,
        image_url = excluded.image_url,
        icon_key = excluded.icon_key,
        stripe_payment_link = excluded.stripe_payment_link,
        country_payment_links_json = excluded.country_payment_links_json,
        stripe_product_id = excluded.stripe_product_id,
        stripe_price_id = excluded.stripe_price_id,
        price_verified = excluded.price_verified,
        active = excluded.active,
        published = excluded.published,
        archived = excluded.archived,
        featured = excluded.featured,
        badge_label = excluded.badge_label,
        processing_time = excluded.processing_time,
        deliverables_json = excluded.deliverables_json,
        requirements_json = excluded.requirements_json,
        process_steps_json = excluded.process_steps_json,
        exclusions_text = excluded.exclusions_text,
        refund_policy_text = excluded.refund_policy_text,
        faqs_json = excluded.faqs_json,
        onboarding_instructions = excluded.onboarding_instructions,
        sort_order = excluded.sort_order,
        updated_at = excluded.updated_at`
    ).run(
      merged.id,
      merged.slug,
      merged.name,
      merged.shortDesc,
      merged.fullDesc,
      merged.priceEur,
      merged.discountPriceEur ?? null,
      JSON.stringify(merged.countryPrices || {}),
      merged.currency,
      merged.categoryId,
      JSON.stringify(merged.countrySlugs),
      merged.imageUrl,
      merged.iconKey,
      merged.stripePaymentLink,
      JSON.stringify(merged.countryPaymentLinks),
      merged.stripeProductId,
      merged.stripePriceId,
      merged.priceVerified ? 1 : 0,
      merged.active ? 1 : 0,
      merged.published ? 1 : 0,
      merged.archived ? 1 : 0,
      merged.featured ? 1 : 0,
      merged.badgeLabel,
      merged.processingTime,
      JSON.stringify(merged.deliverables),
      JSON.stringify(merged.requirements),
      JSON.stringify(merged.processSteps),
      merged.exclusions,
      merged.refundPolicy,
      JSON.stringify(merged.faqs),
      merged.onboardingInstructions,
      merged.sortOrder,
      merged.createdAt,
      merged.updatedAt
    );

    return getProductById(merged.id)!;
  };

  const reorderProducts = (orderedIds: string[]): void => {
    const ts = nowIso();
    const seen = new Set(orderedIds);
    const remainingIds = (
      db
        .prepare('SELECT id FROM products ORDER BY sort_order ASC, name ASC')
        .all() as Array<{ id: string }>
    )
      .map((r) => r.id)
      .filter((id) => !seen.has(id));
    const finalOrder = [...orderedIds, ...remainingIds];

    db.exec('BEGIN IMMEDIATE');
    try {
      const stmt = db.prepare('UPDATE products SET sort_order = ?, updated_at = ? WHERE id = ?');
      finalOrder.forEach((pid, idx) => {
        stmt.run(idx + 1, ts, pid);
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  const duplicateProduct = (id: string): Product | null => {
    const src = getProductById(id);
    if (!src) return null;
    return upsertProduct({
      ...src,
      id: `prod_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      slug: `${src.slug}-copy`,
      name: `${src.name} (Copy)`,
      published: false,
      featured: false,
      stripePaymentLink: '',
      countryPaymentLinks: {},
      priceVerified: false,
    });
  };

  const archiveProduct = (id: string, archived: boolean): Product | null => {
    const existing = getProductById(id);
    if (!existing) return null;
    db.prepare('UPDATE products SET archived = ?, updated_at = ? WHERE id = ?').run(archived ? 1 : 0, nowIso(), id);
    return getProductById(id);
  };

  const deleteProduct = (id: string): { deleted: boolean; hasOrders?: boolean; orderCount?: number } => {
    const existing = getProductById(id);
    if (!existing) return { deleted: false };
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE product_id = ?').get(id) as { cnt: number };
    const orderCount = Number(row?.cnt || 0);
    if (orderCount > 0) {
      return { deleted: false, hasOrders: true, orderCount };
    }
    const res = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return { deleted: res.changes > 0 };
  };

  const createOrder = (
    input: Omit<Order, 'id' | 'orderRef' | 'onboardingToken' | 'createdAt' | 'updatedAt' | 'receiptSentAt'>
  ): Order => {
    const ts = nowIso();
    const id = `ord_${crypto.randomUUID()}`;
    const year = new Date().getUTCFullYear();
    const orderRef = `SCB-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const onboardingToken = crypto.randomBytes(24).toString('hex');

    db.prepare(
      `INSERT INTO orders (
        id, order_ref, product_id, product_slug, product_name, country_slug, country_name,
        amount_eur, currency, customer_name, customer_email, customer_phone, notes,
        payment_status, delivery_status, stripe_session_id, stripe_payment_intent_id,
        stripe_payment_link_used, assigned_staff, internal_notes, onboarding_token,
        eu_withdrawal_consent, eu_consent_timestamp, receipt_sent_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      orderRef,
      input.productId,
      input.productSlug,
      input.productName,
      input.countrySlug,
      input.countryName,
      input.amountEur,
      input.currency || 'EUR',
      input.customerName,
      input.customerEmail.toLowerCase().trim(),
      input.customerPhone || '',
      input.notes || '',
      input.paymentStatus,
      input.deliveryStatus,
      input.stripeSessionId || '',
      input.stripePaymentIntentId || '',
      input.stripePaymentLinkUsed || '',
      input.assignedStaff || '',
      input.internalNotes || '',
      onboardingToken,
      input.euWithdrawalConsent ? 1 : 0,
      input.euConsentTimestamp || ts,
      '',
      ts,
      ts
    );

    const created = getOrderByRef(orderRef)!;
    syncCustomerFromOrder(created.customerEmail, created.customerName, created.customerPhone, created.countrySlug);
    return created;
  };

  const getOrderByRef = (orderRef: string): Order | null => {
    const row = db.prepare('SELECT * FROM orders WHERE order_ref = ? LIMIT 1').get(orderRef) as
      | Record<string, unknown>
      | undefined;
    return row ? mapOrder(row) : null;
  };

  const getOrderByStripeSessionId = (sessionId: string): Order | null => {
    if (!sessionId) return null;
    const row = db.prepare('SELECT * FROM orders WHERE stripe_session_id = ? LIMIT 1').get(sessionId) as
      | Record<string, unknown>
      | undefined;
    return row ? mapOrder(row) : null;
  };

  const findRecentPendingOrderByEmailAndLink = (email: string, paymentLinkUrl?: string): Order | null => {
    const normEmail = email.toLowerCase().trim();
    if (!normEmail) return null;
    if (paymentLinkUrl) {
      const row = db
        .prepare(
          `SELECT * FROM orders
           WHERE lower(customer_email) = ? AND payment_status IN ('Awaiting Payment', 'Payment Verification Pending')
           AND stripe_payment_link_used LIKE ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(normEmail, `${paymentLinkUrl}%`) as Record<string, unknown> | undefined;
      if (row) return mapOrder(row);
    }
    const fallback = db
      .prepare(
        `SELECT * FROM orders
         WHERE lower(customer_email) = ? AND payment_status IN ('Awaiting Payment', 'Payment Verification Pending')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(normEmail) as Record<string, unknown> | undefined;
    return fallback ? mapOrder(fallback) : null;
  };

  const listOrders = (filters: {
    paymentStatus?: string;
    deliveryStatus?: string;
    countrySlug?: string;
    search?: string;
  } = {}): Order[] => {
    let rows = (db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(mapOrder);
    if (filters.paymentStatus && filters.paymentStatus !== 'all') {
      rows = rows.filter((o) => o.paymentStatus === filters.paymentStatus);
    }
    if (filters.deliveryStatus && filters.deliveryStatus !== 'all') {
      rows = rows.filter((o) => o.deliveryStatus === filters.deliveryStatus);
    }
    if (filters.countrySlug && filters.countrySlug !== 'all') {
      rows = rows.filter((o) => o.countrySlug === filters.countrySlug);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      rows = rows.filter((o) =>
        [o.orderRef, o.customerName, o.customerEmail, o.productName, o.countryName, o.stripeSessionId]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    return rows;
  };

  const updateOrder = (orderRef: string, patch: Partial<Order>): Order | null => {
    const existing = getOrderByRef(orderRef);
    if (!existing) return null;
    const definedPatch: Partial<Order> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        (definedPatch as Record<string, unknown>)[k] = v;
      }
    }
    const merged: Order = {
      ...existing,
      ...definedPatch,
      orderRef: existing.orderRef,
      id: existing.id,
      updatedAt: nowIso(),
    };
    db.prepare(
      `UPDATE orders SET
        customer_name = ?,
        customer_email = ?,
        customer_phone = ?,
        payment_status = ?,
        delivery_status = ?,
        stripe_session_id = ?,
        stripe_payment_intent_id = ?,
        assigned_staff = ?,
        internal_notes = ?,
        receipt_sent_at = ?,
        updated_at = ?
      WHERE order_ref = ?`
    ).run(
      merged.customerName,
      merged.customerEmail,
      merged.customerPhone,
      merged.paymentStatus,
      merged.deliveryStatus,
      merged.stripeSessionId,
      merged.stripePaymentIntentId,
      merged.assignedStaff,
      merged.internalNotes,
      merged.receiptSentAt,
      merged.updatedAt,
      orderRef
    );
    const updated = getOrderByRef(orderRef);
    if (updated) {
      syncCustomerFromOrder(updated.customerEmail, updated.customerName, updated.customerPhone, updated.countrySlug);
    }
    return updated;
  };

  const addOrderOnboardingEntry = (
    entry: Omit<OrderOnboardingEntry, 'id' | 'createdAt'>
  ): OrderOnboardingEntry => {
    const id = `onb_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO order_onboarding (id, order_id, order_ref, entry_type, file_name, mime_type, file_path, note_text, submitted_by_email, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      entry.orderId,
      entry.orderRef,
      entry.entryType,
      entry.fileName,
      entry.mimeType,
      entry.filePath,
      entry.noteText,
      entry.submittedByEmail,
      createdAt
    );
    return { ...entry, id, createdAt };
  };

  const listOrderOnboardingEntries = (orderRef: string): OrderOnboardingEntry[] => {
    const rows = db
      .prepare('SELECT * FROM order_onboarding WHERE order_ref = ? ORDER BY created_at DESC')
      .all(orderRef) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      orderRef: String(r.order_ref),
      entryType: String(r.entry_type) as 'note' | 'document',
      fileName: String(r.file_name || ''),
      mimeType: String(r.mime_type || ''),
      filePath: String(r.file_path || ''),
      noteText: String(r.note_text || ''),
      submittedByEmail: String(r.submitted_by_email || ''),
      createdAt: String(r.created_at),
    }));
  };

  function mergeLandingPage(
    base: SiteSettings['landingPage'],
    override?: Partial<SiteSettings['landingPage']> | null
  ): SiteSettings['landingPage'] {
    if (!override) return base;
    return {
      ...base,
      ...override,
      brandPalette: { ...base.brandPalette, ...(override.brandPalette || {}) },
      navigation: {
        ...base.navigation,
        ...(override.navigation || {}),
        items: Array.isArray(override.navigation?.items) && override.navigation.items.length
          ? override.navigation.items
          : base.navigation.items,
      },
      hero: {
        ...base.hero,
        ...(override.hero || {}),
        rotatingKeywords: Array.isArray(override.hero?.rotatingKeywords) && override.hero.rotatingKeywords.length
          ? override.hero.rotatingKeywords
          : base.hero.rotatingKeywords,
      },
      lifestyle: {
        ...base.lifestyle,
        ...(override.lifestyle || {}),
        chapters: Array.isArray(override.lifestyle?.chapters) && override.lifestyle.chapters.length
          ? override.lifestyle.chapters
          : base.lifestyle.chapters,
      },
      opportunityWall: {
        ...base.opportunityWall,
        ...(override.opportunityWall || {}),
        cards: Array.isArray(override.opportunityWall?.cards) && override.opportunityWall.cards.length
          ? override.opportunityWall.cards
          : base.opportunityWall.cards,
      },
      destinationsSection: {
        ...base.destinationsSection,
        ...(override.destinationsSection || {}),
      },
      storytelling: {
        ...base.storytelling,
        ...(override.storytelling || {}),
        statements: Array.isArray(override.storytelling?.statements) && override.storytelling.statements.length
          ? override.storytelling.statements
          : base.storytelling.statements,
      },
      servicesSection: {
        ...base.servicesSection,
        ...(override.servicesSection || {}),
      },
      howItWorks: {
        ...base.howItWorks,
        ...(override.howItWorks || {}),
        steps: Array.isArray(override.howItWorks?.steps) && override.howItWorks.steps.length
          ? override.howItWorks.steps
          : base.howItWorks.steps,
      },
      closingCta: {
        ...base.closingCta,
        ...(override.closingCta || {}),
      },
      sectionsOrder: Array.isArray(override.sectionsOrder) && override.sectionsOrder.length
        ? override.sectionsOrder
        : base.sectionsOrder,
      sectionVisibility: {
        ...base.sectionVisibility,
        ...(override.sectionVisibility || {}),
      },
    };
  }

  const getSiteSettings = (): SiteSettings => {
    const row = db.prepare("SELECT value_json FROM site_settings WHERE key = 'main' LIMIT 1").get() as
      | { value_json?: string }
      | undefined;
    if (!row?.value_json) return DEFAULT_SITE_SETTINGS;
    const parsed = safeJsonParse<Partial<SiteSettings>>(row.value_json, {});
    const liveLanding = mergeLandingPage(DEFAULT_SITE_SETTINGS.landingPage, parsed.landingPage);
    return {
      ...DEFAULT_SITE_SETTINGS,
      ...parsed,
      legalPolicies: {
        ...DEFAULT_SITE_SETTINGS.legalPolicies,
        ...(parsed.legalPolicies || {}),
      },
      seo: {
        ...DEFAULT_SITE_SETTINGS.seo,
        ...(parsed.seo || {}),
      },
      socialLinks: {
        ...DEFAULT_SITE_SETTINGS.socialLinks,
        ...(parsed.socialLinks || {}),
      },
      landingPage: liveLanding,
      landingPageDraft: parsed.landingPageDraft
        ? mergeLandingPage(liveLanding, parsed.landingPageDraft)
        : undefined,
    };
  };

  const updateSiteSettings = (patch: Partial<SiteSettings>): SiteSettings => {
    const cur = getSiteSettings();
    const nextLanding = patch.landingPage ? mergeLandingPage(cur.landingPage, patch.landingPage) : cur.landingPage;
    const hasDraftKey = Object.prototype.hasOwnProperty.call(patch, 'landingPageDraft');
    const nextDraft = !hasDraftKey
      ? cur.landingPageDraft
      : patch.landingPageDraft
        ? mergeLandingPage(nextLanding, patch.landingPageDraft)
        : undefined;
    const merged: SiteSettings = {
      ...cur,
      ...patch,
      legalPolicies: { ...cur.legalPolicies, ...(patch.legalPolicies || {}) },
      seo: { ...cur.seo, ...(patch.seo || {}) },
      socialLinks: { ...cur.socialLinks, ...(patch.socialLinks || {}) },
      landingPage: nextLanding,
      landingPageDraft: nextDraft,
    };
    db.prepare(
      `INSERT INTO site_settings (key, value_json, updated_at) VALUES ('main', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    ).run(JSON.stringify(merged), nowIso());
    return getSiteSettings();
  };

  const hasWebhookEvent = (stripeEventId: string): boolean => {
    const row = db.prepare('SELECT id FROM webhook_events WHERE stripe_event_id = ? LIMIT 1').get(stripeEventId);
    return Boolean(row);
  };

  const recordWebhookEvent = (
    stripeEventId: string,
    eventType: string,
    status: string,
    payloadSummary: string
  ): boolean => {
    if (hasWebhookEvent(stripeEventId)) return false;
    db.prepare(
      `INSERT INTO webhook_events (id, stripe_event_id, event_type, status, payload_summary, processed_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(`wh_${crypto.randomUUID()}`, stripeEventId, eventType, status, payloadSummary, nowIso());
    return true;
  };

  const listWebhookEvents = (limit = 100) => {
    const rows = db
      .prepare('SELECT * FROM webhook_events ORDER BY processed_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      stripeEventId: String(r.stripe_event_id),
      eventType: String(r.event_type),
      status: String(r.status),
      payloadSummary: String(r.payload_summary || ''),
      processedAt: String(r.processed_at),
    }));
  };

  const trackAnalyticsEvent = (ev: Omit<AnalyticsEvent, 'id' | 'createdAt'>): AnalyticsEvent => {
    const id = `evt_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO analytics_events (id, event_name, country_slug, product_slug, category_slug, session_anon_id, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ev.eventName,
      ev.countrySlug || '',
      ev.productSlug || '',
      ev.categorySlug || '',
      ev.sessionAnonId || '',
      JSON.stringify(ev.meta || {}),
      createdAt
    );
    return { ...ev, id, createdAt };
  };

  const getAnalyticsSummary = () => {
    const rows = db
      .prepare('SELECT * FROM analytics_events ORDER BY created_at DESC LIMIT 500')
      .all() as Record<string, unknown>[];
    const eventCounts: Record<string, number> = {};
    const countryMap: Record<string, number> = {};
    const productMap: Record<string, { views: number; buyClicks: number }> = {};

    const recentEvents: AnalyticsEvent[] = rows.slice(0, 30).map((r) => ({
      id: String(r.id),
      eventName: String(r.event_name),
      countrySlug: String(r.country_slug || ''),
      productSlug: String(r.product_slug || ''),
      categorySlug: String(r.category_slug || ''),
      sessionAnonId: String(r.session_anon_id || ''),
      meta: safeJsonParse<Record<string, unknown>>(r.meta_json as string, {}),
      createdAt: String(r.created_at),
    }));

    for (const r of rows) {
      const name = String(r.event_name);
      eventCounts[name] = (eventCounts[name] || 0) + 1;
      const c = String(r.country_slug || '');
      if (c && name === 'country_select') {
        countryMap[c] = (countryMap[c] || 0) + 1;
      }
      const p = String(r.product_slug || '');
      if (p) {
        productMap[p] = productMap[p] || { views: 0, buyClicks: 0 };
        if (name === 'product_view' || name === 'service_detail_view') productMap[p].views += 1;
        if (name === 'buy_now_click' || name === 'stripe_redirect') productMap[p].buyClicks += 1;
      }
    }

    const totalRow = db.prepare('SELECT COUNT(*) AS cnt FROM analytics_events').get() as { cnt: number };

    return {
      totalEvents: Number(totalRow.cnt || 0),
      eventCounts,
      topCountries: Object.entries(countryMap)
        .map(([countrySlug, views]) => ({ countrySlug, views }))
        .sort((a, b) => b.views - a.views)
        .slice(0, 8),
      topProducts: Object.entries(productMap)
        .map(([productSlug, stats]) => ({ productSlug, ...stats }))
        .sort((a, b) => b.views + b.buyClicks - (a.views + a.buyClicks))
        .slice(0, 10),
      recentEvents,
    };
  };

  const addAuditLog = (log: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog => {
    const id = `aud_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO audit_logs (id, actor_email, actor_role, action, entity_type, entity_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      log.actorEmail,
      log.actorRole,
      log.action,
      log.entityType,
      log.entityId,
      JSON.stringify(log.details || {}),
      createdAt
    );
    return { ...log, id, createdAt };
  };

  const listAuditLogs = (limit = 100): AuditLog[] => {
    const rows = db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      actorEmail: String(r.actor_email),
      actorRole: String(r.actor_role),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      details: safeJsonParse<Record<string, unknown>>(r.details_json as string, {}),
      createdAt: String(r.created_at),
    }));
  };

  const hasAdminCredential = (): boolean => {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM admin_credentials').get() as { cnt: number };
    return Number(row.cnt || 0) > 0;
  };

  const getAdminCredential = (email: string) => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const row = db
      .prepare('SELECT email, password_hash, role, updated_at FROM admin_credentials WHERE email = ? LIMIT 1')
      .get(clean) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      email: String(row.email),
      passwordHash: String(row.password_hash),
      role: String(row.role || 'super_admin'),
      updatedAt: String(row.updated_at),
    };
  };

  const claimFirstAdminCredential = (email: string, passwordHash: string, role = 'super_admin'): boolean => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean || !passwordHash) return false;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const cnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM admin_credentials').get() as { cnt: number }).cnt || 0);
      if (cnt > 0) {
        db.exec('ROLLBACK;');
        return false;
      }
      db.prepare(
        'INSERT INTO admin_credentials (email, password_hash, role, updated_at) VALUES (?, ?, ?, ?)'
      ).run(clean, passwordHash, role, nowIso());
      db.exec('COMMIT;');
      return true;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  };

  const upsertAdminCredential = (email: string, passwordHash: string, role = 'super_admin'): void => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean || !passwordHash) return;
    db.prepare(
      `INSERT INTO admin_credentials (email, password_hash, role, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = excluded.role, updated_at = excluded.updated_at`
    ).run(clean, passwordHash, role, nowIso());
  };

  function mapCustomer(row: Record<string, unknown>): Customer {
    return {
      id: String(row.id),
      email: String(row.email),
      fullName: String(row.full_name || ''),
      phone: String(row.phone || ''),
      countrySlug: String(row.country_slug || ''),
      preferredLanguage: String(row.preferred_language || ''),
      tags: safeJsonParse<string[]>(row.tags_json as string, []),
      notes: String(row.notes || ''),
      totalSpentEur: Number(row.total_spent_eur || 0),
      ordersCount: Number(row.orders_count || 0),
      lastOrderAt: String(row.last_order_at || ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  const getCustomerById = (id: string): Customer | null => {
    const row = db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapCustomer(row) : null;
  };

  const getCustomerByEmail = (email: string): Customer | null => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const row = db.prepare('SELECT * FROM customers WHERE lower(email) = ? LIMIT 1').get(clean) as
      | Record<string, unknown>
      | undefined;
    return row ? mapCustomer(row) : null;
  };

  const recalculateCustomerStats = (email: string): Customer | null => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const existing = getCustomerByEmail(clean);
    if (!existing) return null;

    const orderRows = db
      .prepare('SELECT amount_eur, payment_status, created_at, country_slug FROM orders WHERE lower(customer_email) = ? ORDER BY created_at DESC')
      .all(clean) as Array<{ amount_eur?: number; payment_status?: string; created_at?: string; country_slug?: string }>;

    let totalSpent = 0;
    let lastOrderAt = '';
    let latestCountry = existing.countrySlug;
    for (const r of orderRows) {
      if (!lastOrderAt && r.created_at) lastOrderAt = String(r.created_at);
      if (!latestCountry && r.country_slug) latestCountry = String(r.country_slug);
      if (String(r.payment_status) === 'Paid') {
        totalSpent += Number(r.amount_eur || 0);
      }
    }

    db.prepare(
      'UPDATE customers SET total_spent_eur = ?, orders_count = ?, last_order_at = ?, country_slug = ?, updated_at = ? WHERE id = ?'
    ).run(Number(totalSpent.toFixed(2)), orderRows.length, lastOrderAt, latestCountry, nowIso(), existing.id);

    return getCustomerById(existing.id);
  };

  function syncCustomerFromOrder(email: string, fullName: string, phone: string, countrySlug: string): void {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return;
    const ts = nowIso();
    const existing = getCustomerByEmail(clean);
    if (!existing) {
      db.prepare(
        `INSERT INTO customers (id, email, full_name, phone, country_slug, preferred_language, tags_json, notes, total_spent_eur, orders_count, last_order_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'en', '[]', '', 0, 0, '', ?, ?)`
      ).run(`cust_${crypto.randomUUID()}`, clean, fullName || clean.split('@')[0], phone || '', countrySlug || '', ts, ts);
    } else {
      db.prepare(
        `UPDATE customers SET
          full_name = CASE WHEN ? != '' THEN ? ELSE full_name END,
          phone = CASE WHEN ? != '' THEN ? ELSE phone END,
          country_slug = CASE WHEN ? != '' THEN ? ELSE country_slug END,
          updated_at = ?
         WHERE id = ?`
      ).run(fullName || '', fullName || '', phone || '', phone || '', countrySlug || '', countrySlug || '', ts, existing.id);
    }
    recalculateCustomerStats(clean);
  }

  const upsertCustomer = (input: Partial<Customer> & { email: string }): Customer => {
    const clean = String(input.email || '').trim().toLowerCase();
    if (!clean) throw new Error('Customer email is required');
    const existing = input.id ? getCustomerById(input.id) : getCustomerByEmail(clean);
    const ts = nowIso();

    if (!existing) {
      const id = input.id || `cust_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO customers (
          id, email, full_name, phone, country_slug, preferred_language, tags_json, notes,
          total_spent_eur, orders_count, last_order_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        clean,
        input.fullName || clean.split('@')[0],
        input.phone || '',
        input.countrySlug || '',
        input.preferredLanguage || 'en',
        JSON.stringify(input.tags || []),
        input.notes || '',
        Number(input.totalSpentEur || 0),
        Number(input.ordersCount || 0),
        input.lastOrderAt || '',
        ts,
        ts
      );
      return recalculateCustomerStats(clean) || getCustomerById(id)!;
    }

    db.prepare(
      `UPDATE customers SET
        email = ?, full_name = ?, phone = ?, country_slug = ?, preferred_language = ?,
        tags_json = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      clean,
      input.fullName ?? existing.fullName,
      input.phone ?? existing.phone,
      input.countrySlug ?? existing.countrySlug,
      input.preferredLanguage ?? existing.preferredLanguage,
      JSON.stringify(input.tags ?? existing.tags),
      input.notes ?? existing.notes,
      ts,
      existing.id
    );
    return recalculateCustomerStats(clean) || getCustomerById(existing.id)!;
  };

  const listCustomers = (filters: { search?: string; countrySlug?: string; tag?: string } = {}): Customer[] => {
    let rows = (
      db.prepare('SELECT * FROM customers ORDER BY COALESCE(NULLIF(last_order_at, \'\'), updated_at) DESC').all() as Record<
        string,
        unknown
      >[]
    ).map(mapCustomer);

    if (filters.countrySlug && filters.countrySlug !== 'all') {
      rows = rows.filter((c) => c.countrySlug === filters.countrySlug);
    }
    if (filters.tag && filters.tag !== 'all') {
      rows = rows.filter((c) => c.tags.includes(filters.tag!));
    }
    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      rows = rows.filter((c) =>
        [c.fullName, c.email, c.phone, c.countrySlug, c.tags.join(' ')].join(' ').toLowerCase().includes(q)
      );
    }
    return rows;
  };

  // One-time auto-backfill customers from existing orders when customers table is empty
  const existingCustomerCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM customers').get() as { cnt: number }).cnt || 0);
  if (existingCustomerCount === 0) {
    const orderSeeds = db
      .prepare('SELECT customer_email, customer_name, customer_phone, country_slug FROM orders ORDER BY created_at ASC')
      .all() as Array<{ customer_email?: string; customer_name?: string; customer_phone?: string; country_slug?: string }>;
    for (const o of orderSeeds) {
      if (o.customer_email) {
        syncCustomerFromOrder(String(o.customer_email), String(o.customer_name || ''), String(o.customer_phone || ''), String(o.country_slug || ''));
      }
    }
  }

  const addCustomerCommunication = (input: Omit<CustomerCommunication, 'id' | 'createdAt'>): CustomerCommunication => {
    const id = `comm_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO customer_communications (id, customer_id, customer_email, channel, subject, message, actor_email, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.customerId,
      input.customerEmail || '',
      input.channel || 'note',
      input.subject || '',
      input.message || '',
      input.actorEmail || '',
      createdAt
    );
    return { ...input, id, createdAt };
  };

  const listCustomerCommunications = (customerId: string): CustomerCommunication[] => {
    const rows = db
      .prepare('SELECT * FROM customer_communications WHERE customer_id = ? ORDER BY created_at DESC')
      .all(customerId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      customerId: String(r.customer_id),
      customerEmail: String(r.customer_email || ''),
      channel: String(r.channel || 'note') as CustomerCommunication['channel'],
      subject: String(r.subject || ''),
      message: String(r.message || ''),
      actorEmail: String(r.actor_email || ''),
      createdAt: String(r.created_at),
    }));
  };

  const createAdminNotification = (input: Omit<AdminNotification, 'id' | 'read' | 'createdAt'>): AdminNotification => {
    const id = `ntf_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO admin_notifications (id, type, severity, title, message, link_tab, entity_id, read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(id, input.type, input.severity || 'info', input.title, input.message, input.linkTab || 'mkt-overview', input.entityId || '', createdAt);
    return { ...input, id, read: false, createdAt };
  };

  const listAdminNotifications = (limit = 50): { notifications: AdminNotification[]; unreadCount: number } => {
    const rows = db
      .prepare('SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    const unreadRow = db.prepare('SELECT COUNT(*) AS cnt FROM admin_notifications WHERE read = 0').get() as { cnt: number };
    return {
      notifications: rows.map((r) => ({
        id: String(r.id),
        type: String(r.type) as AdminNotification['type'],
        severity: String(r.severity || 'info') as AdminNotification['severity'],
        title: String(r.title || ''),
        message: String(r.message || ''),
        linkTab: String(r.link_tab || 'mkt-overview'),
        entityId: String(r.entity_id || ''),
        read: Boolean(r.read),
        createdAt: String(r.created_at),
      })),
      unreadCount: Number(unreadRow.cnt || 0),
    };
  };

  const markNotificationRead = (id: string): boolean => {
    const res = db.prepare('UPDATE admin_notifications SET read = 1 WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const markAllNotificationsRead = (): void => {
    db.prepare('UPDATE admin_notifications SET read = 1 WHERE read = 0').run();
  };

  function mapSupportInquiry(row: Record<string, unknown>): SupportInquiry {
    return {
      id: String(row.id),
      type: String(row.type || 'general') as SupportInquiry['type'],
      name: String(row.name || ''),
      email: String(row.email || ''),
      countrySlug: String(row.country_slug || ''),
      orderRef: String(row.order_ref || ''),
      productId: String(row.product_id || ''),
      productName: String(row.product_name || ''),
      message: String(row.message || ''),
      status: String(row.status || 'new') as SupportInquiry['status'],
      staffReply: String(row.staff_reply || ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  const createSupportInquiry = (
    input: Omit<SupportInquiry, 'id' | 'status' | 'staffReply' | 'createdAt' | 'updatedAt'>
  ): SupportInquiry => {
    const id = `inq_${crypto.randomUUID()}`;
    const ts = nowIso();
    db.prepare(
      `INSERT INTO support_inquiries (id, type, name, email, country_slug, order_ref, product_id, product_name, message, status, staff_reply, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', '', ?, ?)`
    ).run(
      id,
      input.type || 'general',
      input.name || '',
      input.email.toLowerCase().trim(),
      input.countrySlug || '',
      input.orderRef || '',
      input.productId || '',
      input.productName || '',
      input.message || '',
      ts,
      ts
    );
    return mapSupportInquiry(db.prepare('SELECT * FROM support_inquiries WHERE id = ?').get(id) as Record<string, unknown>);
  };

  const listSupportInquiries = (filters: { status?: string; type?: string; search?: string } = {}): SupportInquiry[] => {
    let rows = (db.prepare('SELECT * FROM support_inquiries ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(
      mapSupportInquiry
    );
    if (filters.status && filters.status !== 'all') {
      rows = rows.filter((r) => r.status === filters.status);
    }
    if (filters.type && filters.type !== 'all') {
      rows = rows.filter((r) => r.type === filters.type);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      rows = rows.filter((r) =>
        [r.name, r.email, r.orderRef, r.message, r.productName, r.countrySlug].join(' ').toLowerCase().includes(q)
      );
    }
    return rows;
  };

  const updateSupportInquiry = (
    id: string,
    patch: Partial<Pick<SupportInquiry, 'status' | 'staffReply'>>
  ): SupportInquiry | null => {
    const row = db.prepare('SELECT * FROM support_inquiries WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const existing = mapSupportInquiry(row);
    const ts = nowIso();
    db.prepare('UPDATE support_inquiries SET status = ?, staff_reply = ?, updated_at = ? WHERE id = ?').run(
      patch.status || existing.status,
      patch.staffReply ?? existing.staffReply,
      ts,
      id
    );
    return mapSupportInquiry(db.prepare('SELECT * FROM support_inquiries WHERE id = ?').get(id) as Record<string, unknown>);
  };

  const saveLandingVersion = (label: string, createdBy: string, landingPage: LandingPageConfig): LandingVersion => {
    const id = `lver_${crypto.randomUUID()}`;
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO landing_versions (id, label, created_by, snapshot_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, label || 'Published Snapshot', createdBy || 'admin', JSON.stringify(landingPage), createdAt);
    return { id, label: label || 'Published Snapshot', createdBy: createdBy || 'admin', landingPage, createdAt };
  };

  const listLandingVersions = (limit = 20): LandingVersion[] => {
    const rows = db
      .prepare('SELECT * FROM landing_versions ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      label: String(r.label || 'Snapshot'),
      createdBy: String(r.created_by || 'admin'),
      landingPage: safeJsonParse<LandingPageConfig>(r.snapshot_json as string, DEFAULT_SITE_SETTINGS.landingPage),
      createdAt: String(r.created_at),
    }));
  };

  const getLandingVersion = (id: string): LandingVersion | null => {
    const row = db.prepare('SELECT * FROM landing_versions WHERE id = ? LIMIT 1').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      label: String(row.label || 'Snapshot'),
      createdBy: String(row.created_by || 'admin'),
      landingPage: safeJsonParse<LandingPageConfig>(row.snapshot_json as string, DEFAULT_SITE_SETTINGS.landingPage),
      createdAt: String(row.created_at),
    };
  };

  function mapStaffUser(row: Record<string, unknown>): AdminStaffUser {
    return {
      id: String(row.id),
      email: String(row.email),
      fullName: String(row.full_name || ''),
      role: (String(row.role || 'support_staff') as AdminStaffUser['role']),
      active: Boolean(row.active),
      lastLoginAt: String(row.last_login_at || ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  const listStaffUsers = (): AdminStaffUser[] => {
    const rows = db.prepare('SELECT * FROM admin_staff_users ORDER BY created_at ASC').all() as Record<string, unknown>[];
    return rows.map(mapStaffUser);
  };

  const getStaffUserByEmail = (email: string): (AdminStaffUser & { passwordHash: string }) | null => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const row = db.prepare('SELECT * FROM admin_staff_users WHERE lower(email) = ? LIMIT 1').get(clean) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      ...mapStaffUser(row),
      passwordHash: String(row.password_hash || ''),
    };
  };

  const upsertStaffUser = (
    input: Partial<AdminStaffUser> & { email: string; fullName: string; role: AdminStaffUser['role'] } & { passwordHash?: string }
  ): AdminStaffUser => {
    const clean = String(input.email || '').trim().toLowerCase();
    if (!clean) throw new Error('Staff email is required');
    const existingRow = (input.id
      ? db.prepare('SELECT * FROM admin_staff_users WHERE id = ? LIMIT 1').get(input.id)
      : db.prepare('SELECT * FROM admin_staff_users WHERE lower(email) = ? LIMIT 1').get(clean)) as
      | Record<string, unknown>
      | undefined;
    const ts = nowIso();
    if (!existingRow) {
      const id = input.id || `stf_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO admin_staff_users (id, email, full_name, role, password_hash, active, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        clean,
        input.fullName || clean.split('@')[0],
        input.role || 'support_staff',
        input.passwordHash || '',
        input.active !== false ? 1 : 0,
        input.lastLoginAt || '',
        ts,
        ts
      );
      return mapStaffUser(db.prepare('SELECT * FROM admin_staff_users WHERE id = ?').get(id) as Record<string, unknown>);
    }

    const existing = mapStaffUser(existingRow);
    db.prepare(
      `UPDATE admin_staff_users SET
        email = ?, full_name = ?, role = ?, password_hash = ?, active = ?, last_login_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      clean,
      input.fullName ?? existing.fullName,
      input.role ?? existing.role,
      input.passwordHash || String(existingRow.password_hash || ''),
      input.active !== undefined ? (input.active ? 1 : 0) : existing.active ? 1 : 0,
      input.lastLoginAt ?? existing.lastLoginAt,
      ts,
      existing.id
    );
    return mapStaffUser(db.prepare('SELECT * FROM admin_staff_users WHERE id = ?').get(existing.id) as Record<string, unknown>);
  };

  const deleteStaffUser = (id: string): boolean => {
    const res = db.prepare('DELETE FROM admin_staff_users WHERE id = ?').run(id);
    return res.changes > 0;
  };

  function mapStaffTask(row: Record<string, unknown>): StaffTask {
    return {
      id: String(row.id),
      title: String(row.title || ''),
      description: String(row.description || ''),
      priority: String(row.priority || 'normal') as StaffTask['priority'],
      status: String(row.status || 'todo') as StaffTask['status'],
      assignedTo: String(row.assigned_to || ''),
      assignedToName: String(row.assigned_to_name || ''),
      assignedToEmail: String(row.assigned_to_email || ''),
      dueDate: String(row.due_date || ''),
      createdBy: String(row.created_by || ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  const listStaffTasks = (): StaffTask[] => {
    const rows = db.prepare('SELECT * FROM staff_tasks ORDER BY created_at DESC').all() as Record<string, unknown>[];
    return rows.map(mapStaffTask);
  };

  const upsertStaffTask = (input: Partial<StaffTask> & { title: string }): StaffTask => {
    const ts = nowIso();
    const existingRow = input.id
      ? (db.prepare('SELECT * FROM staff_tasks WHERE id = ? LIMIT 1').get(input.id) as Record<string, unknown> | undefined)
      : undefined;
    if (!existingRow) {
      const id = input.id || `tsk_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO staff_tasks (id, title, description, status, priority, assigned_to, assigned_to_name, assigned_to_email, due_date, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        input.title,
        input.description || '',
        input.status || 'todo',
        input.priority || 'normal',
        input.assignedTo || '',
        input.assignedToName || '',
        input.assignedToEmail || '',
        input.dueDate || '',
        input.createdBy || '',
        ts,
        ts
      );
      return mapStaffTask(db.prepare('SELECT * FROM staff_tasks WHERE id = ?').get(id) as Record<string, unknown>);
    }

    const existing = mapStaffTask(existingRow);
    db.prepare(
      `UPDATE staff_tasks SET title = ?, description = ?, status = ?, priority = ?, assigned_to = ?, assigned_to_name = ?, assigned_to_email = ?, due_date = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.title ?? existing.title,
      input.description ?? existing.description,
      input.status ?? existing.status,
      input.priority ?? existing.priority,
      input.assignedTo ?? existing.assignedTo,
      input.assignedToName ?? existing.assignedToName,
      input.assignedToEmail ?? existing.assignedToEmail,
      input.dueDate ?? existing.dueDate,
      ts,
      existing.id
    );
    return mapStaffTask(db.prepare('SELECT * FROM staff_tasks WHERE id = ?').get(existing.id) as Record<string, unknown>);
  };

  const deleteStaffTask = (id: string): boolean => {
    const res = db.prepare('DELETE FROM staff_tasks WHERE id = ?').run(id);
    return res.changes > 0;
  };

  /* ---------- Legacy Admin Modules Persistence ---------- */
  const mapUniversity = (r: Record<string, unknown>): UniversityRecord => ({
    id: String(r.id),
    country: String(r.country || 'Czech Republic'),
    countryTotalUniv: Number(r.country_total_univ || 1),
    name: String(r.name || ''),
    website: String(r.website || ''),
    type: String(r.type || 'Public'),
    scienceSubjects: Number(r.science_subjects || 0),
    commerceSubjects: Number(r.commerce_subjects || 0),
    artsSubjects: Number(r.arts_subjects || 0),
    engineeringSubjects: Number(r.engineering_subjects || 0),
    tuitionFees: String(r.tuition_fees || 'Contact Faculty'),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  });

  const listUniversities = (filters?: { country?: string; type?: string; search?: string }): UniversityRecord[] => {
    const rows = (db.prepare('SELECT * FROM universities ORDER BY country ASC, name ASC').all() as Array<Record<string, unknown>>).map(mapUniversity);
    return rows.filter((u) => {
      if (filters?.country && u.country.toLowerCase() !== filters.country.toLowerCase()) return false;
      if (filters?.type && u.type.toLowerCase() !== filters.type.toLowerCase()) return false;
      if (filters?.search) {
        const hay = `${u.name} ${u.country} ${u.website} ${u.tuitionFees} ${u.type}`.toLowerCase();
        if (!hay.includes(filters.search.toLowerCase())) return false;
      }
      return true;
    });
  };

  const upsertUniversity = (input: Partial<UniversityRecord> & { name: string }): UniversityRecord => {
    const ts = nowIso();
    const id = input.id && String(input.id).trim() ? String(input.id).trim() : `uni-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const existingRow = db.prepare('SELECT * FROM universities WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    const existing = existingRow ? mapUniversity(existingRow) : null;
    const rec: UniversityRecord = {
      id,
      country: String(input.country ?? existing?.country ?? 'Czech Republic').trim(),
      countryTotalUniv: Number(input.countryTotalUniv ?? existing?.countryTotalUniv ?? 1),
      name: String(input.name || existing?.name || '').trim(),
      website: String(input.website ?? existing?.website ?? '').trim(),
      type: String(input.type ?? existing?.type ?? 'Public').trim(),
      scienceSubjects: Number(input.scienceSubjects ?? existing?.scienceSubjects ?? 0),
      commerceSubjects: Number(input.commerceSubjects ?? existing?.commerceSubjects ?? 0),
      artsSubjects: Number(input.artsSubjects ?? existing?.artsSubjects ?? 0),
      engineeringSubjects: Number(input.engineeringSubjects ?? existing?.engineeringSubjects ?? 0),
      tuitionFees: String(input.tuitionFees ?? existing?.tuitionFees ?? 'Contact Faculty').trim(),
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO universities (
        id, country, country_total_univ, name, website, type,
        science_subjects, commerce_subjects, arts_subjects, engineering_subjects,
        tuition_fees, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        country = excluded.country,
        country_total_univ = excluded.country_total_univ,
        name = excluded.name,
        website = excluded.website,
        type = excluded.type,
        science_subjects = excluded.science_subjects,
        commerce_subjects = excluded.commerce_subjects,
        arts_subjects = excluded.arts_subjects,
        engineering_subjects = excluded.engineering_subjects,
        tuition_fees = excluded.tuition_fees,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.country, rec.countryTotalUniv, rec.name, rec.website, rec.type,
      rec.scienceSubjects, rec.commerceSubjects, rec.artsSubjects, rec.engineeringSubjects,
      rec.tuitionFees, rec.createdAt, rec.updatedAt
    );
    return rec;
  };

  const deleteUniversity = (id: string): boolean => {
    const res = db.prepare('DELETE FROM universities WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const mapTestimonial = (r: Record<string, unknown>): VideoTestimonialRecord => ({
    id: String(r.id),
    studentName: String(r.student_name || ''),
    location: String(r.location || ''),
    university: String(r.university || ''),
    program: String(r.program || ''),
    quote: String(r.quote || ''),
    rating: Number(r.rating || 5),
    videoUrl: String(r.video_url || ''),
    posterUrl: String(r.poster_url || ''),
    videoType: String(r.video_type || 'mp4'),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  });

  const listVideoTestimonials = (): VideoTestimonialRecord[] =>
    (db.prepare('SELECT * FROM video_testimonials ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapTestimonial);

  const upsertVideoTestimonial = (input: Partial<VideoTestimonialRecord> & { studentName: string; videoUrl: string }): VideoTestimonialRecord => {
    const ts = nowIso();
    const id = input.id && String(input.id).trim() ? String(input.id).trim() : `vt-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const existingRow = db.prepare('SELECT * FROM video_testimonials WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    const existing = existingRow ? mapTestimonial(existingRow) : null;
    const rec: VideoTestimonialRecord = {
      id,
      studentName: String(input.studentName || existing?.studentName || '').trim(),
      location: String(input.location ?? existing?.location ?? '').trim(),
      university: String(input.university ?? existing?.university ?? '').trim(),
      program: String(input.program ?? existing?.program ?? '').trim(),
      quote: String(input.quote ?? existing?.quote ?? '').trim(),
      rating: Math.min(5, Math.max(1, Number(input.rating ?? existing?.rating ?? 5))),
      videoUrl: String(input.videoUrl || existing?.videoUrl || '').trim(),
      posterUrl: String(input.posterUrl ?? existing?.posterUrl ?? '').trim(),
      videoType: String(input.videoType ?? existing?.videoType ?? 'mp4').trim(),
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO video_testimonials (
        id, student_name, location, university, program, quote, rating,
        video_url, poster_url, video_type, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        student_name = excluded.student_name,
        location = excluded.location,
        university = excluded.university,
        program = excluded.program,
        quote = excluded.quote,
        rating = excluded.rating,
        video_url = excluded.video_url,
        poster_url = excluded.poster_url,
        video_type = excluded.video_type,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.studentName, rec.location, rec.university, rec.program, rec.quote, rec.rating,
      rec.videoUrl, rec.posterUrl, rec.videoType, rec.createdAt, rec.updatedAt
    );
    return rec;
  };

  const deleteVideoTestimonial = (id: string): boolean => {
    const res = db.prepare('DELETE FROM video_testimonials WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const mapServicePackage = (r: Record<string, unknown>): ServicePackageRecord => ({
    id: String(r.id),
    name: String(r.name || ''),
    priceEur: Number(r.price_eur || 0),
    advisorCommission: Number(r.advisor_commission || 0),
    targetProgram: String(r.target_program || 'All Degrees'),
    description: String(r.description || ''),
    inclusions: safeJsonParse<string[]>(String(r.inclusions_json || '[]'), []),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  });

  const listServicePackages = (): ServicePackageRecord[] =>
    (db.prepare('SELECT * FROM service_packages ORDER BY price_eur ASC').all() as Array<Record<string, unknown>>).map(mapServicePackage);

  const upsertServicePackage = (input: Partial<ServicePackageRecord> & { name: string }): ServicePackageRecord => {
    const ts = nowIso();
    const id = input.id && String(input.id).trim() ? String(input.id).trim() : `pkg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const existingRow = db.prepare('SELECT * FROM service_packages WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    const existing = existingRow ? mapServicePackage(existingRow) : null;
    const inclusions = Array.isArray(input.inclusions)
      ? input.inclusions.map((s) => String(s).trim()).filter(Boolean)
      : existing?.inclusions ?? [];
    const rec: ServicePackageRecord = {
      id,
      name: String(input.name || existing?.name || 'Custom Package').trim(),
      priceEur: Number(input.priceEur ?? existing?.priceEur ?? 0),
      advisorCommission: Number(input.advisorCommission ?? existing?.advisorCommission ?? 0),
      targetProgram: String(input.targetProgram ?? existing?.targetProgram ?? 'All Degrees').trim(),
      description: String(input.description ?? existing?.description ?? '').trim(),
      inclusions,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO service_packages (
        id, name, price_eur, advisor_commission, target_program, description, inclusions_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        price_eur = excluded.price_eur,
        advisor_commission = excluded.advisor_commission,
        target_program = excluded.target_program,
        description = excluded.description,
        inclusions_json = excluded.inclusions_json,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.name, rec.priceEur, rec.advisorCommission, rec.targetProgram, rec.description,
      JSON.stringify(rec.inclusions), rec.createdAt, rec.updatedAt
    );
    return rec;
  };

  const deleteServicePackage = (id: string): boolean => {
    const res = db.prepare('DELETE FROM service_packages WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const mapDirectoryUser = (r: Record<string, unknown>): DirectoryUserRecord => ({
    id: String(r.id),
    fullName: String(r.full_name || ''),
    email: String(r.email || ''),
    phone: String(r.phone || ''),
    role: String(r.role || 'student'),
    assignedAgentId: String(r.assigned_agent_id || ''),
    assignedAgentName: String(r.assigned_agent_name || ''),
    assignedAgentEmail: String(r.assigned_agent_email || ''),
    assignedAgentPhone: String(r.assigned_agent_phone || ''),
    specializationTrack: String(r.specialization_track || ''),
    advisorCommission: Number(r.advisor_commission || 300),
    capacity: Number(r.capacity || 15),
    status: String(r.status || 'Active'),
    notes: String(r.notes || ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  });

  const listDirectoryUsers = (): DirectoryUserRecord[] =>
    (db.prepare('SELECT * FROM directory_users ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapDirectoryUser);

  const getDirectoryUserById = (id: string): DirectoryUserRecord | null => {
    const row = db.prepare('SELECT * FROM directory_users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? mapDirectoryUser(row) : null;
  };

  const upsertDirectoryUser = (input: Partial<DirectoryUserRecord>): DirectoryUserRecord => {
    const ts = nowIso();
    const id = input.id && String(input.id).trim() ? String(input.id).trim() : `user-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const byId = getDirectoryUserById(id);
    const emailClean = String(input.email || byId?.email || '').trim().toLowerCase();
    const byEmailRow = !byId && emailClean
      ? (db.prepare('SELECT * FROM directory_users WHERE lower(email) = ?').get(emailClean) as Record<string, unknown> | undefined)
      : undefined;
    const existing = byId || (byEmailRow ? mapDirectoryUser(byEmailRow) : null);
    const finalId = existing?.id || id;
    const rec: DirectoryUserRecord = {
      id: finalId,
      fullName: String(input.fullName ?? existing?.fullName ?? 'User').trim(),
      email: String(input.email ?? existing?.email ?? '').trim(),
      phone: String(input.phone ?? existing?.phone ?? '').trim(),
      role: String(input.role ?? existing?.role ?? 'student').trim(),
      assignedAgentId: String(input.assignedAgentId ?? existing?.assignedAgentId ?? ''),
      assignedAgentName: String(input.assignedAgentName ?? existing?.assignedAgentName ?? ''),
      assignedAgentEmail: String(input.assignedAgentEmail ?? existing?.assignedAgentEmail ?? ''),
      assignedAgentPhone: String(input.assignedAgentPhone ?? existing?.assignedAgentPhone ?? ''),
      specializationTrack: String(input.specializationTrack ?? existing?.specializationTrack ?? ''),
      advisorCommission: Number(input.advisorCommission ?? existing?.advisorCommission ?? 300),
      capacity: Number(input.capacity ?? existing?.capacity ?? 15),
      status: String(input.status ?? existing?.status ?? 'Active'),
      notes: String(input.notes ?? existing?.notes ?? ''),
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO directory_users (
        id, full_name, email, phone, role, assigned_agent_id, assigned_agent_name,
        assigned_agent_email, assigned_agent_phone, specialization_track,
        advisor_commission, capacity, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        full_name = excluded.full_name,
        email = excluded.email,
        phone = excluded.phone,
        role = excluded.role,
        assigned_agent_id = excluded.assigned_agent_id,
        assigned_agent_name = excluded.assigned_agent_name,
        assigned_agent_email = excluded.assigned_agent_email,
        assigned_agent_phone = excluded.assigned_agent_phone,
        specialization_track = excluded.specialization_track,
        advisor_commission = excluded.advisor_commission,
        capacity = excluded.capacity,
        status = excluded.status,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.fullName, rec.email, rec.phone, rec.role, rec.assignedAgentId, rec.assignedAgentName,
      rec.assignedAgentEmail, rec.assignedAgentPhone, rec.specializationTrack,
      rec.advisorCommission, rec.capacity, rec.status, rec.notes, rec.createdAt, rec.updatedAt
    );
    return rec;
  };

  const deleteDirectoryUser = (id: string): boolean => {
    const res = db.prepare('DELETE FROM directory_users WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const mapStudentApplication = (r: Record<string, unknown>): StudentApplicationRecord => ({
    id: String(r.id),
    userId: String(r.user_id || r.id),
    fullName: String(r.full_name || ''),
    email: String(r.email || ''),
    phone: String(r.phone || ''),
    nationality: String(r.nationality || ''),
    targetCountry: String(r.target_country || 'Czech Republic'),
    serviceTrack: String(r.service_track || 'University Degree'),
    program: String(r.program || ''),
    level: String(r.level || ''),
    intake: String(r.intake || ''),
    status: String(r.status || 'Pending Review'),
    assignedAgentId: String(r.assigned_agent_id || ''),
    assignedAgentName: String(r.assigned_agent_name || ''),
    assignedAgentEmail: String(r.assigned_agent_email || ''),
    assignedAgentPhone: String(r.assigned_agent_phone || ''),
    adminNotes: String(r.admin_notes || ''),
    adminPrivateNotes: String(r.admin_private_notes || ''),
    serviceFee: String(r.service_fee || '1200'),
    requiredDepositAmount: String(r.required_deposit_amount || '500'),
    customDueAmount: String(r.custom_due_amount || ''),
    paymentDueDate: String(r.payment_due_date || ''),
    depositStatus: String(r.deposit_status || 'Pending Deposit'),
    advisorCommission: String(r.advisor_commission || '300'),
    payoutStatus: String(r.payout_status || 'Pending'),
    deposits: safeJsonParse<Array<Record<string, unknown>>>(String(r.deposits_json || '[]'), []),
    expenses: safeJsonParse<Array<Record<string, unknown>>>(String(r.expenses_json || '[]'), []),
    stepCustomData: safeJsonParse<Record<string, Record<string, unknown>>>(String(r.step_custom_data_json || '{}'), {}),
    stepCompletionTrail: safeJsonParse<number[]>(String(r.step_completion_trail_json || '[]'), []),
    submittedAt: String(r.submitted_at),
    updatedAt: String(r.updated_at),
  });

  const listStudentApplications = (): StudentApplicationRecord[] =>
    (db.prepare('SELECT * FROM student_applications ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>).map(mapStudentApplication);

  const getStudentApplicationById = (id: string): StudentApplicationRecord | null => {
    const row = db.prepare('SELECT * FROM student_applications WHERE id = ? OR user_id = ?').get(id, id) as Record<string, unknown> | undefined;
    return row ? mapStudentApplication(row) : null;
  };

  const upsertStudentApplication = (input: Partial<StudentApplicationRecord> & { id: string }): StudentApplicationRecord => {
    const ts = nowIso();
    const existing = getStudentApplicationById(input.id);
    const rec: StudentApplicationRecord = {
      id: existing?.id || input.id,
      userId: String(input.userId ?? existing?.userId ?? input.id),
      fullName: String(input.fullName ?? existing?.fullName ?? ''),
      email: String(input.email ?? existing?.email ?? ''),
      phone: String(input.phone ?? existing?.phone ?? ''),
      nationality: String(input.nationality ?? existing?.nationality ?? ''),
      targetCountry: String(input.targetCountry ?? existing?.targetCountry ?? 'Czech Republic'),
      serviceTrack: String(input.serviceTrack ?? existing?.serviceTrack ?? 'University Degree'),
      program: String(input.program ?? existing?.program ?? ''),
      level: String(input.level ?? existing?.level ?? ''),
      intake: String(input.intake ?? existing?.intake ?? ''),
      status: String(input.status ?? existing?.status ?? 'Pending Review'),
      assignedAgentId: String(input.assignedAgentId ?? existing?.assignedAgentId ?? ''),
      assignedAgentName: String(input.assignedAgentName ?? existing?.assignedAgentName ?? ''),
      assignedAgentEmail: String(input.assignedAgentEmail ?? existing?.assignedAgentEmail ?? ''),
      assignedAgentPhone: String(input.assignedAgentPhone ?? existing?.assignedAgentPhone ?? ''),
      adminNotes: String(input.adminNotes ?? existing?.adminNotes ?? ''),
      adminPrivateNotes: String(input.adminPrivateNotes ?? existing?.adminPrivateNotes ?? ''),
      serviceFee: String(input.serviceFee ?? existing?.serviceFee ?? '1200'),
      requiredDepositAmount: String(input.requiredDepositAmount ?? existing?.requiredDepositAmount ?? '500'),
      customDueAmount: String(input.customDueAmount ?? existing?.customDueAmount ?? ''),
      paymentDueDate: String(input.paymentDueDate ?? existing?.paymentDueDate ?? ''),
      depositStatus: String(input.depositStatus ?? existing?.depositStatus ?? 'Pending Deposit'),
      advisorCommission: String(input.advisorCommission ?? existing?.advisorCommission ?? '300'),
      payoutStatus: String(input.payoutStatus ?? existing?.payoutStatus ?? 'Pending'),
      deposits: Array.isArray(input.deposits) ? input.deposits : (existing?.deposits ?? []),
      expenses: Array.isArray(input.expenses) ? input.expenses : (existing?.expenses ?? []),
      stepCustomData: input.stepCustomData ?? existing?.stepCustomData ?? {},
      stepCompletionTrail: Array.isArray(input.stepCompletionTrail) ? input.stepCompletionTrail : (existing?.stepCompletionTrail ?? []),
      submittedAt: existing?.submittedAt ?? input.submittedAt ?? ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO student_applications (
        id, user_id, full_name, email, phone, nationality, target_country, service_track,
        program, level, intake, status, assigned_agent_id, assigned_agent_name,
        assigned_agent_email, assigned_agent_phone, admin_notes, admin_private_notes,
        service_fee, required_deposit_amount, custom_due_amount, payment_due_date,
        deposit_status, advisor_commission, payout_status, deposits_json, expenses_json,
        step_custom_data_json, step_completion_trail_json, submitted_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        user_id = excluded.user_id,
        full_name = excluded.full_name,
        email = excluded.email,
        phone = excluded.phone,
        nationality = excluded.nationality,
        target_country = excluded.target_country,
        service_track = excluded.service_track,
        program = excluded.program,
        level = excluded.level,
        intake = excluded.intake,
        status = excluded.status,
        assigned_agent_id = excluded.assigned_agent_id,
        assigned_agent_name = excluded.assigned_agent_name,
        assigned_agent_email = excluded.assigned_agent_email,
        assigned_agent_phone = excluded.assigned_agent_phone,
        admin_notes = excluded.admin_notes,
        admin_private_notes = excluded.admin_private_notes,
        service_fee = excluded.service_fee,
        required_deposit_amount = excluded.required_deposit_amount,
        custom_due_amount = excluded.custom_due_amount,
        payment_due_date = excluded.payment_due_date,
        deposit_status = excluded.deposit_status,
        advisor_commission = excluded.advisor_commission,
        payout_status = excluded.payout_status,
        deposits_json = excluded.deposits_json,
        expenses_json = excluded.expenses_json,
        step_custom_data_json = excluded.step_custom_data_json,
        step_completion_trail_json = excluded.step_completion_trail_json,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.userId, rec.fullName, rec.email, rec.phone, rec.nationality, rec.targetCountry, rec.serviceTrack,
      rec.program, rec.level, rec.intake, rec.status, rec.assignedAgentId, rec.assignedAgentName,
      rec.assignedAgentEmail, rec.assignedAgentPhone, rec.adminNotes, rec.adminPrivateNotes,
      rec.serviceFee, rec.requiredDepositAmount, rec.customDueAmount, rec.paymentDueDate,
      rec.depositStatus, rec.advisorCommission, rec.payoutStatus, JSON.stringify(rec.deposits), JSON.stringify(rec.expenses),
      JSON.stringify(rec.stepCustomData), JSON.stringify(rec.stepCompletionTrail), rec.submittedAt, rec.updatedAt
    );
    return rec;
  };

  const deleteStudentApplication = (id: string): boolean => {
    const res = db.prepare('DELETE FROM student_applications WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const mapUserDocument = (r: Record<string, unknown>, includeBase64 = false): UserDocumentRecord => ({
    id: String(r.id),
    userId: String(r.user_id || ''),
    userName: String(r.user_name || ''),
    userEmail: String(r.user_email || ''),
    docType: String(r.doc_type || 'Official Document'),
    fileName: String(r.file_name || 'document.pdf'),
    mimeType: String(r.mime_type || 'application/pdf'),
    base64: includeBase64 ? String(r.base64_content || '') : '',
    sizeKb: Number(r.size_kb || 0),
    legalizationState: String(r.legalization_state || 'None'),
    notesFromAdmin: String(r.notes || ''),
    assignedBySuperAdmin: Number(r.assigned_by_admin || 0) === 1,
    uploadedAt: String(r.uploaded_at),
    updatedAt: String(r.updated_at),
  });

  const listUserDocuments = (userId?: string): UserDocumentRecord[] => {
    if (userId && String(userId).trim()) {
      return (db.prepare('SELECT * FROM user_documents WHERE user_id = ? ORDER BY uploaded_at DESC').all(String(userId).trim()) as Array<Record<string, unknown>>).map((r) => mapUserDocument(r, false));
    }
    return (db.prepare('SELECT * FROM user_documents ORDER BY uploaded_at DESC').all() as Array<Record<string, unknown>>).map((r) => mapUserDocument(r, false));
  };

  const getUserDocumentById = (id: string): UserDocumentRecord | null => {
    const row = db.prepare('SELECT * FROM user_documents WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? mapUserDocument(row, true) : null;
  };

  const upsertUserDocument = (input: Partial<UserDocumentRecord> & { userId: string }): UserDocumentRecord => {
    const ts = nowIso();
    const id = input.id && String(input.id).trim() ? String(input.id).trim() : `doc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const b64 = String(input.base64 || '');
    const sizeKb = input.sizeKb ?? (b64 ? Math.max(1, Math.round((b64.length * 3) / 4 / 1024)) : 15);
    const rec: UserDocumentRecord = {
      id,
      userId: String(input.userId || '').trim(),
      userName: String(input.userName || '').trim(),
      userEmail: String(input.userEmail || '').trim(),
      docType: String(input.docType || 'Official Document').trim(),
      fileName: path.basename(String(input.fileName || 'document.pdf').trim()) || 'document.pdf',
      mimeType: String(input.mimeType || 'application/pdf').trim(),
      base64: b64,
      sizeKb: Number(sizeKb || 0),
      legalizationState: String(input.legalizationState || 'None').trim(),
      notesFromAdmin: String(input.notesFromAdmin || '').trim(),
      assignedBySuperAdmin: input.assignedBySuperAdmin !== false,
      uploadedAt: input.uploadedAt || ts,
      updatedAt: ts,
    };
    db.prepare(
      `INSERT INTO user_documents (
        id, user_id, user_name, user_email, doc_type, file_name, mime_type,
        base64_content, size_kb, legalization_state, notes, assigned_by_admin, uploaded_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        doc_type = excluded.doc_type,
        file_name = excluded.file_name,
        mime_type = excluded.mime_type,
        base64_content = excluded.base64_content,
        size_kb = excluded.size_kb,
        legalization_state = excluded.legalization_state,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    ).run(
      rec.id, rec.userId, rec.userName, rec.userEmail, rec.docType, rec.fileName, rec.mimeType,
      rec.base64, rec.sizeKb, rec.legalizationState, rec.notesFromAdmin, rec.assignedBySuperAdmin ? 1 : 0,
      rec.uploadedAt, rec.updatedAt
    );
    return rec;
  };

  const updateUserDocumentLegalization = (id: string, legalizationState: string): UserDocumentRecord | null => {
    const existing = getUserDocumentById(id);
    if (!existing) return null;
    const ts = nowIso();
    db.prepare('UPDATE user_documents SET legalization_state = ?, updated_at = ? WHERE id = ?').run(legalizationState, ts, id);
    return { ...existing, base64: '', legalizationState, updatedAt: ts };
  };

  const deleteUserDocument = (id: string): boolean => {
    const res = db.prepare('DELETE FROM user_documents WHERE id = ?').run(id);
    return res.changes > 0;
  };

  const BACKUP_TABLES = [
    'countries',
    'categories',
    'products',
    'orders',
    'order_onboarding',
    'site_settings',
    'customers',
    'customer_communications',
    'admin_notifications',
    'support_inquiries',
    'landing_versions',
    'admin_staff_users',
    'staff_tasks',
    'universities',
    'video_testimonials',
    'service_packages',
    'directory_users',
    'student_applications',
    'user_documents',
  ] as const;

  const exportDatabaseSnapshot = (): Record<string, unknown> => {
    const tables: Record<string, unknown[]> = {};
    for (const table of BACKUP_TABLES) {
      tables[table] = db.prepare(`SELECT * FROM ${table}`).all() as unknown[];
    }
    return {
      format: 'scb-marketplace-backup-v1',
      exportedAt: nowIso(),
      tables,
    };
  };

  const restoreDatabaseSnapshot = (snapshot: Record<string, unknown>): { restoredCounts: Record<string, number> } => {
    const tablesInput = snapshot?.tables;
    if (!tablesInput || typeof tablesInput !== 'object') {
      throw new Error('Invalid backup snapshot: missing "tables" object');
    }

    const restoredCounts: Record<string, number> = {};
    db.exec('BEGIN IMMEDIATE;');
    try {
      // Restore in parent -> child order for FK safety when applicable, clearing child -> parent first
      const reverseOrder = [...BACKUP_TABLES].reverse();
      for (const table of reverseOrder) {
        if (Array.isArray((tablesInput as Record<string, unknown>)[table])) {
          db.exec(`DELETE FROM ${table}`);
        }
      }

      for (const table of BACKUP_TABLES) {
        const rows = (tablesInput as Record<string, unknown>)[table];
        if (!Array.isArray(rows)) continue;
        const validCols = new Set(
          (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
        );
        let inserted = 0;
        for (const rawRow of rows) {
          if (!rawRow || typeof rawRow !== 'object') continue;
          const entries = Object.entries(rawRow as Record<string, unknown>).filter(([col]) => validCols.has(col));
          if (!entries.length) continue;
          const colsSql = entries.map(([col]) => `"${col}"`).join(', ');
          const placeholders = entries.map(() => '?').join(', ');
          const values = entries.map(([, val]) => (val === undefined ? null : (val as string | number | null)));
          db.prepare(`INSERT OR REPLACE INTO ${table} (${colsSql}) VALUES (${placeholders})`).run(...values);
          inserted += 1;
        }
        restoredCounts[table] = inserted;
      }
      db.exec('COMMIT;');
      return { restoredCounts };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  };

  return {
    db,
    dbPath,
    close: () => db.close(),
    getMinServicePriceEur,
    listCountries,
    getCountryBySlug,
    upsertCountry,
    deleteCountry,
    listCategories,
    getCategoryById,
    upsertCategory,
    deleteCategory,
    listProducts,
    getProductBySlug,
    getProductById,
    upsertProduct,
    reorderProducts,
    duplicateProduct,
    archiveProduct,
    deleteProduct,
    createOrder,
    getOrderByRef,
    getOrderByStripeSessionId,
    findRecentPendingOrderByEmailAndLink,
    listOrders,
    updateOrder,
    addOrderOnboardingEntry,
    listOrderOnboardingEntries,
    getSiteSettings,
    updateSiteSettings,
    recordWebhookEvent,
    hasWebhookEvent,
    listWebhookEvents,
    trackAnalyticsEvent,
    getAnalyticsSummary,
    addAuditLog,
    listAuditLogs,
    hasAdminCredential,
    getAdminCredential,
    claimFirstAdminCredential,
    upsertAdminCredential,
    listCustomers,
    getCustomerById,
    getCustomerByEmail,
    upsertCustomer,
    recalculateCustomerStats,
    addCustomerCommunication,
    listCustomerCommunications,
    createAdminNotification,
    listAdminNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    createSupportInquiry,
    listSupportInquiries,
    updateSupportInquiry,
    saveLandingVersion,
    listLandingVersions,
    getLandingVersion,
    listStaffUsers,
    getStaffUserByEmail,
    upsertStaffUser,
    deleteStaffUser,
    listStaffTasks,
    upsertStaffTask,
    deleteStaffTask,
    listUniversities,
    upsertUniversity,
    deleteUniversity,
    listVideoTestimonials,
    upsertVideoTestimonial,
    deleteVideoTestimonial,
    listServicePackages,
    upsertServicePackage,
    deleteServicePackage,
    listDirectoryUsers,
    getDirectoryUserById,
    upsertDirectoryUser,
    deleteDirectoryUser,
    listStudentApplications,
    getStudentApplicationById,
    upsertStudentApplication,
    deleteStudentApplication,
    listUserDocuments,
    getUserDocumentById,
    upsertUserDocument,
    updateUserDocumentLegalization,
    deleteUserDocument,
    exportDatabaseSnapshot,
    restoreDatabaseSnapshot,
  };
}

function runMigrations(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS countries (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      flag TEXT NOT NULL DEFAULT '🇪🇺',
      banner_url TEXT NOT NULL DEFAULT '',
      short_intro TEXT NOT NULL DEFAULT '',
      requirements_json TEXT NOT NULL DEFAULT '[]',
      programme_dependent_note TEXT NOT NULL DEFAULT '',
      deadlines_text TEXT NOT NULL DEFAULT '',
      universities_json TEXT NOT NULL DEFAULT '[]',
      faqs_json TEXT NOT NULL DEFAULT '[]',
      featured INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      short_desc TEXT NOT NULL DEFAULT '',
      full_desc TEXT NOT NULL DEFAULT '',
      price_eur REAL NOT NULL DEFAULT 115,
      currency TEXT NOT NULL DEFAULT 'EUR',
      category_id TEXT NOT NULL,
      country_slugs_json TEXT NOT NULL DEFAULT '[]',
      image_url TEXT NOT NULL DEFAULT '',
      icon_key TEXT NOT NULL DEFAULT 'document',
      stripe_payment_link TEXT NOT NULL DEFAULT '',
      country_payment_links_json TEXT NOT NULL DEFAULT '{}',
      stripe_product_id TEXT NOT NULL DEFAULT '',
      stripe_price_id TEXT NOT NULL DEFAULT '',
      price_verified INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      published INTEGER NOT NULL DEFAULT 1,
      archived INTEGER NOT NULL DEFAULT 0,
      featured INTEGER NOT NULL DEFAULT 0,
      badge_label TEXT NOT NULL DEFAULT '',
      processing_time TEXT NOT NULL DEFAULT '',
      deliverables_json TEXT NOT NULL DEFAULT '[]',
      requirements_json TEXT NOT NULL DEFAULT '[]',
      process_steps_json TEXT NOT NULL DEFAULT '[]',
      exclusions_text TEXT NOT NULL DEFAULT '',
      refund_policy_text TEXT NOT NULL DEFAULT '',
      faqs_json TEXT NOT NULL DEFAULT '[]',
      onboarding_instructions TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_ref TEXT UNIQUE NOT NULL,
      product_id TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      product_name TEXT NOT NULL,
      country_slug TEXT NOT NULL,
      country_name TEXT NOT NULL,
      amount_eur REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'Awaiting Payment',
      delivery_status TEXT NOT NULL DEFAULT 'Pending Payment',
      stripe_session_id TEXT NOT NULL DEFAULT '',
      stripe_payment_intent_id TEXT NOT NULL DEFAULT '',
      stripe_payment_link_used TEXT NOT NULL DEFAULT '',
      assigned_staff TEXT NOT NULL DEFAULT '',
      internal_notes TEXT NOT NULL DEFAULT '',
      onboarding_token TEXT NOT NULL,
      eu_withdrawal_consent INTEGER NOT NULL DEFAULT 0,
      eu_consent_timestamp TEXT NOT NULL DEFAULT '',
      receipt_sent_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_onboarding (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL DEFAULT '',
      note_text TEXT NOT NULL DEFAULT '',
      submitted_by_email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      stripe_event_id TEXT UNIQUE NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      payload_summary TEXT NOT NULL DEFAULT '',
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id TEXT PRIMARY KEY,
      event_name TEXT NOT NULL,
      country_slug TEXT NOT NULL DEFAULT '',
      product_slug TEXT NOT NULL DEFAULT '',
      category_slug TEXT NOT NULL DEFAULT '',
      session_anon_id TEXT NOT NULL DEFAULT '',
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_credentials (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      country_slug TEXT NOT NULL DEFAULT '',
      preferred_language TEXT NOT NULL DEFAULT 'en',
      tags_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      total_spent_eur REAL NOT NULL DEFAULT 0,
      orders_count INTEGER NOT NULL DEFAULT 0,
      last_order_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_communications (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_email TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'note',
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      actor_email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      link_tab TEXT NOT NULL DEFAULT 'mkt-overview',
      entity_id TEXT NOT NULL DEFAULT '',
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_inquiries (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'general',
      name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      country_slug TEXT NOT NULL DEFAULT '',
      order_ref TEXT NOT NULL DEFAULT '',
      product_id TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      staff_reply TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS landing_versions (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT 'admin',
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_staff_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'support_staff',
      password_hash TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'normal',
      assigned_to TEXT NOT NULL DEFAULT '',
      assigned_to_name TEXT NOT NULL DEFAULT '',
      assigned_to_email TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS universities (
      id TEXT PRIMARY KEY,
      country TEXT NOT NULL DEFAULT 'Czech Republic',
      country_total_univ INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      website TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'Public',
      science_subjects INTEGER NOT NULL DEFAULT 0,
      commerce_subjects INTEGER NOT NULL DEFAULT 0,
      arts_subjects INTEGER NOT NULL DEFAULT 0,
      engineering_subjects INTEGER NOT NULL DEFAULT 0,
      tuition_fees TEXT NOT NULL DEFAULT 'Contact Faculty',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS video_testimonials (
      id TEXT PRIMARY KEY,
      student_name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      university TEXT NOT NULL DEFAULT '',
      program TEXT NOT NULL DEFAULT '',
      quote TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL DEFAULT 5,
      video_url TEXT NOT NULL,
      poster_url TEXT NOT NULL DEFAULT '',
      video_type TEXT NOT NULL DEFAULT 'mp4',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS service_packages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price_eur REAL NOT NULL DEFAULT 0,
      advisor_commission REAL NOT NULL DEFAULT 0,
      target_program TEXT NOT NULL DEFAULT 'All Degrees',
      description TEXT NOT NULL DEFAULT '',
      inclusions_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS directory_users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'student',
      assigned_agent_id TEXT NOT NULL DEFAULT '',
      assigned_agent_name TEXT NOT NULL DEFAULT '',
      assigned_agent_email TEXT NOT NULL DEFAULT '',
      assigned_agent_phone TEXT NOT NULL DEFAULT '',
      specialization_track TEXT NOT NULL DEFAULT '',
      advisor_commission REAL NOT NULL DEFAULT 300,
      capacity INTEGER NOT NULL DEFAULT 15,
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      full_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      nationality TEXT NOT NULL DEFAULT '',
      target_country TEXT NOT NULL DEFAULT 'Czech Republic',
      service_track TEXT NOT NULL DEFAULT 'University Degree',
      program TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL DEFAULT '',
      intake TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending Review',
      assigned_agent_id TEXT NOT NULL DEFAULT '',
      assigned_agent_name TEXT NOT NULL DEFAULT '',
      assigned_agent_email TEXT NOT NULL DEFAULT '',
      assigned_agent_phone TEXT NOT NULL DEFAULT '',
      admin_notes TEXT NOT NULL DEFAULT '',
      admin_private_notes TEXT NOT NULL DEFAULT '',
      service_fee TEXT NOT NULL DEFAULT '1200',
      required_deposit_amount TEXT NOT NULL DEFAULT '500',
      custom_due_amount TEXT NOT NULL DEFAULT '',
      payment_due_date TEXT NOT NULL DEFAULT '',
      deposit_status TEXT NOT NULL DEFAULT 'Pending Deposit',
      advisor_commission TEXT NOT NULL DEFAULT '300',
      payout_status TEXT NOT NULL DEFAULT 'Pending',
      deposits_json TEXT NOT NULL DEFAULT '[]',
      expenses_json TEXT NOT NULL DEFAULT '[]',
      step_custom_data_json TEXT NOT NULL DEFAULT '{}',
      step_completion_trail_json TEXT NOT NULL DEFAULT '[]',
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      user_email TEXT NOT NULL DEFAULT '',
      doc_type TEXT NOT NULL DEFAULT 'Official Document',
      file_name TEXT NOT NULL DEFAULT 'document.pdf',
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      base64_content TEXT NOT NULL DEFAULT '',
      size_kb INTEGER NOT NULL DEFAULT 0,
      legalization_state TEXT NOT NULL DEFAULT 'None',
      notes TEXT NOT NULL DEFAULT '',
      assigned_by_admin INTEGER NOT NULL DEFAULT 1,
      uploaded_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const ensureColumn = (table: string, col: string, ddl: string) => {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
    }
  };

  ensureColumn('products', 'discount_price_eur', 'REAL');
  ensureColumn('products', 'country_prices_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('countries', 'study_opportunities_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('countries', 'tuition_info', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('countries', 'visa_info', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('countries', 'seo_title', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('countries', 'seo_description', "TEXT NOT NULL DEFAULT ''");

  db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (1, ?)').run(nowIso());
  db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (2, ?)').run(nowIso());
  db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (3, ?)').run(nowIso());
}

function seedInitialData(db: DatabaseSync) {
  const ts = nowIso();

  const countryCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM countries').get() as { cnt: number }).cnt);
  if (countryCount === 0) {
    const insertCountry = db.prepare(
      `INSERT INTO countries (
        id, slug, name, flag, banner_url, short_intro, requirements_json,
        programme_dependent_note, deadlines_text, universities_json, faqs_json,
        featured, sort_order, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of DEFAULT_COUNTRIES) {
      insertCountry.run(
        c.id,
        c.slug,
        c.name,
        c.flag,
        c.bannerUrl,
        c.shortIntro,
        JSON.stringify(c.requirements),
        c.programmeDependentNote,
        c.deadlines,
        JSON.stringify(c.universities),
        JSON.stringify(c.faqs),
        c.featured ? 1 : 0,
        c.sortOrder,
        c.active ? 1 : 0,
        ts,
        ts
      );
    }
  }

  const categoryCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM categories').get() as { cnt: number }).cnt);
  if (categoryCount === 0) {
    const insertCategory = db.prepare(
      `INSERT INTO categories (id, slug, name, description, sort_order, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const cat of DEFAULT_CATEGORIES) {
      insertCategory.run(cat.id, cat.slug, cat.name, cat.description, cat.sortOrder, cat.active ? 1 : 0, ts, ts);
    }
  }

  const productCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number }).cnt);
  if (productCount === 0) {
    const insertProduct = db.prepare(
      `INSERT INTO products (
        id, slug, name, short_desc, full_desc, price_eur, currency, category_id,
        country_slugs_json, image_url, icon_key, stripe_payment_link, country_payment_links_json,
        stripe_product_id, stripe_price_id, price_verified, active, published, archived,
        featured, badge_label, processing_time, deliverables_json, requirements_json,
        process_steps_json, exclusions_text, refund_policy_text, faqs_json,
        onboarding_instructions, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const p of DEFAULT_PRODUCTS) {
      insertProduct.run(
        p.id,
        p.slug,
        p.name,
        p.shortDesc,
        p.fullDesc,
        p.priceEur,
        p.currency,
        p.categoryId,
        JSON.stringify(p.countrySlugs),
        p.imageUrl,
        p.iconKey,
        p.stripePaymentLink,
        JSON.stringify(p.countryPaymentLinks),
        p.stripeProductId,
        p.stripePriceId,
        p.priceVerified ? 1 : 0,
        p.active ? 1 : 0,
        p.published ? 1 : 0,
        p.archived ? 1 : 0,
        p.featured ? 1 : 0,
        p.badgeLabel,
        p.processingTime,
        JSON.stringify(p.deliverables),
        JSON.stringify(p.requirements),
        JSON.stringify(p.processSteps),
        p.exclusions,
        p.refundPolicy,
        JSON.stringify(p.faqs),
        p.onboardingInstructions,
        p.sortOrder,
        ts,
        ts
      );
    }
  }

  const settingsCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM site_settings').get() as { cnt: number }).cnt);
  if (settingsCount === 0) {
    db.prepare(`INSERT INTO site_settings (key, value_json, updated_at) VALUES ('main', ?, ?)`).run(
      JSON.stringify(DEFAULT_SITE_SETTINGS),
      ts
    );
  } else {
    const existingRow = db.prepare("SELECT value_json FROM site_settings WHERE key = 'main' LIMIT 1").get() as
      | { value_json?: string }
      | undefined;
    if (existingRow?.value_json) {
      const parsedSettings = safeJsonParse<Record<string, unknown>>(existingRow.value_json, {});
      let changed = false;
      if (parsedSettings.registeredAddress === 'Veveří 111, Brno, Czech Republic') {
        parsedSettings.registeredAddress = DEFAULT_SITE_SETTINGS.registeredAddress;
        changed = true;
      }
      if (parsedSettings.whatsapp === '+420 777 000 000') {
        parsedSettings.whatsapp = DEFAULT_SITE_SETTINGS.whatsapp;
        changed = true;
      }
      if (changed) {
        db.prepare(`UPDATE site_settings SET value_json = ?, updated_at = ? WHERE key = 'main'`).run(
          JSON.stringify(parsedSettings),
          ts
        );
      }
    }
  }

  const pkgCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM service_packages').get() as { cnt: number }).cnt);
  if (pkgCount === 0) {
    const starterPackages = [
      {
        id: 'pkg-std',
        name: 'Standard European University Package',
        priceEur: 1450,
        advisorCommission: 300,
        targetProgram: 'Bachelor / Master Degree',
        description: 'Full university matching, application processing, diploma sworn translation & exam prep.',
        inclusions: [
          'University Selection & Application (Up to 3 Faculties)',
          'Sworn Czech Translation of Diploma & Marksheets',
          'Nostrification File Verification & Equivalence Handling',
          'Online Entrance Exam Mock Preparation & Interview Coaching',
        ],
      },
      {
        id: 'pkg-visa',
        name: 'Premium Czech Visa & Legalization Package',
        priceEur: 2450,
        advisorCommission: 500,
        targetProgram: 'Full Degree & Study Visa',
        description: 'End-to-end Ministry Apostille, Czech Embassy Superlegalization & Embassy Visa slot booking.',
        inclusions: [
          'Everything in Standard European Package',
          'Ministry Apostille & Embassy Superlegalization',
          'Certified Dormitory Accommodation Contract in Brno / Prague',
          'Czech Embassy Visa Slot Appointment Booking & Interview Prep',
          'Health Insurance & Proof of Funds Financial Guidance',
        ],
      },
      {
        id: 'pkg-vip',
        name: 'VIP Executive Concierge & Relocation Package',
        priceEur: 3850,
        advisorCommission: 850,
        targetProgram: 'Full VIP All-Inclusive',
        description: 'All-inclusive VIP service with Brno airport greeting, local SIM card, bank account opening, and residence permit registration.',
        inclusions: [
          'Everything in Premium Visa Package',
          'VIP Private Airport Greeting & Transfer in Vienna / Prague / Brno',
          'Czech SIM Card, Public Transit Pass & Bank Account Setup',
          'Foreigners Police Residence Registration in Brno',
          '24/7 Personal Counselor Support throughout 1st Academic Year',
        ],
      },
    ];
    const stmt = db.prepare(
      `INSERT INTO service_packages (id, name, price_eur, advisor_commission, target_program, description, inclusions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const pkg of starterPackages) {
      stmt.run(pkg.id, pkg.name, pkg.priceEur, pkg.advisorCommission, pkg.targetProgram, pkg.description, JSON.stringify(pkg.inclusions), ts, ts);
    }
  }

  const uniCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM universities').get() as { cnt: number }).cnt);
  if (uniCount === 0) {
    const starterUnis = [
      { id: 'uni-cz-1', country: 'Czech Republic', countryTotalUniv: 26, name: 'Charles University (Prague)', website: 'https://cuni.cz', type: 'Public', scienceSubjects: 45, commerceSubjects: 30, artsSubjects: 38, engineeringSubjects: 22, tuitionFees: 'Free (Czech) / €3,000 – €15,000/yr (English)' },
      { id: 'uni-cz-2', country: 'Czech Republic', countryTotalUniv: 26, name: 'Masaryk University (Brno)', website: 'https://www.muni.cz', type: 'Public', scienceSubjects: 40, commerceSubjects: 28, artsSubjects: 35, engineeringSubjects: 18, tuitionFees: 'Free (Czech) / €2,500 – €11,500/yr (English)' },
      { id: 'uni-cz-3', country: 'Czech Republic', countryTotalUniv: 26, name: 'Czech Technical University in Prague (CTU)', website: 'https://www.cvut.cz', type: 'Public', scienceSubjects: 30, commerceSubjects: 10, artsSubjects: 6, engineeringSubjects: 60, tuitionFees: 'Free (Czech) / €2,200 – €5,500/yr (English)' },
      { id: 'uni-cz-4', country: 'Czech Republic', countryTotalUniv: 26, name: 'Brno University of Technology (BUT)', website: 'https://www.vut.cz', type: 'Public', scienceSubjects: 25, commerceSubjects: 12, artsSubjects: 8, engineeringSubjects: 52, tuitionFees: 'Free (Czech) / €2,000 – €5,000/yr (English)' },
      { id: 'uni-cz-5', country: 'Czech Republic', countryTotalUniv: 26, name: 'Prague University of Economics and Business (VŠE)', website: 'https://www.vse.cz', type: 'Public', scienceSubjects: 10, commerceSubjects: 55, artsSubjects: 12, engineeringSubjects: 5, tuitionFees: 'Free (Czech) / €2,500 – €5,000/yr (English)' },
      { id: 'uni-pl-1', country: 'Poland', countryTotalUniv: 130, name: 'Jagiellonian University (Krakow)', website: 'https://www.uj.edu.pl', type: 'Public', scienceSubjects: 42, commerceSubjects: 25, artsSubjects: 36, engineeringSubjects: 15, tuitionFees: '€2,000 – €4,500/yr' },
      { id: 'uni-pl-2', country: 'Poland', countryTotalUniv: 130, name: 'University of Warsaw', website: 'https://www.uw.edu.pl', type: 'Public', scienceSubjects: 50, commerceSubjects: 35, artsSubjects: 45, engineeringSubjects: 10, tuitionFees: '€1,800 – €4,200/yr' },
      { id: 'uni-hu-1', country: 'Hungary', countryTotalUniv: 64, name: 'Eötvös Loránd University (ELTE)', website: 'https://www.elte.hu', type: 'Public', scienceSubjects: 45, commerceSubjects: 25, artsSubjects: 40, engineeringSubjects: 8, tuitionFees: '€2,400 – €4,800/yr' },
      { id: 'uni-de-1', country: 'Germany', countryTotalUniv: 422, name: 'Technical University of Munich (TUM)', website: 'https://www.tum.de', type: 'Public', scienceSubjects: 65, commerceSubjects: 35, artsSubjects: 15, engineeringSubjects: 85, tuitionFees: '€0 – €6,000/yr' },
      { id: 'uni-at-1', country: 'Austria', countryTotalUniv: 70, name: 'University of Vienna', website: 'https://www.univie.ac.at', type: 'Public', scienceSubjects: 60, commerceSubjects: 35, artsSubjects: 65, engineeringSubjects: 0, tuitionFees: '€1,500/yr (Non-EU)' },
      { id: 'uni-it-1', country: 'Italy', countryTotalUniv: 98, name: 'University of Bologna', website: 'https://www.unibo.it', type: 'Public', scienceSubjects: 55, commerceSubjects: 35, artsSubjects: 60, engineeringSubjects: 40, tuitionFees: '€1,000 – €3,800/yr' },
      { id: 'uni-ie-1', country: 'Ireland', countryTotalUniv: 22, name: 'Trinity College Dublin', website: 'https://www.tcd.ie', type: 'Public', scienceSubjects: 50, commerceSubjects: 30, artsSubjects: 45, engineeringSubjects: 25, tuitionFees: '€14,000 – €26,000/yr' },
    ];
    const stmt = db.prepare(
      `INSERT INTO universities (
        id, country, country_total_univ, name, website, type,
        science_subjects, commerce_subjects, arts_subjects, engineering_subjects,
        tuition_fees, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const u of starterUnis) {
      stmt.run(u.id, u.country, u.countryTotalUniv, u.name, u.website, u.type, u.scienceSubjects, u.commerceSubjects, u.artsSubjects, u.engineeringSubjects, u.tuitionFees, ts, ts);
    }
  }

  const vtCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM video_testimonials').get() as { cnt: number }).cnt);
  if (vtCount === 0) {
    const starterVts = [
      { id: 'vt-1', studentName: 'Rahim A.', location: 'Dhaka, Bangladesh', university: 'Masaryk University, Brno 🇨🇿', program: 'BSc Computer Science', quote: 'CzechBridge guided me through every step — from choosing my university in Brno to my visa interview in Dhaka. I am now studying Computer Science in the Czech Republic!', rating: 5, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', posterUrl: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=800&auto=format&fit=crop&q=80', videoType: 'mp4' },
      { id: 'vt-2', studentName: 'Fatima K.', location: 'Chattogram, Bangladesh', university: 'Charles University, Prague 🇨🇿', program: 'MSc Business & Economics', quote: 'The document checklist and online upload made everything simple. Their team answered my questions within hours, every time.', rating: 5, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4', posterUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800&auto=format&fit=crop&q=80', videoType: 'mp4' },
      { id: 'vt-3', studentName: 'Imran H.', location: 'Sylhet, Bangladesh', university: 'Technical University of Munich 🇩🇪', program: 'MSc Mechanical Engineering', quote: 'Honest, transparent and fast. They helped me get admission to TUM in Germany and assisted with my blocked account and visa paperwork.', rating: 5, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4', posterUrl: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=800&auto=format&fit=crop&q=80', videoType: 'mp4' },
      { id: 'vt-4', studentName: 'Ananya S.', location: 'Delhi, India', university: 'Warsaw University of Technology 🇵🇱', program: 'BSc Automotive Engineering', quote: 'I wanted to study in Poland for engineering. Czech Bridge took care of my university pre-enrolment, e-Konsulat appointment, and housing in Warsaw!', rating: 5, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4', posterUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=800&auto=format&fit=crop&q=80', videoType: 'mp4' },
    ];
    const stmt = db.prepare(
      `INSERT INTO video_testimonials (id, student_name, location, university, program, quote, rating, video_url, poster_url, video_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const v of starterVts) {
      stmt.run(v.id, v.studentName, v.location, v.university, v.program, v.quote, v.rating, v.videoUrl, v.posterUrl, v.videoType, ts, ts);
    }
  }
}
