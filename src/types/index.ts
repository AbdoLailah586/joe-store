export type CategoryKey = 
  | 'all'
  | 'smartphones'
  | 'iphones'
  | 'feature_phones'
  | 'smartwatches'
  | 'audio'
  | 'headsets'
  | 'headphones'
  | 'wired_earphones'
  | 'retro_radios'
  | 'chargers_cables'
  | 'chargers'
  | 'cables'
  | 'car_chargers'
  | 'wireless_chargers'
  | 'desktop_chargers'
  | 'powerbanks'
  | 'cases_protection'
  | 'screen_protectors'
  | 'holders_stands'
  | 'straps_bands'
  | 'smart_rings'
  | 'trackers'
  | 'photography_mics'
  | 'car_accessories'
  | 'speakers'
  | 'adapters'
  | 'printers'
  | 'gaming'
  | 'smart_cameras'
  | 'memory_storage'
  | 'stylus_pens'
  | 'incense_burners'
  | 'fans_lighting'
  | 'accessories'
  | (string & {});

export interface ProductSocialLinks {
  facebook?: string;
  tiktok?: string;
  instagram?: string;
}

export interface CustomCategory {
  key: string;
  name_ar: string;
  name_en: string;
  image: string;
}

export interface DiscountCoupon {
  id: string;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number; // e.g. 10 for 10% or 50 for 50 EGP
  min_order_amount?: number;
  max_discount_amount?: number;
  is_active: boolean;
  used_by?: string[]; // IDs, phone numbers, or emails of accounts who placed an order with this coupon
  created_at: string;
}

export type ProductCondition = 'brand_new' | 'mint' | 'used_good' | 'unknown' | '';

export interface ProductFeatureBanner {
  title: string;
  title_ar?: string;
  title_en?: string;
  subtitle?: string;
  subtitle_ar?: string;
  subtitle_en?: string;
  description: string;
  description_ar?: string;
  description_en?: string;
  image_url: string;
  tag?: string;
  tag_ar?: string;
  tag_en?: string;
}

export interface CustomerReviewItem {
  id: string;
  author: string;
  location?: string;
  rating: number;
  date: string;
  title: string;
  comment: string;
  verified_purchase: boolean;
  helpful_count: number;
  avatar?: string;
  images?: string[];
}

export interface ProductReview {
  id: string;
  product_id: string;
  product_name_ar?: string;
  author_name: string;
  author_phone?: string;
  user_id?: string;
  session_id?: string;
  rating: number;
  comment: string;
  images: string[];
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  updated_at?: string;
}

export interface RatingBreakdown {
  five_star: number;
  four_star: number;
  three_star: number;
  two_star: number;
  one_star: number;
}

export interface Product {
  id: string;
  sku?: string;
  asin?: string;
  model_name?: string;
  catalog_status?: 'verified' | 'estimated';
  image_is_illustrative?: boolean;
  data_sources?: { url: string; title?: string }[];
  social_links?: ProductSocialLinks;
  source_row?: number;
  source_item_code?: string;
  source_name?: string;
  raw_source_stock?: number;
  name_ar: string;
  name_en: string;
  brand: string;
  category: CategoryKey;
  condition: ProductCondition;
  battery_health?: number | null; // e.g. 85, 92, 97, 100 or null
  storage?: string; // '128GB', '256GB', '512GB', '1TB'
  color_ar?: string; // 'أبيض', 'أزرق', 'زيتي', 'بينك'
  color_en?: string;
  color_hex?: string;
  available_colors?: { name_ar: string; name_en: string; hex: string }[];
  available_storages?: string[];
  price: number;
  original_price?: number;
  discount_percentage?: number;
  stock: number;
  recorded_stock?: number;
  recorded_images?: string[];
  in_stock: boolean;
  images: string[];
  description_ar: string;
  description_en: string;
  specs: { [key: string]: string };
  specs_ar?: { [key: string]: string };
  specs_en?: { [key: string]: string };
  warranty?: string;
  warranty_en?: string;
  warranty_months: number;
  rating: number;
  reviews_count: number;
  is_featured?: boolean;
  is_flash_sale?: boolean;
  is_best_seller?: boolean;
  is_active?: boolean;
  cost_price?: number;
  created_at?: string;
  bought_past_month?: number;
  about_item?: string[];
  about_item_ar?: string[];
  about_item_en?: string[];
  quick_specs?: { [key: string]: string };
  quick_specs_ar?: { [key: string]: string };
  quick_specs_en?: { [key: string]: string };
  feature_banners?: ProductFeatureBanner[];
  frequently_bought_together?: string[];
  rating_breakdown?: RatingBreakdown;
  customer_reviews?: CustomerReviewItem[];
  model_variants?: { name: string; id?: string; price?: number }[];
}

