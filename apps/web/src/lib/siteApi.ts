/** The API's calls by subject, from the API's own description. */

const GROUPS: readonly { title: string; line: string; under: RegExp }[] = [
  { title: "Your own AI", line: "Gather examples, see what training costs, train, test and open it to users.", under: /^\/(own-|hub|spending|team\/hugging-face|workspaces\/\{slug\}\/own-ai)/ },
  { title: "Orders and decisions", line: "Check rows, read what was decided, and say yes or no.", under: /^\/(decisions|deliveries|workspaces\/\{slug\}\/(score|decisions|deliveries|stream|what-if|why|practice-orders|insights|query|fix-plan))/ },
  { title: "Ask for a screen", line: "Have a screen written for a question, keep it and read it again.", under: /^\/(screens|workspaces\/\{slug\}\/screens)/ },
  { title: "Rules and apps", line: "Set what it may do alone and where an approved fix is sent.", under: /^\/(automations|workspaces\/\{slug\}\/(automations|policy|stop|apps|news))/ },
  { title: "Models and automations", line: "Train, compare and put to use, one visible step at a time.", under: /^\/(models|data-versions|workflow-runs|finops|workspaces\/\{slug\}\/(data$|models|workflow|arena|anchors))/ },
  { title: "Accounts and teams", line: "Sign in, invite people and give them roles.", under: /^\/(auth|me|team|invites|notifications)/ },
  { title: "Records and health", line: "What happened, how long it took and whether each part runs.", under: /^\/(activity|observability|parts|runs|health)/ },
  { title: "Businesses", line: "Make one, read it and add your own table.", under: /^\/workspaces/ },
];

export interface ApiGroup {
  title: string;
  line: string;
  calls: string[];
}

/** `paths` as openapi.json holds them. Each call lands in the first group it fits; `find` narrows by any words of it. */
export function apiGroups(paths: Readonly<Record<string, object>>, find = ""): ApiGroup[] {
  const groups: ApiGroup[] = [...GROUPS.map(({ title, line }) => ({ title, line, calls: [] as string[] })), { title: "Other", line: "The rest.", calls: [] }];
  const needle = find.trim().toLowerCase();
  for (const [path, methods] of Object.entries(paths)) {
    const short = path.replace(/^\/api\/v1/, "");
    const at = GROUPS.findIndex((group) => group.under.test(short));
    const group = groups[at < 0 ? GROUPS.length : at]!;
    for (const method of Object.keys(methods)) {
      const call = `${method.toUpperCase()} ${path}`;
      if (`${call} ${group.title}`.toLowerCase().includes(needle)) group.calls.push(call);
    }
  }
  return groups.filter((group) => group.calls.length > 0);
}
