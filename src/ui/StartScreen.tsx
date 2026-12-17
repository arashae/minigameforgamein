import { useEffect, useRef, useState } from 'react';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS } from '../config/gameConfig';
import { getOrCreateReferralCode, validatePlayerProfile } from '../ports/scoreStore';
import { getStrings } from '../ports/locale';
import type { Target } from '../ports/challenges';
import { Join, Records } from './Friends';
import { Icon, RobiDialog } from './RobiArt';

interface StartScreenProps {
  playerName: string;
  playerPhone: string;
  playerUniversity: string;
  playerMajor: string;
  onPlayerNameChange: (name: string) => void;
  onPlayerPhoneChange: (phone: string) => void;
  onPlayerUniversityChange: (university: string) => void;
  onPlayerMajorChange: (major: string) => void;
  onPlay: () => void;
  onLeaderboard: () => void;
  onQuick: (target?: Target) => void;
  botResetWarning?: boolean;
  showRegistration: boolean;
  onDismissRegistration: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

function Affiliation({
  options,
  label,
  value,
  onChange,
}: {
  options: typeof UNIVERSITY_OPTIONS;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [other, setOther] = useState(!!value && !options.some((o) => o.value === value));
  return (
    <div>
      <label>
        {label} <small>اختیاری</small>
        <select
          value={other ? 'other' : value}
          onChange={(e) => {
            const custom = e.target.value === 'other';
            setOther(custom);
            onChange(custom ? '' : e.target.value);
          }}
        >
          <option value="">انتخاب کن</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.fa}
            </option>
          ))}
          <option value="other">توی فهرست نیست</option>
        </select>
      </label>
      {other && (
        <input
          maxLength={48}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={'نام ' + label}
          placeholder={'نام ' + label}
        />
      )}
    </div>
  );
}

function Registration(p: StartScreenProps) {
  const name = useRef<HTMLInputElement>(null);
  const phone = useRef<HTMLInputElement>(null);
  const [attempted, setAttempted] = useState(false);
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const check = validatePlayerProfile(p.playerName, p.playerPhone, p.playerUniversity, p.playerMajor);
  const copy = getStrings('fa').start;
  async function refer() {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('ref', getOrCreateReferralCode(check.sanitized.phone));
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      setLink(url.href);
    }
  }
  return (
    <form
      id="register"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setAttempted(true);
        if (!check.valid) {
          (check.nameValid ? phone : name).current?.focus();
          return;
        }
        p.onPlay();
      }}
    >
      <p>توی جدول بقا فقط بهترین رکورد هر شماره می‌مونه.</p>
      <label htmlFor="start-player-name">اسم تو یا تیمت</label>
      <input
        id="start-player-name"
        ref={name}
        name="playerName"
        autoComplete="name"
        required
        dir="auto"
        maxLength={32}
        value={p.playerName}
        onChange={(e) => p.onPlayerNameChange(e.target.value)}
        aria-invalid={attempted && !check.nameValid}
        placeholder="مثلاً ته‌دیگ"
      />
      {attempted && !check.nameValid && <small role="alert">{copy.teamNameError}</small>}
      <label htmlFor="start-player-phone">شمارهٔ موبایل</label>
      <input
        id="start-player-phone"
        ref={phone}
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        required
        dir="ltr"
        maxLength={20}
        value={p.playerPhone}
        onChange={(e) => {
          p.onPlayerPhoneChange(e.target.value);
          setLink('');
          setCopied(false);
        }}
        aria-invalid={attempted && !check.phoneValid}
        placeholder="۰۹۱۲۳۴۵۶۷۸۹"
      />
      {attempted && !check.phoneValid && <small role="alert">{copy.phoneError}</small>}
      <div className="affiliations">
        <Affiliation
          options={UNIVERSITY_OPTIONS}
          label="دانشگاه"
          value={p.playerUniversity}
          onChange={p.onPlayerUniversityChange}
        />
        <Affiliation
          options={MAJOR_OPTIONS}
          label="رشته"
          value={p.playerMajor}
          onChange={p.onPlayerMajorChange}
        />
      </div>
      <button className="plate gold" data-do="start-survival" type="submit">
        <Icon name="infinity" />
        شروع بقا
      </button>
      {check.phoneValid && (
        <div className="referral">
          <button type="button" className="plain" onClick={refer}>
            <Icon name="copy" />
            {copied ? 'لینک دعوت کپی شد' : 'کپی لینک دعوت به بقا'}
          </button>
          <p className="fine">
            دوستت با ۱۰ سکهٔ بیشتر شروع می‌کنه. اگه هر دوتون رکورد ثبت کنین، ۱۰۰ امتیاز هم برای توئه.
          </p>
          {link && (
            <input
              dir="ltr"
              aria-label="لینک دعوت به بقا"
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              readOnly
            />
          )}
        </div>
      )}
    </form>
  );
}