export interface CartItem {
  product: Product;
  quantity: number;
  selected_storage?: string;
  selected_color?: string;
}

export type PaymentMethod = 'cod' | 'instapay' | 'vodafone_cash' | 'credit_card' | 'card';
export type PaymentScope = 'full' | 'deposit';
export type PaymentStatus = 'unpaid' | 'deposit_paid' | 'paid' | 'verified';
export type DepositMode = 'fixed' | 'percentage' | 'shipping_fee';
export interface DepositSettings {
  mode?: DepositMode;
  fixed_amount?: number;
  percentage?: number;
  min_amount?: number;
  allow_cod?: boolean;
}
export type PaymentGatewayProvider = 'none' | 'kashier' | 'paymob';
export type PaymentGatewayMode = 'test' | 'live';

export interface PaymentGatewayPublicState {
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  configured: boolean;
  methods: {
    card: boolean;
    wallet: boolean;
    instapay: boolean;
  };
}
export type OrderStatus = 
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface DeliveryAddressFields {
  address_type?: 'home' | 'work' | 'other';
  district?: string;
  street?: string;
  building_no?: string;
  floor_no?: string;
  apartment_no?: string;
  landmark?: string;
  postal_code?: string;
  delivery_instructions?: string;
  extra_details?: string;
  google_maps_url?: string;
  latitude?: number;
  longitude?: number;
}

export interface Order extends DeliveryAddressFields {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  customer_whatsapp: string;
  customer_email?: string;
  governorate: string;
  city: string;
  address_details: string;
  customer_secondary_phone?: string;
  building_no?: string;
  floor_no?: string;
  apartment_no?: string;
  landmark?: string;
  google_maps_url?: string;
  card_last4?: string;
  card_holder?: string;
  notes?: string;
  items: CartItem[];
  subtotal: number;
  shipping_fee: number;
  discount: number;
  coupon_code?: string;
  points_redeemed?: number;
  points_discount?: number;
  points_earned?: number;
  use_points?: boolean;
  total: number;
  payment_method: PaymentMethod;
  payment_scope?: PaymentScope;
  deposit_amount?: number;
  remaining_amount?: number;
  payment_status: PaymentStatus;
  payment_receipt_url?: string;
  payment_reference?: string;
  checkout_url?: string;
  session_id?: string;
  order_status: OrderStatus;
  courier_name?: string;
  packed_at?: string;
  packed_by?: string;
  tracking_number?: string;
  idempotency_key?: string;
  invoice_number?: string;
  print_status?: 'pending' | 'printed' | 'skipped';
  printed_at?: string;
  whatsapp_notification_sent: boolean;
  cancellation_reason?: string;
  cancelled_by?: string;
  cancelled_at?: string;
  created_at: string;
  updated_at: string;
}

export type WhatsAppNotificationType =
  | 'order_confirmed'
  | 'admin_new_order'
  | 'payment_verified'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'review_request'
  | 'custom';

export interface WhatsAppTemplates {
  order_confirmed?: string;
  admin_new_order?: string;
  payment_verified?: string;
  processing?: string;
  shipped?: string;
  out_for_delivery?: string;
  delivered?: string;
  cancelled?: string;
  review_request?: string;
}

export interface WhatsAppAutoTriggers {
  admin_new_order?: boolean;
  order_confirmed?: boolean;
  payment_verified?: boolean;
  processing?: boolean;
  shipped?: boolean;
  out_for_delivery?: boolean;
  delivered?: boolean;
  cancelled?: boolean;
}

