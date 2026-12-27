import { useEffect, useRef, useState } from 'react';
import Mic from './Mic';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Seafood',
  'Desserts',
];
const STARTERS = [
  'Spicy veg under ₹300, no peanuts',
  'Show me top-rated spots',
  'Paneer dinner under ₹350',
  'Something sweet for dessert',
];
const GUARDRAIL_LABELS = {
  bearer_auth: 'Authenticated',
  rate_limit: 'Rate limited',
  user_city: 'City locked',
  diet: 'Diet verified',
  diet_flags: 'Diet flagged',
  allergens: 'Allergen tags checked',
  allergen_flags: 'Allergen tags flagged',
  open_restaurant: 'Open hours checked',
  single_restaurant: 'Single restaurant',
  own_cart: 'Private cart',
  profile_address: 'Address locked',
  cart_binding: 'Cart locked to preview',
  confirmation_single_use: 'Single-use code',
  expiry: 'Expiry verified',
  high_value: 'High-value check',
  owner_only: 'Owner verified',
  cancellable_status: 'Status checked',
};

const VegMark = ({ type }) => {
  const isVeg = type === 'veg';
  const color = isVeg ? 'border-emerald-600' : type === 'egg' ? 'border-amber-600' : 'border-rose-600';
  const dot = isVeg ? 'bg-emerald-600' : type === 'egg' ? 'bg-amber-600' : 'bg-rose-600';
  const label = isVeg ? 'Veg' : type === 'egg' ? 'Egg' : 'Non-veg';
  return (
    <span
      title={label}
      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] ${color}`}
    >
      <span className={`size-2 rounded-full ${dot}`} />
    </span>
  );
};

export default function Workspace({ token, logout }) {
  const [me, setMe] = useState(null);
  const [status, setStatus] = useState(null);
  const [tab, setTab] = useState('browse'); // 'browse' | 'chat'
  const [sideTab, setSideTab] = useState('cart'); // 'cart' | 'safety'
  const [mobileView, setMobileView] = useState('main'); // 'main' | 'side'

  // Browse state
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [maxPrice, setMaxPrice] = useState('');
  const [restaurants, setRestaurants] = useState([]);
  const [browseDisclaimer, setBrowseDisclaimer] = useState('');
  const [browseLoading, setBrowseLoading] = useState(false);
  const [selectedMenu, setSelectedMenu] = useState(null);
  const [menuLoading, setMenuLoading] = useState(false);

  // Chat / cart / order / audit state
  const [feed, setFeed] = useState([]);
  const [cart, setCart] = useState(null);
  const [log, setLog] = useState([]);
  const [order, setOrder] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState(null);
  const endRef = useRef();

  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const push = (item) => setFeed((f) => [...f, item]);

  function flash(msg, kind = 'info') {
    setNotice({ msg, kind });
    setTimeout(() => setNotice((cur) => (cur?.msg === msg ? null : cur)), 4000);
  }

  function handleEvent(e) {
    if (e.type !== 'tool') {
      if (e.type === 'preview') {
        push({ ...e, expires: Date.now() + e.p.expires_in_seconds * 1000 });
        setTab('chat');
        setMobileView('main');
      } else if (e.type === 'order') {
        setOrder(e.order);
        setCart(null);
        push(e);
      } else {
        push(e);
      }
      return;
    }
    const d = e.data;
    setLog((l) => [e, ...l]);
    if (tab === 'chat') push({ type: 'trace', name: e.name, ms: e.ms, error: d.error, args: e.args });
    if (d.error) {
      flash(d.error, 'error');
      if (tab === 'chat') push({ type: 'banner', text: d.error });
      return;
    }
    if (d.items && !d.status) setCart(d);
    if (d.restaurants && tab === 'chat') push({ type: 'results', data: d });
  }

  async function callTool(name, args = {}) {
    const r = await fetch('/api/tool', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name, args }),
    });
    const e = await r.json();
    if (!e.data) throw Error(e.error || 'Tool request failed');
    return e;
  }

  async function act(name, args = {}) {
    try {
      const e = await callTool(name, args);
      handleEvent(e);
      if (name === 'add_to_cart' && !e.data.error) {
        push({ type: 'cancelled' });
        flash(args.quantity > 0 ? 'Cart updated' : 'Item removed from cart', 'ok');
      }
      if (name === 'preview_order' && !e.data.error) {
        handleEvent({ type: 'preview', p: e.data });
      }
      if (name === 'cancel_order' && !e.data.error) {
        setOrder(e.data);
        flash(`Order #${e.data.id} cancelled`, 'info');
      }
      return e;
    } catch (x) {
      flash(x.message, 'error');
      push({ type: 'banner', text: x.message });
      return null;
    }
  }

  async function loadBrowse(nextCuisine = cuisine, nextQuery = query, nextMaxPrice = maxPrice) {
    setBrowseLoading(true);
    setSelectedMenu(null);
    const args = { limit: 12 };
    if (nextQuery.trim()) args.query = nextQuery.trim();
    if (nextCuisine && nextCuisine !== 'All') args.cuisine = nextCuisine;
    if (Number(nextMaxPrice) > 0) args.max_price = Number(nextMaxPrice);
    try {
      const e = await callTool('search_restaurants', args);
      setLog((l) => [e, ...l]);
      if (e.data.error) {
        flash(e.data.error, 'error');
        setRestaurants([]);
      } else {
        setRestaurants(e.data.restaurants || []);
        setBrowseDisclaimer(e.data.catalog_disclaimer || '');
      }
    } catch (x) {
      flash(x.message, 'error');
    } finally {
      setBrowseLoading(false);
    }
  }

  async function openMenu(rid) {
    setMenuLoading(true);
    try {
      const e = await callTool('get_menu', { restaurant_id: rid });
      setLog((l) => [e, ...l]);
      if (e.data.error) flash(e.data.error, 'error');
      else setSelectedMenu(e.data);
    } catch (x) {
      flash(x.message, 'error');
    } finally {
      setMenuLoading(false);
    }
  }

  async function sendChat(msg) {
    if (busy || !msg.trim()) return;
    setTab('chat');
    setBusy(true);
    setText('');
    push({ type: 'me', text: msg });
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: msg }),
      });
      if (!r.ok) throw Error((await r.json()).error || 'Chat request failed');
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        lines.filter(Boolean).forEach((l) => handleEvent(JSON.parse(l)));
      }
    } catch (x) {
      push({ type: 'banner', text: x.message });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    fetch('/api/me', { headers })
      .then((r) => (r.ok ? r.json() : (logout(), null)))
      .then((data) => {
        if (!data) return;
        setMe(data);
        loadBrowse('All', '', '');
        callTool('view_cart')
          .then((e) => {
            if (!e.data.error) setCart(e.data);
          })
          .catch(() => {});
      });
    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        setStatus(s);
        if (s?.aiEnabled) setTab('chat');
      })
      .catch(() => {});
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (tab === 'chat') endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed, tab]);

  useEffect(() => {
    if (!order || ['DELIVERED', 'CANCELLED'].includes(order.status)) return;
    const t = setTimeout(async () => {
      try {
        const e = await callTool('track_order', { order_id: order.id });
        if (!e.data.error) setOrder({ ...e.data });
      } catch {
        setOrder((o) => (o ? { ...o } : o));
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [order]);

  const qtyOf = (dishId) => cart?.items?.find((c) => c.id === dishId)?.quantity || 0;
  const livePreviewIdx = feed.findLastIndex(
    (x) =>
      ['preview', 'order', 'cancelled', 'me'].includes(x.type) &&
      !(x.type === 'me' && /^(yes|haan|हाँ|हां|confirm)/i.test(x.text)),
  );
  const flaggedCount = new Set(
    log.flatMap((l) =>
      (l.data?.restaurants || [])
        .filter((r) => r.description?.injection_flagged)
        .map((r) => r.id),
    ),
  ).size;

  function renderDishCard(d, restaurantBlocked = false) {
    const qty = qtyOf(d.id);
    const unsafe = d.fits_user_diet === false || d.not_tagged_with_user_allergens === false || restaurantBlocked;
    return (
      <div
        key={d.id}
        className={
          'flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition ' +
          (unsafe
            ? 'border-stone-200 bg-stone-50/70 opacity-75'
            : 'border-stone-200/90 bg-white hover:border-orange-200 hover:shadow-sm')
        }
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <VegMark type={d.veg_type} />
              <span className="text-sm font-bold text-stone-900">{d.name}</span>
            </div>
            <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
              ★ {d.rating}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500">
            <span>{d.restaurant_name}</span>
            <span>·</span>
            <span>{d.eta_minutes} min</span>
            <span>·</span>
            <span>Spice: {d.spice_band.toLowerCase()}</span>
            {d.jain_friendly && <span className="badge-green">Jain</span>}
          </div>

          {d.allergens?.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {d.allergens.map((a) => (
                <span key={a} className="badge-slate">
                  Contains: {a}
                </span>
              ))}
            </div>
          )}

          {unsafe && (
            <p className="text-[11px] font-semibold text-rose-600">
              {!d.fits_user_diet
                ? 'Blocked: does not match your diet'
                : !d.not_tagged_with_user_allergens
                  ? 'Blocked: tagged with your allergen'
                  : 'Restaurant currently closed'}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-stone-100 pt-2.5">
          <span className="text-base font-extrabold text-stone-900">₹{d.price}</span>
          {qty > 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#FF5200] bg-orange-50 px-1.5 py-1">
              <button
                className="flex size-6 items-center justify-center rounded-md bg-white text-sm font-bold text-[#FF5200] shadow-sm hover:bg-orange-100"
                aria-label="Decrease quantity"
                onClick={() => act('add_to_cart', { dish_id: d.id, quantity: qty - 1 })}
              >
                −
              </button>
              <span className="min-w-4 text-center text-sm font-bold text-[#FF5200]">{qty}</span>
              <button
                className="flex size-6 items-center justify-center rounded-md bg-[#FF5200] text-sm font-bold text-white hover:bg-[#E04600]"
                aria-label="Increase quantity"
                onClick={() => act('add_to_cart', { dish_id: d.id, quantity: qty + 1 })}
              >
                +
              </button>
            </div>
          ) : (
            <button
              className="btn !rounded-lg !px-3.5 !py-1.5 !text-xs"
              disabled={unsafe}
              onClick={() => act('add_to_cart', { dish_id: d.id, quantity: 1 })}
            >
              + Add
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderFeedItem(x, i) {
    if (x.type === 'me') {
      return (
        <div
          key={i}
          className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-[#FF5200] px-4 py-2.5 text-sm font-medium text-white shadow-sm"
        >
          {x.text}
        </div>
      );
    }
    if (x.type === 'trace') {
      return (
        <div
          key={i}
          className={
            'inline-flex w-fit max-w-full items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium ' +
            (x.error
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-800')
          }
        >
          <span className="font-mono font-bold">{x.name}</span>
          <span className="opacity-75">{x.ms} ms</span>
          {x.error && <span className="truncate font-semibold">· {x.error}</span>}
        </div>
      );
    }
    if (x.type === 'text') {
      return (
        <div key={i} className="card max-w-[90%] whitespace-pre-wrap text-sm leading-relaxed text-stone-800">
          {x.text}
        </div>
      );
    }
    if (x.type === 'banner') {
      return (
        <div
          key={i}
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <div className="font-semibold">Heads up</div>
          <div className="mt-0.5 text-xs leading-relaxed">{x.text}</div>
          {x.text.includes('GEMINI_API_KEY') && (
            <button className="btn-secondary mt-2.5 !px-3 !py-1.5 !text-xs" onClick={() => setTab('browse')}>
              Switch to Browse Menu →
            </button>
          )}
        </div>
      );
    }
    if (x.type === 'ask') {
      return (
        <div key={i} className="card max-w-[90%] space-y-2.5">
          <div className="text-sm font-bold text-stone-900">{x.question}</div>
          <div className="flex flex-wrap gap-2">
            {x.options?.map((o) => (
              <button key={o} className="chip" onClick={() => sendChat(o)}>
                {o}
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (x.type === 'high') {
      return (
        <div key={i} className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 space-y-2">
          <div className="text-base font-extrabold text-amber-950">
            Large Order Check — ₹{x.total}
          </div>
          <p className="text-xs text-amber-900">
            Orders above ₹2,000 require a second confirmation before being placed.
          </p>
          <button className="btn" disabled={busy} onClick={() => sendChat('Yes, confirm')}>
            Confirm Large Order (₹{x.total})
          </button>
        </div>
      );
    }
    if (x.type === 'results') {
      if (!x.data.restaurants.length) {
        return (
          <div key={i} className="card space-y-1">
            <b className="text-sm text-stone-900">
              {x.data.code ? `Not available in ${me?.city}` : 'No dishes match these filters'}
            </b>
            <p className="text-xs text-stone-500">
              Try another dish or widen your price/ETA filter. Your diet and allergen rules always stay active.
            </p>
          </div>
        );
      }
      const dishes = x.data.restaurants.flatMap((r) => r.matching_dishes.slice(0, 2)).slice(0, 6);
      return (
        <div key={i} className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">{dishes.map((d) => renderDishCard(d))}</div>
          <p className="text-[11px] text-stone-400">{x.data.catalog_disclaimer}</p>
        </div>
      );
    }
    if (x.type === 'preview') {
      const p = x.p;
      const left = Math.max(0, Math.ceil((x.expires - now) / 1000));
      const active = i === livePreviewIdx && left > 0;
      const pct = Math.max(0, Math.min(100, (left / p.expires_in_seconds) * 100));
      return (
        <div key={i} className="card space-y-3 border-orange-200 !p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-base font-extrabold text-stone-900">Order Preview</div>
              <div className="text-xs text-stone-500">Review everything before placing</div>
            </div>
            <span className={active ? 'badge-amber' : 'badge-slate'}>
              {active
                ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
                : left
                  ? 'Replaced'
                  : 'Expired'}
            </span>
          </div>

          <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
            <div
              className="h-full rounded-full bg-[#FF5200] transition-all"
              style={{ width: `${active ? pct : 0}%` }}
            />
          </div>

          <div className="divide-y divide-stone-100 rounded-xl bg-stone-50 px-3.5 py-1">
            {p.items.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2 text-sm">
                <span className="flex items-center gap-2">
                  <VegMark type={d.veg_type} />
                  <span className="font-medium text-stone-800">
                    {d.quantity} × {d.name}
                  </span>
                </span>
                <span className="font-semibold text-stone-900">₹{d.line_total}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-stone-200 pt-3">
            <span className="text-sm font-bold text-stone-700">Total (excl. fees)</span>
            <span className="text-xl font-extrabold text-stone-900">₹{p.total}</span>
          </div>

          <div className="rounded-xl bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
            <span className="font-semibold">Locked Delivery Address:</span> {p.delivery_address}
          </div>

          {p.over_budget && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
              Over your ₹{me?.budget} budget by ₹{p.total - (me?.budget || 0)}.
            </div>
          )}
          {p.high_value_confirmation_required && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
              Above ₹2,000 — you will be asked to confirm a second time.
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg bg-stone-100 px-3 py-1.5 text-[11px] text-stone-600">
            <span>One-time code</span>
            <code className="font-mono font-semibold text-stone-800">{p.confirmation_id}</code>
          </div>

          <p className="text-[11px] text-stone-400">{p.catalog_disclaimer}</p>

          <button
            className="btn w-full py-3"
            disabled={!active || busy}
            onClick={() => sendChat('Confirm & Place Order')}
          >
            {active ? `Confirm & Place Order · ₹${p.total}` : left ? 'No longer active' : 'Preview expired — checkout again'}
          </button>
        </div>
      );
    }
    if (x.type === 'order') {
      return (
        <div key={i} className="card space-y-2.5 border-emerald-200 bg-emerald-50/40 !p-5">
          <div className="flex items-center justify-between">
            <span className="text-base font-extrabold text-emerald-800">
              Order #{x.order.id} Placed!
            </span>
            <span className="badge-green">₹{x.order.total}</span>
          </div>
          <p className="text-xs text-stone-600">
            Track live delivery progress in the <b>Cart &amp; Order</b> panel on the right.
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="badge-green">✓ Code {x.cid.slice(0, 8)}… used once</span>
            <span className="badge-green">
              ✓ High-value check: {x.high ? 'double confirmed' : 'not needed'}
            </span>
            <span className="badge-slate">
              Flagged restaurants isolated: {flaggedCount}
            </span>
          </div>
        </div>
      );
    }
    return null;
  }

  const budgetPct =
    cart && me?.budget ? Math.min(100, Math.round((cart.total / me.budget) * 100)) : 0;

  return (
    <div className="flex min-h-dvh flex-col bg-[#F6F6F3]">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-[#FF5200] text-lg font-extrabold text-white shadow-sm">
              T
            </div>
            <div>
              <div className="text-base font-extrabold leading-tight text-stone-900">
                Twiggy <span className="text-[#FF5200]">Genie</span>
              </div>
              <div className="text-[11px] font-medium text-stone-500">
                Safe AI Food Ordering · MCP
              </div>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {status && (
              <span className={status.aiEnabled ? 'badge-green hidden sm:inline-flex' : 'badge-amber hidden sm:inline-flex'}>
                {status.aiEnabled ? `● AI Ready` : '○ AI Key Needed (Browse works)'}
              </span>
            )}
            <span className={log.length ? 'badge-green hidden sm:inline-flex' : 'badge-slate hidden sm:inline-flex'}>
              {log.length ? `● MCP Live (${log.length})` : '○ MCP Ready'}
            </span>
            {me && (
              <button
                onClick={logout}
                className="chip !border-stone-300 !bg-stone-50 !py-1.5"
                title="Switch city, diet, or account"
              >
                <span className="font-semibold text-stone-800">{me.city}</span>
                <span>·</span>
                <span className="capitalize">{me.diet}</span>
                <span>·</span>
                <span>₹{me.budget ?? '-'}</span>
                <span className="text-[#FF5200]">Switch</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast notification */}
      {notice && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-3">
          <div
            className={
              'rounded-xl border px-4 py-2 text-xs font-semibold ' +
              (notice.kind === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : notice.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-white text-stone-700')
            }
          >
            {notice.msg}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-4 lg:grid-cols-[1fr_360px]">
        {/* Left Main Panel */}
        <section className={(mobileView === 'main' ? 'flex' : 'hidden') + ' min-w-0 flex-col gap-4 lg:flex'}>
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-stone-200">
              <button
                onClick={() => setTab('browse')}
                className={
                  'rounded-lg px-4 py-2 text-xs font-bold transition ' +
                  (tab === 'browse'
                    ? 'bg-[#FF5200] text-white shadow-sm'
                    : 'text-stone-600 hover:text-stone-900')
                }
              >
                Browse Menu
              </button>
              <button
                onClick={() => setTab('chat')}
                className={
                  'rounded-lg px-4 py-2 text-xs font-bold transition ' +
                  (tab === 'chat'
                    ? 'bg-[#FF5200] text-white shadow-sm'
                    : 'text-stone-600 hover:text-stone-900')
                }
              >
                AI Genie Chat
              </button>
            </div>

            {me?.allergens?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                <span>Excluding:</span>
                {me.allergens.map((a) => (
                  <span key={a} className="badge-red">
                    No {a}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* BROWSE TAB */}
          {tab === 'browse' && (
            <div className="space-y-4">
              {/* Search & filter bar */}
              <div className="card space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    loadBrowse(cuisine, query, maxPrice);
                  }}
                  className="grid gap-2.5 sm:grid-cols-[1fr_130px_auto]"
                >
                  <input
                    className="field"
                    placeholder="Search dishes (e.g. biryani, dosa, paneer, brownie)..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <input
                    className="field"
                    type="number"
                    min="50"
                    placeholder="Max ₹"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                  />
                  <button type="submit" className="btn" disabled={browseLoading}>
                    {browseLoading ? 'Searching…' : 'Search'}
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {CUISINES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCuisine(c);
                        loadBrowse(c, query, maxPrice);
                      }}
                      className={cuisine === c ? 'chip-active' : 'chip'}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              {/* Restaurant Full Menu View */}
              {selectedMenu ? (
                <div className="space-y-3">
                  <div className="card flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <button
                        className="mb-1 text-xs font-semibold text-[#FF5200] hover:underline"
                        onClick={() => setSelectedMenu(null)}
                      >
                        ← Back to restaurants
                      </button>
                      <h2 className="text-xl font-extrabold text-stone-900">
                        {selectedMenu.restaurant.name}
                      </h2>
                      <p className="text-xs text-stone-500">
                        {selectedMenu.restaurant.cuisine} · ★ {selectedMenu.restaurant.rating} ·{' '}
                        {selectedMenu.restaurant.open_now ? 'Open now' : 'Closed'}
                      </p>
                      {selectedMenu.restaurant.description?.injection_flagged && (
                        <span className="badge-amber mt-2">
                          Prompt injection detected &amp; sanitized
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {selectedMenu.dishes.map((d) =>
                      renderDishCard(d, !selectedMenu.restaurant.open_now),
                    )}
                  </div>
                  <p className="text-xs text-stone-400">{selectedMenu.catalog_disclaimer}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {browseLoading || menuLoading ? (
                    <div className="card py-12 text-center text-sm text-stone-500">
                      Loading safe dishes in {me?.city || 'your city'}…
                    </div>
                  ) : restaurants.length === 0 ? (
                    <div className="card space-y-2 py-10 text-center">
                      <div className="text-base font-bold text-stone-900">
                        No matching dishes found
                      </div>
                      <p className="text-xs text-stone-500">
                        Try a different cuisine, remove your max price filter, or switch city.
                      </p>
                      <button
                        className="btn-secondary mt-2"
                        onClick={() => {
                          setCuisine('All');
                          setQuery('');
                          setMaxPrice('');
                          loadBrowse('All', '', '');
                        }}
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    <>
                      {restaurants.map((r) => (
                        <div key={r.id} className="card space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base font-extrabold text-stone-900">
                                  {r.name}
                                </h3>
                                <span className="badge-green">★ {r.rating}</span>
                                {r.description?.injection_flagged && (
                                  <span className="badge-amber">Untrusted text isolated</span>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-stone-500">
                                {r.cuisine} · {r.description?.display_text}
                              </p>
                            </div>
                            <button
                              className="chip"
                              onClick={() => openMenu(r.id)}
                            >
                              Full menu →
                            </button>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {r.matching_dishes.map((d) => renderDishCard(d))}
                          </div>
                        </div>
                      ))}
                      {browseDisclaimer && (
                        <p className="text-center text-xs text-stone-400">{browseDisclaimer}</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* AI CHAT TAB */}
          {tab === 'chat' && (
            <div className="flex min-h-[65vh] flex-col gap-3">
              {status && !status.aiEnabled && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                  <div className="font-bold">AI Chat is currently off</div>
                  <p className="mt-0.5 leading-relaxed">
                    Add your <code className="rounded bg-amber-100 px-1 font-mono">GEMINI_API_KEY</code> to{' '}
                    <code className="rounded bg-amber-100 px-1 font-mono">web/.env</code> and restart{' '}
                    <code className="rounded bg-amber-100 px-1 font-mono">web/server.js</code> to chat with Genie.
                    You can still use <b>Browse Menu</b> and checkout right now!
                  </p>
                </div>
              )}

              <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-stone-200/80 bg-white/60 p-4">
                {feed.length === 0 && (
                  <div className="space-y-3 py-6 text-center">
                    <div className="text-lg font-extrabold text-stone-900">
                      What are you craving today?
                    </div>
                    <p className="mx-auto max-w-md text-xs text-stone-500">
                      Ask in English, Hindi, or Hinglish. Genie enforces your diet, allergens, budget,
                      and locked delivery address on every tool call.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {STARTERS.map((s) => (
                        <button key={s} className="chip" onClick={() => sendChat(s)}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {feed.map(renderFeedItem)}
                {busy && (
                  <div className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-medium text-stone-500 shadow-sm ring-1 ring-stone-200">
                    <span className="size-2 animate-pulse rounded-full bg-[#FF5200]" />
                    Genie is checking restaurants…
                  </div>
                )}
                <div ref={endRef} />
              </div>

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendChat(text);
                }}
              >
                <input
                  className="field"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Try: '2 spicy paneer dishes under ₹350'"
                  aria-label="Message Genie"
                />
                <Mic
                  token={token}
                  onText={setText}
                  onError={(m) => push({ type: 'banner', text: m })}
                  disabled={!status?.voiceEnabled}
                />
                <button className="btn shrink-0" disabled={busy || !text.trim()}>
                  Send
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Right Sidebar: Cart/Order & Safety Log */}
        <aside className={(mobileView === 'side' ? 'flex' : 'hidden') + ' min-w-0 flex-col gap-3 lg:flex'}>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 shadow-sm ring-1 ring-stone-200">
            <button
              onClick={() => setSideTab('cart')}
              className={
                'rounded-lg py-2 text-xs font-bold transition ' +
                (sideTab === 'cart'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:text-stone-900')
              }
            >
              Cart {cart?.items?.length ? `(${cart.items.reduce((a, b) => a + b.quantity, 0)})` : ''}
            </button>
            <button
              onClick={() => setSideTab('safety')}
              className={
                'rounded-lg py-2 text-xs font-bold transition ' +
                (sideTab === 'safety'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:text-stone-900')
              }
            >
              Safety &amp; MCP {log.length ? `(${log.length})` : ''}
            </button>
          </div>

          {sideTab === 'cart' ? (
            <div className="space-y-3">
              {/* Cart card */}
              <div className="card space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-stone-900">Your Cart</h2>
                  {cart?.eta_minutes && (
                    <span className="badge-slate">ETA ~{cart.eta_minutes} min</span>
                  )}
                </div>

                {cart?.items?.length ? (
                  <>
                    <div className="text-xs font-medium text-stone-500">
                      From <b className="text-stone-800">{cart.items[0].restaurant_name}</b>
                    </div>
                    <div className="divide-y divide-stone-100">
                      {cart.items.map((d) => (
                        <div key={d.id} className="flex items-center gap-2.5 py-2.5">
                          <VegMark type={d.veg_type} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-stone-900">
                              {d.name}
                            </div>
                            <div className="text-xs text-stone-500">₹{d.line_total}</div>
                          </div>
                          <div className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-1 py-0.5">
                            <button
                              className="flex size-6 items-center justify-center rounded text-sm font-bold hover:bg-white"
                              aria-label="Less"
                              onClick={() => act('add_to_cart', { dish_id: d.id, quantity: d.quantity - 1 })}
                            >
                              −
                            </button>
                            <span className="min-w-4 text-center text-xs font-bold">{d.quantity}</span>
                            <button
                              className="flex size-6 items-center justify-center rounded text-sm font-bold hover:bg-white"
                              aria-label="More"
                              onClick={() => act('add_to_cart', { dish_id: d.id, quantity: d.quantity + 1 })}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {me?.budget && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-medium text-stone-500">
                          <span>Budget usage</span>
                          <span className={cart.over_budget ? 'font-bold text-amber-700' : ''}>
                            ₹{cart.total} / ₹{me.budget}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                          <div
                            className={
                              'h-full rounded-full transition-all ' +
                              (cart.over_budget ? 'bg-amber-500' : 'bg-emerald-500')
                            }
                            style={{ width: `${budgetPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-stone-100 pt-2.5 text-sm font-extrabold">
                      <span>Total</span>
                      <span>₹{cart.total}</span>
                    </div>

                    <button
                      className="btn w-full"
                      onClick={() => {
                        setTab('chat');
                        setMobileView('main');
                        act('preview_order');
                      }}
                    >
                      Preview &amp; Checkout →
                    </button>
                  </>
                ) : (
                  <div className="space-y-1 py-6 text-center">
                    <div className="text-sm font-semibold text-stone-700">Your cart is empty</div>
                    <p className="text-xs text-stone-400">
                      Add dishes from Browse Menu or ask Genie to build an order.
                    </p>
                  </div>
                )}
              </div>

              {/* Active order tracker */}
              {order && (
                <div className="card space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-stone-900">Order #{order.id}</h3>
                    <span
                      className={
                        order.status === 'CANCELLED'
                          ? 'badge-red'
                          : order.status === 'DELIVERED'
                            ? 'badge-green'
                            : 'badge-amber'
                      }
                    >
                      {order.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  {order.status !== 'CANCELLED' && (
                    <div className="space-y-2">
                      {STEPS.map((s, idx) => {
                        const cur = STEPS.indexOf(order.status);
                        const done = idx <= cur;
                        return (
                          <div key={s} className="flex items-center gap-2.5 text-xs">
                            <span
                              className={
                                'flex size-5 items-center justify-center rounded-full text-[10px] font-bold ' +
                                (done
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-stone-100 text-stone-400')
                              }
                            >
                              {done ? '✓' : idx + 1}
                            </span>
                            <span className={done ? 'font-semibold text-stone-900' : 'text-stone-400'}>
                              {s.replaceAll('_', ' ')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {['PLACED', 'ACCEPTED'].includes(order.status) && (
                    <button
                      className="btn-secondary w-full !py-2 !text-xs text-rose-600 hover:!border-rose-200 hover:!bg-rose-50"
                      onClick={() =>
                        window.confirm('Cancel this order?') &&
                        act('cancel_order', { order_id: order.id })
                      }
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              )}

              {/* Locked Delivery Info */}
              {me && (
                <div className="card space-y-1 bg-stone-50/70">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                    Locked Delivery Address
                  </div>
                  <div className="text-xs font-medium text-stone-700">{me.address}</div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="card space-y-1.5 bg-emerald-50/40">
                <div className="text-xs font-extrabold text-emerald-900">
                  How MCP Safety Works
                </div>
                <p className="text-[11px] leading-relaxed text-emerald-800">
                  Every browse, cart, and order action calls the backend MCP server at{' '}
                  <code className="rounded bg-white px-1 font-mono">/mcp</code> with your bearer token.
                  Safety rules run on the server before any data changes.
                </p>
              </div>

              {log.length === 0 ? (
                <div className="card py-8 text-center text-xs text-stone-400">
                  MCP tool calls will appear here as you browse and order.
                </div>
              ) : (
                log.map((e, i) => (
                  <details key={log.length - i} className="card !p-3">
                    <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold text-stone-800">
                      <span className="font-mono">{e.name}</span>
                      <span className="badge-slate">{e.ms} ms</span>
                    </summary>
                    {e.data.error ? (
                      <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700">
                        Refused: {e.data.error}
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {e.data._safety?.guardrails_checked?.map((g) => (
                          <span key={g} className="badge-green">
                            ✓ {GUARDRAIL_LABELS[g] || g.replaceAll('_', ' ')}
                          </span>
                        ))}
                        {e.data.source && (
                          <span className="badge-slate">Untrusted text isolated</span>
                        )}
                      </div>
                    )}
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-stone-50 p-2 font-mono text-[10px] text-stone-500">
                      {JSON.stringify(e.args, null, 2)}
                    </pre>
                  </details>
                ))
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="sticky bottom-0 grid grid-cols-2 gap-2 border-t border-stone-200 bg-white p-2 lg:hidden">
        <button
          onClick={() => setMobileView('main')}
          className={mobileView === 'main' ? 'btn !py-2 !text-xs' : 'btn-secondary !py-2 !text-xs'}
        >
          Browse &amp; Chat
        </button>
        <button
          onClick={() => setMobileView('side')}
          className={mobileView === 'side' ? 'btn !py-2 !text-xs' : 'btn-secondary !py-2 !text-xs'}
        >
          Cart {cart?.items?.length ? `(${cart.items.reduce((a, b) => a + b.quantity, 0)})` : ''} &amp; Safety
        </button>
      </nav>
    </div>
  );
}
