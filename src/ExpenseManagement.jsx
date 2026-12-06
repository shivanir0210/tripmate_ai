import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft, ArrowLeftRight, BedDouble, Check, CheckCircle2, LoaderCircle,
  CircleAlert, CreditCard, ImagePlus, Plus, QrCode, ReceiptText,
  Trash2, Utensils, Wallet, X,
} from "lucide-react";
import {
  calculateBalances, calculateShares, convertCurrency, currencyDigits,
  currencyForDestination, equalSplit, formatMoney, memberName,
  optimizeSettlements,
} from "./expense-utils.js";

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
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.detail || "Payment request failed.");
  return result;
}
const categoryColors = {
  "Food & drink": "bg-[#fbf0e5] text-[#b77b45]",
  Stay: "bg-[#ece8f5] text-[#78689a]",
  Transport: "bg-[#e7eff5] text-[#6186a1]",
  Activities: "bg-[#eaf2e9] text-[#648269]",
  Other: "bg-[#f0f1ee] text-[#69736b]",
};
const emptyExpenseForm = (trip) => ({
  title: "",
  category: "Food & drink",
  amount: "",
  payerId: trip.members[0] || "",
  participantIds: [...trip.members],
  splitType: "EQUAL",
  custom: {},
  percentages: {},
});

function CurrencyAmount({ amount, currency, showInr, className = "" }) {
  const approximate = currency === "INR" ? amount : convertCurrency(amount, currency, "INR");
  return <span className={className}>
    <span className="block">{formatMoney(amount, currency)}</span>
    {showInr && currency !== "INR" && <span className="mt-0.5 block text-[9px] font-normal text-muted">≈ {formatMoney(approximate, "INR")}</span>}
  </span>;
}

