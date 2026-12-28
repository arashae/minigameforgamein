import { useState } from 'react';
import type { ScoreRecord } from '../config/gameConfig';
import {
  approveAdminPending,
  createAdminScore,
  createAdminUtmSource,
  deleteAdminScore,
  dismissAdminPending,
  deleteAdminUtmSource,
  updateAdminScore,
  fetchAdminPending,
  fetchAdminPreregisters,
  fetchAdminScores,
  fetchAdminUtmSources,
  getEntryScore,
  normalizeDigits,
  type PendingRunEntry,
  type PreregisterEntry,
  type UtmSourceStat,
} from '../ports/scoreStore';

interface AdminScreenProps {
  onBack: () => void;
}

function normalizeSearchText(raw: string): string {
  return normalizeDigits(raw)
    .replace(/\u064A/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function AdminScreen({ onBack }: AdminScreenProps) {
  const [adminKey, setAdminKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [scores, setScores] = useState<ScoreRecord[] | null>(null);
  const [allScores, setAllScores] = useState<ScoreRecord[] | null>(null);
  const [viewMode, setViewMode] = useState<'best' | 'all' | 'prereg'>('best');
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [query, setQuery] = useState('');
  const [utmSources, setUtmSources] = useState<UtmSourceStat[]>([]);
  const [preregisters, setPreregisters] = useState<PreregisterEntry[]>([]);
  const [pending, setPending] = useState<PendingRunEntry[]>([]);
  const [utmFilter, setUtmFilter] = useState<string>('');
  const [utmSlug, setUtmSlug] = useState('');
  const [utmLabel, setUtmLabel] = useState('');
  const [utmMsg, setUtmMsg] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scoreMsg, setScoreMsg] = useState('');
  const [savingScore, setSavingScore] = useState(false);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    university: '',
    major: '',
    waves: '',
    orders: '',
    money: '',
    invested: '',
    score: '',
    utmSource: 'career_fair',
    flagReason: '',
  });

  const resetForm = () => {
    setEditingId(null);
    setForm({ name: '', phone: '', university: '', major: '', waves: '', orders: '', money: '', invested: '', score: '', utmSource: 'career_fair', flagReason: '' });
  };

  const openEdit = (s: ScoreRecord) => {
    setEditingId(s.id ?? null);
    setForm({
      name: s.name || '',
      phone: s.phone || '',
      university: s.university || '',
      major: s.major || '',
      waves: String(s.waves ?? 0),
      orders: String(s.orders ?? 0),
      money: String(s.money ?? 0),
      invested: String(s.invested ?? 0),
      score: typeof s.score === 'number' ? String(s.score) : '',
      utmSource: s.utmSource || 'career_fair',
      flagReason: (s as ScoreRecord & { flagReason?: string }).flagReason || '',
    });
    setScoreMsg('');
    setEditorOpen(true);
  };

  const handleSaveScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingScore) return;
    setSavingScore(true);
    setScoreMsg('');
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim() || undefined,
      university: form.university.trim() || undefined,
      major: form.major.trim() || undefined,
      waves: Number(form.waves || 0),
      orders: Number(form.orders || 0),
      money: Number(form.money || 0),
      invested: Number(form.invested || 0),
      ...(form.score.trim() !== '' ? { score: Number(form.score) } : {}),
      utmSource: form.utmSource.trim() || 'career_fair',
      flagReason: form.flagReason.trim() || (editingId ? 'manual_admin_edit' : 'manual_admin'),
    };
    try {
      const data = editingId
        ? await updateAdminScore(adminKey.trim(), editingId, payload)
        : await createAdminScore(adminKey.trim(), payload);
      setScores(data.scores);
      setAllScores(data.allScores);
      setStats(data.stats);
      setScoreMsg(editingId ? 'Score updated.' : 'Score added.');
      resetForm();
      setEditorOpen(false);
    } catch (err) {
      setScoreMsg(err instanceof Error ? err.message : 'Failed to save score.');
    } finally {
      setSavingScore(false);
    }
  };

  const handleDeleteScore = async (s: ScoreRecord) => {
    if (!s.id) return;
    if (typeof window !== 'undefined' && !window.confirm(`Delete score for ${s.name} (${getEntryScore(s).toLocaleString()} pts)?`)) return;
    try {
      const data = await deleteAdminScore(adminKey.trim(), s.id);
      setScores(data.scores);
      setAllScores(data.allScores);
      setStats(data.stats);
      setScoreMsg('Score deleted.');
    } catch (err) {
      setScoreMsg(err instanceof Error ? err.message : 'Failed to delete score.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminScores(adminKey.trim());
      setScores(data.scores);
      setAllScores(data.allScores ?? data.scores);
      setStats(data.stats);
      const [utmList, preregList, pendingList] = await Promise.all([
        fetchAdminUtmSources(adminKey.trim()).catch(() => []),
        fetchAdminPreregisters(adminKey.trim()).catch(() => []),
        fetchAdminPending(adminKey.trim()).catch(() => []),
      ]);
      setUtmSources(utmList);
      setPreregisters(preregList);
      setPending(pendingList);
    } catch {
      setError('Invalid admin key or server unavailable.');
    } finally {
      setLoading(false);
    }
  };

  const q = normalizeSearchText(query);
  const activeList = viewMode === 'best' ? (scores ?? []) : (allScores ?? scores ?? []);
  const filtered = activeList.filter((s) => {
    if (utmFilter && (s.utmSource || 'career_fair') !== utmFilter) return false;
    if (!q) return true;
    const hay = normalizeSearchText(
      `${s.name} ${s.phone ?? ''} ${s.university ?? ''} ${s.major ?? ''} ${s.referralCode ?? ''} ${s.utmSource ?? 'career_fair'}`,
    );
    return hay.includes(q);
  });
  const filteredPrereg = preregisters.filter((p) => {
    const src = p.utmSource || 'career_fair';
    if (utmFilter && src !== utmFilter) return false;
    if (!q) return true;
    const hay = normalizeSearchText(`${p.name} ${p.phone} ${p.university} ${p.major} ${src}`);
    return hay.includes(q);
  });

  const handleExportCsv = async () => {
    try {
      const csvEndpoint = viewMode === 'prereg' ? 'api/admin/preregisters.csv' : 'api/admin/export.csv';
      const csvName = viewMode === 'prereg' ? 'gamein8-preregisters.csv' : 'gamein8-minigame-scores.csv';
      const res = await fetch(`${import.meta.env.BASE_URL}${csvEndpoint}`, {
        headers: { 'X-Admin-Key': adminKey.trim() },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = csvName;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export CSV.');
    }
  };

  return (
    <section className="tpf-screen bg-[#F5F3F7] text-[#292929]" aria-label="Admin Dashboard">
      <header className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h1 className="tpf-display text-[20px] text-[#72001D]">ADMIN DASHBOARD</h1>
          <p className="text-[11px] font-medium text-[#5C5C5C]">Gamein 8 · Player Telemetry</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[38px] rounded-full border border-[#72001D] px-3.5 text-[12px] font-bold text-[#72001D]"
        >
          Back to Game
        </button>
      </header>

      {!scores ? (
        <form
          onSubmit={handleLogin}
          className="space-y-3 rounded-2xl border border-[#E3C7CE] bg-[#FDFDFD] p-4 shadow-sm"
        >
          <label htmlFor="admin-key-input" className="block text-[12px] font-bold text-[#292929]">
            Admin Key
          </label>
          <input
            id="admin-key-input"
            type="password"
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
            placeholder="Enter admin key"
            className="min-h-[42px] w-full rounded-xl border border-[#E3C7CE] px-3 text-[13px] focus:border-[#72001D] focus:outline-none"
          />
          {error && <p className="text-[12px] font-semibold text-[#C50032]">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-full bg-[#72001D] text-[13px] font-extrabold text-white disabled:opacity-60"
          >
            {loading ? 'Loading...' : 'Unlock Dashboard'}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#E3C7CE] bg-[#FDFDFD] p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#5C5C5C]">Total Runs</div>
              <div className="tpf-num text-[18px] font-extrabold text-[#72001D]">
                {String(stats?.totalRuns ?? scores.length)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3C7CE] bg-[#FDFDFD] p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#5C5C5C]">Unique Players</div>
              <div className="tpf-num text-[18px] font-extrabold text-[#72001D]">
                {String(stats?.uniquePlayers ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3C7CE] bg-[#FDFDFD] p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#5C5C5C]">Top Score</div>
              <div className="tpf-num text-[18px] font-extrabold text-[#292929]">
                {Number(stats?.topScore ?? 0).toLocaleString()} pts
              </div>
            </div>
            <div className="rounded-xl border border-[#E3C7CE] bg-[#FDFDFD] p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#5C5C5C]">Referrals</div>
              <div className="tpf-num text-[18px] font-extrabold text-[#292929]">
                {String(stats?.totalReferrals ?? 0)}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-[#E3C7CE] bg-[#FDFDFD] p-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[12px] font-extrabold text-[#72001D]">UTM Sources</h2>
              <div className="flex items-center gap-2 text-[10px] font-bold">
                <span className="rounded bg-[#EFE5E7] px-2 py-0.5 text-[#72001D]">
                  PreReg: {preregisters.length}
                </span>
                <span className="text-[#5C5C5C]">{utmSources.length} tracked</span>
              </div>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setUtmMsg('');
                try {
                  const list = await createAdminUtmSource(adminKey.trim(), utmSlug, utmLabel);
                  setUtmSources(list);
                  setUtmSlug('');
                  setUtmLabel('');
                  setUtmMsg('UTM source saved.');
                } catch (err) {
                  setUtmMsg(err instanceof Error ? err.message : 'Failed to save UTM.');
                }
              }}
              className="flex flex-wrap gap-1.5"
            >
              <input
                type="text"
                dir="ltr"
                value={utmSlug}
                onChange={(e) => setUtmSlug(e.target.value)}
                placeholder="utm_source (e.g. sms_3)"
                className="min-h-[34px] min-w-[130px] flex-1 rounded-lg border border-[#E3C7CE] bg-white px-2.5 text-[11px] focus:border-[#72001D] focus:outline-none"
              />
              <input
                type="text"
                dir="auto"
                value={utmLabel}
                onChange={(e) => setUtmLabel(e.target.value)}
                placeholder="Label (optional)"
                className="min-h-[34px] min-w-[110px] flex-1 rounded-lg border border-[#E3C7CE] bg-white px-2.5 text-[11px] focus:border-[#72001D] focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[34px] rounded-lg bg-[#72001D] px-3 text-[11px] font-extrabold text-white"
              >
                + Add
              </button>
            </form>
            {utmMsg && <p className="text-[10px] font-semibold text-[#72001D]">{utmMsg}</p>}
            {utmSources.length > 0 && (
              <div className="max-h-[200px] space-y-1.5 overflow-y-auto pt-1">
                {utmSources.map((u) => {
                  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://gamein8.com';
                  const gameLink = `${baseOrigin}/minigame/?utm_source=${encodeURIComponent(u.slug)}`;
                  const preLink = `${baseOrigin}/preregister/?utm_source=${encodeURIComponent(u.slug)}`;
                  const isActive = utmFilter === u.slug;
                  return (
                    <div
                      key={u.slug}
                      className={`flex flex-wrap items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${isActive ? 'border-[#72001D] bg-[#F8EDF0]' : 'border-[#EFE5E7] bg-[#FBF9FA]'}`}
                    >
                      <button
                        type="button"
                        onClick={() => setUtmFilter(isActive ? '' : u.slug)}
                        className="min-w-0 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span dir="ltr" className="font-extrabold text-[#72001D]">{u.slug}</span>
                          {u.label !== u.slug && <span className="text-[10px] text-[#5C5C5C]">({u.label})</span>}
                          {u.slug === 'career_fair' && (
                            <span className="rounded bg-[#FFD75E]/40 px-1 text-[9px] font-bold text-[#72001D]">default</span>
                          )}
                        </div>
                        <div className="text-[10px] font-semibold text-[#5C5C5C]">
                          {u.preregisters} prereg · {u.runs} runs · {u.uniquePlayers} players
                        </div>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(preLink);
                            setUtmMsg(`Copied PreRegister link for ${u.slug}`);
                          }}
                          className="rounded border border-[#5C5C5C] px-2 py-0.5 text-[10px] font-bold text-[#292929]"
                        >
                          PreReg URL
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(gameLink);
                            setUtmMsg(`Copied Game link for ${u.slug}`);
                          }}
                          className="rounded border border-[#72001D] px-2 py-0.5 text-[10px] font-bold text-[#72001D]"
                        >
                          Game URL
                        </button>
                        {u.configured && u.slug !== 'career_fair' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const list = await deleteAdminUtmSource(adminKey.trim(), u.slug);
                                setUtmSources(list);
                                if (utmFilter === u.slug) setUtmFilter('');
                              } catch {
                                setUtmMsg('Failed to delete UTM.');
                              }
                            }}
                            className="rounded border border-[#C50032] px-1.5 py-0.5 text-[10px] font-bold text-[#C50032]"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="space-y-2 rounded-xl border border-[#E3C7CE] bg-white p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-[#72001D]">Manual Score Entry / Edit</span>
              <button
                type="button"
                onClick={() => {
                  if (editorOpen) { setEditorOpen(false); resetForm(); }
                  else { resetForm(); setEditorOpen(true); }
                }}
                className="rounded-lg bg-[#72001D] px-2.5 py-1 text-[10.5px] font-bold text-white"
              >
                {editorOpen ? 'Close' : '+ Add Score'}
              </button>
            </div>
            {scoreMsg && <p className="text-[10.5px] font-semibold text-[#72001D]">{scoreMsg}</p>}
            {pending.length > 0 && (
              <div className="mb-2 rounded-xl border border-amber-300 bg-amber-50/70 p-2">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-amber-900">
                  <span>Pending / Rejected Runs ({pending.length})</span>
                </div>
                <div className="max-h-[220px] space-y-1.5 overflow-y-auto">
                  {pending.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[10.5px]">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#292929]">{p.name} <span className="font-normal text-[#5C5C5C]" dir="ltr">{p.phone}</span></div>
                        <div className="text-[#5C5C5C]" dir="ltr">
                          {p.score.toLocaleString()} pts · W{p.waves} · {p.orders} ord · ${p.money} · inv ${p.invested}
                        </div>
                        <div className="text-[10px] text-amber-800" dir="ltr">{p.rejectCode}: {p.rejectReason}</div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const data = await approveAdminPending(adminKey.trim(), p.id);
                              setScores(data.scores);
                              setAllScores(data.allScores);
                              setStats(data.stats);
                              setPending(data.pending);
                              setScoreMsg(`Approved ${p.name}.`);
                            } catch (err) {
                              setScoreMsg(err instanceof Error ? err.message : 'Approve failed.');
                            }
                          }}
                          className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const next = await dismissAdminPending(adminKey.trim(), p.id);
                              setPending(next);
                              setScoreMsg(`Dismissed ${p.name}.`);
                            } catch (err) {
                              setScoreMsg(err instanceof Error ? err.message : 'Dismiss failed.');
                            }
                          }}
                          className="rounded-md border border-[#C50032]/40 px-2 py-1 text-[10px] font-bold text-[#C50032]"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {editorOpen && (
              <form onSubmit={(e) => void handleSaveScore(e)} className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                <input required dir="auto" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name *" className="col-span-2 min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone (09...)" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input dir="ltr" value={form.utmSource} onChange={(e) => setForm({ ...form, utmSource: e.target.value })} placeholder="UTM source" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input dir="auto" value={form.university} onChange={(e) => setForm({ ...form, university: e.target.value })} placeholder="University" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input dir="auto" value={form.major} onChange={(e) => setForm({ ...form, major: e.target.value })} placeholder="Major" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input required type="number" min="0" value={form.waves} onChange={(e) => setForm({ ...form, waves: e.target.value })} placeholder="Waves/Days *" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input required type="number" min="0" value={form.orders} onChange={(e) => setForm({ ...form, orders: e.target.value })} placeholder="Orders *" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input required type="number" min="0" value={form.money} onChange={(e) => setForm({ ...form, money: e.target.value })} placeholder="Money ($) *" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input type="number" min="0" value={form.invested} onChange={(e) => setForm({ ...form, invested: e.target.value })} placeholder="Invested ($)" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input type="number" min="0" value={form.score} onChange={(e) => setForm({ ...form, score: e.target.value })} placeholder="Score (auto if blank)" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <input dir="ltr" value={form.flagReason} onChange={(e) => setForm({ ...form, flagReason: e.target.value })} placeholder="Note / flag" className="min-h-[34px] rounded-lg border border-[#E3C7CE] px-2.5 focus:border-[#72001D] focus:outline-none" />
                <div className="col-span-2 flex justify-end gap-1.5 pt-1">
                  <button type="button" onClick={() => { setEditorOpen(false); resetForm(); }} className="min-h-[34px] rounded-lg border border-[#5C5C5C] px-3 text-[11px] font-bold text-[#292929]">Cancel</button>
                  <button type="submit" disabled={savingScore} className="min-h-[34px] rounded-lg bg-[#4CAF50] px-3.5 text-[11px] font-extrabold text-white disabled:opacity-60">{savingScore ? 'Saving...' : editingId ? 'Save Changes' : 'Add Score'}</button>
                </div>
              </form>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone, university..."
              dir="auto"
              className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-[#E3C7CE] bg-white px-3 text-[12px] text-[#292929] focus:border-[#72001D] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="grid min-h-[38px] shrink-0 place-items-center rounded-xl bg-[#4CAF50] px-3 text-[12px] font-extrabold text-white"
            >
              Export CSV
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5C5C5C]">
            <span>Showing {filtered.length} of {activeList.length} {viewMode === 'best' ? 'players' : 'runs'}</span>
            <div className="flex gap-1 rounded-lg bg-[#EFE5E7] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('best')}
                className={`rounded-md px-2 py-1 text-[10.5px] font-bold ${viewMode === 'best' ? 'bg-[#72001D] text-white' : 'text-[#5C5C5C]'}`}
              >
                Best / Player
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`rounded-md px-2 py-1 text-[10.5px] font-bold ${viewMode === 'all' ? 'bg-[#72001D] text-white' : 'text-[#5C5C5C]'}`}
              >
                All Runs
              </button>
            </div>
          </div>

          <div className="max-h-[360px] space-y-1.5 overflow-y-auto pr-0.5">
            {viewMode === 'prereg' ? (
              filteredPrereg.length === 0 ? (
                <p className="p-4 text-center text-[12px] text-[#5C5C5C]">No pre-registers match your filter.</p>
              ) : (
                filteredPrereg.map((p, idx) => (
                  <div
                    key={p.id || `pr-${idx}`}
                    className="flex items-start justify-between gap-2 border-b border-[#EFE5E7] px-3 py-2 text-[12px] last:border-b-0"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#292929]">#{idx + 1} · {p.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C5C5C]">
                        <span dir="ltr" className="tpf-num font-semibold text-[#72001D]">{p.phone}</span>
                        <span className="rounded bg-[#EFE5E7] px-1.5 py-0.5 text-[10px] font-semibold text-[#292929]">{p.university}</span>
                        <span className="rounded bg-[#E3C7CE]/50 px-1.5 py-0.5 text-[10px] font-semibold text-[#72001D]">{p.major}</span>
                        <span dir="ltr" className="rounded bg-[#E3F2FD] px-1.5 py-0.5 text-[10px] font-bold text-[#1565C0]">
                          utm:{p.utmSource || 'career_fair'}
                        </span>
                      </div>
                    </div>
                    <div dir="ltr" className="shrink-0 text-right text-[10px] font-semibold text-[#5C5C5C]">
                      {new Date(p.dateEpochMs).toLocaleDateString()}
                    </div>
                  </div>
                ))
              )
            ) : filtered.length === 0 ? (
              <div className="rounded-xl border border-[#E3C7CE] bg-white p-4 text-center text-[12px] text-[#5C5C5C]">
                No matching runs found.
              </div>
            ) : (
              filtered.map((s, idx) => (
                <div
                  key={s.id ?? `${s.name}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E3C7CE] bg-white px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-[#292929]">
                      #{idx + 1} · {s.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#5C5C5C]">
                      <span dir="ltr" className="tpf-num font-semibold text-[#72001D]">
                        {s.phone ?? '—'}
                      </span>
                      {s.university && (
                        <span className="rounded bg-[#EFE5E7] px-1.5 py-0.5 text-[10px] font-semibold text-[#292929]">
                          {s.university}
                        </span>
                      )}
                      {s.major && (
                        <span className="rounded bg-[#E3C7CE]/50 px-1.5 py-0.5 text-[10px] font-semibold text-[#72001D]">
                          {s.major}
                        </span>
                      )}
                      {(s.attempts ?? 1) > 1 && viewMode === 'best' && (
                        <span className="rounded bg-[#F5F3F7] px-1.5 py-0.5 text-[10px] font-bold text-[#5C5C5C]">
                          {s.attempts}x
                        </span>
                      )}
                      <span dir="ltr" className="rounded bg-[#E3F2FD] px-1.5 py-0.5 text-[10px] font-bold text-[#1565C0]">
                        utm:{s.utmSource || 'career_fair'}
                      </span>
                      {(s as ScoreRecord & { flagReason?: string }).flagReason && (
                        <span dir="ltr" className="rounded bg-[#FFF3CD] px-1.5 py-0.5 text-[10px] font-bold text-[#856404]">
                          ⚠ {(s as ScoreRecord & { flagReason?: string }).flagReason}
                        </span>
                      )}
                      {(s.referralCount ?? 0) > 0 && (
                        <span className="rounded bg-[#FFD75E]/40 px-1.5 py-0.5 text-[10px] font-bold text-[#72001D]">
                          Ref: {s.referralCount}
                        </span>
                      )}
                    </div>
                    {(() => {
                      const ext = s as ScoreRecord & { runDurationMs?: number; botTelemetry?: Record<string, unknown> };
                      if (!ext.botTelemetry && !ext.runDurationMs) return null;
                      const t = ext.botTelemetry || {};
                      const secs = ext.runDurationMs ? Math.round(ext.runDurationMs / 1000) : null;
                      return (
                        <div dir="ltr" className="mt-0.5 text-[9.5px] font-semibold text-[#6E6E6E]">
                          {secs !== null ? `${secs}s` : ''}{t.totalClicks !== undefined ? ` · clicks:${t.totalClicks}` : ''}{t.sub45msClicks ? ` · <45ms:${t.sub45msClicks}` : ''}{t.maxClicksIn1s ? ` · max/s:${t.maxClicksIn1s}` : ''}{t.ocSwaps !== undefined ? ` · oc:${t.ocSwaps}` : ''}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="tpf-num shrink-0 text-right font-extrabold text-[#72001D]">
                    <div>{getEntryScore(s).toLocaleString()} pts</div>
                    <div className="text-[10px] font-semibold text-[#5C5C5C]">
                      ${s.money} · W{s.waves} · {s.orders}
                    </div>
                    {s.id && (
                      <div className="mt-1 flex justify-end gap-1">
                        <button type="button" onClick={() => openEdit(s)} className="rounded border border-[#72001D] px-1.5 py-0.5 text-[9.5px] font-bold text-[#72001D]">Edit</button>
                        <button type="button" onClick={() => void handleDeleteScore(s)} className="rounded border border-[#C50032] px-1.5 py-0.5 text-[9.5px] font-bold text-[#C50032]">×</button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
