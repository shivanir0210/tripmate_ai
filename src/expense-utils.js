import { initialExpenses } from "./data.js";
import { FALLBACK_COUNTRY_CATALOG } from "./services/currencyService.js";

export const memberNames = {
  AM: "Alex Morgan",
  JL: "Jamie Lee",
  SK: "Sam Kim",
};

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "IDR", "VND"]);

export function resolveCountryCurrencyInfo(countryInput = "", catalog = FALLBACK_COUNTRY_CATALOG) {
  const list = Array.isArray(catalog) && catalog.length ? catalog : FALLBACK_COUNTRY_CATALOG;
  const raw = String(countryInput || "").trim().toLowerCase();
  if (!raw) {
    return list.find((c) => c.countryCode === "IN") || FALLBACK_COUNTRY_CATALOG[0];
  }
  const aliasMap = {
    usa: "US",
    "u.s.a.": "US",
    "united states": "US",
    "united states of america": "US",
    uk: "GB",
    "u.k.": "GB",
    "united kingdom": "GB",
    britain: "GB",
    "great britain": "GB",
    england: "GB",
    uae: "AE",
    "u.a.e.": "AE",
    "united arab emirates": "AE",
    dubai: "AE",
    "abu dhabi": "AE",
    india: "IN",
    japan: "JP",
  };
  const aliasedCode = aliasMap[raw];
  if (aliasedCode) {
    const found = list.find((c) => c.countryCode === aliasedCode);
    if (found) return found;
  }
  const exact = list.find((c) => {
    const cleanName = c.countryName.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
    return c.countryCode.toLowerCase() === raw
      || c.countryName.toLowerCase() === raw
      || cleanName === raw;
  });
  return exact || list.find((c) => c.countryCode === "IN") || FALLBACK_COUNTRY_CATALOG[0];
}

export function currencyForDestination(destination = "", country = "") {
  if (country) {
    return resolveCountryCurrencyInfo(country).currencyCode;
  }
  const raw = String(destination || "").trim().toLowerCase();
  if (!raw) return "INR";
  for (const entry of FALLBACK_COUNTRY_CATALOG) {
    const clean = entry.countryName.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
    if (raw.includes(clean) && entry.countryCode !== "IN") {
      return entry.currencyCode;
    }
  }
  if (/\b(usa|new york|los angeles|san francisco|chicago|las vegas|miami)\b/.test(raw)) return "USD";
  if (/\b(uk|london|manchester|edinburgh)\b/.test(raw)) return "GBP";
  if (/\b(uae|dubai|abu dhabi|sharjah)\b/.test(raw)) return "AED";
  if (/\b(tokyo|kyoto|osaka|japan)\b/.test(raw)) return "JPY";
  if (/\b(singapore)\b/.test(raw)) return "SGD";
  if (/\b(paris|berlin|rome|madrid|amsterdam|europe)\b/.test(raw)) return "EUR";
  return "INR";
}

export function currencyDigits(currency = "INR") {
  const code = String(currency || "INR").toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

export function formatMoney(amount, currency = "INR") {
  const code = String(currency || "INR").toUpperCase();
  const numericAmount = Number(amount) || 0;
  const digits = currencyDigits(code);
  const locale = code === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits === 0 ? 0 : 2,
      maximumFractionDigits: digits === 0 ? 0 : 2,
    }).format(numericAmount);
  } catch {
    return `${code} ${numericAmount.toFixed(2)}`;
  }
}

export function toMinorUnits(amount, currency = "INR") {
  return Math.round((Number(amount) || 0) * (10 ** currencyDigits(currency)));
}

export function fromMinorUnits(amount, currency = "INR") {
  return Number((amount / (10 ** currencyDigits(currency))).toFixed(currencyDigits(currency)));
}

export function memberName(id) {
  return memberNames[id] || id;
}