function Modal({ title, onClose, children, wide = false }) {
  return <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-[#16241c]/35 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="expense-modal-title" className={`max-h-[calc(100dvh-2rem)] w-full ${wide ? "max-w-[620px]" : "max-w-[470px]"} overflow-y-auto rounded-[20px] bg-white p-5 shadow-2xl sm:p-6`}>
      <div className="mb-5 flex items-center justify-between"><h3 id="expense-modal-title" className="font-display text-[18px] font-bold">{title}</h3><button type="button" aria-label="Close dialog" onClick={onClose} className="icon-btn"><X size={17} /></button></div>
      {children}
    </div>
  </div>;
}

function SectionHeading({ eyebrow, title, action, onAction }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#9ba29a]">{eyebrow}</p><h3 className="font-display text-[20px] font-semibold leading-tight tracking-[-0.03em] text-ink">{title}</h3></div>{action && <button onClick={onAction} className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[12px] font-semibold text-forest transition hover:bg-canvas">{action}<ArrowDownLeft size={13} /></button>}</div>;
}

function ExpenseForm({ trip, currency, initialForm, onSave, onClose }) {
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState("");
  const digits = currencyDigits(currency);
  const step = digits === 0 ? "1" : `0.${"0".repeat(Math.max(0, digits - 1))}1`;
  const setMembers = (memberId, checked) => {
    setForm((current) => {
      const participantIds = checked
        ? [...current.participantIds, memberId]
        : current.participantIds.filter((id) => id !== memberId);
      return { ...current, participantIds };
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

  const chooseSplit = (splitType) => {
    const defaults = equalSplit(form.amount, form.participantIds, currency);
    setForm((current) => ({
      ...current,
      splitType,
      custom: splitType === "CUSTOM" ? defaults : current.custom,
      percentages: splitType === "PERCENTAGE"
        ? Object.fromEntries(current.participantIds.map((id) => [id, 100 / current.participantIds.length]))
        : current.percentages,
    }));
    setError("");
  };

  const submit = (event) => {
    event.preventDefault();
    if (!form.title.trim()) { setError("Enter a description for this expense."); return; }
    if (!form.participantIds.length) { setError("Select at least one person to split this expense."); return; }
    if (!trip.members.includes(form.payerId)) { setError("Choose a payer who belongs to this trip."); return; }
    if (!sharesResult.shares) { setError(sharesResult.error); return; }
    onSave({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tripId: trip.id,
      currency,
      title: form.title.trim(),
      category: form.category,
      amount: Number(form.amount),
      payerId: form.payerId,
      person: memberName(form.payerId),
      participantIds: [...form.participantIds],
      splitType: form.splitType,
      shares: sharesResult.shares,
      date: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date()),
      createdAt: new Date().toISOString(),
    });
  };

  return <Modal title="Add a group expense" onClose={onClose} wide>
    <p className="mb-5 text-[11px] text-muted">Split fairly with everyone on your {trip.destination} trip.</p>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
        <label className="block text-[10px] font-semibold">What was it for?
          <input required maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Dinner with friends" className="form-input" />
        </label>
        <label className="block text-[10px] font-semibold">Amount ({currency})
          <input required type="number" min={step} step={step} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder={digits ? "0.00" : "0"} className="form-input" />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[10px] font-semibold">Category
          <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="form-input">{categories.map((category) => <option key={category}>{category}</option>)}</select>
        </label>
        <label className="block text-[10px] font-semibold">Paid by
          <select value={form.payerId} onChange={(event) => setForm({ ...form, payerId: event.target.value })} className="form-input">{trip.members.map((id) => <option key={id} value={id}>{memberName(id)}</option>)}</select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-2 text-[10px] font-semibold">Split between</legend>
        <div className="flex flex-wrap gap-2">{trip.members.map((id) => {
          const checked = form.participantIds.includes(id);
          return <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-[10px] ${checked ? "border-[#c9d9cb] bg-[#eff5ef] text-forest" : "border-line text-[#69736b]"}`}>
            <input type="checkbox" checked={checked} onChange={(event) => setMembers(id, event.target.checked)} className="accent-[#315b49]" />{memberName(id)}
          </label>;
        })}</div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[10px] font-semibold">Split type</legend>
        <div className="grid grid-cols-3 gap-2">{[
          ["EQUAL", "Equal"],
          ["CUSTOM", "Custom amounts"],
          ["PERCENTAGE", "Percentages"],
        ].map(([value, label]) => <button key={value} type="button" aria-pressed={form.splitType === value} onClick={() => chooseSplit(value)} className={`rounded-xl border px-2 py-2 text-[10px] font-semibold ${form.splitType === value ? "border-forest bg-[#edf3ee] text-forest" : "border-line text-[#68716a]"}`}>{label}</button>)}</div>
      </fieldset>
      {form.splitType !== "EQUAL" && form.participantIds.length > 0 && <div className="rounded-xl border border-line p-3">
        <div className="mb-2 grid grid-cols-[1fr_100px] gap-3 text-[9px] font-bold tracking-wide text-muted"><span>TRAVELER</span><span className="text-right">{form.splitType === "CUSTOM" ? `SHARE (${currency})` : "SHARE (%)"}</span></div>
        <div className="space-y-2">{form.participantIds.map((id) => <label key={id} className="grid grid-cols-[1fr_100px] items-center gap-3 text-[10px]">
          <span>{memberName(id)}</span>
          <input required type="number" min="0" step={form.splitType === "CUSTOM" ? step : "0.01"} value={form.splitType === "CUSTOM" ? (form.custom[id] ?? "") : (form.percentages[id] ?? "")} onChange={(event) => {
            const field = form.splitType === "CUSTOM" ? "custom" : "percentages";
            setForm((current) => ({ ...current, [field]: { ...current[field], [id]: event.target.value } }));
            setError("");
          }} className="form-input mt-0 text-right" />
        </label>)}</div>
      </div>}
      {form.amount && form.participantIds.length > 0 && <div className="rounded-xl bg-[#f7f8f6] p-3">
        <div className="flex items-center justify-between text-[10px] font-semibold"><span>Each person's share</span><span>{form.splitType === "PERCENTAGE" ? `${form.participantIds.reduce((sum, id) => sum + (Number(form.percentages[id]) || 0), 0).toFixed(2)}% assigned` : ""}</span></div>
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2">{form.participantIds.map((id) => <div key={id} className="flex justify-between gap-2 text-[10px] text-[#68716a]"><span>{memberName(id)}</span><span className="font-semibold">{sharesResult.shares ? formatMoney(sharesResult.shares[id], currency) : "—"}</span></div>)}</div>
      </div>}
      {error && <p role="alert" className="rounded-lg bg-[#fbf0e5] px-3 py-2 text-[10px] text-[#9b5b4b]">{error}</p>}
      <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2.5 text-[10px] font-semibold text-[#68716a]">Cancel</button><button className="flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2.5 text-[10px] font-semibold text-white"><Plus size={13} /> Save expense</button></div>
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
    <p className="mb-4 text-[11px] text-muted">Add payment details for your travel group. These stay on this device.</p>
    <label className="block text-[10px] font-semibold">Traveler
      <select value={memberId} onChange={(event) => chooseMember(event.target.value)} className="form-input">{trip.members.map((id) => <option key={id} value={id}>{memberName(id)}</option>)}</select>
    </label>
    <form onSubmit={save} className="mt-3 space-y-3">
      <label className="block text-[10px] font-semibold">UPI ID <span className="font-normal text-muted">(optional)</span>
        <input value={form.upiId} onChange={(event) => { setForm({ ...form, upiId: event.target.value }); setSaved(false); }} maxLength={130} placeholder="name@bank" className="form-input" />
      </label>
      <label className="block text-[10px] font-semibold">Phone number <span className="font-normal text-muted">(optional)</span>
        <input type="tel" value={form.phone} onChange={(event) => { setForm({ ...form, phone: event.target.value }); setSaved(false); }} maxLength={20} placeholder="+91 98765 43210" className="form-input" />
      </label>
      <div>
        <p className="text-[10px] font-semibold">Payment QR <span className="font-normal text-muted">(PNG, JPEG or WebP · max 350 KB)</span></p>
        <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[#cbd6cb] p-3">
          {form.qrImage ? <img src={form.qrImage} alt={`${memberName(memberId)} payment QR`} className="h-24 w-24 rounded-lg border border-line object-contain" /> : <div className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg bg-[#f7f8f6] text-muted"><QrCode size={25} /><span className="text-[8px]">No QR added</span></div>}
          <div className="flex flex-1 flex-col items-start gap-2"><label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[10px] font-semibold text-forest"><ImagePlus size={13} /> Upload QR<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => readImage(event.target.files?.[0])} /></label>{form.qrImage && <button type="button" onClick={() => { setForm({ ...form, qrImage: "" }); setSaved(false); }} className="text-[9px] font-semibold text-[#9b5b4b]">Remove QR image</button>}</div>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#fbf0e5] px-3 py-2 text-[10px] text-[#9b5b4b]">{error}</p>}
      {saved && <p role="status" className="rounded-lg bg-[#edf3ee] px-3 py-2 text-[10px] text-forest">Payment details saved for {memberName(memberId)}.</p>}
      <div className="flex justify-end"><button className="rounded-xl bg-forest px-4 py-2.5 text-[10px] font-semibold text-white">Save payment details</button></div>
    </form>
  </Modal>;
}

function PaymentDestination({ profile, memberId, onEdit }) {
  return <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
    {profile?.qrImage ? <img src={profile.qrImage} alt={`${memberName(memberId)} payment QR`} className="h-16 w-16 rounded-lg border border-line bg-white object-contain p-1" /> : <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#d6ddd5] bg-[#fbfcfa] text-muted"><QrCode size={20} /><span className="text-[9px]">No QR</span></div>}
    <div className="min-w-[140px] flex-1 text-[12px]"><p className="font-semibold text-ink">{memberName(memberId)}'s payment details</p>{profile?.upiId && <p className="mt-1 text-[11px] text-muted">UPI <span className="ml-1 font-semibold text-[#59625b]">{profile.upiId}</span></p>}{profile?.phone && <p className="mt-0.5 text-[11px] text-muted">Phone <span className="ml-1 font-semibold text-[#59625b]">{profile.phone}</span></p>}{!profile?.upiId && !profile?.phone && !profile?.qrImage && <p className="mt-1 text-[11px] text-muted">No payment details added yet.</p>}<button onClick={onEdit} className="mt-1.5 text-[11px] font-semibold text-forest">{profile?.upiId || profile?.phone || profile?.qrImage ? "Edit payment details" : "Add payment details"}</button></div>
  </div>;
}

function SettlementCard({ settlement, profile, currency, showInr, actingAs, onMarkPaid, onConfirm, onEditProfile, onPay, payment, busy }) {
  const statusLabel = settlement.status === "confirmed" ? "Payment confirmed" : settlement.status === "paid" ? "Marked paid · awaiting confirmation" : "Pending payment";
  const statusStyle = settlement.status === "confirmed" ? "bg-[#eaf2ec] text-forest" : settlement.status === "paid" ? "bg-[#edf0f7] text-[#626c91]" : "bg-[#fbf0e5] text-[#a66a43]";
  return <article className="rounded-[16px] border border-line bg-white p-5 shadow-soft">
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f6ede4] text-[#a66a43]"><ArrowLeftRight size={17} /></span>
        <div className="min-w-0"><p className="text-[13px] font-semibold text-ink"><span>{memberName(settlement.from)}</span><span className="mx-1.5 font-normal text-muted">pays</span><span>{memberName(settlement.to)}</span></p><p className="mt-1 text-[11px] text-muted">{settlement.status === "paid" ? "Awaiting recipient confirmation" : "Trip settlement"}</p></div>
      </div>
      <div className="shrink-0 text-right"><CurrencyAmount amount={settlement.amount} currency={currency} showInr={showInr} className="text-[16px] font-bold tabular-nums" /><span className={`mt-1.5 inline-flex rounded-full px-2.5 py-1 text-[9px] font-semibold ${statusStyle}`}>{statusLabel}</span></div>
    </div>
    {settlement.status !== "confirmed" && <PaymentDestination profile={profile} memberId={settlement.to} onEdit={onEditProfile} />}
    {settlement.status === "pending" && actingAs === settlement.from && <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
      <button onClick={() => onMarkPaid(settlement)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[11px] font-semibold text-[#59625b] transition hover:bg-canvas"><Check size={13} /> Mark as paid</button>
      <button disabled={busy} onClick={() => onPay(settlement)} className="flex h-9 items-center gap-1.5 rounded-lg bg-forest px-3 text-[11px] font-semibold text-white transition hover:bg-[#264b39] disabled:cursor-wait disabled:opacity-60"><CreditCard size={13} />{busy ? <><LoaderCircle size={12} className="animate-spin" /> Opening checkout…</> : "Pay with Razorpay"}</button>
    </div>}
    {payment && payment.status !== "PAID" && <p role="status" className={`mt-2 text-[9px] ${payment.status === "FAILED" ? "text-[#9b5b4b]" : "text-muted"}`}>Razorpay: {payment.status.toLowerCase()}{payment.statusMessage ? ` · ${payment.statusMessage}` : ""}. You can retry.</p>}
    {settlement.status === "confirmed" && settlement.razorpayPaymentId && <p className="mt-2 text-[9px] text-forest">Verified by Razorpay · {settlement.razorpayPaymentId}</p>}
    {settlement.status === "pending" && actingAs !== settlement.from && <p className="mt-3 text-[9px] text-muted">{memberName(settlement.from)} can mark this payment as paid.</p>}
    {settlement.status === "paid" && actingAs === settlement.to && <button onClick={() => onConfirm(settlement)} className="mt-3 flex items-center gap-1.5 rounded-lg bg-forest px-3 py-2 text-[10px] font-semibold text-white"><Check size={13} /> Confirm received</button>}
    {settlement.status === "paid" && actingAs !== settlement.to && <p className="mt-3 text-[9px] text-muted">Waiting for {memberName(settlement.to)} to confirm receipt.</p>}
  </article>;
}

export default function ExpenseManagement({
  trips,
  expenses,
  setExpenses,
  selectedTripId,
  setSelectedTripId,
  profiles,
  setProfiles,
  settlements,
  setSettlements,
  onNotice,
}) {
  const trip = trips.find((item) => item.id === selectedTripId) || trips[0];
  const currency = trip?.currency || currencyForDestination(trip?.destination);
  const [modal, setModal] = useState("");
  const [inrMode, setInrMode] = useState(false);
  const [actingAs, setActingAs] = useState(() => localStorage.getItem(`tripmate-current-member-${selectedTripId}`) || trips[0]?.members[0] || "AM");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [paymentBusyId, setPaymentBusyId] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const tripExpenses = useMemo(() => expenses.filter((item) => item.tripId === trip?.id), [expenses, trip?.id]);
  const tripSettlements = useMemo(() => settlements.filter((item) => item.tripId === trip?.id), [settlements, trip?.id]);
  const balances = useMemo(() => calculateBalances(tripExpenses, trip?.members || [], tripSettlements), [tripExpenses, trip?.members, tripSettlements]);
  const settlementSuggestions = useMemo(() => optimizeSettlements(balances, tripSettlements, currency), [balances, tripSettlements, currency]);
  const openSettlements = tripSettlements.filter((item) => item.status !== "confirmed");
  const allSettlements = [
    ...openSettlements,
    ...settlementSuggestions.map((item) => ({ ...item, id: `suggested-${trip.id}-${item.key}`, tripId: trip.id, status: "pending", suggested: true })),
  ];
  const totalSpent = tripExpenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const totalOwed = allSettlements.reduce((sum, item) => sum + Number(item.amount), 0);
  const viewerId = trip?.members.includes(actingAs) ? actingAs : trip?.members[0];
  const viewerBalance = balances[viewerId] || 0;
  const plannedShares = tripExpenses.flatMap((expense) => Object.entries(expense.shares || {}).map(([memberId, amount]) => ({ memberId, amount })));
  const totalShares = plannedShares.reduce((sum, item) => sum + Number(item.amount), 0);

  useEffect(() => {
    const openForm = () => setModal("expense");
    document.addEventListener("open-expense-form", openForm);
    return () => document.removeEventListener("open-expense-form", openForm);
  }, []);
  useEffect(() => {
    setActingAs(localStorage.getItem(`tripmate-current-member-${trip?.id}`) || trip?.members[0] || "AM");
  }, [trip?.id]);
  useEffect(() => {
    const token = localStorage.getItem("tripmate-token");
    if (!trip?.id) {
      setPaymentHistory([]);
      setPaymentError("");
      return;
    }
    let active = true;
    setPaymentError("");
    paymentApi(`/api/payments?tripReference=${encodeURIComponent(trip.id)}`, token)
      .then((items) => { if (active) setPaymentHistory(items); })
      .catch((error) => { if (active) setPaymentError(error.message); });
    return () => { active = false; };
  }, [trip?.id]);

  const addExpense = (expense) => {
    setExpenses((items) => [expense, ...items]);
    setModal("");
    onNotice("Expense added. Group shares and balances are updated.");
  };
  const removeExpense = (id) => {
    setExpenses((items) => items.filter((item) => item.id !== id));
    setDeleteTarget(null);
    onNotice("Expense removed and balances recalculated.");
  };
  const recordPaid = (suggestion) => {
    const paidAt = new Date().toISOString();
    if (!suggestion.suggested) {
      const currentSettlement = settlements.find((item) => item.id === suggestion.id);
      if (!currentSettlement || currentSettlement.status !== "pending") {
        onNotice("This payment is no longer pending.");
        return;
      }
      setSettlements((items) => items.map((item) => item.id === suggestion.id && item.status === "pending"
        ? { ...item, currency: item.currency || currency, status: "paid", paidAt }
        : item));
      onNotice(`Payment marked as sent to ${memberName(suggestion.to)}. Waiting for confirmation.`);
      return;
    }
    const settlement = {
      id: `settlement-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tripId: trip.id,
      from: suggestion.from,
      to: suggestion.to,
      amount: suggestion.amount,
      currency,
      status: "paid",
      paidAt,
    };
    setSettlements((items) => [...items, settlement]);
    onNotice(`Payment marked as sent to ${memberName(suggestion.to)}. Waiting for confirmation.`);
  };
  const confirmReceived = (settlement) => {
    if (!settlements.some((item) => item.id === settlement.id && item.status === "paid")) {
      onNotice("This payment is no longer awaiting confirmation.");
      return;
    }
    setSettlements((items) => items.map((item) => item.id === settlement.id
      && item.status === "paid"
      ? { ...item, status: "confirmed", confirmedAt: new Date().toISOString() }
      : item));
    onNotice("Payment received. The group balance is settled.");
  };
  const payWithRazorpay = async (settlement) => {
    const token = localStorage.getItem("tripmate-token");
    setPaymentBusyId(settlement.id);
    setPaymentError("");
    let checkoutOpened = false;
    try {
      const order = await paymentApi("/api/payments/orders", token, {
        method: "POST",
        body: JSON.stringify({
          tripReference: String(trip.id),
          settlementReference: String(settlement.id),
          recipient: String(settlement.to),
          amount: Number(settlement.amount),
          currency,
        }),
      });
      setPaymentHistory((items) => [{
        id: order.paymentId,
        tripReference: String(trip.id),
        settlementReference: String(settlement.id),
        recipient: String(settlement.to),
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
        description: `Trip settlement · ${memberName(settlement.to)}`,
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
            if (verified.status !== "PAID") throw new Error("The payment could not be verified. Your settlement was not marked paid.");
            const confirmed = {
              id: settlement.id,
              tripId: trip.id,
              from: settlement.from,
              to: settlement.to,
              amount: settlement.amount,
              currency,
              status: "confirmed",
              razorpayPaymentId: verified.razorpayPaymentId,
              paidAt: verified.updatedAt,
            };
            setSettlements((items) => {
              const exists = items.some((item) => item.id === settlement.id);
              return exists
                ? items.map((item) => item.id === settlement.id ? { ...item, ...confirmed } : item)
                : [...items, confirmed];
            });
            setPaymentHistory((items) => items.map((item) => item.id === verified.id ? verified : item));
            onNotice("Razorpay payment verified. Settlement marked paid.");
          } catch (error) {
            const message = error instanceof Error ? error.message : "Payment verification failed.";
            setPaymentError(message);
            paymentApi(`/api/payments?tripReference=${encodeURIComponent(trip.id)}`, token)
              .then(setPaymentHistory)
              .catch((historyError) => {
                setPaymentError(`${message} Payment history could not be refreshed: ${historyError.message}`);
              });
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
      checkoutOpened = true;
    } catch (error) {
      setPaymentError(error.message);
      paymentApi(`/api/payments?tripReference=${encodeURIComponent(trip.id)}`, token)
        .then(setPaymentHistory)
        .catch((historyError) => {
          setPaymentError(`${error.message} Payment history could not be refreshed: ${historyError.message}`);
        });
    } finally {
      if (!checkoutOpened) setPaymentBusyId("");
    }
  };
  const updateViewer = (id) => {
    setActingAs(id);
    localStorage.setItem(`tripmate-current-member-${trip.id}`, id);
  };

  if (!trip) return <div className="mx-auto max-w-[900px] px-5 py-12 text-center"><h2 className="font-display text-[22px] font-bold">No trip to track yet</h2><p className="mt-2 text-[11px] text-muted">Create a trip before adding group expenses.</p></div>;

  return <div className="mx-auto max-w-[1180px] px-5 py-8 md:px-8 md:py-10">
    <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
      <div><p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#9ba29a]">THE MONEY SIDE</p><h2 className="font-display text-[28px] font-bold leading-tight tracking-[-0.035em] text-ink sm:text-[32px]">Group expenses</h2><p className="mt-1.5 text-[13px] text-muted">Clear shares, fair splits, no awkward math.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="expense-trip">Trip</label>
        <select id="expense-trip" value={trip.id} onChange={(event) => setSelectedTripId(event.target.value)} className="h-10 max-w-[210px] rounded-xl border border-line bg-white px-3 text-[12px] font-semibold text-[#59625b]">
          {trips.map((item) => <option key={item.id} value={item.id}>{item.destination}</option>)}
        </select>
        <button onClick={() => setModal("payments")} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 text-[12px] font-semibold text-forest"><Wallet size={14} /> Payment details</button>
        <button onClick={() => setModal("expense")} className="flex h-10 items-center gap-1.5 rounded-xl bg-forest px-3.5 text-[12px] font-semibold text-white"><Plus size={15} /> Add expense</button>
      </div>
    </div>

    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dce8dc] bg-[#eff5ef] px-5 py-4">
      <div><p className="text-[13px] font-semibold text-forest">{trip.destination} · {currency}</p><p className="mt-1 text-[11px] text-[#68766b]">Amounts use the destination's local currency. INR conversions are estimates.</p></div>
      {currency !== "INR" && <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-[#536457]"><input type="checkbox" checked={inrMode} onChange={(event) => setInrMode(event.target.checked)} className="accent-[#315b49]" /> Show approx. INR</label>}
    </div>

    <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[
        { label: "TRACKED SPENDING", value: <CurrencyAmount amount={totalSpent} currency={currency} showInr={inrMode} />, note: `${tripExpenses.length} recorded expenses`, icon: ReceiptText, color: "bg-[#f6ede4] text-[#b27d4f]" },
        { label: "TRIP BUDGET", value: <CurrencyAmount amount={trip.budget} currency={currency} showInr={inrMode} />, note: `${formatMoney(Math.max(0, trip.budget - totalSpent), currency)} remaining`, icon: Wallet, color: "bg-[#e9f1eb] text-[#50745a]" },
        { label: "YOUR BALANCE", value: <CurrencyAmount amount={Math.abs(viewerBalance)} currency={currency} showInr={inrMode} />, note: viewerBalance > 0.005 ? "Owed back to you" : viewerBalance < -0.005 ? "Your share to settle" : "You're all settled", icon: ArrowLeftRight, color: "bg-[#e8eff4] text-[#63849a]" },
        { label: "TO SETTLE", value: <CurrencyAmount amount={totalOwed} currency={currency} showInr={inrMode} />, note: `${allSettlements.length} payment${allSettlements.length === 1 ? "" : "s"} open`, icon: CreditCard, color: "bg-[#eeebf5] text-[#796b98]" },
      ].map(({ label, value, note, icon: Icon, color }) => <div key={label} className="flex min-h-[136px] flex-col justify-between rounded-[16px] border border-line bg-white p-5 shadow-soft"><div className="flex items-center justify-between gap-3"><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#9ca39c]">{label}</p><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon size={15} /></span></div><div className="mt-3 font-display text-[22px] font-bold leading-tight tracking-[-0.03em] tabular-nums text-ink">{value}</div><p className="mt-2 text-[11px] text-muted">{note}</p></div>)}
    </div>

    <div className="mb-7 grid gap-6 lg:grid-cols-[1fr_310px]">
      <section>
        <SectionHeading eyebrow="THE GROUP MATH" title="Who owes whom" />
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[15px] border border-line bg-white p-5">
          <div><p className="text-[13px] font-semibold text-ink">Viewing as</p><p className="mt-1 text-[11px] text-muted">Switch members to try payer and recipient actions.</p></div>
          <select aria-label="Viewing as member" value={viewerId} onChange={(event) => updateViewer(event.target.value)} className="h-10 max-w-[220px] rounded-lg border border-line bg-[#fbfcfa] px-3 text-[12px] font-semibold text-[#59625b]">
            {trip.members.map((id) => <option key={id} value={id}>{memberName(id)}</option>)}
          </select>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">{trip.members.map((id) => {
          const balance = balances[id] || 0;
          const status = balance > 0.005 ? "gets back" : balance < -0.005 ? "owes" : "settled";
          return <div key={id} className="flex min-h-[84px] items-center justify-between gap-3 rounded-xl border border-line bg-white p-4">
            <div className="min-w-0"><p className="truncate text-[12px] font-semibold text-ink">{memberName(id)}{id === viewerId && <span className="ml-1.5 text-[10px] font-medium text-forest">(you)</span>}</p><p className="mt-1 text-[11px] text-muted">{status}</p></div>
            <CurrencyAmount amount={Math.abs(balance)} currency={currency} showInr={inrMode} className={`shrink-0 text-right text-[13px] font-bold tabular-nums ${balance < -0.005 ? "text-[#a66a43]" : balance > 0.005 ? "text-forest" : "text-muted"}`} />
          </div>;
        })}</div>
        <p className="mt-3 text-[9px] text-muted">Balances include expense splits and subtract only recipient-confirmed settlements.</p>
      </section>
      <aside className="rounded-[17px] border border-line bg-white p-5">
        <p className="text-[12px] font-semibold text-ink">Budget check</p>
        <div className="mt-4 flex items-end justify-between gap-3"><span className="font-display text-[24px] font-bold tabular-nums text-ink">{trip.budget > 0 ? Math.round(totalSpent / trip.budget * 100) : 0}%</span><span className="text-right text-[11px] text-muted"><CurrencyAmount amount={totalSpent} currency={currency} showInr={inrMode} /> of {formatMoney(trip.budget, currency)}</span></div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#edf1ed]"><span className={`block h-full rounded-full ${totalSpent > trip.budget ? "bg-[#cf805e]" : "bg-[#6d9776]"}`} style={{ width: `${trip.budget > 0 ? Math.min(100, totalSpent / trip.budget * 100) : 0}%` }} /></div>
        {totalSpent > trip.budget && <p className="mt-2 flex items-center gap-1 text-[9px] font-semibold text-[#a66a43]"><CircleAlert size={12} /> Over budget by {formatMoney(totalSpent - trip.budget, currency)}</p>}
        <div className="mt-4 border-t border-line pt-3"><p className="text-[9px] text-muted">Split shares accounted</p><p className="mt-1 text-[11px] font-bold">{formatMoney(totalShares, currency)}</p></div>
      </aside>
    </div>

    <section className="mb-7">
      <SectionHeading eyebrow="CLOSE THE LOOP" title="Payments & settlements" action="Payment details" onAction={() => setModal("payments")} />
      {paymentError && <p role="alert" className="mb-3 rounded-lg bg-[#fbf0e5] px-3 py-2 text-[10px] text-[#9b5b4b]">{paymentError}</p>}
      {allSettlements.length ? <div className="grid gap-3 xl:grid-cols-2">{allSettlements.map((settlement) => <SettlementCard key={settlement.id} settlement={settlement} profile={profiles[settlement.to]} currency={currency} showInr={inrMode} actingAs={viewerId} onMarkPaid={recordPaid} onConfirm={confirmReceived} onEditProfile={() => setModal("payments")} onPay={payWithRazorpay} busy={paymentBusyId === settlement.id} payment={paymentHistory.find((item) => item.settlementReference === String(settlement.id))} />)}</div>
        : <div className="rounded-[15px] border border-dashed border-[#cbd6cb] bg-white p-6 text-center"><CheckCircle2 size={22} className="mx-auto text-forest" /><p className="mt-2 text-[11px] font-semibold">Everyone is settled up</p><p className="mt-1 text-[9px] text-muted">Add expenses with group splits and we'll show who owes whom.</p></div>}
      {tripSettlements.some((item) => item.status === "confirmed") && <details className="mt-3 rounded-xl border border-line bg-white p-3"><summary className="cursor-pointer text-[10px] font-semibold text-forest">View confirmed payments ({tripSettlements.filter((item) => item.status === "confirmed").length})</summary><div className="mt-3 grid gap-2 sm:grid-cols-2">{tripSettlements.filter((item) => item.status === "confirmed").map((item) => <SettlementCard key={item.id} settlement={item} profile={profiles[item.to]} currency={currency} showInr={inrMode} actingAs={viewerId} onMarkPaid={recordPaid} onConfirm={confirmReceived} onEditProfile={() => setModal("payments")} onPay={payWithRazorpay} payment={paymentHistory.find((payment) => payment.settlementReference === String(item.id))} />)}</div></details>}
      <p className="mt-3 text-[11px] leading-5 text-muted">Razorpay settlements are verified with the gateway signature. Manual confirmation remains available for offline payments.</p>
    </section>

    <section>
      <SectionHeading eyebrow="EVERY DOLLAR, ACCOUNTED FOR" title="Expense history" action="Add expense" onAction={() => setModal("expense")} />
      <div className="overflow-hidden rounded-[17px] border border-line bg-white">
        <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(130px,.7fr)_minmax(140px,1fr)_auto] gap-4 border-b border-line px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted sm:grid"><span>Expense</span><span>Paid by</span><span>Shares</span><span className="text-right">Amount</span></div>
        {tripExpenses.map((expense) => {
          const Icon = expense.category === "Food & drink" ? Utensils : expense.category === "Stay" ? BedDouble : expense.category === "Transport" ? ArrowLeftRight : ReceiptText;
          return <article key={expense.id} className="grid gap-3 border-b border-line p-4 last:border-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(130px,.7fr)_minmax(140px,1fr)_auto] sm:items-center sm:gap-4 sm:px-5 sm:py-4">
            <div className="flex min-w-0 items-center gap-3"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${categoryColors[expense.category] || categoryColors.Other}`}><Icon size={16} /></span><div className="min-w-0"><p className="truncate text-[13px] font-semibold text-ink">{expense.title}</p><p className="mt-1 text-[11px] text-muted">{expense.category} · {expense.date} · {expense.splitType === "PERCENTAGE" ? "Percentage split" : expense.splitType === "CUSTOM" ? "Custom split" : "Equal split"}</p><p className="mt-1 text-[11px] text-[#68716a] sm:hidden">Paid by {memberName(expense.payerId)}</p></div></div>
            <p className="hidden text-[12px] font-medium text-[#59625b] sm:block">{memberName(expense.payerId)}</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:block sm:space-y-1.5">{Object.entries(expense.shares || {}).map(([id, amount]) => <p key={id} className="flex justify-between gap-2 text-[11px] text-muted"><span>{memberName(id)}</span><span className="font-semibold tabular-nums text-[#59625b]">{formatMoney(amount, currency)}</span></p>)}</div>
            <div className="flex items-center justify-between gap-3 sm:justify-end"><CurrencyAmount amount={expense.amount} currency={currency} showInr={inrMode} className="text-[13px] font-bold tabular-nums sm:text-right" /><button onClick={() => setDeleteTarget(expense)} aria-label={`Delete ${expense.title}`} className="rounded-lg p-2 text-muted hover:bg-[#fbf0e5] hover:text-[#9b5b4b]"><Trash2 size={14} /></button></div>
          </article>;
        })}
        {!tripExpenses.length && <div className="p-9 text-center"><ReceiptText size={23} className="mx-auto text-muted" /><p className="mt-2 text-[11px] font-semibold">No expenses for this trip yet</p><p className="mt-1 text-[9px] text-muted">Add the first one and choose how the group should split it.</p><button onClick={() => setModal("expense")} className="mt-3 rounded-lg bg-forest px-3 py-2 text-[10px] font-semibold text-white">Add an expense</button></div>}
      </div>
    </section>

    {modal === "expense" && <ExpenseForm trip={trip} currency={currency} initialForm={emptyExpenseForm(trip)} onSave={addExpense} onClose={() => setModal("")} />}
    {modal === "payments" && <PaymentProfileModal trip={trip} profiles={profiles} setProfiles={setProfiles} onClose={() => setModal("")} />}
    {deleteTarget && <Modal title="Remove expense?" onClose={() => setDeleteTarget(null)}><p className="text-[11px] leading-5 text-muted">Remove “{deleteTarget.title}” from {trip.destination}? Group balances will be recalculated.</p><div className="mt-5 flex justify-end gap-2"><button onClick={() => setDeleteTarget(null)} className="rounded-xl border border-line px-4 py-2.5 text-[10px] font-semibold">Keep expense</button><button onClick={() => removeExpense(deleteTarget.id)} className="rounded-xl bg-[#9b5b4b] px-4 py-2.5 text-[10px] font-semibold text-white">Remove</button></div></Modal>}
  </div>;
}
