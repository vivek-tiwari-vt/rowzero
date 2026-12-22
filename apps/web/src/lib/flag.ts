/** An on or off choice kept in storage. Where storage refuses, it holds for this visit. */
export function rememberedFlag(key: string, storage: () => Pick<Storage, "getItem" | "setItem">) {
  let memory = false;
  let blocked = false;
  return {
    read(): boolean {
      if (blocked) return memory;
      try {
        return storage().getItem(key) === "1";
      } catch {
        return memory;
      }
    },
    write(on: boolean) {
      memory = on;
      try {
        storage().setItem(key, on ? "1" : "0");
        blocked = false;
      } catch {
        blocked = true;
      }
    },
  };
}
