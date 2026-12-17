import { useState } from 'react';
import type { ScoreRecord } from '../config/gameConfig';
import { fetchAdminScores, getEntryScore, normalizeDigits } from '../ports/scoreStore';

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
  const [viewMode, setViewMode] = useState<'best' | 'all'>('best');
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [query, setQuery] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminScores(adminKey.trim());
      setScores(data.scores);
      setAllScores(data.allScores ?? data.scores);
      setStats(data.stats);
    } catch {
      setError('Invalid admin key or server unavailable.');
    } finally {
      setLoading(false);
    }
  };

  const q = normalizeSearchText(query);
  const activeList = viewMode === 'best' ? (scores ?? []) : (allScores ?? scores ?? []);
  const filtered = activeList.filter((s) => {
    if (!q) return true;
    const hay = normalizeSearchText(
      `${s.name} ${s.phone ?? ''} ${s.university ?? ''} ${s.major ?? ''} ${s.referralCode ?? ''}`,
    );
    return hay.includes(q);
  });

  const csvUrl = `${import.meta.env.BASE_URL}api/admin/export.csv?key=${encodeURIComponent(adminKey.trim())}`;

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
            <a
              href={csvUrl}
              download="gamein8-minigame-scores.csv"
              className="grid min-h-[38px] shrink-0 place-items-center rounded-xl bg-[#4CAF50] px-3 text-[12px] font-extrabold text-white"
            >
              Export CSV
            </a>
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
            {filtered.length === 0 ? (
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
                      {(s.referralCount ?? 0) > 0 && (
                        <span className="rounded bg-[#FFD75E]/40 px-1.5 py-0.5 text-[10px] font-bold text-[#72001D]">
                          Ref: {s.referralCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="tpf-num shrink-0 text-right font-extrabold text-[#72001D]">
                    <div>{getEntryScore(s).toLocaleString()} pts</div>
                    <div className="text-[10px] font-semibold text-[#5C5C5C]">
                      ${s.money} · W{s.waves} · {s.orders}
                    </div>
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
