import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LocaleStrings } from '../ports/locale';
import {
  normalizePhoneNumber,
  sanitizeTeamName,
  validatePlayerProfile,
  type PlayerProfile,
} from '../ports/scoreStore';
import { Icon } from './RobiArt';
import './records.css';

const fa = new Intl.NumberFormat('fa-IR').format;

interface GameOverScreenProps {
  strings: LocaleStrings;
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
  playerName: string;
  playerPhone: string;
  onUpdateProfile: (profile: PlayerProfile) => void;
  onPlayAgain: () => void;
  onLeaderboard: () => void;
  onHome: () => void;
}

export function GameOverScreen({
  finalScore,
  finalMoney,
  totalInvested,
  wavesPassed,
  totalOrders,
  rank,
  lossReason,
  playerName,
  playerPhone,
  onUpdateProfile,
  onPlayAgain,
  onLeaderboard,
  onHome,
}: GameOverScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [draftName, setDraftName] = useState(playerName);
  const [draftPhone, setDraftPhone] = useState(playerPhone);
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setDraftName(playerName);
  }, [playerName]);

  useEffect(() => {
    setDraftPhone(playerPhone);
  }, [playerPhone]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 1800);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const validation = validatePlayerProfile(draftName, draftPhone);
  const isDirty =
    sanitizeTeamName(draftName) !== sanitizeTeamName(playerName) ||
    normalizePhoneNumber(draftPhone) !== normalizePhoneNumber(playerPhone);
  const showNameError = attemptedSave && !validation.nameValid;
  const showPhoneError = attemptedSave && !validation.phoneValid;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isDirty) return;
    setAttemptedSave(true);
    if (!validation.valid) return;
    onUpdateProfile(validation.sanitized);
    setAttemptedSave(false);
    setJustSaved(true);
  }

  return (
    <section
      id="result"
      className="screen paper-scene"
      aria-labelledby="final-title"
      dir="rtl"
      lang="fa"
    >
      <div className="sheet receipt ranked-receipt">
        <header className="sheet-head" id="gameover-title">
          <div>
            <h2 id="final-title" ref={headingRef} tabIndex={-1}>
              وقت تموم شد!
            </h2>
            <p id="best" aria-live="polite">
              {rank > 0 ? `رتبه‌ت توی جدول · ${fa(rank)}` : 'رتبه‌ت هنوز مشخص نیست.'}
            </p>
          </div>
          <div className="actor panic" id="finish-face" aria-hidden="true" />
        </header>
        {lossReason && <p id="outcome">{lossReason}</p>}

        <div id="numbers">
          <span>
            <b>{fa(wavesPassed)}</b>دور موفق
          </span>
          <span className="winner">
            <b>{fa(finalScore)}</b>امتیاز
          </span>
          <span>
            <b>{fa(totalOrders)}</b>قوطی ارسالی
          </span>
        </div>
        <div className="wallet">
          <span>
            موجودی <b>{fa(finalMoney)} سکه</b>
          </span>
          <span>
            خرج خریدها <b>{fa(totalInvested)} سکه</b>
          </span>
        </div>

        <form className="record-profile" noValidate onSubmit={handleSubmit}>
          <label htmlFor="gameover-player-name">اسم خودت یا تیمت</label>
          <input
            id="gameover-player-name"
            type="text"
            dir="auto"
            maxLength={32}
            value={draftName}
            aria-invalid={showNameError}
            aria-describedby={showNameError ? 'name-error' : undefined}
            onChange={(event) => {
              setDraftName(event.target.value);
              setJustSaved(false);
            }}
          />
          {showNameError && (
            <p id="name-error" role="alert">
              اسمت یا اسم تیمت رو بنویس.
            </p>
          )}
          <label htmlFor="gameover-player-phone">شمارهٔ موبایل</label>
          <div>
            <input
              dir="ltr"
              id="gameover-player-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              value={draftPhone}
              aria-invalid={showPhoneError}
              aria-describedby={showPhoneError ? 'phone-error' : undefined}
              onChange={(event) => {
                setDraftPhone(event.target.value);
                setJustSaved(false);
              }}
            />
            <button type="submit" disabled={!isDirty} aria-live="polite">
              {justSaved ? (
                <>
                  <Icon name="check" /> ذخیره شد
                </>
              ) : (
                'ذخیره'
              )}
            </button>
          </div>
          {showPhoneError && (
            <p id="phone-error" role="alert">
              شماره رو با ۰۹ شروع کن و هر ۱۱ رقم رو بنویس.
            </p>
          )}
        </form>

        <button type="button" id="replay" data-do="replay" className="plate hot" onClick={onPlayAgain}>
          <Icon name="repeat" /> یه بار دیگه
        </button>
        <div className="foot">
          <button type="button" data-do="home" className="plain" onClick={onHome}>
            صفحهٔ اول
          </button>
          <button type="button" data-do="board" className="plain" onClick={onLeaderboard}>
            جدول امتیازها
          </button>
        </div>
      </div>
    </section>
  );
}
