// ui-smoke steps 1 and 1a: the app loads, vehicles move, and a vehicle between two trips stays
// on the map.
import assert from 'node:assert/strict';

export async function loadingAndVehicles(ctx) {
  const { sleep, cdp, js, waitFor, text, shot, step, inApp, APP } = ctx;
  // 1. The app loads and vehicles move.
  await cdp('Page.navigate', { url: APP });
  await waitFor(`document.querySelectorAll('.mode').length >= 5`, 'the mode list');
  await waitFor(
    `Number(document.querySelector('.moving-count')?.textContent.replace(/,/g, '')) > 100`,
    'vehicles on the map',
    60000,
  );
  const clockA = await text('.clock-time');
  await sleep(1500);
  assert.notEqual(await text('.clock-time'), clockA, 'the clock advances while playing');
  await shot('loaded');
  step(`app loads; ${await text('.moving-count')} vehicles moving`);

  // 1a. A vehicle that has finished a trip stays on the map until its next trip leaves. The clock is
  // stopped in the middle of a train's wait at its terminus: the train must still be drawn, at the
  // place its trip ended, and be gone from there the second its next trip starts.
  {
    await waitFor(
      inApp(`return !!v.vehicleData.get('train')?.holdUntil.some((until) => until > 0);`),
      'the waits between train trips',
      60000,
    );
    const held = await js(
      inApp(`
      const mv = v.vehicleData.get('train');
      for (let i = 0; i < mv.pack.meta.tripCount; i++) {
        const end = mv.pack.tripEnd[i];
        const wait = mv.holdUntil[i] - end;
        if (end > 8 * 3600 && wait >= 300 && wait <= 900) return { i, id: mv.pack.tripId[i], end, until: mv.holdUntil[i], was: clock.secs };
      }
      return null;`),
    );
    assert.ok(held, 'some train waits 5 to 15 minutes at the end of a trip');
    /** Whether the train's dot is in the frame last drawn, and whether it stands where its trip ended. */
    const drawnAt = (secs) =>
      js(
        inApp(`
      s.set({ playing: false });
      clock.set(${secs});
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const mv = v.vehicleData.get('train');
      const k = Array.from(mv.frameTrip.subarray(0, mv.count)).indexOf(${held.i});
      if (k < 0) return { drawn: false };
      const out = new Float64Array(2);
      v.vehicleAt(mv, ${held.i}, mv.pack.tripEnd[${held.i}], out, 0);
      return { drawn: true, atTheEnd: Math.abs(mv.positions[k * 2] - out[0]) < 1e-9 && Math.abs(mv.positions[k * 2 + 1] - out[1]) < 1e-9, waiting: mv.waiting };`),
      );
    const during = await drawnAt(Math.round((held.end + held.until) / 2));
    assert.ok(
      during.drawn,
      `a train that has finished trip ${held.id} is still drawn while it waits for its next one`,
    );
    assert.ok(during.atTheEnd, 'the waiting train stands where its trip ended');
    assert.ok(during.waiting > 0, 'waiting vehicles are counted');
    assert.match(
      await text('.moving-waiting'),
      /[1-9][\d,]* waiting/,
      'the time bar says how many vehicles are waiting',
    );
    await shot('waiting-vehicle');
    assert.ok(
      !(await drawnAt(held.until)).drawn,
      'the wait ends the second the next trip starts, so the train is not drawn twice',
    );
    await js(inApp(`clock.set(${held.was}); s.set({ playing: true });`));
    step(
      `a train stays on the map between two trips (${Math.round((held.until - held.end) / 60)} min at its terminus); ${during.waiting} trains waiting`,
    );
  }
}
