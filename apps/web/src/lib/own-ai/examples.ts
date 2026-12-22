/** The API's limit for a text and for an answer. */
const LONGEST = 4000;

export interface Pasted {
  rows: { question: string; answer: string }[];
  /** Line numbers, from 1, that have no answer to cut off. */
  bad: number[];
  /** Line numbers, from 1, whose text or answer is over `LONGEST` characters. */
  long: number[];
}

/** One example a line: the text, then a tab or a "|" (the last one counts), then the answer. */
export function parsePasted(text: string): Pasted {
  const out: Pasted = { rows: [], bad: [], long: [] };
  text.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    const at = Math.max(line.lastIndexOf("\t"), line.lastIndexOf("|"));
    const question = line.slice(0, Math.max(0, at)).trim();
    const answer = line.slice(at + 1).trim();
    if (at < 0 || !question || !answer) out.bad.push(index + 1);
    else if (question.length > LONGEST || answer.length > LONGEST) out.long.push(index + 1);
    else out.rows.push({ question, answer });
  });
  return out;
}

/** The answers of a sorting job, one a line, each once. */
export const listedAnswers = (text: string): string[] => [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))];

/** A finished form to look at, said on screen to be an example. */
export const EXAMPLES = {
  sort: {
    name: "Shop message sorter",
    goal: "Sort a customer's message into one of these topics.",
    answers: ["Delivery", "Refund", "Account"],
    message: "Where is my parcel? It was due on Monday.",
    reply: "Delivery",
  },
  write: {
    name: "Shop replies",
    goal: "Write a short, polite reply to a customer's message.",
    answers: [] as string[],
    message: "Where is my parcel? It was due on Monday.",
    reply: "I am sorry it is late. I will check where it is and write to you today.",
  },
} as const;
