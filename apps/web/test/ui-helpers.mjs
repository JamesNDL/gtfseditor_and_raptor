// Helpers for the steps of ui-smoke.mjs that know something of the app itself: its panes, its
// map, its store, its forms. Built on the driver in ui-driver.mjs.

/** The helpers, working through one driver. */
export function pageHelpers(driver) {
  const { sleep, cdp, js, mouse, click, type, key, text } = driver;
  /** Folds a panel out of the rail on the left, unless it is out already: 'Timetable', 'Simulate' or 'Layers'. */
  const pane = async (label) => {
    const out = await js(
      `[...document.querySelectorAll('.rail-button.on')].some((b) => b.textContent.includes(${JSON.stringify(label)}))`,
    );
    if (!out) await click('.rail-button', label);
    await sleep(200);
  };
  /** Sweeps the pointer over the map until the tooltip matches, and returns where. */
  const findOnMap = async (pattern, box) => {
    for (let y = box.y0; y <= box.y1; y += 14) {
      for (let x = box.x0; x <= box.x1; x += 14) {
        await mouse('mouseMoved', x, y, { buttons: 0 });
        await sleep(60);
        const tip = await js(
          `(() => { const t = document.querySelector('.map-tooltip'); return t && t.style.display !== 'none' ? t.textContent : ''; })()`,
        );
        if (pattern.test(tip)) return { x, y, tip };
      }
    }
    return null;
  };
  /** An expression that runs code in the page with the app's own store (s), vehicles (v) and clock. */
  const inApp = (code) => `(async () => {
    const find = (name) => import(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/' + name)).pop() ?? '/src/' + name);
    const [{ useStore }, v, { clock }] = await Promise.all([find('app/store.ts'), find('vehicles/vehicles.ts'), find('shared/clock.ts')]);
    const s = useStore.getState();
    ${code}
  })()`;
  /** Chooses an option of a select by its text, the way a person would. */
  const choose = (selector, optionText) =>
    js(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => [...e.options].some((o) => o.textContent.includes(${JSON.stringify(optionText)})));
      if (!el) return false;
      const option = [...el.options].find((o) => o.textContent.includes(${JSON.stringify(optionText)}));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, option.value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  /** Replaces what is in a text box. */
  const fill = async (selector, value) => {
    await click(selector);
    await key('a', 'KeyA', 2, 65);
    await type(value);
  };
  /** Opens an address afresh; changing only what follows the # would not load the page again. */
  const goTo = async (url) => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await cdp('Page.navigate', { url });
  };
  /** How many changes the open scenario says it has. */
  const changeCount = async () =>
    Number((await text('.scenario-actions')).match(/(\d+) changes?/)?.[1] ?? 0);
  return { pane, findOnMap, inApp, choose, fill, goTo, changeCount };
}
