import { connectHubAccount, disconnectHubAccount, getHubAccount, readHubDataset, readHubModel, searchHubDatasets, searchHubModels } from "@/lib/api/client";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

export const useModelSearch = () => useAction(searchHubModels);
export const useDatasetSearch = () => useAction(searchHubDatasets);
export const useDataset = () => useAction(readHubDataset);

/** One model, by name; null asks nothing. */
export function useHubModel(name: string | null) {
  const load = useLoad(async () => ({ name, model: name ? await readHubModel(name) : null }), name ?? "");
  return { model: load.data?.name === name ? load.data.model : null, error: name ? load.error : null };
}

/** Several models at once, in the order asked for; one that could not be read is null. */
export function useHubModels(names: readonly string[]) {
  const key = names.join(" ");
  const load = useLoad(async () => ({ key, models: await Promise.all(names.map((name) => readHubModel(name).catch(() => null))) }), key);
  return load.data?.key === key ? load.data.models : null;
}

/** The team's own Hugging Face account. The token is sent once and never comes back. */
export function useHubAccount() {
  const load = useLoad(getHubAccount);
  const connect = useAction(async (token: string) => {
    const account = await connectHubAccount(token);
    load.set(account);
    return account;
  });
  const disconnect = useAction(async () => {
    const account = await disconnectHubAccount();
    load.set(account);
    return account;
  });
  return { account: load.data, connect, disconnect };
}
