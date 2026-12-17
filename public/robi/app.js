(() => {
  'use strict';
  const F = Factory,
    social = RobiSocial,
    sound = RobiSound;
  const $ = (id) => document.getElementById(id);
  const all = (q) => Array.from(document.querySelectorAll(q));
  const num = new Intl.NumberFormat('fa-IR'),
    decimal = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });
  const fa = (n) => num.format(n);
  const names = ['گوجه', 'دیگ پخت', 'قوطی‌زن', 'وانت'];
  const art = ['hopper', 'kettle', 'press', 'truck'];
  const icon = (name) =>
    '<svg viewBox="0 0 32 32" aria-hidden="true" class="icon"><use href="#i-' + name + '"/></svg>';
  const piece = (i) => '<i class="piece ' + art[i] + '"></i>';
  const set = (element, value) => {
    if (element.textContent !== value) element.textContent = value;
  };
  const playCue = (cue) => sound.play(cue);
  const dialog = $('modal');
  let screen = 'home',
    state,
    target,
    record,
    started = false,
    paused = false,
    seen = false,
    stored = true;
  let lastTime = 0,
    carry = 0,
    shopTimer,
    timerId;
  let picks,
    extra,
    locked,
    priorWaveCash,
    priorSec,
    guidance,
    priorTip,
    boardMode = 'quick',
    period = 'all';
  let returning = false;
  try {
    seen = localStorage.getItem('robi-first-shift') === 'yes';
  } catch {}
  function show(view, focus) {
    screen = view;
    for (const e of all('.screen')) e.hidden = e.id !== view;
    window.scrollTo(0, 0);
    if (focus) $(focus).focus({ preventScroll: true });
    else if (view === 'home') document.querySelector('h1').focus({ preventScroll: true });
  }
  function syncSound() {
    for (const btn of all('[data-do="sound"]')) {
      btn.innerHTML = icon(sound.muted ? 'muted' : 'sound');
      btn.title = sound.muted ? 'وصل صدا' : 'قطع صدا';
      btn.setAttribute('aria-label', btn.title);
    }
  }

  function home() {
    stopClock();
    clearTimeout(shopTimer);
    paused = false;
    state = null;
    target = null;
    record = null;
    if (location.hash.startsWith('#c=')) {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {}
    }
    show('home');
  }
  function buildLine() {
    const station = (i) =>
      '<button class="station s' +
      i +
      '" data-station="' +
      i +
      '" aria-pressed="false"><i class="boost" aria-hidden="true">' +
      icon('bolt') +
      '<bdi dir="ltr">×۲</bdi></i>' +
      piece(i) +
      (i === 1 ? '<i class="steam"></i><i class="steam alt"></i>' : '') +
      '<span class="s-label"><i class="active-gauge"><i></i></i>' +
      names[i] +
      ' <b></b></span></button>';
    const belt = (i) =>
      '<div class="conveyor" aria-hidden="true"><div class="queue">' +
      icon(i ? 'tin' : 'fruit').repeat(5) +
      '</div></div>';
    $('farm').innerHTML = station(0) + station(1) + belt(0);
    $('dock').innerHTML = station(2) + station(3) + belt(1);
  }
  buildLine();
  const stations = all('.station'),
    motors = all('.station .piece'),
    meters = all('.active-gauge i');
  const buffers = [all('#farm .queue svg'), all('#pipe i').reverse(), all('#dock .queue svg')];
  const belts = all('.conveyor'),
    reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function puff(i, word) {
    const old = stations[i].querySelector('.puff');
    if (old) old.remove();
    const node = document.createElement('span');
    node.className = 'puff';
    node.setAttribute('aria-hidden', 'true');
    node.textContent = word;
    stations[i].append(node);
    setTimeout(() => node.remove(), 1010);
  }
  function sparks(i) {
    if (reduce.matches) return;
    for (let k = 0; k < 7; k++) {
      const a = (k * Math.PI * 2) / 7;
      const el = document.createElement('i');
      el.className = 'burst';
      el.style.setProperty('--x', Math.round(Math.cos(a) * 65) + 'px');
      el.style.setProperty('--y', Math.round(Math.sin(a) * 52 - 40) + 'px');
      stations[i].append(el);
      setTimeout(() => el.remove(), 700);
    }
  }
  function suggest(index = -1) {
    stations.forEach((s, i) => s.classList.toggle('hint', i === index));
  }
  function speak(text, mood = 'point', index = -1) {
    set($('line'), text);
    $('foreman').className = 'actor ' + mood;
    suggest(index);
  }
  function start(mode, seed = social.seed(), against = null) {
    target = against;
    state = F.create(mode, seed);
    returning = seen;
    record = null;
    playCue('start');
    openWave();
  }
  function openWave() {
    paused = false;
    started = false;
    carry = 0;
    priorWaveCash = state.money;
    priorSec = state.duration;
    guidance = !returning && state.wave === 1;
    priorTip = '';
    all('.burst,.dust,.puff,.moving').forEach((e) => e.remove());
    $('game-mode').textContent =
      state.mode === 'quick'
        ? target
          ? 'رقابت با دوست · ' + fa(target.orders) + ' قوطی'
          : 'چالش سریع · ' + fa(state.totalOrders) + ' قوطی'
        : 'بقا · ' + fa(state.totalOrders) + ' قوطی';
    $('wave').textContent = 'دور ' + fa(state.wave) + (state.mode === 'quick' ? ' از ۳' : '');
    for (let i = 0; i < 4; i++) {
      stations[i].querySelector('.s-label b').textContent = fa(state.levels[i]);
      stations[i].setAttribute('aria-label', names[i] + '، سطح ' + fa(state.levels[i]));
      motors[i].style.translate = '';
    }
    show('play', 'game-mode');
    if (guidance) speak('من رُبی‌ام! بزن روی گوجه‌ها تا سرعتشون دو برابر بشه.', 'point', 0);
    else
      speak(
        (state.wave === 1 ? 'با یه ضربه شروع کن. ' : '') +
          (F.slots(state.wave) > 1
            ? 'این دور ' + fa(F.slots(state.wave)) + ' دستگاه رو می‌تونی هم‌زمان تندتر کنی.'
            : 'روی هر دستگاه بزنی، سرعتش دو برابر می‌شه.'),
        'point',
      );
    paint(true);
  }
  function hit(i) {
    if (screen !== 'play' || paused || dialog.open || !state || state.phase !== 'playing') return;
    sound.unlock();
    if (!F.toggle(state, i)) {
      playCue('reject');
      speak('اول روی یه دستگاه برقی بزن تا برقش آزاد بشه.', 'panic');
      return;
    }
    const on = state.overclocks.has(i);
    playCue(on ? 'boost' : 'off');
    if (on) sparks(i);
    if (!started) {
      started = true;
      lastTime = performance.now();
      timerId = requestAnimationFrame(frame);
      if (guidance) {
        seen = true;
        try {
          localStorage.setItem('robi-first-shift', 'yes');
        } catch {}
        speak('سفارش ۵ قوطیه. ۷ تا هم می‌تونی بفرستی؟', 'happy');
      } else
        speak('تا زنگ آخر ' + fa(state.quota) + ' قوطی بفرست. هر قوطی اضافه ۹ سکه می‌ارزه!', 'happy');
    } else {
      speak(
        on ? 'سرعت ' + names[i] + ' دو برابر شد!' : 'برق آزاد شد. حالا کجا لازمش داریم؟',
        on ? 'happy' : 'point',
      );
    }
    paint(true);
  }
  // Only animate an item crossing an empty belt when it is handed directly
  // to its downstream station. Other items remain visible in the five slots.
  function handoff(i) {
    if (reduce.matches || state.buffers[i] > 1) return;
    const belt = belts[i / 2];
    if (belt.querySelector('.moving')) return;
    const item = document.createElement('span');
    item.className = 'moving';
    item.innerHTML = icon(i ? 'tin' : 'fruit');
    belt.append(item);
    item.addEventListener('animationend', () => item.remove(), { once: true });
  }
  function eventTip() {
    const s = state,
      age = s.duration - s.timeLeft;
    const sayOnce = (key, ...args) => {
      if (priorTip === key) return;
      priorTip = key;
      speak(...args);
    };
    if (s.delivered >= s.quota) {
      if (s.wave === 1 && s.delivered >= 7)
        sayOnce('seven', 'هفت تا! کلاه منم به افتخارت رفت هوا!', 'joy');
      else sayOnce('quota', 'سفارش رسید! حالا هر قوطی ۹ سکه می‌ارزه.', 'joy');
    } else if (s.timeLeft <= 4) {
      sayOnce('rush', 'هنوز ' + fa(s.quota - s.delivered) + ' قوطی مونده!', 'panic');
    } else if (guidance && (s.buffers[0] === 5 || age >= 9) && !s.overclocks.has(3)) {
      sayOnce(
        'truck',
        s.buffers[0] >= 4
          ? 'گوجه که زیاد داریم! حالا بزن روی وانت.'
          : 'بزن روی وانت تا سفارش زودتر برسه!',
        'point',
        3,
      );
    } else if (guidance && age >= 3 && age < 7) {
      sayOnce('switch', 'برق رو هر وقت خواستی با یه ضربه جابه‌جا کن.', 'point');
    } else if (!guidance && age > 4) {
      const index = s.buffers.findIndex((b, i) => b >= 4 && !s.overclocks.has(i + 1));
      if (index >= 0)
        sayOnce(
          'stuck' + index,
          [
            'گوجه‌ها صف کشیدن. دیگ رو تندتر کن!',
            'رب آماده‌ست. نوبت قوطی‌زنه!',
            'قوطی‌ها موندن رو دستمون. بزن روی وانت!',
          ][index],
          'point',
          index + 1,
        );
      else if (priorTip.startsWith('stuck'))
        sayOnce('clear', 'صف کوتاه‌تر شد! حواست به وانت هم باشه.', 'happy');
    }
  }
  function paint(force) {
    const s = state;
    if (force) {
      set($('money'), fa(s.money));
      set($('orders'), fa(s.delivered) + ' از ' + fa(s.quota));
      $('goal').classList.toggle('met', s.delivered >= s.quota);
      set($('slots'), fa(F.slots(s.wave) - s.overclocks.size) + ' آزاد');
      $('slots').setAttribute(
        'aria-label',
        fa(F.slots(s.wave) - s.overclocks.size) + ' برق آزاد از ' + fa(F.slots(s.wave)),
      );
      for (let i = 0; i < 4; i++) stations[i].setAttribute('aria-pressed', String(s.overclocks.has(i)));
      if (started)
        set(
          $('game-mode'),
          (s.mode === 'quick' ? (target ? 'رقابت · ' : 'چالش سریع · ') : 'بقا · ') +
            fa(s.totalOrders) +
            (target ? ' از ' + fa(target.orders) : '') +
            ' قوطی',
        );
    }
    const time = Math.ceil(s.timeLeft);
    if (force || time !== priorSec) {
      set($('time'), fa(time));
      $('time').setAttribute('aria-label', fa(time) + ' ثانیه مونده');
      $('time').classList.toggle('urgent', time <= 5);
      if (time <= 5 && time > 0 && priorSec !== time) playCue('tick');
      priorSec = time;
    }
    for (let i = 0; i < 4; i++) {
      const m = s.stations[i],
        progress = m.progress / F.cycle(i, s.levels[i]);
      stations[i].classList.toggle('busy', m.busy);
      meters[i].style.transform = 'scaleX(' + progress + ')';
      if (i < 3) buffers[i].forEach((node, j) => node.classList.toggle('filled', j < s.buffers[i]));
      if (!reduce.matches) {
        if (i === 3)
          motors[i].style.translate =
            (m.busy ? Math.sin(progress * Math.PI) * 8 : 0) +
            'px ' +
            (m.busy ? -Math.abs(Math.sin(progress * Math.PI * 5)) * 2 : 0) +
            'px';
        else if (i === 2)
          motors[i].style.translate = '0 ' + (m.busy ? 7 * Math.pow(progress, 4) : 0) + 'px';
        else motors[i].style.translate = (m.busy ? Math.sin(4 * Math.PI * progress) * 1.4 : 0) + 'px 0';
        if (i === 0 || i === 2)
          belts[i / 2].style.backgroundPosition = (i === 0 ? -1 : 1) * progress * 1.35 + 'em 0';
      }
    }
  }
  function stopClock() {
    cancelAnimationFrame(timerId);
    timerId = 0;
  }
  function frame(t) {
    const s = state;
    if (!s || screen !== 'play' || !started || paused || s.phase !== 'playing') return;
    carry += Math.min(0.1, Math.max(0, (t - lastTime) / 1000));
    lastTime = t;
    const before = s.delivered;
    while (carry + 1e-9 >= F.step && s.phase === 'playing') {
      const a = s.stations[0].progress,
        b = s.stations[1].progress,
        c = s.stations[2].progress;
      F.tick(s);
      carry -= F.step;
      if (s.stations[0].progress < a) {
        playCue('harvest');
        handoff(0);
      }
      if (s.stations[1].progress < b) playCue('cook');
      if (s.stations[2].progress < c) {
        playCue('seal');
        handoff(2);
      }
    }
    if (s.delivered !== before) {
      if (!reduce.matches)
        $('goal').animate([{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], { duration: 270 });
      const at = s.delivered === s.quota,
        over = s.delivered > s.quota;
      playCue(at ? 'quota' : over ? 'bonus' : 'deliver');
      if (at || (s.delivered === 7 && s.wave === 1)) sparks(3);
      puff(3, at ? 'رسید!' : over ? '‎+۹' : '‎+۶');
      if (!reduce.matches) {
        let dust = document.createElement('i');
        dust.className = 'dust';
        stations[3].append(dust);
        setTimeout(() => dust.remove(), 550);
      }
    }
    if (s.phase !== 'playing') {
      if (s.phase === 'shop') openShop();
      else finish();
      return;
    }
    paint(s.delivered !== before);
    eventTip();
    timerId = requestAnimationFrame(frame);
  }

  const rarity = { common: 'معمولی', rare: 'کمیاب', epic: 'ویژه' };
  function openShop() {
    picks = new Set();
    extra = 0;
    locked = true;
    playCue('pass');
    $('earned').textContent =
      'دور ' +
      fa(state.wave) +
      ' · ' +
      fa(state.delivered) +
      ' قوطی و ' +
      fa(state.money - priorWaveCash) +
      ' سکه';
    $('funds').textContent = fa(state.money) + ' سکه';
    $('offers').innerHTML =
      state.offers
        .map(({ stationIndex: i, price, levelsGained, rarity: r }, n) => {
          const from = state.levels[i],
            to = from + levelsGained;
          return (
            '<button class="offer ' +
            r +
            '" data-offer="' +
            n +
            '">' +
            piece(i) +
            '<span class="info">' +
            names[i] +
            ' <em>' +
            rarity[r] +
            '</em><small>سطح ' +
            fa(from) +
            ' به ' +
            fa(to) +
            ' · از ' +
            decimal.format(F.cycle(i, from)) +
            ' به ' +
            decimal.format(F.cycle(i, to)) +
            ' ثانیه</small></span><span class="price">' +
            fa(price) +
            icon('coin') +
            icon('check') +
            '</span></button>'
          );
        })
        .join('') || '<p>همهٔ دستگاه‌ها به آخرین سطح رسیدن!</p>';
    refreshShop();
    show('shop', 'shop-title');
    shopTimer = setTimeout(() => {
      locked = false;
      if (screen === 'shop') refreshShop();
    }, 1500);
  }
  function refreshShop() {
    const cost = F.purchaseCost(state, [...picks], extra),
      left = state.money - cost;
    const price = F.timePrice(state.bonusTime + extra);
    $('balance').textContent = fa(left) + ' سکه';
    all('.offer').forEach((el, i) => {
      el.setAttribute('aria-pressed', String(picks.has(i)));
      el.disabled = locked || (!picks.has(i) && state.offers[i].price > left);
    });
    $('minus').disabled = locked || extra === 0;
    $('plus').disabled = locked || price > left || state.bonusTime + extra >= F.config.timeMax;
    $('seconds').textContent = fa(extra);
    $('second-cost').textContent = 'برای همهٔ دورها · ثانیهٔ بعدی ' + fa(price) + ' سکه';
    $('preview').textContent =
      'دور بعد، ' + fa(F.demand(state.wave + 1)) + ' قوطی در ' + fa(state.duration + extra) + ' ثانیه';
    $('buy').textContent = locked
      ? 'یه لحظه…'
      : cost
        ? 'خرید با ' + fa(cost) + ' سکه و ادامه'
        : 'خرید و ادامه';
    $('buy').disabled = locked || !cost;
    $('skip').disabled = locked;
  }
  function purchase(shouldBuy) {
    if (locked || screen !== 'shop') return;
    if (F.buy(state, shouldBuy ? [...picks] : [], shouldBuy ? extra : 0)) {
      playCue(shouldBuy ? 'buy' : 'start');
      openWave();
    }
  }
  function finish() {
    const quick = state.mode === 'quick',
      won = state.phase === 'won';
    record = {
      mode: state.mode,
      seed: state.seed,
      waves: won ? state.wave : state.wave - 1,
      orders: state.totalOrders,
      money: state.money,
      date: Date.now(),
    };
    const previous = social.scores(record.mode)[0],
      personal = previous && social.compare(record, previous) < 0;
    stored = social.save(record);
    const best = social.scores(record.mode)[0],
      vs = target ? social.compare(record, target) : 0;
    $('finish-face').className =
      'actor ' + (won ? (vs > 0 ? 'point' : 'joy') : personal ? 'happy' : 'panic');
    $('final-title').textContent = target
      ? vs < 0
        ? 'رکورد دوستت رو زدی!'
        : vs === 0
          ? 'مساوی شدین!'
          : 'دوستت جلو افتاد!'
      : won
        ? personal
          ? 'رکورد تازه!'
          : 'سه دور، سه برد!'
        : 'وقت تموم شد!';
    $('outcome').textContent = target
      ? 'دوستت ' + fa(target.waves) + ' دور برد و ' + fa(target.orders) + ' قوطی فرستاد.'
      : won
        ? record.orders < 23
          ? 'این بار می‌تونی ۲۳ قوطی بفرستی؟'
          : 'این همه رب رو کجا جا بدیم؟'
        : 'برای سفارش آخر ' + fa(state.quota - state.delivered) + ' قوطی کم آوردیم.';
    $('numbers').innerHTML = [
      [record.waves, 'دور موفق'],
      [record.orders, 'قوطی ارسالی'],
      [record.money, 'سکه'],
    ]
      .map(
        ([n, l], i) =>
          '<span class="' +
          (i === (quick ? 1 : 2) ? 'winner' : '') +
          '"><b>' +
          fa(n) +
          '</b>' +
          l +
          '</span>',
      )
      .join('');
    $('best').textContent =
      (personal ? 'رکورد تازه! ' : '') +
      'بهترین نتیجهٔ ' +
      (stored ? 'این دستگاه' : 'این نوبت') +
      ' · ' +
      (quick ? fa(best.waves) + ' دور و ' + fa(best.orders) + ' قوطی' : fa(best.money) + ' سکه');
    $('invite-tools').hidden = $('fresh').hidden = !quick;
    $('replay').innerHTML = icon('repeat') + (quick ? 'تکرار همین چالش' : 'یه بار دیگه');
    show('result', 'final-title');
    playCue(won ? 'win' : personal ? 'record' : 'lose');
  }
  function popup(title, body) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = body;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  const action = (id, label, style = 'plate hot') =>
    '<button class="' + style + '" data-do="' + id + '">' + label + '</button>';
  function pause() {
    if (screen !== 'play' || paused) return;
    paused = true;
    stopClock();
    $('play').classList.add('stopped');
    popup(
      'زنگ تفریح',
      '<div class="actor happy"></div><p>سفارش این دور ' +
        fa(state.quota) +
        ' قوطیه. برای جابه‌جایی برق روی دستگاه بعدی بزن.</p>' +
        action('close', 'ادامهٔ بازی') +
        action('leave', 'خروج از این بازی', 'plain'),
    );
  }
  function resume() {
    if (dialog.open) dialog.close();
    if (paused && screen === 'play') {
      paused = false;
      $('play').classList.remove('stopped');
      if (started) {
        lastTime = performance.now();
        timerId = requestAnimationFrame(frame);
      }
    }
  }
  function rules() {
    popup(
      'چطور بازی کنم؟',
      '<div class="actor point"></div><div class="instructions"><p>گوجه‌ها می‌رن توی دیگ. قوطی‌زن رب رو بسته‌بندی می‌کنه و وانت می‌بره.</p><p>روی هر دستگاه بزنی، سرعتش دو برابر می‌شه. هر جا صف دیدی، برق رو بده به دستگاه بعدی. برای آزاد کردن برق، دوباره روی همون دستگاه بزن.</p><p>تا زنگ آخر سفارش رو برسون. هر قوطی ۶ سکه داره و هر قوطی اضافه ۹ سکه. بین دورها دستگاه بهتر یا وقت بیشتر بخر.</p><p>توی چالش سریع اول تعداد دورهای موفق مهمه، بعد تعداد قوطی‌ها. توی بقا هر کی سکهٔ بیشتری نگه داره جلوتره.</p></div>' +
        action('close', 'گرفتم!'),
    );
  }
  function scores() {
    const rows = social.scores(boardMode, period);
    const tab = (key, title, type, active) =>
      '<button data-' +
      type +
      '="' +
      key +
      '" aria-pressed="' +
      (key === active) +
      '">' +
      title +
      '</button>';
    const stamp = new Intl.DateTimeFormat('fa-IR', { month: 'long', day: 'numeric' });
    popup(
      'رکوردهای من',
      '<div class="tabs">' +
        tab('quick', 'چالش سریع', 'mode', boardMode) +
        tab('survival', 'بقا', 'mode', boardMode) +
        '</div><div class="tabs periods">' +
        tab('all', 'همیشه', 'period', period) +
        tab('week', 'این هفته', 'period', period) +
        tab('today', 'امروز', 'period', period) +
        '</div>' +
        (rows.length
          ? '<div class="ranks">' +
            rows
              .map(
                (r, i) =>
                  '<div><b>' +
                  fa(i + 1) +
                  '</b><span>' +
                  stamp.format(r.date) +
                  '</span><span>' +
                  fa(r.waves) +
                  ' دور</span><strong>' +
                  fa(boardMode === 'quick' ? r.orders : r.money) +
                  (boardMode === 'quick' ? ' قوطی' : ' سکه') +
                  '</strong></div>',
              )
              .join('') +
            '</div>'
          : '<div class="actor happy"></div><p>هنوز رکوردی اینجا نداری.</p>') +
        '<p class="fine">' +
        (stored
          ? 'رکوردها فقط روی همین دستگاه می‌مونن.'
          : 'ذخیره‌سازی خاموشه. رکوردها تا وقتی این صفحه بازه می‌مونن.') +
        '</p>' +
        action('board-play', boardMode === 'quick' ? 'چالش تازه' : 'شروع بقا'),
    );
  }
  function join(initial = '') {
    popup(
      'چالش دوستت',
      '<div class="actor point"></div><label for="code">کد یا متن دعوت رو اینجا وارد کن.</label><form id="join"><input id="code" dir="ltr" type="text" autocomplete="off" spellcheck="false" maxlength="4096" placeholder="•••••-•••••"><p id="target" role="status"></p><button class="plate hot" id="join-start" type="submit">بزن بریم!</button></form>',
    );
    const field = $('code');
    field.value = initial;
    function check() {
      const t = social.parse(field.value);
      $('join-start').disabled = !t;
      set(
        $('target'),
        t
          ? 'رکورد دوستت ' + fa(t.waves) + ' دور و ' + fa(t.orders) + ' قوطیه.'
          : field.value
            ? 'کد درست نیست. دوباره نگاهش کن.'
            : '',
      );
    }
    field.addEventListener('input', check);
    check();
    $('join').onsubmit = (e) => {
      e.preventDefault();
      const t = social.parse(field.value);
      if (!t) return;
      resume();
      start('quick', t.seed, t);
    };
    if (!initial) field.focus();
  }
  function invite() {
    popup(
      'رفیقت رو به چالش بکش',
      '<p>دوستت هم با همین پیشنهادهای خرید بازی می‌کنه.</p><bdi dir="ltr" id="token">' +
        social.code(record) +
        '</bdi><textarea readonly aria-label="متن دعوت" id="message"></textarea><p role="status" id="copy-status"></p>' +
        action('copy', icon('copy') + 'کپی دعوت‌نامه') +
        (navigator.share ? action('share', 'اشتراک‌گذاری', 'plain') : ''),
    );
    $('message').value = social.invite(record, location.href);
  }
  async function copy() {
    const msg = $('message');
    try {
      await navigator.clipboard.writeText(msg.value);
    } catch {
      msg.focus();
      msg.select();
      try {
        if (!document.execCommand('copy')) throw Error();
      } catch {
        $('copy-status').textContent = 'متن انتخاب شد. از گزینهٔ کپی استفاده کن.';
        return;
      }
    }
    $('copy-status').textContent = 'کپی شد! حالا برای دوستت بفرست.';
  }
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const el = e.target.closest('[data-station]');
    if (el) hit(+el.dataset.station);
  });
  document.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.station !== undefined) {
      if (e.detail === 0) hit(+d.station);
      return;
    }
    sound.unlock();
    if (d.do !== 'sound') playCue('tap');
    if (d.offer !== undefined && !locked) {
      const n = +d.offer;
      if (picks.has(n)) picks.delete(n);
      else picks.add(n);
      refreshShop();
      return;
    }
    if (d.mode || d.period) {
      if (d.mode) boardMode = d.mode;
      else period = d.period;
      scores();
      dialog
        .querySelector(d.mode ? '[data-mode="' + d.mode + '"]' : '[data-period="' + d.period + '"]')
        .focus();
      return;
    }
    switch (d.do) {
      case 'quick':
      case 'survival':
        start(d.do);
        break;
      case 'help':
        rules();
        break;
      case 'pause':
        pause();
        break;
      case 'close':
        resume();
        break;
      case 'sound':
        sound.toggle();
        syncSound();
        break;
      case 'leave':
        popup(
          'از بازی بیرون می‌ری؟',
          '<p>این دور ذخیره نمی‌شه.</p>' +
            action('close', 'ادامهٔ بازی') +
            action('home', 'خروج و برگشت به صفحهٔ اول', 'plain'),
        );
        break;
      case 'home':
        paused = false;
        $('play').classList.remove('stopped');
        resume();
        home();
        break;
      case 'board':
        boardMode = record?.mode || 'quick';
        period = 'all';
        scores();
        break;
      case 'board-play':
        resume();
        start(boardMode);
        break;
      case 'plus':
      case 'minus':
        extra += d.do === 'plus' ? 1 : -1;
        refreshShop();
        break;
      case 'buy':
      case 'skip':
        purchase(d.do === 'buy');
        break;
      case 'join':
        join();
        break;
      case 'invite':
        invite();
        break;
      case 'copy':
        copy();
        break;
      case 'share':
        navigator.share({ text: $('message').value }).catch((err) => {
          if (err.name !== 'AbortError') copy();
        });
        break;
      case 'replay':
        start(record.mode, record.mode === 'quick' ? record.seed : social.seed(), target);
        break;
      case 'new':
        start('quick');
        break;
    }
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && started && screen === 'play') pause();
  });
  document.addEventListener('keydown', (e) => {
    if (dialog.open || screen !== 'play' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      pause();
    }
    if (/^Digit[1-4]$/.test(e.code)) hit(+e.code.slice(-1) - 1);
  });
  function fromHash() {
    if (screen === 'home' && location.hash.startsWith('#c=')) {
      const t = social.parse(location.hash);
      join(t ? social.code(t) : location.hash.slice(3));
    }
  }
  window.addEventListener('hashchange', fromHash);
  syncSound();
  fromHash();
})();