export function memberInitials(id = "") {
  const name = memberName(id).trim();
  if (!name) return "?";
  if (/^[A-Z]{2,3}$/.test(name)) return name.slice(0, 2);
  const parts = name.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function equalSplit(amount, memberIds, currency = "INR") {
  const uniqueIds = [...new Set(memberIds)];
  if (!uniqueIds.length) return {};
  const totalUnits = toMinorUnits(amount, currency);
  const base = Math.floor(totalUnits / uniqueIds.length);
  const remainder = totalUnits - base * uniqueIds.length;
  return Object.fromEntries(uniqueIds.map((id, index) => [id, fromMinorUnits(base + (index < remainder ? 1 : 0), currency)]));
}

export function calculateShares({ amount, memberIds, splitType, custom, percentages, currency = "INR" }) {
  const members = [...new Set(memberIds)];
  if (!members.length) return { error: "Select at least one person to split this expense." };
  const totalUnits = toMinorUnits(amount, currency);
  if (totalUnits <= 0) return { error: "Enter an expense amount greater than zero." };
  if (Math.abs(Number(amount) - fromMinorUnits(totalUnits, currency)) > 1e-8)
    return { error: `${currency} amounts support up to ${currencyDigits(currency)} decimal places.` };

  if (splitType === "EQUAL") return { shares: equalSplit(amount, members, currency) };

  if (splitType === "CUSTOM") {
    const shares = Object.fromEntries(members.map((id) => [id, Number(custom[id]) || 0]));
    const shareUnits = members.reduce((sum, id) => sum + toMinorUnits(shares[id], currency), 0);
    if (members.some((id) => !Number.isFinite(Number(custom[id])) || Number(custom[id]) < 0))
      return { error: "Enter a valid, non-negative amount for each selected person." };
    const maxDigits = currencyDigits(currency);
    if (members.some((id) => Math.abs(Number(custom[id]) - fromMinorUnits(toMinorUnits(custom[id], currency), currency)) > 1e-8))
      return { error: `${currency} custom shares support up to ${maxDigits} decimal places.` };
    if (shareUnits !== totalUnits)
      return { error: `Custom shares must total ${formatMoney(amount, currency)}.` };
    return { shares };
  }

  const values = members.map((id) => Number(percentages[id]));
  if (values.some((value) => !Number.isFinite(value) || value < 0))
    return { error: "Enter valid, non-negative percentages for each selected person." };
  const percentageTotal = values.reduce((sum, value) => sum + value, 0);
  if (Math.abs(percentageTotal - 100) > 0.01)
    return { error: `Percentages must total 100% (currently ${percentageTotal.toFixed(2)}%).` };

  const allocations = members.map((id, index) => {
    const exact = (totalUnits * values[index]) / 100;
    return { id, units: Math.floor(exact), fraction: exact - Math.floor(exact) };
  });
  let remainder = totalUnits - allocations.reduce((sum, allocation) => sum + allocation.units, 0);
  [...allocations].sort((a, b) => b.fraction - a.fraction).forEach((allocation) => {
    if (remainder > 0) {
      allocation.units += 1;
      remainder -= 1;
    }
  });
  return {
    shares: Object.fromEntries(allocations.map(({ id, units }) => [id, fromMinorUnits(units, currency)])),
  };
}

export function expenseInrAmount(expense) {
  if (!expense) return 0;
  if (Number.isFinite(Number(expense.convertedInrAmount))) return Number(expense.convertedInrAmount);
  return Number(expense.amount) || 0;
}

export function calculateBalances(expenses, members, settlements = []) {
  const balancesPaise = Object.fromEntries(members.map((id) => [id, 0]));
  for (const expense of expenses) {
    const inrTotal = expenseInrAmount(expense);
    const shares = expense.shares || equalSplit(inrTotal, expense.participantIds || members, "INR");
    if (balancesPaise[expense.payerId] !== undefined) {
      balancesPaise[expense.payerId] += toMinorUnits(inrTotal, "INR");
    }
    for (const [memberId, shareVal] of Object.entries(shares)) {
      if (balancesPaise[memberId] !== undefined) {
        balancesPaise[memberId] -= toMinorUnits(shareVal, "INR");
      }
    }
  }
  for (const settlement of settlements) {
    if (settlement.status !== "confirmed") continue;
    const units = toMinorUnits(settlement.amount, "INR");
    if (balancesPaise[settlement.from] !== undefined) balancesPaise[settlement.from] += units;
    if (balancesPaise[settlement.to] !== undefined) balancesPaise[settlement.to] -= units;
  }
  return Object.fromEntries(Object.entries(balancesPaise).map(([id, paise]) => [id, fromMinorUnits(paise, "INR")]));
}

function applyTransferPaise(balancesPaise, transfer) {
  const units = toMinorUnits(transfer.amount, "INR");
  if (balancesPaise[transfer.from] !== undefined) balancesPaise[transfer.from] += units;
  if (balancesPaise[transfer.to] !== undefined) balancesPaise[transfer.to] -= units;
}

export function optimizeSettlements(balances, settlements, currency = "INR") {
  const remainingPaise = Object.fromEntries(
    Object.entries(balances).map(([id, amount]) => [id, toMinorUnits(amount, currency)]),
  );
  settlements.filter((item) => item.status !== "confirmed").forEach((item) => applyTransferPaise(remainingPaise, item));
  const unitBalances = Object.entries(remainingPaise).map(([id, units]) => ({ id, units }));
  const debtors = unitBalances.filter((item) => item.units < 0).sort((a, b) => a.units - b.units);
  const creditors = unitBalances.filter((item) => item.units > 0).sort((a, b) => b.units - a.units);
  const suggestions = [];
  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const units = Math.min(-debtor.units, creditor.units);
    if (units > 0) suggestions.push({
      key: `${debtor.id}:${creditor.id}`,
      from: debtor.id,
      to: creditor.id,
      amount: fromMinorUnits(units, currency),
    });
    debtor.units += units;
    creditor.units -= units;
    if (debtor.units === 0) debtorIndex += 1;
    if (creditor.units === 0) creditorIndex += 1;
  }
  return suggestions;
}

