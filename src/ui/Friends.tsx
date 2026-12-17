import { useEffect, useRef, useState } from 'react';
import { QUICK_WAVES } from '../core/quick';
import { code, parse, compare, invite, scores, type saveQuick, type Target } from '../ports/challenges';
import { fa } from './gameHints';
import { Icon, RobiDialog } from './RobiArt';

type Close = { onClose: () => void };
const tally = (r: Target) => fa(r.waves) + ' دور و ' + fa(r.orders) + ' قوطی';

export function shortfall(missing: number) {
  return missing === 1 ? 'فقط یه قوطی کم داشتیم!' : 'برای سفارش آخر ' + fa(missing) + ' قوطی کم داشتیم.';
}

export function Join({
  initial,
  onAccept,
  onClose,
}: Close & { initial: string; onAccept: (t: Target) => void }) {
  const [raw, setRaw] = useState(initial);
  const target = parse(raw);
  return (
    <RobiDialog title="چالش دوستت" onClose={onClose}>
      <form
        id="join"
        onSubmit={(e) => {
          e.preventDefault();
          if (target) onAccept(target);
        }}
      >
        <label htmlFor="code">کد یا پیام دوستت رو اینجا بذار.</label>
        <input
          id="code"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          dir="ltr"
          maxLength={1500}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="target"
        />
        <p id="target" role="status">
          {target
            ? 'دوستت ' + tally(target) + ' ثبت کرده.'
            : raw.trim()
              ? 'این کد رو نمی‌شناسم. یه بار دیگه از روی پیام کپی کن.'
              : ''}
        </p>
        <button className="plate hot" data-do="accept" disabled={!target}>
          بریم رکوردش رو بزنیم!
        </button>
      </form>
    </RobiDialog>
  );
}

export function Records({ onClose, onRanked }: Close & { onRanked?: () => void }) {
  const [period, setPeriod] = useState<'all' | 'week' | 'today'>('all');
  const rows = scores(period);
  return (
    <RobiDialog title="رکوردهای چالش سریع" onClose={onClose}>
      <p className="fine">۵۰ بازی آخر روی این دستگاه</p>
      <div className="tabs periods">
        {(['all', 'week', 'today'] as const).map((key, i) => (
          <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>
            {['همه', 'این هفته', 'امروز'][i]}
          </button>
        ))}
      </div>
      {rows.length ? (
        <div className="ranks">
          {rows.map((r, i) => (
            <div key={i}>
              <b>{fa(i + 1)}</b>
              <span>{tally(r)}</span>
              <time>
                {new Date(r.date).toLocaleDateString('fa-IR', { day: 'numeric', month: 'short' })}
              </time>
            </div>
          ))}
        </div>
      ) : (
        <p>
          {period === 'all'
            ? 'چالش اولت که تموم بشه، نتیجه‌ش میاد اینجا.'
            : period === 'today'
              ? 'امروز هنوز بازی نکردی.'
              : 'این هفته هنوز بازی نکردی.'}
        </p>
      )}
      {onRanked && (
        <button className="plate gold" data-do="ranked" onClick={onRanked}>
          <Icon name="trophy" />
          جدول امتیازهای بقا
        </button>
      )}
    </RobiDialog>
  );
}

function Invitation({ record, onClose }: Close & { record: Target }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');
  const message = invite(record, location.href);
  const manual = () => {
    area.current?.focus();
    area.current?.select();
    setStatus('پیام آماده‌ست. متن انتخاب‌شده رو کپی کن.');
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setStatus('کپی شد! حالا برای دوستت بفرست.');
    } catch {
      manual();
    }
  }
  return (
    <RobiDialog title="نوبت رفیقته!" onClose={onClose}>
      <b id="token" dir="ltr">
        {code(record)}
      </b>
      <textarea ref={area} id="message" aria-label="متن دعوت" readOnly value={message} />
      <button className="plate gold" data-do="copy" onClick={copy}>
        <Icon name="copy" />
        کپی پیام
      </button>
      {typeof navigator.share === 'function' && (
        <button
          className="plain"
          data-do="share"
          onClick={() =>
            navigator.share({ text: message }).catch((err) => {
              if (err.name !== 'AbortError') manual();
            })
          }
        >
          فرستادن برای دوست
        </button>
      )}
      <p id="copy-status" role="status">
        {status}
      </p>
    </RobiDialog>
  );
}

interface ResultProps {
  result: ReturnType<typeof saveQuick>;
  target?: Target;
  shortBy: number;
  onReplay: () => void;
  onNew: () => void;
  onHome: () => void;
}
export function QuickResult({ result, target, shortBy, onReplay, onNew, onHome }: ResultProps) {
  const { record, personal, stored, best } = result;
  const [dialog, setDialog] = useState<'invite' | 'records' | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const won = record.waves === QUICK_WAVES;
  const vs = target ? compare(record, target) : 0;
  const headline = target
    ? vs < 0
      ? 'رکورد دوستت رو زدی!'
      : vs === 0
        ? 'مساوی شدین!'
        : 'این بار دوستت برد!'
    : won
      ? personal
        ? 'رکورد خودت رو زدی!'
        : 'سه دور، سه برد!'
      : 'وقت تموم شد!';
  const outcome = target
    ? 'نتیجهٔ دوستت · ' + tally(target)
    : won
      ? record.orders < 23
        ? 'دفعهٔ بعد می‌رسیم به ۲۳ قوطی؟'
        : 'با این فرمون باید یه وانت دیگه بگیریم!'
      : shortfall(shortBy);
  const close = () => setDialog(null);
  return (
    <section className="screen paper-scene" id="result">
      <div className="sheet receipt">
        <div
          aria-hidden="true"
          className={'actor ' + (won ? (vs > 0 ? 'point' : 'joy') : personal ? 'happy' : 'panic')}
          id="finish-face"
        />
        <h2 id="final-title" ref={title} tabIndex={-1}>
          {headline}
        </h2>
        <p id="outcome">{outcome}</p>
        <div id="numbers">
          <span>
            <b>{fa(record.waves)}</b>دور موفق
          </span>
          <span className="winner">
            <b>{fa(record.orders)}</b>قوطی ارسالی
          </span>
          <span>
            <b>{fa(record.money)}</b>سکه
          </span>
        </div>
        <p id="best">
          {personal && (!won || target) ? 'رکورد تازه! ' : ''}بهترین نتیجهٔ{' '}
          {stored ? 'این دستگاه' : 'این نوبت بازی'} · {tally(best)}
        </p>
        <button className="plate gold" data-do="invite" onClick={() => setDialog('invite')}>
          <Icon name="ticket" />
          دعوت از دوست
        </button>
        <button className="plate hot" data-do="replay" id="replay" onClick={onReplay}>
          <Icon name="repeat" />
          تکرار همین چالش
        </button>
        <button className="plain" data-do="new" id="fresh" onClick={onNew}>
          چالش تازه
        </button>
        <div className="foot">
          <button className="plain" data-do="home" onClick={onHome}>
            صفحهٔ اول
          </button>
          <button className="plain" data-do="board" onClick={() => setDialog('records')}>
            رکوردهای من
          </button>
        </div>
      </div>
      {dialog === 'invite' && <Invitation record={record} onClose={close} />}
      {dialog === 'records' && <Records onClose={close} />}
    </section>
  );
}
