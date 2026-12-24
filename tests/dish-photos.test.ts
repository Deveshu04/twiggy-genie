import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { baseDishName, dishPhotoUrl } from "../apps/web/src/lib/dish-photo.js";

const readJson = <T>(path: string): T =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, "..", path), "utf8")) as T;

it("has a credited photo for every dish on the menu", () => {
  const dishes = readJson<Array<{ name: string }>>("dataset/twiggy_genie_v1/dishes.json");
  const credits = readJson<Array<{ dish: string; license: string; page: string }>>(
    "apps/web/src/lib/photo-credits.json"
  );
  const names = [...new Set(dishes.map((dish) => baseDishName(dish.name)))].sort();
  const missing = names.filter(
    (name) => !existsSync(resolve(import.meta.dirname, "../apps/web/public", dishPhotoUrl(name).slice(1)))
  );
  expect(missing).toEqual([]);
  expect(credits.map((credit) => credit.dish).sort()).toEqual(names);
  expect(credits.every((credit) => /^(CC0|CC BY)/.test(credit.license) && credit.page)).toBe(true);
});
