"""train.py on the CPU with a random two-layer Llama and a word-level tokenizer, both made here."""

import json
import sys
from pathlib import Path

import pytest

torch = pytest.importorskip("torch")
transformers = pytest.importorskip("transformers")
tokenizers = pytest.importorskip("tokenizers")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import train  # noqa: E402

PROMPT = "sort the fruit"
COLOURS = {"apple": "red", "banana": "yellow", "lime": "green", "plum": "purple"}
WORDS = [*COLOURS, *COLOURS.values(), *PROMPT.split(), "Question", "Answer", ":"]


@pytest.fixture(scope="module")
def base(tmp_path_factory: pytest.TempPathFactory) -> str:
    folder = tmp_path_factory.mktemp("base")
    vocabulary = {word: i for i, word in enumerate(["<pad>", "<eos>", "<unk>", *WORDS])}
    word_level = tokenizers.Tokenizer(tokenizers.models.WordLevel(vocabulary, unk_token="<unk>"))
    word_level.pre_tokenizer = tokenizers.pre_tokenizers.Whitespace()
    transformers.PreTrainedTokenizerFast(
        tokenizer_object=word_level, pad_token="<pad>", eos_token="<eos>", unk_token="<unk>"
    ).save_pretrained(folder)
    torch.manual_seed(0)
    config = transformers.LlamaConfig(
        vocab_size=len(vocabulary),
        hidden_size=64,
        intermediate_size=128,
        num_hidden_layers=2,
        num_attention_heads=4,
        eos_token_id=1,
        pad_token_id=0,
    )
    transformers.LlamaForCausalLM(config).save_pretrained(folder)
    return str(folder)


def lines(rows: list[dict]) -> str:
    return "".join(json.dumps(row) + "\n" for row in rows)


def make_run(folder: Path, base: str, questions: list[dict] | None = None) -> Path:
    rows = [{"id": f"l{i}", "question": fruit, "answer": COLOURS[fruit]} for i, fruit in enumerate(COLOURS)]
    given = folder / "in"
    given.mkdir(parents=True)
    recipe = {"base": base, "revision": "main", "prompt": PROMPT, "max_new_tokens": 3, "rounds": 25}
    (given / "recipe.json").write_text(json.dumps(recipe))
    (given / "learn.jsonl").write_text(lines(rows * 8))
    (given / "tune.jsonl").write_text(lines(rows))
    asked = [{"id": f"q{i}", "question": fruit} for i, fruit in enumerate(COLOURS)] * 3
    asked = [row | {"id": f"q{i}"} for i, row in enumerate(asked)]
    (given / "questions.jsonl").write_text(lines(questions or asked))
    return folder


def test_only_the_answer_is_learned(base: str) -> None:
    tokenizer = transformers.AutoTokenizer.from_pretrained(base)
    ids, labels = train.encode(tokenizer, PROMPT, {"question": "apple", "answer": "red"})
    asked = train.prompt_ids(tokenizer, PROMPT, "apple")
    assert ids[: len(asked)] == asked and labels[: len(asked)] == [-100] * len(asked)
    assert labels[len(asked) :] == ids[len(asked) :] and ids[-1] == tokenizer.eos_token_id
    # A change to a masked token's label cannot change the loss; the padding is masked too.
    batch = train.batch_of([(ids, labels), (ids[:-1], labels[:-1])], 0, "cpu")
    assert batch["labels"][1, -1] == -100 and batch["attention_mask"][1, -1] == 0


def test_a_chat_model_is_asked_through_its_own_template(base: str) -> None:
    tokenizer = transformers.AutoTokenizer.from_pretrained(base)
    assert train.as_prompt(tokenizer, "p", "q") == "p\n\nQuestion: q\nAnswer:"
    tokenizer.chat_template = (
        "{% for m in messages %}[{{ m.role }}] {{ m.content }} {% endfor %}"
        "{% if enable_thinking is defined and not enable_thinking %}[no-think]{% endif %}"
    )
    assert train.as_prompt(tokenizer, "p", "q") == "[system] p [user] q [no-think]"


def test_an_answer_field_in_the_questions_is_refused_and_recorded(base: str, tmp_path: Path) -> None:
    folder = make_run(tmp_path, base, [{"id": "q", "question": "apple", "answer": "red"}])
    with pytest.raises(ValueError):
        train.main(folder)
    assert "answer field" in json.loads((folder / "out/failed.json").read_text())["reason"]
    assert sorted(p.name for p in (folder / "out").iterdir()) == ["failed.json"]


def test_a_crash_writes_a_short_reason(tmp_path: Path) -> None:
    folder = make_run(tmp_path, str(tmp_path / "no-such-model"))
    with pytest.raises(OSError):
        train.main(folder)
    assert len(json.loads((folder / "out/failed.json").read_text())["reason"]) <= 200
    assert not (folder / "out/done.json").exists()


def test_a_whole_run_leaves_complete_files_and_learns(base: str, tmp_path: Path) -> None:
    pytest.importorskip("peft")
    folder = make_run(tmp_path, base)
    train.main(folder)
    out = folder / "out"
    for name in ("answers_before.jsonl", "answers_after.jsonl"):
        answered = [json.loads(line)["id"] for line in (out / name).read_text().splitlines()]
        assert answered == [f"q{i}" for i in range(12)]
    progress = [json.loads(p.read_text()) for p in sorted((out / "progress").iterdir())]
    assert progress[-1]["step"] == progress[-1]["steps"] == 50
    assert progress[-1]["tune_loss"] < progress[0]["tune_loss"]
    assert (out / "adapter/adapter_config.json").exists() and (out / "done.json").exists()
    used = json.loads((out / "used.json").read_text())
    assert used["tokens_seen"] > 0 and set(used["seconds"]) == {"load", "before", "training", "after"}
    assert not list(out.rglob("*.tmp"))
