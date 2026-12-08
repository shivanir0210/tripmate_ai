import { requestJson } from "./apiClient.js";

// Country -> ISO currency catalog fallback for immediate dropdown rendering (never contains exchange rates)
export const FALLBACK_COUNTRY_CATALOG = [
  { countryCode: "IN", countryName: "India", currencyCode: "INR", currencySymbol: "₹", decimalDigits: 2 },
  { countryCode: "US", countryName: "United States (USA)", currencyCode: "USD", currencySymbol: "$", decimalDigits: 2 },
  { countryCode: "GB", countryName: "United Kingdom (UK)", currencyCode: "GBP", currencySymbol: "£", decimalDigits: 2 },
  { countryCode: "AE", countryName: "United Arab Emirates (UAE)", currencyCode: "AED", currencySymbol: "AED", decimalDigits: 2 },
  { countryCode: "JP", countryName: "Japan", currencyCode: "JPY", currencySymbol: "¥", decimalDigits: 0 },
  { countryCode: "SG", countryName: "Singapore", currencyCode: "SGD", currencySymbol: "S$", decimalDigits: 2 },
  { countryCode: "TH", countryName: "Thailand", currencyCode: "THB", currencySymbol: "฿", decimalDigits: 2 },
  { countryCode: "MY", countryName: "Malaysia", currencyCode: "MYR", currencySymbol: "RM", decimalDigits: 2 },
  { countryCode: "ID", countryName: "Indonesia", currencyCode: "IDR", currencySymbol: "Rp", decimalDigits: 0 },
  { countryCode: "LK", countryName: "Sri Lanka", currencyCode: "LKR", currencySymbol: "LKR", decimalDigits: 2 },
  { countryCode: "NP", countryName: "Nepal", currencyCode: "NPR", currencySymbol: "NPR", decimalDigits: 2 },
  { countryCode: "VN", countryName: "Vietnam", currencyCode: "VND", currencySymbol: "₫", decimalDigits: 0 },
  { countryCode: "FR", countryName: "France", currencyCode: "EUR", currencySymbol: "€", decimalDigits: 2 },
  { countryCode: "DE", countryName: "Germany", currencyCode: "EUR", currencySymbol: "€", decimalDigits: 2 },
  { countryCode: "IT", countryName: "Italy", currencyCode: "EUR", currencySymbol: "€", decimalDigits: 2 },
  { countryCode: "ES", countryName: "Spain", currencyCode: "EUR", currencySymbol: "€", decimalDigits: 2 },
  { countryCode: "CH", countryName: "Switzerland", currencyCode: "CHF", currencySymbol: "CHF", decimalDigits: 2 },
  { countryCode: "AU", countryName: "Australia", currencyCode: "AUD", currencySymbol: "A$", decimalDigits: 2 },
  { countryCode: "CA", countryName: "Canada", currencyCode: "CAD", currencySymbol: "CA$", decimalDigits: 2 },
  { countryCode: "KR", countryName: "South Korea", currencyCode: "KRW", currencySymbol: "₩", decimalDigits: 0 },
  { countryCode: "QA", countryName: "Qatar", currencyCode: "QAR", currencySymbol: "QAR", decimalDigits: 2 },
  { countryCode: "SA", countryName: "Saudi Arabia", currencyCode: "SAR", currencySymbol: "SAR", decimalDigits: 2 },
  { countryCode: "MV", countryName: "Maldives", currencyCode: "MVR", currencySymbol: "MVR", decimalDigits: 2 },
  { countryCode: "TR", countryName: "Turkey", currencyCode: "TRY", currencySymbol: "TRY", decimalDigits: 2 },
];

export function fetchCountries(options = {}) {
  return requestJson("/api/currency/countries", options);
}

export function fetchExchangeRatePreview(fromCurrency, amount, options = {}) {
  const params = new URLSearchParams({ from: fromCurrency });
  if (amount != null && Number.isFinite(Number(amount)) && Number(amount) > 0) {
    params.set("amount", String(amount));
  }
  return requestJson(`/api/currency/rate?${params.toString()}`, options);
}

export function convertAndSplitExpense(payload, options = {}) {
  return requestJson("/api/currency/convert-and-split", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    ...options,
  });
}

export function calculateBackendBalances(payload, options = {}) {
  return requestJson("/api/currency/balances", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    ...options,
  });
}
