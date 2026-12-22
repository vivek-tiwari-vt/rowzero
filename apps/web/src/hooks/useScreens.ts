import { deleteScreen, listScreens, saveScreen } from "@/lib/api/client";
import type { ScreenCreate } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

/** The screens this team or browser saved in `slug`, newest first. */
export function useScreens(slug: string) {
  const load = useLoad(() => listScreens(slug), slug);
  const { reload } = load;
  const save = useAction(async (screen: ScreenCreate) => {
    const saved = await saveScreen(slug, screen);
    await reload();
    return saved;
  });
  const remove = useAction(async (id: string) => {
    await deleteScreen(id);
    await reload();
  });
  return { screens: load.data, error: load.error, reload, save, remove };
}
