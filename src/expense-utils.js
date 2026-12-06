import { initialExpenses, initialTrips } from "./data.js";

export const memberNames = {
  AM: "Alex Morgan",
  JL: "Jamie Lee",
  SK: "Sam Kim",
};

export const currencyOptions = [
  { code: "INR", label: "Indian rupee" },
];

export const inrRates = {
  INR: 1, USD: 83.5, EUR: 90.5, JPY: 0.56, GBP: 105, CHF: 94,
  AUD: 55, CAD: 61, SGD: 63, THB: 2.35, AED: 22.7, CNY: 11.5,
  KRW: 0.061, IDR: 0.0052,
  NZD: 50.5, MYR: 17.7, PHP: 1.48, VND: 0.0033, MXN: 4.9,
  TRY: 2.35, BRL: 14.8, MAD: 8.3, ZAR: 4.5, NPR: 0.625,
  LKR: 0.275, SEK: 7.9, NOK: 7.7, DKK: 12.1, PLN: 21,
  CZK: 3.65,
};

export function currencyForDestination(destination = "") {
  void destination;
  return "INR";
}

export function currencyDigits(currency) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
}

export function formatMoney(amount, currency) {
  const numericAmount = currency && currency !== "INR"
    ? convertCurrency(Number(amount) || 0, currency, "INR")
    : Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(numericAmount);
}

export function convertCurrency(amount, from, to) {
  if (from === to) return Number(amount) || 0;
  const fromRate = inrRates[from];
  const toRate = inrRates[to];
  if (!fromRate || !toRate) return Number(amount) || 0;
  return (Number(amount) * fromRate) / toRate;
}

export function toMinorUnits(amount, currency) {
  return Math.round((Number(amount) || 0) * (10 ** currencyDigits(currency)));
}

export function fromMinorUnits(amount, currency) {
  return amount / (10 ** currencyDigits(currency));
}

export function memberName(id) {
  return memberNames[id] || id;
}

export function equalSplit(amount, memberIds, currency) {
  const uniqueIds = [...new Set(memberIds)];
  if (!uniqueIds.length) return {};
  const units = toMinorUnits(amount, currency);
  const base = Math.floor(units / uniqueIds.length);
  const remainder = units - base * uniqueIds.length;
  return Object.fromEntries(uniqueIds.map((id, index) => [id, fromMinorUnits(base + (index < remainder ? 1 : 0), currency)]));
}

export function calculateShares({ amount, memberIds, splitType, custom, percentages, currency }) {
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
    if (shareUnits !== totalUnits)
      return { error: `Custom shares must total ${formatMoney(amount, currency)}.` };
    return { shares };
  }

  const values = members.map((id) => Number(percentages[id]));
  if (values.some((value) => !Number.isFinite(value) || value < 0))
    return { error: "Enter valid, non-negative percentages for each selected person." };
  const percentageTotal = values.reduce((sum, value) => sum + value, 0);
  if (Math.abs(percentageTotal - 100) > 0.001)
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

export function calculateBalances(expenses, members, settlements = []) {
  const balances = Object.fromEntries(members.map((id) => [id, 0]));
  for (const expense of expenses) {
    const shares = expense.shares || equalSplit(expense.amount, expense.participantIds || members, expense.currency);
    if (balances[expense.payerId] !== undefined) balances[expense.payerId] += Number(expense.amount);
    for (const [memberId, amount] of Object.entries(shares)) {
      if (balances[memberId] !== undefined) balances[memberId] -= Number(amount);
    }
  }
  for (const settlement of settlements) {
    if (settlement.status !== "confirmed") continue;
    if (balances[settlement.from] !== undefined) balances[settlement.from] += Number(settlement.amount);
    if (balances[settlement.to] !== undefined) balances[settlement.to] -= Number(settlement.amount);
  }
  return balances;
}

function applyTransfer(balances, transfer) {
  if (balances[transfer.from] !== undefined) balances[transfer.from] += Number(transfer.amount);
  if (balances[transfer.to] !== undefined) balances[transfer.to] -= Number(transfer.amount);
}

export function optimizeSettlements(balances, settlements, currency) {
  const remaining = { ...balances };
  settlements.filter((item) => item.status !== "confirmed").forEach((item) => applyTransfer(remaining, item));
  const unitBalances = Object.entries(remaining).map(([id, amount]) => ({
    id,
    units: toMinorUnits(amount, currency),
  }));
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
    const sourceCurrency = trip.currency || "INR";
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
    return {
      ...trip,
      destination: trip.destination || trip.dest || "",
      startingLocation,
      currency: "INR",
      budget: convertCurrency(trip.budget || 0, sourceCurrency, "INR"),
      spent: convertCurrency(trip.spent || 0, sourceCurrency, "INR"),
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
    const trip = trips.find((item) => item.id === expense.tripId) || trips[0] || { id: "default", destination: "", members: ["AM", "JL"] };
    const currency = "INR";
    const oldAmount = Number(expense.amount) || 0;
    const sourceCurrency = expense.currency || (source === initialExpenses ? "INR" : "USD");
    const amount = convertCurrency(oldAmount, sourceCurrency, currency);
    const payerId = expense.payerId || ({ "Alex Morgan": "AM", "Jamie Lee": "JL", "Sam Kim": "SK" }[expense.person] || trip.members?.[0] || "AM");
    const members = trip.members || ["AM", "JL"];
    const participantIds = (expense.participantIds || members).filter((id) => members.includes(id));
    const validParticipants = participantIds.length ? participantIds : [payerId];
    const shares = expense.shares
      ? Object.fromEntries(Object.entries(expense.shares).map(([id, share]) => [id, convertCurrency(share, expense.currency || (source === initialExpenses ? "INR" : "USD"), currency)]))
      : equalSplit(amount, validParticipants, currency);
    return {
      ...expense,
      id: expense.id ?? `seed-${index}`,
      tripId: trip.id,
      currency,
      amount,
      payerId,
      person: memberName(payerId),
      participantIds: validParticipants,
      splitType: expense.splitType || "EQUAL",
      shares,
      date: expense.date || "Today",
    };
  });
}
