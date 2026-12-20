import { expect, test } from "vitest";
import { yen } from "../src/lib/api";
test("月額は円単位で表示", () => {
  expect(yen(0)).toBe("¥0");
  expect(yen(123456)).toBe("¥123,456");
});