const LEGACY_SHARED_TRIP_IMAGE = "photo-1501785888041-af3ef285b470";

export function loadTrips() {
  let trips;
  try {
    const raw = localStorage.getItem("tripmate-trips");
    trips = raw ? JSON.parse(raw) : [];
  } catch {
    trips = [];
  }
  if (!Array.isArray(trips)) trips = [];
  // Filter out any stale/hardcoded legacy Ooty or Kyoto demo trips
  trips = trips.filter((trip) => trip && trip.id !== "ooty" && trip.id !== "kyoto");
  return trips.map((trip) => {
    const rawImage = typeof trip.image === "string" ? trip.image.trim() : "";
    const customImage = rawImage && !rawImage.includes(LEGACY_SHARED_TRIP_IMAGE) ? rawImage : "";
    const startingLocation = trip.startingLocation
      || trip.startLocation
      || trip.origin
      || trip.startingCity
      || trip.startCity
      || trip.from
      || trip.source
      || trip.starting_location
      || trip.start_location
      || "";
    const resolvedCountry = trip.country
      || (trip.currency && trip.currency !== "INR"
        ? (FALLBACK_COUNTRY_CATALOG.find((c) => c.currencyCode === trip.currency)?.countryName || "India")
        : "India");
    const resolvedCurrency = trip.currency
      || currencyForDestination(trip.destination, resolvedCountry);
    return {
      ...trip,
      destination: trip.destination || trip.dest || "",
      country: resolvedCountry,
      currency: resolvedCurrency,
      startingLocation,
      image: customImage,
      budget: Number(trip.budget) || 0,
      spent: Number(trip.spent) || 0,
      members: [...new Set((trip.members || ["AM", "JL"]).filter((id) => id !== "You"))],
    };
  });
}

export function loadExpenses(trips) {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem("tripmate-expenses"));
  } catch {
    saved = null;
  }
  const source = Array.isArray(saved) ? saved : initialExpenses;
  return source.map((expense, index) => {
    const trip = trips.find((item) => item.id === expense.tripId) || trips[0] || { id: "default", destination: "", members: ["AM", "JL"], currency: "INR" };
    const members = trip.members || ["AM", "JL"];
    const payerId = expense.payerId || ({ "Alex Morgan": "AM", "Jamie Lee": "JL", "Sam Kim": "SK" }[expense.person] || members[0] || "AM");
    const participantIds = (expense.participantIds || members).filter((id) => members.includes(id));
    const validParticipants = participantIds.length ? participantIds : [payerId];

    // Legacy expenses safely default to INR without inventing any fake conversion rate
    const originalCurrency = expense.originalCurrency || expense.currency || "INR";
    const originalAmount = Number.isFinite(Number(expense.originalAmount))
      ? Number(expense.originalAmount)
      : (Number(expense.amount) || 0);
    const convertedInrAmount = Number.isFinite(Number(expense.convertedInrAmount))
      ? Number(expense.convertedInrAmount)
      : (Number(expense.amount) || 0);
    const exchangeRate = Number.isFinite(Number(expense.exchangeRate))
      ? Number(expense.exchangeRate)
      : 1;
    const shares = expense.shares || equalSplit(convertedInrAmount, validParticipants, "INR");

    return {
      ...expense,
      id: expense.id ?? `seed-${index}`,
      tripId: trip.id,
      currency: "INR",
      amount: convertedInrAmount,
      originalAmount,
      originalCurrency,
      exchangeRate,
      convertedInrAmount,
      rateTimestamp: expense.rateTimestamp || expense.createdAt || null,
      payerId,
      person: memberName(payerId),
      participantIds: validParticipants,
      splitType: expense.splitType || "EQUAL",
      shares,
      date: expense.date || "Today",
    };
  });
}
