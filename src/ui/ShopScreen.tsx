import { useEffect, useRef } from 'react';
import type { GameConfig, RarityId } from '../config/gameConfig';
import { computeShopTotal, cycleTime, extraSecondPrice, getAdaptiveDemandInfo } from '../core/economy';
import type { RunState, ShopState } from '../core/types';
import { formatDecimal, formatMoney, type GameStrings } from '../ports/locale';
import { BoltIcon, BrandMark, CheckIcon, MachineGlyph, MinusIcon, PlusIcon } from './icons';
import { FactoryBackdrop } from './FactoryBackdrop';

interface ShopScreenProps {
  config: GameConfig;
  strings: GameStrings;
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
  const nextSecPrice = extraSecondPrice(run.bonusTime, shop.seconds, config);
  const nextWave = run.wave + 1;
  const nextWaveDuration = config.baseWaveTime + run.bonusTime + shop.seconds;

  // Post-purchase adaptive quota forecast
  const previewLevels: [number, number, number, number] = [...run.levels];
  let outSelected = false;
  for (const idx of shop.selected) {
    const o = shop.offers[idx];
    if (!o) continue;
    if (o.type === 'output') outSelected = true;
    else previewLevels[o.stationIndex] = Math.min(config.maxLevel, previewLevels[o.stationIndex] + o.levelsGained);
  }
  const previewTokens = Math.min(3, run.outputTokens + (outSelected ? 1 : 0));
  const forecastQuota =
    getAdaptiveDemandInfo(
      nextWave,
      previewLevels,
      run.bonusTime + shop.seconds,
      run.outputBonus,
      run.lastProduced,
      run.seed,
      config,
    ).quota || nextWaveQuota;

