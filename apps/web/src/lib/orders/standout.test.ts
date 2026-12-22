import assert from "node:assert/strict";
import { test } from "node:test";
import { fineShare, standOut, stripPlaces, type Share, type Usual } from "./standout.ts";

const range = (column: string, low: number, high: number): Usual => ({ column, low, middle: (low + high) / 2, high, commonest: null });
const name = (column: string, commonest: string): Usual => ({ column, low: null, middle: null, high: null, commonest });
const share = (column: string, value: string, orders: number, bad = 0): Share => ({ column, value, orders, problems: bad ? { x: bad } : {} });

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test("only values outside the usual range stand out, the farthest first, at most two", () => {
  for (let run = 0; run < 500; run += 1) {
    const usual = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, i) => range(`c${i}`, 10, 10 + Math.floor(random() * 50)));
    const row = Object.fromEntries(usual.map((shape) => [shape.column, Math.floor(random() * 200) - 50]));
    const found = standOut(row, usual, []);
    assert.ok(found.length <= 2);
    const outside = usual.filter((shape) => (row[shape.column] as number) < shape.low! || (row[shape.column] as number) > shape.high!);
    assert.equal(found.length, Math.min(2, outside.length));
    found.forEach((item, i) => assert.ok(i === 0 || found[i - 1]!.distance >= item.distance));
  }
});

test("a name stands out when it is rare among fine orders", () => {
  const shares = [share("sku", "book", 98), share("sku", "voucher", 40, 38), share("sku", "gift", 30)];
  assert.equal(fineShare(shares, "sku", "voucher"), 2 / 130);
  assert.equal(standOut({ sku: "voucher" }, [name("sku", "book")], shares).length, 1);
  assert.equal(standOut({ sku: "gift" }, [name("sku", "book")], shares).length, 0);
  assert.equal(standOut({ sku: "book" }, [name("sku", "book")], shares).length, 0);
});

test("no fine orders, a missing value and a zero-width range do not break", () => {
  assert.deepEqual(standOut({ sku: "a" }, [name("sku", "b")], []), []);
  assert.deepEqual(standOut({}, [range("n", 1, 2)], []), []);
  assert.equal(standOut({ n: 8 }, [range("n", 4, 4)], [])[0]!.distance, 1);
});

test("the places on a strip stay within the line", () => {
  for (let run = 0; run < 300; run += 1) {
    const low = random() * 100 - 20;
    const places = stripPlaces(random() * 1000 - 100, low, low + random() * 100);
    for (const place of Object.values(places)) assert.ok(place >= 0 && place <= 1);
  }
});
