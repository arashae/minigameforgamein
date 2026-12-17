import { useEffect, useMemo, useRef, useState } from 'react';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS, type ScoreRecord } from '../config/gameConfig';
import type { LeaderboardPeriod } from '../core/types';
import { formatMoney, type LocaleStrings } from '../ports/locale';
import {
  buildLeaderboardView,
  getEntryScore,
  filterScoresByPeriod,
  mergeAndRankScores,
  type RankedEntry,
} from '../ports/scoreStore';
import { BackIcon } from './icons';

interface LeaderboardScreenProps {
  strings: LocaleStrings;
  scores: readonly ScoreRecord[];
  rivals: readonly ScoreRecord[];
  playerPhone?: string;
  playerUniversity?: string;
  playerMajor?: string;
  isShared: boolean;
  period: LeaderboardPeriod;
  onPeriodChange: (period: LeaderboardPeriod) => void;
  onBack: () => void;
  onPlayAgain: () => void;
}

export function LeaderboardScreen({
  strings,
  scores,
  rivals,
  playerPhone,
  playerUniversity,
  playerMajor,
  isShared,
  period,
  onPeriodChange,
  onBack,
  onPlayAgain,
}: LeaderboardScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [groupMode, setGroupMode] = useState<'all' | 'uni' | 'major'>('all');
  const [selectedUni, setSelectedUni] = useState<string>(playerUniversity || '');
  const [selectedMajor, setSelectedMajor] = useState<string>(playerMajor || '');

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const periodOptions: readonly { id: LeaderboardPeriod; label: string }[] = [
    { id: 'all', label: strings.leaderboard.allTime },
    { id: 'week', label: strings.leaderboard.thisWeek },
    { id: 'today', label: strings.leaderboard.today },
  ];

  const merged = mergeAndRankScores(scores, rivals);
  const periodEntries = filterScoresByPeriod(merged, period);

  const uniChoices = useMemo(() => {
    const set = new Set<string>(UNIVERSITY_OPTIONS.map((o) => o.value));
    for (const e of periodEntries) if (e.university) set.add(e.university);
    if (playerUniversity) set.add(playerUniversity);
    return [...set];
  }, [periodEntries, playerUniversity]);

  const majorChoices = useMemo(() => {
    const set = new Set<string>(MAJOR_OPTIONS.map((o) => o.value));
    for (const e of periodEntries) if (e.major) set.add(e.major);
    if (playerMajor) set.add(playerMajor);
    return [...set];
  }, [periodEntries, playerMajor]);

  const activeUni = selectedUni || uniChoices[0] || '';
  const activeMajor = selectedMajor || majorChoices[0] || '';

  const entries = useMemo(() => {
    if (groupMode === 'uni' && activeUni) {
      return periodEntries.filter((e) => e.university === activeUni);
    }
    if (groupMode === 'major' && activeMajor) {
      return periodEntries.filter((e) => e.major === activeMajor);
    }
    return periodEntries;
  }, [periodEntries, groupMode, activeUni, activeMajor]);

  const view = buildLeaderboardView(entries);
  const myIdx = entries.findIndex(
    (e) => e.isPlayer || (playerPhone && e.phone === playerPhone),
  );
  const myRank = myIdx >= 0 ? myIdx + 1 : null;
  const myEntry = myIdx >= 0 ? entries[myIdx] : null;

  // Podium layout matching Figma WF4: 2nd (left), 1st (center tallest), 3rd (right)
  const podiumSlots = [
    {
      rank: 2,
      entry: view.topThree[1],
      circleClass: 'h-[52px] w-[52px] bg-[#292929] text-[21px] ring-[3px] ring-[#CBD5E1]',
      pedestalClass: 'h-[50px] bg-[#EFE5E7]',
    },
    {
      rank: 1,
      entry: view.topThree[0],
      circleClass:
        'h-[66px] w-[66px] bg-[#72001D] text-[26px] ring-[3px] ring-[#F59E0B] shadow-[0_6px_16px_rgba(114,0,29,0.28)]',
      pedestalClass: 'h-[76px] bg-[#E1CACF]',
    },
    {
      rank: 3,
      entry: view.topThree[2],
      circleClass: 'h-[52px] w-[52px] bg-[#A66275] text-[21px] ring-[3px] ring-[#D97706]/70',
      pedestalClass: 'h-[36px] bg-[#EFE5E7]',
    },
  ];

  const renderRankRow = ({ rank, entry }: RankedEntry, keyPrefix: string) => {
    const isRival = entry.dateEpochMs === 0;
    const isYou = Boolean(entry.isPlayer);

    return (
      <div
        key={`${keyPrefix}-${rank}-${entry.id ?? entry.name}-${entry.dateEpochMs}`}
        className={`flex min-h-[48px] items-center gap-2.5 rounded-[14px] border px-3.5 py-2 text-[13px] shadow-[0_1px_2px_rgba(114,0,29,0.04)] ${
          isYou
            ? 'border-[#C50032] bg-[#F7E7EB]'
            : 'border-[#E3C7CE] bg-[#FDFDFD]'
        }`}
      >
        <strong dir="ltr" translate="no" className="tpf-num w-6 text-[#C50032]">
          #{rank}
        </strong>

        <div className="min-w-0 flex-1 text-start">
          <div className="flex items-center gap-1.5">
            <span dir="auto" className="truncate font-bold text-[#292929]">
              {entry.name}
            </span>
            {isYou && (
              <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-[0.04em] text-[#C50032]">
                · {strings.leaderboard.youTag}
              </span>
            )}
            {isRival && (
              <span className="shrink-0 text-[10px] font-semibold text-[#5C5C5C]">
                · {strings.leaderboard.rivalTag}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#5C5C5C]">
            {entry.phone && (
              <>
                <span
                  dir="ltr"
                  translate="no"
                  className="tpf-num font-semibold text-[#72001D]"
                >
                  {entry.phone}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {(entry.university || entry.major) && (
              <>
                <span className="truncate max-w-[150px] font-medium text-[#5C5C5C]">
                  {[entry.university, entry.major].filter(Boolean).join(' · ')}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span dir="ltr" translate="no" className="tpf-num font-semibold text-[#5C5C5C]">
              {formatMoney(entry.money)}
            </span>
            <span aria-hidden="true">·</span>
            <span translate="no" className="tpf-num font-semibold">
              {strings.leaderboard.waveTag(entry.waves)}
            </span>
            {(entry.referralBonus ?? 0) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="rounded bg-[#FFD75E]/35 px-1 text-[10px] font-bold text-[#72001D]">
                  +${entry.referralBonus} ref
                </span>
              </>
            )}
            {!isRival && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{strings.leaderboard.ordersTag(entry.orders)}</span>
              </>
            )}
          </div>
        </div>

        <b dir="ltr" translate="no" className="tpf-num shrink-0 text-[13.5px] font-extrabold text-[#292929]">
          {strings.leaderboard.formatPts(getEntryScore(entry))}
        </b>
      </div>
    );
  };

  return (
    <section
      className="tpf-screen bg-[#F5F3F7] text-[#292929]"
      aria-labelledby="board-title"
    >
      <header className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={strings.leaderboard.backAria}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#EFE5E7] text-[#72001D] transition-transform active:scale-95"
        >
          <BackIcon className={`h-[18px] w-[18px] ${strings.isRtl ? 'rotate-180' : ''}`} />
        </button>
        <div>
          <h1
            id="board-title"
            ref={headingRef}
            tabIndex={-1}
            className="tpf-display text-[21px] text-[#72001D]"
          >
            {strings.leaderboard.title}
          </h1>
          <span
            dir={strings.isRtl ? 'ltr' : 'rtl'}
            lang={strings.isRtl ? 'en' : 'fa'}
            className={`block w-fit text-[12px] text-[#5C5C5C] ${strings.isRtl ? '' : 'tpf-fa'}`}
          >
            {strings.leaderboard.secondarySubtitle}
          </span>
        </div>
      </header>

      <div
        dir={strings.isRtl ? 'rtl' : 'ltr'}
        className="mb-3 flex items-center justify-between rounded-xl border border-[#C50032]/30 bg-[#F7E7EB] px-3.5 py-2 text-[12.5px] font-extrabold text-[#72001D]"
      >
        <span>{strings.leaderboard.yourCurrentRank(myRank)}</span>
        {myEntry && (
          <span dir="ltr" className="tpf-num text-[13px] font-extrabold text-[#292929]">
            {strings.leaderboard.formatPts(getEntryScore(myEntry))}
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label={strings.leaderboard.filterAria}
        className="flex gap-1 rounded-3xl bg-[#EFE5E7] p-1"
      >
        {periodOptions.map((opt) => {
          const active = period === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onPeriodChange(opt.id)}
              className={`min-h-[40px] flex-1 rounded-[20px] px-2 text-[12px] font-bold transition-colors ${
                active
                  ? 'bg-[#72001D] text-[#FFFFFF] shadow-sm'
                  : 'bg-transparent text-[#4A4A4A] hover:text-[#292929]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* University / Major Group Filter */}
      <div className="mt-2 space-y-1.5">
        <div className="flex gap-1 rounded-2xl bg-[#EFE5E7]/80 p-1">
          {([
            { id: 'all', label: strings.leaderboard.filterAllGroups },
            { id: 'uni', label: strings.leaderboard.filterByUni },
            { id: 'major', label: strings.leaderboard.filterByMajor },
          ] as const).map((tab) => {
            const active = groupMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setGroupMode(tab.id)}
                className={`min-h-[32px] flex-1 rounded-xl px-2 text-[11px] font-bold transition-colors ${
                  active
                    ? 'bg-[#292929] text-white shadow-sm'
                    : 'bg-transparent text-[#5C5C5C] hover:text-[#292929]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {groupMode === 'uni' && (
          <select
            value={activeUni}
            onChange={(e) => setSelectedUni(e.target.value)}
            dir={strings.isRtl ? 'rtl' : 'ltr'}
            className="min-h-[36px] w-full rounded-xl border border-[#E3C7CE] bg-white px-2.5 text-[12px] font-semibold text-[#292929] focus:border-[#72001D] focus:outline-none"
          >
            {uniChoices.map((u) => {
              const opt = UNIVERSITY_OPTIONS.find((o) => o.value === u);
              return (
                <option key={u} value={u}>
                  {opt ? (strings.isRtl ? opt.fa : opt.en) : u}
                </option>
              );
            })}
          </select>
        )}

        {groupMode === 'major' && (
          <select
            value={activeMajor}
            onChange={(e) => setSelectedMajor(e.target.value)}
            dir={strings.isRtl ? 'rtl' : 'ltr'}
            className="min-h-[36px] w-full rounded-xl border border-[#E3C7CE] bg-white px-2.5 text-[12px] font-semibold text-[#292929] focus:border-[#72001D] focus:outline-none"
          >
            {majorChoices.map((m) => {
              const opt = MAJOR_OPTIONS.find((o) => o.value === m);
              return (
                <option key={m} value={m}>
                  {opt ? (strings.isRtl ? opt.fa : opt.en) : m}
                </option>
              );
            })}
          </select>
        )}

        {groupMode !== 'all' && myRank && (
          <p dir={strings.isRtl ? 'rtl' : 'ltr'} className="text-center text-[11px] font-bold text-[#72001D]">
            {strings.leaderboard.groupRank(
              groupMode === 'uni' ? activeUni : activeMajor,
              myRank,
              entries.length,
            )}
          </p>
        )}
      </div>

      {/* Podium (kept LTR so 2 - 1 - 3 visual symmetry is preserved) */}
      <div
        dir="ltr"
        className="mx-2 mt-4 mb-3.5 grid grid-cols-3 items-end gap-2 text-center"
      >
        {podiumSlots.map(({ rank, entry, circleClass, pedestalClass }) => {
          const isYou = Boolean(entry?.isPlayer);
          return (
            <div key={rank} className="min-w-0 text-[12px]">
              <span
                translate="no"
                className={`tpf-display tpf-num mx-auto mb-1.5 grid place-items-center rounded-full text-[#FFFFFF] ${circleClass}`}
              >
                {rank}
              </span>
              <b
                dir="auto"
                className={`block truncate text-[12.5px] font-bold ${
                  isYou ? 'text-[#C50032]' : 'text-[#292929]'
                }`}
              >
                {entry ? entry.name : '—'}
              </b>
              {entry?.phone && (
                <small
                  dir="ltr"
                  translate="no"
                  className="tpf-num block truncate text-[10px] font-semibold text-[#72001D]"
                >
                  {entry.phone}
                </small>
              )}
              <small
                dir="ltr"
                translate="no"
                className="tpf-num my-0.5 block text-[12px] font-semibold text-[#5C5C5C]"
              >
                {entry ? strings.leaderboard.formatPts(getEntryScore(entry)) : '—'}
              </small>
              <span
                className={`mt-1 block rounded-xl ${
                  isYou ? 'border-2 border-[#C50032] bg-[#F7E7EB]' : ''
                } ${pedestalClass}`}
                aria-hidden="true"
              />
            </div>
          );
        })}
      </div>

      <div className="grid gap-2">
        {view.rows.map((item) => renderRankRow(item, 'row'))}
      </div>

      {view.pinnedPlayerBest && (
        <div className="mt-3 border-t border-dashed border-[#E3C7CE] pt-3">
          <p className="mb-1.5 text-[10.5px] font-bold tracking-[0.08em] uppercase text-[#72001D]">
            {strings.leaderboard.yourBestLabel}
          </p>
          {renderRankRow(view.pinnedPlayerBest, 'pinned')}
        </div>
      )}

      <p className="my-3.5 text-center text-[12px] text-[#5C5C5C]">
        {entries.length > 0
          ? isShared
            ? strings.leaderboard.sharedNote
            : strings.leaderboard.rivalsNote
          : strings.leaderboard.emptyNote}
      </p>

      <div className="mt-auto pt-3">
        <button
          type="button"
          onClick={onPlayAgain}
          className="w-full min-h-[52px] rounded-full bg-[#C50032] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase shadow-[0_4px_14px_rgba(197,0,50,0.24)] transition-transform active:scale-[0.98]"
        >
          {strings.leaderboard.playAgain}
        </button>
      </div>
    </section>
  );
}
