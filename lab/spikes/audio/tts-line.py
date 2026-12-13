"""Speak one line with Kokoro. Usage: .venv/bin/python spikes/audio/tts-line.py <out.wav> <voice>
The line comes from stdin (UTF-8), never from the command line. Prints the duration in seconds."""
import sys
import soundfile as sf
from kokoro_onnx import Kokoro

out, voice = sys.argv[1], sys.argv[2]
text = sys.stdin.read().strip()
if not text:
    sys.exit("tts-line.py: the line is empty")
k = Kokoro("models/kokoro-v1.0.onnx", "models/voices-v1.0.bin")
if voice not in k.get_voices():
    sys.exit(f"tts-line.py: unknown voice {voice}")
samples, sr = k.create(text, voice=voice, speed=1.0, lang="en-us")
sf.write(out, samples, sr)
print(f"{len(samples) / sr:.3f}")
