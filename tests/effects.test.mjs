import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  resolveConfig, evaluateFrame, weaponCategory, normalizeWeaponId,
  TRIGGER_FEEDBACK, TRIGGER_WEAPON, TRIGGER_VIBRATION
} from '../cleo/gta-sa-dsx-mod/effects.mjs';
import { readState } from '../cleo/gta-sa-dsx-mod/state.mjs';

const configJson = JSON.parse(fs.readFileSync(
  new URL('../cleo/gta-sa-dsx-mod/config.json', import.meta.url), 'utf8'));

function base(extra = {}) {
  return {
    valid: true, playing: true, paused: false, dead: false,
    onFoot: true, inCar: false, carDead: false, speed: 0, accel: 0,
    health: 100, armour: 0, wanted: 0, weapon: 22, category: 'pistol',
    shooting: false, targeting: false, inWater: false, flying: false,
    ...extra
  };
}

test('config.json is valid and merges over the defaults', () => {
  const cfg = resolveConfig(configJson);
  assert.equal(cfg.general.enabled, true);
  assert.equal(cfg.in_car.throttle_full_accel, 6);
  assert.equal(cfg.on_foot.pistol.mode, TRIGGER_WEAPON);
  const merged = resolveConfig({ general: { resend_ms: 500 } });
  assert.equal(merged.general.resend_ms, 500);
  assert.equal(merged.general.enabled, true);
  assert.equal(merged.haptics.shot.waveform, 4);
});

test('weapon categories cover SA weapon ids and enum names', () => {
  assert.equal(weaponCategory(22), 'pistol');
  assert.equal(weaponCategory(24), 'pistol');
  assert.equal(weaponCategory(25), 'shotgun');
  assert.equal(weaponCategory(28), 'smg');
  assert.equal(weaponCategory(30), 'auto');
  assert.equal(weaponCategory(33), 'rifle');
  assert.equal(weaponCategory(35), 'heavy');
  assert.equal(weaponCategory(0), 'melee');
  assert.equal(weaponCategory('WEAPON_PISTOL'), 'pistol');
  assert.equal(weaponCategory('AK47'), 'auto');
  assert.equal(normalizeWeaponId('weapon_mp5'), 28);
  assert.equal(normalizeWeaponId(34), 34);
  assert.equal(normalizeWeaponId('rare'), 0);
});

test('inactive states return no effects', () => {
  const cfg = resolveConfig(configJson);
  for (const extra of [{ paused: true }, { dead: true }, { playing: false }, { valid: false }]) {
    const frame = evaluateFrame(base(extra), cfg, null, 1000);
    assert.equal(frame.active, false);
    assert.equal(frame.left, null);
    assert.equal(frame.right, null);
    assert.equal(frame.light, null);
  }
});

test('on foot pistol aiming gives aim wall, weapon trigger and light', () => {
  const cfg = resolveConfig(configJson);
  const state = base({ targeting: true, weapon: 22, category: 'pistol' });
  const frame = evaluateFrame(state, cfg, null, 1000);
  assert.equal(frame.active, true);
  assert.deepEqual(frame.left, { mode: TRIGGER_FEEDBACK, values: [0, 6] });
  assert.deepEqual(frame.right, { mode: TRIGGER_WEAPON, values: [2, 6, 6] });
  assert.deepEqual(frame.light, { r: 255, g: 255, b: 255, brightness: 160 });
});

test('on foot smg and assault weapons vibrate while shooting', () => {
  const cfg = resolveConfig(configJson);
  const smg = evaluateFrame(base({ category: 'smg', weapon: 28, shooting: true }), cfg, null, 1000);
  assert.deepEqual(smg.right, { mode: TRIGGER_VIBRATION, values: [1, 6, 10] });
  assert.equal(smg.light.r, 255);
  assert.equal(smg.light.g, 0);
  const ak = evaluateFrame(base({ category: 'auto', weapon: 30, shooting: true }), cfg, null, 1000);
  assert.deepEqual(ak.right, { mode: TRIGGER_VIBRATION, values: [1, 7, 15] });
  const idle = evaluateFrame(base({ category: 'smg', weapon: 28, shooting: false }), cfg, null, 1000);
  assert.deepEqual(idle.right, { mode: TRIGGER_WEAPON, values: [2, 5, 6] });
});

