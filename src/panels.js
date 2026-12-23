const KEY = 'pz-panels',
  $ = s => document.querySelector(s),
  MIN = 44,
  SIDE = 340,
  VIEW = 120;
let size = {};
try {
  size = JSON.parse(localStorage.getItem(KEY)) || {};
} catch {}
const between = (v, a, b) => Math.max(a, Math.min(b, v));

let again = () => {};
export const resetPanels = () => again();
export function initPanels() {
  const main = $('main'),
    view = $('#view'),
    list = $('#equipped');
  const px = (e, v) => {
    e.style.height = v == null ? '' : v + 'px';
    e.style.maxHeight = v == null ? '' : 'none';
  };
  const label = () =>
    document
      .querySelectorAll('.split')
      .forEach(
        s =>
          (s.ariaValueNow = Math.round(
            s.dataset.split === 'side'
              ? ($('.stage').offsetWidth / main.offsetWidth) * 100
              : (view.offsetHeight / main.offsetHeight) * 100,
          )),
      );
  const paint = () => {
    if (size.left) main.style.setProperty('--left', size.left + '%');
    else main.style.removeProperty('--left');
    px(list, size.list);
    for (const k of ['side', 'view']) {
      main.classList.toggle(k + '-shut', !!size.shut?.[k]);
      $(`.split[data-split=${k}]`).ariaExpanded = String(!size.shut?.[k]);
    }
    label();
  };
  const shut = (k, v) => {
      size.shut = { ...size.shut, [k]: v };
      paint();
    },
    edge = { side: SIDE / 2, view: 60 };
  const start = () => ({
    left: $('.stage').offsetWidth,
    width: main.offsetWidth,
    view: view.offsetHeight,
    list: list.offsetHeight,
  });
  const move = {
    side: (s, d) => {
      size.left = (between(s.left + d, SIDE, s.width - SIDE) / s.width) * 100;
    },
    view: (s, d) => {
      size.list = s.list - between(d, VIEW - s.view, Math.max(0, s.list - MIN));
    },
  };
  const clear = { side: ['left'], view: ['list'] };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(size));
    } catch {}
  };
  for (const e of document.querySelectorAll('.split')) {
    const k = e.dataset.split,
      side = k === 'side';
    e.onpointerdown = p => {
      if (p.button) return;
      p.preventDefault();
      e.focus({ preventScroll: true });
      e.setPointerCapture(p.pointerId);
      const was = { ...size };
      let s = start(),
        from = side ? p.clientX : p.clientY,
        moved = false;
      const first = from,
        r = e.getBoundingClientRect(),
        onTab = Math.abs(side ? p.clientY - r.top - r.height / 2 : p.clientX - r.left - r.width / 2) < 30;
      e.classList.add('on');
      e.onpointermove = q => {
        const at = side ? q.clientX : q.clientY,
          b = main.getBoundingClientRect(),
          off = (side ? b.right : b.bottom) - at < edge[k];
        if (!moved && Math.abs(at - first) < 4) return;
        moved = true;
        if (off !== !!size.shut?.[k]) {
          if (off)
            for (const n of clear[k]) {
              if (was[n] == null) delete size[n];
              else size[n] = was[n];
            }
          shut(k, off);
          if (!off) {
            s = start();
            from = side ? s.left : view.getBoundingClientRect().bottom;
          }
        }
        if (!off) {
          move[k](s, at - from);
          paint();
        }
      };
      e.onlostpointercapture = () => {
        e.onpointermove = e.onlostpointercapture = null;
        e.classList.remove('on');
        if (!moved && onTab) shut(k, !size.shut?.[k]);
        save();
      };
    };
    e.onkeydown = q => {
      const d = (side ? { ArrowLeft: -16, ArrowRight: 16 } : { ArrowUp: -16, ArrowDown: 16 })[q.key];
      if (d && !size.shut?.[k]) {
        move[k](start(), d);
        paint();
        save();
      } else if (q.key === 'Enter' || q.key === ' ') {
        shut(k, !size.shut?.[k]);
        save();
      } else if (q.key === 'Home') {
        clear[k].forEach(n => delete size[n]);
        shut(k, false);
        save();
      } else return;
      q.preventDefault();
    };
  }
  again = () => {
    size = {};
    paint();
    save();
  };
  paint();
  new ResizeObserver(label).observe(main);
}