export interface PolicyPageCustomDoc {
  heading?: string;
  intro?: string;
  body?: string;
}

export type PolicyPagesConfig = Partial<Record<'terms' | 'privacy' | 'refund' | 'shipping', PolicyPageCustomDoc>>;

export interface WhatsAppNotification {
  id: string;
  order_id: string;
  order_number?: string;
  phone: string;
  type: WhatsAppNotificationType;
  text: string;
  sent_at: string;
  status: 'sent' | 'simulated' | 'failed';
  error_message?: string;
}

export interface CustomShippingRate {
  governorate_id: string;
  city_name?: string; // specific city, or omitted / '*' for entire governorate
  shipping_fee: number;
  delivery_time_ar?: string;
  delivery_time_en?: string;
  is_active?: boolean;
}

export interface CustomCity {
  governorate_id: string;
  name_ar: string;
  name_en?: string;
}

export interface HeroSlide {
  id: string;
  slide_type?: 'product' | 'banner';
  badge: string;
  badge_en?: string;
  title?: string;
  title_ar: string;
  title_en: string;
  subtitle?: string;
  subtitle_ar: string;
  subtitle_en: string;
  price?: string;
  oldPrice?: string;
  tag?: string;
  tag_en?: string;
  image: string;
  cat?: CategoryKey;
  linked_product_id?: string;
  product_id?: string;
  link_type?: 'brand' | 'category' | 'search' | 'product' | 'url';
  link_target?: string;
}

export interface PrintTemplateSettings {
  auto_print_enabled?: boolean;
  paper_preset?: 'label_100x150' | 'receipt_72' | 'receipt_80' | 'receipt_58' | 'a4' | 'custom';
  paper_width_mm?: number;
  paper_height_mm?: number;
  margin_mm?: number;
  font_scale?: number;
  template_mode?: 'combined' | 'waybill' | 'invoice';
  copies?: number;
  show_logo?: boolean;
  show_qr?: boolean;
  show_prices?: boolean;
  show_item_sku?: boolean;
  printer_name?: string;
  footer_note?: string;
  print_station_token?: string;
}

export interface PointsSettings {
  enabled: boolean;
  welcome_bonus_points: number;
  welcome_discount_code?: string;
  points_per_100_egp: number;
  min_order_amount_for_points: number;
  review_bonus_points: number;
  award_review_on_approval: boolean;
  expiry_months: number;
  egp_per_point: number;
  min_redeem_points: number;
  max_redeem_percent_of_order: number;
  award_order_on: 'order_placed' | 'delivered';
}

export interface PointsLedgerEntry {
  id: string;
  user_id?: string;
  user_name?: string;
  user_phone?: string;
  points: number;
  remaining_points: number;
  source: 'welcome_bonus' | 'order_reward' | 'review_bonus' | 'order_redeem' | 'order_cancel_reversal' | 'refund_restore' | 'admin_grant' | 'admin_deduct' | string;
  reference_id?: string;
  note?: string;
  expires_at?: string | null;
  created_at: string;
}

export interface CustomerPointsSummary {
  enabled: boolean;
  active_balance: number;
  egp_value: number;
  total_earned: number;
  total_redeemed: number;
  expired_points: number;
  next_expiry: { points: number; expires_at: string } | null;
  ledger: PointsLedgerEntry[];
  settings: PointsSettings;
}

