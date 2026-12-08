import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft, ArrowLeftRight, BedDouble, Check, CheckCircle2,
  CircleAlert, CreditCard, ImagePlus, LoaderCircle, Lock, MapPin, Pencil,
  Plus, QrCode, ReceiptText, RefreshCw, Trash2, Utensils, Wallet, X,
} from "lucide-react";
import {
  calculateShares, currencyDigits, currencyForDestination, equalSplit,
  expenseInrAmount, formatMoney, memberName,
} from "./expense-utils.js";
import { convertAndSplitExpense } from "./services/currencyService.js";
import {
  confirmTripSettlement, createTripExpense, deleteTripExpense,
  fetchTripBalances, fetchTripExpenses, fetchTripSettlements,
  recordTripSettlement, updateTripExpense,
} from "./services/expenseService.js";
import { createBackendTrip } from "./services/planTogetherService.js";

const categories = ["Food & drink", "Stay", "Transport", "Activities", "Other"];
const razorpayScriptUrl = "https://checkout.razorpay.com/v1/checkout.js";
let razorpayScriptPromise;

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = razorpayScriptUrl;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error("Could not load Razorpay Checkout. Check your connection and try again."));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

async function paymentApi(path, token, options = {}) {
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(path, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || result.detail || "Payment request failed.");
    return result;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("Payment service timed out. Please try again.");
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

const categoryColors = {
  "Food & drink": "bg-[#fbf0e5] text-[#b77b45]",
  Stay: "bg-[#ece8f5] text-[#78689a]",
  Transport: "bg-[#e7eff5] text-[#6186a1]",
  Activities: "bg-[#eaf2e9] text-[#648269]",
  Other: "bg-[#f0f1ee] text-[#69736b]",
};

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function makeClientRequestId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyExpenseForm(trip, currentUserEmail) {
  const members = Array.isArray(trip?.members) ? trip.members : [];
  const defaultPayer = members.find((m) => m.toLowerCase() === String(currentUserEmail || "").toLowerCase())
    || members[0]
    || "";
  return {
    title: "",
    category: "Food & drink",
    amount: "",
    expenseDate: todayIsoDate(),
    payerId: defaultPayer,
    participantIds: [...members],
    splitType: "EQUAL",
    custom: {},
    percentages: {},
  };
}

function buildEditForm(expense, trip) {
  const members = Array.isArray(trip?.members) ? trip.members : [];
  const sharesEntries = Object.entries(expense.sharesInr || expense.shares || {});
  const participantIds = sharesEntries.length > 0
    ? sharesEntries.map(([m]) => m).filter((m) => members.includes(m))
    : [...members];
  const validParticipants = participantIds.length > 0 ? participantIds : [...members];

  const origAmount = Number(expense.originalAmount ?? expense.amount ?? 0);
  const inrTotal = Number(expense.convertedInrAmount ?? expense.amount ?? 0);

  let custom = {};
  let percentages = {};
  if (expense.splitType === "CUSTOM" && origAmount > 0 && inrTotal > 0) {
    custom = Object.fromEntries(validParticipants.map((m) => {
      const shareInr = Number((expense.sharesInr || expense.shares || {})[m] || 0);
      const approxLocal = Number(((shareInr / inrTotal) * origAmount).toFixed(currencyDigits(expense.originalCurrency || "INR")));
      return [m, approxLocal];
    }));
  } else if (expense.splitType === "PERCENTAGE" && inrTotal > 0) {
    percentages = Object.fromEntries(validParticipants.map((m) => {
      const shareInr = Number((expense.sharesInr || expense.shares || {})[m] || 0);
      return [m, Number(((shareInr / inrTotal) * 100).toFixed(2))];
    }));
  }

  return {
    title: expense.title || "",
    category: expense.category || "Food & drink",
    amount: String(origAmount || ""),
    expenseDate: expense.expenseDate || todayIsoDate(),
    payerId: expense.paidBy || expense.payerId || members[0] || "",
    participantIds: validParticipants,
    splitType: expense.splitType || "EQUAL",
    custom,
    percentages,
  };
}

function DualCurrencyValue({ originalAmount, originalCurrency, convertedInrAmount, exchangeRate, className = "" }) {
  const isForeign = originalCurrency && originalCurrency !== "INR";
  const inrValue = Number.isFinite(Number(convertedInrAmount)) ? Number(convertedInrAmount) : Number(originalAmount) || 0;
  return <span className={className}>
    <span className="block">{formatMoney(inrValue, "INR")}</span>
    {isForeign && (
      <span className="mt-0.5 block text-[10px] font-normal text-muted">
        {formatMoney(originalAmount, originalCurrency)} {originalCurrency}
        {Number.isFinite(Number(exchangeRate)) && Number(exchangeRate) > 0 ? ` · @ ${Number(exchangeRate).toFixed(4)}` : ""}
      </span>
    )}
  </span>;
}

function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-[#16241c]/35 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="expense-modal-title" className={`max-h-[calc(100dvh-2rem)] w-full ${wide ? "max-w-[620px]" : "max-w-[470px]"} overflow-y-auto rounded-[20px] bg-white p-5 shadow-2xl sm:p-6`}>
      <div className="mb-5 flex items-center justify-between"><h3 id="expense-modal-title" className="font-display text-[18px] font-bold">{title}</h3><button type="button" aria-label="Close dialog" onClick={onClose} className="icon-btn"><X size={17} /></button></div>
      {children}
    </div>
  </div>;
}

function SectionHeading({ eyebrow, title, action, onAction }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{eyebrow}</p><h3 className="font-display text-[20px] font-semibold leading-tight tracking-[-0.03em] text-ink">{title}</h3></div>{action && <button onClick={onAction} className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[12px] font-semibold text-forest transition hover:bg-canvas">{action}<ArrowDownLeft size={13} /></button>}</div>;
}

function ExpenseForm({ trip, currency, editingExpense, currentUserEmail, token, onSaved, onClose }) {
  const [form, setForm] = useState(() => (
    editingExpense ? buildEditForm(editingExpense, trip) : emptyExpenseForm(trip, currentUserEmail)
  ));
  const [error, setError] = useState("");
  const [conversion, setConversion] = useState(null);
  const [rateLoading, setRateLoading] = useState(false);
  const [rateError, setRateError] = useState("");
  const [saving, setSaving] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const clientRequestIdRef = useRef(makeClientRequestId());
  const digits = currencyDigits(currency);
  const step = digits === 0 ? "1" : `0.${"0".repeat(Math.max(0, digits - 1))}1`;

  const setMembers = (memberId, checked) => {
    setForm((current) => {
      const participantIds = checked
        ? [...new Set([...current.participantIds, memberId])]
        : current.participantIds.filter((id) => id !== memberId);
      const custom = { ...current.custom };
      const percentages = { ...current.percentages };
      if (!checked) {
        delete custom[memberId];
        delete percentages[memberId];
      }
      return { ...current, participantIds, custom, percentages };
    });
    setError("");
  };

  const sharesResult = useMemo(() => calculateShares({
    amount: form.amount,
    memberIds: form.participantIds,
    splitType: form.splitType,
    custom: form.custom,
    percentages: form.percentages,
    currency,
  }), [form.amount, form.participantIds, form.splitType, form.custom, form.percentages, currency]);

  const buildConversionPayload = () => ({
    originalAmount: Number(form.amount),
    originalCurrency: currency,
    splitType: form.splitType,
    participantIds: [...form.participantIds],
    customSplits: form.splitType === "CUSTOM"
      ? Object.fromEntries(form.participantIds.map((id) => [id, Number(form.custom[id] || 0)]))
      : {},
    percentages: form.splitType === "PERCENTAGE"
      ? Object.fromEntries(form.participantIds.map((id) => [id, Number(form.percentages[id] || 0)]))
      : {},
  });

  useEffect(() => {
    const numAmount = Number(form.amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0 || !form.participantIds.length || !sharesResult.shares) {
      setConversion(null);
      setRateError("");
      setRateLoading(false);
      return;
    }

    const controller = new AbortController();
    const delay = currency === "INR" ? 50 : 280;
    const timer = window.setTimeout(async () => {
      setRateLoading(true);
      setRateError("");
      try {
        const res = await convertAndSplitExpense(buildConversionPayload(), { signal: controller.signal });
        if (!controller.signal.aborted) {
          setConversion(res);
          setRateError("");
        }
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setConversion(null);
        setRateError(err?.message || `Unable to fetch live ${currency} → INR exchange rate. Please retry.`);
      } finally {
        if (!controller.signal.aborted) {
          setRateLoading(false);
        }
      }
    }, delay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    form.amount,
    form.splitType,
    JSON.stringify(form.participantIds),
    JSON.stringify(form.custom),
    JSON.stringify(form.percentages),
    currency,
    Boolean(sharesResult.shares),
    retryNonce,
  ]);

  const chooseSplit = (splitType) => {
    const defaults = equalSplit(form.amount, form.participantIds, currency);
    setForm((current) => ({
      ...current,
      splitType,
      custom: splitType === "CUSTOM" ? defaults : current.custom,
      percentages: splitType === "PERCENTAGE"
        ? Object.fromEntries(current.participantIds.map((id) => [id, Number((100 / current.participantIds.length).toFixed(2))]))
        : current.percentages,
    }));
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!form.title.trim()) { setError("Enter a description for this expense."); return; }
    if (!form.participantIds.length) { setError("Select at least one person to split this expense."); return; }
    if (!trip.members.includes(form.payerId)) { setError("Choose a payer who belongs to this trip."); return; }
    if (!sharesResult.shares) { setError(sharesResult.error); return; }

    setSaving(true);
    setError("");
    setRateError("");
    try {
      const payload = {
        title: form.title.trim(),
        category: form.category,
        originalAmount: Number(form.amount),
        originalCurrency: currency,
        paidBy: form.payerId,
        splitType: form.splitType,
        participantIds: [...form.participantIds],
        splits: form.splitType === "CUSTOM"
          ? form.participantIds.map((email) => ({ email, amount: Number(form.custom[email] || 0) }))
          : [],
        percentages: form.splitType === "PERCENTAGE"
          ? Object.fromEntries(form.participantIds.map((email) => [email, Number(form.percentages[email] || 0)]))
          : {},
        expenseDate: form.expenseDate || todayIsoDate(),
        clientRequestId: editingExpense ? undefined : clientRequestIdRef.current,
      };
      const saved = editingExpense
        ? await updateTripExpense(trip.backendTripId, editingExpense.id, payload, token)
        : await createTripExpense(trip.backendTripId, payload, token);
      await onSaved?.(saved, Boolean(editingExpense));
    } catch (err) {
      setError(err?.message || "Could not save expense to the server. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const previewInrShares = conversion?.sharesInr || (currency === "INR" ? sharesResult.shares : null);

  return <Modal title={editingExpense ? "Edit expense" : "Add a group expense"} onClose={onClose} wide>
    <p className="mb-5 text-[11px] text-muted">
      Enter expenses in <strong>{currency}</strong>{trip.country ? ` (${trip.country})` : ""}. Shares and balances are calculated and persisted in <strong>INR (₹)</strong> on the server.
    </p>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_140px_145px]">
        <label className="block text-[11px] font-semibold">What was it for?
          <input required maxLength={120} value={form.title} onChange={(event) => { setForm({ ...form, title: event.target.value }); setError(""); }} placeholder="e.g. Dinner with friends" className="form-input" />
        </label>
        <label className="block text-[11px] font-semibold">Amount ({currency})
          <input required type="number" min={step} step={step} value={form.amount} onChange={(event) => { setForm({ ...form, amount: event.target.value }); setError(""); }} placeholder={digits ? "0.00" : "0"} className="form-input" />
        </label>
        <label className="block text-[11px] font-semibold">Date
          <input required type="date" value={form.expenseDate} onChange={(event) => setForm({ ...form, expenseDate: event.target.value })} className="form-input" />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[11px] font-semibold">Category
          <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="form-input">{categories.map((category) => <option key={category}>{category}</option>)}</select>
        </label>
        <label className="block text-[11px] font-semibold">Paid by
          <select value={form.payerId} onChange={(event) => setForm({ ...form, payerId: event.target.value })} className="form-input">{trip.members.map((id) => <option key={id} value={id}>{memberName(id)}</option>)}</select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-2 text-[11px] font-semibold">Split between</legend>
        <div className="flex flex-wrap gap-2">{trip.members.map((id) => {
          const checked = form.participantIds.includes(id);
          return <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-[11px] ${checked ? "border-[#c9d9cb] bg-[#eff5ef] text-forest" : "border-line text-[#69736b]"}`}>
            <input type="checkbox" checked={checked} onChange={(event) => setMembers(id, event.target.checked)} className="accent-[#315b49]" />{memberName(id)}
          </label>;
        })}</div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[11px] font-semibold">Split type</legend>
        <div className="grid grid-cols-3 gap-2">{[
          ["EQUAL", "Equal"],
          ["CUSTOM", "Custom amounts"],
          ["PERCENTAGE", "Percentages"],
        ].map(([value, label]) => <button key={value} type="button" aria-pressed={form.splitType === value} onClick={() => chooseSplit(value)} className={`rounded-xl border px-2 py-2 text-[11px] font-semibold ${form.splitType === value ? "border-forest bg-[#edf3ee] text-forest" : "border-line text-[#68716a]"}`}>{label}</button>)}</div>
      </fieldset>
      {form.splitType !== "EQUAL" && form.participantIds.length > 0 && <div className="rounded-xl border border-line p-3">
        <div className="mb-2 grid grid-cols-[1fr_100px] gap-3 text-[10px] font-bold tracking-wide text-muted"><span>TRAVELER</span><span className="text-right">{form.splitType === "CUSTOM" ? `SHARE (${currency})` : "SHARE (%)"}</span></div>
        <div className="space-y-2">{form.participantIds.map((id) => <label key={id} className="grid grid-cols-[1fr_100px] items-center gap-3 text-[11px]">
          <span className="truncate">{memberName(id)}</span>
          <input required type="number" min="0" step={form.splitType === "CUSTOM" ? step : "0.01"} value={form.splitType === "CUSTOM" ? (form.custom[id] ?? "") : (form.percentages[id] ?? "")} onChange={(event) => {
            const field = form.splitType === "CUSTOM" ? "custom" : "percentages";
            setForm((current) => ({ ...current, [field]: { ...current[field], [id]: event.target.value } }));
            setError("");
          }} className="form-input mt-0 text-right" />
        </label>)}</div>
      </div>}

      {currency !== "INR" && rateLoading && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-[#dce8dc] bg-[#f4f8f4] px-3.5 py-2.5 text-[11px] font-medium text-forest">
          <LoaderCircle size={14} className="shrink-0 animate-spin" />
          <span>Fetching live {currency} → INR exchange rate...</span>
        </div>
      )}

      {rateError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ebd3c5] bg-[#fbf0e5] px-3.5 py-2.5 text-[11px] text-[#9b5b4b]">
          <span>{rateError}</span>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="rounded-lg bg-white px-2.5 py-1 text-[10px] font-semibold text-[#9b5b4b] shadow-xs"
          >
            Retry
          </button>
        </div>
      )}

      {form.amount && form.participantIds.length > 0 && (
        <div className="space-y-2.5 rounded-xl bg-[#f7f8f6] p-3.5">
          {conversion && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5 text-[11px]">
              <div>
                <p className="font-semibold text-ink">
                  {formatMoney(conversion.originalAmount, conversion.originalCurrency)} {conversion.originalCurrency} ={" "}
                  <span className="text-forest">{formatMoney(conversion.convertedInrAmount, "INR")}</span>
                </p>
                {conversion.originalCurrency !== "INR" && (
                  <p className="mt-0.5 text-[10px] text-muted">
                    Live rate: 1 {conversion.originalCurrency} = ₹{Number(conversion.exchangeRate).toFixed(4)}
                  </p>
                )}
              </div>
              {conversion.originalCurrency !== "INR" && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-forest border border-[#dce8dc]">
                  INR Ledger Preview
                </span>
              )}
            </div>
          )}

          {sharesResult.shares && (
            <div>
              <p className="mb-2 text-[10px] font-bold tracking-wide text-muted">
                {currency === "INR" ? "HOW IT SPLITS (INR)" : "HOW IT SPLITS IN INR (₹)"}
              </p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {form.participantIds.map((id) => (
                  <div key={id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">{memberName(id)}</span>
                    <span className="shrink-0 font-bold tabular-nums text-ink">
                      {previewInrShares && previewInrShares[id] != null
                        ? formatMoney(previewInrShares[id], "INR")
                        : formatMoney(sharesResult.shares[id], currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {error && <p role="alert" className="rounded-lg bg-[#fbf0e5] px-3 py-2 text-[11px] text-[#9b5b4b]">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-[11px] font-semibold">Cancel</button>
        <button
          disabled={saving || (currency !== "INR" && rateLoading)}
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2.5 text-[11px] font-semibold text-white disabled:opacity-55"
        >
          {saving && <LoaderCircle size={13} className="animate-spin" />}
          {saving ? "Saving..." : editingExpense ? "Update expense" : "Save expense"}
        </button>
      </div>
    </form>
  </Modal>;
}

function PaymentProfileModal({ trip, profiles, setProfiles, onClose }) {
  const [memberId, setMemberId] = useState(trip.members[0] || "");
  const profile = profiles[memberId] || { upiId: "", phone: "", qrImage: "" };
  const [form, setForm] = useState(profile);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const chooseMember = (id) => {
    setMemberId(id);
    setForm(profiles[id] || { upiId: "", phone: "", qrImage: "" });
    setError("");
    setSaved(false);
  };
  const save = (event) => {
    event.preventDefault();
    if (!memberId) {
      setError("Add or select a trip member before saving payment details.");
      return;
    }
    const upiId = form.upiId.trim();
    const phone = form.phone.trim();
    if (upiId && !/^[\w.-]{2,100}@[A-Za-z][A-Za-z0-9.-]{1,30}$/.test(upiId)) {
      setError("Enter a valid UPI ID, such as name@bank.");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "").length;
    if (phone && (!/^\+?[0-9\s()-]+$/.test(phone) || phoneDigits < 7 || phoneDigits > 15)) {
      setError("Enter a valid phone number with 7–15 digits.");
      return;
    }
    if (!upiId && !phone && !form.qrImage) {
      setError("Add a UPI ID, phone number, or QR image so your group can pay you.");
      return;
    }
    try {
      const next = { ...profiles, [memberId]: { upiId, phone, qrImage: form.qrImage } };
      localStorage.setItem("tripmate-payment-profiles", JSON.stringify(next));
      setProfiles(next);
      setSaved(true);
      setError("");
    } catch {
      setError("Could not save this QR image. Try a smaller image.");
    }
  };
  const readImage = (file) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a PNG, JPEG, or WebP QR image.");
      return;
    }
    if (file.size > 350 * 1024) {
      setError("QR images must be 350 KB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { setForm((current) => ({ ...current, qrImage: String(reader.result) })); setError(""); setSaved(false); };
    reader.onerror = () => setError("Could not read that image. Choose another file.");
    reader.readAsDataURL(file);
  };

  return <Modal title="Payment details" onClose={onClose}>
    <p className="mb-4 text-[11px] text-muted">Add optional UPI/phone/QR details for settling offline payments.</p>
    <label className="block text-[11px] font-semibold">Traveler
      <select value={memberId} onChange={(event) => chooseMember(event.target.value)} className="form-input">{trip.members.map((id) => <option key={id} value={id}>{memberName(id)}</option>)}</select>
    </label>
    <form onSubmit={save} className="mt-3 space-y-3">
      <label className="block text-[11px] font-semibold">UPI ID <span className="font-normal text-muted">(optional)</span>
        <input value={form.upiId} onChange={(event) => { setForm({ ...form, upiId: event.target.value }); setSaved(false); setError(""); }} maxLength={130} placeholder="name@bank" className="form-input" />
      </label>
      <label className="block text-[11px] font-semibold">Phone number <span className="font-normal text-muted">(optional)</span>
        <input type="tel" value={form.phone} onChange={(event) => { setForm({ ...form, phone: event.target.value }); setSaved(false); setError(""); }} maxLength={20} placeholder="+91 98765 43210" className="form-input" />
      </label>
      <div>
        <p className="text-[11px] font-semibold">Payment QR <span className="font-normal text-muted">(PNG, JPEG or WebP · max 350 KB)</span></p>
        <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[#cbd6cb] p-3">
          {form.qrImage ? <img src={form.qrImage} alt={`${memberName(memberId)} payment QR`} className="h-24 w-24 rounded-lg border border-line object-contain" /> : <div className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg bg-[#f7f8f6] text-muted"><QrCode size={25} /><span className="text-[9px]">No QR added</span></div>}
          <div className="flex flex-1 flex-col items-start gap-2"><label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[11px] font-semibold text-forest"><ImagePlus size={13} /> Upload QR<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => readImage(event.target.files?.[0])} /></label>{form.qrImage && <button type="button" onClick={() => { setForm({ ...form, qrImage: "" }); setSaved(false); }} className="text-[10px] font-semibold text-[#9b5b4b]">Remove QR image</button>}</div>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#fbf0e5] px-3 py-2 text-[11px] text-[#9b5b4b]">{error}</p>}
      {saved && <p role="status" className="rounded-lg bg-[#edf3ee] px-3 py-2 text-[11px] text-forest">Payment details saved for {memberName(memberId)}.</p>}
      <div className="flex justify-end"><button className="rounded-xl bg-forest px-4 py-2.5 text-[11px] font-semibold text-white">Save payment details</button></div>
    </form>
  </Modal>;
}

function PaymentDestination({ profile, memberId, onEdit }) {
  return <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
    {profile?.qrImage ? <img src={profile.qrImage} alt={`${memberName(memberId)} payment QR`} className="h-16 w-16 rounded-lg border border-line bg-white object-contain p-1" /> : <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#d6ddd5] bg-[#fbfcfa] text-muted"><QrCode size={20} /><span className="text-[9px]">No QR</span></div>}
    <div className="min-w-[140px] flex-1 text-[12px]"><p className="font-semibold text-ink">{memberName(memberId)}'s payment details</p>{profile?.upiId && <p className="mt-1 text-[11px] text-muted">UPI <span className="ml-1 font-semibold text-[#59625b]">{profile.upiId}</span></p>}{profile?.phone && <p className="mt-0.5 text-[11px] text-muted">Phone <span className="ml-1 font-semibold text-[#59625b]">{profile.phone}</span></p>}{!profile?.upiId && !profile?.phone && !profile?.qrImage && <p className="mt-1 text-[11px] text-muted">No payment details added yet.</p>}<button onClick={onEdit} className="mt-1.5 text-[11px] font-semibold text-forest">{profile?.upiId || profile?.phone || profile?.qrImage ? "Edit payment details" : "Add payment details"}</button></div>
  </div>;
}

function SettlementCard({ settlement, profile, actingAs, canConfirm, onMarkPaid, onConfirm, onEditProfile, onPay, payment, busy }) {
  const status = String(settlement.status || "PENDING").toUpperCase();
  const statusLabel = status === "CONFIRMED" ? "Payment confirmed" : status === "PAID" ? "Marked paid · awaiting confirmation" : "Pending payment";
  const statusStyle = status === "CONFIRMED" ? "bg-[#eaf2ec] text-forest" : status === "PAID" ? "bg-[#edf0f7] text-[#626c91]" : "bg-[#fbf0e5] text-[#a66a43]";
  const from = settlement.fromEmail || settlement.from;
  const to = settlement.toEmail || settlement.to;
  const amount = Number(settlement.amountInr ?? settlement.amount ?? 0);
  const callerNormalized = String(actingAs || "").toLowerCase();
  const isPayer = callerNormalized && callerNormalized === String(from || "").toLowerCase();
  const isRecipientOrCreator = callerNormalized && (callerNormalized === String(to || "").toLowerCase() || canConfirm);

  return <article className="rounded-[16px] border border-line bg-white p-5 shadow-soft">
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f6ede4] text-[#a66a43]"><ArrowLeftRight size={17} /></span>
        <div className="min-w-0"><p className="break-all text-[13px] font-semibold text-ink"><span>{memberName(from)}</span><span className="mx-1.5 font-normal text-muted">pays</span><span>{memberName(to)}</span></p><p className="mt-1 text-[11px] text-muted">{status === "PAID" ? "Awaiting recipient confirmation" : "Trip settlement (INR)"}</p></div>
      </div>
      <div className="shrink-0 text-right"><span className="block text-[16px] font-bold tabular-nums">{formatMoney(amount, "INR")}</span><span className={`mt-1.5 inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusStyle}`}>{statusLabel}</span></div>
    </div>
    {status !== "CONFIRMED" && <PaymentDestination profile={profile} memberId={to} onEdit={onEditProfile} />}
    {status === "PENDING" && isPayer && <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
      <button disabled={busy} onClick={() => onMarkPaid(settlement)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[11px] font-semibold text-[#59625b] transition hover:bg-canvas disabled:opacity-55"><Check size={13} /> Mark as paid</button>
      <button disabled={busy} onClick={() => onPay(settlement)} className="flex h-9 items-center gap-1.5 rounded-lg bg-forest px-3 text-[11px] font-semibold text-white transition hover:bg-[#264b39] disabled:cursor-wait disabled:opacity-60"><CreditCard size={13} />{busy ? <><LoaderCircle size={12} className="animate-spin" /> Opening checkout…</> : "Pay with Razorpay"}</button>
    </div>}
    {payment && payment.status !== "PAID" && <p role="status" className={`mt-2 text-[10px] ${payment.status === "FAILED" ? "text-[#9b5b4b]" : "text-muted"}`}>Razorpay: {payment.status.toLowerCase()}{payment.statusMessage ? ` · ${payment.statusMessage}` : ""}. You can retry.</p>}
    {status === "CONFIRMED" && settlement.razorpayPaymentId && <p className="mt-2 text-[10px] text-forest">Verified by Razorpay · {settlement.razorpayPaymentId}</p>}
    {status === "PENDING" && !isPayer && <p className="mt-3 text-[10px] text-muted">Only {memberName(from)} can record or pay this settlement.</p>}
    {status === "PAID" && isRecipientOrCreator && <button disabled={busy} onClick={() => onConfirm(settlement)} className="mt-3 flex items-center gap-1.5 rounded-lg bg-forest px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-55"><Check size={13} /> Confirm received</button>}
    {status === "PAID" && !isRecipientOrCreator && <p className="mt-3 text-[10px] text-muted">Waiting for {memberName(to)} to confirm receipt.</p>}
  </article>;
}

export default function ExpenseManagement({
  trips,
  selectedTripId,
  setSelectedTripId,
  profiles,
  setProfiles,
  token,
  currentUserEmail = "",
  onOpenSettings,
  onLinkBackendTrip,
  onExpensesSynced,
  onNotice,
}) {
  const trip = trips.find((item) => item.id === selectedTripId) || trips[0];
  const tripCurrency = trip?.currency || currencyForDestination(trip?.destination, trip?.country);
  const backendTripId = trip?.backendTripId || null;

  const [expensesList, setExpensesList] = useState([]);
  const [backendBalances, setBackendBalances] = useState(null);
  const [backendSettlements, setBackendSettlements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [syncingTrip, setSyncingTrip] = useState(false);

  const [modal, setModal] = useState("");
  const [editingExpense, setEditingExpense] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [paymentBusyId, setPaymentBusyId] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const settlementsSectionRef = useRef(null);

  const reloadLedger = useCallback(async (signal) => {
    if (!token || !backendTripId) {
      setExpensesList([]);
      setBackendBalances(null);
      setBackendSettlements([]);
      setLoadError("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const [expList, balSummary, setList] = await Promise.all([
        fetchTripExpenses(backendTripId, token, signal ? { signal } : {}),
        fetchTripBalances(backendTripId, token, signal ? { signal } : {}),
        fetchTripSettlements(backendTripId, token, signal ? { signal } : {}),
      ]);
      if (signal?.aborted) return;
      const safeExpenses = Array.isArray(expList) ? expList : [];
      setExpensesList(safeExpenses);
      setBackendBalances(balSummary || null);
      setBackendSettlements(Array.isArray(setList) ? setList : []);
      if (trip?.id) onExpensesSynced?.(trip.id, safeExpenses);
    } catch (err) {
      if (err?.name === "AbortError" || signal?.aborted) return;
      setLoadError(err?.message || "Could not load trip expenses from the server.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, backendTripId, trip?.id]);

  useEffect(() => {
    const controller = new AbortController();
    void reloadLedger(controller.signal);
    return () => controller.abort();
  }, [reloadLedger]);

  useEffect(() => {
    const openForm = () => { setEditingExpense(null); setModal("expense"); };
    const focusSettlements = () => {
      window.setTimeout(() => {
        settlementsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    };
    document.addEventListener("open-expense-form", openForm);
    document.addEventListener("open-settlements", focusSettlements);
    return () => {
      document.removeEventListener("open-expense-form", openForm);
      document.removeEventListener("open-settlements", focusSettlements);
    };
  }, []);

  useEffect(() => {
    if (!trip?.id || !token || !backendTripId) {
      setPaymentHistory([]);
      setPaymentError("");
      return;
    }
    let active = true;
    setPaymentError("");
    paymentApi(`/api/payments?tripReference=${encodeURIComponent(backendTripId)}`, token)
      .then((items) => { if (active) setPaymentHistory(Array.isArray(items) ? items : []); })
      .catch(() => { if (active) setPaymentHistory([]); });
    return () => { active = false; };
  }, [trip?.id, backendTripId, token]);

  const handleEnableCloudTrip = async () => {
    if (!trip || !token || syncingTrip) return;
    setSyncingTrip(true);
    setLoadError("");
    try {
      const startDate = trip.startDate || todayIsoDate();
      const endDate = trip.endDate || startDate;
      const created = await createBackendTrip({
        destination: trip.destination,
        country: trip.country || "India",
        startDate,
        endDate,
        budget: Number(trip.budget) > 0 ? Number(trip.budget) : 1000,
      }, token);
      onLinkBackendTrip?.(trip.id, created);
      onNotice?.("Cloud expense ledger enabled for this trip.");
    } catch (err) {
      setLoadError(err?.message || "Could not enable server sync for this trip.");
    } finally {
      setSyncingTrip(false);
    }
  };

  const balances = useMemo(() => backendBalances?.memberBalancesInr || {}, [backendBalances]);
  const ledgerMembers = useMemo(() => {
    const serverMembers = Object.keys(balances);
    return serverMembers.length > 0 ? serverMembers : (Array.isArray(trip?.members) ? trip.members : []);
  }, [balances, trip?.members]);

  if (!token) {
    return (
      <div className="mx-auto max-w-[820px] px-5 py-12 md:px-8">
        <div className="rounded-[22px] border border-line bg-white p-8 text-center shadow-soft sm:p-10">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf3ee] text-forest">
            <Lock size={22} />
          </span>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">GROUP EXPENSES</p>
          <h2 className="mt-1 font-display text-[24px] font-bold text-ink">Sign in to sync shared expenses</h2>
          <p className="mx-auto mt-2 max-w-[460px] text-[12px] leading-5 text-muted">
            Trip expenses, INR splits, and balances are stored in PostgreSQL and verified per trip member so everyone sees the same ledger across devices.
          </p>
          <button
            type="button"
            onClick={() => onOpenSettings?.()}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-[12px] font-semibold text-white hover:bg-[#264b39]"
          >
            Sign in or create account
          </button>
        </div>
      </div>
    );
  }

  if (!trip) {
    return (
      <div className="mx-auto max-w-[780px] px-5 py-16 text-center">
        <Wallet size={28} className="mx-auto text-forest" />
        <h2 className="mt-3 font-display text-[24px] font-bold">No trips yet</h2>
        <p className="mt-2 text-[12px] text-muted">Create a trip first to track expenses and split costs with your group.</p>
      </div>
    );
  }

  if (!backendTripId) {
    return (
      <div className="mx-auto max-w-[820px] px-5 py-12 md:px-8">
        <div className="rounded-[20px] border border-line bg-white p-8 text-center shadow-soft">
          <MapPin size={24} className="mx-auto text-forest" />
          <h2 className="mt-3 font-display text-[20px] font-bold text-ink">Enable shared expenses for {trip.destination}</h2>
          <p className="mx-auto mt-1 max-w-[440px] text-[12px] text-muted">
            Save this trip to the server so all trip members can record, edit, and view the same expenses across devices.
          </p>
          {loadError && <p role="alert" className="mx-auto mt-3 max-w-[440px] rounded-lg bg-[#fbf0e5] px-3 py-2 text-[11px] text-[#9b5b4b]">{loadError}</p>}
          <button
            type="button"
            disabled={syncingTrip}
            onClick={() => void handleEnableCloudTrip()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-[12px] font-semibold text-white disabled:opacity-60"
          >
            {syncingTrip && <LoaderCircle size={14} className="animate-spin" />}
            Enable shared expenses
          </button>
        </div>
      </div>
    );
  }

  const settlementSuggestions = (backendBalances?.settlementSuggestions || []).map((s) => ({
    id: `suggested-${backendTripId}-${s.key}`,
    fromEmail: s.from,
    toEmail: s.to,
    amountInr: Number(s.amountInr),
    status: "PENDING",
    suggested: true,
  }));
  const openRecorded = backendSettlements.filter((item) => item.status !== "CONFIRMED");
  const confirmedSettlements = backendSettlements.filter((item) => item.status === "CONFIRMED");
  const allSettlements = [...openRecorded, ...settlementSuggestions];

  const totalSpentInr = expensesList.reduce((sum, item) => sum + expenseInrAmount(item), 0);
  const totalSpentLocal = expensesList
    .filter((item) => (item.originalCurrency || "INR") === tripCurrency)
    .reduce((sum, item) => sum + Number(item.originalAmount ?? item.amount), 0);
  const otherCurrencyInr = tripCurrency !== "INR"
    ? expensesList
      .filter((item) => (item.originalCurrency || "INR") !== tripCurrency)
      .reduce((sum, item) => sum + expenseInrAmount(item), 0)
    : 0;
  const totalOwed = allSettlements.reduce((sum, item) => sum + Number(item.amountInr || 0), 0);
  const viewerId = ledgerMembers.find((m) => m.toLowerCase() === String(currentUserEmail || "").toLowerCase())
    || ledgerMembers[0]
    || currentUserEmail;
  const viewerBalance = Number(balances[viewerId] || 0);
  const totalSharesInr = expensesList.reduce(
    (sum, expense) => sum + Object.values(expense.sharesInr || {}).reduce((acc, v) => acc + Number(v || 0), 0),
    0,
  );
  const canConfirmAsCreator = Boolean(
    currentUserEmail && ledgerMembers[0]?.toLowerCase() === currentUserEmail.toLowerCase(),
  );

  const handleSavedExpense = async (_saved, wasEdit) => {
    setModal("");
    setEditingExpense(null);
    await reloadLedger();
    onNotice?.(wasEdit
      ? "Expense updated and group balances recalculated."
      : "Expense saved to server. Group balances are updated.");
  };

  const removeExpense = async (expenseId) => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteTripExpense(backendTripId, expenseId, token);
      setDeleteTarget(null);
      await reloadLedger();
      onNotice?.("Expense removed and balances recalculated.");
    } catch (err) {
      setLoadError(err?.message || "Could not remove expense.");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const recordPaid = async (suggestion) => {
    const key = suggestion.id;
    setPaymentBusyId(key);
    setPaymentError("");
    try {
      await recordTripSettlement(backendTripId, {
        fromEmail: suggestion.fromEmail,
        toEmail: suggestion.toEmail,
        amountInr: Number(suggestion.amountInr),
        clientRequestId: makeClientRequestId(),
      }, token);
      await reloadLedger();
      onNotice?.(`Payment marked as sent to ${memberName(suggestion.toEmail)}. Waiting for confirmation.`);
    } catch (err) {
      setPaymentError(err?.message || "Could not record payment.");
    } finally {
      setPaymentBusyId("");
    }
  };

  const confirmReceived = async (settlement) => {
    setPaymentBusyId(settlement.id);
    setPaymentError("");
    try {
      await confirmTripSettlement(backendTripId, settlement.id, token);
      await reloadLedger();
      onNotice?.("Payment confirmed. Group balances updated.");
    } catch (err) {
      setPaymentError(err?.message || "Could not confirm settlement.");
    } finally {
      setPaymentBusyId("");
    }
  };

  const payWithRazorpay = async (settlement) => {
    const settlementTargetId = settlement.suggested
      ? `settlement-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      : String(settlement.id);
    setPaymentBusyId(settlement.id);
    setPaymentError("");
    try {
      const order = await paymentApi("/api/payments/orders", token, {
        method: "POST",
        body: JSON.stringify({
          tripReference: String(backendTripId),
          settlementReference: settlementTargetId,
          recipient: String(settlement.toEmail),
          amount: Number(settlement.amountInr),
          currency: "INR",
        }),
      });
      setPaymentHistory((items) => [{
        id: order.paymentId,
        tripReference: String(backendTripId),
        settlementReference: settlementTargetId,
        recipient: String(settlement.toEmail),
        amount: order.amount,
        currency: order.currency,
        status: "PENDING",
        razorpayOrderId: order.orderId,
      }, ...items.filter((item) => item.id !== order.paymentId)]);

      await loadRazorpay();
      let checkoutFinished = false;
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amountMinor,
        currency: order.currency,
        name: "TripMate",
        description: `Trip settlement · ${memberName(settlement.toEmail)}`,
        order_id: order.orderId,
        handler: async (result) => {
          checkoutFinished = true;
          try {
            const verified = await paymentApi("/api/payments/verify", token, {
              method: "POST",
              body: JSON.stringify({
                orderId: result.razorpay_order_id,
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              }),
            });
            if (verified.status !== "PAID") throw new Error("The payment could not be verified.");
            await recordTripSettlement(backendTripId, {
              fromEmail: settlement.fromEmail,
              toEmail: settlement.toEmail,
              amountInr: Number(settlement.amountInr),
              razorpayPaymentId: verified.razorpayPaymentId,
              clientRequestId: settlementTargetId,
            }, token);
            setPaymentHistory((items) => items.map((item) => item.id === verified.id ? verified : item));
            await reloadLedger();
            onNotice?.("Razorpay payment verified. Settlement confirmed.");
          } catch (error) {
            setPaymentError(error instanceof Error ? error.message : "Payment verification failed.");
          } finally {
            setPaymentBusyId("");
          }
        },
        modal: {
          ondismiss: async () => {
            if (checkoutFinished) return;
            try {
              const cancelled = await paymentApi(`/api/payments/${order.paymentId}/cancel`, token, { method: "POST" });
              setPaymentHistory((items) => items.map((item) => item.id === cancelled.id ? cancelled : item));
            } catch (error) {
              setPaymentError(error.message);
            } finally {
              setPaymentBusyId("");
            }
          },
        },
      });
      checkout.on("payment.failed", async (event) => {
        checkoutFinished = true;
        const message = event.error?.description || "Payment failed. You can retry.";
        setPaymentError(message);
        try {
          const failed = await paymentApi(`/api/payments/${order.paymentId}/failure`, token, {
            method: "POST",
            body: JSON.stringify({ message }),
          });
          setPaymentHistory((items) => items.map((item) => item.id === failed.id ? failed : item));
        } catch (error) {
          setPaymentError(error.message);
        } finally {
          setPaymentBusyId("");
        }
      });
      checkout.open();
    } catch (error) {
      setPaymentError(error.message);
      setPaymentBusyId("");
    }
  };

  return <div className="mx-auto max-w-[1250px] px-5 py-7 md:px-8 md:py-9">
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">MONEY, MINUS THE MATH</p>
        <h2 className="font-display text-[28px] font-bold leading-tight tracking-[-0.035em] text-ink sm:text-[32px]">Expenses</h2>
        <p className="mt-1.5 text-[13px] text-muted">
          Synced across devices for <strong className="text-ink">{trip.destination}</strong> ({tripCurrency}) · All splits settled in <strong className="text-forest">INR (₹)</strong>.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Select trip for expenses"
          value={trip.id}
          onChange={(event) => setSelectedTripId(event.target.value)}
          className="h-10 max-w-[230px] rounded-xl border border-line bg-white px-3 text-[12px] font-semibold text-ink"
        >
          {trips.map((item) => <option key={item.id} value={item.id}>{item.destination} ({item.currency || "INR"})</option>)}
        </select>
        <button
          onClick={() => { setEditingExpense(null); setModal("expense"); }}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-forest px-4 text-[12px] font-semibold text-white transition hover:bg-[#264b39]"
        >
          <Plus size={15} /> Add expense
        </button>
      </div>
    </div>

    {loadError && (
      <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ebd3c5] bg-[#fbf0e5] px-4 py-3 text-[12px] text-[#9b5b4b]">
        <span>{loadError}</span>
        <button type="button" onClick={() => void reloadLedger()} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#9b5b4b]">
          <RefreshCw size={12} /> Retry
        </button>
      </div>
    )}

    {loading && expensesList.length === 0 && (
      <div role="status" className="mb-6 flex items-center justify-center gap-2 rounded-2xl border border-line bg-white p-8 text-[12px] text-muted">
        <LoaderCircle size={16} className="animate-spin text-forest" /> Loading synced trip expenses...
      </div>
    )}

    <div className="mb-7 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[
        {
          label: "TRACKED SPENDING (INR)",
          value: formatMoney(totalSpentInr, "INR"),
          note: tripCurrency !== "INR" && totalSpentLocal > 0
            ? `${formatMoney(totalSpentLocal, tripCurrency)} ${tripCurrency} · ${expensesList.length} expenses`
            : `${expensesList.length} recorded expense${expensesList.length === 1 ? "" : "s"}`,
          icon: ReceiptText,
          color: "bg-[#f6ede4] text-[#b27d4f]",
        },
        {
          label: `TRIP BUDGET (${tripCurrency})`,
          value: formatMoney(trip.budget, tripCurrency),
          note: `${formatMoney(Math.max(0, trip.budget - (tripCurrency === "INR" ? totalSpentInr : totalSpentLocal)), tripCurrency)} remaining`,
          icon: Wallet,
          color: "bg-[#e9f1eb] text-[#50745a]",
        },
        {
          label: "YOUR BALANCE (INR)",
          value: formatMoney(Math.abs(viewerBalance), "INR"),
          note: viewerBalance > 0.005 ? "Owed back to you" : viewerBalance < -0.005 ? "Your share to settle" : "You're all settled",
          icon: ArrowLeftRight,
          color: "bg-[#e8eff4] text-[#63849a]",
        },
        {
          label: "TO SETTLE (INR)",
          value: formatMoney(totalOwed, "INR"),
          note: `${allSettlements.length} payment${allSettlements.length === 1 ? "" : "s"} open`,
          icon: CreditCard,
          color: "bg-[#eeebf5] text-[#796b98]",
        },
      ].map(({ label, value, note, icon: Icon, color }) => (
        <div key={label} className="flex min-h-[136px] flex-col justify-between rounded-[16px] border border-line bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon size={15} /></span>
          </div>
          <div className="mt-3 font-display text-[22px] font-bold leading-tight tracking-[-0.03em] tabular-nums text-ink">{value}</div>
          <p className="mt-2 text-[11px] text-muted">{note}</p>
        </div>
      ))}
    </div>

    <div className="mb-7 grid gap-6 lg:grid-cols-[1fr_310px]">
      <section>
        <SectionHeading eyebrow="THE GROUP MATH (INR)" title="Who owes whom" />
        <div className="grid gap-2 sm:grid-cols-2">
          {ledgerMembers.map((id) => {
            const balance = Number(balances[id] || 0);
            const status = balance > 0.005 ? "gets back" : balance < -0.005 ? "owes" : "settled";
            const isYou = id.toLowerCase() === String(currentUserEmail || "").toLowerCase();
            return (
              <div key={id} className="flex min-h-[84px] items-center justify-between gap-3 rounded-xl border border-line bg-white p-4">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-ink">
                    {memberName(id)}
                    {isYou && <span className="ml-1.5 text-[10px] font-medium text-forest">(you)</span>}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">{status}</p>
                </div>
                <span className={`shrink-0 text-right text-[13px] font-bold tabular-nums ${balance < -0.005 ? "text-[#a66a43]" : balance > 0.005 ? "text-forest" : "text-muted"}`}>
                  {formatMoney(Math.abs(balance), "INR")}
                </span>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[10px] text-muted">
          Balances are calculated server-side in INR from persisted conversion totals and subtract only confirmed settlements.
        </p>
      </section>

      <aside className="rounded-[17px] border border-line bg-white p-5">
        <p className="text-[12px] font-semibold text-ink">Budget check ({tripCurrency})</p>
        {(() => {
          const spentForBudget = tripCurrency === "INR" ? totalSpentInr : totalSpentLocal;
          const pct = trip.budget > 0 ? Math.round((spentForBudget / trip.budget) * 100) : 0;
          return <>
            <div className="mt-4 flex items-end justify-between gap-3">
              <span className="font-display text-[24px] font-bold tabular-nums text-ink">{pct}%</span>
              <span className="text-right text-[11px] text-muted">{formatMoney(spentForBudget, tripCurrency)} of {formatMoney(trip.budget, tripCurrency)}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#edf1ed]">
              <span className={`block h-full rounded-full ${spentForBudget > trip.budget ? "bg-[#cf805e]" : "bg-[#6d9776]"}`} style={{ width: `${trip.budget > 0 ? Math.min(100, (spentForBudget / trip.budget) * 100) : 0}%` }} />
            </div>
            {otherCurrencyInr > 0 && <p className="mt-2 text-[10px] text-muted">+ {formatMoney(otherCurrencyInr, "INR")} tracked in other currencies</p>}
            {spentForBudget > trip.budget && <p className="mt-2 flex items-center gap-1 text-[10px] font-semibold text-[#a66a43]"><CircleAlert size={12} /> Over budget by {formatMoney(spentForBudget - trip.budget, tripCurrency)}</p>}
          </>;
        })()}
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-[10px] text-muted">Split shares accounted (INR)</p>
          <p className="mt-1 text-[12px] font-bold">{formatMoney(totalSharesInr, "INR")}</p>
        </div>
      </aside>
    </div>

    <section id="settlements-section" ref={settlementsSectionRef} className="mb-7 scroll-mt-24">
      <SectionHeading eyebrow="CLOSE THE LOOP" title="Payments & settlements" action="Payment details" onAction={() => setModal("payments")} />
      {paymentError && <p role="alert" className="mb-3 rounded-lg bg-[#fbf0e5] px-3 py-2 text-[11px] text-[#9b5b4b]">{paymentError}</p>}
      {allSettlements.length > 0 ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {allSettlements.map((settlement) => (
            <SettlementCard
              key={settlement.id}
              settlement={settlement}
              profile={profiles[settlement.toEmail]}
              actingAs={currentUserEmail}
              canConfirm={canConfirmAsCreator}
              onMarkPaid={recordPaid}
              onConfirm={confirmReceived}
              onEditProfile={() => setModal("payments")}
              onPay={payWithRazorpay}
              busy={paymentBusyId === settlement.id}
              payment={paymentHistory.find((item) => item.settlementReference === String(settlement.id))}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-[15px] border border-dashed border-[#cbd6cb] bg-white p-6 text-center">
          <CheckCircle2 size={22} className="mx-auto text-forest" />
          <p className="mt-2 text-[12px] font-semibold">Everyone is settled up</p>
          <p className="mt-1 text-[11px] text-muted">Add expenses with group splits and we'll show who owes whom.</p>
        </div>
      )}

      {confirmedSettlements.length > 0 && (
        <details className="mt-3 rounded-xl border border-line bg-white p-3">
          <summary className="cursor-pointer text-[11px] font-semibold text-forest">
            View confirmed payments ({confirmedSettlements.length})
          </summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {confirmedSettlements.map((item) => (
              <SettlementCard
                key={item.id}
                settlement={item}
                profile={profiles[item.toEmail]}
                actingAs={currentUserEmail}
                canConfirm={canConfirmAsCreator}
                onMarkPaid={recordPaid}
                onConfirm={confirmReceived}
                onEditProfile={() => setModal("payments")}
                onPay={payWithRazorpay}
                payment={paymentHistory.find((payment) => payment.settlementReference === String(item.id))}
              />
            ))}
          </div>
        </details>
      )}
    </section>

    <section>
      <SectionHeading eyebrow="EVERY RUPEE, ACCOUNTED FOR" title="Expense history" action="Add expense" onAction={() => { setEditingExpense(null); setModal("expense"); }} />
      <div className="overflow-hidden rounded-[17px] border border-line bg-white">
        <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(130px,.7fr)_minmax(150px,1fr)_auto] gap-4 border-b border-line px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted sm:grid">
          <span>Expense</span>
          <span>Paid by</span>
          <span>Shares (INR)</span>
          <span className="text-right">Total (INR / Orig)</span>
        </div>

        {!loading && expensesList.length === 0 && (
          <div className="p-9 text-center">
            <ReceiptText size={23} className="mx-auto text-forest" />
            <p className="mt-2 text-[12px] font-semibold text-ink">No expenses for this trip yet</p>
            <p className="mt-1 text-[11px] text-muted">Add the first one in {tripCurrency} and see shares & balances in INR across all members.</p>
            <button onClick={() => { setEditingExpense(null); setModal("expense"); }} className="mt-3 rounded-lg bg-forest px-3.5 py-2 text-[11px] font-semibold text-white">
              Add an expense
            </button>
          </div>
        )}

        {expensesList.map((expense) => {
          const Icon = expense.category === "Food & drink" ? Utensils : expense.category === "Stay" ? BedDouble : expense.category === "Transport" ? ArrowLeftRight : ReceiptText;
          const origCurrency = expense.originalCurrency || "INR";
          const origAmount = Number.isFinite(Number(expense.originalAmount)) ? Number(expense.originalAmount) : Number(expense.amount);
          const inrTotal = expenseInrAmount(expense);
          const dateLabel = expense.expenseDate || (expense.createdAt ? String(expense.createdAt).slice(0, 10) : "");
          return (
            <article key={expense.id} className="grid gap-3 border-b border-line p-4 last:border-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(130px,.7fr)_minmax(150px,1fr)_auto] sm:items-center sm:gap-4 sm:px-5 sm:py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${categoryColors[expense.category] || categoryColors.Other}`}>
                  <Icon size={16} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{expense.title}</p>
                  <p className="mt-1 text-[11px] text-muted">
                    {expense.category}
                    {dateLabel ? ` · ${dateLabel}` : ""}
                    {" · "}
                    {expense.splitType === "PERCENTAGE" ? "Percentage split" : expense.splitType === "CUSTOM" ? "Custom split" : "Equal split"}
                    {origCurrency !== "INR" && Number.isFinite(Number(expense.exchangeRate)) ? ` · 1 ${origCurrency} = ₹${Number(expense.exchangeRate).toFixed(4)}` : ""}
                  </p>
                  <p className="mt-1 text-[11px] text-[#68716a] sm:hidden">Paid by {memberName(expense.paidBy)}</p>
                </div>
              </div>
              <p className="hidden truncate text-[12px] font-medium text-[#59625b] sm:block">{memberName(expense.paidBy)}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:block sm:space-y-1.5">
                {Object.entries(expense.sharesInr || {}).map(([id, amount]) => (
                  <p key={id} className="flex justify-between gap-2 text-[11px] text-muted">
                    <span className="truncate">{memberName(id)}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-[#59625b]">{formatMoney(amount, "INR")}</span>
                  </p>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <DualCurrencyValue
                  originalAmount={origAmount}
                  originalCurrency={origCurrency}
                  convertedInrAmount={inrTotal}
                  exchangeRate={expense.exchangeRate}
                  className="text-[13px] font-bold tabular-nums sm:text-right"
                />
                <button
                  type="button"
                  onClick={() => { setEditingExpense(expense); setModal("expense"); }}
                  aria-label={`Edit ${expense.title}`}
                  className="rounded-lg p-2 text-muted hover:bg-[#edf3ee] hover:text-forest"
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(expense)}
                  aria-label={`Delete ${expense.title}`}
                  className="rounded-lg p-2 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>

    {modal === "expense" && (
      <ExpenseForm
        trip={{ ...trip, members: ledgerMembers }}
        currency={tripCurrency}
        editingExpense={editingExpense}
        currentUserEmail={currentUserEmail}
        token={token}
        onSaved={handleSavedExpense}
        onClose={() => { setModal(""); setEditingExpense(null); }}
      />
    )}
    {modal === "payments" && <PaymentProfileModal trip={{ ...trip, members: ledgerMembers }} profiles={profiles} setProfiles={setProfiles} onClose={() => setModal("")} />}
    {deleteTarget && (
      <Modal title="Remove expense?" onClose={() => setDeleteTarget(null)}>
        <p className="text-[12px] leading-5 text-muted">
          Remove “{deleteTarget.title}” from {trip.destination}? Group balances will be recalculated across all members.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-line px-4 py-2.5 text-[11px] font-semibold">
            Keep expense
          </button>
          <button type="button" disabled={deleting} onClick={() => void removeExpense(deleteTarget.id)} className="rounded-xl bg-[#9b5b4b] px-4 py-2.5 text-[11px] font-semibold text-white disabled:opacity-55">
            {deleting ? "Removing..." : "Remove"}
          </button>
        </div>
      </Modal>
    )}
  </div>;
}