type Panel = 'help' | 'registration' | 'join' | 'records' | 'reset';
export function StartScreen(props: StartScreenProps) {
  const [panel, setPanel] = useState<Panel | null>(
    props.botResetWarning ? 'reset' : props.showRegistration ? 'registration' : null,
  );
  const [initial, setInitial] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    function openInvitation() {
      if (!location.hash.startsWith('#c=')) return;
      setInitial(new URLSearchParams(location.hash.slice(1)).get('c') || '');
      setPanel('join');
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    openInvitation();
    window.addEventListener('hashchange', openInvitation);
    return () => window.removeEventListener('hashchange', openInvitation);
  }, []);
  const close = () => {
    setPanel(null);
    props.onDismissRegistration();
  };
  return (
    <section id="home" className="screen">
      <header className="home-head">
        <div className="logo">
          <Icon name="fruit" />
          <span>
            گیمین <b>۸</b>
          </span>
        </div>
        <div className="utilities">
          <button
            className="circle"
            data-do="board"
            aria-label="رکوردها و جدول امتیاز"
            title="رکوردها و جدول امتیاز"
            onClick={() => setPanel('records')}
          >
            <Icon name="trophy" />
          </button>
          <button
            className="circle"
            data-do="help"
            aria-label="راهنمای بازی"
            title="راهنمای بازی"
            onClick={() => setPanel('help')}
          >
            <Icon name="help" />
          </button>
          <button
            className="circle"
            data-do="sound"
            aria-label={props.muted ? 'وصل صدا' : 'قطع صدا'}
            onClick={props.onToggleMute}
          >
            <Icon name={props.muted ? 'muted' : 'sound'} />
          </button>
        </div>
      </header>
      <div className="cover">
        <h1 tabIndex={-1} ref={heading}>
          <span>کارخونهٔ</span>
          <strong>رُبی</strong>
        </h1>
        <div className="hero actor happy" aria-hidden="true" />
        <div className="modes">
          <button className="plate hot" data-do="quick" onClick={() => props.onQuick()}>
            <Icon name="bolt" className="mode-art" />
            <span>
              چالش سریع<small>۳ دور، حدود یک دقیقه</small>
            </span>
            <Icon name="arrow" className="arrow" />
          </button>
          <button className="plate gold" data-do="survival" onClick={() => setPanel('registration')}>
            <Icon name="infinity" className="mode-art" />
            <span>
              بقا<small>چند دور دووم میاری؟</small>
            </span>
            <Icon name="arrow" className="arrow" />
          </button>
          <button
            className="ticket"
            data-do="join"
            onClick={() => {
              setInitial('');
              setPanel('join');
            }}
          >
            <Icon name="ticket" />
            کد چالش دارم
          </button>
        </div>
      </div>
      {panel === 'registration' && (
        <RobiDialog title="رکورد به اسم کی؟" onClose={close}>
          <Registration {...props} />
        </RobiDialog>
      )}
      {panel === 'records' && <Records onClose={close} onRanked={props.onLeaderboard} />}
      {panel === 'join' && <Join onClose={close} initial={initial} onAccept={props.onQuick} />}
      {panel === 'reset' && (
        <RobiDialog title="این دور حساب نشد" onClose={close}>
          <p role="alert">{getStrings('fa').start.botResetWarning}</p>
          <button className="plate hot" onClick={close}>
            باشه
          </button>
        </RobiDialog>
      )}
      {panel === 'help' && (
        <RobiDialog title="چطور بازی کنم؟" onClose={close}>
          <div className="actor point" aria-hidden="true" />
          <div className="instructions">
            <p>با اولین ضربه ساعت راه می‌افته. تا زنگ آخر باید همهٔ قوطی‌های سفارش رو با وانت بفرستی.</p>
            <p>
              گوجه‌ها صف کشیدن؟ بزن روی دیگ تا دو برابر تندتر کار کنه. قوطی‌ها جمع شدن؟ حالا بزن روی
              وانت.
            </p>
            <p>
              هر قوطی ۶ سکه می‌ارزه. سفارش که کامل شد، قوطی‌ای ۹ سکه می‌گیری. بین دورها دستگاه‌ها رو
              ارتقا بده یا وقت اضافه بخر.
            </p>
            <p>
              تو چالش سریع، هر کی دورهای بیشتری رو رد کنه می‌بره. اگه مساوی شدین، قوطی‌ها رو می‌شمریم.
            </p>
            <p>
              تو بقا، تا وقتی به سفارش‌ها برسی بازی ادامه داره. هر دوری که رد کنی خودش ۱۰۰۰ امتیاز داره!
            </p>
          </div>
          <button className="plate hot" onClick={close}>
            گرفتم!
          </button>
        </RobiDialog>
      )}
    </section>
  );
}
