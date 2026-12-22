"""Train a LoRA on one job's examples inside the training image: `python3 train.py <run folder>`.

Reads `in/recipe.json` (`base`, `revision`, `prompt`, `max_new_tokens`, `rounds`, optional `max_steps`),
`in/learn.jsonl` and `in/tune.jsonl` ({id, question, answer}) and `in/questions.jsonl` ({id, question}).
Writes under `out/`: `progress/<step>.json`, `answers_before.jsonl` and `answers_after.jsonl` ({id, answer}),
`adapter/`, `used.json`, and last `done.json`, or `failed.json` with a short reason. Every file is written
under a temporary name and renamed, because a mounted bucket cannot be appended to.
"""

import json
import math
import os
import random
import sys
import tempfile
import time
from pathlib import Path

import torch
import transformers
from jinja2 import TemplateError
from transformers import AutoModelForCausalLM, AutoTokenizer

SEED = 42
EFFECTIVE_BATCH = 16
ASK_BATCH = 8
LEARNING_RATE = 2e-4
IGNORED = -100


def write(path: Path, body: str | bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(body.encode() if isinstance(body, str) else body)
    os.replace(temporary, path)


def read_lines(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def as_prompt(tokenizer, prompt: str, question: str) -> str:
    """The one text a question is put in, for training and for asking."""
    template = tokenizer.chat_template
    if not template:
        return f"{prompt}\n\nQuestion: {question}\nAnswer:"
    thinking = {"enable_thinking": False} if "enable_thinking" in str(template) else {}

    def apply(*turns: tuple[str, str]) -> str:
        messages = [{"role": role, "content": content} for role, content in turns]
        return tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, **thinking)

    try:
        return apply(("system", prompt), ("user", question))
    except TemplateError:
        # Some families, such as Gemma 2, have no system turn. An endpoint must be asked the same way.
        return apply(("user", f"{prompt}\n\n{question}"))


def prompt_ids(tokenizer, prompt: str, question: str) -> list[int]:
    # A chat template writes its own special tokens.
    text = as_prompt(tokenizer, prompt, question)
    return tokenizer(text, add_special_tokens=not tokenizer.chat_template)["input_ids"]


def encode(tokenizer, prompt: str, row: dict) -> tuple[list[int], list[int]]:
    """Token ids and labels. Only the answer and its end are learned; the question is masked out."""
    asked = prompt_ids(tokenizer, prompt, row["question"])
    text = row["answer"] if tokenizer.chat_template else " " + row["answer"]
    answer = tokenizer(text, add_special_tokens=False)["input_ids"] + [tokenizer.eos_token_id]
    return asked + answer, [IGNORED] * len(asked) + answer


def batch_of(rows: list[tuple[list[int], list[int]]], pad: int, device) -> dict[str, torch.Tensor]:
    width = max(len(ids) for ids, _ in rows)
    return {
        "input_ids": torch.tensor([ids + [pad] * (width - len(ids)) for ids, _ in rows], device=device),
        "attention_mask": torch.tensor(
            [[1] * len(ids) + [0] * (width - len(ids)) for ids, _ in rows], device=device
        ),
        "labels": torch.tensor(
            [labels + [IGNORED] * (width - len(labels)) for _, labels in rows], device=device
        ),
    }


@torch.no_grad()
def answer_all(model, tokenizer, recipe: dict, questions: list[dict]) -> str:
    """Greedy answers as lines of {id, answer}."""
    model.eval()
    pad = tokenizer.eos_token_id if tokenizer.pad_token_id is None else tokenizer.pad_token_id
    lines = []
    for start in range(0, len(questions), ASK_BATCH):
        rows = questions[start : start + ASK_BATCH]
        asked = [prompt_ids(tokenizer, recipe["prompt"], row["question"]) for row in rows]
        width = max(map(len, asked))
        # Padded on the left, so every answer starts in the same column.
        ids = torch.tensor([[pad] * (width - len(a)) + a for a in asked], device=model.device)
        mask = torch.tensor([[0] * (width - len(a)) + [1] * len(a) for a in asked], device=model.device)
        out = model.generate(
            input_ids=ids,
            attention_mask=mask,
            max_new_tokens=recipe["max_new_tokens"],
            do_sample=False,
            pad_token_id=pad,
        )
        for row, tokens in zip(rows, out[:, width:], strict=True):
            text = tokenizer.decode(tokens, skip_special_tokens=True).strip()
            lines.append(json.dumps({"id": row["id"], "answer": text}, ensure_ascii=False) + "\n")
    return "".join(lines)


def add_lora(model):
    from peft import LoraConfig, get_peft_model

    config = LoraConfig(
        r=16, lora_alpha=32, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"
    )
    return get_peft_model(model, config)


def batch_size() -> int:
    """One example at a time for each 2 GiB of free memory, up to the effective batch."""
    if not torch.cuda.is_available():
        return EFFECTIVE_BATCH
    free = torch.cuda.mem_get_info()[0]
    return max(size for size in (1, 2, 4, 8, 16) if size == 1 or size * 2 * 1024**3 <= free)


@torch.no_grad()
def loss_on(model, rows: list, pad: int, size: int) -> float:
    """Mean loss for each answer token."""
    model.eval()
    total, tokens = 0.0, 0
    for start in range(0, len(rows), size):
        batch = batch_of(rows[start : start + size], pad, model.device)
        learned = int((batch["labels"][:, 1:] != IGNORED).sum())
        total += float(model(**batch).loss) * learned
        tokens += learned
    return total / tokens


def train(model, tokenizer, recipe: dict, learn: list, tune: list, out: Path) -> tuple[dict, int]:
    """Returns the weights of the round that did best on the tune part, and the tokens seen."""
    from peft import get_peft_model_state_dict

    pad = tokenizer.eos_token_id if tokenizer.pad_token_id is None else tokenizer.pad_token_id
    size = batch_size()
    accumulate = EFFECTIVE_BATCH // size
    a_round = math.ceil(len(learn) / EFFECTIVE_BATCH)
    steps = min(recipe["rounds"] * a_round, recipe.get("max_steps") or sys.maxsize)
    warm = max(1, steps // 10)
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=LEARNING_RATE)
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer,
        lambda step: (
            (step + 1) / warm
            if step < warm
            else 0.5 * (1 + math.cos(math.pi * (step - warm) / max(1, steps - warm)))
        ),
    )
    order = list(learn)
    shuffler = random.Random(SEED)
    step, seen, best, best_loss = 0, 0, None, math.inf
    while step < steps:
        shuffler.shuffle(order)
        for start in range(0, len(order), EFFECTIVE_BATCH):
            group = order[start : start + EFFECTIVE_BATCH]
            model.train()
            learned = sum(len([x for x in labels if x != IGNORED]) for _, labels in group)
            step_loss = 0.0
            for part in range(accumulate):
                rows = group[part * size : (part + 1) * size]
                if not rows:
                    break
                batch = batch_of(rows, pad, model.device)
                # Weighted by answer tokens, so a short batch does not count for more.
                weight = int((batch["labels"][:, 1:] != IGNORED).sum()) / learned
                loss = model(**batch).loss * weight
                loss.backward()
                step_loss += float(loss.detach())
                seen += int(batch["attention_mask"].sum())
            optimizer.step()
            schedule.step()
            optimizer.zero_grad()
            step += 1
            ends_round = step % a_round == 0 or step == steps
            tune_loss = loss_on(model, tune or learn, pad, size) if ends_round else None
            if tune_loss is not None and (best is None or tune_loss < best_loss):
                best_loss = tune_loss
                best = {k: v.detach().cpu().clone() for k, v in get_peft_model_state_dict(model).items()}
            if step % 10 == 0 or ends_round:
                line = {"step": step, "steps": steps, "learn_loss": step_loss, "tune_loss": tune_loss}
                write(out / "progress" / f"{step:06d}.json", json.dumps(line))
            if step == steps:
                break
    return best, seen


