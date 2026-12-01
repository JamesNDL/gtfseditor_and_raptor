// The browser side of ui-smoke.mjs: talks to a headless browser over the DevTools protocol, and
// gives the steps their small helpers (run a script in the page, wait, click, type, press a key,
// move the mouse, take a screenshot). Everything it keeps (the connection, the screenshot
// counter, the errors seen) belongs to the one driver made by `createDriver`.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * A driver for the browser listening on `port`, writing its screenshots to the folder `shots`.
 * Nothing is sent until `connect` has been called.
 */
export function createDriver({ port, shots }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let ws;
  let nextId = 1;
  const pending = new Map();
  const problems = [];
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  /** Runs an expression in the page and returns its value. */
  const js = async (expression) => {
    const r = await cdp('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error(
        `page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`,
      );
    return r.result.value;
  };
  // A change that would add ten or more vehicles is described first and waits for "Go ahead"
  // (EditConfirm). While waiting for anything, the test reads what is asked and agrees to it.
  const confirmsSeen = [];
  const agreeIfAsked = async () => {
    const asked = await js(`(() => {
    const go = document.querySelector('.edit-confirm .confirm-go:not([disabled])');
    if (!go) return null;
    const said = document.querySelector('.edit-confirm')?.textContent ?? '';
    go.click();
    return said;
  })()`).catch(() => null);
    if (asked) {
      assert.match(
        asked,
        /This adds [0-9,]+ vehicles/,
        'the question says how many vehicles the change adds',
      );
      assert.match(asked, /Nothing has been changed yet/);
      confirmsSeen.push(asked.match(/This adds [0-9,]+ vehicles/)[0]);
    }
  };
  const waitFor = async (expression, what, timeout = 20000) => {
    const started = Date.now();
    for (;;) {
      await agreeIfAsked();
      const value = await js(expression).catch(() => null);
      if (value) return value;
      if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${what}`);
      await sleep(150);
    }
  };
  const mouse = (type, x, y, extra = {}) =>
    cdp('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      ...extra,
    });
  const clickAt = async (x, y) => {
    await mouse('mouseMoved', x, y, { buttons: 0 });
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
  };
  /** Centre of the first visible element matching a selector, optionally containing some text. */
  const find = (selector, text) =>
    js(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (${JSON.stringify(text ?? null)} === null || e.textContent.includes(${JSON.stringify(text ?? '')}));
    });
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: !!el.disabled };
  })()`);
  const click = async (selector, text) => {
    const at = await waitFor(`(${find.toString()})`, 'nothing', 1).catch(() => null); // no-op: keeps helper shape simple
    void at;
    let target = null;
    for (let i = 0; i < 100 && !target; i++) {
      target = await find(selector, text);
      if (target && target.disabled) target = null;
      if (!target) await sleep(150);
    }
    assert.ok(target, `could not find ${selector}${text ? ` containing "${text}"` : ''}`);
    await clickAt(target.x, target.y);
  };
  const type = (text) => cdp('Input.insertText', { text });
  const key = (k, code, modifiers = 0, vk = 0) =>
    cdp('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: k,
      code,
      modifiers,
      windowsVirtualKeyCode: vk,
    }).then(() =>
      cdp('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: k,
        code,
        modifiers,
        windowsVirtualKeyCode: vk,
      }),
    );
  const text = (selector) =>
    js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
  let shotNo = 0;
  const shot = async (name) => {
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(
      path.join(shots, `${String(++shotNo).padStart(2, '0')}-${name}.png`),
      Buffer.from(data, 'base64'),
    );
  };
  const step = (name) => console.log(`ok  ${name}`);
  /** Finds the page the browser opened, connects to it, and starts noting its errors. */
  const connect = async () => {
    // Connect to the page.
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      target = await fetch(`http://127.0.0.1:${port}/json`)
        .then((r) => r.json())
        .then((l) => l.find((t) => t.type === 'page'))
        .catch(() => null);
      if (!target) await sleep(200);
    }
    assert.ok(target, 'browser did not start');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        problems.push(
          `uncaught: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`,
        );
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        problems.push(
          `console.error: ${msg.params.args
            .map((a) => a.value ?? a.description ?? '')
            .join(' ')
            .slice(0, 300)} … ${msg.params.args
            .slice(1)
            .map((a) => a.value ?? '')
            .join(' ')
            .slice(0, 200)}`,
        );
      }
    };
    await cdp('Runtime.enable');
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
  };
  /** Lets go of the page. */
  const close = () => ws?.close();
  return {
    sleep,
    cdp,
    js,
    waitFor,
    mouse,
    clickAt,
    find,
    click,
    type,
    key,
    text,
    shot,
    step,
    connect,
    close,
    problems,
    confirmsSeen,
  };
}
