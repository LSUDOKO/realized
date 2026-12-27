declare const brand: unique symbol;
export type Id<B extends string> = string & { readonly [brand]: B };

export type UserId = Id<"UserId">;
export type CardId = Id<"CardId">;
export type SweepId = Id<"SweepId">;
export type LoadId = Id<"LoadId">;

function kind<T extends string>(prefix: string) {
  const shape = new RegExp(`^${prefix}_[0-9a-zA-Z]+$`);
  return {
    make: () => `${prefix}_${crypto.randomUUID().replaceAll("-", "")}` as T,
    parse: (value: string) => {
      if (!shape.test(value)) {
        throw new TypeError(`Not a ${prefix}_ id: "${value}"`);
      }
      return value as T;
    },
  };
}

const user = kind<UserId>("usr");
const card = kind<CardId>("crd");
const sweep = kind<SweepId>("swp");
const load = kind<LoadId>("lod");

export const newUserId = user.make;
export const userId = user.parse;
export const newCardId = card.make;
export const cardId = card.parse;
export const newSweepId = sweep.make;
export const sweepId = sweep.parse;
export const newLoadId = load.make;
export const loadId = load.parse;