def run(folder: Path) -> None:
    given, out = folder / "in", folder / "out"
    recipe = json.loads((given / "recipe.json").read_text(encoding="utf-8"))
    questions = read_lines(given / "questions.jsonl")
    if any("answer" in row for row in questions):
        raise ValueError("questions.jsonl has an answer field; the exam's answers must never be sent here")
    torch.manual_seed(SEED)
    clock, seconds = time.monotonic(), {}

    def timed(stage: str) -> None:
        nonlocal clock
        seconds[stage], clock = round(time.monotonic() - clock, 1), time.monotonic()

    on_gpu = torch.cuda.is_available()
    pinned = {"revision": recipe["revision"], "trust_remote_code": False}
    tokenizer = AutoTokenizer.from_pretrained(recipe["base"], **pinned)
    model = AutoModelForCausalLM.from_pretrained(
        recipe["base"], dtype=torch.bfloat16 if on_gpu else torch.float32, **pinned
    ).to("cuda" if on_gpu else "cpu")
    learn, tune = (
        [encode(tokenizer, recipe["prompt"], row) for row in read_lines(given / f"{part}.jsonl")]
        for part in ("learn", "tune")
    )
    timed("load")
    write(out / "answers_before.jsonl", answer_all(model, tokenizer, recipe, questions))
    timed("before")

    model = add_lora(model)
    best, seen = train(model, tokenizer, recipe, learn, tune, out)
    from peft import set_peft_model_state_dict

    set_peft_model_state_dict(model, best)
    timed("training")
    # Saved locally first: the library writes in ways a mounted bucket does not allow.
    with tempfile.TemporaryDirectory() as local:
        model.save_pretrained(local)
        for file in Path(local).iterdir():
            write(out / "adapter" / file.name, file.read_bytes())
    write(out / "answers_after.jsonl", answer_all(model, tokenizer, recipe, questions))
    timed("after")

    import peft

    used = {
        "seconds": seconds,
        "tokens_seen": seen,
        "peak_memory_bytes": torch.cuda.max_memory_allocated() if on_gpu else None,
        "gpu": torch.cuda.get_device_name() if on_gpu else None,
        "versions": {
            "torch": torch.__version__,
            "transformers": transformers.__version__,
            "peft": peft.__version__,
        },
    }
    write(out / "used.json", json.dumps(used))
    write(out / "done.json", "{}")


def main(folder: Path) -> None:
    try:
        run(folder)
    except BaseException as error:
        reason = f"{type(error).__name__}: {error}"[:200]
        write(folder / "out" / "failed.json", json.dumps({"reason": reason}))
        raise


if __name__ == "__main__":
    main(Path(sys.argv[1]))