test('in water the triggers go back to the DSX profile', () => {
  const cfg = resolveConfig(configJson);
  const frame = evaluateFrame(base({ inWater: true }), cfg, null, 1000);
  assert.equal(frame.left, null);
  assert.equal(frame.right, null);
});

test('in a car throttle and brake grow with acceleration and deceleration', () => {
  const cfg = resolveConfig(configJson);
  const still = evaluateFrame(base({ onFoot: false, inCar: true, speed: 0, accel: 0 }), cfg, null, 1000);
  assert.deepEqual(still.left, { mode: TRIGGER_FEEDBACK, values: [0, 2] });
  assert.deepEqual(still.right, { mode: TRIGGER_FEEDBACK, values: [2, 1] });
  assert.deepEqual(still.light, { r: 255, g: 130, b: 0, brightness: 160 });

  const accel = evaluateFrame(base({ onFoot: false, inCar: true, speed: 12, accel: 6 }), cfg, null, 1000);
  assert.deepEqual(accel.left, { mode: TRIGGER_FEEDBACK, values: [3, 3] });
  assert.deepEqual(accel.right, { mode: TRIGGER_FEEDBACK, values: [2, 5] });

  const brake = evaluateFrame(base({ onFoot: false, inCar: true, speed: 20, accel: -12 }), cfg, null, 1000);
  assert.deepEqual(brake.left, { mode: TRIGGER_FEEDBACK, values: [3, 8] });
  assert.deepEqual(brake.right, { mode: TRIGGER_FEEDBACK, values: [2, 1] });
});

test('lightbar: wanted strobe, low health pulse and colours', () => {
  const cfg = resolveConfig(configJson);
  const red = evaluateFrame(base({ wanted: 2 }), cfg, null, 0);
  assert.deepEqual([red.light.r, red.light.g, red.light.b], [255, 0, 0]);
  const blue = evaluateFrame(base({ wanted: 2 }), cfg, null, 250);
  assert.deepEqual([blue.light.r, blue.light.g, blue.light.b], [0, 0, 255]);

  const lowOn = evaluateFrame(base({ health: 10 }), cfg, null, 0);
  assert.deepEqual([lowOn.light.r, lowOn.light.g, lowOn.light.b], [255, 0, 0]);
  const lowDim = evaluateFrame(base({ health: 10 }), cfg, null, 500);
  assert.deepEqual([lowDim.light.r, lowDim.light.g, lowDim.light.b], [64, 0, 0]);

  const warn = evaluateFrame(base({ health: 30 }), cfg, null, 0);
  assert.deepEqual([warn.light.r, warn.light.g, warn.light.b], [255, 180, 0]);
  const good = evaluateFrame(base({ health: 90 }), cfg, null, 0);
  assert.deepEqual([good.light.r, good.light.g, good.light.b], [0, 70, 200]);
});

test('haptic events fire on transitions only between active frames', () => {
  const cfg = resolveConfig(configJson);
  const prev = base({ category: 'pistol', weapon: 22 });
  const shot = evaluateFrame(base({ category: 'pistol', weapon: 22, shooting: true }), cfg, prev, 1000);
  assert.equal(shot.haptics.length, 1);
  assert.deepEqual(shot.haptics[0], { waveform: 4, frequency: 120, intensity: 120, duration: 60 });

  const aim = evaluateFrame(base({ category: 'pistol', weapon: 22, targeting: true }), cfg, prev, 1000);
  assert.equal(aim.haptics.length, 1);
  assert.equal(aim.haptics[0].frequency, 220);

  const swap = evaluateFrame(base({ category: 'shotgun', weapon: 25 }), cfg, prev, 1000);
  assert.equal(swap.haptics.length, 1);
  assert.equal(swap.haptics[0].frequency, 180);

  const enterCar = evaluateFrame(base({ onFoot: false, inCar: true }), cfg, prev, 1000);
  assert.equal(enterCar.haptics.length, 1);
  assert.equal(enterCar.haptics[0].frequency, 90);

  const resume = evaluateFrame(base({ category: 'pistol', weapon: 22, shooting: true }), cfg,
    base({ paused: true }), 1000);
  assert.equal(resume.haptics.length, 0);
});