export interface StoreSettings {
  store_name_ar: string;
  store_name_en: string;
  store_phone: string;
  store_whatsapp: string;
  out_of_stock_mode?: 'hide' | 'whatsapp_inquiry';
  hide_all_prices?: boolean;
  store_email?: string;
  store_address_ar: string;
  store_address_en: string;
  store_maps_url?: string;
  working_hours_ar: string;
  working_hours_en: string;
  instapay_address: string;
  vodafone_cash_number: string;
  whatsapp_automation_url: string;
  whatsapp_automation_email: string;
  whatsapp_automation_pass: string;
  whatsapp_automation_token: string;
  auto_send_on_order: boolean;
  auto_send_on_status_change: boolean;
  auto_alert_admin_on_order?: boolean;
  admin_alert_whatsapp_number?: string;
  whatsapp_templates?: WhatsAppTemplates;
  whatsapp_auto_triggers?: WhatsAppAutoTriggers;
  policy_pages?: PolicyPagesConfig;
  meta_pixel_id?: string;
  meta_pixel_enabled?: boolean;
  payment_gateway_provider?: PaymentGatewayProvider;
  payment_gateway_mode?: PaymentGatewayMode;
  payment_gateway_public?: PaymentGatewayPublicState;
  shipping_fee_default: number;
  free_shipping_threshold: number;
  free_shipping_enabled?: boolean;
  points_settings?: PointsSettings;
  tiktok_url?: string;
  instagram_url?: string;
  facebook_url?: string;
  active_theme?: import('../utils/storeThemes').StoreThemeId;
  theme_mode?: 'dark' | 'light';
  hero_slides?: HeroSlide[];
  custom_categories?: CustomCategory[];
  coupons?: DiscountCoupon[];
  homepage_featured_ids?: string[];
  custom_shipping_rates?: CustomShippingRate[];
  custom_cities?: CustomCity[];
  disabled_cities?: string[];
  // Analytics, SEO & Legal Compliance
  ga4_measurement_id?: string;
  gsc_verification_token?: string;
  meta_domain_verification_token?: string;
  meta_capi_enabled?: boolean;
  commercial_register?: string;
  tax_id?: string;
  vat_rate?: number;
  data_retention_months?: number;
  dpo_contact_email?: string;
  // Email Template Customization
  email_subject_template?: string;
  email_header_title?: string;
  email_header_subtitle?: string;
  email_welcome_msg?: string;
  email_support_phone?: string;
  email_store_address?: string;
  email_security_note?: string;
  email_accent_color?: string;
  print_settings?: PrintTemplateSettings;
  deposit_settings?: DepositSettings;
}

export type ScrapedSourceSite =
  | 'hainoteko'
  | 'elmaktabatech'
  | 'anker'
  | 'oraimo'
  | 'zoka'
  | 'amazon_eg'
  | 'eloroby'
  | 'etisal'
  | 'elshennawy'
  | 'targetstoreg'
  | 'kimostore'
  | 'vontx'
  | 'juomla'
  | 'shiftstore'
  | 'hardwaremarket'
  | 'handasia'
  | 'three_egypt'
  | 'makerselectronics'
  | 'raneen'
  | '3rafoty';
export type ScrapedProductStatus = 'pending' | 'approved' | 'already_in_store' | 'ignored';

export interface ScrapedProductVariant {
  title?: string;
  sku?: string;
  color?: string;
  color_hex?: string;
  price?: number | null;
  in_stock?: boolean;
  image?: string;
}

export interface ScrapedProduct {
  id: string;
  source_site: ScrapedSourceSite | string;
  source_domain: string;
  source_url: string;
  source_product_id?: string;
  sku?: string;
  model_name?: string;
  name_ar: string;
  name_en: string;
  brand: string;
  source_category: string;
  source_categories: string[];
  suggested_category: CategoryKey;
  source_price?: number | null;
  source_currency: string;
  source_in_stock: boolean;
  images: string[];
  description_ar: string;
  description_en: string;
  features: string[];
  specs: Record<string, string>;
  variants: ScrapedProductVariant[];
  extra_data?: {
    feature_banners?: ProductFeatureBanner[];
    tags?: string[];
    warranty?: string;
    ean?: string;
  };
  status: ScrapedProductStatus;
  matched_product_id?: string | null;
  matched_product_summary?: {
    id: string;
    name_ar: string;
    price: number;
    images_count: number;
    is_active?: boolean;
  } | null;
  approved_product_id?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  scraped_at: string;
  updated_at: string;
}

export interface ScrapedCatalogSummary {
  total: number;
  by_site: { source_site: string; count: number; pending: number; approved: number; matched: number }[];
  by_status: Record<string, number>;
  brands: { brand: string; count: number }[];
  categories: { category: string; count: number }[];
}

export interface ScrapedCatalogResponse {
  items: ScrapedProduct[];
  total: number;
  summary: ScrapedCatalogSummary;
}
