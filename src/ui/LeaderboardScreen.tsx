import { useEffect, useMemo, useRef, useState } from 'react';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS, type ScoreRecord } from '../config/gameConfig';
import type { LeaderboardPeriod } from '../core/types';
import type { LocaleStrings } from '../ports/locale';
import {
  buildLeaderboardView,
  getEntryScore,
  filterScoresByPeriod,
  mergeAndRankScores,
  type RankedEntry,
} from '../ports/scoreStore';
import { Icon } from './RobiArt';
import './records.css';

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

const fa = new Intl.NumberFormat('fa-IR').format;
const periods = [
  { id: 'all', label: 'همیشه' },
  { id: 'week', label: 'این هفته' },
  { id: 'today', label: 'امروز' },
] as const;
const groups = [
  { id: 'all', label: 'همه' },
  { id: 'uni', label: 'دانشگاه' },
  { id: 'major', label: 'رشته' },
] as const;

// Identify similar names without displaying the full phone on the public board.
function EntryName({ entry }: { entry: ScoreRecord }) {
  return (
    <div className="entry-name">
      <bdi dir="auto" title={entry.name}>
        {entry.name}
      </bdi>
      {entry.isPlayer && <strong>خودت</strong>}
      {entry.dateEpochMs === 0 && <small>تمرینی</small>}
      {entry.phone && (
        <small dir="ltr" translate="no">
          •••{entry.phone.slice(-4)}
        </small>
      )}
    </div>
  );
}

function Referral({ entry }: { entry: ScoreRecord }) {
  if (!entry.referralBonus) return null;
  return <small className="invite-bonus">پاداش دعوت {fa(entry.referralBonus)} امتیاز</small>;
}

function RankRow({ rank, entry }: RankedEntry) {
  return (
    <div className={`rank-line${entry.isPlayer ? ' own' : ''}`}>
      <b className="place">{fa(rank)}</b>
      <div className="entry-info">
        <EntryName entry={entry} />
        {(entry.university || entry.major) && (
          <small>
            <bdi dir="auto">{[entry.university, entry.major].filter(Boolean).join(' · ')}</bdi>
          </small>
        )}
        <small>
          {fa(entry.money)} سکه · {fa(entry.waves)} دور
          {entry.dateEpochMs !== 0 && ` · ${fa(entry.orders)} قوطی`}
        </small>
        <Referral entry={entry} />
      </div>
      <strong>{fa(getEntryScore(entry))} امتیاز</strong>
    </div>
  );
}

export function LeaderboardScreen({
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

  const periodEntries = useMemo(() => {
    const ranked = mergeAndRankScores(scores, rivals);
    return filterScoresByPeriod(ranked, period).map((entry) =>
      playerPhone && entry.phone === playerPhone ? { ...entry, isPlayer: true } : entry,
    );
  }, [scores, rivals, period, playerPhone]);

  const byUniversity = groupMode === 'uni';
  const options = byUniversity ? UNIVERSITY_OPTIONS : MAJOR_OPTIONS;
  const choices = new Map(options.map(({ value, fa }) => [value, fa]));
  const key = byUniversity ? 'university' : 'major';
  for (const entry of periodEntries) {
    const value = entry[key];
    if (value && !choices.has(value)) choices.set(value, value);
  }
  const playerGroup = byUniversity ? playerUniversity : playerMajor;
  if (playerGroup && !choices.has(playerGroup)) choices.set(playerGroup, playerGroup);
  const selected = byUniversity ? selectedUni : selectedMajor;
  const activeGroup = choices.has(selected) ? selected : options[0]?.value;
  const entries =
    groupMode === 'all' || !activeGroup
      ? periodEntries
      : periodEntries.filter((entry) => entry[key] === activeGroup);

  const view = buildLeaderboardView(entries);
  const myIndex = entries.findIndex((entry) => entry.isPlayer);
  const myEntry = entries[myIndex];

  return (
    <section
      id="leaderboard"
      className="screen paper-scene"
      aria-labelledby="board-title"
      lang="fa"
      dir="rtl"
    >
      <div className="sheet ranking">
        <header className="sheet-head">
          <button type="button" data-do="back" className="circle" aria-label="برگشت" onClick={onBack}>
            <Icon name="arrow" />
          </button>
          <h2 id="board-title" ref={headingRef} tabIndex={-1}>
            جدول امتیازها
          </h2>
          <Icon name="trophy" className="cup" />
        </header>

        <div className="wallet" role="status">
          {myEntry ? (
            <>
              <span>
                رتبه‌ت <b>{fa(myIndex + 1)}</b> از {fa(entries.length)}
              </span>
              <b>{fa(getEntryScore(myEntry))} امتیاز</b>
            </>
          ) : (
            <span>هنوز توی این جدول رکوردی نداری.</span>
          )}
        </div>

        <div className="tabs periods" role="group" aria-label="بازهٔ زمانی">
          {periods.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              data-period={id}
              aria-pressed={period === id}
              onClick={() => onPeriodChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="tabs" role="group" aria-label="گروه بازیکن‌ها">
          {groups.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={groupMode === id}
              onClick={() => setGroupMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {groupMode !== 'all' && (
          <select
            aria-label={byUniversity ? 'انتخاب دانشگاه' : 'انتخاب رشته'}
            value={activeGroup}
            onChange={(event) => (byUniversity ? setSelectedUni : setSelectedMajor)(event.target.value)}
          >
            {[...choices].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}

        {entries.length > 0 ? (
          <>
            <div className="podium" aria-label="سه نفر اول" role="group">
              {view.topThree.map((entry, i) => (
                <div className={`podium-spot${entry?.isPlayer ? ' own' : ''}`} key={i}>
                  {entry ? (
                    <>
                      <EntryName entry={entry} />
                      <b>{fa(getEntryScore(entry))} امتیاز</b>
                      <Referral entry={entry} />
                    </>
                  ) : (
                    <small>سکوی خالی</small>
                  )}
                  <span className="podium-step" aria-label={`رتبهٔ ${fa(i + 1)}`}>
                    {i === 0 && <Icon name="star" />}
                    {fa(i + 1)}
                  </span>
                </div>
              ))}
            </div>

            {view.rows.map((row) => (
              <RankRow key={row.rank} {...row} />
            ))}
            {view.pinnedPlayerBest && (
              <div className="pinned-score">
                <p>بهترین رکوردت</p>
                <RankRow {...view.pinnedPlayerBest} />
              </div>
            )}
          </>
        ) : (
          <div className="empty-ranks">
            <div className="actor happy" aria-hidden="true" />
            <p>هنوز کسی اینجا امتیاز نگرفته. تو اولین نفر باش!</p>
          </div>
        )}

        <p className="fine">
          {isShared
            ? 'از هر بازیکن فقط بهترین امتیازش توی جدوله.'
            : 'فعلاً رکوردهای همین دستگاه رو می‌بینی.'}
          {entries.some((entry) => entry.dateEpochMs === 0) && ' رقیب‌های تمرینی برای مقایسه‌ان.'}
        </p>
        <button type="button" className="plate hot" onClick={onPlayAgain}>
          شروع بقا
        </button>
      </div>
    </section>
  );
}
