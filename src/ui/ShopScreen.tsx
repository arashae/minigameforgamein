import { useEffect, useRef, useState } from 'react';
import type { GameConfig, RarityId } from '../config/gameConfig';
import { computeShopTotal, cycleTime, extraSecondPrice, getAdaptiveDemandInfo } from '../core/economy';
import type { RunState, ShopState } from '../core/types';
import { formatDecimal, formatMoney, type GameStrings } from '../ports/locale';
import { BoltIcon, CanIcon, CheckIcon, CoinIcon, LockIcon, MachineGlyph, MinusIcon, PlusIcon, UnlockIcon } from './icons';
import { FactoryBackdrop } from './FactoryBackdrop';
import { ShopTutorial, type ShopTutorialStep } from './ShopTutorial';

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
  const [tutStep, setTutStep] = useState<number | null>(() => {
    try {
      return localStorage.getItem('tpf-shop-tutorial-done-v1') ? null : 0;
    } catch {
      return 0;
    }
  });
  const [lockLeftMs, setLockLeftMs] = useState(config.shopLockMs);
  useEffect(() => {
    if (!locked) {
      setLockLeftMs(0);
      return;
    }
    setLockLeftMs(config.shopLockMs);
    const started = Date.now();
    const iv = setInterval(() => {
      setLockLeftMs(Math.max(0, config.shopLockMs - (Date.now() - started)));
    }, 50);
    return () => clearInterval(iv);
  }, [locked, config.shopLockMs]);
  const finishShopTutorial = () => {
    try {
      localStorage.setItem('tpf-shop-tutorial-done-v1', '1');
    } catch {
      // ignore
    }
    setTutStep(null);
  };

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

  const hasTokenOffer = shop.offers.some((o) => o.type === 'output');
  const shopTutorialSteps: ShopTutorialStep[] = [
    {
      targetId: 'shop-summary',
      text: 'مدیر، روز تمام شد و رسیدیم فروشگاه! این بالا می‌بینی فردا چقدر وقت داری و چند سفارش باید تحویل بدهی؛ بر اساس همین خرید کن.',
    },
    {
      targetId: 'shop-money',
      text: 'این پول توست. نکتهٔ مهم: فقط یک ارتقا نخر! تا جایی که پولت اجازه می‌دهد، چند ارتقا را با هم انتخاب کن و یکجا بخر. پولِ خرج‌نشده کارخانه را قوی نمی‌کند.',
    },
    {
      targetId: 'shop-offer-first',
      text: 'هر کارت یک دستگاه را سریع‌تر می‌کند؛ عدد بزرگ یعنی زمان تولید از چقدر به چقدر می‌رسد. هر کارت یک کمیابی دارد: معمولی بیشتر از همه می‌آید، کمیاب کمتر، و افسانه‌ای از همه نادرتر و قوی‌تر است. اول کندترین دستگاه را قوی کن!',
    },
    ...[
          {
            targetId: hasTokenOffer ? 'shop-token' : 'shop-offer-first',
            text: 'این توکن خروجی است، کمیاب‌ترین خرید فروشگاه! هر توکن به‌تنهایی کاری نمی‌کند؛ اما وقتی ۳ توکن جمع کنی، یک دستگاه را انتخاب می‌کنی تا از آن به بعد در هر چرخه ۲ محصول ورودی بگیرد و ۲ محصول خروجی بدهد — برای همیشه. یعنی به ظرفیت آن دستگاه ۱ واحد اضافه می‌شود، بدون اینکه سریع‌تر شود؛ پس حواست باشد دستگاه قبل و بعدش هم بتوانند این حجم را تحمل کنند. اگر دیدی‌اش، از دستش نده!',
          },
        ],
    {
      targetId: 'shop-time',
      text: 'با این هم می‌توانی برای همیشه به هر روزت ثانیه اضافه کنی؛ وقت بیشتر یعنی سفارش بیشتر. قیمت هر ثانیهٔ بعدی کمی بیشتر می‌شود.',
    },
    {
      targetId: 'shop-footer',
      text: 'هرچه خواستی انتخاب کن، بعد دکمهٔ خرید را بزن. اگر کارتی را امروز نمی‌خواهی ولی فردا لازمش داری، با قفل نگهش دار تا در فروشگاه بعدی هم بماند. موفق باشی، مدیر!',
    },
  ];

  return (
    <section
      dir="rtl"
      className="relative flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-[#72001D] pt-[calc(env(safe-area-inset-top,0px)+14px)] text-[#FDFDFD]"
      aria-labelledby="shop-title"
    >
      <FactoryBackdrop variant="dark" />
      {/* Fixed Header + Balance Summary */}
      <div className="tpf-rise-in relative z-[1] shrink-0 px-4 max-[360px]:px-3">
        <header className="flex items-start justify-between gap-3">
          <h1
            id="shop-title"
            ref={headingRef}
            tabIndex={-1}
            className="tpf-display text-[clamp(22px,6.8vw,28px)] text-[#FDFDFD]"
          >
            {strings.shop.waveComplete(run.wave)}
          </h1>
          <button
            type="button"
            onClick={() => setTutStep(0)}
            className="mt-1 shrink-0 rounded-full border border-white/35 bg-white/[0.07] px-3 py-1.5 text-[11.5px] font-extrabold text-white backdrop-blur-sm transition-transform active:scale-95"
          >
            آموزش فروشگاه
          </button>
        </header>

        {/* Next day summary: time + orders */}
        <div id="shop-summary" className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="flex items-center gap-2.5 rounded-[16px] border border-white/15 bg-white/[0.07] px-3.5 py-2.5 backdrop-blur-sm">
            <svg aria-hidden="true" viewBox="0 0 24 36" className="h-[30px] w-[20px] shrink-0">
              <path d="M2 3h20l-8 15 8 15H2l8-15Z" fill="rgba(255,215,94,0.25)" stroke="#FFD75E" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
            <span className="min-w-0">
              <span className="block text-[9.5px] font-bold text-[#E4CBD2]">زمان روز {nextWave}</span>
              <b dir="ltr" translate="no" className="tpf-num block text-left text-[19px] font-extrabold leading-[1.2] text-white">
                {nextWaveDuration} ثانیه
              </b>
            </span>
          </div>
          <div className="flex items-center gap-2.5 rounded-[16px] border border-white/15 bg-white/[0.07] px-3.5 py-2.5 backdrop-blur-sm">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-white/10">
              <CanIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[9.5px] font-bold text-[#E4CBD2]">سفارش روز {nextWave}</span>
              <b dir="ltr" translate="no" className="tpf-num block text-left text-[19px] font-extrabold leading-[1.2] text-white">
                {forecastQuota}
              </b>
            </span>
          </div>
        </div>

        {/* Player money */}
        <div id="shop-money" className="mt-2.5 flex items-center justify-between gap-3 rounded-[16px] bg-[#FDFDFD] px-4 py-2.5 text-[#292929] shadow-[0_10px_28px_rgba(0,0,0,0.22)]">
          <span className="flex items-center gap-2.5">
            <CoinIcon className="h-6 w-6" />
            <span className="text-[11px] font-bold text-[#5C5C5C]">{strings.shop.yourMoney}</span>
          </span>
          <span className="flex items-baseline gap-2">
            <b key={remaining} dir="ltr" translate="no" className="tpf-num tpf-hud-bump text-[22px] font-extrabold leading-tight text-[#72001D]">
              {formatMoney(run.money)}
            </b>
            {total > 0 && (
              <span dir="ltr" translate="no" className="tpf-num text-[12px] font-bold text-[#5C5C5C]">
                → {formatMoney(remaining)}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Scrollable Middle Region: Offers + Permanent Time + Next-Wave Preview */}
      <div className="relative z-[1] min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6 max-[360px]:px-3">
        <div className="grid gap-2">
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
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-[12px] border-[1.5px] text-[15px] transition-colors active:scale-95 ${
                    isOfferLocked
                      ? 'border-[#C50032] bg-[#C50032] text-white'
                      : 'border-[#E3C7CE] bg-[#FDFDFD] text-[#72001D]'
                  }`}
                >
                  {isOfferLocked ? <LockIcon className="h-5 w-5" /> : <UnlockIcon className="h-5 w-5" />}
                </button>
              );

              if (offer.type === 'output') {
                return (
                  <div
                    key={`output-${resolvedSlot}`}
                    id="shop-token"
                    style={{ animationDelay: `${idx * 0.09}s` }}
                    className={`tpf-shop-card-in flex items-stretch gap-1.5 rounded-[16px] transition-opacity ${
                      selected ? 'opacity-55' : ''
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
                      className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[16px] bg-[#FDFDFD] px-3 py-2.5 text-start text-[#292929] shadow-[0_2px_8px_rgba(0,0,0,0.12)] transition-transform active:scale-[0.99] disabled:opacity-55 ${
                        'border border-transparent'
                      }`}
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center text-[#E8A90C]">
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
                      <span key={String(selected)} className="flex h-[30px] shrink-0 items-center">
                        {selected ? (
                          <span className="tpf-tag-pop inline-flex h-[30px] items-center gap-1 rounded-full bg-[#4CAF50] px-2.5 text-[11px] font-extrabold leading-none text-white">
                            <CheckIcon className="h-3.5 w-3.5" />
                            <span>{strings.shop.selected}</span>
                          </span>
                        ) : (
                          <span dir="ltr" className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-[#FFF6D6] px-2.5 leading-none">
                            <CoinIcon className="h-4 w-4" />
                            <b translate="no" className="tpf-num text-[14px] font-extrabold text-[#72001D]">
                              {formatMoney(offer.price)}
                            </b>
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
                  id={idx === 0 ? 'shop-offer-first' : undefined}
                  style={{ animationDelay: `${idx * 0.09}s` }}
                  className={`tpf-shop-card-in flex items-stretch gap-1.5 rounded-[16px] transition-opacity ${
                    selected ? 'opacity-55' : ''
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
                    className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[16px] bg-[#FDFDFD] px-3 py-2.5 text-start text-[#292929] shadow-[0_2px_8px_rgba(0,0,0,0.12)] transition-transform active:scale-[0.99] disabled:opacity-55 ${
                      'border border-transparent'
                    }`}
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center" style={{ color: station.color }}>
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
                      <span className="mt-1 block text-[16px] font-black leading-tight text-[#72001D] tabular-nums">
                        {formatDecimal(cycleTime(offer.stationIndex, currentLv, config))} ثانیه ← {formatDecimal(cycleTime(offer.stationIndex, targetLv, config))} ثانیه
                      </span>
                    </span>

                    <span key={String(selected)} className="flex h-[30px] shrink-0 items-center">
                        {selected ? (
                        <span className="tpf-tag-pop inline-flex h-[30px] items-center gap-1 rounded-full bg-[#4CAF50] px-2.5 text-[11px] font-extrabold leading-none text-white">
                            <CheckIcon className="h-3.5 w-3.5" />
                          <span>{strings.shop.selected}</span>
                          </span>
                        ) : (
                        <span dir="ltr" className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-[#FFF6D6] px-2.5 leading-none">
                            <CoinIcon className="h-4 w-4" />
                            <b translate="no" className="tpf-num text-[14px] font-extrabold text-[#72001D]">
                              {formatMoney(offer.price)}
                            </b>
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

        {/* Buy time: hourglass + price tag + stepper, minimal text */}
        <section id="shop-time" className="mt-2.5 flex items-center justify-between gap-3 rounded-[16px] bg-[#FDFDFD] px-3.5 py-2.5 text-[#292929] shadow-[0_2px_8px_rgba(0,0,0,0.1)]">
          <span className="flex items-center gap-2.5">
            <svg key={shop.seconds} aria-hidden="true" viewBox="0 0 24 36" className="tpf-hourglass-flip h-[30px] w-[20px] shrink-0">
              <path d="M2 3h20l-8 15 8 15H2l8-15Z" fill="rgba(232,169,12,0.18)" stroke="#72001D" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
            <span dir="ltr" className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-[#FFF6D6] px-2.5 leading-none">
              <CoinIcon className="h-4 w-4" />
              <b translate="no" className="tpf-num text-[14px] font-extrabold text-[#72001D]">
                {formatMoney(nextSecPrice)}
              </b>
              <span className="text-[11px] font-bold text-[#5C5C5C]">/ +1 ثانیه</span>
            </span>
          </span>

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
            <b key={shop.seconds} dir="ltr" translate="no" className="tpf-hud-bump min-w-[84px] px-1 text-center text-[14px] font-extrabold whitespace-nowrap text-[#72001D]">
              +{shop.seconds} ثانیه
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
              className="grid h-10 w-10 place-items-center rounded-full bg-[#72001D] text-white transition-transform active:scale-95 disabled:opacity-35"
            >
              <PlusIcon />
            </button>
          </div>
        </section>

      </div>

      {/* One merged button: buy when something is selected, continue
          otherwise; the pre-buy countdown fills it while locked. */}
      <footer id="shop-footer" className="relative z-[1] shrink-0 border-t border-white/15 bg-[#72001D]/90 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] backdrop-blur-md max-[360px]:px-3">
        <button
          type="button"
          disabled={locked || remaining < 0}
          onClick={(e) => {
            if (onShopInput && !onShopInput(e.nativeEvent.isTrusted)) return;
            if (total > 0) onConfirm();
            else onSkip();
          }}
          className={`relative w-full min-h-[52px] overflow-hidden rounded-full bg-[#C50032] text-[#FFFFFF] text-[15px] font-extrabold uppercase shadow-[0_4px_14px_rgba(0,0,0,0.22)] transition-transform active:scale-[0.98] disabled:shadow-none ${total > 0 && !locked ? 'tpf-buy-pulse' : ''}`}
        >
          {locked && (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 bg-white/25 transition-[width] duration-75 ease-linear"
              style={{ width: `${(1 - lockLeftMs / config.shopLockMs) * 100}%` }}
            />
          )}
          <span className="relative">
            {locked
              ? `چند لحظه صبر کن… ${(lockLeftMs / 1000).toFixed(1)}`
              : total > 0
                ? strings.shop.buyFor(formatMoney(total))
                : 'ادامه'}
          </span>
        </button>
      </footer>
      {tutStep !== null && (
        <ShopTutorial
          steps={shopTutorialSteps}
          stepIndex={tutStep}
          onNext={() =>
            tutStep >= shopTutorialSteps.length - 1 ? finishShopTutorial() : setTutStep(tutStep + 1)
          }
          onSkip={finishShopTutorial}
        />
      )}
    </section>
  );
}
