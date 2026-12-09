"""Smooth the joins of a Mandarin practice clip whose parts were joined with PART_GAP of digital silence.

Each part is trimmed tightly, so the speech can stop or start abruptly at a pause, which is heard as a
click or pop at the punctuation, and the pause itself is dead digital silence. At render time this fades
the speech out before each pause (longer when it is still loud there) and in after it, and fills the pause
with very faint room tone at the clip's own noise level. The speech itself is not changed, and the stored
clips keep their digital-silence gaps, so a flagged part can still be found and redone later."""
import numpy as np


def find_gaps(audio, rate, min_gap=0.3):
    """(start, end) sample ranges of digital silence inside the clip, at least min_gap seconds long."""
    zero = np.concatenate([[False], audio == 0, [False]]).astype(np.int8)
    edges = np.diff(zero)
    starts, ends = np.where(edges == 1)[0], np.where(edges == -1)[0]
    return [(s, e) for s, e in zip(starts, ends) if e - s >= int(min_gap * rate) and s > 0 and e < len(audio)]


def _room_tone(n, level, rng):
    x = rng.standard_normal(n + 64).astype(np.float32)
    x = np.convolve(x, np.ones(16, np.float32) / 16, mode="same")[32:32 + n]  # soft low hiss, not white noise
    return x / (np.sqrt(np.mean(x ** 2)) + 1e-12) * level


def smooth_joins(audio, rate, fade_in=0.012, fade_out=0.02, fade_out_loud=0.08, seed=1):
    """Return a copy of the clip with smoothed joins (unchanged when it has no digital-silence gap)."""
    gaps = find_gaps(audio, rate)
    if not gaps:
        return audio
    a = audio.astype(np.float32).copy()
    frame = int(0.01 * rate)
    speech = np.ones(len(a), bool)
    for s, e in gaps:
        speech[s:e] = False
    rms = np.array([np.sqrt(np.mean(a[i:i + frame] ** 2)) for i in range(0, len(a) - frame, frame)
                    if speech[i:i + frame].all()])
    peak = float(np.abs(a).max())
    floor = float(np.percentile(rms[rms > 0], 5)) if (rms > 0).any() else 0.0
    level = float(np.clip(floor, peak * 10 ** (-72 / 20), peak * 10 ** (-54 / 20)))
    rng = np.random.default_rng(seed)  # same clip -> same room tone, so re-renders are identical
    pad = int(0.02 * rate)
    for s, e in gaps:
        before = a[max(0, s - int(0.03 * rate)):s]
        loud_db = 20 * np.log10((np.sqrt(np.mean(before ** 2)) + 1e-9) / (peak + 1e-9))
        n_out = min(int((fade_out_loud if loud_db > -24 else fade_out) * rate), s)
        a[s - n_out:s] *= np.cos(np.linspace(0, np.pi / 2, n_out)) ** 2
        n_in = min(int(fade_in * rate), len(a) - e)
        a[e:e + n_in] *= np.sin(np.linspace(0, np.pi / 2, n_in)) ** 2
        lo, hi = max(0, s - pad), min(len(a), e + pad)
        env = np.ones(hi - lo, np.float32)
        k = min(pad, (hi - lo) // 2)
        env[:k], env[-k:] = np.linspace(0, 1, k), np.linspace(1, 0, k)
        a[lo:hi] += _room_tone(hi - lo, level, rng) * env
    return a
