# Makes the chime: two soft, low notes, a fourth apart, done in under a
# second. It is meant for someone whose mind is elsewhere, so nothing in it
# is sudden: each note swells in over a twentieth of a second, there is no
# click, no brightness and no long tail. Written as a 16-bit mono WAV.
import struct
import sys

import numpy as np

# Nothing in it is above 2.5 kHz, so half the usual rate holds it all, in
# half the file.
RATE = 22_050
LENGTH = 0.95
# Half of full scale was too present; this sits under speech and music.
PEAK = 0.30
t_all = np.arange(int(RATE * LENGTH)) / RATE
dry = np.zeros_like(t_all)


def note(freq, at, level, ring):
    """A round, breathy note: a slow swell in, then a short fall away."""
    n = int(RATE * (LENGTH - at))
    t = np.arange(n) / RATE
    # 50 ms to full, eased at both ends: heard as arriving, not as struck.
    swell = np.clip(t / 0.05, 0, 1)
    swell = swell * swell * (3 - 2 * swell)
    body = np.sin(2 * np.pi * freq * t)
    # A little of the octave above for a clear pitch, gone almost at once.
    body += 0.12 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t / (ring * 0.4))
    # A little of the octave below for warmth.
    body += 0.10 * np.sin(2 * np.pi * 0.5 * freq * t)
    start = int(RATE * at)
    dry[start:start + n] += level * swell * body * np.exp(-t / ring)


# G4 then C5: a step up that reads as "done". The second is the softer.
note(392.00, 0.00, 1.00, 0.20)
note(523.25, 0.15, 0.78, 0.24)

# Everything above 2.5 kHz rolled away.
spectrum = np.fft.rfft(dry)
freqs = np.fft.rfftfreq(len(dry), 1 / RATE)
spectrum *= 1 / np.sqrt(1 + (freqs / 2500) ** 4)
dry = np.fft.irfft(spectrum, len(dry))

# One quiet, dull echo gives it a place to be without a tail to sit through.
echo = np.zeros_like(dry)
gap = int(RATE * 0.085)
echo[gap:] = dry[:-gap]
kernel = np.ones(RATE // 1100) / (RATE // 1100)
mix = dry + 0.16 * np.convolve(echo, kernel, mode="same")

mix -= mix.mean()
fade = int(RATE * 0.30)
mix[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
mix *= PEAK / np.abs(mix).max()

samples = (mix * 32767).astype("<i2").tobytes()
header = b"RIFF" + struct.pack("<I", 36 + len(samples)) + b"WAVEfmt "
header += struct.pack("<IHHIIHH", 16, 1, 1, RATE, RATE * 2, 2, 16)
header += b"data" + struct.pack("<I", len(samples))
open(sys.argv[1], "wb").write(header + samples)

print(f"seconds {LENGTH}, peak {np.abs(mix).max():.2f}, rms {np.sqrt((mix ** 2).mean()):.3f}")
print(f"first sample {mix[0]:.5f}, last sample {mix[-1]:.5f}")
loud = np.abs(np.fft.rfft(mix))
print(f"share of energy above 2.5 kHz: {(loud[freqs > 2500] ** 2).sum() / (loud ** 2).sum():.6f}")
# How fast it gets loud: the largest rise in level over any 10 ms.
step = int(RATE * 0.01)
levels = np.array([np.abs(mix[i:i + step]).max() for i in range(0, len(mix) - step, step)])
print(f"time to reach half of its peak: {np.argmax(levels >= PEAK / 2) * 10} ms")
print(f"largest rise in 10 ms: {np.diff(levels).max() / PEAK:.2f} of its peak")
