export type ProductBadge = 'Popular' | 'Recommended' | 'Best Value' | 'New Service' | '';

export type PaymentStatus =
  | 'Awaiting Payment'
  | 'Payment Verification Pending'
  | 'Paid'
  | 'Payment Failed'
  | 'Refunded';

export type DeliveryStatus =
  | 'Pending Payment'
  | 'Onboarding Ready'
  | 'Documents Requested'
  | 'In Progress'
  | 'Completed'
  | 'On Hold'
  | 'Cancelled / Refunded';

export interface CountryFaq {
  question: string;
  answer: string;
}

export interface CountryUniversity {
  name: string;
  city: string;
  type: 'Public' | 'Private';
  website?: string;
}

export interface Country {
  id: string;
  slug: string;
  name: string;
  flag: string;
  bannerUrl: string;
  shortIntro: string;
  requirements: string[];
  programmeDependentNote: string;
  deadlines: string;
  universities: CountryUniversity[];
  faqs: CountryFaq[];
  studyOpportunities?: string[];
  tuitionInfo?: string;
  visaInfo?: string;
  seoTitle?: string;
  seoDescription?: string;
  featured: boolean;
  sortOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductFaq {
  question: string;
  answer: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  shortDesc: string;
  fullDesc: string;
  priceEur: number;
  discountPriceEur?: number | null;
  countryPrices?: Record<string, number>;
  currency: 'EUR';
  categoryId: string;
  categoryName?: string;
  countrySlugs: string[];
  imageUrl: string;
  iconKey: string;
  stripePaymentLink: string;
  countryPaymentLinks: Record<string, string>;
  stripeProductId: string;
  stripePriceId: string;
  priceVerified: boolean;
  active: boolean;
  published: boolean;
  archived: boolean;
  featured: boolean;
  badgeLabel: ProductBadge;
  processingTime: string;
  deliverables: string[];
  requirements: string[];
  processSteps: string[];
  exclusions: string;
  refundPolicy: string;
  faqs: ProductFaq[];
  onboardingInstructions: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  orderRef: string;
  productId: string;
  productSlug: string;
  productName: string;
  countrySlug: string;
  countryName: string;
  amountEur: number;
  currency: 'EUR';
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes: string;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  stripeSessionId: string;
  stripePaymentIntentId: string;
  stripePaymentLinkUsed: string;
  assignedStaff: string;
  internalNotes: string;
  onboardingToken: string;
  euWithdrawalConsent: boolean;
  euConsentTimestamp: string;
  receiptSentAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderOnboardingEntry {
  id: string;
  orderId: string;
  orderRef: string;
  entryType: 'note' | 'document';
  fileName: string;
  mimeType: string;
  filePath: string;
  noteText: string;
  submittedByEmail: string;
  createdAt: string;
}

export interface LegalPolicies {
  terms: string;
  privacy: string;
  refund: string;
  cookie: string;
  serviceDelivery: string;
}

export interface LandingPageNavItem {
  id: string;
  label: string;
  href: string;
  hasMegaMenu?: boolean;
  visible: boolean;
}

export interface LandingPageLifestyleChapter {
  id: string;
  keyword: string;
  headline: string;
  body: string;
  note?: string;
  imageUrl: string;
  videoUrl?: string;
  ctaLabel: string;
  ctaHref: string;
}

export interface LandingPageOpportunityCard {
  id: string;
  title: string;
  keyword: string;
  description: string;
  ctaLabel: string;
  ctaHref: string;
  size: 'wide' | 'tall' | 'normal';
  imageUrl: string;
  tone: 'navy' | 'ivory' | 'emerald' | 'blue';
}

export interface LandingPageStep {
  number: string;
  title: string;
  description: string;
}

export interface LandingPageConfig {
  brandPalette: {
    midnightNavy: string;
    deepBlue: string;
    emeraldGreen: string;
    champagneGold: string;
    softIvory: string;
    pureWhite: string;
  };
  navigation: {
    ctaLabel: string;
    ctaHref: string;
    hideOnScrollDown: boolean;
    items: LandingPageNavItem[];
  };
  hero: {
    headline: string;
    subtitle: string;
    primaryCtaLabel: string;
    primaryCtaHref: string;
    secondaryCtaLabel: string;
    secondaryCtaHref: string;
    backgroundImageUrl: string;
    backgroundVideoUrl: string;
    rotatingPrefix: string;
    rotatingKeywords: string[];
    keywordSpeedMs: number;
  };
  lifestyle: {
    title: string;
    subtitle: string;
    chapters: LandingPageLifestyleChapter[];
  };
  opportunityWall: {
    title: string;
    subtitle: string;
    cards: LandingPageOpportunityCard[];
  };
  destinationsSection: {
    title: string;
    subtitle: string;
  };
  storytelling: {
    statements: string[];
    finalHeadline: string;
    ctaLabel: string;
    ctaHref: string;
    backgroundImageUrl: string;
  };
  servicesSection: {
    title: string;
    subtitle: string;
    ctaLabel: string;
    ctaHref: string;
  };
  howItWorks: {
    title: string;
    subtitle: string;
    steps: LandingPageStep[];
  };
  closingCta: {
    headline: string;
    subtitle: string;
    primaryCtaLabel: string;
    primaryCtaHref: string;
    secondaryCtaLabel: string;
    secondaryCtaHref: string;
    backgroundImageUrl: string;
  };
  sectionsOrder: string[];
  sectionVisibility: Record<string, boolean>;
}

export interface SiteSettings {
  companyName: string;
  legalOperator: string;
  companyRegistrationNumber: string;
  companyVatId: string;
  registeredAddress: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  supportEmail: string;
  admissionsEmail: string;
  salesEmail?: string;
  whatsapp: string;
  socialLinks: {
    linkedin?: string;
    instagram?: string;
    facebook?: string;
  };
  homepageHeadline: string;
  homepageSubheadline: string;
  homepageBanners: Array<{ title: string; subtitle: string; imageUrl: string; linkUrl: string }>;
  featuredProductIds: string[];
  featuredCountrySlugs: string[];
  legalPolicies: LegalPolicies;
  seo: {
    defaultTitle: string;
    defaultDescription: string;
    canonicalBaseUrl: string;
  };
  cookieConsentText: string;
  analyticsEnabledByDefault: boolean;
  minServicePriceEur?: number;
  allowAdminMinPriceOverride?: boolean;
  faviconUrl?: string;
  footerText?: string;
  announcementBanner?: string;
  landingPage: LandingPageConfig;
  landingPageDraft?: LandingPageConfig;
}

export interface AnalyticsEvent {
  id: string;
  eventName: string;
  countrySlug: string;
  productSlug: string;
  categorySlug: string;
  sessionAnonId: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Customer {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  countrySlug: string;
  preferredLanguage: string;
  tags: string[];
  notes: string;
  totalSpentEur: number;
  ordersCount: number;
  lastOrderAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerCommunication {
  id: string;
  customerId: string;
  customerEmail: string;
  channel: 'email' | 'whatsapp' | 'note' | 'system';
  subject: string;
  message: string;
  actorEmail: string;
  createdAt: string;
}

export interface AdminNotification {
  id: string;
  type: 'payment' | 'order' | 'inquiry' | 'missing_link' | 'onboarding' | 'system' | 'refund';
  severity: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  linkTab: string;
  entityId: string;
  read: boolean;
  createdAt: string;
}

export interface SupportInquiry {
  id: string;
  name: string;
  email: string;
  countrySlug: string;
  orderRef: string;
  productId: string;
  productName: string;
  type: 'general' | 'payment_link_request';
  message: string;
  status: 'new' | 'in_progress' | 'resolved' | 'archived';
  staffReply: string;
  createdAt: string;
  updatedAt: string;
}

export interface LandingVersion {
  id: string;
  label: string;
  createdBy: string;
  landingPage: LandingPageConfig;
  createdAt: string;
}

export interface AdminStaffUser {
  id: string;
  email: string;
  fullName: string;
  role: 'super_admin' | 'admin' | 'finance_manager' | 'counselor' | 'content_manager' | 'support_staff';
  active: boolean;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffTask {
  id: string;
  title: string;
  description: string;
  priority: 'high' | 'normal' | 'low';
  status: 'todo' | 'in_progress' | 'done';
  assignedTo: string;
  assignedToName: string;
  assignedToEmail: string;
  dueDate: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
