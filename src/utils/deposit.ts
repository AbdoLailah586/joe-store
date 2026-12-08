import { egyptianGovernorates, findAddressGovernorate } from '../data/governorates';
import type { DepositMode, DepositSettings, StoreSettings } from '../types';

export interface ResolvedDepositConfig {
  mode: DepositMode;
  fixed_amount: number;
  percentage: number;
  min_amount: number;
  allow_cod: boolean;
}

export function resolveClientDepositSettings(settings?: Partial<StoreSettings>): ResolvedDepositConfig {
  const raw: DepositSettings =
    settings?.deposit_settings && typeof settings.deposit_settings === 'object'
      ? settings.deposit_settings
      : {};
  const mode: DepositMode =
    raw.mode === 'percentage' || raw.mode === 'shipping_fee' ? raw.mode : 'fixed';
  const fixedRaw = Number(raw.fixed_amount);
  const fixed_amount = Number.isFinite(fixedRaw) && fixedRaw > 0 ? Math.min(50000, Math.round(fixedRaw)) : 50;
  const pctRaw = Number(raw.percentage);
  const percentage = Number.isFinite(pctRaw) && pctRaw > 0 ? Math.min(100, pctRaw) : 10;
  const minRaw = Number(raw.min_amount);
  const min_amount = Number.isFinite(minRaw) && minRaw >= 0 ? Math.min(50000, Math.round(minRaw)) : 50;
  return {
    mode,
    fixed_amount,
    percentage,
    min_amount,
    allow_cod: raw.allow_cod === true,
  };
}

export function resolveGovernorateShippingTariff(params: {
  governorateIdOrName?: string;
  city?: string;
  settings?: Partial<StoreSettings>;
}): number {
  const s = params.settings || {};
  const baseDefault = Number.isFinite(Number(s.shipping_fee_default)) ? Number(s.shipping_fee_default) : 35;
  const govInput = String(params.governorateIdOrName || '').trim();
  const cityInput = String(params.city || '').trim();
  if (!govInput && !cityInput) return Math.max(0, baseDefault);

  const matchedGov =
    egyptianGovernorates.find(
      (g) => g.id === govInput || g.name_ar === govInput || g.name_en.toLowerCase() === govInput.toLowerCase()
    ) || findAddressGovernorate(govInput, cityInput);

  const rates = Array.isArray(s.custom_shipping_rates) ? s.custom_shipping_rates : [];
  if (rates.length > 0 && matchedGov) {
    if (cityInput) {
      const cityRate = rates.find(
        (r) => r.governorate_id === matchedGov.id && r.city_name === cityInput && r.is_active !== false
      );
      if (cityRate && Number.isFinite(Number(cityRate.shipping_fee))) {
        return Math.max(0, Number(cityRate.shipping_fee));
      }
    }
    const govRate = rates.find(
      (r) => r.governorate_id === matchedGov.id && (!r.city_name || r.city_name === '*') && r.is_active !== false
    );
    if (govRate && Number.isFinite(Number(govRate.shipping_fee))) {
      return Math.max(0, Number(govRate.shipping_fee));
    }
  }
  return Math.max(0, Number(matchedGov?.shipping_fee ?? baseDefault));
}

export function calculateDepositAmount(params: {
  total: number;
  shippingFee: number;
  governorateIdOrName?: string;
  city?: string;
  settings?: Partial<StoreSettings>;
}): number {
  const total = Math.max(0, Math.round(Number(params.total || 0)));
  if (total <= 0) return 0;

  const cfg = resolveClientDepositSettings(params.settings);
  let computed = cfg.fixed_amount;

  if (cfg.mode === 'percentage') {
    const pctAmt = Math.round((total * cfg.percentage) / 100);
    computed = cfg.min_amount > 0 ? Math.max(cfg.min_amount, pctAmt) : Math.max(1, pctAmt);
  } else if (cfg.mode === 'shipping_fee') {
    const fee = Number(params.shippingFee || 0);
    const tariff =
      fee > 0
        ? Math.round(fee)
        : resolveGovernorateShippingTariff({
            governorateIdOrName: params.governorateIdOrName,
            city: params.city,
            settings: params.settings,
          });
    computed = tariff > 0 ? tariff : Math.max(1, cfg.min_amount);
  } else {
    computed = Math.max(1, cfg.fixed_amount);
  }

  return Math.min(total, Math.max(1, Math.round(computed)));
}
