"""Plain, explainable text comparison (English and Marathi). No external service and no learned model:
the same inputs always give the same answer, and every match can be explained to a reviewer."""

import re
from dataclasses import dataclass

# \w does not include Devanagari vowel signs, so the block is named explicitly.
_WORD = re.compile(r"[a-z0-9\u0900-\u0963\u0966-\u097f]+")
_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# Words that say nothing about WHAT the problem is.
STOP = frozenset("""
the a an and or of to in on at is are was were be been has have had with for from by this that these those there here it its our we
i my they their not no very also since many people citizens please request problem issue complaint kolhapur city area ward prabhag
day days week weeks month months every daily near outside inside front behind
आणि व किंवा आहे आहेत होते नाही नाहीत हे ही हा या त्या ते ती तो येथे तेथे च पण खूप आम्ही आमच्या कृपया समस्या तक्रार कोल्हापूर शहर परिसर प्रभाग
दिवस रोज जवळ समोर मागे मध्ये साठी
""".split())
# Words that appear in most addresses and so do not identify one.
GENERIC_PLACE = frozenset("""
road rd street st lane chowk square colony nagar peth galli gully main corner opposite opp next beside house building no number
रोड रस्ता गल्ली चौक कॉलनी नगर पेठ मुख्य क्रमांक
""".split())


def _stem(w: str) -> str:
    """Only the plural "s": lights -> light, potholes -> pothole."""
    return w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w


def tokens(text: str) -> frozenset[str]:
    words = _WORD.findall(text.lower().translate(_DIGITS))
    return frozenset(_stem(w) for w in words if len(w) > 2 and w not in STOP)


def place_tokens(text: str) -> frozenset[str]:
    """Location words, keeping short ones with a digit ("5th", "b2") because they identify a lane."""
    words = _WORD.findall(text.lower().translate(_DIGITS))
    return frozenset(_stem(w) for w in words
                     if w not in STOP and w not in GENERIC_PLACE and (len(w) > 2 or any(c.isdigit() for c in w)))


def jaccard(a: frozenset, b: frozenset) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


@dataclass(frozen=True)
class Described:
    """What is compared: category and prabhag are compared by the caller."""

    place: frozenset[str]
    text: frozenset[str]

    @classmethod
    def of(cls, title: str, description: str, location: str) -> "Described":
        return cls(place=place_tokens(location), text=tokens(f"{title} {description}"))


def same_place(a: Described, b: Described) -> bool:
    if not a.place or not b.place:
        return False
    shared = a.place & b.place
    # Lane numbers must agree: "Rajarampuri 5th lane" and "Rajarampuri 2nd lane" are different places.
    na, nb = ({t for t in x.place if any(c.isdigit() for c in t)} for x in (a, b))
    if na and nb and not (na & nb):
        return False
    smaller = min(len(a.place), len(b.place))
    return a.place == b.place or (len(shared) >= 2 and len(shared) / smaller >= 0.6)


def same_problem(a: Described, b: Described) -> bool:
    """For two complaints ALREADY in the same category and prabhag. True when they name the same place,
    or share part of the place AND describe the matter alike (at least three meaningful words in common).
    One shared word is never enough."""
    if same_place(a, b):
        return True
    na, nb = ({t for t in x.place if any(c.isdigit() for c in t)} for x in (a, b))
    if na and nb and not (na & nb):
        return False
    return bool(a.place & b.place) and len(a.text & b.text) >= 3 and jaccard(a.text, b.text) >= 0.3


def cluster(items: list[tuple[object, Described]]) -> list[list[object]]:
    """Group items (oldest first). An item joins a group only if it matches at least half of its
    members, so a chain of loosely similar complaints cannot grow into one unrelated group."""
    groups: list[list[tuple[object, Described]]] = []
    for key, d in items:
        best = None
        for g in groups:
            hits = sum(same_problem(d, other) for _, other in g)
            if hits * 2 >= len(g) and hits and (best is None or hits > best[0]):
                best = (hits, g)
        if best:
            best[1].append((key, d))
        else:
            groups.append([(key, d)])
    return [[k for k, _ in g] for g in groups]