  return (
    <section
      dir="rtl"
      className="relative flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-[#72001D] pt-[calc(env(safe-area-inset-top,0px)+14px)] text-[#FDFDFD]"
      aria-labelledby="shop-title"
    >
      <FactoryBackdrop variant="dark" />
      {/* Fixed Header + Balance Summary */}
      <div className="relative z-[1] shrink-0 px-4 max-[360px]:px-3">
        <header>
          <div className="mb-1.5 flex items-center gap-2 text-[#E4CBD2]">
            <BrandMark className="h-[20px] w-[14px]" />
            <span className="text-[11px] font-bold">{strings.brand.gameHeaderTitle} · {strings.brand.gameHeaderSub}</span>
          </div>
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
          <span className="mt-0.5 block w-fit text-[12px] text-[#E4CBD2]">
            {strings.shop.subtitle}
          </span>
        </header>

        <div className="mt-3 flex items-center justify-between gap-3 rounded-[18px] border border-white/40 bg-white/95 px-4 py-2.5 text-[#292929] shadow-[0_12px_32px_rgba(0,0,0,0.25)] backdrop-blur-md">
          <div className="text-start">
            <span className="block text-[10px] font-bold uppercase text-[#5C5C5C]">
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
      <div className="relative z-[1] min-h-0 flex-1 overflow-y-auto px-4 pt-3.5 pb-6 max-[360px]:px-3">
        <p className="mb-2.5 flex items-center gap-2 text-[11px] font-extrabold text-[#E4CBD2]"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#FFD75E]" />
          {strings.shop.pickUpgrades}
        </p>

        <div className="flex gap-2.5">
          {shop.offers.length === 0 ? (
            <p className="my-1 text-[12px] text-[#E4CBD2]">{strings.shop.allMaxed}</p>
          ) : (
            shop.offers.map((offer, idx) => {
              const selected = shop.selected.has(idx);
              const unaffordable = !selected && offer.price > remaining;
              const disabled = locked || unaffordable;
              const slotIdx = run.offerSlots.indexOf(offer);
              const resolvedSlot = slotIdx >= 0 ? slotIdx : idx;
              const isOfferLocked = Boolean(run.offerLocks[resolvedSlot]);

              const lockBtn = (
                <button
                  type="button"
                  aria-pressed={isOfferLocked}
                  aria-label={
                    isOfferLocked
                      ? 'باز کردن قفل کارت'
                      : 'قفل کردن کارت برای دور بعد'
                  }
                  disabled={locked}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
                    onToggleLock(resolvedSlot);
                  }}
                  style={{ opacity: 1 }}
                  className={`grid h-11 w-11 shrink-0 place-items-center self-center rounded-[15px] border-[1.5px] text-[15px] transition-all active:scale-95 ${
                    isOfferLocked
                      ? 'border-[#FFD75E] bg-[#FFD75E] text-[#573B00]'
                      : 'border-white/25 bg-white/10 text-white backdrop-blur-sm'
                  }`}
                >
                  {isOfferLocked ? '🔒' : '🔓'}
                </button>
              );

              if (offer.type === 'output') {
                return (
                  <div
                    key={`output-${resolvedSlot}`}
                    style={{ animationDelay: `${idx * 0.09}s` }}
                    className={`tpf-shop-card-in flex items-stretch gap-1.5 rounded-[20px] ${
                      selected ? 'ring-[2.5px] ring-[#FFD75E]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected}
                      onClick={(e) => {
                        if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
                        onToggleOffer(idx);
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[20px] bg-white/[0.97] px-3.5 py-3 text-start text-[#292929] shadow-[0_10px_28px_rgba(0,0,0,0.20)] transition-transform active:scale-[0.99] disabled:opacity-55 ${
                        selected ? 'border-2 border-[#FFD75E]' : 'border border-transparent'
                      }`}
                    >
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[15px] shadow-inner bg-[#FFD75E] text-[#573B00]">
                        <BoltIcon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-[13.5px] font-extrabold text-[#72001D]">
                            توکن خروجی (+۱ تولید)
                          </strong>
                          <span
                            dir="ltr"
                            className="rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-bold text-[#B45309]"
                          >
                            {`توکن ${previewTokens}/3`}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[#5C5C5C]">
                          با ۳ توکن یک دستگاه را انتخاب کن تا هر چرخه +۱ تولید کند.
                        </span>
                      </span>
                      <span className="shrink-0 text-end">
                        <b
                          dir="ltr"
                          translate="no"
                          className="tpf-num block text-[15px] font-extrabold text-[#72001D]"
                        >
                          {formatMoney(offer.price)}
                        </b>
                        {selected && (
                          <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-[#FBEBEF] px-1.5 py-0.5 text-[9.5px] font-bold text-[#C50032]">
                            <CheckIcon className="h-3 w-3" />
                            <span>{strings.shop.selected}</span>
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="flex items-center">{lockBtn}</div>
                  </div>
                );
              }

              const station = config.stations[offer.stationIndex];
              const stationName = strings.stations[offer.stationIndex];
              const currentLv = run.levels[offer.stationIndex];
              const targetLv = currentLv + offer.levelsGained;
              const rarityStyle = RARITY_STYLES[offer.rarity.id];
              const rarityLabel = strings.rarities[offer.rarity.id];

              return (
                <div
                  key={`lvl-${resolvedSlot}-${offer.stationIndex}`}
                  style={{ animationDelay: `${idx * 0.09}s` }}
                  className={`tpf-shop-card-in flex items-stretch gap-1.5 rounded-[20px] ${
                    selected ? 'ring-[2.5px] ring-[#FFD75E]' : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={(e) => {
                      if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
                      onToggleOffer(idx);
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[20px] bg-white/[0.97] px-3.5 py-3 text-start text-[#292929] shadow-[0_10px_28px_rgba(0,0,0,0.20)] transition-transform active:scale-[0.99] disabled:opacity-55 ${
                      selected ? 'border-2 border-[#FFD75E]' : 'border border-transparent'
                    }`}
                  >
                    <span
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-[15px] shadow-inner text-white"
                      style={{ backgroundColor: station.color }}
                    >
                      <MachineGlyph art={station.art} className="h-7 w-7" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-[13.5px] font-extrabold text-[#292929]">
                          {stationName}
                        </strong>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                          style={{ color: rarityStyle.text, backgroundColor: rarityStyle.bg }}
                        >
                          {rarityLabel}
                        </span>
                      </span>
                      <span
                        dir="ltr"
                        className="mt-0.5 block text-[11px] font-semibold text-[#5C5C5C] tabular-nums"
                      >
                        Lv.{currentLv} → Lv.{targetLv} ({formatDecimal(cycleTime(offer.stationIndex, currentLv, config))}s → {formatDecimal(cycleTime(offer.stationIndex, targetLv, config))}s)
                      </span>
                      <span dir="ltr" aria-hidden="true" className="mt-1.5 flex gap-1">
                        {Array.from({ length: config.maxLevel }, (_, i) => (
                          <span
                            key={i}
                            className={`h-1.5 flex-1 rounded-full ${
                              i < currentLv
                                ? 'bg-[#72001D]'
                                : i < targetLv
                                  ? 'bg-[#FFD75E]'
                                  : 'bg-[#EFE5E7]'
                            }`}
                          />
                        ))}
                      </span>
                    </span>

                    <span className="shrink-0 text-end">
                      <b
                        dir="ltr"
                        translate="no"
                        className="tpf-num block text-[15px] font-extrabold text-[#72001D]"
                      >
                        {formatMoney(offer.price)}
                      </b>
                      {selected && (
                        <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-[#FBEBEF] px-1.5 py-0.5 text-[9.5px] font-bold text-[#C50032]">
                          <CheckIcon className="h-3 w-3" />
                          <span>{strings.shop.selected}</span>
                        </span>
                      )}
                    </span>
                  </button>
                  <div className="flex items-center">{lockBtn}</div>
                </div>
              );
            })
          )}
        </div>

        {/* Permanent Time Stepper */}
        <section className="mt-3 rounded-[20px] bg-white/[0.97] px-3.5 py-3 text-[#292929] shadow-[0_10px_28px_rgba(0,0,0,0.20)]">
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
                onClick={(e) => {
                  if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
                  onAdjustSeconds(-1);
                }}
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
                onClick={(e) => {
                  if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
                  onAdjustSeconds(1);
                }}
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
            <p className="rounded-[16px] border border-white/15 bg-white/[0.07] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#F5E8EC] tabular-nums backdrop-blur-sm">
              {strings.shop.nextWavePreview(
                nextWave,
                forecastQuota,
                nextWaveDuration,
                formatMoney(config.extraReward),
              )}
            </p>
          )}
        </div>
      </div>

      {/* Anchored Non-Overlapping Footer */}
      <footer className="relative z-[1] shrink-0 border-t border-white/15 bg-[#72001D]/90 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] backdrop-blur-md max-[360px]:px-3">
        <div className="grid gap-2">
          <button
            type="button"
            disabled={locked || total <= 0 || remaining < 0}
            onClick={(e) => {
              if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
              onConfirm();
            }}
            className="min-h-[52px] flex-1 rounded-full bg-[#C50032] text-[#FFFFFF] text-[15px] font-extrabold shadow-[0_10px_26px_rgba(197,0,50,0.45)] transition-transform active:scale-[0.98] disabled:bg-white/15 disabled:text-white/50 disabled:shadow-none"
          >
            {strings.shop.buyFor(formatMoney(total))}
          </button>

          <button
            type="button"
            disabled={locked}
            onClick={(e) => {
              if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
              onSkip();
            }}
            className="min-h-[52px] w-[104px] shrink-0 rounded-full border-[1.5px] border-white/50 bg-transparent text-[#FFFFFF] text-[14px] font-extrabold transition-colors hover:bg-white/10 active:scale-[0.98] disabled:opacity-45"
          >
            {strings.shop.skip}
          </button>
        </div>
      </footer>
    </section>
  );
}
