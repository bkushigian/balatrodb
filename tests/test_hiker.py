"""Hiker: the most chips its bonus ever put on one card.

Hiker writes onto the cards it scores (`perma_bonus`), never onto itself, so
it is read from the per-round deck sample, the way Stone Joker is. Pinned:

  * the record is the largest single card's bonus, not the deck total, and
    rank chips, a Bonus enhancement and Foil do not count towards it;
  * it is credited only while Hiker was held -- the bonus stays on the card
    after Hiker is sold, and that is not a new achievement;
  * the record names the card that carried it.

    python tests/test_hiker.py
"""
import json
import pathlib
import sqlite3
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ingest"))
sys.path.insert(0, str(ROOT / "tests"))
from ingest import Ingester                                  # noqa: E402
from phase_fixture import DECK, Run                          # noqa: E402
import dashboard                                             # noqa: E402

fails = 0


def check(name, cond, detail=""):
    global fails
    if not cond:
        fails += 1
    print(("  ok   " if cond else "  FAIL ") + name +
          (f"  {detail}" if detail and not cond else ""))


HIKER = [{"id": 900, "key": "j_hiker", "state": {"extra": 5}}]


def deck(bonus):
    """The base deck with Hiker bonuses applied: {index: chips}."""
    out = [dict(c) for c in DECK]
    out[0].update(rank="4", suit="Hearts")
    out[1].update(rank="Queen", suit="Diamonds")
    # A Bonus Card with Foil: +30 and +50 chips, none of it Hiker's.
    out[2].update(enhancement="Bonus Card", edition="e_foil",
                  state={"bonus": 30})
    for i, b in bonus.items():
        out[i] = dict(out[i], state=dict(out[i].get("state") or {}, perma_bonus=b))
    return out


def round_(run, bonus, jokers):
    """One blind, one hand, cashed out -- with jokers in both samples."""
    run.add("blind.select", {"name": "Small Blind"})
    run.r += 1
    run.add("round.start", {"name": "Small Blind", "ante": run.a, "boss": False,
                            "chips": 300, "reward": 3})
    run.add("hand.play", {"hand": "Pair", "score": 100, "level": 1,
                          "chips_before": 0, "hands_left_after": 3,
                          "discards_left_before": 3, "cards": DECK[:5],
                          "jokers": jokers, "blind_chips": 300})
    run.add("round.end", {"deck_size": 52, "total": 3, "blind": "Small Blind",
                          "deck": deck(bonus), "jokers": jokers, "items": [],
                          "dollars_before": run.dollars, "score": 100})


# H1: Hiker held for two rounds, then sold; the bonus stays on the cards.
H1 = Run(1700001000, "HIKER001")
round_(H1, {0: 40, 1: 25}, HIKER)
round_(H1, {0: 80, 1: 30}, HIKER)
round_(H1, {0: 80, 1: 30}, [])          # sold: the 4h still carries 80
H1.end(hands_played=3, best_hand=100)

# H2: never owned Hiker. A card carrying a bonus anyway (another mod, say)
# must not file a Hiker record.
H2 = Run(1700002000, "HIKER002")
round_(H2, {1: 500}, [])
H2.end(hands_played=1, best_hand=100)

db = sqlite3.connect(":memory:", check_same_thread=False)
db.row_factory = sqlite3.Row
db.executescript((ROOT / "ingest" / "schema.sql").read_text(encoding="utf-8"))
ing = Ingester(db)
with tempfile.TemporaryDirectory() as tmp:
    for r in (H1, H2):
        p = pathlib.Path(tmp) / (r.name + ".jsonl")
        p.write_text("".join(json.dumps(e) + "\n" for e in r.events), encoding="utf-8")
        ing.ingest_file(str(p))
ing.derive_counters()
ing.derive_records()
db.commit()

print("\nthe deck sample keeps the card")
rounds = db.execute("SELECT round_seq, deck_perma_max, deck_perma_total,"
                    " deck_perma_card FROM rounds WHERE run_id = ?"
                    " ORDER BY round_seq", (H1.name,)).fetchall()
check("largest single bonus, not the total",
      [r["deck_perma_max"] for r in rounds] == [40, 80, 80],
      str([tuple(r) for r in rounds]))
check("the total is still kept beside it",
      [r["deck_perma_total"] for r in rounds] == [65, 110, 110])
check("and names the card that carried it",
      [r["deck_perma_card"] for r in rounds] == ["4 Hearts"] * 3)

print("\nthe peak is Hiker's, and only while held")
peaks = {(r["run_id"], r["joker_key"]): r for r in db.execute(
    "SELECT * FROM joker_counter_peaks WHERE joker_key = 'j_hiker'")}
h1 = peaks.get((H1.name, "j_hiker"))
check("held peak is the 4h's 80 chips",
      h1 is not None and h1["contributed_value"] == 80 and h1["field"] == "chips",
      str(dict(h1) if h1 else None))
check("held only: no not-held reading for a bonus left behind",
      h1 is not None and h1["ambient_value"] is None and h1["unheld_value"] is None)
h2 = peaks.get((H2.name, "j_hiker"))
check("a run without Hiker credits Hiker with nothing",
      h2 is None or h2["contributed_value"] is None,
      str(dict(h2) if h2 else None))

print("\nit is a record, and the board names the card")
recs = [tuple(r) for r in db.execute(
    "SELECT run_id, contest, held, value_txt, field FROM run_records"
    " WHERE subject = 'j_hiker'")]
check("H1 holds the Hiker record in both contests",
      sorted(recs) == [(H1.name, "all", 1, "80", "chips"),
                       (H1.name, "standard", 1, "80", "chips")], str(recs))

board = [j for j in dashboard.api_all_jokers(db, {}) if j["key"] == "j_hiker"]
check("one Hiker row on the Jokers board", len(board) == 1, str(board))
if board:
    check("worth +80 chips", board[0]["value"] == 80 and board[0]["field"] == "chips",
          str(board[0]))
    check("its hover names the card",
          board[0].get("counter") == "80 chips on one card (4♥)", str(board[0]))

print("\nFAILED: %d" % fails if fails else "\nall passed")
sys.exit(1 if fails else 0)
