"""Encode the real browser frames using one palette to avoid color flicker."""
from pathlib import Path
from PIL import Image
import json

source = Path('/tmp/cislunar-cycler-33-frames')
destination = Path('artifacts/cycler-33/cycler-33-live-orbit-lab.gif')
paths = sorted(source.glob('[0-9][0-9][0-9][0-9].png'))
assert len(paths) == 481, len(paths)
samples = paths[::20]
sheet = Image.new('RGB', (600 * 5, 425 * 5))
for index, path in enumerate(samples):
    with Image.open(path) as image:
        sheet.paste(image.convert('RGB').resize((600, 425)), ((index % 5) * 600, (index // 5) * 425))
palette = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
frames = []
for path in paths:
    with Image.open(path) as image:
        frames.append(image.convert('RGB').quantize(palette=palette, dither=Image.Dither.NONE))
durations = [50] * len(frames)
durations[0] = 800
durations[-1] = 2000
frames[0].save(destination, save_all=True, append_images=frames[1:], duration=durations,
               loop=0, optimize=True, disposal=1)
with Image.open(destination) as gif:
    assert gif.n_frames == len(frames)
    assert gif.size == (1200, 850)
    assert gif.info['loop'] == 0
    total = 0
    for frame in range(gif.n_frames):
        gif.seek(frame)
        total += gif.info['duration']
    print(json.dumps({'path':str(destination), 'frames':gif.n_frames,
                      'durationSeconds':total/1000, 'bytes':destination.stat().st_size}))
    gif.seek(240)
    gif.convert('RGB').save(source / 'encoded-middle.png')