test('readState maps native command results and normalizes enums', () => {
  const values = {
    IS_PLAYER_PLAYING: true,
    IS_PLAYER_DEAD: false,
    GET_PLAYER_CHAR: 123,
    IS_CHAR_DEAD: false,
    IS_CHAR_IN_ANY_CAR: true,
    STORE_CAR_CHAR_IS_IN: 456,
    GET_CAR_SPEED: 14.5,
    IS_CAR_DEAD: false,
    GET_CURRENT_CHAR_WEAPON: 'WEAPON_AK47',
    IS_CHAR_IN_WATER: false,
    IS_CHAR_SWIMMING: false,
    IS_CHAR_ON_FOOT: false,
    GET_CHAR_HEALTH: 82,
    GET_CHAR_ARMOUR: 25,
    STORE_WANTED_LEVEL: 3,
    IS_CHAR_SHOOTING: true,
    IS_PLAYER_TARGETTING_ANYTHING: true,
    IS_CHAR_IN_FLYING_VEHICLE: false
  };
  const state = readState({ native: (name) => values[name] });
  assert.equal(state.valid, true);
  assert.equal(state.inCar, true);
  assert.equal(state.carDead, false);
  assert.equal(state.speed, 14.5);
  assert.equal(state.weapon, 30);
  assert.equal(state.category, 'auto');
  assert.equal(state.health, 82);
  assert.equal(state.armour, 25);
  assert.equal(state.wanted, 3);
  assert.equal(state.shooting, true);
  assert.equal(state.errors.length, 0);

  const broken = readState({
    native: (name) => {
      if (name === 'IS_CHAR_IN_WATER') throw new Error('unsupported');
      if (name === 'GET_PLAYER_CHAR') return 123;
      if (name === 'GET_CURRENT_CHAR_WEAPON') return 22;
      return 0;
    }
  });
  assert.equal(broken.valid, true);
  assert.deepEqual(broken.errors, ['IS_CHAR_IN_WATER']);
});

test('readState ignores the -1 car handle returned while entering or leaving a car', () => {
  const called = [];
  const values = {
    IS_PLAYER_PLAYING: true,
    IS_PLAYER_DEAD: false,
    GET_PLAYER_CHAR: 123,
    IS_CHAR_DEAD: false,
    IS_CHAR_IN_ANY_CAR: true,
    STORE_CAR_CHAR_IS_IN: -1,
    IS_CHAR_ON_FOOT: true,
    GET_CURRENT_CHAR_WEAPON: 22,
    GET_CHAR_HEALTH: 100,
    GET_CHAR_ARMOUR: 0,
    STORE_WANTED_LEVEL: 0,
    IS_CHAR_SHOOTING: false,
    IS_CHAR_IN_WATER: false,
    IS_CHAR_SWIMMING: false,
    IS_PLAYER_TARGETTING_ANYTHING: false,
    IS_CHAR_IN_FLYING_VEHICLE: false
  };
  const state = readState({
    native: (name) => {
      called.push(name);
      return values[name];
    }
  });
  assert.equal(state.valid, true);
  assert.equal(state.inCar, false);
  assert.equal(state.carDead, false);
  assert.equal(state.speed, 0);
  assert.equal(state.errors.length, 0);
  assert.ok(!called.includes('GET_CAR_SPEED'));
  assert.ok(!called.includes('IS_CAR_DEAD'));
});

test('readState handles no player char cleanly', () => {
  const state = readState({ native: () => 0 });
  assert.equal(state.valid, false);
  assert.equal(state.inCar, false);
});
