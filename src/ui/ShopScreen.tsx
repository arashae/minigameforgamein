import { useEffect, useRef, type MouseEvent } from 'react';
import type { GameConfig } from '../config/gameConfig';
import { computeShopTotal, cycleTime, extraSecondPrice, getAdaptiveDemandInfo } from '../core/economy';
import type { RunState, ShopState } from '../core/types';
import type { LocaleStrings } from '../ports/locale';
import { Icon, Piece } from './RobiArt';
import './records.css';

interface ShopScreenProps {
  config: GameConfig;
  strings: LocaleStrings;
  run: RunState;
  shop: ShopState;
  delivered: number;
  quota: number;
  nextWaveQuota: number;
  locked: boolean;
  onToggleOffer: (index: number) => void;
  onToggleLock: (slotIndex: number) => void;
  onAdjustSeconds: (delta: -1 | 1) => void;
  onConfirm: () => void;
  onSkip: () => void;
  onShopInput?: (isTrusted: boolean) => boolean;
}

const fa = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format;

export function ShopScreen({
  config,
  strings,
  run,
  shop,
  delivered,
  quota,
  nextWaveQuota,
  locked,
  onToggleOffer,
  onToggleLock,
  onAdjustSeconds,
  onConfirm,
  onSkip,
  onShopInput,
}: ShopScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const total = computeShopTotal(shop, run.bonusTime, config);
  const remaining = run.money - total;
  const nextPrice = extraSecondPrice(run.bonusTime, shop.seconds, config);
  const bonus = run.bonusTime + shop.seconds;
  const atLimit = bonus >= config.timeMax;

  const previewLevels: [number, number, number, number] = [...run.levels];
  let outSelected = false;
  for (const idx of shop.selected) {
    const o = shop.offers[idx];
    if (!o) continue;
    if (o.type === 'output') outSelected = true;
    else previewLevels[o.stationIndex] = Math.min(config.maxLevel, previewLevels[o.stationIndex] + o.levelsGained);
  }
  const forecastQuota = getAdaptiveDemandInfo(
    run.wave + 1,
    previewLevels,
    bonus,
    run.outputBonus,
    run.lastProduced,
    run.seed,
    config,
  ).quota || nextWaveQuota;
  const previewTokens = Math.min(3, run.outputTokens + (outSelected ? 1 : 0));

  function guard(action: () => void) {
    return (event: MouseEvent<HTMLButtonElement>) => {
      if (locked || (onShopInput && !onShopInput(event.nativeEvent.isTrusted))) return;
      action();
    };
  }

  return (
    <section id="shop" className="screen paper-scene" aria-labelledby="shop-title" dir="rtl" lang="fa">
      <div className="sheet">
        <header className="sheet-head">
          <div>
            <h2 id="shop-title" ref={headingRef} tabIndex={-1}>
              فروشگاه بین دورها
            </h2>
            <p id="earned">
              دور {fa(run.wave)} تکمیل شد · {fa(delivered)} از {fa(quota)} قوطی
            </p>
            <p>درآمد کل: {fa(run.totalEarned)} سکه</p>
          </div>
        </header>

        <div className="wallet">
          <span>
            موجودی <b id="funds">{fa(run.money)} سکه</b>
          </span>
          <span>
            بعد از خرید{' '}
            <b id="balance" aria-live="polite">
              {fa(remaining)} سکه
            </b>
          </span>
        </div>

        <div id="offers" role="group" aria-label="ارتقای دستگاه‌ها">
          {!shop.offers.length && <p>همهٔ دستگاه‌ها به آخرین سطح رسیدن!</p>}
          {shop.offers.map((offer, index) => {
            const selected = shop.selected.has(index);
            const slotIdx = run.offerSlots.indexOf(offer);
            const resolvedSlot = slotIdx >= 0 ? slotIdx : index;
            const isOfferLocked = Boolean(run.offerLocks[resolvedSlot]);
            const lockBtn = (
              <button
                type="button"
                className="lock-btn"
                data-lock={resolvedSlot}
                aria-pressed={isOfferLocked}
                aria-label={isOfferLocked ? 'باز کردن قفل کارت' : 'قفل کردن کارت برای دور بعد'}
                disabled={locked}
                onClick={guard(() => onToggleLock(resolvedSlot))}
              >
                {isOfferLocked ? '🔒' : '🔓'}
              </button>
            );

            if (offer.type === 'output') {
              return (
                <div key={`output-${index}`} className="offer-wrap" data-selected={selected}>
                  <button
                    type="button"
                    className="offer epic"
                    data-offer={index}
                    aria-pressed={selected}
                    disabled={locked || (!selected && offer.price > remaining)}
                    onClick={guard(() => onToggleOffer(index))}
                  >
                    <span className="tok-badge">⚡</span>
                    <span className="info">
                      ژتون خروجی <em>ظرفیت دسته‌ای</em>
                      <small>با ۳ ژتون، تولید یک دستگاه دوبرابر می‌شه · ژتون {fa(previewTokens)}/۳</small>
                    </span>
                    <span className="price">
                      {fa(offer.price)}
                      <Icon name="coin" />
                      <span className="sr-only"> سکه</span>
                      <Icon name="check" />
                    </span>
                  </button>
                  {lockBtn}
                </div>
              );
            }

            const { stationIndex, levelsGained, rarity, price } = offer;
            const from = run.levels[stationIndex];
            const to = from + levelsGained;
            const speed = (level: number) => fa(cycleTime(stationIndex, level, config));
            return (
              <div key={`${stationIndex}-${index}`} className="offer-wrap" data-selected={selected}>
                <button
                  type="button"
                  className={`offer ${rarity.id}`}
                  data-offer={index}
                  aria-pressed={selected}
                  disabled={locked || (!selected && price > remaining)}
                  onClick={guard(() => onToggleOffer(index))}
                >
                  <Piece index={stationIndex} />
                  <span className="info">
                    {strings.stations[stationIndex]} <em>{strings.rarities[rarity.id]}</em>
                    <small>
                      سطح {fa(from)} به {fa(to)} · از {speed(from)} به {speed(to)} ثانیه
                    </small>
                  </span>
                  <span className="price">
                    {fa(price)}
                    <Icon name="coin" />
                    <span className="sr-only"> سکه</span>
                    <Icon name="check" />
                  </span>
                </button>
                {lockBtn}
              </div>
            );
          })}
        </div>

        <div className="moretime">
          <Icon name="clock" />
          <div>
            وقت اضافه برای هر دور
            <small id="second-cost">
              {atLimit ? 'بیشتر از این جا نداره!' : `ثانیهٔ بعدی ${fa(nextPrice)} سکه‌ست.`}
            </small>
          </div>
          <button
            id="plus"
            data-do="plus"
            className="circle"
            type="button"
            aria-label="یک ثانیه بیشتر"
            disabled={locked || atLimit || nextPrice > remaining}
            onClick={guard(() => onAdjustSeconds(1))}
          >
            +
          </button>
          <b id="seconds" aria-live="polite">
            {fa(shop.seconds)}
          </b>
          <button
            id="minus"
            data-do="minus"
            className="circle"
            type="button"
            aria-label="یک ثانیه کمتر"
            disabled={locked || shop.seconds <= 0}
            onClick={guard(() => onAdjustSeconds(-1))}
          >
            −
          </button>
        </div>

        <p id="preview">
          دور {fa(run.wave + 1)} باید {fa(forecastQuota)} قوطی توی {fa(config.baseWaveTime + bonus)}{' '}
          ثانیه بفرستی.
          <small>
            {bonus > 0 && `${fa(bonus)} ثانیه وقت اضافه داری. `}
            هر قوطی اضافه {fa(config.extraReward)} سکه می‌ارزه.
          </small>
        </p>
        <button
          type="button"
          id="buy"
          data-do="buy"
          className="plate hot"
          disabled={locked || total <= 0 || remaining < 0}
          onClick={guard(onConfirm)}
        >
          {locked ? 'یه لحظه…' : total ? `خرید با ${fa(total)} سکه و ادامه` : 'خرید و ادامه'}
        </button>
        <button
          type="button"
          id="skip"
          data-do="skip"
          className="plain"
          disabled={locked}
          onClick={guard(onSkip)}
        >
          بدون خرید می‌رم دور بعد
        </button>
      </div>
    </section>
  );
}
