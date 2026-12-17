import { useEffect, useRef } from 'react';
import type { GameConfig, RarityId } from '../config/gameConfig';
import { computeShopTotal, cycleTime, extraSecondPrice } from '../core/economy';
import type { RunState, ShopState } from '../core/types';
import { formatDecimal, formatMoney, type LocaleStrings } from '../ports/locale';
import { CheckIcon, MachineGlyph, MinusIcon, PlusIcon } from './icons';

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

const RARITY_STYLES: Record<RarityId, { text: string; bg: string }> = {
  common: { text: '#475569', bg: '#F1F5F9' },
  rare: { text: '#1D4ED8', bg: '#EFF6FF' },
  epic: { text: '#B45309', bg: '#FFFBEB' },
};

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
  const nextSecPrice = extraSecondPrice(run.bonusTime, shop.seconds, config);
  const nextWave = run.wave + 1;
  const nextWaveDuration = config.baseWaveTime + run.bonusTime + shop.seconds;

  return (
    <section
      className="flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-[#72001D] pt-[calc(env(safe-area-inset-top,0px)+14px)] text-[#FDFDFD]"
      aria-labelledby="shop-title"
    >
      {/* Fixed Header + Balance Summary */}
      <div className="shrink-0 px-4 max-[360px]:px-3">
        <header>
          <h1
            id="shop-title"
            ref={headingRef}
            tabIndex={-1}
            className="tpf-display text-[clamp(22px,6.8vw,28px)] text-[#FDFDFD]"
          >
            {strings.shop.waveComplete(run.wave)}
          </h1>
          <p className="mt-1 text-[12px] text-[#E4CBD2] tabular-nums">
            {strings.shop.summary(delivered, quota, formatMoney(run.totalEarned))}
          </p>
          <span
            dir={strings.isRtl ? 'rtl' : 'rtl'}
            lang="fa"
            className="tpf-fa mt-0.5 block w-fit text-[12px] text-[#E4CBD2]"
          >
            {strings.shop.secondarySubtitle}
          </span>
        </header>

        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-[16px] bg-[#FDFDFD] px-3.5 py-2 text-[#292929] shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
          <div className="text-start">
            <span className="block text-[10px] font-bold tracking-[0.1em] uppercase text-[#5C5C5C]">
              {strings.shop.yourMoney}
            </span>
            <strong
              dir="ltr"
              translate="no"
              className="tpf-num block text-[22px] font-extrabold leading-tight text-[#72001D]"
            >
              {formatMoney(run.money)}
            </strong>
          </div>
          <div className="text-end text-[11.5px] text-[#5C5C5C]">
            <span>{strings.shop.leftAfterBuying}</span>
            <b
              dir="ltr"
              translate="no"
              className="tpf-num block text-[15px] font-extrabold text-[#72001D]"
            >
              {formatMoney(remaining)}
            </b>
          </div>
        </div>
      </div>

      {/* Scrollable Middle Region: Offers + Permanent Time + Next-Wave Preview */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6 max-[360px]:px-3">
        <p className="mb-2 text-[10.5px] font-bold tracking-[0.12em] uppercase text-[#E4CBD2]">
          {strings.shop.pickUpgrades}
        </p>

        <div className="grid gap-2">
          {shop.offers.length === 0 ? (
            <p className="my-1 text-[12px] text-[#E4CBD2]">{strings.shop.allMaxed}</p>
          ) : (
            shop.offers.map((offer, idx) => {
              const station = config.stations[offer.stationIndex];
              const stationName = strings.stations[offer.stationIndex];
              const currentLv = run.levels[offer.stationIndex];
              const targetLv = currentLv + offer.levelsGained;
              const selected = shop.selected.has(idx);
              const unaffordable = !selected && offer.price > remaining;
              const disabled = locked || unaffordable;
              const rarityStyle = RARITY_STYLES[offer.rarity.id];
              const rarityLabel = strings.rarities[offer.rarity.id];

              return (
                <button
                  key={`${offer.stationIndex}-${offer.rarity.id}-${idx}`}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={(e) => { if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return; onToggleOffer(idx); }}
                  className={`flex min-h-[66px] w-full items-center gap-2.5 rounded-[16px] border-2 px-3 py-2 text-start transition-all ${
                    selected
                      ? 'border-[#C50032] bg-[#FBECEF] text-[#292929] shadow-[0_3px_12px_rgba(197,0,50,0.18)]'
                      : 'border-transparent bg-[#FDFDFD] text-[#292929] hover:bg-white'
                  } disabled:opacity-55`}
                >
                  <span
                    className="tpf-disk-depth grid h-10 w-10 shrink-0 place-items-center rounded-full text-white"
                    style={{ backgroundColor: station.color }}
                  >
                    <MachineGlyph art={station.art} className="w-6 h-6" />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span
                      className="mb-0.5 inline-block rounded px-1.5 py-0.5 text-[9.5px] font-extrabold tracking-[0.06em] uppercase"
                      style={{ color: rarityStyle.text, backgroundColor: rarityStyle.bg }}
                    >
                      {rarityLabel}
                    </span>

                    <b className="flex flex-wrap items-center gap-1 text-[13.5px] leading-snug text-[#292929]">
                      <span>{stationName}</span>
                      <span aria-hidden="true" className="text-[#8E747B]">
                        ·
                      </span>
                      <span dir="ltr" translate="no" className="tpf-num font-bold text-[#72001D]">
                        {strings.shop.levelPrefix} {currentLv} → {targetLv}
                      </span>
                    </b>

                    <small className="block text-[11px] text-[#5C5C5C]">
                      <span dir="ltr" translate="no" className="tpf-num">
                        {formatDecimal(cycleTime(offer.stationIndex, currentLv, config))}s →{' '}
                        {formatDecimal(cycleTime(offer.stationIndex, targetLv, config))}s
                      </span>
                    </small>
                  </span>

                  <span className="ms-auto grid shrink-0 justify-items-end gap-0.5 text-end">
                    <b
                      dir="ltr"
                      translate="no"
                      className="tpf-num text-[15.5px] font-extrabold text-[#72001D]"
                    >
                      {formatMoney(offer.price)}
                    </b>
                    {selected && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold tracking-[0.04em] uppercase text-[#C50032]">
                        <CheckIcon className="h-3 w-3" />
                        <span>{strings.shop.selected}</span>
                      </span>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Permanent Time Stepper */}
        <section className="mt-2.5 rounded-[16px] bg-[#FDFDFD] px-3 py-2.5 text-[#292929] shadow-[0_2px_8px_rgba(0,0,0,0.1)]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 text-start">
              <h2 className="text-[13.5px] font-bold text-[#72001D]">
                {strings.shop.permanentTime}
              </h2>
              <p className="mt-0.5 text-[11.5px] text-[#5C5C5C]">
                {strings.shop.nextSecondLabel}{' '}
                <strong
                  dir="ltr"
                  translate="no"
                  className="tpf-num font-extrabold text-[#72001D]"
                >
                  {formatMoney(nextSecPrice)}
                </strong>
              </p>
            </div>

            <div dir="ltr" className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={locked || shop.seconds <= 0}
                onClick={(e) => { if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return; onAdjustSeconds(-1); }}
                aria-label={strings.shop.removeSecondAria}
                className="grid h-10 w-10 place-items-center rounded-full bg-[#EFE5E7] text-[#72001D] transition-transform active:scale-95 disabled:opacity-35"
              >
                <MinusIcon />
              </button>

              <b
                dir="ltr"
                translate="no"
                className="tpf-num min-w-[78px] text-center text-[11.5px] font-bold text-[#292929]"
              >
                {strings.shop.timeSelectedFormat(shop.seconds, run.bonusTime + shop.seconds)}
              </b>

              <button
                type="button"
                disabled={
                  locked ||
                  run.bonusTime + shop.seconds >= config.timeMax ||
                  nextSecPrice > remaining
                }
                onClick={(e) => { if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return; onAdjustSeconds(1); }}
                aria-label={strings.shop.addSecondAria}
                className="grid h-10 w-10 place-items-center rounded-full bg-[#EFE5E7] text-[#72001D] transition-transform active:scale-95 disabled:opacity-35"
              >
                <PlusIcon />
              </button>
            </div>
          </div>
        </section>

        {/* Next-Wave Preview & 1.5s Unlock Indicator */}
        <div className="mt-3">
          {locked ? (
            <div className="rounded-xl bg-black/20 px-3 py-2">
              <p className="text-[12px] font-medium text-[#F5E8EC]">{strings.shop.unlockNotice}</p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                <div className="tpf-unlock-bar h-full w-full rounded-full bg-[#FFD75E]" />
              </div>
            </div>
          ) : (
            <p className="text-[12px] leading-relaxed text-[#E4CBD2] tabular-nums">
              {strings.shop.nextWavePreview(
                nextWave,
                nextWaveQuota,
                nextWaveDuration,
                formatMoney(config.extraReward),
              )}
            </p>
          )}
        </div>
      </div>

      {/* Anchored Non-Overlapping Footer */}
      <footer className="shrink-0 border-t border-white/15 bg-[#72001D] px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] max-[360px]:px-3">
        <div className="grid gap-2">
          <button
            type="button"
            disabled={locked || total <= 0 || remaining < 0}
            onClick={(e) => { if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return; onConfirm(); }}
            className="w-full min-h-[46px] rounded-full bg-[#C50032] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase shadow-[0_4px_14px_rgba(0,0,0,0.22)] transition-transform active:scale-[0.98] disabled:bg-[#EFE5E7] disabled:text-[#4F4F4F] disabled:shadow-none"
          >
            {strings.shop.buyFor(formatMoney(total))}
          </button>

          <button
            type="button"
            disabled={locked}
            onClick={(e) => { if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return; onSkip(); }}
            className="w-full min-h-[44px] rounded-full border-[1.5px] border-white/80 bg-transparent text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase transition-colors hover:bg-white/10 active:scale-[0.98] disabled:opacity-45"
          >
            {strings.shop.skip}
          </button>
        </div>
      </footer>
    </section>
  );
}
