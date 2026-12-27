import { useEffect, useState } from 'react';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIETS = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain (No Onion/Garlic)' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];
const COMMON_ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'tree_nut', 'shellfish', 'egg'];

export default function Welcome({ onToken }) {
  const [mode, setMode] = useState('demo'); // 'demo' | 'login' | 'signup'
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [f, setF] = useState({
    diet: 'veg',
    city: 'Bengaluru',
    allergens: '',
    budget: '500',
    email: '',
    password: '',
    address: '',
  });

  useEffect(() => {
    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : null))
      .then(setStatus)
      .catch(() => {});
  }, []);

  const update = (k, v) => setF((prev) => ({ ...prev, [k]: v }));

  const toggleAllergen = (a) => {
    const list = f.allergens
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const next = list.includes(a) ? list.filter((x) => x !== a) : [...list, a];
    update('allergens', next.join(', '));
  };

  const selectedAllergens = f.allergens
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    const profile = {
      diet: f.diet,
      city: f.city,
      allergens: selectedAllergens,
      budget: Number(f.budget) > 0 ? Number(f.budget) : 500,
    };
    const path =
      mode === 'login' ? '/api/login' : mode === 'signup' ? '/api/signup' : '/api/eval/token';
    const body =
      mode === 'login'
        ? { email: f.email.trim(), password: f.password }
        : mode === 'signup'
          ? { ...profile, email: f.email.trim(), password: f.password, address: f.address.trim() || null }
          : profile;

    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json();
      if (j.token) onToken(j.token);
      else setErr(j.detail || j.message || j.error || 'Please check your details and try again.');
    } catch {
      setErr('Cannot reach the backend server. Make sure FastAPI is running on port 8000.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-dvh bg-[#F6F6F3] px-4 py-8 md:py-12">
      <div className="mx-auto grid max-w-5xl items-center gap-8 lg:grid-cols-[1.05fr_0.95fr]">
        {/* Left intro panel */}
        <section className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-sm ring-1 ring-stone-200">
            <span className="size-2 rounded-full bg-emerald-500" />
            MCP Commerce Server · 120 Restaurants · 3,000 Dishes
          </div>

          <div className="space-y-3">
            <h1 className="text-4xl font-extrabold tracking-tight text-stone-900 md:text-5xl">
              Twiggy <span className="text-[#FF5200]">Genie</span>
            </h1>
            <p className="max-w-lg text-base leading-relaxed text-stone-600">
              An AI-assisted food ordering app built with strict safety rules enforced in the
              backend database — diet preferences, allergen exclusions, locked delivery address, and
              explicit order confirmation.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="card space-y-1">
              <div className="text-sm font-bold text-stone-900">1. Set Your Safety Profile</div>
              <p className="text-xs leading-relaxed text-stone-500">
                Choose your city, diet, allergen exclusions, and budget. These stay locked on the server.
              </p>
            </div>
            <div className="card space-y-1">
              <div className="text-sm font-bold text-stone-900">2. Browse or Chat</div>
              <p className="text-xs leading-relaxed text-stone-500">
                Search open restaurants visually or ask Genie in English, Hindi, or Hinglish.
              </p>
            </div>
            <div className="card space-y-1">
              <div className="text-sm font-bold text-stone-900">3. Safe One-Time Checkout</div>
              <p className="text-xs leading-relaxed text-stone-500">
                Every order requires a preview and single-use confirmation code. Orders over ₹2,000 ask twice.
              </p>
            </div>
            <div className="card space-y-1">
              <div className="text-sm font-bold text-stone-900">4. Live MCP Audit Log</div>
              <p className="text-xs leading-relaxed text-stone-500">
                Inspect every tool call, latency, and security check run for your session.
              </p>
            </div>
          </div>

          {status && (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className={status.aiEnabled ? 'badge-green' : 'badge-amber'}>
                {status.aiEnabled ? `● AI Chat Ready (${status.model})` : '○ AI Chat Off — Browse Mode Active'}
              </span>
              <span className={status.voiceEnabled ? 'badge-green' : 'badge-slate'}>
                {status.voiceEnabled ? '● Voice Mic Ready' : '○ Voice Off (Optional GNANI_API_KEY)'}
              </span>
            </div>
          )}
        </section>

        {/* Right auth / profile card */}
        <section className="card !p-6 shadow-md">
          <div className="mb-5 grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
            {[
              ['demo', 'Quick Start'],
              ['login', 'Sign In'],
              ['signup', 'Sign Up'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setMode(k);
                  setErr('');
                }}
                className={
                  'rounded-lg py-2 text-xs font-semibold transition ' +
                  (mode === k
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-500 hover:text-stone-800')
                }
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                {mode === 'demo'
                  ? 'Start with a Demo Profile'
                  : mode === 'login'
                    ? 'Welcome Back'
                    : 'Create Your Account'}
              </h2>
              <p className="text-xs text-stone-500">
                {mode === 'demo'
                  ? 'No signup needed — creates a temporary session token for testing.'
                  : mode === 'login'
                    ? 'Sign in with your saved email and password.'
                    : 'Save your diet, allergen exclusions, and delivery address.'}
              </p>
            </div>

            {mode !== 'demo' && (
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="email">
                    Email Address
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    className="field"
                    placeholder="you@example.com"
                    value={f.email}
                    onChange={(e) => update('email', e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="password">
                    Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    className="field"
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                    value={f.password}
                    onChange={(e) => update('password', e.target.value)}
                  />
                </div>
                {mode === 'signup' && (
                  <div>
                    <label className="label" htmlFor="address">
                      Delivery Address
                    </label>
                    <input
                      id="address"
                      className="field"
                      placeholder="Flat 4B, Indiranagar, Bengaluru"
                      value={f.address}
                      onChange={(e) => update('address', e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {mode !== 'login' && (
              <div className="space-y-3 border-t border-stone-100 pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="city">
                      City
                    </label>
                    <select
                      id="city"
                      className="field"
                      value={f.city}
                      onChange={(e) => update('city', e.target.value)}
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="diet">
                      Dietary Preference
                    </label>
                    <select
                      id="diet"
                      className="field"
                      value={f.diet}
                      onChange={(e) => update('diet', e.target.value)}
                    >
                      {DIETS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="label" htmlFor="budget">
                    Order Budget (₹)
                  </label>
                  <input
                    id="budget"
                    type="number"
                    min="50"
                    step="50"
                    className="field"
                    placeholder="500"
                    value={f.budget}
                    onChange={(e) => update('budget', e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-stone-400">
                    You will get a warning if your cart exceeds this amount.
                  </p>
                </div>

                <div>
                  <label className="label" htmlFor="allergens">
                    Allergens to Exclude (Optional)
                  </label>
                  <input
                    id="allergens"
                    className="field"
                    placeholder="e.g. peanut, dairy"
                    value={f.allergens}
                    onChange={(e) => update('allergens', e.target.value)}
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={selectedAllergens.includes(a) ? 'chip-active' : 'chip'}
                      >
                        {selectedAllergens.includes(a) ? `✓ ${a}` : `+ ${a}`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {err && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {err}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn w-full py-3">
              {loading
                ? 'Starting session…'
                : mode === 'demo'
                  ? 'Start Ordering →'
                  : mode === 'login'
                    ? 'Sign In →'
                    : 'Create Account & Start →'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
