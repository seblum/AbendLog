import assert from "node:assert/strict";
import test from "node:test";
import {rating} from "../web/journal.js";

test("rates values from good (0) to bad (4)", () => {
  const rate = (habit, values) => values.map(value => rating(habit, value));
  assert.deepEqual(rate("sleepMinutes", [420, 480, 540]), [0, 0, 0]);
  assert.deepEqual(rate("sleepMinutes", [419, 389, 359, 299, 0]), [1, 2, 3, 4, 4]);
  assert.deepEqual(rate("sleepMinutes", [541, 571, 601, 661]), [1, 2, 3, 4]);
  assert.deepEqual(rate("waterBand", [0, 1, 2, 3, 4]), [4, 2, 0, 0, 0]);
  assert.deepEqual(rate("coffeeCups", [0, 1, 2, 3, 4, 5, 30]), [0, 0, 1, 2, 3, 4, 4]);
  assert.deepEqual(rate("sport", [true, false]), [0, 4]);
  assert.deepEqual(rate("meat", [true, false]), [4, 0]);
  assert.deepEqual(rate("sweets", [true, false]), [4, 0]);
  assert.deepEqual(rate("memes", [true, false]), [4, 0]);
  assert.deepEqual(rate("alcohol", [true, false]), [4, 0]);
  assert.equal(rating("coffeeCups", undefined), null);
});
