import { useEffect, useRef, type MouseEvent } from 'react';
import type { GameConfig } from '../config/gameConfig';
import { computeShopTotal, cycleTime, extraSecondPrice } from '../core/economy';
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

  // Keep a single trust check per action, including keyboard activation.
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
              چی بخریم؟
            </h2>
            <p id="earned">
              دور {fa(run.wave)} · {fa(quota)} تا خواستن، {fa(delivered)} تا فرستادی!
            </p>
            <p>تا اینجا {fa(run.totalEarned)} سکه درآوردی.</p>
          </div>
          <div className="actor joy" aria-hidden="true" />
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
          {shop.offers.map(({ stationIndex, levelsGained, rarity, price }, index) => {
            const from = run.levels[stationIndex];
            const to = from + levelsGained;
            const selected = shop.selected.has(index);
            const speed = (level: number) => fa(cycleTime(stationIndex, level, config));
            return (
              <button
                key={stationIndex}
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
          دور {fa(run.wave + 1)} باید {fa(nextWaveQuota)} قوطی توی {fa(config.baseWaveTime + bonus)}{' '}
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
