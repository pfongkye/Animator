import time, soundfile as sf
from kokoro_onnx import Kokoro
k = Kokoro("models/kokoro-v1.0.onnx", "models/voices-v1.0.bin")
text = "Hello! I'm Kit the fox. Today I will show you how a small cartoon is made, one step at a time."
t = time.time()
samples, sr = k.create(text, voice="af_heart", speed=1.0, lang="en-us")
dt = time.time() - t
sf.write("spikes/audio/kit-line.wav", samples, sr)
print(f"audio {len(samples)/sr:.2f}s, generated in {dt:.2f}s, sr={sr}")
print("voices:", len(k.get_voices()), k.get_voices()[:12])
